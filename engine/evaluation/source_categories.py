"""Recover explicit categories from supplied page outlines and column tables."""
import argparse
import json
import re
from collections import defaultdict
from copy import deepcopy
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

from discover import render_categories
from html_structure import blocks
from verify_graph import norm


def outline(rows):
    groups = defaultdict(list)
    headings, sections = {}, {}
    for row in rows:
        tag, label = row['tag'], row['text']
        if re.fullmatch('h[1-6]', tag):
            depth = int(tag[1])
            headings = {n:t for n,t in headings.items() if n < depth}
            if depth-1 in headings:
                groups[headings[depth-1]].append(label)
            headings[depth] = label
        elif tag == 'li':
            match = re.fullmatch(r'(\d+(?:\.\d+)*)\.?\s+(.+)', label)
            if match:
                number = match[1]
                parent = number.rpartition('.')[0]
                if parent in sections:
                    groups[sections[parent]].append(label)
                sections[number] = label
    return {key:list(dict.fromkeys(items)) for key,items in groups.items() if len(set(items))>=2}


def column_matches(table, labels):
    headers, *body = table
    if not body or not all(headers) or any(len(r)!=len(headers) for r in body):
        raise ValueError('Eksik tablo başlığı veya sütun')
    matches = defaultdict(set)
    lookup = {norm(label) for label in labels}
    for row in body:
        for title, cell in zip(headers, row):
            lines = (cell or '').splitlines()
            for i in range(len(lines)):
                for n in range(1,min(4,len(lines)-i)+1):
                    name = ' '.join(lines[i:i+n])
                    key = norm(re.sub(r'\s+\([^()]*\)$','',name))
                    if key in lookup:
                        matches[title].add(key)
    return matches


def enrich(report, tables, level='ana'):
    data = deepcopy(report)
    for row in data['entries']:
        if row['level'] != level or row['category'] != 'Diğer':
            continue
        labels = [x['label'] for x in row['originals']]
        evidence = []
        for ref in tables:
            url = urlsplit(ref['url'])
            if url.scheme not in ('http','https') or not url.hostname:
                raise ValueError('Geçersiz kaynak')
            for title, keys in column_matches(ref['table'], labels).items():
                evidence.append(dict(category=title, matches=sorted(keys), url=ref['url']))
        if evidence:
            row['category_evidence'] = evidence
            if len({norm(x['category']) for x in evidence}) == 1:
                row['category'] = evidence[0]['category']
    return data


def render(report):
    notes = []
    for row in report['entries']:
        for ref in row.get('category_evidence', []):
            notes.append('<li>'+escape(row['label'])+' → <a href="'+escape(ref['url'])+'">'
                         +escape(ref['category'])+'</a></li>')
    summary = '<details open><summary>Tablodaki kategori eşleşmeleri</summary><ul>'+''.join(notes)+'</ul></details>'
    return render_categories(report).replace('</main>',summary+'</main>',1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('report',type=Path)
    parser.add_argument('tables',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--page',nargs=2,action='append',default=[])
    args = parser.parse_args()
    result = enrich(json.loads(args.report.read_text()),json.loads(args.tables.read_text()))
    result['outlines'] = {url:outline(blocks(Path(file).read_text())) for url,file in args.page}
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2))
    args.output.with_suffix('.html').write_text(render(result))

