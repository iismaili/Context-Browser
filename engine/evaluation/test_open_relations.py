import unittest
from unittest.mock import Mock
from bs4 import BeautifulSoup
from adaptive import entity_jobs
from graph_view import render
from open_relations import discover


class OpenTest(unittest.TestCase):
    def test_free_title_and_evidence(self):
        cache=Mock()
        cache.get.side_effect=[
            [dict(hedef='Titan',başlık='Uydusu'),dict(hedef='Mars',başlık='Gezegen')],
            dict(doğrudan=True,alan='Uydusu'),{'0':'En büyük uydusu'}]
        text='Satürn gezegeninin en büyük uydusu Titan olarak bilinir.'
        result=discover(cache,'Satürn',[dict(rows=[dict(text=text)])])
        self.assertEqual(result,[dict(label='Titan',group='En büyük uydusu',evidence={0:text})])

    def test_rejected_relation(self):
        cache=Mock()
        cache.get.side_effect=[[dict(hedef='Venüs',başlık='Uydusu')],dict(doğrudan=False,alan='-')]
        text='Satürn gezegeninin en büyük uydusu Venüs değildir.'
        self.assertFalse(discover(cache,'Satürn',[dict(rows=[dict(text=text)])]))

    def test_pivot(self):
        row=dict(group='İl',label='İzmir',evidence={0:'İzmir'})
        self.assertEqual(len(list(entity_jobs([row],'İzmir Saat Kulesi',2))),1)
        self.assertFalse(list(entity_jobs([row],'İzmir',2)))
        self.assertFalse(list(entity_jobs([dict(row,label='İzmir:site')],'İzmir:site kulesi',2)))
        branches=[dict(label='İzmir Saat Kulesi',entries=[],context=[row]),
                  dict(label='İzmir',parent='İzmir Saat Kulesi',entries=[],
                       context=[dict(row,label='Ege',group='Bölgesi')])]
        doc=BeautifulSoup(render(dict(question='Kuleler',entries=[],branches=branches,
           sources=[dict(host='example.org',url='https://example.org/')])), 'html.parser')
        self.assertEqual(doc.select_one('#d0 a.leaf')['href'],'#d1')
        self.assertEqual(doc.select_one('#d1 .back')['href'],'#d0')
        self.assertEqual(len(doc.select('nav a')),1)
        self.assertNotIn('Alt dallar',doc.select_one('#d0').text)
