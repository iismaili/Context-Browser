"""Tell search results about another subject from those worth reading, before any page is read."""
import json
from urllib.parse import unquote, urlsplit

from bartin_evidence import ask

LIMITS=dict(title=300,url=2000,snippet=2000)
MAX_RESULTS=20
VERDICTS=['evet','genel','hayır']
# With ten results at once the model mixed them up; see "Alakasız sayfalar" in the README.
BATCH=5


def shown(result):
    parts=urlsplit(result['url'])
    return dict(baslik=result['title'][:120],adres=(parts.netloc+unquote(parts.path))[:90],
                ozet=result['snippet'][:180])


def off_topic(question,results,infer=ask):
    """Positions of the results about another subject; empty when that would leave nothing."""
    found=[]
    for start in range(0,len(results),BATCH):
        part=results[start:start+BATCH]
        keys=[str(i+1) for i in range(len(part))]
        said=infer('Kullanıcı bir arama yaptı. Her sonuç için karar ver. '
                   'evet: sayfa aranan bilgiyi veriyor. genel: aranan şeyin kendisini anlatan genel sayfa. '
                   'hayır: başka bir yeri, kişiyi, nesneyi veya olayı anlatıyor ya da aranan bilgiyle ilgisi yok. '
                   'Aynı türden başka bir şey de hayırdır: soru bir şehrin yemeklerini soruyorsa başka şehrin yemekleri, '
                   'bir lekeyi soruyorsa başka leke hayırdır. Haber, mağaza veya tanıtım sayfası aranan bilgiyi vermiyorsa hayırdır. '
                   'Aynı kapsamda soruya doğrudan yardımcı olan bir alt konu veya hizmet listesi de genel sayılır. '
                   'Sayfanın dili önemli değildir.',
                   dict(soru=question,sonuclar={k:shown(r) for k,r in zip(keys,part)}),
                   dict(type='object',required=keys,properties={k:dict(type='string',enum=VERDICTS) for k in keys}))
        found+=[start+i for i,k in enumerate(keys) if said.get(k)=='hayır']
    return found if len(found)<len(results) else []


def parse(raw):
    data=json.loads(raw)
    if not isinstance(data,dict) or set(data)!={'question','results'}:
        raise ValueError('fields')
    question,results=data['question'],data['results']
    if not isinstance(question,str) or not question.strip() or len(question)>300 or '\x00' in question:
        raise ValueError('question')
    if not isinstance(results,list) or not 0<len(results)<=MAX_RESULTS:
        raise ValueError('results')
    for item in results:
        if not isinstance(item,dict) or set(item)!=set(LIMITS):
            raise ValueError('result')
        for name,limit in LIMITS.items():
            if not isinstance(item[name],str) or len(item[name])>limit or '\x00' in item[name]:
                raise ValueError(name)
    return data
