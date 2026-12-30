"""Run from context-ai with four downloaded pages numbered in dataset order."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from bs4 import BeautifulSoup
from bartin_evidence import ask, GROUPS, LABEL, MODEL
from verify_graph import mentions, norm
from bartin_review import render

SELECTORS = ['.item .desc', '.td-post-content', '.post-body', '.content-text']
OUT = Path(__file__).with_name('bartin-sections.json')


def blocks(html, selector):
    soup = BeautifulSoup(html, 'html.parser')
    result = []
    for container in soup.select(selector):
        heading = ''
        for tag in container.select('h1,h2,h3,h4,h5,h6,p,li') or [container]:
            if tag.name == 'li' and tag.find('p'):
                continue
            value = ' '.join(tag.get_text(' ', strip=True).split())
            if not value:
                continue
            strong = tag.find(['strong','b'])
            prefix = ' '.join(strong.stripped_strings) if strong else ''
            if tag.name.startswith('h') or value == prefix:
                heading = value
            row = dict(tag=tag.name, title=heading, text=value)
            if prefix and value.startswith(prefix) and prefix.endswith(':'):
                row['title'] = prefix
            if row not in result:
                result.append(row)
    return result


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


def run(paths):
    sources = json.loads(Path('datasets/bartin-local.json').read_text())
    previous = json.loads(OUT.with_name('bartin-semantic.json').read_text())
    focus = previous['focus']
    question = previous['question']
    cache = json.loads(OUT.with_name("bartin-structured.raw.json").read_text())
    entries = {}
    raw = []
    for i, (s, selector, path) in enumerate(zip(sources, SELECTORS, paths, strict=True)):
        del s['text']
        s['host'] = urlsplit(s['url']).hostname
        rows = blocks(Path(path).read_text(), selector)
        if not rows:
            raise ValueError(s['name'])
        terms = [norm(w)[:5] for w in focus.split()]
        related = [r for r in rows if all(t in norm(r['title']+' '+r['text']) for t in terms)]
        # For long articles separate the lead from the heading index.
        if len(rows) > 50 and any(r['tag'].startswith('h') for r in rows):
            rows = [r for r in rows if not r['title'] or r['tag'].startswith('h')]
        related = [r for r in related if r['title']] or related
        for level, selected, topic in [('ana', rows, question), ('dal', related, focus)]:
            if not selected:
                continue
            result = next((c['output'] for c in cache if c['source']==i and c['level']==level and c['blocks']==selected), None)
            if result is None:
                result = extract(selected, level, topic)
            print(s['name'], level, len(selected), result, flush=True)
            raw.append(dict(source=i, level=level, blocks=selected, output=result))
            OUT.with_suffix('.raw.json').write_text(json.dumps(raw, ensure_ascii=False, indent=2))
            for group in GROUPS[level]:
                for label in result[group]:
                    if level == 'ana' and group==GROUPS[level][0] and any(norm(label)==norm(x) for x in result[GROUPS[level][1]]):
                        continue
                    hits = [r for r in selected if mentions(label, r['text']) or mentions(label, r['title'])]
                    if not hits:
                        continue
                    key = (level, group, norm(label))
                    entry = entries.setdefault(key, dict(level=level, group=group, label=label, evidence={}))
                    hit = max(hits, key=lambda r: len(r['text'])) if level=='dal' else hits[0]
                    entry['evidence'][i] = ' · '.join(dict.fromkeys(filter(None,[hit['title'],hit['text']])))
                    entry['support'] = len(entry['evidence'])
    for entry in entries.values():
        if entry['level'] != 'dal':
            continue
        for i, evidence in list(entry['evidence'].items()):
            verdict = ask('Does this paragraph explicitly support the relation between subject and object? '
                          'Co-occurrence alone is insufficient. Answer true or false.',
                          dict(subject=focus, relation=entry['group'], object=entry['label'], paragraph=evidence),
                          dict(type='object',properties={'supported':dict(type='boolean')},required=['supported']))
            if not verdict['supported']:
                del entry['evidence'][i]
                print('Rejected', i,entry['label'],flush=True)
        entry['support'] = len(entry['evidence'])
    report = dict(question=question, focus=focus, model=MODEL, sources=sources,
                  entries=sorted((e for e in entries.values() if e["support"]), key=lambda e:-e['support']))
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    OUT.with_suffix('.html').write_text(render(report).replace('Model hem çıkarımı hem de ikinci okumayı yaptı.', 'Ana dallarda metin eşleşmesi, ayrıntılarda ayrıca Qwen ile ikinci okuma uygulandı.'))


if __name__ == '__main__':
    run(sys.argv[1:])

