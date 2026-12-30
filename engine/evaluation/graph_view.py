"""Static, navigable HTML trees for both live and saved research."""
from collections import defaultdict
from html import escape
from urllib.parse import urlsplit
from verify_graph import norm

STYLE = """
*{box-sizing:border-box}body{margin:0;background:#181818;color:#fafafa;font:14px system-ui,sans-serif}
a{color:inherit;text-decoration:none}a:hover,a:focus-visible{outline:2px solid #bda6ff;outline-offset:3px}
header{display:none}[role=status]{font-size:12px;color:#b7b4c3;text-align:center;margin:10px auto 0}
section{overflow-x:auto;display:none;padding:0 14px 20px}section:target,#root{display:block}section:target~#root{display:none}
section:target{padding-top:14px}.back{display:inline-block;color:#c2b3eb;margin-left:2%}
nav{position:relative;margin:14px auto;width:min(450px,100%);height:var(--height)}
svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
path{fill:none;stroke:#777578;stroke-width:1.1;vector-effect:non-scaling-stroke}
.node{position:absolute;display:grid;place-items:center;transform:translate(-50%,-50%);width:var(--size,86px);aspect-ratio:1;border-radius:50%;border:1px solid #ffffff18;text-align:center;font-size:13px;font-weight:630;line-height:1.2;padding:7px;overflow-wrap:anywhere;text-wrap:balance;background:var(--fill,#262629)}
a.node:hover{filter:brightness(1.3)}.question{--size:114px;background:#282442;border:3px solid #ae95fc;font-size:16px;margin:0}
nav .question{left:18%;top:62px}nav a.node{left:78%}
.node small{font-weight:400;color:#c4bfca;font-size:11px;display:block;margin-top:4px}
.tree{min-width:calc(var(--units)*104px);max-width:1280px;margin:16px auto 0;position:relative;padding-top:152px}
.tree h1{top:58px;left:10%;--size:110px;font-size:14px}
.tree>svg{height:202px}.tree h1{z-index:1}.group .node{z-index:1}.groups{display:flex;align-items:flex-start;gap:0}
.group{position:relative;min-width:0;flex:var(--weight)}
.group .node{position:relative;transform:none;margin:auto;--size:94px}
.items{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:12px 18px;margin:36px 10px 0;position:relative}
.items:before{content:"";position:absolute;left:50%;top:-36px;height:20px;border-left:1px solid #777578}
.leaf{position:relative;padding:10px 6px;display:grid;place-items:center;border-radius:9px;background:#082f50;border:1px solid #174362;overflow-wrap:anywhere;line-height:1.25;text-align:center;font-size:13px}
.place{color:#bdcfea;display:block;margin-top:4px;font-size:11px}
.leaf:before{content:"";position:absolute;bottom:100%;height:14px;left:50%;border-left:1px solid #777578}
.leaf i{position:absolute;bottom:calc(100% + 14px);height:1px;background:#777578}
.sources .leaf{background:#272a32;border-color:#393e4a;color:#d8ccff}
details{max-width:940px;margin:20px auto;padding:12px;color:#ccc6dd}summary{cursor:pointer}
details p{line-height:1.6}details a{color:#c4aaff;margin-right:8px}
.empty{color:#aaa;text-align:center;margin:48px auto}
@media(max-width:800px){.tree{min-width:0;padding-top:0}.tree>svg{display:none}.tree h1{position:relative;left:auto;top:auto;transform:none;margin:12px auto}
.groups{flex-direction:column}.group{width:100%;padding:24px 0 12px;border-left:1px solid #777578;margin-left:2px}
.group:before{content:"";position:absolute;top:71px;left:0;width:50%;height:1px;background:#777578}
.items{gap:12px 6px}.leaf{font-size:12px}.tree h1:after{content:"";position:absolute;right:50%;top:100%;width:calc(50vw - 16px);height:12px;border-bottom:1px solid #777578;border-right:1px solid #777578}}
@media(max-width:400px){.node{font-size:12px}nav .question{--size:94px;font-size:14px}.items{grid-template-columns:repeat(2,minmax(0,1fr))}.leaf i{display:none}}
"""


