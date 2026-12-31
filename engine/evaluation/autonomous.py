"""Run from the project root. Only the question and output path are inputs."""
import argparse
import json
import re
from collections import defaultdict
from pathlib import Path

from auto_search import plan, search, words
from bartin_evidence import ask, MODEL, LABEL
from verify_graph import mentions, norm
from discover import build, render_categories


def passages(page, run):
    rows = [r for r in page['rows'] if r['tag']!='metadata']
    spec = run['plan']
    if sum(len(r['text']) for r in rows)<3600:
        return rows
    query = words(run['question'])
    main = {w for w in words(spec['anchor']) if w in query}
    cues = {w[:5] for w in words(' '.join([run['question'],spec['anchor'],*spec['terms']]))
            if len(w)>=4 and w not in main}
    candidates = []
    for i,r in enumerate(rows):
        tokens = words(r['text'])
        hits = {t[:5] for t in tokens} & cues
        if not hits:
            continue
        section = [i]
        for j in range(i+1,min(len(rows),i+32)):
            if rows[j]['tag'].startswith('h'):
                break
            if not r['tag'].startswith('h') and rows[j]['tag']!='li':
                break
            section.append(j)
        score = (4*len(hits)+len(set(tokens)&main)+min(len(section),8)
                 +5*r['tag'].startswith('h'))
        candidates.append((score,section))
    chosen = set()
    for _,indices in sorted(candidates,key=lambda pair:-pair[0]):
        for i in indices:
            if sum(len(rows[j]['text']) for j in chosen)+len(rows[i]['text'])<=3800:
                chosen.add(i)
    return [rows[i] for i in sorted(chosen)]


def answers(question,rows):
    if not rows:
        return []
    spec = dict(type='object',properties={'answers':dict(type='array',items=LABEL,maxItems=24)},
                required=['answers'])
    return ask('Soruyu doğrudan yanıtlayan kısa, özgün adları çıkar. '
               'Her adı aynen metinden al. Başlığı, sorunun kendisini, başka konuları ve '
               'genel ifadeleri dışarıda bırak. Yanıt yoksa boş liste ver.',
               dict(soru=question,metin=[r['text'] for r in rows]),spec)['answers']


def key(label):
    return re.sub(r'\s+','',norm(label))


def collect(run):
    batches=[]
    for p in run['pages']:
        rows=passages(p,run)
        labels=answers(run['question'],rows)
        print(p['host'],labels,flush=True)
        batches.append(dict(url=p['url'],title=p.get('title',''),labels=labels,blocks=rows))
    return batches


def grounded(batches, question):
    results={}
    for i,b in enumerate(batches):
        for name in b['labels']:
            name=name.strip()
            if not name or mentions(name,question):
                continue
            hits=[r['text'] for r in b['blocks'] if mentions(name,r['text'])]
            if not hits:
                continue
            entry=results.setdefault(key(name),dict(label=name,level='ana',group='Yanıtlar',evidence={}))
            entry['evidence'][str(i)] = min(hits,key=len)
            entry['support']=len(entry['evidence'])
    return sorted(results.values(),key=lambda e:-e['support'])


def save(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2))


# A short closed reason is both the decision and its explanation.
REASONS={'uygun':'kabul','yanlış tür':'ret','başka yer veya konu':'ret',
         'genel ifade veya başlık':'ret','belirsiz':'belirsiz'}


def candidate_context(name,blocks):
    """Shortest passage naming the candidate, with its section heading."""
    hits=[r for r in blocks if mentions(name,r['text'])]
    if not hits:
        return dict(bölüm='',metin='')
    row=min(hits,key=lambda r:(len(r['text'])<=len(name)+3,len(r['text'])))
    text=row['text']
    at=max(0,norm(text).find(norm(name))-60)
    return dict(bölüm=(row.get('title') or '')[:80],metin=text[at:at+200])


def question_scope(question):
    """Proper names the question itself marks with a suffix, as in X'da or X'nın."""
    return [m for m in re.findall(r"([A-ZÇĞİÖŞÜ][\w-]+)['’][a-zçğıöşü]+",question)]


