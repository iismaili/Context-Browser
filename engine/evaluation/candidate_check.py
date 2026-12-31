"""One bounded search for evidence outside the original publisher."""
import json
import re
import subprocess
import unicodedata
from urllib.parse import urlencode
from urllib.request import urlopen
from auto_search import host,read_page


def key(text):
    flat=unicodedata.normalize('NFKD',text.lower().replace('ı','i'))
    return ' '.join(re.findall(r'[^\W_]+',''.join(c for c in flat if not unicodedata.combining(c))))


def contains(text,phrase):
    return bool(phrase) and ' '+phrase+' ' in ' '+key(text)+' '


def search(query):
    params=urlencode(dict(q=query,format='json',safesearch=1))
    with urlopen('http://127.0.0.1:8888/search?'+params,timeout=6) as response:
        raw=response.read(4000001)
    if len(raw)>4000000:
        raise ValueError('size')
    return json.loads(raw)['results'][:24]


def publisher(address):
    parts=address.rstrip('.').split('.')
    return '.'.join(parts[-3:] if len(parts)>2 and len(parts[-1])==2 and len(parts[-2])<=3 else parts[-2:])


def verify(page,answer,scope,blocked,infer,lookup=search,read=read_page):
    label=answer['label']
    name=re.split(r'\s+[-–—|]\s+',label)[0].strip()
    if len(key(name))<5 or len(key(name).split())<2:
        name=label
    target=key(name)
    if len(target)<3 or not page['topic']:
        return None
    scope=scope or page['question'].strip(' ?!')[:80]
    query=' '.join(re.findall(r"[\w]+(?:['’][\w]+)*",scope+' '+name))[:150]
    original=publisher(host(page['url']))
    def allowed(url):
        site=host(url)
        return site and publisher(site)!=original and not any(site==b or site.endswith('.'+b) for b in blocked)
    candidates=[]
    for item in lookup(query):
        url=item.get('url','')
        title=item.get('title','')
        text=title+' '+(item.get('content') or '')
        if not allowed(url) or not contains(text,target):
            continue
        rank=2*contains(title,target)+contains(text,key(scope))
        candidates.append((rank,url))
    tried=set()
    for _,url in sorted(candidates,key=lambda p:-p[0]):
        site=publisher(host(url))
        if site in tried:
            continue
        if len(tried)>=3:
            break
        tried.add(site)
        try:
            final,rows=read(url,include_title=True,allow=allowed)
            if not allowed(final):
                continue
        except (ValueError,OSError,RecursionError,subprocess.SubprocessError):
            continue
        rows=[r['text'] for r in rows if r['tag']!='metadata']
        hits=[]
        for i,line in enumerate(rows):
            if not contains(line,target):
                continue
            context=' '.join([*([rows[i-1][-100:]] if i else []),line[:350],*[s[:140] for s in rows[i+1:i+3]]])
            if not contains(context,target):
                continue
            if len(key(answer['quote']))>len(target)+32 and contains(context,key(answer['quote'])):
                continue
            hits.append(context)
        if not hits:
            continue
        quote=max(hits,key=lambda s:(contains(s,key(scope)),len(s)))
        opening=' '.join(rows[:3])[:220]
        located=next((r for r in rows if contains(r,key(scope)) and len(r)<170),'')
        if located and located not in quote:
            quote+=' … '+located
        if len(key(scope).split())==1 and not contains(opening+' '+quote,key(scope)):
            continue
        fields=['kategori_uygun','yer_uygun','açık_çelişki']
        decision=infer('İkinci kaynakta belirtilen ad verilen kategoriye giriyor mu? '
                       'İstenen yer veya konu ile uyuşuyor mu? İki kaydın birbiriyle çeliştiğine '
                       'dair açık bir ifade var mı? Eksik bilgi çelişki sayılmaz.',
                       dict(kategori=page['topic'],istenen=scope,ad=label,ilk=answer['quote'][:300],
                            ikinci=opening+' '+quote),
                       dict(type='object',required=fields,properties={
                           k:dict(type='string',enum=['evet','hayır','belirsiz']) for k in fields}))
        if all(decision.get(k)==v for k,v in zip(fields,['evet','evet','hayır'])):
            return dict(label=label,url=final,quote=quote)
    return None
