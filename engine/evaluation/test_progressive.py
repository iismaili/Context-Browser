import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from bs4 import BeautifulSoup
from progressive import Live
from adaptive import Cache, lookup


class ProgressiveTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'run.json'
        self.live=Live('Soru <script>',self.path)

    def html(self):
        return BeautifulSoup(self.path.with_suffix('.html').read_text(),'html.parser')

    def test_progress(self):
        self.assertTrue(self.html().select_one('meta[http-equiv]'))
        self.live('search',titles=['<script>unsafe</script>'])
        self.assertFalse(self.html().script)
        pages=[dict(url='https://a.test/',host='a.test')]
        row=dict(label='Mars',support=1,evidence={'0':'Mars'},group='A')
        self.live('preview',entries=[row],pages=pages)
        self.assertIn('Mars',self.html().get_text())
        self.live('answers',entries=[],pages=pages)
        self.assertNotIn('Mars',self.html().get_text())
        self.live('error')
        self.assertFalse(self.html().select_one('meta[http-equiv]'))

    def test_branch(self):
        self.live('branch',label='Venüs')
        self.live('detail',rows=[],pages=[],checked=1)
        self.assertTrue(self.html().select_one('nav a[href="#d0"]'))
        self.live('done',result=self.live.report)
        self.assertFalse(self.html().select_one('meta[http-equiv]'))
        events=json.loads(self.path.with_suffix('.events.json').read_text())
        self.assertEqual([e['stage'] for e in events],['start','branch','detail','done'])
        self.assertEqual(events,sorted(events,key=lambda e:e['seconds']))

    @patch('auto_search.read_page',return_value=('https://a.test/',[dict(text='Mars yüzeyi',title='')]*2))
    @patch('auto_search.news',return_value=[])
    @patch('adaptive.plan',return_value=dict(anchor='Mars',terms=[],queries=[]))
    @patch('auto_search.search_searxng',return_value=dict(results=[
        dict(title='Mars yüzeyi',link='https://a.test/')]))
    def test_parallel_query_reused(self,engine,plan,*_):
        cache=Cache(self.path.parent,300)
        self.addCleanup(cache.db.close)
        cache.progress=self.live
        self.assertEqual(lookup(cache,'Mars yüzeyi',1),lookup(cache,'Mars yüzeyi',1))
        self.assertEqual(engine.call_count,1)
        self.assertEqual(plan.call_count,1)