def in_scope(name,batch,scope):
    """A page about something wider must name the scope next to the candidate."""
    if not scope:
        return True
    page=words(batch.get('title','')+' '+batch['url'])
    near=[(r.get('title') or '')+' '+r['text'] for r in batch['blocks'] if mentions(name,r['text'])]
    return all(any(t.startswith(words(x)[0]) for t in page) or
               any(mentions(x,text) for text in near) for x in scope)


def judge_batches(question,batches,size=12,*,topic=''):
    """Decide per candidate, so one wrong item cannot discard a whole page."""
    for b in batches:
        labels=list(dict.fromkeys(b['labels']))
        if not labels:
            continue
        scope=question_scope(question)
        review=[dict(label=n,reason='sorudaki kapsam için kanıt yok',verdict='belirsiz')
                for n in labels if not in_scope(n,b,scope)]
        outside={r['label'] for r in review}
        labels=[n for n in labels if n not in outside]
        for start in range(0,len(labels),size):
            part=labels[start:start+size]
            keys=[str(i) for i in range(len(part))]
            schema=dict(type='object',required=keys,properties={
                k:dict(type='string',enum=list(REASONS)) for k in keys})
            data={k:dict(ad=name,**candidate_context(name,b['blocks'])) for k,name in zip(keys,part)}
            if topic:
                # Assign a type before deciding membership. A list heading alone
                # does not establish what each item in a mixed list represents.
                schema=dict(type='object',required=keys,properties={
                    k:dict(type='string',enum=['evet','hayır','belirsiz']) for k in keys})
                typed=ask('Soruya göre dalın istediği belirli türü düşün. Her ad için ayrı karar ver. '
                          'Adın kendisi veya yanındaki cümle o türün belirli bir örneği olduğunu '
                          'açıkça gösteriyorsa evet. Yalnızca ilişkili veya başka tür ise hayır. '
                          'Adından ya da cümlesinden türü anlaşılmıyorsa belirsiz. '
                          'Bir listede bulunmak tek başına kanıt değildir.',
                          dict(soru=question,dal=topic,adaylar={k:dict(ad=v['ad'],alıntı=v['metin'])
                                                             for k,v in data.items()}),schema)
                result={k:{'evet':'uygun','hayır':'yanlış tür'}.get(v,'belirsiz') for k,v in typed.items() if isinstance(v,str)}
            else:
                result=ask('Her adayı diğerlerinden bağımsız sınıflandır. '
                       'uygun: sorunun istediği türden, adı belli bir yanıt. '
                       'yanlış tür: istenen türden değil. '
                       'başka yer veya konu: metin, adayın sorudaki yer veya konu dışında '
                       'olduğunu gösteriyor ya da sayfa başka bir yeri anlatıyor. '
                       'genel ifade veya başlık: özel ad değil, sayfa ya da bölüm başlığı. '
                       'belirsiz: karar verilemiyor. Sayfa sorudaki konuyu listeliyorsa '
                       'metinde konumun ayrıca yazmaması eleme nedeni değildir.',
                       dict(soru=question,sayfa=b.get('title','')[:120],adres=b['url'][:120],
                            adaylar=data),schema)
            for k,name in zip(keys,part):
                reason=result.get(k)
                reason=reason if reason in REASONS else 'belirsiz'
                review.append(dict(label=name,reason=reason,verdict=REASONS[reason]))
        b['review']=review
        b['labels']=[r['label'] for r in review if r['verdict']=='kabul']
        b['rejected']=[r['label'] for r in review if r['verdict']=='ret']
        b['uncertain']=[r['label'] for r in review if r['verdict']=='belirsiz']
        print('review',b['url'][:46],len(b['labels']),'kabul',len(b['rejected']),'ret',
              len(b['uncertain']),'belirsiz',flush=True)


def followup(entries):
    for e in entries:
        if e['support']>=2 and re.fullmatch(r'[\w -]{3,55}',e['label']):
            return e['label']
    return None


