"""Read descriptive paragraphs independently of structured lists."""
import re
from bartin_evidence import ask, LABEL
from verify_graph import norm, mentions


def contexts(subject, pages):
    seen=set()
    for i,page in enumerate(pages):
        for row in page.get('rows',[]):
            text=row['text'].strip()
            if row.get('tag')=='metadata' or not 48<=len(text)<=750 or not mentions(subject,text):
                continue
            if norm(text) in seen or text.count(',')>9:
                continue
            seen.add(norm(text))
            yield i,text


# Each question is asked only when the sentence contains an explicit relation.
CUES = {
    'Adının kökeni': (r"\badını\b.{0,110}\b(?:alıyor|almıştır|alır|almış)\b", 'Adını kimden veya nereden alıyor?'),
    'Yöresi': (r"'(?:n?[ıiuü]n) (?:meşhur|ünlü|yöresel|geleneksel)|\b(?:yöresine|kentinde|ilinde|ilçesinde)\b", 'Hangi şehir veya bölgeye özgü?'),
    'Birlikte sunulanlar': (r'\byanına (?:da |de )?|\byanında\b|\bbirlikte (?:servis|sunul)', 'Odağın yanında sunulan diğer şeyin tam adı nedir? Bileşenleri yazma.'),
    'Görünüm': (r'\b(?:renkli|rengârenk|görünüm\w*|biçiminde|şeklinde)\b', 'Odağın görünümünü ifade eden sıfat nedir?'),
    'Kullanım alanı': (r'\b(?:kullanılır|kullanılıyor|kullanılmaktadır)\b', 'Hangi amaçla kullanılır?'),
    'Üretici': (r'\btarafından (?:üretil|geliştiril|tasarlan)', 'Üreten kuruluş veya kişi kim?'),
}


def candidates(subject,pages):
    for i,text in contexts(subject,pages):
        for sentence in re.split(r'(?<=[.!?])\s+',text):
            if not mentions(subject,sentence) or len(sentence)>450:
                continue
            for role,(pattern,question) in CUES.items():
                if re.search(pattern,norm(sentence)):
                    yield i,role,question,sentence


def answer(subject,question,sentence):
    schema=dict(type='object',properties=dict(cevap=LABEL),required=['cevap'])
    return ask('Soruyu sadece cümleye göre yanıtla. Cevap olarak metinden 1-4 sözcük kopyala. '
               'Özel adın çekim ekini çıkar. Cevap odak kavramının kendisi olamaz. '
               'Belirsizse veya olumsuzsa "-" yaz.',
               dict(odak=subject,cümle=sentence,soru=question),schema)['cevap']


def links(cache,subject,pages):
    rows={}
    for n,(source,role,question,text) in enumerate(candidates(subject,pages)):
        if n>=10:
            break
        name=cache.get('context-answer-v1',[subject,question,text],
                       lambda:answer(subject,question,text)).strip()
        outside=re.sub(r'(?<!\w)'+re.escape(norm(subject))+r'(?!\w)',' ',norm(text))
        if len(name)<2 or len(name.split())>4 or not mentions(name,outside):
            continue
        if role=='Adının kökeni' and not re.search(r'\badını\b.*(?<!\w)'+re.escape(norm(name))+r"['’]?[dt][ae]n\b",outside):
            continue
        if role=='Yöresi' and not name[:1].isupper():
            continue
        row=rows.setdefault((role,norm(name)),dict(group=role,label=name,evidence={}))
        row['evidence'][source]=text
    return list(rows.values())
