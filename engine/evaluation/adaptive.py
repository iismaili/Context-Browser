"""Adaptive research with expiring, stage-specific local results."""
import argparse
from collections import Counter
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from time import time, perf_counter

from bs4 import BeautifulSoup
from autonomous import (MODEL, build, collect, focus_rows, grounded, judge_batches,
                        key, mentions, normalize_claims, plan, relations, save, search, words)
from resolve_roles import arbitrate
from context_links import links
from open_relations import discover
from entity_review import check_entities, route_lists, list_rows


class Cache:
    def __init__(self, folder, ttl, refresh=False):
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.db = sqlite3.connect(folder/'research.sqlite')
        self.db.execute('CREATE TABLE IF NOT EXISTS cache (id TEXT PRIMARY KEY, ts REAL, data TEXT)')
        self.ttl, self.refresh = ttl, refresh
        self.hits, self.misses = Counter(), Counter()
        with self.db:
            self.db.execute('DELETE FROM cache WHERE ts < ?', (time()-604800,))

    @staticmethod
    def digest(stage, args):
        raw = json.dumps(['v1', MODEL, stage, args], sort_keys=True, ensure_ascii=False)
        return hashlib.sha256(raw.encode()).hexdigest()

    def forget(self, stage=None, args=None):
        """Delete one stored result, or everything; the freed file pages are overwritten too."""
        self.db.execute('PRAGMA secure_delete=ON')
        with self.db:
            if stage is None:
                self.db.execute('DELETE FROM cache')
            else:
                self.db.execute('DELETE FROM cache WHERE id=?',(self.digest(stage,args),))

    def get(self, stage, args, compute):
        digest = self.digest(stage,args)
        row = self.db.execute('SELECT ts,data FROM cache WHERE id=?',(digest,)).fetchone()
        if row and not self.refresh and 0 <= time()-row[0] < self.ttl:
            try:
                value = json.loads(row[1])
            except ValueError:
                pass
            else:
                if stage!='search' or value['pages'] or time()-row[0]<600:
                    self.hits[stage] += 1
                    return value
        self.misses[stage] += 1
        value = compute()
        if self.ttl and (stage!='search' or value['pages'] or any(q.get('count',0)>0 for q in value.get('queries',[]))):
            with self.db:
                self.db.execute('REPLACE INTO cache VALUES(?,?,?)',
                                (digest,time(),json.dumps(value,ensure_ascii=False)))
        return value


def emit(cache, stage, **data):
    callback = vars(cache).get('progress')
    if callback:
        callback(stage, **data)


def lookup(cache, query, budget):
    def fetch():
        if not vars(cache).get('progress'):
            return search(query,plan(query),budget=budget)
        from concurrent.futures import ThreadPoolExecutor
        from auto_search import search_searxng
        original=query.strip(' ?!')
        def initial():
            results=search_searxng(original)['results']
            if results:
                emit(cache,'search',titles=[r['title'] for r in results[:4]])
            return results
        with ThreadPoolExecutor(1) as pool:
            future=None
            if 2<=len(original)<=150 and not re.search(r'[:/!@]',original):
                future=pool.submit(initial)
            return search(query,plan(query),budget=budget,initial=future,notify=cache.progress)
    return cache.get('search',[query,budget],fetch)


def root(cache, question):
    run=lookup(cache,question,5)
    batches=[]
    for page in run['pages']:
        def extract():
            batch=collect(dict(run,pages=[page]))
            preview=grounded(batches+batch,question)
            if preview:
                emit(cache,'preview',entries=preview,pages=run['pages'])
            judge_batches(question,batch)
            return batch[0]
        batches.append(cache.get('extract-v2',[question,run['plan'],page],extract))
        emit(cache,'answers',entries=grounded(batches,question),pages=run['pages'])
    entries=grounded(batches,question)
    sources=[{k:p[k] for k in ('name','url','host')} for p in run['pages']]
    source=dict(question=question,focus='',entries=entries,sources=sources,model=MODEL)
    report=cache.get('graph-v2',source,lambda:build(deepcopy(source),[])) if entries else source
    return run,batches,report