def render(report):
    sources=report['sources']
    for source in sources:
        u=urlsplit(source['url'])
        if u.scheme not in ('http','https') or not u.hostname or u.username is not None:
            raise ValueError('Geçersiz kaynak')
    colors=['#1e322a','#203043','#42252b','#422f21','#262629']
    sections=[]
    def paths(lines):
        return ('<svg aria-hidden="true" viewBox="0 0 1000 1000" preserveAspectRatio="none">'+
                ''.join(f'<path d="{line}"/>' for line in lines)+'</svg>')

    def citations(row):
        return ''.join(f'<a target="_blank" rel="noreferrer" href="{escape(sources[int(i)]["url"])}" '
                       f'title="{escape(t)}">{escape(sources[int(i)]["host"])} ↗</a>'
                       for i,t in row['evidence'].items())

    def detail(anchor,title,rows,children=(),category=False,context=(),parent=None):
        groups=defaultdict(list)
        for row in rows:
            if category or (row.get('level')!='ana' and row['support']>=2):
                role=('Tek yayın' if len(row['evidence'])==1 else 'Birden çok yayın') if category else row['group']
                if role=='Bileşenler':
                    role='İçindekiler'
                groups[role].append((row['label'],'',row))
        for row in context:
            groups[row['group']].append((row['label'],'',row))
        rows=[*rows,*context]
        pivots={norm(name):link for name,link in children if any(norm(row['label'])==norm(name) for row in context)}
        for name,link in children:
            if norm(name) in pivots:
                continue
            groups['Alt dallar'].append((name,'#'+link,None))
        refs=sorted({int(i) for row in rows for i in row['evidence']})
        seen=set()
        for i in refs:
            s=sources[i]
            if s['url'] not in seen:
                host=s['host']
                short=host.removesuffix('.tr').removesuffix('.com')
                groups['Kaynaklar'].append((short[:1].upper()+short[1:],s['url'],None))
                seen.add(s['url'])
        if not groups:
            return ''
        weights=[min(2 if len(groups)>4 else 4,len(g)) for g in groups.values()]
        lines=[]
        columns=''
        for j,(label,items) in enumerate(groups.items()):
            w=weights[j]
            x=1000*(sum(weights[:j])+w/2)/sum(weights)
            y=730-140*j/max(1,len(groups)-1)
            origin=100+min(40,10*j)
            bend=12 if x>origin else -12
            lines.append(f'M{origin} 275 V{y-40} Q{origin} {y} {origin+bend} {y} H{x-bend} Q{x} {y} {x} {y+40} V990')
            src=label=='Kaynaklar'
            fill=colors[-1] if src else colors[j%4]
            columns+=f'<div class="group {"sources" if src else ""}" style="--weight:{w};--cols:{w}"><div class="node" style="--fill:{fill}">{escape(label)}</div><div class="items">'
            for i,(name,link,row) in enumerate(items):
                tag='a' if link else 'div'
                attrs=f' href="{escape(link)}"' if link else ''
                if src:
                    attrs+=' target="_blank" rel="noreferrer"'
                if row:
                    attrs+=' title="'+escape(' · '.join(sources[int(n)]['host'] for n in row['evidence']))+'"'
                if row and row in context:
                    link=sources[int(next(iter(row['evidence'])))]['url']
                    tag='a'
                    attrs=f' href="{escape(link)}" target="_blank" rel="noreferrer" title="{escape(next(iter(row["evidence"].values())))}"'
                    if norm(name) in pivots:
                        link='#'+pivots[norm(name)]
                        attrs=f' href="{link}" title="{escape(name)} ağacını aç"'
                    else:
                        name+=f" · {len(row['evidence'])} kaynak"
                place=f'<small class="place">{escape(row["place"])}</small>' if row and row.get('place') else ''
                rule=('left:50%;' if i==0 else 'left:-10px;')+('right:50%;' if i==w-1 else 'right:-10px;')
                line=f'<i style="{rule}"></i>' if i<w else ''
                columns+=f'<{tag} class="leaf"{attrs}>{line}{escape(name)}{" →" if link.startswith("#") else " ↗" if link else ""}{place}</{tag}>'
            columns+='</div></div>'
        notes=''.join(f'<p>{escape(r["label"])} · {citations(r)}</p>' for r in rows)
        back=links.get(norm(parent),'root') if parent else 'root'
        return (f'<section id="{anchor}"><a class="back" href="#{back}">← {escape(parent or report["question"])}</a>' 
                f'<div class="tree" style="--units:{sum(weights)}">{paths(lines)}<h1 class="node question">{escape(title)}</h1>'
                f'<div class="groups">{columns}</div></div><details><summary>Kaynaklar ve adaylar · {len(rows)}</summary>{notes}</details></section>')

    nodes=[]
    links={}
    for i,b in enumerate(report['branches']):
        links[norm(b['label'])]=f'd{i}'
        children=[(c['label'],f'd{j}') for j,c in enumerate(report['branches']) if c.get('parent')==b['label']]
        content=detail(f'd{i}',b['label'],b['entries'],children,context=b.get('context',()),parent=b.get('parent'))
        if not content:
            source_row=next((e for e in report['entries'] if norm(e['label'])==norm(b['label'])),None)
            if source_row:
                content=detail(f'd{i}',b['label'],[source_row])
                note='Araştırılıyor…' if b['reason']=='araştırılıyor' else 'Henüz desteklenen bir alt dal bulunamadı.'
                content=content.replace('</section>',f'<p class="empty">{note}</p></section>') 
        if not content:
            msg='Araştırılıyor…' if b['reason']=='araştırılıyor' else 'Bu dal için yeterli kaynak bulunamadı.'
            content=f'<section id="d{i}"><a class="back" href="#root">← Geri</a><div class="empty"><h2>{escape(b["label"])}</h2>{msg}</div></section>'
        sections.append(content)
    other=defaultdict(list)
    for n,row in enumerate(report['entries']):
        if row['support']>=2:
            target=links.get(norm(row['label']))
            if not target:
                target=f'r{n}'
                sections.append(detail(target,row['label'],[row]))
            nodes.append((row['label'],target,'',colors[0 if row['support']>=3 else 1]))
        else:
            other[row.get('category','Diğer')].append(row)
    for i,b in enumerate(report['branches']):
        if not b.get('parent') and not any(node[1]==f'd{i}' for node in nodes):
            nodes.append((b['label'],f'd{i}','','#203043'))
    for i,group in enumerate(report.get('entity_lists',[])):
        label=group['label']
        rows=group['entries']
        target=f'list{i}'
        sections.append(detail(target,label,rows,category=True))
        nodes.append((label,target,str(len(rows)),colors[3]))
    rest=[]
    for label,rows in other.items():
        if label.endswith(('ğler','ğlar')):
            label=label[:-4]+'k'+label[-3:]
        if len(rows)<2 or label=='Diğer':
            rest.extend(rows)
            continue
        target='c'+str(len(nodes))
        sections.append(detail(target,label,rows,category=True))
        nodes.append((label,target,str(len(rows)),colors[2+len(nodes)%2]))
    if rest:
        sections.append(detail('others','Diğer',rest,category=True))
        nodes.append(('Diğer','others',str(len(rest)),colors[-1]))
    height=max(135,104*len(nodes))
    lines=[]
    circles=''
    for i,(name,target,count,color) in enumerate(nodes):
        x=640-320*i/max(1,len(nodes)-1)
        y=1000*(52+104*i)/height
        start=1000*(36+52*i/max(1,len(nodes)-1))/height
        r=min(10,abs(y-start)/3)
        sign=1 if y>start else -1
        lines.append(f'M180 {start} H{x-14} Q{x} {start} {x} {start+sign*r} V{y-sign*r} Q{x} {y} {x+14} {y} H780')
        sub=f'<small>{count} aday</small>' if count else ''
        circles+=f'<a href="#{target}" class="node" style="top:{52+104*i}px;--fill:{color}"><div>{escape(name)}{sub}</div></a>'
    main=(f'<section id="root"><nav style="--height:{height}px">{paths(lines)}'
          f'<h1 class="node question">{escape(report["question"])}</h1>{circles}</nav></section>')
    return ('<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>Context · Araştırma</title><style>'+STYLE+'</style><header></header>'+''.join(sections)+main+'</html>')

