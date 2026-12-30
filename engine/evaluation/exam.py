"""Fixed quality exam for the answers and summaries of the research engine.

  exam.py collect            freeze the pages of every question (needs SearXNG and internet)
  exam.py run NAME [ele]     answer every question from the frozen pages (needs the local model);
                             "ele" first leaves out pages about another subject
  exam.py sift ayar          measure hiding pages about another subject (or: sift ayrılmış)
  exam.py ask ayar           questions to a map: right, wrong and withheld answers (or: ask ayrılmış, ask son)
  exam.py report NAME...     compare runs with the judgements in exam/judgements.json

Pages stay the same between runs, so a difference comes from the code. Replies of the model are kept
by prompt: a run asks only what changed. Questions marked "holdout" are not used while tuning.
"""
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlencode
from urllib.request import urlopen
from concurrent.futures import ThreadPoolExecutor

import answer_pages
import autonomous
import bartin_evidence
import page_question
import relevance
import summary
from auto_search import host, read_page

HOME=Path(__file__).resolve().parent/'exam'
PAGES=HOME/'pages.json.gz'
PER_QUESTION=3
SKIP=('youtube.','facebook.','instagram.','twitter.','x.com','pinterest.','tiktok.','reddit.')


def questions():
    return json.loads((HOME/'questions.json').read_text())


def collect():
    old=json.loads(gzip.decompress(PAGES.read_bytes())) if PAGES.exists() else {}

    def read(result):
        try:
            url,rows=read_page(result['url'])
            text=sum(len(r['text']) for r in rows if r['tag']!='metadata')
            return dict(title=result['title'][:300],url=url,snippet=(result.get('content') or '')[:2000],
                        rows=rows[:600]) if len(rows)>=5 and text>=800 else None
        except Exception:  # Any page may refuse or break; the next result takes its place.
            return None
    def gather(q):
        url='http://127.0.0.1:8888/search?'+urlencode(dict(q=q['question'],format='json'))
        with urlopen(url,timeout=20) as response:
            found=json.load(response)['results']
        found=[r for r in found if r['url'].startswith('http') and not any(s in r['url'] for s in SKIP)]
        kept={}
        for result in found[:9]:
            page=read(result) if len(kept)<PER_QUESTION else None
            if page:
                kept.setdefault(host(page['url']),page)
        return q,list(kept.values())
    todo=[q for q in questions() if len(old.get(str(q['id']),[]))<PER_QUESTION]
    with ThreadPoolExecutor(4) as pool:
        for q,pages in pool.map(gather,todo):
            if len(pages)>=len(old.get(str(q['id']),[])):
                old[str(q['id'])]=pages
            print(q['id'],q['question'],[host(p['url']) for p in old[str(q['id'])]],flush=True)
            PAGES.write_bytes(gzip.compress(json.dumps(old,ensure_ascii=False).encode()))


