import unittest
from unittest.mock import Mock
from entity_review import ENTITY, check_entities, route_lists, list_rows
from graph_view import render
from bs4 import BeautifulSoup


class EntityTest(unittest.TestCase):
    def setUp(self):
        text='Tarih. Yerel müzeler Kent Müzesi: Yenilendi. Sanat Müzesi: Açıldı.'
        self.claims=[dict(role=ENTITY,label=name,evidence=text)
                     for name in ('Sanat Müzesi','Kent Müzesi','Yenilendi','Uydurma')]

    def test_review(self):
        cache=Mock()
        cache.get.return_value={'0':True,'1':True,'2':False,'3':True}
        self.assertEqual(check_entities(cache,self.claims),self.claims[:2])

    def test_list(self):
        groups={}
        for _ in range(2):
            self.assertFalse(route_lists(self.claims[:2],0,groups))
        rows=list_rows(groups)
        self.assertEqual(rows[0]['label'],'Müzeler')
        self.assertEqual(len(rows[0]['entries']),2)
        doc=BeautifulSoup(render(dict(question='Nereye?',sources=[dict(host='x.org',url='https://x.org')],
            branches=[],entries=[],entity_lists=rows)),'html.parser')
        self.assertIn('Müzeler',doc.select_one('nav a').text)
        self.assertIn('Tek yayın',doc.select_one('#list0').text)

    def test_single_and_unrelated(self):
        groups={}
        self.assertEqual(route_lists(self.claims[:1],0,groups),self.claims[:1])
        other=[dict(c,evidence=c['evidence'].replace('Yerel müzeler','Bilgi')) for c in self.claims]
        self.assertEqual(route_lists(other,0,groups),other)
        self.assertFalse(groups)
