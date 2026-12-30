"""Compare a few options under the same criteria, from the pages of a search map.

Values that stand in a table of a page are read by code. For the rest code cuts the sentences of the pages
into parts that each speak of one option, and the model only picks the number of the part that answers a
criterion. A cell is always the page's own words; without a fitting part it stays empty.
"""
import json
import re

import page_question
import passages
from autonomous import words
from bartin_evidence import ask
from page_question import stems
from verify_graph import norm

MIN_OPTIONS,MAX_OPTIONS=2,4
MAX_CRITERIA=8
MAX_NAME=60
MAX_VALUE=160
MAX_PARTS=16
PER_CRITERION=3
MIN_PART=3
# "iPhone 15 Pro" is another product than "iPhone 15".
VARIANT={'pro','plus','max','ultra','mini','lite','fe','air','plug','slim','se'}
# "Yüksek lisans" is another degree than "lisans".
BEFORE={'yuksek','on','yari','plug'}
AMOUNT=re.compile(r'\d|\b(?:bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yarım|tek|az|çok|fazla|hiç|yok\w*|miktar\w*|sayı\w*)\b')
COUNTING=set(stems('sayısı miktarı adedi değeri'))
EMPTY=re.compile(r'^[\s\-–—.?/]*$|^(bilinmiyor|belirtilmemiş|n/?a)\W*$',re.I)
# "Yaş maya, kuru mayaya göre daha hızlı çalışır" says nothing of kuru maya.
MEASURE=re.compile(r"^\S*\s+(?:göre|kıyasla|nazaran|oranla|aksine|yerine)\b|^\W?[dt][ae]n\s+(?:çok\s+)?(?:daha|farklı|ayrıl)|"
                   r"^\W?(?:[yn]?[ae]|[dt][ae]n)\s+(?:benze|geç)")
OPENING=re.compile(r'^(?:çünkü|ancak|fakat|ama|bu nedenle|bu yüzden|ayrıca|üstelik|örneğin|yani)\b,?\s*',re.I)
LABEL=re.compile(r'^([A-ZÇĞİÖŞÜ][^:.!?|]{2,38}):\s+(?=\S)')
JOINED=re.compile(r"\W*(?:\S*\s+)?(?:ve|ile|veya|ya da|hem|de|da|mi|mı|mu|mü|vs)?\W*",re.I)
VERB=re.compile(r'(?:[dt][iıuü]r|bilir|şir|mı|mi|mu|mü)$',re.I)
REFERENCE=re.compile(r'\s*\[\s*\w{1,3}\s*\]')
# Pages often give the figure without the name of the criterion.
KINDS=[(('fiyat','ucret','malye','malie'),r'(?:\btl\b|\blira|₺|€|\$|\beuro\b|\bdolar)'),(('agirl','kutle'),r'\d\s*(?:kg|gr?|gram\w*|kilo\w*|ton)\b'),
       (('pil','batar','kapas'),r'\bmah\b|\bkwh\b'),(('ekran','boyut','uzunl','cap'),r'\d\s*(?:in[cç]\w*|"|cm|mm|km|metre)'),
       (('raf','omr','sakla','dayan'),r'\b(?:gün|hafta|ay|yıl)\w*\b.*\b(?:dayan|sakla|bozul|kalab|tüket)'),
       (('hiz','sure'),r'\d\s*(?:saniye|sn|dakika|dk|saat|ms|mb/s|gb/s|km/s\w*)'),(('sicak',),r'\d\s*(?:°|derece)')]


def names(option,text):
    """Places where the text names the option and not a longer variant of it."""
    own=words(option)
    keys=own
    said=[(m.start(),m.end(),words(m[0])) for m in re.finditer(r"\w+",text)]
    flat=[(a,b,w) for a,b,ws in said for w in ws]
    found=[]
    for i in range(len(flat)-len(keys)+1):
        part=flat[i:i+len(keys)]
        if all(fits(k,w) for k,(_,_,w) in zip(keys,part)):
            after=flat[i+len(keys)][2] if i+len(keys)<len(flat) else ''
            before=flat[i-1][2] if i else ''
            if (after not in VARIANT or after in own) and before not in BEFORE:
                found.append((part[0][0],part[-1][1]))
    return found


def fits(name,word):
    """A name with a Turkish ending: java'da, but not javascript; elektrikli, but not elektrik."""
    if word==name or name.isdigit() or len(name)<3:
        return word==name
    if len(name)>5:
        return word.startswith(name[:-1])
    return word.startswith(name) and bool(re.fullmatch(r'(?:[ny]?[aeiu]|[ny]?[iu]n|[dt][ae]n?|l[ae]r\w*|[dt][iu]r|l[iu]|n[iu]n)',word[len(name):]))


