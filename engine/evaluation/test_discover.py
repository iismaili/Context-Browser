import unittest
from bs4 import BeautifulSoup
from discover import (candidates, compatible, cluster, headings, locate, merge, np,
                      render_categories, safe_title)


def row(label, index=0, group='Yanıtlar'):
    return dict(label=label,level='ana',group=group,category='Küme',support=1,
                evidence={str(index):'Metin'})


class DiscoveryTest(unittest.TestCase):
    sources = [dict(url='https://a.org',name='A'),dict(url='https://www.a.org',name='B'),
               dict(url='https://b.org',name='C')]

    def test_similarity_not_identity(self):
        self.assertFalse(compatible('Açık sistem', 'Kapalı sistem','Sistemler'))
        self.assertFalse(compatible('Yoğurt','Ballı Yoğurt','Ne yenir?'))
        self.assertFalse(compatible('Ankara',"Ankara'da merkez",'Gezi'))

    def test_spacing(self):
        self.assertTrue(compatible('Web sunucusu','Websunucusu','Ağ'))

    def test_non_transitive(self):
        plan = dict(ana=dict(rows=[row('A'),row('B',1),row('C',2)],
                             checks=[dict(labels=list(pair),verdict='aynı') for pair in ['AB','BC']]))
        entries = merge(plan,self.sources)['entries']
        self.assertEqual(len(entries),2)
        self.assertEqual(sum(e['support'] for e in entries),2)
        self.assertEqual(sum(len(e['originals']) for e in entries),3)

    def test_roles(self):
        self.assertEqual(len(cluster([row('A'),row('B',group='Farklı')],np.ones((2,1)))),2)

    def test_plural(self):
        self.assertEqual(safe_title('Tatlıs','tatlısı'),'Tatlılar')

    def test_note_is_not_a_category(self):
        rows = [row('Yerebatan Sarnıcı (Fatih)'),row('Zeyrek Hamam (Fatih)')]
        self.assertEqual(headings(rows,[[0,1]],infer=lambda *a:self.fail('başlık istenmemeli')),{})

    def test_location_needs_confirmation(self):
        rows = [row('Deniz Müzesi (Beşiktaş)'),row('Dünya Sağlık Örgütü (DSÖ)'),row('Mars')]
        locate('Konu',rows,infer=lambda *a:{'0':'konum','1':'diğer'})
        self.assertEqual([(r['label'],r.get('place')) for r in rows],
                         [('Deniz Müzesi','Beşiktaş'),('Dünya Sağlık Örgütü (DSÖ)',None),('Mars',None)])

    def test_plural_variant_keeps_names_and_evidence(self):
        a = row('İzmir Arkeoloji Müzesi')
        b = dict(row('İzmir Arkeoloji Müzeleri',2),full='İzmir Arkeoloji Müzeleri (Konak)',place='Konak')
        self.assertEqual(len(list(candidates([a,b]))),1)
        self.assertTrue(compatible(a['label'],b['label'],"İzmir'de gezilecek yerler"))
        self.assertFalse(compatible('İzmir Arkeoloji Müzesi','İzmir Atatürk Müzesi','İzmir'))
        plan = dict(ana=dict(rows=[a,b],checks=[dict(labels=[a['label'],b['label']],verdict='aynı')]))
        entry, = merge(plan,self.sources)['entries']
        self.assertEqual((entry['support'],entry['place']),(2,'Konak'))
        self.assertEqual([o['label'] for o in entry['originals']],
                         ['İzmir Arkeoloji Müzesi','İzmir Arkeoloji Müzeleri (Konak)'])

    def test_same_name_different_place(self):
        a,b = (dict(row('Merkez Park',i),place=p) for i,p in ((0,'Adana'),(2,'Bursa')))
        self.assertEqual(list(candidates([a,b])),[])
        plan = dict(ana=dict(rows=[a,b],checks=[dict(labels=['Merkez Park']*2,verdict='aynı')]))
        self.assertEqual(len(merge(plan,self.sources)['entries']),2)

    def test_html(self):
        item = row('<script>x</script>')
        item.update(originals=[],category='<img src=x>')
        page = render_categories(dict(entries=[item],sources=self.sources,
                                      question='Konu',focus=item['label']))
        soup = BeautifulSoup(page,'html.parser')
        self.assertFalse(soup.select('script,img'))
        self.assertTrue(soup.select_one('a[href="#focus"]'))