def research(question,path):
    if not 1<=len(question)<=180 or not words(question):
        raise ValueError('Geçersiz soru')
    run=search(question,plan(question))
    batches=collect(run)
    judge_batches(question,batches)
    entries=grounded(batches,question)
    focus=followup(entries)
    extra=search(focus,plan(focus),budget=2) if focus else None
    state=dict(run=run,batches=batches,entries=entries,focus=focus,extra=extra)
    save(path.with_suffix('.state.json'),state)
    return state


def focus_rows(page,focus):
    rows=page['rows']
    structured = [r for r in rows if r['tag']=='metadata' and norm(focus)==norm(r['title'])]
    if structured:
        return structured[:35]
    body=[r for r in rows if r['tag']!='metadata']
    if not any(mentions(focus,r['text']) for r in body):
        return []
    if mentions(focus,page['title']):
        return [r for r in body[:35] if len(r['text'])<700]
    return [r for r in body if mentions(focus,r['text']) and len(r['text'])>len(focus)+12][:4]


def relations(focus,rows):
    roles=['Bileşenler','Birlikte anılanlar','Konum','Kurum veya işletme','Özellikler']
    schema=dict(type='object',properties={r:dict(type='array',items=LABEL,maxItems=22)
                                          for r in roles},required=roles)
    snippets=[]
    for row in rows:
        if sum(map(len,snippets))+len(row['text'])>3600:
            break
        snippets.append(row['text'])
    data=ask('Odak kavramının açıkça belirtilen ilişkilerini çıkar. Kısa isimleri tek tek '
             'metindeki biçimiyle yaz. Sayı, miktar, ölçü, talimat ve sıfatları çıkar. '
             'Aynı listedeki diğer konular ilişki değildir. Boş alanları [] bırak.',
             dict(odak=focus,metin=snippets),schema)
    for role in roles:
        for label in data[role]:
            if len(label.strip())<2 or mentions(label,focus):
                continue
            evidence=next((s for s in snippets if mentions(label,s)),None)
            if evidence:
                yield dict(level='dal',role=role,label=label,evidence=evidence)


def finish(state,path):
    run,focus,extra=state['run'],state['focus'],state['extra']
    sources=[]
    entries=state['entries']
    audit=state.get('claims',[])
    runs=[run]+([extra] if extra else [])
    pages=[p for stage in runs for p in stage['pages']]
    eligible = [i for i,p in enumerate(pages) if focus and focus_rows(p,focus)]
    eligible.sort(key=lambda i: not mentions(focus,pages[i]['title']))
    for i,p in enumerate(pages):
        sources.append({k:p[k] for k in ('name','url','host')})
        if 'claims' not in state and i in eligible[:6]:
            rows=focus_rows(p,focus)
            if rows:
                claims=list(relations(focus,rows))
                print(p['host'],len(claims),flush=True)
                for c in claims:
                    audit.append(dict(c,source=i))
    if 'claims' not in state:
        state['claims']=audit
        save(path.with_suffix('.state.json'),state)
    source=dict(question=run['question'],focus=focus or '',sources=sources,
                entries=entries,model=MODEL)
    report=build(source,[]) if entries else source
    publish(state,path,report,audit)


def normalize_claims(audit):
    # Only strip quantity prefixes when another source provides the shorter name.
    names = defaultdict(set)
    prefixes = defaultdict(set)
    for c in audit:
        label=norm(c['label'])
        names[label].add(c['source'])
        parts=label.split()
        if re.match(r'^(?:[0-9¼½¾]|yarım |bir )',label):
            for n in range(2,min(4,len(parts))):
                prefixes[tuple(parts[1:n])].add(parts[n])
    for c in audit:
        label = norm(c['label'])
        if re.match(r'^(?:[0-9¼½¾]|yarım |bir )',label):
            parts = label.split()
            for i in range(1,min(4,len(parts))):
                if i>1 and len(prefixes[tuple(parts[1:i])])<2:
                    continue
                suffix = ' '.join(parts[i:])
                if names.get(suffix,set()) - {c['source']}:
                    c['original_label']=c['label']
                    c['label']=suffix
                    break
    groups=defaultdict(list)
    for c in audit:
        groups[c['source'],norm(c['label'])].append(c)
    votes=defaultdict(set)
    for (_,label),claims in groups.items():
        if len({c['role'] for c in claims})==1:
            votes[label].add(claims[0]['role'])
    for (_,label),claims in groups.items():
        if len({c['role'] for c in claims})>1 and len(votes[label])==1:
            for c in claims:
                if c['role'] not in votes[label]:
                    c['rejected_role']=c['role']
                    c['role']=None
    return audit


