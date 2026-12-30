import unittest
from unittest.mock import patch
from bs4 import BeautifulSoup
from node_research import page_html,select_pages,merge,research
from node_ui import interactive
from graph_view import render


class NodeTests(unittest.TestCase):
    def test_host_and_duplicate(self):
        def doc(host,name):
            return dict(host=host,title='Satürn',rows=[dict(text=f'Satürn gezegeninin bir uydusu olan {name} bu yıl incelendi.')])
        pages=[doc('tr.example.org','Titan'),doc('en.example.org','Atlas'),
               doc('other.org','Titan'),doc('news.com.tr','Rea')]
        self.assertEqual(len(list(select_pages('Satürn',pages))),2)

    def test_citations(self):
        sources=[dict(host=h) for h in ('tr.example.org','en.example.org','two.org')]
        rows=[]
        for i in range(3):
            merge(rows,dict(label='Titan',group='Uydu',evidence={str(i):str(i)}),sources)
        self.assertEqual(len(rows[0]['evidence']),2)

    def test_controls_at_any_depth(self):
        d=dict(topic='Mars',rows=[dict(label='Phobos',group='Uydular',evidence={'0':'Phobos'})],
               sources=[dict(host='example.org',url='https://example.org/')],checked=['example.org'],done=True,seconds=1)
        for depth in (0,1,5,100):
            html,options=interactive(page_html(d),'token','key','/tree/'+str(depth))
            doc=BeautifulSoup(html,'html.parser')
            self.assertIn(('Phobos','Phobos','root'),options.values())
            self.assertIn(('Uydular','Mars Uydular','root'),options.values())
            self.assertEqual(doc.select_one('.sources .leaf')['href'],'https://example.org/')
            self.assertEqual(doc.select_one('.trail a')['href'],'/tree/'+str(depth))
            self.assertTrue(doc.select_one('button.leaf[form=expand]'))
            self.assertIn('yeterli kanıt bulunamadı',doc.text)

    def test_place_is_shown_but_not_queried(self):
        rows=[dict(label=n,place='Konak',level='ana',support=1,category='Müzeler',evidence={'0':n})
              for n in ('Kent Müzesi','Deniz Müzesi')]
        page=render(dict(question='Müzeler?',branches=[],entries=rows,
                         sources=[dict(host='example.org',url='https://example.org/')]))
        html,options=interactive(page,'token','key')
        self.assertIn('Kent Müzesi',[label for label,_,_ in options.values()])
        self.assertFalse([o for o in options.values() if 'Konak' in o[1]])
        self.assertEqual(len(BeautifulSoup(html,'html.parser').select('button.leaf .place')),2)

    @patch('node_research.lookup',return_value={'pages':[]})
    def test_retry(self,lookup):
        out=[]
        research(None,'Deneme',{},out.append)
        self.assertEqual(lookup.call_count,2)
        self.assertTrue(out[-1]['done'])
        self.assertFalse(out[-1]['rows'])

    def test_name_prefix(self):
        page=dict(host='example.org',title='İzmir',
            rows=[dict(text='İzmir Üniversitesi Fen Dergisinin kısaltması İÜFD olarak yazılır.')])
        self.assertFalse(list(select_pages('İzmir',[page])))

    def test_nested_duplicate(self):
        rows=[dict(group='Bölge',label='Ege Bölgesi',evidence={'1':'İzmir Ege Bölgesi içinde.'})]
        merge(rows,dict(group='Ege Bölgesi',label='Ege',evidence={'0':'İzmir Ege kıyısında.'}),
              [dict(host='one.org'),dict(host='two.org')])
        self.assertEqual(len(rows),1)
        self.assertEqual(len(rows[0]['evidence']),2)
