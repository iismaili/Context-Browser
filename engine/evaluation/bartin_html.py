"""Run from context-ai with four downloaded pages numbered in dataset order."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from html_structure import blocks
from bartin_evidence import ask, GROUPS, LABEL, MODEL
from verify_graph import mentions, norm
from bartin_review import render

OUT = Path(__file__).with_name('bartin-general.json')


def extract(rows, level, subject):
    groups = GROUPS[level]
    schema = dict(type='object', required=groups, properties={
        g: dict(type='array', items=LABEL, maxItems=40) for g in groups})
    task = ('Sorunun doğrudan cevaplarının adlarını ve ilgili işletmeleri ayrı listele. '
            'Soruya ne cevabı veren nesneleri paragraflardan al. Mekân adlarını sadece ikinci listeye yaz. Her kart ayrı bir adaydır. Komşu kartları birleştirme. Malzemeleri çıkarma.'
            if level == 'ana' else
            'Sadece odak konusunun açıkça belirtilen bileşenlerini, konumunu, yanında kullanılanları '
            've onu sunan işletmeleri çıkar. Türkçe ekleri kaldır, her adı ayrı yaz. '
            'Aynı listede geçmek ilişki değildir. Başka konuların özelliklerini alma.')
    return ask(task + ' Yalnız metindeki isimleri kullan. Kanıt yoksa boş liste ver.',
               dict(konu=subject, bloklar=rows), schema)


def collect(paths, output):
    sources = json.loads(Path('datasets/bartin-local.json').read_text())
    previous = json.loads(OUT.with_name('bartin-semantic.json').read_text())
    focus = previous['focus']
    question = previous['question']
    raw = []
    for i, (s, path) in enumerate(zip(sources, paths, strict=True)):
        del s['text']
        s['host'] = urlsplit(s['url']).hostname
        rows = blocks(Path(path).read_text())
        if not rows:
            raise ValueError(s['name'])
        terms = [norm(w)[:5] for w in focus.split()]
        related = [r for r in rows if all(t in norm(r['title']+' '+r['text']) for t in terms)]
        # For long articles separate the lead from the heading index.
        batches = [('ana', rows, question)]
        if len(rows) > 50 and any(r['tag'].startswith('h') for r in rows):
            batches = [('ana', [r for r in rows if not r['title']], question),
                       ('ana', [r for r in rows if r['tag'].startswith('h')], question)]
        related = [r for r in related if r['title']] or related
        for level, selected, topic in batches + [('dal', related, focus)]:
            if not selected:
                continue
            result = extract(selected, level, topic)
            print(s['name'], level, len(selected), result, flush=True)
            raw.append(dict(source=i, level=level, blocks=selected, output=result))
    output.write_text(json.dumps(raw, ensure_ascii=False, indent=2))
    return sources, question, focus, raw


def run(paths):
    sources, question, focus, raw = collect(paths, OUT.with_suffix('.raw.json'))
    entries = {}
    for batch in raw:
        i, level = batch['source'], batch['level']
        selected, result = batch['blocks'], batch['output']
        for group in GROUPS[level]:
            for label in result[group]:
                if level == 'ana' and group==GROUPS[level][0] and any(norm(label)==norm(x) for x in result[GROUPS[level][1]]):
                    continue
                if level=='dal' and group==GROUPS[level][0] and any(mentions(label, word) for word in focus.split()[-1:]):
                    continue
                hits = [r for r in selected if mentions(label, r['text']) or mentions(label, r['title'])]
                if not hits:
                    continue
                key = (level, group, norm(label))
                entry = entries.setdefault(key, dict(level=level, group=group, label=label, evidence={}))
                hit = max(hits, key=lambda r: len(r['text'])) if level=='dal' else hits[0]
                context = [hit['text']]
                if level=='dal' and hit['title']:
                    context = [r['text'] for r in selected if r['title']==hit['title']]
                entry['evidence'][i] = ' · '.join(dict.fromkeys(filter(None,[hit['title'],*context])))
                entry['support'] = len(entry['evidence'])
    for entry in entries.values():
        if entry['level'] != 'dal':
            continue
        for i, evidence in list(entry['evidence'].items()):
            from verify_graph import check
            claim = dict(group=entry['group'], label=entry['label'], evidence=evidence)
            valid = check(focus, [claim])
            entry.setdefault('review', {})[i] = claim['reason']
            if not valid:
                del entry['evidence'][i]
                print('Rejected', i,entry['label'],flush=True)
        entry['support'] = len(entry['evidence'])
    report = dict(question=question, focus=focus, model=MODEL, sources=sources,
                  entries=sorted((e for e in entries.values() if e["support"]), key=lambda e:-e['support']))
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    OUT.with_suffix('.html').write_text(render(report).replace('Model hem çıkarımı hem de ikinci okumayı yaptı.', 'Ana dallarda metin eşleşmesi, ayrıntılarda ayrıca Qwen ile ikinci okuma uygulandı.'))


if __name__ == '__main__':
    if sys.argv[1:2] == ['--collect']:
        collect(sys.argv[2:], OUT.with_name('bartin-resolved.raw.json'))
    else:
        run(sys.argv[1:])

