import unittest
from source_categories import enrich, outline
from html_structure import blocks


class SourceCategoriesTest(unittest.TestCase):
    def test_repeated_heading(self):
        rows = blocks('<main><h4>Minor</h4><h2>Major</h2><h3>A</h3><h3>B</h3>'
                      '<h2>Minor</h2><h3>C</h3><h3>D</h3></main>')
        self.assertEqual(outline(rows), {'Major':['A','B'],'Minor':['C','D']})

    def test_decimal_sections(self):
        rows = [dict(tag='li',text=s) for s in ('1. X','1.1. A','1.2. B','10.1. C')]
        self.assertEqual(outline(rows), {'1. X':['1.1. A','1.2. B']})

    def test_evidence(self):
        item = dict(level='ana',category='Diğer',originals=[dict(label='İki Ad')],support=2)
        report = dict(entries=[item])
        ref = dict(url='https://example.org',table=[['Grup'],['İki\nAd']])
        result = enrich(report,[ref])['entries'][0]
        self.assertEqual(result['category'],'Grup')
        self.assertEqual(result['support'],2)
        self.assertEqual(item['category'],'Diğer')
        other = dict(ref,table=[['Başka'],['İki Ad']])
        self.assertEqual(enrich(report,[ref,other])['entries'][0]['category'],'Diğer')

    def test_existing_category(self):
        item = dict(level='ana',category='X',originals=[dict(label='Kelime')])
        ref = dict(url='https://example.org',table=[['Grup'],['Kelime']])
        self.assertEqual(enrich(dict(entries=[item]),[ref])['entries'],[item])

