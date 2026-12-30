"""Discover categories and reconcile aliases in a source-backed graph."""
import argparse
import json
import re
from difflib import SequenceMatcher
from itertools import combinations
from pathlib import Path
from urllib.parse import urlsplit

from bartin_evidence import ask, MODEL
from verify_graph import norm




from urllib.request import Request, urlopen
import numpy as np
from bartin_evidence import PORT


def vectors(labels):
    req = Request(f'http://127.0.0.1:{PORT}/api/embed',
                  data=json.dumps(dict(model='embeddinggemma',input=labels,keep_alive=0)).encode(),
                  headers={'Content-Type':'application/json'})
    with urlopen(req, timeout=120) as resp:
        v = np.array(json.load(resp)['embeddings'])
    v /= np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-12)
    return v


def split_note(label):
    """'Ad (not)' -> ('Ad', 'not'). A note is not assumed to be a location."""
    match = re.fullmatch(r'(.*\w.*?)\s*\(([^()]{2,40})\)', label.strip())
    return (match[1].strip(), match[2].strip()) if match else (label.strip(), '')


def bare(label):
    return split_note(label)[0]


def last_word(label):
    found = re.findall(r"[\w'-]*\w", norm(bare(label)))
    return found[-1] if found else norm(label)


def compact(label):
    return re.sub(r'\W+', '', norm(bare(label)))


def locate(question, rows, infer=ask):
    """Move a parenthesised location out of the name when the model confirms it."""
    noted = [(i, *split_note(r['label'])) for i,r in enumerate(rows)]
    noted = [t for t in noted if t[2]]
    for start in range(0,len(noted),12):
        part = noted[start:start+12]
        keys = [str(k) for k in range(len(part))]
        schema = dict(type='object', required=keys, properties={
            k:dict(type='string',enum=['konum','diğer']) for k in keys})
        result = infer('Parantez içindeki not, adı verilen varlığın bulunduğu ilçe, semt, şehir '
                       'veya ülke mi? Öyleyse konum. Kısaltma, tür, açıklama, tarih veya '
                       'başka addaysa diğer.',
                       dict(soru=question, adaylar={k:dict(ad=name,parantez=note)
                                                    for k,(_,name,note) in zip(keys,part)}), schema)
        for k,(i,name,note) in zip(keys,part):
            if result.get(k)=='konum':
                rows[i].update(full=rows[i]['label'], label=name, place=note)
    return rows


def same_place(a, b):
    return not a.get('place') or not b.get('place') or norm(a['place'])==norm(b['place'])


def candidates(rows):
    for a, b in combinations(rows, 2):
        if (a['level'], a['group']) != (b['level'], b['group']) or not same_place(a,b):
            continue
        x,y = sorted((compact(a['label']),compact(b['label'])),key=len)
        if not x:
            continue
        if x==y or (len(x)>=4 and (x in y or SequenceMatcher(None,x,y).ratio()>=.74)):
            yield a,b


def check_pair(topic, a, b, infer=ask):
    def sample(r):
        place = dict(konum=r['place']) if r.get('place') else {}
        return dict(ad=r['label'], **place, metin=next(iter(r['evidence'].values()))[:360])
    result = infer(
        'İki ad aynı varlığın farklı yazımları veya aynı bağlamdaki kısa ve uzun '
        'adları mı? Sadece aynı tür olmak yeterli değil. Bir alt tür, farklı içerik, '
        'veya daha dar konum varsa ayrı tut. Emin değilsen belirsiz seç.',
        dict(konu=topic, bir=sample(a), iki=sample(b)),
        dict(type='object',properties=dict(
            reason=dict(type='string',maxLength=95),
            verdict=dict(type='string',enum=['aynı','ayrı','belirsiz'])),
            required=['reason','verdict']))
    return result




def cluster(rows, v, threshold=.69):
    sim = v @ v.T
    for i,j in combinations(range(len(rows)),2):
        left,right = (last_word(rows[k]['label']) for k in (i,j))
        if len(left)>=4 and left==right:
            sim[i,j] += .18
            sim[j,i] += .18
    groups = [[i] for i in range(len(rows))]
    while len(groups)>1:
        best = None
        for i,j in combinations(range(len(groups)),2):
            x,y=groups[i],groups[j]
            if any(rows[x[0]][key] != rows[y[0]][key] for key in ('level','group')):
                continue
            score = float(sim[np.ix_(x,y)].mean())
            if score >= threshold and (not best or score>best[0]):
                best = score,i,j
        if not best:
            break
        _,i,j = best
        groups[i].extend(groups.pop(j))
    return groups