def cells(row):
    return [REFERENCE.sub('',c).strip() for c in row['text'].split(' | ')] if row['tag']=='tr' else []


def spoken(text,options):
    """(start, end, option) of every option named; "Ön lisans" does not name "Lisans"."""
    said=[(a,b,n) for n,o in enumerate(options) for a,b in names(o,text)]
    return sorted((a,b,n) for a,b,n in said if not any(c<=a and b<=d and d-c>b-a for c,d,m in said if m!=n))


def which(text,options):
    return sorted({n for _,_,n in spoken(text,options)})


def tables(rows,options):
    """(criterion, {option: value}) of every table that has the options as columns or as rows."""
    found=[]
    column,head,title={},[],None
    for row in rows:
        line=cells(row)
        if len(line)<2:
            column,head={},[]
            continue
        said=[which(c,options) for c in line]
        named={s[0]:i for i,s in enumerate(said) if i and len(s)==1 and len(line[i])<=80}
        if len(named)>=2 and len(set(named.values()))==len(named) and not said[0]:
            column,head=named,line
            continue
        if column and len(line)==len(head):
            values={o:line[i] for o,i in column.items() if not EMPTY.match(line[i])}
            if values and 1<len(line[0])<=MAX_NAME:
                found.append((line[0].rstrip(' :'),values,row['text']))
            continue
        column={}
        # The options stand below each other: every column is a criterion.
        if said[0] and len(said[0])==1 and len(line[0])<=80 and head and len(head)==len(line) and len(line)>2:
            for name,value in zip(head[1:],line[1:]):
                if 1<len(name)<=MAX_NAME and not EMPTY.match(value):
                    found.append((name,{said[0][0]:value},row['text']))
        elif not any(said) and (not head or len(head)!=len(line) or row['title']!=title):
            head=line
        title=row['title']
    return found


def key(criterion):
    """The words that carry a criterion: "uydu sayısı" is about uydu."""
    said=frozenset(stems(criterion)) or frozenset(words(criterion))
    return said-COUNTING or said


def within(a,b):
    """Every word of a is in b, whatever its ending: uydu, uyduları."""
    return all(any(w==v or min(len(w),len(v))>3 and (w.startswith(v) or v.startswith(w)) for v in b) for w in a)


def close(wanted,label):
    """How well a row label fits a criterion; 0 when they are about different things."""
    a,b=key(wanted),key(label)
    return min(len(a),len(b))/max(len(a),len(b)) if a and b and (within(a,b) or within(b,a)) else 0


def facts(pages,options):
    """What tables say: a list of dict(page,label,option,value,text); wide tables first."""
    said=[]
    for n,page in enumerate(pages):
        rows=page['rows']
        for label,values,text in tables(rows,options):
            said+=[dict(page=n,label=label,option=o,value=v,text=text,wide=len(values)) for o,v in values.items()]
        # A page about one option describes it in "name | value" rows.
        about=which(page['title'],options)
        if len(about)==1:
            for row in rows:
                line=cells(row)
                if len(line)==2 and 1<len(line[0])<=MAX_NAME and not EMPTY.match(line[1]) and not which(row['text'],[o for o in options if o!=options[about[0]]]):
                    said.append(dict(page=n,label=line[0].rstrip(' :'),option=about[0],value=line[1],text=row['text'],wide=0))
    return said


def table_criteria(said,options):
    """Rows of tables that fill the most columns, in the order of the page."""
    # A table with a row for each option gives one option at a time.
    held={}
    for f in said:
        if f['wide']:
            held.setdefault((f['page'],key(f['label'])),(f['label'],set()))[1].add(f['option'])
    order=sorted(((-len(o),i,label,k[1]) for i,(k,(label,o)) in enumerate(held.items()) if len(o)>=2),key=lambda r:r[:2])
    kept=[]
    for _,_,label,k in order:
        if k and not any(k==key(other) for other in kept):
            kept.append(label)
    return kept[:MAX_CRITERIA]


