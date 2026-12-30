"""One user-selected topic per worker. No recursion or depth counter."""
import json
import re
import sys
from pathlib import Path
from time import perf_counter
from bs4 import BeautifulSoup
from adaptive import Cache, lookup, render
from progressive import atomic
from open_relations import discover, sentences
from verify_graph import norm, mentions


def publisher(host):
    parts=host.lower().strip('.').split('.')
    size=3 if parts[-1]=='tr' and len(parts)>2 and parts[-2] in ('com','edu','gov','org','net','bel') else 2
    return '.'.join(parts[-size:])


def select_pages(topic,pages):
    ranked=[]
    for p in pages:
        choices=sentences(topic,[p],6)
        # A prefix of a longer proper name is not the subject of that sentence.
        choices=[entry for entry in choices if not (
            norm(entry[2]).startswith(norm(topic)+' ') and
            re.match(r' [A-ZÇĞİÖŞÜ][a-zçğıöşü]+',entry[2][len(topic):]))]
        if not choices:
            continue
        title=norm(p.get('title',''))
        exact=title.split(' - ')[0].strip()==norm(topic)
        rest=' '.join(norm(t).replace(norm(topic),'') for _,_,t in choices)
        turkish=bool(re.search('[ğış]|\b(?:bir|ve|ile|olan)\b',rest))
        score=15*p['host'].startswith('tr.')+10*turkish+4*exact+2*title.startswith(norm(topic))+min(3,len(choices))
        if title.startswith(norm(topic)+' (') or title.startswith(norm(topic)+' - '):
            score+=3
        ranked.append((score,p,choices))
    seen=set()
    hosts=set()
    for _,page,choices in sorted(ranked,key=lambda x:-x[0]):
        host=publisher(page['host'])
        if host in hosts:
            continue
        fresh=[t for _,_,t in choices if norm(t) not in seen]
        if not fresh:
            continue
        seen.update(map(norm,fresh))
        hosts.add(host)
        yield dict(page,rows=[dict(tag='p',text=t) for t in fresh])


def seed_rows(seed,topic):
    rows=[]
    for branch in seed.get('branches',[]):
        if norm(branch['label'])==norm(topic):
            rows.extend(e for e in branch['entries'] if e['support']>=2)
            rows.extend(branch.get('context',[]))
    for group in seed.get('entity_lists',[]):
        if norm(group['label'])==norm(topic):
            rows.extend(dict(e,group='Adaylar') for e in group['entries'])
    for row in seed.get('entries',[]):
        if norm(row.get('category',''))==norm(topic):
            rows.append(dict(row,group='Adaylar'))
    return rows


def merge(rows, item, sources):
    for row in rows:
        same=norm(row['label'])==norm(item['label'])
        base=norm(row['group'])
        related=mentions(base,item['group']) or mentions(item['group'],base)
        suffix=norm(row['label'])[len(norm(item['label'])):].strip()
        if suffix and suffix in {base+ending for ending in ('ı','i','u','ü','sı','si','su','sü')}:
            related=norm(item['group']).endswith(suffix)
        shortened=norm(row['label']).startswith(norm(item['label'])+' ') and bool(suffix)
        if not same and not (related and shortened):
            continue
        if related:
            hosts={publisher(sources[int(i)]['host']) for i in row['evidence']}
            for i,t in item['evidence'].items():
                if publisher(sources[int(i)]['host']) not in hosts and norm(t) not in map(norm,row['evidence'].values()):
                    row['evidence'][str(i)]=t
        return
    rows.append(item)


def research(cache,topic,seed,notify,query=None):
    start=perf_counter()
    sources=list(seed.get('sources',[]))
    rows=[]
    if query and query!=topic and query.endswith(' '+topic):
        owner=query[:-len(topic)-1]
        for row in seed_rows(seed,owner):
            if row['group']==topic or (topic=='İçindekiler' and row['group']=='Bileşenler'):
                merge(rows,row,sources)
    for row in seed_rows(seed,topic):
        merge(rows,row,sources)
    checked=[]
    def publish(done=False):
        notify(dict(topic=topic,rows=rows,sources=sources,checked=checked,
                    seconds=round(perf_counter()-start,2),done=done))
    publish()
    pages=lookup(cache,query or topic,2)['pages'][:]
    selected=list(select_pages(topic,pages))
    if len(selected)<2:
        pages.extend(lookup(cache,(query or topic)+' hakkında',3)['pages'])
        selected=list(select_pages(topic,pages))
    for page in selected[:5]:
        idx=next((i for i,s in enumerate(sources) if s['url']==page['url']),len(sources))
        if idx==len(sources):
            sources.append({k:page[k] for k in ('url','host','name')})
        findings=discover(cache,topic,[page],4)
        checked.append(page['host'])
        for row in findings:
            role=norm(row['group'])
            if (role in ('malzemeler','içindekiler','bileşenler') and any(r['group']=='Bileşenler' for r in rows)) or role.split()[-1]==norm(row['label']):
                continue
            if norm(row['label']) in norm(topic).split() and not mentions(row['label'],norm(next(iter(row['evidence'].values()))).replace(norm(topic),'')):
                continue
            row['evidence']={str(idx):row['evidence'][0]}
            merge(rows,row,sources)
        publish()
        used={publisher(sources[int(i)]['host']) for row in rows for i in row['evidence']}
        if len(checked)>=3 and len(used)>=2 and len(rows)>=3:
            break
    publish(True)


def page_html(data):
    topic=data['topic']
    rows=data['rows']
    sources=data['sources']
    used={publisher(sources[int(i)]['host']) for row in rows for i in row['evidence']}
    rows=[dict(r,group='İçindekiler') if r['group']=='Bileşenler' else r for r in rows]
    report=dict(question=topic,sources=sources,entries=[],branches=[
        dict(label=topic,entries=[r for r in rows if r['group']=='İçindekiler' and r.get('support',0)>=2],
             context=[r for r in rows if r['group']!='İçindekiler' or r.get('support',0)<2],reason='')])
    doc=BeautifulSoup(render(report),'html.parser')
    doc.select_one('#root').decompose()
    detail=doc.select_one('#d0')
    detail['id']='root'
    detail.select_one('.back').decompose()
    if not rows:
        detail.clear()
        title=doc.new_tag('h2')
        title.string=topic
        detail.append(title)
    status='Tamamlandı' if data['done'] else 'Kaynaklar inceleniyor…'
    message=f"{status} · {len(data['checked'])} site incelendi · Önceki bulgularla toplam {len(used)} kaynak site · {data['seconds']} sn"
    if data['done'] and len(used)<2:
        message+=' · Birden fazla kaynaktan yeterli kanıt bulunamadı.'
    banner=doc.new_tag('p',role='status')
    banner.string=message
    detail.insert(0,banner)
    if not data['done']:
        doc.meta.insert_after(doc.new_tag('meta',attrs={'http-equiv':'refresh','content':'2'}))
    return str(doc)


if __name__=='__main__':
    topic,query,seed_path,cache_path,output=sys.argv[1:]
    path=Path(output)
    seed=json.loads(Path(seed_path).read_text()) if Path(seed_path).is_file() else {}
    cache=Cache(Path(cache_path),86400)
    def save(data):
        atomic(path.with_suffix('.html'),page_html(data))
        if data['done']:
            atomic(path,json.dumps(data,ensure_ascii=False))
    try:
        research(cache,topic,seed,save,query)
    finally:
        cache.db.close()