from collections import Counter, defaultdict


def partitions(rows, v, batches):
    # A heading index can supply a more reliable common type than lone labels.
    section = {}
    for b in batches:
        if len(b['blocks'])>=3 and all(r['tag'].startswith('h') for r in b['blocks']):
            names = {norm(t['text']) for t in b['blocks']}
            members = [i for i,r in enumerate(rows) if r['level']==b['level'] and
                       str(b['source']) in r['evidence'] and norm(r['label']) in names]
            if members:
                role,count = Counter(rows[i]['group'] for i in members).most_common(1)[0]
                if count > len(members)/2:
                    for i in members:
                        section[i] = role
    buckets = defaultdict(list)
    groups = []
    counts = Counter((r['level'],r['group']) for r in rows)
    for ids in cluster(rows,v):
        remaining = []
        for i in ids:
            row = rows[i]
            key = (row['level'],row['group'])
            if i in section or (counts[key] < 15 and len(counts)>1):
                buckets[(row['level'],section.get(i,row['group']))].append(i)
            else:
                remaining.append(i)
        if len(remaining)>=3:
            # Require a common word stem when a strict majority shares one.
            stems = {i:{w[:5] for w in norm(bare(rows[i]['label'])).split() if len(w)>=4} for i in remaining}
            freq = Counter(w for words in stems.values() for w in sorted(words))
            if freq:
                word, n = freq.most_common(1)[0]
                if n*2>len(remaining):
                    for i in remaining[:]:
                        if word not in stems[i]:
                            buckets[(rows[i]['level'],'Diğer')].append(i)
                            remaining.remove(i)
        if len(remaining)==2:
            words = [{w[:4] for w in norm(bare(rows[i]['label'])).split() if len(w)>=4} for i in remaining]
            if not words[0].intersection(words[1]):
                buckets[(rows[remaining[0]]['level'],'Diğer')].extend(remaining)
                continue
        if len(remaining)>=2:
            groups.append(remaining)
        elif remaining:
            buckets[(rows[remaining[0]]['level'],'Diğer')].extend(remaining)
    return groups, buckets


def name_groups(rows, groups, buckets, subjects, infer=ask):
    sets = groups + [ids for (level,role), ids in buckets.items() if role!='Diğer' and len(ids)>=5]
    names = {}
    for start in range(0,len(sets),7):
        part = sets[start:start+7]
        data = {str(k):[rows[i]['label'] for i in ids[:15]] for k,ids in enumerate(part)}
        props = {k:dict(type='string', minLength=2,maxLength=26) for k in data}
        context = {k:dict(konu=subjects[rows[part[int(k)][0]]['level']],
                          ilişki=rows[part[int(k)][0]]['group'], örnekler=items) for k,items in data.items()}
        result = infer('Give each numbered cluster a short, general Turkish category title. '
                       'Use plural nouns, no proper names, no possessive suffixes. '
                       'Use the relationship and question as context. Only label the examples. '
                       'Example: Mars, Venüs → Gezegenler. If unsure use Diğer.',
                       context,dict(type='object',properties=props,required=list(data),additionalProperties=False))
        for k,ids in enumerate(part):
            title = ' '.join(result.get(str(k),'Diğer').split())
            print(title,data[str(k)],flush=True)
            for i in ids:
                names[i] = title
    for (level,role),ids in buckets.items():
        for i in ids:
            names.setdefault(i,role)
    return names


def headings(rows,groups,infer=ask):
    keys = {}
    for ids in groups:
        endings = Counter(last_word(rows[i]['label']) for i in ids)
        word,n = endings.most_common(1)[0]
        if n>=2 and n*2>len(ids):
            keys[word] = ids
    if not keys:
        return {}
    props = {k:dict(type='string',maxLength=24) for k in keys}
    titles = infer('Aşağıdaki Türkçe isimlerden iyelik ekini kaldır ve çoğul başlık yap. '
                   'Örnek: kitabı → Kitaplar, kedi → Kediler, arabası → Arabalar. '
                   'Her anahtar için yalnızca çoğul isim yaz.',list(keys),
                   dict(type='object',properties=props,required=list(keys),additionalProperties=False))
    return {i:titles[k] for k in keys for i in keys[k] if k in titles}


