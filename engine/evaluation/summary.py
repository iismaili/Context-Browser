"""A short cited summary and follow-up questions, made only of passages already read.

The local model writes; code and a second question to the model decide what may be shown. When few
sentences pass, whole sentences of the passages themselves complete the summary. A sentence
stays only when its names, numbers and most of its words come from the passages it cites.
"""
import json
import re

from bartin_evidence import ask
from autonomous import words

LIMITS=dict(label=300,text=600)
MAX_ITEMS=16
MAX_SENTENCES=5
MAX_QUESTIONS=4
MAX_SOURCES=5
MIN_SHARED=.6
ENOUGH=4
# Context Browser starts a passage this way when a page only lists its names.
LISTED='Sayfada adı geçenler: '
# Stems that only ask; sharing them does not make two questions about one subject.
ASKING={'nedir','neden','nasıl','hangi','nered','kimdi','zaman','neler'}
# What the names of a list are follows from the question that asked for them; first match wins.
FORMS=[(r'\b(lokanta|restoran|kebapçı|ciğerci|dürümcü|pastane|kafe|cafe|usta\b)',['{} nerede?']),
       (r'\b(yemek|yemeğ|yenir|içilir|tatlı|çorba|mutfa)|meşhur',['{} nasıl yapılır?','{} neyden yapılır?']),
       (r'\b(gezile|görüle|müze|tarihi yer|plaj)',['{} nerede?','{} neden ünlü?']),
       (r'\b(dağ|göl|nehir|ırma|şehir|şehr|ada(lar|sı)|ülke)',['{} nerede?','{} özellikleri nelerdir?']),
       (r'\b(film|dizi)',['{} konusu nedir?','{} oyuncuları kimler?']),
       (r'\b(kitap|kitab|roman)',['{} konusu nedir?','{} yazarı kim?']),
       (r'\b(padişah|başkan|yazar|şair|ressam|bilim insan|oyuncu|futbolcu|kimdir|kimler)',['{} kimdir?']),
       (r'\b(program|uygulama|yazılım|komut|linux|framework|kütüphane)',['{} nedir?','{} nasıl kullanılır?']),
       (r'\b(besin|vitamin|sebze|meyve|bitki)',['{} faydaları nelerdir?'])]


# Advice and praise addressed to the reader, which a summary of facts does not need.
ADDRESS=re.compile(r'(öneririm|öneririz|tavsiye ederi|unutmayın|deneyin|deneyebilirsin|tadabilirsin|'
                   r'yiyebilirsin|bulabilirsin|mutlaka|keşfedin|öğrenin|inceleyin|okuyun|tıklayın|[ae]bilirsin|m[ae]l[ıi]s[ıi]n|'
                   r'[ae]n([ıi]z)? (gerek|lazım)|[ıiuü]yorsan|[ıiuü]yorum\b|m[ıiuü]şt[ıiuü]m\b|[ae]rsen\b|\bçalış\b|dönme\b|\b(biz|bize|bizden|önerim|bence)\b)',re.I)


# Questions about one fact: the event itself, not only its subject, must be in the passage.
ONE_FACT=re.compile(r'\b(neden|niçin|niye|ne zaman|hangi yıl)',re.I)
# Letters and words that Turkish sentences do not have.
FOREIGN=re.compile(r'[áéíóúýěřůžščťďňàèùñßäåøæœ]|\b(the|and|of|is|der|die|und|les|des)\b',re.I)


def stems(text):
    return {w[:5] for w in words(text) if len(w)>=4}


def named(item):
    """Stems of a label that is a name, such as a dish; empty for a page title."""
    if item.get('direct') or re.search(r' [-–|] ',item['label']):
        return set()
    return stems(item['label']) if len(item['label'])<=40 and len(words(item['label']))<=4 else set()


def tokens(text):
    return {w for w in words(text)}


def names(sentence):
    """Words written with a capital inside the sentence: the places where inventions hurt most."""
    found=re.findall(r'(?<=[\w,;:)"”’\'] )[A-ZÇĞİÖŞÜ][\w]+',sentence)
    return {w for name in found for w in words(name)}


def supported(sentence,cited,question,advice=False):
    """True when the cited passages contain what the sentence says."""
    base=' '.join([question,*(f"{i['label']} {i['text']}" for i in cited)])
    known,exact=stems(base),tokens(base)
    own=stems(sentence)
    if not cited or not own or not advice and ADDRESS.search(sentence):
        return False
    said={w[:4] for w in stems(' '.join(f"{i['label']} {i['text']}" for i in cited))}
    if ONE_FACT.search(question) and {w[:4] for w in own&stems(question)}-said:
        return False
    if any(n not in re.findall(r'\d+',base) for n in re.findall(r'\d+',sentence)):
        return False
    if any(w not in exact and (len(w)<4 or w[:4] not in {k[:4] for k in exact}) for w in names(sentence)):
        return False
    return len(own&known)/len(own)>=MIN_SHARED


