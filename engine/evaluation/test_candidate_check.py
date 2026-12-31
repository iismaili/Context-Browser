import unittest
from unittest.mock import Mock
import candidate_check as c


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.page=dict(url='https://one.example/a',question="İzmir'de nereler gezilir?",topic='Müzeler')
        self.answer=dict(label='Kent Müzesi',quote='Kent Müzesi')
        self.lookup=Mock(return_value=[dict(title='İzmir Kent Müzesi',url='https://two.example/b')])
        self.read=Mock(return_value=('https://two.example/b',[dict(tag='p',text='İzmir Kent Müzesi ziyaret saatleri')]))
        self.infer=Mock(return_value={'kategori_uygun':'evet','yer_uygun':'evet','açık_çelişki':'hayır'})

    def check(self):
        return c.verify(self.page,self.answer,'İzmir',['blocked.example'],self.infer,self.lookup,self.read)

    def test_scope_and_proof(self):
        self.assertEqual(self.check()['url'],'https://two.example/b')
        self.lookup.assert_called_once_with('İzmir Kent Müzesi')
        self.infer.return_value['açık_çelişki']='evet'
        self.assertIsNone(self.check())
        self.infer.return_value={}
        self.assertIsNone(self.check())

    def test_never_accepts_snippet_or_redirect_to_original(self):
        self.read.return_value=('https://two.example/b',[dict(tag='p',text='Ankara Kent Müzesi')])
        self.assertIsNone(self.check())
        self.read.return_value=('https://other.one.example/b',[dict(tag='p',text='İzmir Kent Müzesi')])
        self.assertIsNone(self.check())
        self.read.return_value=('https://two.example/b',[dict(tag='p',text='İzmir')])
        self.assertIsNone(self.check())
        self.infer.assert_not_called()

    def test_limits_and_exclusions(self):
        self.lookup.return_value=[dict(title='Kent Müzesi',url='https://'+h+'/x') for h in
                                  ['one.example','blocked.example','a.example','b.example','c.example','d.example']]
        self.read.side_effect=ValueError('unavailable')
        self.assertIsNone(self.check())
        self.assertEqual(self.read.call_count,3)
        self.assertEqual(self.read.call_args_list[0].args[0],'https://a.example/x')
