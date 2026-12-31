"""Bounded public web discovery. No topic-specific sources or vocabulary."""
import io
import ipaddress
import json
import re
import shutil
import socket
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit, urljoin, urlencode, unquote, urldefrag
from urllib.request import urlopen
from xml.etree import ElementTree as ET


from bs4 import BeautifulSoup
from bartin_evidence import ask
from html_structure import blocks
from verify_graph import norm

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from skills.web_search import search_searxng


def plan(question):
    schema = dict(type='object',properties={
        'anchor':dict(type='string',maxLength=55),
        'terms':dict(type='array',items=dict(type='string',maxLength=40),maxItems=6),
        'queries':dict(type='array',items=dict(type='string',maxLength=75),maxItems=3)},
        required=['anchor','terms','queries'])
    return ask('Türkçe web araması planla. anchor: sorudaki ana özel ad veya konu, ek almadan. '
               'terms: beklenen yanıt türüne ilişkin eş anlamlı arama sözcükleri. '
               'queries: ana adı koruyan üç farklı, kısa arama ifadesi. '
               'Soru sözcüklerini çıkar. Site adresi ve özel arama operatörü kullanma.',
               question,schema)


def words(value):
    text = norm(unquote(value)).translate(str.maketrans('ıçğöşü','icgosu'))
    return re.findall(r'[a-z0-9]+',text)


def host(url):
    return (urlsplit(url).hostname or '').removeprefix('www.')


def endpoint(url):
    u = urlsplit(url)
    if (u.scheme not in ('http','https') or u.username is not None or
            not re.fullmatch('[a-zA-Z0-9.-]+',u.hostname or '') or
            '\\' in url or any(ord(c)<33 for c in url) or len(url)>2000):
        raise ValueError('URL')
    port = 443 if u.scheme=='https' else 80
    if u.port not in (None,port):
        raise ValueError('port')
    ips = socket.getaddrinfo(u.hostname,port,socket.AF_INET,socket.SOCK_STREAM)
    ip = ipaddress.ip_address(ips[0][4][0])
    if not ip.is_global or ip.is_multicast:
        raise ValueError('private')
    return f'{u.hostname}:{port}:{ip}'


def fetch(url,*,allow=None):
    for _ in range(4):
        if allow and not allow(url):
            raise ValueError("excluded")
        # Recheck and pin DNS at every hop. No cookies, config, proxies or scripts.
        args = ['curl','-q','-fsS','--noproxy','*','--proto','=http,https',
                '--max-time','4' if allow else '10','--max-filesize','5000000','--resolve',endpoint(url),
                '-w','\n%{http_code}\n%{redirect_url}','--',url]
        p = subprocess.run(args,capture_output=True,timeout=13)
        if p.returncode:
            raise ValueError('curl '+str(p.returncode))
        body,status,location = p.stdout.rsplit(b'\n',2)
        if status == b'200':
            return url,body
        if location and status.startswith(b'3'):
            url = location.decode()
        else:
            break
    raise ValueError('redirect')


def news(q):
    url = 'https://news.google.com/rss/search?'+urlencode(dict(q=q,hl='tr',gl='TR',ceid='TR:tr'))
    with urlopen(url,timeout=12) as r:
        items = ET.fromstring(r.read(2000000)).findall('./channel/item')
    return [dict(title=x.findtext('title','').rsplit(' - ',1)[0],
                 link=x.find('source').get('url',''),date=x.findtext('pubDate',''))
            for x in items if x.find('source') is not None]


def archive(item):
    base = item['link']
    when = parsedate_to_datetime(item['date'])
    _,data = fetch(urljoin(base,'/robots.txt'))
    maps = re.findall(r'(?im)^sitemap:\s*(https?://\S+)',data.decode(errors='ignore'))
    maps = [m for m in maps if host(m)==host(base)]
    maps.sort(key=lambda m:('index' not in m, 'news' in m))
    keys = set(words(item['title']))
    for m in maps[:2]:
        try:
            _,data = fetch(m)
            root = ET.fromstring(data)
            if root.tag.endswith('sitemapindex'):
                period = when.strftime('%Y[-/]%m')
                month = next((e.text for e in root.findall('.//{*}loc') if e.text and
                              re.search(period,e.text) and host(e.text)==host(base)),None)
                if not month:
                    continue
                root = ET.fromstring(fetch(month)[1])
            links = [e.text for e in root.findall('./{*}url/{*}loc') if e.text and host(e.text)==host(base)]
            def score(link):
                slug = ''.join(words(urlsplit(link).path))
                title = ''.join(words(item['title']))
                return SequenceMatcher(None, title, slug,autojunk=False).ratio() if set(words(urlsplit(link).path)) & keys else 0
            best = max(links,key=score,default=None)
            if best and score(best)>=.68:
                return best
        except (OSError,ValueError,ET.ParseError,subprocess.SubprocessError):
            continue
    raise ValueError('archive')


def structured(html):
    rows = []
    for node in BeautifulSoup(html,'html.parser').select('script[type="application/ld+json"]')[:20]:
        try:
            data = json.loads(node.get_text())
        except (ValueError,RecursionError):
            continue
        objects = data if isinstance(data,list) else [data]
        for obj in objects[:50]:
            if not isinstance(obj,dict):
                continue
            name = obj.get('name')
            if not isinstance(name,str) or not 1<=len(name)<=100:
                continue
            for field,items in obj.items():
                if (not isinstance(items,list) or not 3<=len(items)<=100
                        or field in ('keywords','sameAs','image','author')):
                    continue
                for item in items:
                    if isinstance(item,str) and 0<len(item.strip())<160 and '://' not in item:
                        rows.append(dict(tag='metadata',title=name,text=item,field=field))
    return rows[:120]