def mixed(sentence,cited,question):
    """True when a sentence groups several names under a word that fits only some of them.

    "X and Y are desserts" needs the word dessert in the passages of both X and Y.
    """
    short=lambda text:{w[:4] for w in stems(text)}
    own=short(sentence)
    group=[i for i in cited if named(i) and short(i['label'])<=own]
    if len(group)<2:
        return False
    passages=[short(f"{i['label']} {i['text']}") for i in group]
    claims={w for w in own-short(question) if any(w in p for p in passages)}
    # A word of one name says something about the others only when it is used apart from that name.
    text=' '.join(words(sentence))
    for item in group:
        text=re.sub(r'\w* '.join(re.escape(w[:4]) for w in words(item['label']))+r'\w*',' ',text)
    claims&=short(text)
    return any(w not in p for w in claims for p in passages)


def relevant(sentence,item):
    """A citation must share a name with the sentence, not only common words."""
    label=stems(item['label'])
    return bool(label and label<=stems(sentence)) or len(stems(sentence)&stems(item['text']))>=3


def summarize(question,items,infer=ask):
    keys=[str(i+1) for i in range(len(items))]
    spec=dict(type='object',required=['cumleler'],properties=dict(cumleler=dict(
        type='array',minItems=min(3,len(items)),maxItems=MAX_SENTENCES,items=dict(type='object',required=['metin','kaynak'],properties=dict(
            metin=dict(type='string',maxLength=300),
            kaynak=dict(type='array',minItems=1,maxItems=3,items=dict(type='string',enum=keys)))))))
    data=dict(soru=question,alintilar={k:dict(ad=i['label'],metin=i['text']) for k,i in zip(keys,items)})
    written=infer('Soruyu yalnız alıntılara dayanarak 3-5 kısa cümleyle yanıtla. Ansiklopedi gibi nesnel, '
                  'düzgün Türkçe yaz. Okura seslenme, öneride bulunma, övgü ekleme. İlk cümle soruyu '
                  'doğrudan yanıtlasın. Mümkün olduğunca alıntılardaki sözcükleri kullan; alıntılarda '
                  'olmayan ad, sayı veya özellik ekleme. Her cümle farklı bir bilgi versin ve dayandığı '
                  'alıntıların numaralarını yalnız kaynak alanında versin.',data,spec)['cumleler']
    checked=[]
    for s in written:
        text=re.sub(r'\s*[(\[]\d+(?:\s*,\s*\d+)*[)\]]','',' '.join(s['metin'].split()))
        # The length limit can stop the model inside a sentence.
        text=text[:max(text.rfind(c) for c in '.!')+1]
        cited=[int(k)-1 for k in dict.fromkeys(s['kaynak'])]
        cited=[i for i in cited if relevant(text,items[i])]
        # The model often leaves out the passages of names it lists.
        covered=stems(' '.join(f"{items[i]['label']} {items[i]['text']}" for i in cited))
        cited=(cited+[i for i,item in enumerate(items) if i not in cited and named(item)<=stems(text)-covered
                      and named(item)])[:MAX_SOURCES]
        sources=[items[i] for i in cited]
        if text and supported(text,sources,question) and not mixed(text,sources,question):
            checked.append((text,cited))
    if not checked:
        return []
    ids=[str(i) for i in range(len(checked))]
    verdicts=infer('Her cümle için karar ver. evet: cümledeki her bilgi kendi alıntılarında açıkça yazıyor. '
                   'hayır: en az bir bilgi alıntılarda yok veya farklı. '
                   'konu dışı: bilgi doğru ama soruyu yanıtlamıyor.',
                   dict(soru=question,cumleler={k:dict(cumle=t,alintilar=[f"{items[i]['label']}: {items[i]['text']}" for i in c])
                    for k,(t,c) in zip(ids,checked)}),
                   dict(type='object',required=ids,properties={k:dict(type='string',enum=['evet','hayır','konu dışı']) for k in ids}))
    return [dict(text=t,sources=c) for k,(t,c) in zip(ids,checked) if verdicts.get(k)=='evet']


