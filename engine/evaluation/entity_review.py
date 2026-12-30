"""Recheck named entities separately from their relation to a subject."""
import re
from collections import defaultdict
from bartin_evidence import ask
from verify_graph import norm

ENTITY = 'Kurum veya işletme'


def review_names(text, labels):
    fields = {str(i): {'type':'boolean'} for i in range(len(labels))}
    schema = dict(type='object', properties=fields, required=list(fields))
    return ask('Her aday metinde özel adıyla belirtilen bir kurum veya işletme mi? '
               'Yalnızca açıkça adlandırılmış kuruluşlar için true ver. '
               'Eylem, işlem, özellik, betimleme, genel tür veya belirsiz aday için false ver. '
               'Sıfırdan başlayan aday indekslerine göre cevapla.',
               dict(metin=text, adaylar=labels), schema)


def check_entities(cache, claims):
    groups = defaultdict(list)
    output = []
    for claim in claims:
        if claim['role'] != ENTITY:
            output.append(claim)
            continue
        label = claim['label'].strip()
        if re.search(r'(?<!\w)' + re.escape(label) + r'(?!\w)', claim['evidence'], re.I):
            groups[claim['evidence']].append(claim)
    for text, items in groups.items():
        labels = [c['label'] for c in items]
        verdict = cache.get('entity-review-v1', [text, labels], lambda: review_names(text, labels))
        output.extend(c for i,c in enumerate(items) if verdict.get(str(i)) is True)
    return output


def route_lists(claims, source, lists):
    """Separate named lists from incidental co-occurrences in a flattened passage."""
    passages = defaultdict(dict)
    for claim in claims:
        if claim['role'] != ENTITY:
            continue
        text = claim['evidence']
        match = re.search(r'(?<!\w)' + re.escape(claim['label']) + r'\s*:', text, re.I)
        if match:
            passages[text][match.start()] = claim
    routed = set()
    for text,hits in passages.items():
        category = None
        sections = defaultdict(list)
        for pos,claim in sorted(hits.items()):
            prefix = re.split(r'[.!?;\n]',text[:pos])[-1].strip().rstrip(':').strip()
            heading = re.fullmatch(r'(?:[\w-]+\s+){0,3}([a-zçğıöşü]{3,}(?:lar|ler))',prefix,re.I)
            if heading:
                category = heading[1].capitalize()
            elif prefix:
                category = None
            if category:
                sections[category].append(claim)
        for name,items in sections.items():
            if len({norm(c['label']) for c in items}) < 2:
                continue
            bucket = lists.setdefault(name, {})
            for claim in items:
                key = norm(claim['label'])
                item = bucket.setdefault(key, dict(label=claim['label'], evidence={}))
                item['evidence'][source] = text
                routed.add((text,key))
    return [c for c in claims if c['role'] != ENTITY or (c['evidence'],norm(c['label'])) not in routed]


def list_rows(lists):
    return [dict(label=name, entries=list(items.values())) for name,items in lists.items()]
