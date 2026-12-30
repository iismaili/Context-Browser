"""Choose the sentences of a page that explain a name or answer a question.

Nothing is written here: every passage is a piece of the page, so it can be found there again.
"""
import re

from autonomous import words
from summary import ADDRESS
from verify_graph import mentions, norm

LIMIT=234  # Context Browser takes a longer passage for one that was cut inside a word.
OWN_WORDS=4
MAX_POINTS=3
MAX_CANDIDATES=12
SENTENCE=re.compile(r'(?<=[^\W\d]{2}[.!?…])\s+(?=[A-ZÇĞİÖŞÜ“"\'0-9])|(?<=[)\]”"%\d][.!?])\s+(?=[A-ZÇĞİÖŞÜ“"])')
# "II." and "Dr." do not end a sentence.
SHORTENED=re.compile(r'\b([IVX]+|Dr|Prof|Doç|Op|Av|vb|vs|St|gr|yy)\.$')
QUESTION_WORDS={'nedir','neden','niçin','nasıl','hangi','hangisi','nerede','nereye','kimdir','kaç','zaman',
                'nelerdir','midir','arasındaki','için','olan','iyi'}
CAUSE=re.compile(r'\b(çünkü|neden\w*|sebe[bp]\w*|yüzünden|sonuc\w*|dolayı|kaynaklan\w*)\b',re.I)
TELLS=re.compile(r'\b(yapıl|hazırlan|pişiril|bulun|yer al|oluş|içer|karşıla|kurul|inşa|konumlan|kullanıl|anlat|sağla|'
                 r'tatlıdır|yemektir|türü|biri\b|çeşi|yüksekli)\w*|[dt][ıiuü]r[.!]',re.I)
LEANS=re.compile(r'(Fakat|Ama|Ancak|Ayrıca|Böylece|Yine|Üstelik|Çünkü|Hatta|Bunlar\w*|Bunun|Onun|O zaman|Ve|Oysa|Sonuç olarak|Bu nedenle|Bu yüzden|Bu da|Bunu)\b')
ABOUT_ITSELF=re.compile(r'\b(yazı|makale|içeri[kğ]|rehber|liste)(mız|miz|de|da|mizde|mızda)\w*|[ıiuü]yor(um|uz)\b',re.I)
DEFINES=re.compile(r'([dt][ıiuü]r|denir|adı verilir|ifade eder|tanımlanır|anlamına gelir)[.!]?["”)]*$',re.I)


def credit(row):
    """The source of a picture printed under it, such as "yemekblogu" or "a-site.com"."""
    text=row['text'].strip()
    return (' ' not in text and len(text)>3 and
            (bool(re.search(r'\w\.\w{2,}',text)) or row['tag']=='p' and text[0].islower()))


def body(rows):
    """The text of the page without picture credits and the menus that come before it."""
    rows=[r for r in rows if r['tag']!='metadata' and not credit(r)]
    start=next((i for i,r in enumerate(rows) if r['tag']=='p' and len(r['text'])>=60),0)
    # A list page may open with its list: only short items without any sentence are dropped.
    return [r for i,r in enumerate(rows) if i>=start or r['tag']!='li' or len(r['text'])>=60]


def sentences(text):
    parts=[]
    for s in SENTENCE.split(' '.join(text.split())):
        if parts and SHORTENED.search(parts[-1]):
            parts[-1]+=' '+s
        elif s.strip():
            parts.append(s.strip())
    return parts


def shorten(text):
    if len(text)<=LIMIT:
        return text
    cut=text[:LIMIT].rsplit(' ',1)[0]
    clause=max(cut.rfind(c) for c in ';,')
    return (cut[:clause] if clause>LIMIT*.6 else cut).rstrip(' ,;:')


def own_words(label,text):
    name=set(words(label))
    return sum(w not in name for w in words(text))


def join(parts):
    """As many whole sentences as fit, starting with the first."""
    text=parts[0]
    for part in parts[1:]:
        if len(text)+len(part)+1>160:
            break
        text+=' '+part
    return shorten(text)


def names_it(label,title,others):
    """A heading about this name alone, such as "3. Kivi" or "Yemeklerin tadı: Kekik"."""
    return (len(words(title))<=len(words(label))+6 and mentions(label,title)
            and not any(mentions(o,title) for o in others))


CONTACT=re.compile(r'\b(adres|telefon|tel|e-posta) ?:|ürüne git|sepete ekle',re.I)


def telling(sentence):
    """Higher for a plain statement, lower for advice and for a sentence that leans on another."""
    return -3*bool(CONTACT.search(sentence))+.5*bool(TELLS.search(sentence))-.9*bool(ADDRESS.search(sentence))-.4*bool(LEANS.match(sentence))


def under_heading(label,rows,others):
    """The best sentences below a heading about this name alone, with their score."""
    found=[]
    below=0
    for r in rows:
        if r['tag'].startswith('h') or r['text']==r['title'] or not r['title'] or not names_it(label,r['title'],others):
            continue
        parts=sentences(r['text'])
        for i,s in enumerate(parts[:6]):
            if own_words(label,s)>=OWN_WORDS and '?' not in s:
                named=mentions(label,r['text'])
                found.append((2.5+telling(s)-.3*min(below,4)-.12*i+.4*mentions(label,s),named,join(parts[i:])))
        below+=1
    return max(found,default=(0,False,''))


