"""Extract visible content from static HTML without executing page scripts."""
import re
from collections import Counter
from bs4 import BeautifulSoup, Tag

HEADINGS = ('h1','h2','h3','h4','h5','h6')
BLOCKS = (*HEADINGS, 'p', 'li', 'dt', 'dd', 'blockquote', 'pre', 'tr')
NOISE = re.compile(r'(?:^|[-_ ])(?:advertisement|ads|share|sidebar|comments|cookie|breadcrumb|related|pagination)(?:$|[-_ ])', re.I)


def text(node):
    return ' '.join(node.get_text(' ', strip=True).split())


def clean(soup):
    for tag in list(soup.find_all(True)):
        if tag.parent is None:
            continue
        attrs = ' '.join([tag.get('id', ''), *tag.get('class', [])])
        if (tag.name in ('script','style','template','svg','iframe','nav','aside','footer','form','head')
                or tag.get('role') in ('navigation','banner','contentinfo','dialog')
                or tag.has_attr('hidden') or tag.get('aria-hidden') == 'true'
                or re.search(r'(display\s*:\s*none|visibility\s*:\s*hidden)', tag.get('style',''), re.I)
                or NOISE.search(attrs)):
            tag.decompose()


def choose(root):
    best = (0, root, [])
    for node in [root, *root.find_all(['main','article','section','div','ul','ol','table','tbody'])]:
        children = [t for t in node.children if isinstance(t, Tag)]
        semantic = node.name in ('article','main') or node.get('role') == 'main'
        body = 'articleBody' in (node.get('property'),node.get('itemprop'))
        parts = [t for t in children if t.name in BLOCKS]
        if semantic or body:
            parts = node.find_all(BLOCKS)
        score = sum(min(len(text(t)), 350) for t in parts if not t.find('a') or t.name=='p')
        if body:
            score = score * 2 + 100
        elif semantic:
            score = score * .9 + 20
        cards = []
        if len(children) >= 3:
            shape = [(t.name, tuple(t.get('class', []))) for t in children]
            common, count = Counter(shape).most_common(1)[0]
            if count >= 3 and count >= len(children)*.6 and common[0] in ('a','div','article','section','li'):
                items = [t for t in children if t.name == common[0]]
                if any(t.find('img') or t.find(HEADINGS) for t in items) or common[0] in ('div','li','a'):
                    weighted = sum(min(len(text(t)),90) for t in items)
                    if any(t.find('img') for t in items):
                        weighted += 35*count
                    if weighted > score and not any(t.find(['p','li']) for t in items):
                        score, cards = weighted, items
        if score > best[0]:
            best = (score,node,cards)
    return best[1:]


def blocks(html):
    soup = BeautifulSoup(html, 'html.parser')
    clean(soup)
    root, cards = choose(soup.body or soup)
    rows, seen = [], set()
    heading = ''
    if cards:
        ids = {id(t) for t in cards}
        nodes = [t for t in root.children if isinstance(t, Tag) and
                 (id(t) in ids or t.name in HEADINGS)]
    else:
        nodes = root.find_all(BLOCKS)
    if not nodes:
        leaves = [n for n in root.find_all(['div','section']) if not n.find(['div','section'])]
        nodes = leaves or ([root] if root.name != '[document]' else [])
    for tag in nodes:
        if not cards and tag.name in ('li','blockquote') and tag.find(BLOCKS):
            if tag.find('p'):
                continue
            value = ' '.join(text(c) if isinstance(c, Tag) else str(c).strip()
                             for c in tag.children if getattr(c,'name',None) not in ('ul','ol')).strip()
        elif tag.name=='tr':
            value = ' | '.join(text(cell) for cell in tag.find_all(['th','td']))
        else:
            value = text(tag)
        if not value:
            continue
        strong = tag.find(['strong','b'])
        prefix = text(strong) if strong else ''
        if tag.name in HEADINGS or (not cards and value==prefix):
            heading = value
        title = prefix if prefix.endswith(':') and value.startswith(prefix) else heading
        key = (title, value)
        # A repeated heading still delimits a new section.
        if tag.name in HEADINGS or key not in seen:
            rows.append(dict(tag=tag.name, title=title, text=value))
            seen.add(key)
    return rows