def name_questions(question,found):
    """Questions in fixed, correct forms that suit what the search asked for."""
    asked=stems(question)
    result=[]
    for item in found:
        name=item['label'].strip(' .:;,')
        forms=next((f for text in (name,question) for pattern,f in (FORMS[:1] if text is name else FORMS[1:])
                    if re.search(pattern,text,re.I)),['{} nedir?'])
        text=forms[len(result)%len(forms)].format(name[0].upper().replace('I','İ' if name[0]=='i' else 'I')+name[1:])
        if not stems(text)<=asked:
            result.append(text)
    return result[:MAX_QUESTIONS]


def follow_ups(question,items,infer=ask):
    found=[i for i in items if named(i)]
    for item in items:
        if item.get('direct') and item['text'].startswith(LISTED):
            found+=[dict(label=n.strip(),text='') for n in item['text'][len(LISTED):].rstrip('.').split(', ')]
    if len(found)>=3:
        return name_questions(question,found[:8])
    keys=[str(i+1) for i in range(len(items))]
    spec=dict(type='object',required=['sorular'],properties=dict(sorular=dict(
        type='array',minItems=min(5,len(items)),maxItems=6,items=dict(type='object',required=['kaynak','soru'],
            properties=dict(kaynak=dict(type='string',enum=keys),soru=dict(type='string',maxLength=100))))))
    data=dict(soru=question,bulgular={k:dict(ad=i['label'],metin=i['text'][:160]) for k,i in zip(keys,items)})
    written=infer('Bu araştırmayı okuyan birinin sonra merak edeceği, internette aranabilir 5 kısa ve düzgün '
                  'Türkçe soru yaz. Her soru ilk sorunun konusunu adıyla ansın. Sorular farklı yönleri '
                  'sorsun: nedenleri, örnekleri, farkı gibi. İlk soruyu tekrarlama.',data,spec)['sorular']
    asked=stems(question)
    subject={w[:4] for w in asked-ASKING}
    kept,seen=[],{frozenset(asked)}
    for s in written:
        text=' '.join(s['soru'].split())
        mark=frozenset(stems(text))
        short={w[:4] for w in mark}
        topic=2*len(subject&short)>=len(subject)
        if text.endswith('?') and not ADDRESS.search(text) and topic and mark not in seen and not mark<=asked:
            seen.add(mark)
            kept.append(text)
    return kept[:MAX_QUESTIONS]


def quoted(item):
    """The first whole sentence of a passage, when it can stand in a summary word for word."""
    match=re.match(r'.{30,240}?[^\W\d]{3}[.!](?=\s|$)',' '.join(item['text'].split()))
    if not match or '|' in match[0] or '?' in match[0] or '…' in match[0] or '...' in match[0] or ADDRESS.search(match[0]) or FOREIGN.search(match[0]):
        return ''
    if item.get('direct'):
        return match[0]
    # Only sentences about a named finding: search excerpts are often advertising.
    return match[0] if named(item) and named(item)<=stems(match[0]) else ''


def fill(items,sentences):
    """Complete a short summary with sentences taken from passages it does not cite yet."""
    result=list(sentences)
    used={i for s in result for i in s['sources']}
    told=stems(' '.join(s['text'] for s in result))
    page=lambda i:items[i].get('page',i)
    waiting=list(range(len(items)))
    while waiting:
        pages={page(i) for i in used}
        # A page that is not cited yet comes first; one page alone may get company beyond the limit.
        i=min(waiting,key=lambda i:page(i) in pages)
        waiting.remove(i)
        item=items[i]
        if len(result)>=(ENOUGH if len(pages)>1 or page(i) in pages else MAX_SENTENCES):
            break
        text=quoted(item) if i not in used else ''
        own=stems(text)
        if own and len(own&told)<=len(own)/2:
            result.append(dict(text=text,sources=[i]))
            used.add(i)
            told|=own
    return result


def overview(question,items,infer=ask):
    return dict(sentences=fill(items,summarize(question,items,infer)),questions=follow_ups(question,items,infer))


def parse(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!={'question','items'}:
        raise ValueError('fields')
    question,items=data['question'],data['items']
    if not isinstance(question,str) or not question.strip() or len(question)>300 or '\x00' in question:
        raise ValueError('question')
    if not isinstance(items,list) or not 0<len(items)<=MAX_ITEMS:
        raise ValueError('items')
    for item in items:
        if not isinstance(item,dict) or not set(LIMITS)<=set(item)<={*LIMITS,'page','direct'}:
            raise ValueError('item')
        if type(item.get('page',0)) is not int or type(item.get('direct',False)) is not bool:
            raise ValueError('item')
        for name,limit in LIMITS.items():
            if not isinstance(item[name],str) or not item[name].strip() or len(item[name])>limit or '\x00' in item[name]:
                raise ValueError(name)
    return data
