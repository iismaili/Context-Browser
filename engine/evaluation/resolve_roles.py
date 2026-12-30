"""Ground candidates in source blocks and arbitrate exclusive roles per subject."""
import json
from collections import defaultdict, Counter
from pathlib import Path
from urllib.parse import urlsplit

from bartin_evidence import ask, GROUPS, MODEL
from bartin_review import render
from verify_graph import mentions, norm


def classify(subject, roles, candidates):
    """Blind second reading. Never send first-pass labels as proposed answers."""
    choices = ['Belirsiz', *roles]
    schema = {'type': 'object', 'additionalProperties': False,
              'properties': {str(i): {'type': 'string', 'enum': choices}
                             for i in range(len(candidates))}}
    schema['required'] = list(schema['properties'])
    task = ('Her aday için yalnız kendi kanıtına göre konuyla ilişkisini sınıflandır. '
            'Yalnız verilen rollerden birini seç. Konunun kendisini, '
            'soru içinde zaten verilen bilgiyi, genel üst kavramları, desteklenmeyen '
            'veya olumsuzlanan ilişkileri Belirsiz seç. Adayın bir parça olması ve eşlik etmesi farklı ilişkilerdir. Aynı paragrafta geçmek tek başına kanıt değildir. '
            'Başlıklar altlarındaki metnin bağlamını belirtir. Her numara için tek sınıf seç.')
    texts = list(dict.fromkeys(c['evidence'] for c in candidates))
    data = {str(i): [c['label'], texts.index(c['evidence'])] for i, c in enumerate(candidates)}
    task += ' Aday verisi [ad, metin numarası] biçiminde. Metin numaraları sıfırdan başlar. Rol tanımlarına uy.'
    result = ask(task, dict(konu=subject, roller=roles, metinler=texts, adaylar=data), schema)
    return [result.get(str(i)) for i in range(len(candidates))]


def candidates_for(batch, subject):
    proposals = {}
    for role, labels in batch['output'].items():
        for label in labels:
            key = norm(label)
            if not key or key == norm(subject) or (subject.endswith('?') and mentions(label, subject)):
                continue
            item = proposals.setdefault(key, dict(label=label, proposed=[]))
            if role not in item['proposed']:
                item['proposed'].append(role)
    for item in proposals.values():
        rows = batch['blocks']
        hits = [r for r in rows if mentions(item['label'], r['text'])
                or mentions(item['label'], r['title'])]
        if not hits:
            continue
        hit = max(hits, key=lambda r: len(r['text']))
        title = hit['title']
        context = [hit['text']]
        if title and len(rows) <= 6:
            context = [r['text'] for r in rows if r['title'] == title]
        evidence = ' · '.join(dict.fromkeys(filter(None, [title, *context])))
        if not subject.endswith('?') and norm(subject).split()[-1] in {
                norm(item['label']) + suffix for suffix in ('sı','si','su','sü')}:
            continue
        yield dict(item, source=batch['source'], level=batch['level'], evidence=evidence)


def reconsider(subject, roles, item):
    choices = ['Belirsiz', *roles]
    schema = dict(type='object', properties={
        'reason': dict(type='string', maxLength=85),
        'role': dict(type='string', enum=choices)}, required=['reason','role'])
    result = ask('Tek adayın metindeki rolünü kısaca gerekçelendir ve seç. '
                 'Başlık bir işletme adıysa işletme olarak işaretle. '
                 'Aday bir üst kavramsa veya kanıt yetersizse Belirsiz seç.',
                 dict(konu=subject, aday=item['label'], roller=roles, metin=item['evidence']), schema)
    return result['role'], result['reason']


def consensus(item):
    # A new role needs support from at least one previous reading.
    role = item['role']
    if 'initial' in item and role and role != item['initial'] and role not in item['proposed']:
        item['unconfirmed'] = role
        item['role'] = None
    return item


