import unittest
from unittest.mock import Mock
from context_links import links
from graph_view import render
from bs4 import BeautifulSoup


class DescriptionTest(unittest.TestCase):
    def setUp(self):
        self.name='İzmir Saat Kulesi'
        self.cache=Mock()
        self.cache.get.return_value='İzmir'

    def read(self,text):
        return links(self.cache,self.name,[dict(rows=[dict(tag='metadata',text=self.name),
            dict(tag='p',text=text)])])

    def test_named_after(self):
        rows=self.read("İzmir Saat Kulesi, adını bulunduğu güzel kent İzmir'den alıyor.")
        self.assertEqual(rows[0]['group'],'Adının kökeni')
        doc=BeautifulSoup(render(dict(question='Kuleler',entries=[],
            sources=[dict(host='example.org',url='https://example.org/')],
            branches=[dict(label=self.name, entries=[],context=rows)])),'html.parser')
        self.assertIn('İzmir',doc.select_one('#d0 a.leaf').text)
        self.assertEqual(doc.select_one('#d0 a.leaf')['href'],'https://example.org/')

    def test_subject_alone_is_not_evidence(self):
        self.assertFalse(self.read("İzmir Saat Kulesi, adını eski bir saat ustasından alıyor."))

    def test_separate_sentence(self):
        self.assertFalse(self.read("İzmir Saat Kulesi burada bulunuyor. Başka bir yapı adını İzmir'den alıyor."))
        self.cache.get.assert_not_called()
