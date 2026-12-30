"""Answer a question from the pages of a search map, with the passages the answer rests on.

Code finds the passages, the local model answers from them and code checks the result: the numbers with
their unit, the names and most words must stand in one passage that also has the subject. A question the
pages do not answer gets no answer. The model as a last judge was tried: it refused right answers.
"""
from collections import Counter
import json
from math import log
import re

import passages
import summary
from autonomous import words
from bartin_evidence import ask
from verify_graph import norm

LIMITS=dict(title=300,url=2000,snippet=2000)
MAX_PAGES=20
CHUNK=340
MAX_PASSAGES=8
PER_PAGE=5
MAX_SOURCES=3
MAX_NEAR=2
MIN_ASKED=.5
MIN_NAMED=.3
MIN_NEW=.6
# Words an answer may add without saying anything.
FILLERS={w[:4] for w in words('yılında tarihinde olarak tarafından genellikle kişi arasında yaklaşık olan çünkü '
                              'gerekir olmalı bulunur şekilde için içinde')}
# Compared after `words`, which writes ı as i and ş as s.
ASKING=set(words('nedir neden niçin niye nasıl hangi hangisi nerede nereye nereden nerden kimdir kim kimdi kaç kaçıncı '
                 'kadar zaman ne neler nelerdir mi mı mu mü için olan var demek bir ile ve en bu da de daha olur '
                 'gerekir lazım olmalı ilk arasındaki fark'))
MISSING=re.compile(r'\b(bilgi\w*|yanıt\w*|cevap\w*|alıntı\w*)\b.*\b(yok\w*|veril\w*|bulun\w*|belirtil\w*|yer alm\w*|geçm\w*|içerm\w*)|'
                   r'\b(belirtilme|bahsedilme|bilinmi|bilinme|açıklanma|verilme|söylenme)\w*',re.I)
NUMBER_WORD=re.compile(r'\b(bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yirmi|otuz|kırk|elli|yüz|bin|yarım|birinci|ikinci|üçüncü)\b',re.I)
UNITS=[('lira','tl','₺'),('kilometre','km'),('santim','cm'),('metre','m'),('kilo','kg'),('gram','gr','g'),
       ('derece','°'),('litre','lt','l'),('yaşında','yaş'),('para','lira','tl','₺')]
NAME=re.compile(r'\b[A-ZÇĞİÖŞÜ]\w+')
QUANTITY=re.compile(r"\b(kaç\w*|ne kadar\w*|ne zaman|hangi yıl\w*)\b",re.I)


def stems(text):
    return [w[:5] for w in words(text) if w not in ASKING and (len(w)>1 or w.isdigit())]


def chunks(rows):
    """Pieces of a page: neighbouring sentences and short lines that stand below one heading."""
    found=[]
    def close(title,parts):
        if parts:
            found.append(dict(title=title,text=' '.join(parts)))
    title,parts=None,[]
    for row in passages.body(rows):
        if row['tag'].startswith('h'):
            continue
        for sentence in passages.sentences(row['text']):
            sentence=sentence[:CHUNK*2]
            if row['title']!=title or sum(map(len,parts))+len(sentence)>CHUNK:
                close(title,parts)
                title,parts=row['title'],[]
            parts.append(sentence)
    close(title,parts)
    return found


def find(question,pages,limit=MAX_PASSAGES):
    """The passages of all pages that share most with the question, best first."""
    asked=set(stems(question))
    pool=[]
    seen=set()
    for n,rows in enumerate(pages):
        for piece in chunks(rows):
            if piece['text'] in seen or len(piece['text'])<25:
                continue
            seen.add(piece['text'])
            pool.append(dict(piece,page=n,own=Counter(stems(piece['text'])),head=set(stems(piece['title'] or ''))))
    common=Counter(w for p in pool for w in {*p['own'],*p['head']}&asked)
    weight={w:log(1+len(pool)/common[w]) for w in common}
    amount=QUANTITY.search(question)
    def score(p):
        size=sum(p['own'].values())/40
        value=sum(weight[w]*(p['own'][w]*2.2/(p['own'][w]+.6+.6*size) if w in p['own'] else .5) for w in weight if w in p['own'] or w in p['head'])
        return value+.8*bool(value and amount and re.search(r'\d',p['text']))
    ranked=sorted(((score(p),-i,p) for i,p in enumerate(pool)),key=lambda f:f[:2],reverse=True)
    kept,count=[],Counter()
    for value,_,p in ranked:
        if value<=0 or len(kept)==limit:
            break
        if count[p['page']]<PER_PAGE:
            count[p['page']]+=1
            kept.append(dict(page=p['page'],title=p['title'] or '',text=p['text']))
    return kept


def shown(passage):
    return (f"{passage['title'][:100]}: " if passage['title'] else '')+passage['text']


def extract(question,found,infer=ask):
    """The model copies the sentence with the fact first; answering at once it guesses or gives up."""
    keys=[str(i+1) for i in range(len(found))]
    said=infer('Soruyu yalnız alıntılara bakarak yanıtla. cumle: alıntılarda sorulan bilginin geçtiği cümleyi aynen kopyala. '
               'bilgi: o cümledeki, sorulanın karşılığı olan kısa ifade. yanit: soruyu bir veya iki tam cümleyle yanıtla. '
               'Hiçbir alıntı sorulan bilgiyi vermiyorsa bilgi alanına yok yaz.',
               dict(soru=question,alintilar={k:shown(p) for k,p in zip(keys,found)}),
               dict(type='object',required=['alinti','cumle','bilgi','yanit'],properties=dict(
                   alinti=dict(type='string',enum=keys),cumle=dict(type='string',maxLength=350),
                   bilgi=dict(type='string',maxLength=120),yanit=dict(type='string',maxLength=400))))
    text=' '.join(said['yanit'].split())
    text=text[:max(text.rfind(c) for c in '.!')+1]
    return '' if not text or norm(said['bilgi']).strip(' .') in ('yok','') and MISSING.search(text) or MISSING.search(text) else text