def publish(state,path,report,audit):
    from resolve_roles import arbitrate
    from bs4 import BeautifulSoup
    run,extra=state['run'],state['extra']
    runs=[run]+([extra] if extra else [])
    pages=[p for stage in runs for p in stage['pages']]
    sources=[{k:p[k] for k in ('name','url','host')} for p in pages]
    detail,conflicts=arbitrate(normalize_claims(audit),sources)
    report['entries']=[r for r in report['entries'] if r['level']=='ana']
    for r in detail:
        r['category']=r['group']
        r['originals']=[dict(label=r['label'],evidence=dict(r['evidence']))]
    report['entries']+=detail
    used=sorted({int(i) for r in report['entries'] for i in r['evidence']})
    for r in report['entries']:
        for obj in [r,*r['originals']]:
            obj['evidence']={str(used.index(int(i))):s for i,s in obj['evidence'].items()}
    report['sources']=[sources[i] for i in used]
    for c in audit:
        c['url']=pages[c['source']]['url']
        c['source']=used.index(c['source']) if c['source'] in used else None
    report['relation_audit']=audit
    report['conflicts']=conflicts
    report['search']=[{k:v for k,v in stage.items() if k!='pages'} for stage in runs]
    report['reviews']=[dict(url=b['url'],review=b.get('review'),rejected=b.get('rejected',[]),
                            uncertain=b.get('uncertain',[]))
                       for b in state['batches']]
    save(path,report)
    visible=[r for r in report['entries'] if r['level']=='ana' or r['support']>=2]
    soup=BeautifulSoup(render_categories(dict(report,entries=visible)),'html.parser')
    review=soup.new_tag('details')
    review.append(soup.new_tag('summary'))
    review.summary.string='Tek yayınlı ayrıntılar · inceleme bekliyor'
    for row in detail:
        if row['support']!=1:
            continue
        i=next(iter(row['evidence']))
        link=soup.new_tag('a',href=report['sources'][int(i)]['url'])
        link.string=row['label']
        review.append(link)
        review.append(' · ')
    if review.a:
        soup.select_one('#focus').append(review)
    focus=report['focus']
    entries=report['entries']
    if not focus or not detail:
        soup.select_one('#focus').decompose()
        for link in soup.select('a[href="#focus"]'):
            link.unwrap()
    if not entries:
        soup.select_one('#ana p').string='Metinde doğrulanabilen bir yanıt bulunamadı.'
    history=soup.new_tag('details')
    history.append(soup.new_tag('summary'))
    history.summary.string='Arama geçmişi ve kaynak seçimi'
    for stage in runs:
        for q in stage['queries']:
            line=soup.new_tag('p')
            line.string=f"{q['provider']} · {q['query']} · {q.get('count',q.get('error'))}"
            history.append(line)
        for c in stage['candidates']:
            line=soup.new_tag('p')
            url=c.get('url',c['link'])
            status='Kaynak' if any(s['url']==url for s in report['sources']) else (
                'Kanıt seçilmedi' if c['status']=='read' else 'Atlandı · '+c['status'])
            line.string=status+' · '+c['title'][:100]
            history.append(line)
    soup.main.append(history)
    path.with_suffix('.html').write_text(str(soup))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('question')
    parser.add_argument('output',type=Path)
    parser.add_argument('--resume',action='store_true')
    args=parser.parse_args()
    path=args.output
    state=json.loads(path.with_suffix('.state.json').read_text()) if args.resume else research(args.question,path)
    if state['run']['question']!=args.question:
        parser.error('Kayıt başka bir soruya ait')
    finish(state,path)