class Memory:
    """Replies by prompt, appended to a file so an interrupted run goes on where it stopped."""
    def __init__(self,path):
        self.path=path
        self.known=dict(json.loads(line) for line in path.open()) if path.exists() else {}
        self.model=bartin_evidence.ask
        self.asked=0

    def __call__(self,*request):
        key=hashlib.sha256(json.dumps(request,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
        if key not in self.known:
            self.asked+=1
            self.known[key]=self.model(*request)
            with self.path.open('a') as file:
                file.write(json.dumps([key,self.known[key]],ensure_ascii=False)+'\n')
        return self.known[key]


def explained(label,quote):
    """The passage says something about the name: at least four words of its own."""
    own=[w for w in answer_pages.words(quote) if w not in set(answer_pages.words(label))]
    return len(own)>=4


def evidence(pages):
    """The passages Context Browser sends for a summary (summaryEvidence in summary-model.ts)."""
    names={}
    for n,page in enumerate(pages):
        for a in page['answers']:
            if len(a['quote'])>len(a['label'])+12:
                names.setdefault(autonomous.key(a['label']),{}).setdefault(n,a)
    items,texts,count=[],set(),[0]*len(pages)

    def add(n,label,text,**more):
        if text not in texts:
            texts.add(text)
            count[n]+=1
            items.append(dict(label=label,text=text[:600],page=n,**more))

    def add_name(name,among=None):
        found=names.pop(name)
        n=among if among is not None else min(found,key=lambda n:count[n])
        add(n,found[n]['label'],found[n]['quote'])
    for n,p in enumerate(pages):
        bare=[a['label'] for a in p['answers'] if autonomous.key(a['label']) not in names and ', ' not in a['label']]
        if len(names)<6 and len(bare)>=3:
            add(n,p['title'][:300],summary.LISTED+', '.join(bare[:6])+'.',direct=True)
    points=[(i,n,s) for n,p in enumerate(pages) for i,s in enumerate(p.get('points',[]))]
    if len(names)<6:
        for _,n,s in sorted(points):
            add(n,pages[n]['title'][:300],s,direct=True)
    for name in sorted((k for k in names if len(names[k])>1),key=lambda k:-len(names[k])):
        add_name(name)
    while names:
        n=min({n for found in names.values() for n in found},key=lambda n:count[n])
        add_name(next(k for k,found in names.items() if n in found),n)
    if len(items)<3 and not any(i['text'].startswith(summary.LISTED) for i in items):
        for n,p in enumerate(pages):
            if len(p['snippet'])>=60:
                add(n,p['title'][:300],p['snippet'])
    return items[:summary.MAX_ITEMS]


def run(name,mode=''):
    """With mode "ele" pages about another subject are left out first, as Context Browser does."""
    frozen=json.loads(gzip.decompress(PAGES.read_bytes()))
    memory=Memory(HOME/'replies.jsonl')
    autonomous.ask=memory
    (HOME/'runs').mkdir(exist_ok=True)
    results={}
    for q in questions():
        pages=[]
        found=frozen[str(q['id'])]
        off=relevance.off_topic(q['question'],[{f:p[f] for f in relevance.LIMITS} for p in found],memory) \
            if mode=='ele' else []
        for page in [p for i,p in enumerate(found) if i not in off]:
            got=answer_pages.read_answers(q['question'],q['topic'],page['title'],page['url'],page['snippet'],
                                          lambda url,page=page:(page['url'],page['rows']))
            pages.append(dict(title=page['title'],url=page['url'],snippet=page['snippet'],answers=got['answers'],
                              points=got.get('points',[])))
        items=evidence(pages)
        done=summary.overview(q['question'],items,memory) \
            if items else dict(sentences=[],questions=[])
        for s in done['sentences']:
            s['pages']=sorted({items[i]['page'] for i in s['sources']})
        results[str(q['id'])]=dict(pages=pages,summary=done,evidence=items)
        print(q['id'],q['question'],[len(p['answers']) for p in pages],len(done['sentences']),
              'model',memory.asked,file=sys.stderr,flush=True)
        (HOME/'runs'/f'{name}.json').write_text(json.dumps(results,ensure_ascii=False,indent=1))


def percent(part,whole):
    return f'%{100*part/whole:.0f}' if whole else '-'


def report(names):
    path=HOME/'judgements.json'
    known=json.loads(path.read_text()) if path.exists() else {}
    for title,keep in (('hepsi',lambda q:True),('ayrılmış sorular',lambda q:q['holdout'])):
        chosen=[q for q in questions() if keep(q)]
        print(f'\n{title}: {len(chosen)} soru')
        for name in names:
            data=json.loads((HOME/'runs'/f'{name}.json').read_text())
            answers=[(q,a) for q in chosen for p in data[str(q['id'])]['pages'] for a in p['answers']]
            told=[(q,a) for q,a in answers if explained(a['label'],a['quote'])]
            label=lambda q,a:known.get(f"{q['id']}|ad|{autonomous.key(a['label'])}")
            quote=lambda q,a:known.get(f"{q['id']}|alıntı|{autonomous.key(a['label'])}|{a['quote']}")
            marks=[label(q,a) for q,a in answers]
            quotes=[quote(q,a) for q,a in told if label(q,a)==1]
            sentences=[(q,s) for q in chosen for s in data[str(q['id'])]['summary']['sentences']]
            asked=[(q,t) for q in chosen for t in data[str(q['id'])]['summary']['questions']]
            good=[known.get(f"{q['id']}|cümle|{s['text']}") for q,s in sentences]
            fine=[known.get(f"{q['id']}|soru|{t}") for q,t in asked]
            sites=[len({p for s in data[str(q['id'])]['summary']['sentences'] for p in s['pages']}) for q in chosen]
            hit=sum(any(label(q,a)==1 for p in data[str(q['id'])]['pages'] for a in p['answers']) for q in chosen)
            print(f"  {name:12} cevap {len(answers):3}  açıklamalı {percent(len(told),len(answers)):4}  "
                  f"doğru ad {percent(marks.count(1),len(marks)-marks.count(None)):4} ({marks.count(1)})  "
                  f"doğru alıntı {percent(quotes.count(1),len(quotes)-quotes.count(None)):4}  "
                  f"adı ve açıklaması doğru {percent(quotes.count(1),len(answers)):4} ({quotes.count(1)})  "
                  f"cevaplı soru {hit}  özet cümlesi {len(sentences)} doğru {percent(good.count(1),len(good)-good.count(None))}  "
                  f"özetsiz {sites.count(0)}  çok siteli {sum(n>1 for n in sites)}  "
                  f"sonraki soru {len(asked)} iyi {percent(fine.count(1),len(fine)-fine.count(None))}  "
                  f"incelenmemiş {marks.count(None)}/{quotes.count(None)}/{good.count(None)}/{fine.count(None)}")


def sift(group='ayar'):
    """How well relevance.py finds pages about another subject among ten results.

    Each question gets its own three pages, labelled in relevance.json (1 on subject, 0 off, 2 either
    way), and seven pages of neighbouring questions, which often ask for the same kind of thing.
    """
    pages=json.loads(gzip.decompress(PAGES.read_bytes()))
    labels=json.loads((HOME/'relevance.json').read_text())
    memory=Memory(HOME/'replies.jsonl')
    count=len(pages)
    seen=dict(caught=0,off=0,lost=0,on=0)
    for q in questions():
        if q['holdout']!=(group=='ayrılmış'):
            continue
        n=q['id']
        near=[(n+way*step-1)%count+1 for step in range(1,5) for way in (1,-1)][:7]
        mixed=[*zip(pages[str(n)],labels[str(n)]),*((pages[str(o)][1],0) for o in near)]
        mixed=mixed[::3]+mixed[1::3]+mixed[2::3]
        off=relevance.off_topic(q['question'],[{f:p[f] for f in relevance.LIMITS} for p,_ in mixed],memory)
        for i,(page,label) in enumerate(mixed):
            if label==2:
                continue
            seen['on' if label else 'off']+=1
            seen['lost' if label else 'caught']+=i in off
            if (i in off)==bool(label):
                print('  yanlış elendi:' if label else '  kaldı:',q['question'],'|',page['title'][:60])
    print(f"{group}: alakasız {seen['caught']}/{seen['off']} elendi, ilgili {seen['lost']}/{seen['on']} yanlışlıkla elendi")


def ask(group='ayar'):
    """Questions of asked.json to the three pages of a search and three of its neighbours.

    `answer` is a pattern the right answer contains; empty when the pages do not answer it.
    """
    pages=json.loads(gzip.decompress(PAGES.read_bytes()))
    memory=Memory(HOME/'replies.jsonl')
    count=dict(doğru=0,yanlış=0,yanıtsız=0,uydurma=0,susma=0)
    for q in json.loads((HOME/'asked.json').read_text()):
        if q['group']!=group:
            continue
        n=q['id']
        shown=pages[str(n)]+[pages[str((n+step-1)%len(pages)+1)][1] for step in (1,2,3)]
        said=page_question.answer(q['question'],[p['rows'] for p in shown],memory)['answer']
        if q['answer']:
            mark='yanıtsız' if not said else 'doğru' if re.search(q['answer'],said,re.I) else 'yanlış'
        else:
            mark='uydurma' if said else 'susma'
        count[mark]+=1
        print(f"  {mark:9} {q['question']} -> {said}",flush=True)
    print(group,count)


if __name__=='__main__':
    command,*rest=sys.argv[1:] or ['']
    {'collect':collect,'run':lambda:run(*rest),'sift':lambda:sift(*rest),'ask':lambda:ask(*rest),'report':lambda:report(rest)}.get(command,lambda:print(__doc__))()