def parts(pages,options):
    """Pieces of sentences with the options they speak of: dict(page,owners,text,topic,label)."""
    found,seen=[],set()
    def add(page,owners,text,row,label,whole=''):
        text=re.sub(r'^\W+|[\s,;:(–—-]+$','',text)
        if (label or len([w for w in words(text) if w not in {w for o in owners for w in words(options[o])}])>=MIN_PART) and (page,text) not in seen:
            seen.add((page,text))
            found.append(dict(page=page,owners=owners,text=text,topic=f"{row['title'] or ''} {label} {whole}",label=label))
    for n,page in enumerate(pages):
        about=which(page['title'],options)
        for row in passages.body(page['rows']):
            if row['tag'].startswith('h') or row['tag']=='tr':
                continue
            m=LABEL.match(row['text'])
            label=m[1] if m else ''
            heading=which(row['title'] or '',options)
            whose=heading if heading else about
            for sentence in passages.sentences(row['text'][m.end():] if m else row['text']):
                if len(sentence)>400:
                    continue
                said=[(a,b,o) for a,b,o in spoken(sentence,options) if not MEASURE.match(sentence[b:b+24].lower())]
                if not said:
                    if len(whose)==1:
                        add(n,whose,sentence,row,label)
                    continue
                groups=[]
                for a,b,o in said:
                    if groups and (o in groups[-1]['owners'] or JOINED.fullmatch(sentence[groups[-1]['end']:a])):
                        if o not in groups[-1]['owners']:
                            groups[-1]['owners'].append(o)
                        groups[-1]['end']=b
                    else:
                        groups.append(dict(start=a,end=b,owners=[o]))
                for i,g in enumerate(groups):
                    # A part begins with its clause: "…; HO ayçiçek yağı dengelidir".
                    before=sentence[groups[i-1]['end'] if i else 0:g['start']]
                    breaks=[m.end() for m in re.finditer(r'[;,]\s' if i else r';\s|ken,\s',before)]
                    g['from']=g['start']-len(before)+breaks[-1] if breaks else g['start'] if i else 0
                for i,g in enumerate(groups):
                    # "Python and Java differ" tells nothing of either.
                    if len(g['owners'])>1:
                        continue
                    add(n,g['owners'],sentence[g['from']:groups[i+1]['from'] if i+1<len(groups) else len(sentence)],row,label,sentence)
    return found


def labels(pages,options):
    """Names before a colon in lines about two options: "Şablon: React / JSX. Vue / HTML"."""
    kept=[]
    for page in pages:
        here=[]
        for row in passages.body(page['rows']):
            m=LABEL.match(row['text'])
            if m and not VERB.search(m[1]) and which(row['text'][m.end():m.end()+MAX_NAME],options) and len(m[1].split())<=5 and not which(m[1],options) and len(which(row['text'],options))>1 and key(m[1]):
                here.append(m[1].strip())
        # One such line may be any remark; several are a list of criteria.
        for name in here if len(here)>1 else []:
            if not any(close(name,other) for other in kept):
                kept.append(name)
    return kept[:MAX_CRITERIA]


def propose(options,found,every,infer):
    """Criteria for pages without a table; each must be a word of the pages."""
    if not found:
        return []
    said=infer('Alıntılar karşılaştırılacak seçenekleri anlatıyor. Seçenekleri karşılaştırmaya yarayan, alıntılarda '
               'her seçenek için bilgisi bulunan en çok altı ölçüt yaz. Ölçüt, değeri sorulabilen bir özelliğin adıdır ve bir-üç kelimedir: '
               'fiyat, hız, dayanıklılık, saklama süresi, kullanım alanı gibi. Seçenek adı, değer ya da yargı yazma.',
               dict(secenekler=options,alintilar=[p['text'][:MAX_VALUE] for p in found]),
               dict(type='object',required=['olcutler'],properties=dict(olcutler=dict(type='array',maxItems=6,items=dict(type='string',maxLength=40)))))
    base=set(stems(' '.join(f"{p['topic']} {p['text']}" for p in every)))
    kept=[]
    for name in said['olcutler']:
        name=re.sub(r'(?<=[a-zçğıöşü])(?=[A-ZÇĞİÖŞÜ])',' ',name)
        name=' '.join(name.split()).strip(' .:;,')
        if name and re.fullmatch(r"[a-zçğıöşüâîû0-9' -]+",norm(name)) and key(name)<=base and not which(name,options) and not any(close(name,other) for other in kept):
            kept.append(name)
    return kept


def weigh(criterion,part):
    """How clearly a part is about the criterion: by its words, its label or heading, or the unit of a figure."""
    wanted=key(criterion)
    inside,around=(wanted&set(stems(part[k])) for k in ('text','topic'))
    unit=any(re.search(u,norm(part['text'])) for roots,u in KINDS if all(any(w.startswith(r) for r in roots) for w in wanted))
    if len(inside|around)*2<len(wanted) and not unit:
        return 0
    if set(stems(criterion))&COUNTING and not AMOUNT.search(norm(part['text'])):
        return 0
    more=set(words(part['text']))-set(words(criterion))
    return (2*len(inside)+len(around))/len(wanted)+unit if len(more)>1 or re.search(r'\d',part['text']) else 0