def arbitrate(records, sources):
    buckets = defaultdict(lambda: defaultdict(list))
    for item in records:
        host = urlsplit(sources[item['source']]['url']).hostname
        if not host or not item['role']:
            continue
        buckets[item['level'], norm(item['label'])][host.removeprefix('www.')].append(item)
    entries, conflicts = [], []
    for (level, key), hosts in buckets.items():
        # One vote per host. A host contradicting itself abstains.
        voters = [items[0] for items in hosts.values() if len({r['role'] for r in items}) == 1]
        counts = Counter(r['role'] for r in voters)
        winner = next((role for role, n in counts.items() if 2*n > len(voters)), None)
        if len(counts) > 1 or len(voters) != len(hosts):
            conflicts.append(dict(level=level, label=key, votes=dict(counts), winner=winner))
        if not winner:
            continue
        accepted = [r for r in voters if r['role'] == winner]
        evidence = {r['source']: r['evidence'] for r in accepted}
        entries.append(dict(level=level, label=accepted[0]['label'], group=winner,
                            support=len(evidence), evidence=evidence))
    return sorted(entries, key=lambda e: -e['support']), conflicts


def resolve(batches, sources, subjects, taxonomy, judge=classify, review=None):
    audit = []
    for batch in batches:
        level = batch['level']
        roles = taxonomy[level]
        subject = subjects[level]
        items = list(candidates_for(batch, subject))
        chunk, size = [], 0
        def evaluate(part):
            predictions = judge(subject, roles, part)
            for item, role in zip(part, predictions, strict=True):
                if review and (len(item['proposed']) > 1 or role not in item['proposed']):
                    item['initial'] = role
                    role, item['reason'] = review(subject, roles, item)
                audit.append(consensus(dict(item, role=role if role in roles else None)))
        for item in items:
            length = len(item['evidence'])
            if length > 3500:
                audit.append(dict(item, role=None, reason='context_limit'))
                continue
            if chunk and (size + length > 3500 or len(chunk) >= 12):
                evaluate(chunk)
                chunk, size = [], 0
            chunk.append(item)
            size += length
        if chunk:
            evaluate(chunk)
    entries, conflicts = arbitrate(audit, sources)
    return dict(entries=entries, conflicts=conflicts, audit=audit)


def render_decisions(report):
    from html import escape
    decisions = []
    for item in report['audit']:
        if 'initial' not in item:
            continue
        name = report['sources'][item['source']]['name']
        decisions.append('<li><b>' + escape(item['label']) + '</b> · ' + escape(name)
                         + ' · ' + escape(item['initial'] or 'Belirsiz') + ' → '
                         + escape(item['role'] or 'Belirsiz') + '<br>'
                         + escape(item['reason']) + '</li>')
    section = (f'<details><summary>Tek tek incelenen {len(decisions)} karar</summary>'
               '<p>İlk sınıf → ikinci okuma. Gerekçeler model tarafından üretildi.</p>'
               '<ol>' + ''.join(decisions) + '</ol></details>')
    return render(report).replace('</main>', section + '</main>', 1)


if __name__ == '__main__':
    path = Path(__file__).with_name('bartin-resolved.json')
    original = json.loads(path.with_name('bartin-general.json').read_text())
    batches = json.loads(path.with_suffix('.raw.json').read_text())
    sources = original['sources']
    topics = dict(ana=original['question'], dal=original['focus'])
    roles = {
        'ana': dict(zip(GROUPS['ana'], [
            'Sorulan şeyin kendisi. Nerede bulunduğunu belirten yer veya kuruluş hariç.',
            'İşletme, kuruluş, konum veya hizmet sağlayıcı adı.'], strict=True)),
        'dal': dict(zip(GROUPS['dal'], [
            'Konunun içinde bulunan somut parça veya malzeme.',
            'Coğrafi yer.',
            'Konunun dışında kalan, ona eşlik eden ayrı nesne.',
            'İşletme, kurum veya hizmet sağlayıcı adı.'], strict=True))
    }
    result = resolve(batches, sources, topics, roles, review=reconsider)
    report = dict(question=topics['ana'], focus=topics['dal'], sources=sources, model=MODEL, **result)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    path.with_suffix('.html').write_text(render_decisions(report))