def queue_for(entries,depth,parent=''):
    queue=[]
    for row in entries:
        label=row['label'].strip()
        if (row['support']<2 or not re.fullmatch(r'[\w -]{3,55}',label)
                or not words(label) or label.startswith('-')):
            continue
        # Reward independent support, then longer names over vague single words.
        score=10*min(5,row['support'])+min(3,len(words(label)))-12*(depth-1)
        queue.append(dict(label=label,parent=parent,depth=depth,score=score,
                          support=row['support']))
    return queue


def inspect_branch(cache,focus,pages,target,lists=None):
    if lists is None:
        lists={}
    eligible=[]
    for i,p in enumerate(pages):
        aliases=[r['title'] for r in p['rows'] if r['tag']=='metadata' and key(r['title'])==key(focus)]
        rows=focus_rows(p,aliases[0] if aliases else focus)
        if rows:
            eligible.append((i,rows))
    eligible.sort(key=lambda pair:(not mentions(focus,pages[pair[0]]['title']),
                                   pair[1][0]['tag']!='metadata'))
    audit=[]
    result,conflicts=[],[]
    seen=set()
    texts=set()
    for i,rows in eligible:
        if pages[i]['host'] in seen or tuple(r['text'] for r in rows) in texts:
            continue
        seen.add(pages[i]['host'])
        texts.add(tuple(r['text'] for r in rows))
        claims=cache.get('relations',[focus,rows],lambda:list(relations(focus,rows)))
        checked=check_entities(cache,claims)
        audit.extend(dict(r,source=i) for r in route_lists(checked,i,lists))
        result,conflicts=arbitrate(normalize_claims(deepcopy(audit)),pages)
        emit(cache,'detail',rows=result,entity_lists=list_rows(lists),pages=pages,checked=len(seen))
        if len(seen)>=6 or (sum(e['support']>=2 for e in result)>=target and
                            not any(not c['winner'] for c in conflicts)):
            break
    return result,conflicts,len(seen)


def entity_jobs(context, parent, depth):
    # A proper name repeated independently in the text is a stronger pivot
    # than a generic attribute. Never submit operators or URLs as queries.
    for row in context:
        name=row['label']
        if not re.fullmatch(r'[A-ZÇĞİÖŞÜ][a-zA-ZçÇğĞıİöÖşŞüÜ -]{2,54}',name):
            continue
        if not mentions(name,parent) or key(name)==key(parent):
            continue
        yield dict(label=name,parent=parent,depth=depth,score=80,
                   support=len(row['evidence']),entity=True)


def describe(cache,focus,pages,rows,entity=False):
    found=discover(cache,focus,pages,9 if entity else 6)
    # Narrow sentence questions can recover targets omitted by free extraction.
    extra=[] if entity else links(cache,focus,pages)
    known={key(r['label']) for r in rows+extra}
    result=list(extra)
    for item in found:
        k=key(item['label'])
        if k in known or any(mentions(r['label'],item['label']) for r in result):
            continue
        known.add(k)
        result.append(item)
    return result


