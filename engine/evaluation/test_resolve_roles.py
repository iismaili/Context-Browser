import unittest
from resolve_roles import arbitrate, resolve


class RolesTest(unittest.TestCase):
    sources = [{'url': f'https://{host}/a'} for host in ('a.org','www.a.org','b.org','c.org')]

    def vote(self, *roles):
        return arbitrate([dict(level='x', label='Mars', source=i, role=r, evidence='Mars')
                          for i,r in enumerate(roles)], self.sources)

    def test_duplicates_cannot_break_tie(self):
        rows, conflicts = self.vote('planet','planet','company')
        self.assertEqual(rows, [])
        self.assertIsNone(conflicts[0]['winner'])

    def test_internal_conflict(self):
        self.assertEqual(self.vote('planet','company')[0], [])

    def test_majority(self):
        rows, _ = self.vote('planet',None,'company','planet')
        self.assertEqual(rows[0]['group'], 'planet')
        self.assertEqual(set(rows[0]['evidence']), {0,3})

    def test_ambiguous_candidate(self):
        batch = dict(level='x', source=0, blocks=[dict(title='',text='Mars bir gezegendir.')],
                     output={'company':['Mars'], 'planet':['Mars','Venüs']})
        def judge(subject, roles, items):
            self.assertEqual(len(items), 1)
            self.assertIn('gezegendir', items[0]['evidence'])
            return ['planet']
        report = resolve([batch], self.sources, {'x':'Gezegenler'}, {'x':['planet','company']}, judge)
        self.assertEqual(report['entries'][0]['group'], 'planet')

    def test_unknown_role(self):
        batch = dict(level='x', source=0, blocks=[dict(title='',text='Mercek ve ışık')],
                     output={'parça':['Mercek']})
        report = resolve([batch], self.sources, {'x':'Teleskop'}, {'x':['parça']},
                         lambda *args: ['uydurma'])
        self.assertEqual(report['entries'], [])


    def test_review_on_conflict(self):
        batch = dict(level='x', source=0, blocks=[dict(title='',text='Python bir dildir.')],
                     output={'dil':['Python'], 'kurum':['Python']})
        result = resolve([batch], self.sources, {'x':'Yazılım'}, {'x':['dil','kurum']},
                         lambda *args: ['kurum'], lambda *args: ('dil', 'Metin açıkça belirtiyor.'))
        self.assertEqual(result['entries'][0]['group'], 'dil')
        self.assertEqual(result['audit'][0]['initial'], 'kurum')

    def test_self_edge_independent_of_order(self):
        for names in (['kutu', 'ayna'], ['ayna', 'kutu']):
            batch = dict(level='x', source=0, blocks=[dict(title='',text='kutu ve ayna')],
                         output={'parça':names})
            result = resolve([batch], self.sources, {'x':'Deney kutusu'}, {'x':['parça']},
                             lambda *args: ['parça'])
            self.assertEqual([e['label'] for e in result['entries']], ['ayna'])


    def test_unconfirmed_third_role(self):
        from resolve_roles import consensus
        item = consensus(dict(role='C', initial='B', proposed=['A']))
        self.assertIsNone(item['role'])
        self.assertEqual(item['unconfirmed'], 'C')
