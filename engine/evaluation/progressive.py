"""Progressive local graph. HTML is readable during the worker's lifetime."""
from pathlib import Path
from time import perf_counter
from html import escape
import argparse
import json
import os
import subprocess
import sys
import tempfile

from adaptive import Cache, explore, render


def atomic(path, text):
    with tempfile.NamedTemporaryFile('w',dir=path.parent,delete=False,encoding='utf8') as f:
        f.write(text)
    os.replace(f.name,path)


def timeline(events):
    if not events:
        return ''
    labels=dict(start='Soru',search='Arama başlıkları',source='İlk sayfa',
                preview='İlk geçici adaylar',answers='İlk çok kaynaklı yanıt',
                categories='Kategoriler',ready='Dal tamamlandı',done='Bitiş')
    rows=[]
    seen=set()
    for event in events:
        name=event['stage']
        if name not in labels or (name in seen and name!='ready'):
            continue
        if name=='answers' and not event['supported']:
            continue
        seen.add(name)
        title=labels[name] if name!='ready' else event['label']
        t=event['seconds']
        ratio=100*t/max(.0001,events[-1]['seconds'])
        rows.append(f'<div style="display:grid;grid-template-columns:minmax(100px,1fr) 2fr 80px;gap:10px;padding:6px 0">'
                    f'{escape(title)}<div style="align-self:center;background:#262930;border-radius:8px">'
                    f'<div style="width:{ratio:.3f}%;min-width:3px;height:9px;background:#b6a0ff;border-radius:8px"></div></div>'
                    f'<div style="text-align:right">{t:.3f} sn</div></div>')
    return '<details><summary>Araştırma zaman çizelgesi</summary>'+''.join(rows)+'</details>'


def attach_timeline(page,events):
    return page.replace('</html>',timeline(events)+'</html>')


class Live:
    def __init__(self,question,path):
        self.path=path
        self.start=perf_counter()
        self.events=[]
        self.report=dict(question=question,entries=[],sources=[],branches=[],stats=dict(hits={},seconds=0))
        self.label=None
        self.titles=[]
        self('start')

    def __call__(self,stage,**data):
        r=self.report
        if stage in ('source','search') and (self.label or any(e['stage']==stage for e in self.events)):
            return
        if stage=='search':
            self.titles=data['titles']
        if 'entries' in data:
            r['entries']=data['entries']
        if 'pages' in data:
            r['sources']=[{k:p[k] for k in ('url','host')} for p in data['pages']]
        if stage=='branch':
            self.label=data['label']
            r['branches'].append(dict(label=self.label,entries=[],checked=0,verified=0,reason='araştırılıyor'))
        if stage=='detail':
            rows=data['rows']
            r['branches'][-1].update(entries=rows,checked=data['checked'],
                                    verified=sum(x['support']>=2 for x in rows))
        if stage=='ready':
            r['branches']=list(data['branches'])
        if stage=='done':
            r=self.report=data['result']
        elapsed=round(perf_counter()-self.start,3)
        if stage!='done':
            r['stats']['seconds']=elapsed
        message={'start':'Arama başlatıldı','search':'İlk arama sonuçları · henüz incelenmedi',
                 'source':'İlk sayfa okundu','preview':'Geçici adaylar · tür kontrolü sürüyor',
                 'answers':'Kaynaklar değerlendiriliyor','categories':'Kategoriler hazır',
                 'branch':'Dal araştırılıyor','detail':'Ayrıntılar güncelleniyor','ready':'Dal incelendi',
                 'done':'Araştırma tamamlandı','error':'Araştırma durdu · son kayıt gösteriliyor'}[stage]
        if self.label and stage in ('branch','detail','ready'):
            message+=' · '+self.label
        if 'entity_lists' in data:
            r['entity_lists']=data['entity_lists']
        page=render(r)
        banner=f'<p role="status">{escape(message)} · {elapsed:.2f} sn</p>'
        if self.titles and not r['entries'] and stage not in ('done','error'):
            banner+='<ul>'+''.join('<li>'+escape(t[:100])+'</li>' for t in self.titles)+'</ul>'
        if stage not in ('done','error'):
            page=page.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="refresh" content="1">')
            if not r['branches']:
                page=page.replace('<details>','<details open>')
        page=page.replace('</header>','</header>'+banner)
        atomic(self.path.with_suffix('.html'),page)
        event=dict(stage=stage,seconds=round(perf_counter()-self.start,4),label=self.label,
                   entries=len(r['entries']),supported=sum(x['support']>=2 for x in r['entries']),
                   details=sum(len(b['entries']) for b in r['branches']))
        self.events.append(event)
        atomic(self.path.with_suffix('.events.json'),json.dumps(self.events,ensure_ascii=False,indent=2))
        if stage=='done':
            atomic(self.path.with_suffix('.html'),attach_timeline(page,self.events))
        print(event,flush=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('question')
    parser.add_argument('output',type=Path)
    parser.add_argument('--cache',type=Path,default=Path('.research-cache'))
    parser.add_argument('--limit',type=int,choices=range(11),default=4)
    parser.add_argument('--background',action='store_true')
    args=parser.parse_args()
    if args.output.suffix!='.json':
        parser.error('Çıktı .json olmalı')
    if args.background:
        with args.output.with_suffix('.log').open('w') as log:
            proc=subprocess.Popen([sys.executable,'-B',__file__,args.question,str(args.output),
                                  '--cache',str(args.cache),'--limit',str(args.limit)],
                                  stdin=subprocess.DEVNULL,stdout=log,stderr=log,start_new_session=True)
            print(proc.pid)
        return
    live=Live(args.question,args.output)
    try:
        cache=Cache(args.cache,86400)
        try:
            cache.progress=live
            result=explore(cache,args.question,args.limit)
            live('done',result=result)
            result['timeline']=live.events
            atomic(args.output,json.dumps(result,ensure_ascii=False,indent=2))
        finally:
            cache.db.close()
    except (Exception,KeyboardInterrupt):
        live('error')
        raise


if __name__=='__main__':
    main()

