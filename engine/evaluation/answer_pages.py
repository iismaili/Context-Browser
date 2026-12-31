"""Read one result page and return the names on it that answer a question.

Run from the project root. The loopback service is meant for Context Browser:
POST /answers {"question","topic","title","url","snippet"}
  -> {"answers":[{"label","quote"}],"points":[sentence],"source":"page"|"snippet"}
DELETE /answers with the same body forgets that page, without a body everything.
POST /summary {"question","items":[{"label","text","page"?,"direct"?}]}
  -> {"sentences":[{"text","sources":[item index]}],"questions":[text]}, never stored.
POST /relevance {"question","results":[{"title","url","snippet"}]}
  -> {"off":[result index]}, results about another subject; never stored.
POST /ask {"question","pages":[{"title","url","snippet"}]}
  -> {"answer","passages":[{"page":page index,"text"}],"read":pages opened}, an empty answer when the
  pages do not say it; then the passages are only the nearest ones. The question is never stored.
POST /compare {"options":[2-4 names],"criteria":[0-8 names],"pages":[{"title","url","snippet"}]}
  -> {"criteria":[text],"cells":[[{"page","value","text","table"}|null, one per option]],"read"}; without
  criteria the pages suggest them. Never stored.
GET /health -> {"model":true|false}, whether the local model is installed and reachable.
"""
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading
from urllib.request import urlopen

sys.path.insert(0,str(Path(__file__).resolve().parent.parent))

import autonomous
import candidate_check
import comparison
import page_question
import passages
import relevance
import summary
from adaptive import Cache
from auto_search import host, read_page
from bartin_evidence import MODEL, PORT as MODEL_PORT
from autonomous import answers, grounded, judge_batches, passages as matching_passages, words

PORT=int(os.getenv('CONTEXT_AI_ANSWER_PORT','8767'))
HOST=f'127.0.0.1:{PORT}'
CACHE=Path(os.getenv('CONTEXT_AI_CACHE') or Path(__file__).resolve().parent.parent/'.research-cache/answers')
LIMITS=dict(question=300,topic=120,title=300,url=2000,snippet=2000)
MAX_ANSWERS=20
# Pages about a topic change slowly and reading them again takes minutes.
KEEP=7*86400
ENOUGH_NAMES=3
HEADINGS=1500
TEXT=3800
# Pages opened at the same time for one question.
READERS=6
# One model on one GPU: parallel questions would only slow each other down.
MODEL_LOCK=threading.Lock()
PARSERS={'/summary':summary.parse,'/relevance':relevance.parse,'/ask':page_question.parse,'/compare':comparison.parse}


def select(page,question,topic):
    """Headings carry the names on list pages; matching passages fill the rest."""
    rows=passages.body(page['rows'])
    chosen,size=set(),0
    for i,r in enumerate(rows):
        if r['tag'].startswith('h') and len(r['text'])<=80 and size+len(r['text'])<=HEADINGS:
            chosen.add(i)
            size+=len(r['text'])
    spec=dict(anchor='',terms=words(topic))
    wanted={id(r) for r in matching_passages(dict(page,rows=rows),dict(question=question,plan=spec))}
    for matching in (True,False):
        for i,r in enumerate(rows):
            if i not in chosen and (id(r) in wanted)==matching and size+len(r['text'])<=TEXT:
                chosen.add(i)
                size+=len(r['text'])
    return [rows[i] for i in sorted(chosen)]


def load(title,url,snippet,read=read_page):
    """The page itself, or the search snippet when the site refuses automated reading."""
    try:
        final,rows=read(url)
        if len(rows)>=2:
            return 'page',dict(url=final,host=host(final),name=host(final),title=title,rows=rows)
    except (OSError,ValueError,TypeError,RecursionError,subprocess.SubprocessError):
        pass
    if len(snippet.split())<6:
        raise ValueError('unreadable')
    rows=[dict(tag='p',title=title,text=snippet)]
    return 'snippet',dict(url=url,host=host(url),name=host(url),title=title,rows=rows)