def in_sentences(label,rows,others,labels=()):
    """The best sentence anywhere on the page that names it, with its score."""
    mine,found=norm(label),[(0,'')]
    # "Eternal Sunshine" says nothing about "Sunshine".
    longer=[norm(o) for o in labels if mine in norm(o) and norm(o)!=mine]
    for r in rows:
        if r['tag'].startswith('h') or r['text']==r['title'] or not mentions(label,r['text']):
            continue
        for s in sentences(r['text']):
            shown=shorten(s)
            if any(mine in o and mine not in norm(s).replace(o,'') for o in longer):
                continue
            if '?' in s or own_words(label,s)<OWN_WORDS or not mentions(label,shown):
                continue
            crowd=sum(mentions(o,s) for o in others)
            opens=re.match(r'[\d.\-–) ]*'+re.escape(mine)+r"(?!\w|['’]| ile | ve )",norm(s)) is not None
            # "From the top of X", "on the way to X": the sentence is about something else.
            aside=not opens and re.search(re.escape(mine)+r"['’ ]*(\w?[ıiuü]n|\w?[dt][ae]n|[ny]?[ae]|ile|ve)\b",norm(s))
            found.append((1.6+.9*opens+telling(s)-.35*min(crowd,4)-.6*bool(aside),shown))
    found=[f for f in found if f[0]>=1.1] or found[:1]
    return max(found,key=lambda f:f[0])


def explain_all(labels,rows):
    """What the page says about each name; empty for a name the page only lists."""
    apart={l:[o for o in labels if norm(o) not in norm(l) and norm(l) not in norm(o)] for l in labels}
    titles={r['title'] for r in rows if r['title']}
    headed=[l for l in labels if any(names_it(l,t,apart[l]) for t in titles)]
    below={l:under_heading(l,rows,apart[l]) for l in labels}
    # When nearly all headings stand alone, text after one of them is about something else.
    trusted=sum(bool(below[l][2]) for l in headed)*4>=len(headed)
    result={}
    for l in labels:
        score,named,text=below[l]
        other,sentence=in_sentences(l,rows,apart[l],labels)
        result[l]=text if text and (trusted or named) and score>=other else sentence
    return result


def stems(text):
    return {w[:5] for w in words(text) if len(w)>=3 and w not in QUESTION_WORDS}


def candidates(question,rows):
    """Sentences that share words with the question, best first."""
    asked=stems(question)
    lowered=norm(question)
    if not asked:
        return []
    found=[]
    for n,r in enumerate(rows):
        if r['tag'].startswith('h'):
            continue
        title=stems(r['title']) if len(r['title'])<=100 else set()
        for s in sentences(r['text']):
            count=len(words(s))
            if not 6<=count<=45 or len(s)>LIMIT or s[-1] not in '.!”")' or '?' in s or ADDRESS.search(s) or LEANS.match(s) or ABOUT_ITSELF.search(s):
                continue
            inside=len(asked&stems(s))/len(asked)
            near=len(asked&(stems(s)|title))/len(asked)
            if near<.6 or inside<.34:
                continue
            score=inside+near-.002*min(n,200)
            score+='nedir' in lowered and bool(DEFINES.search(s))
            score+=('neden' in lowered or 'niçin' in lowered) and bool(CAUSE.search(s))
            score+=(' kaç ' in f' {lowered} ' or 'ne zaman' in lowered) and bool(re.search(r'\d',s))
            found.append((score,n,s))
    best=sorted(found,key=lambda f:-f[0])[:MAX_CANDIDATES]
    return list(dict.fromkeys(s for _,_,s in sorted(best,key=lambda f:f[1])))


def points(question,rows,infer):
    """Up to three sentences of the page that answer the question itself, chosen by the model."""
    found=candidates(question,rows)
    if not found:
        return []
    keys=[str(i+1) for i in range(len(found))]
    verdicts=infer('Her cümleyi tek başına değerlendir. yanıt: soruya doğrudan ve somut yanıt veriyor. '
                   'ilgili: konudan söz ediyor ama soruyu yanıtlamıyor. '
                   'ilgisiz: başka konu, tanıtım, reklam veya eksik cümle.',
                   dict(soru=question,cumleler=dict(zip(keys,found))),
                   dict(type='object',required=keys,properties={
                       k:dict(type='string',enum=['yanıt','ilgili','ilgisiz']) for k in keys}))
    return [s for k,s in zip(keys,found) if verdicts.get(k)=='yanıt'][:MAX_POINTS]


def repeats(label,rows,labels):
    """A second name for an answer: "Kuymak Tarifi" next to "Kuymak", or the author in "Book, Author"."""
    mine=norm(label)
    others=[norm(o) for o in labels if norm(o)!=mine]
    if any(re.fullmatch(re.escape(o)+r' (tarifi|nedir|nasıl yapılır)\??',mine) for o in others):
        return True
    lines=[norm(r['text']) for r in rows if mentions(label,r['text'])]
    return bool(lines) and all(any(re.match(r'[\d.) -]*'+re.escape(o)+r' ?[,–-] ?'+re.escape(mine)+'$',line)
                                   for o in others) for line in lines)


def heading(label,question):
    """A section title such as "Fotosentez nasıl gerçekleşir?", or the question said again."""
    if re.search(r'\b(nedir|nelerdir|nasıl|neden|niçin|ne işe yarar)\b',norm(label)):
        return True
    own=stems(label)
    return bool(own) and own<=stems(question)


def generic(label,labels):
    """A bare class word next to its members, such as "çorba" in a list with "Pumpum Çorbası"."""
    mine=words(label)
    return len(mine)==1 and any(len(words(o))>1 and words(o)[-1].startswith(mine[0]) for o in labels)