def pick(options,option,criteria,found,infer):
    """One short reply for all empty cells of an option: {criterion index: part}."""
    own=[p for p in found if option in p['owners']]
    if not own or not criteria:
        return {}
    labelled={i:p for i,c in enumerate(criteria) for p in reversed(own) if p['label'] and close(c,p['label'])}
    ranked=[sorted((p for p in own if weigh(c,p)),key=lambda p:-weigh(c,p))[:PER_CRITERION] for c in criteria]
    chosen=list({id(p):p for p in [*(p for group in ranked for p in group),*own]}.values())[:max(MAX_PARTS,len(criteria)*PER_CRITERION)]
    keys=[str(i+1) for i in range(len(chosen))]
    fields={f'o{i+1}':c for i,c in enumerate(criteria)}
    said=infer(f'Bütün cümleler "{options[option]}" hakkındadır. Her ölçüt için, o ölçütün değerini söyleyen cümlenin numarasını yaz. '
               'Hiçbir cümle o ölçütün değerini söylemiyorsa yok yaz.',
               dict(secenek=options[option],olcutler=fields,cumleler={k:(f"{p['label']}: " if p['label'] else '')+p['text'][:220] for k,p in zip(keys,chosen)}),
               dict(type='object',required=list(fields),properties={f:dict(type='string',enum=['yok',*keys]) for f in fields}))
    picked={i:chosen[int(said[f])-1] for i,f in enumerate(fields) if said[f]!='yok'}
    return {i:p for i,p in picked.items() if weigh(criteria[i],p)}|labelled


def worded(part,options):
    """The part as a cell: "Vue / HTML'e yakın" needs no name again."""
    text=part['text']
    for o in part['owners'][:1]:
        said=names(options[o],text)
        if said and said[0][0]==0:
            text=re.sub(r'^\s*[/:=–—-]\s*','',text[said[0][1]:]) if re.match(r'\s*[/:=–—-]\s',text[said[0][1]:]) else text
    text=OPENING.sub('',REFERENCE.sub('',text))
    return passages.shorten(text[:1].replace('i','İ').upper()+text[1:])


def compare(options,criteria,pages,infer=ask):
    """`pages` are dict(title,rows). Returns the criteria and for each a list of cells, one per option."""
    said=facts(pages,options)
    given=bool(criteria)
    found=parts(pages,options)
    if not given:
        criteria=table_criteria(said,options)
        criteria+=[c for c in labels(pages,options) if not any(close(c,k) for k in criteria)]
        if len(criteria)<3:
            # The options take turns so that none fills the list alone.
            own=[[p for p in found if p['owners']==[n]] for n in range(len(options))]
            mixed=[p for group in zip(*own) for p in group]
            unique=mixed[:MAX_PARTS+8]
            criteria+=[c for c in propose(options,unique,found,infer) if not any(close(c,k) for k in criteria)]
        criteria=criteria[:MAX_CRITERIA]
    grid=[[None]*len(options) for _ in criteria]
    for row,criterion in enumerate(criteria):
        fits=[(close(criterion,f['label']),f) for f in said]
        # One page for the whole row keeps units and conditions comparable.
        best=sorted(((v,f['wide'],-f['page'],-i) for i,(v,f) in enumerate(fits) if v),reverse=True)
        for v,_,_,i in best:
            f=fits[-i][1]
            if grid[row][f['option']] is None:
                grid[row][f['option']]=dict(page=f['page'],value=f['value'][:MAX_VALUE],text=f['text'][:300],table=True)
    for n in range(len(options)):
        missing=[i for i in range(len(criteria)) if grid[i][n] is None]
        for i,part in pick(options,n,[criteria[i] for i in missing],found,infer).items():
            text=worded(part,options)
            if not given and any(row[n] and row[n]['value']==text for row in grid):
                continue
            grid[missing[i]][n]=dict(page=part['page'],value=text,text=passages.shorten(part['text']),table=False)
    keep=[i for i,row in enumerate(grid) if given or len({c['text']+c['value'] for c in row if c})>=2]
    return dict(criteria=[criteria[i] for i in keep],cells=[grid[i] for i in keep])


def parse(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!={'options','criteria','pages'}:
        raise ValueError('fields')
    for name,least,most in (('options',MIN_OPTIONS,MAX_OPTIONS),('criteria',0,MAX_CRITERIA)):
        items=data[name]
        if not isinstance(items,list) or not least<=len(items)<=most:
            raise ValueError(name)
        if any(not isinstance(i,str) or not words(i) or len(i)>MAX_NAME or '\x00' in i for i in items):
            raise ValueError(name)
        if len({norm(i) for i in items})!=len(items):
            raise ValueError(name)
    page_question.check_pages(data['pages'])
    return data
