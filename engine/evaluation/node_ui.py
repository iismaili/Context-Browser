"""Attach same-origin POST actions to generated topic nodes, never to citations."""
import re
import hashlib
from bs4 import BeautifulSoup

CSS="""
button{font:inherit;color:inherit;cursor:pointer}
button.node:hover,button.leaf:hover,button:focus-visible{outline:2px solid #bfabff;filter:brightness(1.25)}
nav button.node{left:78%}
.trail{display:flex;gap:15px;align-items:center;padding:14px 4%;color:#ccbbff}
.trail button{background:transparent;border:1px solid #6b617b;border-radius:9px;padding:6px 12px}
.leaf small{color:#bdcfea;display:block;margin-top:4px;font-size:11px}
"""
def interactive(html,token,graph,parent=None,active=False):
    doc=BeautifulSoup(html,'html.parser')
    doc.style.append(CSS)
    form=doc.new_tag('form',id='expand',method='post',action='/')
    for name,value in [('token',token),('graph',graph)]:
        field=doc.new_tag('input',attrs=dict(type='hidden',name=name,value=value))
        form.append(field)
    doc.html.append(form)
    trail=doc.new_tag('div',attrs={'class':'trail'})
    if parent:
        for url,title in [(parent,'← Geri'),('/graph','Ana ağaç')]:
            a=doc.new_tag('a',href=url)
            a.string=title
            trail.append(a)
    if active:
        stop=doc.new_tag('button',attrs=dict(form='expand',name='action',value='stop'))
        stop.string='Durdur'
        trail.append(stop)
    if trail.contents:
        doc.header.insert_after(trail)
    options={}
    for node in doc.select('nav a.node, .group:not(.sources) > .node, .group:not(.sources) .leaf'):
        section=node.find_parent('section')
        title=section.h1.get_text(strip=True) if section.h1 else ''
        # The location is shown, but it is not part of the name or the query.
        place=node.select_one('.place')
        if place:
            place.extract()
        label=node.get_text(' ',strip=True)
        label=re.sub(r'\s*(?:→|↗)$','',label).strip()
        label=re.sub(r'\s+\d+ aday$','',label)
        parts=re.split(r' · (?=\d+ kaynak$)',label)
        label=parts[0]
        if not label or len(label)>110 or not any(c.isalnum() for c in label):
            if place:
                node.append(place)
            continue
        group='node' in node['class'] and node.find_parent('nav') is None
        query=(title+' '+label)[:150] if group else label
        anchor=section.get('id','root')
        node.name='button'
        for attr in ('href','target','rel'):
            node.attrs.pop(attr,None)
        item=(label,query,anchor)
        option=hashlib.sha256(repr(item).encode()).hexdigest()[:24]
        node.attrs.update(form='expand',name='node',value=option,type='submit',
                          title=f'{query} için kaynakları araştır')
        if not node.find_parent('nav'):
            line=node.find('i')
            node.clear()
            if line:
                node.append(line)
            node.append(label)
            if len(parts)>1:
                sub=doc.new_tag('small')
                sub.string=parts[1]
                node.append(sub)
        if place:
            node.append(place)
        options[option]=item
    return str(doc),options
