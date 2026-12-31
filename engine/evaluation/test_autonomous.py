import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from auto_search import endpoint, structured, search
from autonomous import grounded, followup, focus_rows, research, finish, judge_batches, question_scope


class AutonomousTest(unittest.TestCase):
    @patch('autonomous.ask',return_value={'0':'evet','1':'hayır','2':'belirsiz'})
    def test_branch_requires_positive_type_evidence(self,model):
        batch=dict(url='https://a.org',labels=['Mars','Ay','X','Y'],
                   blocks=[dict(title='Gezegenler',text='Mars, Ay, X ve Y')])
        judge_batches('Güneş sistemi',[batch],topic='Gezegenler')
        self.assertEqual(batch['labels'],['Mars'])
        self.assertEqual(batch['uncertain'],['X','Y'])
        data=model.call_args.args[1]
        self.assertEqual(data['dal'],'Gezegenler')
        self.assertEqual(data['adaylar']['1'],dict(ad='Ay',alıntı='Mars, Ay, X ve Y'))


    def test_unsafe_destinations(self):
        for url in ['http://127.0.0.1/', 'http://169.254.169.254/', 'https://10.1.1.1',
                    'file:///tmp/x', 'http://a@host', 'https://host:8888',
                    'https://host\\@evil', 'http://127.1/']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                endpoint(url)

    def test_metadata(self):
        data = dict(name='Mars', features=['A','B','C'], image=['1','2','3'])
        html = '<script type="application/ld+json">'+json.dumps(data)+'</script>'
        rows = structured(html)
        self.assertEqual([r['text'] for r in rows],['A','B','C'])
        self.assertEqual(focus_rows(dict(rows=rows),'Venüs'),[])

    def test_follow_up(self):
        batch=dict(labels=['Mars','Mars','Ay'],blocks=[dict(text='Mars ve Venüs')])
        first=grounded([batch],'Gezegenler nelerdir?')
        self.assertEqual(len(first),1)
        self.assertIsNone(followup(first))
        self.assertEqual(followup(grounded([batch,batch],'Gezegenler nelerdir?')),'Mars')
        self.assertIsNone(followup([dict(label='site:foo.com',support=2)]))

    @patch('auto_search.news',return_value=[])
    @patch('auto_search.search_searxng')
    @patch('auto_search.read_page')
    def test_duplicate_page(self,read,engine,news):
        engine.return_value=dict(results=[dict(title='Python öğrenme',link='https://'+h)
                                         for h in ['x.org','www.x.org','y.org']])
        read.side_effect=lambda u:(u,[dict(title='',text='Python öğrenme')]*2)
        result=search('Python öğrenme',dict(anchor='Python',queries=[],terms=[]),budget=1)
        self.assertEqual(len(result['pages']),1)
        self.assertEqual(read.call_count,2)
        self.assertEqual(engine.call_count,1)

    @patch('autonomous.plan',return_value={})
    @patch('autonomous.search')
    def test_empty(self,engine,planner):
        engine.return_value=dict(question='Konu',pages=[],queries=[],candidates=[])
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'result.json'
            state=research('Konu',path)
            finish(state,path)
            self.assertIn('yanıt bulunamadı',path.with_suffix('.html').read_text())
            self.assertIsNone(state['focus'])


    def test_quantity_evidence(self):
        from autonomous import normalize_claims
        claims=[dict(label=name,source=i,role='parça') for i,name in
                enumerate(['3 adet disk','4 adet kablo','disk','kablo','5 hızlı disk'])]
        normalize_claims(claims)
        self.assertEqual([c['label'] for c in claims],['disk','kablo','disk','kablo','5 hızlı disk'])

    @patch('autonomous.plan',return_value={})
    @patch('autonomous.search')
    @patch('autonomous.ask')
    def test_automatic_topic(self,model,engine,planner):
        def page(host):
            return dict(host=host,url='https://'+host,title='Gezegenler',
                        rows=[dict(tag='p',title='',text='Mars bir gezegendir.')])
        engine.side_effect=[dict(question='Gezegenler?',plan={},pages=[page('a.org'),page('b.org')]),
                            dict(question='Mars',pages=[])]
        model.side_effect=[{'answers':['Mars']},{'answers':['Mars']},
                           {'0':'uygun'},{'0':'uygun'}]
        with tempfile.TemporaryDirectory() as temp:
            result=research('Gezegenler?',Path(temp)/'report.json')
        self.assertEqual(result['focus'],'Mars')
        self.assertEqual(engine.call_args.args[0],'Mars')

    @patch('autonomous.ask')
    def test_mixed_page_keeps_valid_candidates(self,model):
        def verdicts(task,data,schema):
            return {k:{'Mars':'uygun','Ay':'yanlış tür'}.get(c['ad'],'belirsiz')
                    for k,c in data['adaylar'].items()}
        model.side_effect=verdicts
        batch=dict(url='https://a.org',labels=['Mars','Ay','Plüton','Mars'],
                   blocks=[dict(title='Liste',text='Mars, Ay ve Plüton')])
        judge_batches('Gezegenler?',[batch])
        self.assertEqual((batch['labels'],batch['rejected'],batch['uncertain']),
                         (['Mars'],['Ay'],['Plüton']))
        self.assertEqual(model.call_args.args[1]['adaylar']['0'],
                         dict(ad='Mars',bölüm='Liste',metin='Mars, Ay ve Plüton'))

    @patch('autonomous.ask',return_value={})
    def test_missing_verdict_is_not_accepted(self,model):
        batch=dict(url='https://a.org',labels=[f'Ad {i}' for i in range(15)],blocks=[])
        judge_batches('Konu?',[batch])
        self.assertEqual(model.call_count,2)
        self.assertEqual((batch['labels'],len(batch['uncertain'])),([],15))

    @patch('autonomous.ask',return_value={'0':'uygun'})
    def test_mixed_page_needs_scope_evidence(self,model):
        self.assertEqual(question_scope("İzmir'de gezilecek yerler"),['İzmir'])
        self.assertEqual(question_scope('Gezegenler nelerdir?'),[])
        rows=[dict(text="Kordon: İzmir'in sahili"),dict(text='Kale: Ankara gezisi')]
        mixed=dict(url='https://a.org/gezi',title='Gezi',labels=['Kordon','Kale'],blocks=rows)
        judge_batches("İzmir'de gezilecek yerler",[mixed])
        self.assertEqual((mixed['labels'],mixed['uncertain']),(['Kordon'],['Kale']))
        model.return_value={'0':'uygun','1':'uygun'}
        titled=dict(mixed,title='İzmir rehberi',labels=['Kordon','Kale'])
        judge_batches("İzmir'de gezilecek yerler",[titled])
        self.assertEqual(titled['labels'],['Kordon','Kale'])