def merge(plan, sources):
    entries, audit = [], []
    for level, part in plan.items():
        rows = part['rows']
        edges = set()
        for check in part['checks']:
            pair = frozenset(check['labels'])
            if check['verdict'] == 'aynı':
                edges.add(pair)
            audit.append(dict(check,level=level))
        clusters = []
        # Require pairwise agreement. A=B and B=C are insufficient for A=C.
        for row in sorted(rows,key=lambda r:(-r['support'],len(r['label']))):
            for cluster in clusters:
                if all(row['group']==m['group'] and
                       same_place(row,m) and
                       frozenset([row['label'],m['label']]) in edges for m in cluster):
                    cluster.append(row)
                    break
            else:
                clusters.append([row])
        for cluster in clusters:
            evidence, originals = {}, []
            for member in cluster:
                originals.append(dict(label=member.get('full',member['label']),
                                      evidence=member['evidence']))
                for index, snippet in member['evidence'].items():
                    host = urlsplit(sources[int(index)]['url']).hostname
                    if not host:
                        raise ValueError('Kaynak adresi geçersiz')
                    evidence.setdefault(host.removeprefix('www.'),(index,snippet))
            place = next((m['place'] for m in cluster if m.get('place')),None)
            entries.append(dict(cluster[0],support=len(evidence),evidence=dict(evidence.values()),
                                originals=originals,**(dict(place=place) if place else {})))
    return dict(entries=sorted(entries,key=lambda r:-r['support']),decisions=audit)


def safe_title(title, word):
    if norm(title).endswith(('lar','ler')) and norm(title)[:3]==word[:3]:
        return title
    stem = re.sub(r's[ıiuü]$', '', word)
    vowels = re.findall('[aeıioöuü]',stem)
    if not vowels:
        return word.capitalize()
    return stem.capitalize()+('lar' if vowels[-1] in 'aıou' else 'ler')


POSSESSIVE = r'(?:l[ae]r[ıi]|s[ıiuü])$'


def compatible(a,b,topic):
    a,b = bare(a),bare(b)
    if norm(a).replace(' ','') == norm(b).replace(' ',''):
        return True
    context = {w.split("'")[0] for w in norm(topic).split()}
    x,y = sorted(([w for w in norm(s).split() if w not in context] for s in (a,b)),key=len)
    if len(x)<2:
        return False
    if len(x)==len(y):
        head = all(l==r for l,r in zip(x[:-1],y[:-1]))
        stems = [re.sub(POSSESSIVE,'',w) for w in (x[-1],y[-1])]
        # müzesi / müzeleri: the same possessive noun in singular and plural.
        if head and stems[0]==stems[1] and x[-1]!=stems[0] and y[-1]!=stems[1]:
            return True
        return all(l==r or l in [r+s for s in ('sı','si','su','sü')] or
                   r in [l+s for s in ('sı','si','su','sü')] for l,r in zip(x,y))
    return len(y)==len(x)+1 and y[:-1]==x and y[-1].endswith(('sı','si','su','sü'))