def pdf_text(data):
    """Text of the first ten pages; pdftotext is rarely installed on Windows and macOS."""
    if shutil.which('pdftotext'):
        p = subprocess.run(['pdftotext','-f','1','-l','10','-layout','-','-'],
                           input=data,capture_output=True,timeout=12,check=True)
        return p.stdout.decode()
    try:
        from pypdf import PdfReader
        from pypdf.errors import PyPdfError
    except ImportError:
        raise ValueError('pdf') from None
    try:
        return '\n'.join(page.extract_text() for page in PdfReader(io.BytesIO(data)).pages[:10])
    except PyPdfError:
        raise ValueError('pdf') from None


def read_page(link,*,include_title=False,allow=None):
    url,data = fetch(link,allow=allow) if allow else fetch(link)
    if data.startswith(b'%PDF'):
        return url,[dict(tag='p',title='',text=line.strip()) for line in
                    pdf_text(data).splitlines() if line.strip()]
    html = data.decode('utf-8',errors='replace')
    if not re.search(r'<(html|body|article|main)\b',html,re.I):
        raise ValueError('format')
    rows=blocks(html)+structured(html)
    if include_title:
        title=BeautifulSoup(html,'html.parser').title
        if title:
            rows.insert(0,dict(tag='title',title='',text=title.get_text(' ',strip=True)[:240]))
    return url,rows


def search(question, spec, budget=5, *, initial=None, notify=None):
    original = question.strip(' ?!')
    variants = [original, '"'+original+'"', '"'+spec['anchor']+'"', *spec['queries']]
    variants = list(dict.fromkeys(q for q in variants if 2<=len(q)<=150 and
                      not re.search(r'[:/!@]',q)))[:budget]
    anchors = [w for w in words(spec['anchor']) if w in words(question) and len(w)>=3]
    if not anchors:
        anchors = [max(words(question),key=len)]
    cues = {w[:4] for w in words(' '.join([question,spec['anchor'],*spec['terms'],*spec['queries']]))
            if len(w)>=4 and w not in anchors}
    def relevance(text):
        tokens = words(text)
        if not any(t.startswith(a) for t in tokens for a in anchors):
            return -1
        return len({t[:4] for t in tokens} & cues)
    log, pool, rss = [],{},{}
    for q in variants:
        for provider,fn in [('SearXNG',lambda q: search_searxng(q)['results']),('RSS',news)]:
            if provider=='RSS' and q not in variants[:3]:
                continue
            try:
                results = (initial.result() if initial is not None and q==original
                           and provider=='SearXNG' else fn(q))
                if notify and results and not (initial and q==original and provider=='SearXNG'):
                    notify('search',titles=[r['title'] for r in results[:4]])
                log.append(dict(provider=provider,query=q,count=len(results)))
            except (OSError,ValueError,ET.ParseError,KeyError) as e:
                log.append(dict(provider=provider,query=q,error=type(e).__name__))
                continue
            for i,r in enumerate(results):
                title,link = r['title'],urldefrag(r['link']).url
                score = relevance(title)
                if score<0 or not host(link):
                    continue
                priority = score*100 - i + (15 if norm(original) in norm(title) else 0)
                dest = rss if provider=='RSS' else pool
                key = host(link) if dest is rss else link
                if key not in dest or dest[key]['priority']<priority:
                    dest[key]=dict(r,priority=priority,query=q,provider=provider)
        if sum(r['priority']>0 for r in pool.values())>=6:
            break
    def attempt(item):
        try:
            url = archive(item) if item['provider']=='RSS' else item['link']
            url,rows = read_page(url)
            if len(rows)<2:
                return 'empty'
            text = ' '.join(r['title']+' '+r['text'] for r in rows)
            if relevance(text)<1 and not (relevance(text)==0 and (not cues or item['priority']>0 or norm(question) in norm(text))):
                return 'low relevance'
            return dict(url=url,host=host(url),name=host(url),title=item['title'],rows=rows)
        except (OSError,ValueError,ET.ParseError,TypeError,RecursionError,subprocess.SubprocessError) as e:
            return str(e) if type(e)==ValueError else type(e).__name__
    selected, seen = [],Counter()
    for r in sorted(pool.values(),key=lambda r:-r['priority']):
        h=host(r['link'])
        if seen[h] or len(selected)>=12:
            continue
        seen[h]+=1
        selected.append(r)
    selected += sorted(rss.values(),key=lambda r:-r['priority'])[:5]
    pages=[]
    with ThreadPoolExecutor(4) as executor:
        for item,p in zip(selected,executor.map(attempt,selected)):
            if isinstance(p,dict) and any(p['host']==x['host'] or p['rows']==x['rows'] for x in pages):
                p='duplicate'
            item['status'] = p if isinstance(p,str) else 'read'
            if isinstance(p,dict):
                item['url']=p['url']
                pages.append(p)
                if notify:
                    notify('source',host=p['host'])
            print(item['link'][:70],item['status'],flush=True)
    return dict(question=question,plan=spec,queries=log,candidates=selected,pages=pages)



