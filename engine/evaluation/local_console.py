"""Loopback-only, single-job test console for progressive.py."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from html import escape
from pathlib import Path
import os
import secrets
import subprocess
import sys
import tempfile
from urllib.parse import parse_qs
from node_ui import interactive

PORT=int(os.getenv('CONTEXT_AI_UI_PORT','8765'))
HOST=f'127.0.0.1:{PORT}'
TOKEN=secrets.token_urlsafe()
ROOT=Path(__file__).resolve().parent
job=None
current=ROOT/'tree-bartin.html'
question="Bartın'da ne yenir?"
directory=tempfile.TemporaryDirectory()
graphs={}
options={}
running=None
def register(path,seed,cache,parent=None):
    key=secrets.token_hex(12)
    graphs[key]=(path,seed,cache,parent)
    return key

home=register(current,ROOT/'open-bartin.json',ROOT.parent/'.research-cache/progressive-demo')
STYLE="""<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Context AI · Araştırma</title><style>
*{box-sizing:border-box}body{background:#181818;color:#eceaf6;font:15px system-ui;margin:0}
main{max-width:990px;margin:auto;padding:18px 5% 0}form{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
input,button{font:inherit;border-radius:10px;padding:12px;border:1px solid #595466}
input[type=text]{flex:1;min-width:200px;background:#23232b;color:white}
button[value=stop]{background:transparent;color:#dcd5f0}button{background:#cbbaff;color:#211934;font-weight:600;cursor:pointer}p,label{color:#c1bfce;font-size:13px}
iframe{display:block;border:0;width:100%;height:calc(100dvh - 104px)}a{color:#cbbaff}
</style>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self,body,code=200):
        data=body.encode()
        self.send_response(code)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors 'self'; form-action 'self'")
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host')!=HOST:
            return self.reply('',403)
        if self.path=='/graph' or self.path.startswith('/tree/'):
            key=home if self.path=='/graph' else self.path[6:]
            if key not in graphs:
                return self.reply(STYLE+'<main>Oturum sona erdi. <a href="/graph">Ana ağaç</a></main>',404)
            path,_,_,parent=graphs[key]
            active=running==key and job is not None and job.poll() is None
            if not path.exists():
                if active:
                    return self.reply(STYLE+'<meta http-equiv=refresh content=1><main>Araştırma başlıyor…</main>')
                return self.reply(STYLE+'<main>İşlem durdu. <a href="'+(parent or '/graph')+'">Geri</a></main>')
            html=path.read_text()
            if not active and 'http-equiv="refresh"' in html:
                from bs4 import BeautifulSoup
                doc=BeautifulSoup(html,'html.parser')
                for tag in doc.select('meta[http-equiv="refresh"]'):
                    tag.decompose()
                html=str(doc).replace('</header>','</header><p>İşlem durdu. Son kayıt gösteriliyor.</p>')
            html,options[key]=interactive(html,TOKEN,key,parent,active)
            return self.reply(html)
        if self.path!='/':
            return self.reply('',404)
        info='Kayıtlı Bartın örneği gösteriliyor.' if job is None else 'Son araştırma aşağıda.'
        self.reply(STYLE+f"""<main><form method=post action="/">
        <input type=hidden name=token value="{TOKEN}">
        <input type=text aria-label="Araştırma sorusu" name=q maxlength=180 required value="{escape(question)}">
        <label><input type=checkbox name=fresh> Önbelleksiz</label>
        <button name=action value=start>Araştır</button>
        <button name=action value=stop formnovalidate>Durdur</button></form>
        <p>{info} Soru ve takip sorguları arama servislerine gönderilir.</p></main>
        <iframe title="Araştırma grafiği" src="/graph"></iframe>""")

    def do_POST(self):
        global job,current,question,home,running
        if self.path!='/' or self.headers.get('Host')!=HOST or self.headers.get('Origin')!='http://'+HOST:
            return self.reply('',403)
        size=self.headers.get('Content-Length','')
        if not size.isdecimal() or not 0<int(size)<=4096:
            return self.reply('',400)
        data=parse_qs(self.rfile.read(int(size)).decode(errors='replace'))
        if data.get('token')!=[TOKEN]:
            return self.reply('',403)
        active=job is not None and job.poll() is None
        location='/'
        if 'node' in data:
            key=data.get('graph',[''])[0]
            index=data['node'][0]
            if index not in options.get(key,{}):
                return self.reply('',400)
            label,query,anchor=options[key][index]
            parent='/tree/'+key+'#'+anchor
            if active:
                return self.reply(STYLE+'<main>Araştırma sürüyor. <a href="/tree/'+running+'">Süren araştırma</a> · <a href="'+parent+'">Geri</a></main>',409)
            _,seed,cache,_=graphs[key]
            path=Path(directory.name)/secrets.token_hex(12)
            running=register(path.with_suffix('.html'),seed,cache,parent)
            job=subprocess.Popen([sys.executable,'-B',str(ROOT/'node_research.py'),label,query,
                                  str(seed),str(cache),str(path.with_suffix('.json'))],
                                 cwd=ROOT.parent,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            location='/tree/'+running
        elif data.get('action')==['stop']:
            if active:
                job.terminate()
                job.wait(timeout=5)
            if data.get('graph')==[running] and running:
                location='/tree/'+running
        elif data.get('action')==['start']:
            if active:
                return self.reply(STYLE+'<main>Araştırma sürüyor. <a href="/">Grafiğe dön</a></main>',409)
            query=data.get('q',[''])[0].strip()
            if not 1<=len(query)<=180 or not any(c.isalnum() for c in query) or '\x00' in query:
                return self.reply(STYLE+'<main>Geçerli bir soru gir. <a href="/">Geri</a></main>',400)
            path=Path(directory.name)/secrets.token_hex(8)
            cache=path if 'fresh' in data else ROOT.parent/'.research-cache/progressive-demo'
            job=subprocess.Popen([sys.executable,'-B',str(ROOT/'progressive.py'),'--cache',str(cache),
                                  '--',query,str(path.with_suffix('.json'))],cwd=ROOT.parent,
                                 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            current=path.with_suffix('.html')
            home=running=register(current,path.with_suffix(".json"),cache)
            question=query
        else:
            return self.reply('',400)
        self.send_response(303)
        self.send_header('Location',location)
        self.end_headers()


if __name__=='__main__':
    HTTPServer(('127.0.0.1',PORT),Handler).serve_forever()