def explore(cache,question,limit=3,depth=2,target=4):
    start=perf_counter()
    if not 1<=len(question)<=180 or not words(question):
        raise ValueError('Geçersiz soru')
    run,batches,report=root(cache,question)
    pages=run['pages'][:]
    emit(cache,'categories',entries=report['entries'],pages=pages)
    queue=queue_for(report['entries'],1) if depth else []
    visited={key(question)}
    branches=[]
    lists={}
    history=[run]
    while queue and len(branches)<limit:
        queue.sort(key=lambda t:(t['depth'],-t['score']))
        job=queue.pop(0)
        focus=job['label']
        if key(focus) in visited:
            continue
        visited.add(key(focus))
        query=focus if job.get('entity') else (job['parent']+' '+focus).strip()
        print('Dal',query,job['score'],flush=True)
        emit(cache,'branch',label=focus)
        stage=lookup(cache,query,2)
        history.append(stage)
        if not stage['pages'] and not job['parent']:
            row=next(r for r in report['entries'] if r['label']==focus)
            alternate=next((r['label'] for r in row.get('originals',[])
                            if key(r['label'])!=key(focus) and re.fullmatch(r'[\w -]{3,55}',r['label'])),None)
            if alternate:
                print('Alternatif ad',alternate,flush=True)
                job['alternate']=alternate
                stage=lookup(cache,alternate,2)
                history.append(stage)
        urls={p['url'] for p in pages}
        pages.extend(p for p in stage['pages'] if p['url'] not in urls)
        if job.get('entity'):
            allowed={p['url'] for p in stage['pages']}
            scope=[p if p['url'] in allowed else dict(p,rows=[]) for p in pages] if allowed else pages
            context=describe(cache,focus,scope,[],entity=True)
            if context:
                branches.append(dict(**job,query=query,entries=[],context=context,conflicts=[],
                                 checked=len(allowed),verified=0,reason='konu ağacı'))
            emit(cache,'ready',branches=branches,pages=pages)
            continue
        if job['parent']:
            scoped=[p for p in stage['pages'] if any(mentions(focus,r['text']) and
                    mentions(job['parent'],r['text']+' '+r['title']) for r in p['rows'])]
            # Keep evidence IDs aligned with the overall source list.
            allowed={p['url'] for p in scoped}
            scope=[p if p['url'] in allowed else dict(p,rows=[]) for p in pages]
        else:
            scope=pages
        rows,conflicts,count=inspect_branch(cache,job.get('alternate',focus),scope,target,lists)
        verified=[r for r in rows if r['support']>=2]
        gap=target-len(verified)
        unresolved=sum(not c['winner'] and sum(c['votes'].values())>=2 for c in conflicts)
        reason='hedef' if gap<=0 and not unresolved else 'derinlik sınırı'
        if (gap>0 or unresolved) and job['depth']<depth:
            disputes=[dict(label=c['label'],support=sum(c['votes'].values()))
                      for c in conflicts if not c['winner'] and sum(c['votes'].values())>=2]
            children=queue_for(disputes or (verified if gap>0 else []),job['depth']+1,focus)
            for child in children:
                child['score']+=min(8,max(0,gap)+2*unresolved)
            queue.extend(children)
            reason='alt adaylar' if children else 'yeterli kanıt yok'
        context=describe(cache,focus,scope,rows) if not job['parent'] else []
        if context and job['depth']<depth:
            queue.extend(entity_jobs(context,focus,job['depth']+1))
        branches.append(dict(**job,query=query,entries=rows,context=context,conflicts=conflicts,
                             checked=count,verified=len(verified),reason=reason))
        emit(cache,'ready',branches=branches,pages=pages)
        print(focus,len(verified),reason,flush=True)
    for branch in branches:
        if branch['reason']=='alt adaylar':
            branch['reason']='alt dal incelendi' if any(b['parent']==branch['label'] for b in branches) else 'dal bütçesi doldu'
    report['branches']=branches
    report['entity_lists']=list_rows(lists)
    report['focus']=branches[0]['label'] if branches else ''
    report['sources']=[{k:p[k] for k in ('name','host','url')} for p in pages]
    report['search']=[{k:v for k,v in item.items() if k!='pages'} for item in history]
    report['reviews']=[{k:v for k,v in b.items() if k!='blocks'} for b in batches]
    report['pending']=[j for j in queue if key(j['label']) not in visited]
    report['stats']=dict(seconds=round(perf_counter()-start,4),hits=dict(cache.hits),
                         misses=dict(cache.misses),limit=limit,depth=depth,target=target)
    return report

from graph_view import render

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('question')
    parser.add_argument('output',type=Path)
    parser.add_argument('--cache',type=Path,default=Path('.research-cache'))
    parser.add_argument('--ttl',type=int,default=86400)
    parser.add_argument('--refresh',action='store_true')
    parser.add_argument('--limit',type=int,default=3)
    parser.add_argument('--depth',type=int,default=2)
    parser.add_argument('--target',type=int,default=4)
    args=parser.parse_args()
    if not (0<=args.limit<=10 and 0<=args.depth<=4 and 1<=args.target<=30 and 0<=args.ttl<=604800):
        parser.error('limit 0–10, depth 0–4, target 1–30, ttl 0–604800')
    cache=Cache(args.cache,args.ttl,args.refresh)
    try:
        result=explore(cache,args.question,args.limit,args.depth,args.target)
        save(args.output,result)
        args.output.with_suffix('.html').write_text(render(result))
        print(result['stats'])
    finally:
        cache.db.close()