def build(source, raw):
    rows = [dict(r) for r in source['entries']]
    topics = dict(ana=source['question'],dal=source['focus'])
    locate(topics['ana'],rows)
    v = vectors([r['label'] for r in rows])
    groups,buckets = partitions(rows,v,raw)
    names = name_groups(rows,groups,buckets,topics)
    ends = headings(rows,groups)
    for ids in groups:
        words = Counter(last_word(rows[i]['label']) for i in ids)
        word,n = words.most_common(1)[0]
        for i in ids:
            if i in ends:
                names[i] = safe_title(ends[i],word)
            elif any(norm(names[i])==w for w in words) or n==1:
                names[i] = 'Diğer'
    for (level,role),ids in buckets.items():
        for i in ids:
            if level=='dal' or norm(names[i]) in {norm(rows[j]['label']) for j in ids}:
                names[i] = role
    for i,row in enumerate(rows):
        row['category'] = names[i]
    plan = {}
    for level,topic in topics.items():
        items = [r for r in rows if r['level']==level]
        checks = []
        for a,b in candidates(items):
            pair = [a['label'],b['label']]
            if not compatible(*pair,topic):
                continue
            verdict = dict(labels=pair, **check_pair(topic,a,b))
            checks.append(verdict)
        plan[level] = dict(rows=items,checks=checks)
    data = merge(plan,source['sources'])
    for r in data['entries']:
        options = [names[i] for i,row in enumerate(rows) if row['level']==r['level']
                   and row.get('full',row['label']) in {x['label'] for x in r['originals']}]
        r['category'] = next((c for c in options if c!='Diğer'),'Diğer')
    for row in data['entries']:
        parents = [p['label'] for p in data['entries']
                   if p['level']==row['level'] and p['group']==row['group'] and not p.get('context_parent')
                   and len(p['label'])>=4 and p['label'][0].isupper()
                   and norm(row['label']).startswith((norm(p['label'])+' ',norm(p['label'])+"'"))]
        if parents:
            row['context_parent'] = min(parents,key=len)
    return dict(question=topics['ana'],focus=topics['dal'],model=MODEL,
                sources=source['sources'], **data)


def render_categories(report):
    from html import escape
    from bartin_review import render
    from bs4 import BeautifulSoup
    # Reuse the verified URL checks, template and navigation.
    soup = BeautifulSoup(render(report),'html.parser')
    for level,anchor in [('ana','ana'),('dal','focus')]:
        section = soup.find(id=anchor)
        section.p.string = 'Numaralar kaynaklara gider. Tek numaralı adaylar yalnız bir yayında bulundu.'
        container = section.select_one('.branches')
        container.clear()
        grouped = defaultdict(list)
        for r in report['entries']:
            if r['level']==level:
                grouped[r['category']].append(r)
        def chip(row):
            label = escape(row['label'])
            if level=='ana' and norm(row['label'])==norm(report['focus']):
                label = f'<a href="#focus">{label} ↗</a>'
            refs = ''.join(f'<a class="cite" href="{escape(report["sources"][int(i)]["url"])}" '
                           f'title="{escape(t)}">{int(i)+1}</a>' for i,t in row['evidence'].items())
            return f'<span>{label} {refs}</span>'
        def branch(title,content,color):
            html = f'<div class="row {color}"><b>{escape(title)}</b><div class="chips">{content}</div></div>'
            container.append(BeautifulSoup(html,'html.parser'))
        if level=='ana':
            top = [chip(r) for r in report['entries'] if r['level']==level and r['support']>=2]
            if top:
                branch('Birden çok kaynak',''.join(top),'blue')
        for index,(title,members) in enumerate(sorted(grouped.items(),key=lambda t:t[0]=='Diğer')):
            nested = defaultdict(list)
            labels = {m['label'] for m in members}
            content = ''
            for m in members:
                if m.get('context_parent') in labels:
                    nested[m['context_parent']].append(m)
            for m in members:
                if m.get('context_parent') in labels:
                    continue
                content += chip(m)
                children = nested.get(m['label'])
                if children:
                    content += '<details><summary>Bağlamdaki ifadeler</summary>' + ''.join(map(chip,children)) + '</details>'
            if len(members)>6:
                content = f'<details><summary>{len(members)} aday</summary>{content}</details>'
            branch(title,content,('green','brown','rose','grey')[index%4])
    details = soup.new_tag('details')
    details.append(soup.new_tag('summary'))
    details.summary.string = 'Birleştirilen adlar'
    for row in report['entries']:
        if len(row['originals'])>1:
            p = soup.new_tag('p')
            p.string = ' · '.join(r['label'] for r in row['originals'])
            details.append(p)
    soup.main.append(details)
    return str(soup)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('report',type=Path)
    parser.add_argument('output',type=Path)
    args = parser.parse_args()
    data = build(json.loads(args.report.read_text()),
                 json.loads(args.report.with_suffix('.raw.json').read_text()))
    args.output.write_text(json.dumps(data,ensure_ascii=False,indent=2))
    args.output.with_suffix('.html').write_text(render_categories(data))