def line(passage,wanted):
    """The sentence of a passage that shares most with the given text; it can be found on the page."""
    aim=set(stems(wanted))
    parts=passages.sentences(passage['text']) or [passage['text']]
    best=max(parts,key=lambda s:(len(aim&set(stems(s))),-len(s)))
    return passages.shorten(best)


def measured(question,text,where):
    """After "how many metres" a new number of the answer stands next to that unit in `where`."""
    unit=re.search(r'\bkaç\s+(\w+)',question,re.I)
    if not unit:
        return True
    word=norm(unit[1])
    forms=next((f for f in UNITS if any(word.startswith(u) for u in f if len(u)>2)),(word[:4],))
    ending='(?:'+'|'.join(re.escape(u)+('' if len(u)>2 else r'\b') for u in forms)+')'
    figures=set(re.findall(r'\d+',text))-set(re.findall(r'\d+',question))
    figures=[r'(?<!\d)'+f+r'(?!\d)' for f in figures] or [m[0] for m in NUMBER_WORD.finditer(norm(text))]
    return any(re.search(f+r'\W*(?:\w+\W+){0,3}?'+ending,norm(where)) for f in figures)


def fits(question,text):
    """The answer is of the asked kind: a number with its unit, a date or a name."""
    asked=set(stems(question))
    if QUANTITY.search(question):
        if not (set(re.findall(r'\d+',text))-set(re.findall(r'\d+',question)) or NUMBER_WORD.search(text)):
            return False
        return measured(question,text,text)
    if re.search(r'\bkim(di|dir|ler)?\b',question,re.I):
        return any(w[:5] not in asked for w in words(' '.join(NAME.findall(text))))
    return True


def holds(question,text,passage):
    """What the answer adds to the question stands in the passage, next to the subject of the question.

    The words of the question itself may differ: pages write "completed" where the reader asks "finished".
    """
    where=shown(passage)
    short=lambda t:{w[:4] for w in words(t) if len(w)>=4 and w[:4] not in FILLERS}
    figures=re.findall(r'\d+(?:[.,]\d+)*',text)
    if any(not re.search(r'(?<!\d)'+re.escape(f)+r'(?!\d)',where) for f in figures if f not in question):
        return 0
    exact={w[:4] for w in words(where)}
    kind=re.search(r'\bhangi\s+(\w+)',question,re.I)
    if not measured(question,text,where) or kind and words(kind[1])[0][:3]!='yil' and words(kind[1])[0][:4] not in exact:
        return 0
    known={w[:4] for w in words(question)}
    called={w[:4] for w in summary.names(text)}-known
    if called-exact:
        return 0
    new=short(text)-known
    hard=called or [f for f in figures if f not in question]
    if not (new or hard) or new and len(new&exact)/len(new)<MIN_NEW:
        return 0
    asked=set(stems(question))
    near=len(asked&set(stems(where)))/len(asked) if asked else 0
    subject={w[:4] for w in words(' '.join(NAME.findall(question))) if w not in ASKING}
    return near if near>=MIN_ASKED or hard and near>=MIN_NAMED and subject and subject<=exact else 0


def backing(question,text,found):
    """Passages the answer can rest on, best first."""
    good=[(holds(question,text,p),-i) for i,p in enumerate(found)]
    return [-i for value,i in sorted(good,reverse=True) if value]


def answer(question,pages,infer=ask):
    """`pages` are lists of rows. Without a checked answer only the nearest passages are returned."""
    found=find(question,pages)
    whole=extract(question,found,infer) if found else ''
    # The second sentence of an answer is more often the model's own; the first may stand alone.
    for text in dict.fromkeys([whole,(passages.sentences(whole) or [''])[0]]):
        if not text or not fits(question,text):
            continue
        held=[found[i] for i in backing(question,text,found)]
        if held:
            # Another page that says the same is worth naming, a second passage of one page is not.
            by_page={}
            for p in held:
                by_page.setdefault(p['page'],p)
            return dict(answer=text,passages=[dict(page=p['page'],text=line(p,question+' '+text))
                                              for p in list(by_page.values())[:MAX_SOURCES]])
    asked=set(stems(question))
    near=[p for p in found if len(asked&set(stems(shown(p))))>=MIN_ASKED*len(asked)][:MAX_NEAR]
    return dict(answer='',passages=[dict(page=p['page'],text=line(p,question)) for p in near])


def check_pages(pages):
    if not isinstance(pages,list) or not 0<len(pages)<=MAX_PAGES:
        raise ValueError('pages')
    for page in pages:
        if not isinstance(page,dict) or set(page)!=set(LIMITS):
            raise ValueError('page')
        for name,limit in LIMITS.items():
            if not isinstance(page[name],str) or len(page[name])>limit or '\x00' in page[name]:
                raise ValueError(name)
        if not page['url'].startswith(('http://','https://')):
            raise ValueError('url')


def parse(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!={'question','pages'}:
        raise ValueError('fields')
    question=data['question']
    if not isinstance(question,str) or not question.strip() or len(question)>300 or '\x00' in question:
        raise ValueError('question')
    check_pages(data['pages'])
    return data