def is_site(name,address):
    """A site naming itself, such as Tripadvisor on tripadvisor.com.tr."""
    return ''.join(words(name)) in [''.join(words(part)) for part in address.split('.')]


def read_answers(question,topic,title,url,snippet='',read=read_page):
    source,page=load(title,url,snippet,read)
    # A search excerpt alone cannot substantiate membership in a specific branch.
    if source=='snippet' and topic:
        return dict(answers=[],source=source,points=[])
    # The topic narrows the kind of answer: places to eat rather than dishes.
    asked=f'{question} (konu: {topic})' if topic else question
    blocks=select(page,question,topic)
    with MODEL_LOCK:
        labels=[name.strip(' -–—•*"“”') for name in answers(asked,blocks)]
        batch=dict(url=page['url'],title=title,labels=[n for n in labels if n and not is_site(n,page['host'])],blocks=blocks)
        judge_batches(question,[batch],size=6,topic=topic)
    entries=grounded([batch],question)[:MAX_ANSWERS]
    rows=passages.body(page['rows'])
    names=[e['label'] for e in entries]
    entries=[e for e in entries if not (passages.generic(e['label'],names) or passages.repeats(e['label'],rows,names)
                                        or passages.heading(e['label'],question))]
    names=[e['label'] for e in entries]
    said=passages.explain_all(names,rows)
    # The line with the name stands in when the page only lists it.
    found=[dict(label=n,quote=said[n] or passages.shorten(min(e['evidence'].values(),key=len)))
           for n,e in zip(names,entries)]
    points=[]
    if len(found)<ENOUGH_NAMES:
        # Definitions, reasons and instructions are sentences, not names.
        with MODEL_LOCK:
            points=passages.points(question,rows,autonomous.ask)
    return dict(answers=found,source=source,points=points)


def stored_page(url):
    """A page as it was read within the last week, or read now; questions to a map need its text again."""
    cache=Cache(CACHE,KEEP)
    try:
        final,rows=cache.get('page-text-v1',[url],lambda:list(read_page(url)))
        return final,rows
    finally:
        cache.db.close()


def open_pages(pages):
    def rows(page):
        try:
            return load(page['title'],page['url'],page['snippet'],stored_page)
        except ValueError:
            return 'none',dict(title=page['title'],rows=[])
    with ThreadPoolExecutor(READERS) as pool:
        loaded=list(pool.map(rows,pages))
    return [page for _,page in loaded],sum(source=='page' for source,_ in loaded)


def ask_pages(question,pages):
    loaded,read=open_pages(pages)
    with MODEL_LOCK:
        result=page_question.answer(question,[page['rows'] for page in loaded])
    return dict(result,read=read)


def compare_pages(options,criteria,pages):
    loaded,read=open_pages(pages)
    with MODEL_LOCK:
        result=comparison.compare(options,criteria,loaded)
    return dict(result,read=read)


def cached_answers(request,ttl=KEEP):
    args=[request[k] for k in LIMITS]
    cache=Cache(CACHE,ttl)
    try:
        return cache.get('page-answers-v3',args,lambda:read_answers(*args,read=stored_page))
    finally:
        cache.db.close()


def forget_answers(request=None):
    cache=Cache(CACHE,KEEP)
    try:
        if request is None:
            cache.forget()
        else:
            cache.forget('page-answers-v3',[request[k] for k in LIMITS])
            cache.forget('page-answers-v2',[request[k] for k in LIMITS])
            cache.forget('page-text-v1',[request['url']])
    finally:
        cache.db.close()


