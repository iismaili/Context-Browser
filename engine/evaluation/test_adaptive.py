import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
from bs4 import BeautifulSoup
from adaptive import Cache, queue_for, explore, render, inspect_branch


class AdaptiveTest(unittest.TestCase):
    def test_cache(self):
        fn=Mock(return_value={'a':1})
        with tempfile.TemporaryDirectory() as tmp:
            for t,refresh in [(10,False),(11,False),(21,False),(22,True)]:
                with patch('adaptive.time',return_value=t):
                    c=Cache(Path(tmp),10,refresh)
                    c.get('test',['x'],fn)['a']=0
                    c.db.close()
            self.assertEqual(fn.call_count,3)

    def test_misses(self):
        with tempfile.TemporaryDirectory() as tmp:
            c=Cache(Path(tmp),3600)
            for _ in range(2):
                c.get('search','q',lambda:dict(pages=[]))
            self.assertEqual(c.misses['search'],2)
            with self.assertRaises(ValueError):
                c.get('test',1,lambda:int('bad'))
            self.assertEqual(c.get('test',1,lambda:42),42)
            c.db.close()

    def test_safe_queries(self):
        choices=queue_for([dict(label=x,support=2) for x in
                           ['site:host','abc@example.com','Mars','-filter']],1)
        self.assertEqual([x['label'] for x in choices],['Mars'])

    @patch('adaptive.inspect_branch')
    @patch('adaptive.lookup')
    @patch('adaptive.root')
    def test_depth_and_budget(self,root,lookup,inspect):
        root.return_value=({'pages':[]},[],dict(entries=[
            dict(label='Venüs',support=1),dict(label='Mars',support=3)]))
        lookup.return_value={'pages':[]}
        inspect.return_value=([dict(label='Phobos',support=2)],[],2)
        cache=Mock(hits={},misses={})
        def calls(limit,depth,target):
            result=explore(cache,'Konu',limit,depth,target)
            return [b['query'] for b in result['branches']]
        self.assertEqual(calls(3,2,4),['Mars','Mars Phobos'])
        self.assertEqual(calls(3,2,1),['Mars'])
        self.assertEqual(calls(1,2,4),['Mars'])
        self.assertEqual(calls(3,1,4),['Mars'])
        self.assertEqual(calls(3,0,4),[])

    @patch('adaptive.relations')
    def test_early_stop(self,relations):
        relations.return_value=[dict(label='Phobos',level='dal',role='Uydu',evidence='Phobos')]
        pages=[dict(url='https://'+h,host=h,title='Mars',rows=[
            dict(tag='p',text='Mars Phobos '+h)]) for h in ['a.org','a.org','b.org','c.org']]
        with tempfile.TemporaryDirectory() as tmp:
            c=Cache(Path(tmp),3600)
            rows,_,n=inspect_branch(c,'Mars',pages,1)
            self.assertEqual((rows[0]['support'],n),(2,2))
            self.assertEqual(relations.call_count,2)
            c.db.close()

    def test_escape(self):
        page=render(dict(sources=[],question='<script>x</script>',entries=[],
                         branches=[],stats=dict(seconds=0,hits={})))
        self.assertIsNone(BeautifulSoup(page,'html.parser').find('script'))

    @patch('adaptive.relations')
    def test_copied_passage(self,relations):
        relations.return_value=[dict(label='Phobos',level='dal',role='Uydu',evidence='Phobos')]
        pages=[dict(url='https://'+h,host=h,title='Mars',rows=[
            dict(tag='p',text='Mars Phobos')]) for h in ['a.org','b.org']]
        with tempfile.TemporaryDirectory() as tmp:
            c=Cache(Path(tmp),3600)
            rows,_,n=inspect_branch(c,'Mars',pages,1)
            self.assertEqual((rows[0]['support'],n),(1,1))
            c.db.close()

    @patch('adaptive.inspect_branch')
    @patch('adaptive.lookup',return_value={'pages':[]})
    @patch('adaptive.root')
    def test_dispute_before_unrelated_detail(self,root,lookup,inspect):
        root.return_value=({'pages':[]},[],dict(entries=[
            dict(label='Venüs',support=2),dict(label='Mars',support=3)]))
        inspect.side_effect=[([dict(label='Phobos',support=5)],
                              [dict(label='Deimos',votes={'X':1,'Y':1},winner=None)],3),
                             ([],[],0),([],[],0)]
        report=explore(Mock(hits={},misses={}), 'Konu',3,2,1)
        self.assertEqual([b['query'] for b in report['branches']],['Mars','Venüs','Mars Deimos'])

    def test_short_negative_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            c=Cache(Path(tmp),3600)
            fn=Mock(return_value=dict(pages=[],queries=[dict(count=2)]))
            for t in (1,100,602):
                with patch('adaptive.time',return_value=t):
                    c.get('search','q',fn)
            self.assertEqual(fn.call_count,2)
            c.db.close()

