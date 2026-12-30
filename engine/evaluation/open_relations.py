"""Induce edge names from prose, with no domain taxonomy."""
import re
from collections import Counter
from bartin_evidence import ask, LABEL
from context_links import contexts
from verify_graph import norm, mentions


def sentences(subject, pages, budget):
    ranked=[]
    counts=Counter()
    for i,text in contexts(subject,pages):
        for sentence in re.split(r'(?<=[.!?])\s+',text):
            clean=re.sub(r'\s*\[\s*\d+\s*\]', '',sentence).strip()
            if not 32<=len(clean)<=390 or not mentions(subject,clean):
                continue
            if not re.search('[ğşİıĞŞüÜöÖçÇ]',clean) or not clean.endswith(('.','!')):
                continue
            if clean.count(',')>5 or re.search(r'\b(tıklayın|satın al|üye ol)\b',norm(clean)):
                continue
            # Prefer pages and sentences whose subject is the requested entity.
            title=norm(pages[i].get('title','')).split(' - ')[0].strip()
            dedicated=title==norm(subject)
            start=norm(clean).startswith(norm(subject))
            if not dedicated and not start and not re.search(r"\b(?:bir|ve|ile|olan|olarak|da|de)\b",norm(clean)):
                continue
            rank=counts[i]+(0 if start else 2)+(0 if dedicated else 4)
            counts[i]+=1
            ranked.append((rank,i,clean))
    return sorted(ranked,key=lambda t:t[0])[:budget]


def induce(subject,text):
    fields=dict(hedef=LABEL,başlık=dict(type='string',maxLength=28))
    schema=dict(type='object',properties=dict(bağlar=dict(type='array',maxItems=3,
        items=dict(type='object',properties=fields,required=list(fields)))),required=['bağlar'])
    return ask('Bir bilgi ağacında özne → başlık → hedef bağları oluştur. '
               'Özne hakkında cümlenin açıkça söylediği özgül gerçekleri seç. '
               'Hedef cümleden aynen kopyalanmış kısa bir ad veya değer olmalı. Özel ad ekini at. '
               'Başlığı sen üret: özne ile bu hedef arasındaki ilişkiyi doğal Türkçeyle 1-3 kelimede adlandır. '
               'Örnek: "Ada romanını Deniz yazdı." Özne Ada, hedef Deniz, başlık Yazarı. '
               'Özneyi hedef olarak tekrarlama. Her hedef ayrı kayıt. Öneri, tarif adımı, malzeme listesi, '
               'reklam, varsayım ve öznel övgü için boş dizi ver.',
               dict(özne=subject,cümle=text),schema)['bağlar']


def discover(cache, subject, pages, budget=6):
    candidates=[]
    for _,i,text in sentences(subject,pages,budget):
        proposed=cache.get('open-rel-v1',[subject,text],lambda:induce(subject,text))
        outside=re.sub(r'(?<!\w)'+re.escape(norm(subject))+r'(?!\w)',' ',norm(text))
        for item in proposed:
            name=item['hedef'].strip()
            role=item['başlık'].strip()
            if not 2<=len(name)<=55:
                continue
            if len(name.split())>5 or not mentions(name,outside) or mentions(subject,name):
                continue
            if norm(role) in (norm(subject),norm(name),'kaynaklar','alt dallar'):
                continue
            candidates.append(dict(group=role,label=name,evidence={i:text}))
    result={}
    for row in candidates:
        i,text=next(iter(row['evidence'].items()))
        name=row['label']
        if len(name.split())>3 or norm(name).endswith((' sahip',' biri')):
            continue
        def review():
            schema=dict(type='object',properties=dict(
                doğrudan=dict(type='boolean'),alan=dict(type='string',maxLength=26)),
                required=['doğrudan','alan'])
            return ask('Sadece bu cümleye bak. Hedef, özneye doğrudan ait bir bilgi mi? '
                       'Başka özneye aitse, olumsuzsa, dolaylıysa veya belirsizse false yaz. '
                       'Alan, bilgi kartında bu hedefin karşısına yazılacak kısa Türkçe başlık. '
                       'Örnek: Kitap → Yazarı → Orhan. Alan sadece Yazarı. '
                       'Hedefin türünü doğru belirt. Övgü, yorum ve varsayım ekleme.',
                       dict(özne=subject,hedef=name,cümle=text),schema)
        check=cache.get('relation-field-v1',[subject,name,text],review)
        if not check['doğrudan']:
            continue
        result[(norm(name),i)]=row
    if not result:
        return []
    data={str(j):dict(değer=r['label'],kanıt=next(iter(r['evidence'].values()))) for j,r in enumerate(result.values())}
    def caption():
        fields={k:dict(type='string',maxLength=32) for k in data}
        return ask('Ansiklopedi bilgi kutusu hazırla. Verilen her değere Türkçe bir alan adı yaz. '
                   'Alan adı bir veya iki sözcük olmalı. Değerin ait olduğu türü belirt. '
                   'Örnek: Bir sanatçı için 1986 → Doğum yılı, Piyano → Çalgısı, '
                   'Türkçe → Dili. Aynı türden değerler için aynı çoğul başlığı kullan. '
                   'Değerin kendisini başlığa yazma. Kanıttan çıkarılamıyorsa - yaz. '
                   'Her numaraya sadece alan adını yaz.',
                   dict(konu=subject,kayıtlar=data),
                   dict(type='object',properties=fields,required=list(fields)))
    titles=cache.get('dynamic-fields-v1',[subject,data],caption)
    final={}
    for j,row in enumerate(result.values()):
        role=titles[str(j)].strip()
        if not re.fullmatch(r'[a-zA-ZçÇğĞıİöÖşŞüÜ][\w -]{1,25}',role):
            continue
        if norm(role) in ('kaynaklar','alt dallar','belirsiz',norm(subject),norm(row['label'])):
            continue
        # An internal word from a proper name is not an edge type.
        if norm(role) in norm(row['label']).split()[1:-1]:
            continue
        row['group']=role
        final.setdefault((norm(role),norm(row['label'])),row)['evidence'].update(row['evidence'])
    return list(final.values())