def parse(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!=set(LIMITS):
        raise ValueError('fields')
    for name,limit in LIMITS.items():
        value=data[name]
        if not isinstance(value,str) or len(value)>limit or '\x00' in value:
            raise ValueError(name)
    if not data['question'].strip() or not data['url'].startswith(('http://','https://')):
        raise ValueError('question')
    return data


def parse_check(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!={'page','index','scope','blocked'}:
        raise ValueError('fields')
    parse(json.dumps(data['page']))
    if type(data['index']) is not int or not 0<=data['index']<MAX_ANSWERS:
        raise ValueError('index')
    if not isinstance(data['scope'],str) or len(data['scope'])>300:
        raise ValueError('scope')
    if not isinstance(data['blocked'],list) or len(data['blocked'])>200 or not all(
            isinstance(h,str) and len(h)<=253 for h in data['blocked']):
        raise ValueError('blocked')
    return data


PARSERS['/verify']=parse_check


def verify_candidate(page,index,scope,blocked):
    record=cached_answers(page)
    if record['source']!='page' or index>=len(record['answers']):
        raise ValueError('candidate')
    def infer(*args):
        with MODEL_LOCK:
            return autonomous.ask(*args)
    return candidate_check.verify(page,record['answers'][index],scope,blocked,infer)


def model_ready():
    try:
        with urlopen(f'http://127.0.0.1:{MODEL_PORT}/api/tags',timeout=3) as response:
            return MODEL in [m['name'] for m in json.load(response)['models']]
    except (OSError,ValueError,KeyError,TypeError):
        return False


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self,code,**body):
        data=json.dumps(body,ensure_ascii=False).encode()
        try:
            self.send_response(code)
            self.send_header('Content-Type','application/json; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):
            pass

    def request_body(self):
        """The request, None for an empty body, or False after an error reply."""
        # Web pages always send Origin with these methods; the browser's main process never does.
        if self.headers.get('Host')!=HOST or self.headers.get('Origin') is not None:
            self.reply(403,error='forbidden')
            return False
        if self.path!='/answers' and (self.path,self.command) not in tuple((path,'POST') for path in PARSERS):
            self.reply(404,error='not found')
            return False
        if self.headers.get('Content-Type')!='application/json':
            self.reply(404,error='not found')
            return False
        size=self.headers.get('Content-Length','0')
        if not size.isdecimal() or int(size)>65536:
            self.reply(400,error='size')
            return False
        if int(size)==0:
            return None
        try:
            raw=self.rfile.read(int(size))
            return PARSERS.get(self.path,parse)(raw)
        except ValueError:
            self.reply(400,error='invalid')
            return False

    def do_GET(self):
        if self.headers.get('Host')!=HOST or self.headers.get('Origin') is not None:
            return self.reply(403,error='forbidden')
        if self.path!='/health':
            return self.reply(404,error='not found')
        self.reply(200,model=model_ready())

    def do_DELETE(self):
        request=self.request_body()
        if request is False:
            return
        try:
            forget_answers(request)
            self.reply(200,deleted=True)
        except sqlite3.Error:
            self.reply(503,error='unavailable')

    def do_POST(self):
        request=self.request_body()
        if request is False:
            return
        if request is None:
            return self.reply(400,error='size')
        try:
            if self.path=='/verify':
                proof=verify_candidate(**request)
                return self.reply(200,answers=[],points=[],source='page',proof=proof)
            if self.path=='/relevance':
                with MODEL_LOCK:
                    off=relevance.off_topic(request['question'],request['results'])
                return self.reply(200,off=off)
            if self.path=='/ask':
                return self.reply(200,**ask_pages(request['question'],request['pages']))
            if self.path=='/compare':
                return self.reply(200,**compare_pages(request['options'],request['criteria'],request['pages']))
            if self.path=='/summary':
                with MODEL_LOCK:
                    result=summary.overview(request['question'],request['items'])
                return self.reply(200,**result)
            self.reply(200,**cached_answers(request))
        except (ValueError,subprocess.SubprocessError):
            self.reply(422,error='unreadable page')
        except OSError:
            self.reply(503,error='unavailable')


if __name__=='__main__':
    # Progress lines name the pages that were read; keep them out of the system log.
    sys.stdout=open(os.devnull,'w')
    ThreadingHTTPServer(('127.0.0.1',PORT),Handler).serve_forever()
