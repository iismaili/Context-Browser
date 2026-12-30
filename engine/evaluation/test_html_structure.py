import unittest
from html_structure import blocks


class StructureTest(unittest.TestCase):
    def test_noise(self):
        html = """<nav>Home</nav><article><h2>Stars</h2>
        <p>The <strong>Sun</strong> shines.</p><p hidden>hidden</p>
        <p style="display: none">invisible</p><aside>Ad</aside>
        <script>bad()</script><footer>End</footer></article>"""
        self.assertEqual(blocks(html)[1:], [
            dict(tag='p', title='Stars', text='The Sun shines.')])

    def test_duplicate_cards(self):
        html = '<section><h2>Tools</h2>' + ''.join(
            f'<div class="abc"><a><img>{item}</a></div>'
            for item in ('Lens','Mirror','Filter','Lens')) + '</section>'
        result = blocks(html)
        self.assertEqual([r['text'] for r in result], ['Tools','Lens','Mirror','Filter'])
        self.assertEqual(result[-1]['title'], 'Tools')

    def test_nested_list(self):
        result = blocks('<ul><li>Languages<ul><li>Go</li><li>Rust</li></ul></li></ul>')
        self.assertEqual([r['text'] for r in result], ['Languages','Go','Rust'])

    def test_table(self):
        result = blocks('<table><tr><td>Venus</td><td>2</td></tr></table>')
        self.assertEqual(result[0]['text'], 'Venus | 2')

    def test_empty(self):
        self.assertEqual(blocks('<body><script>document.write(1)</script></body>'), [])

    def test_same_text_under_different_headings(self):
        result = blocks('<article><h2>A</h2><p>One</p><h2>B</h2><p>One</p></article>')
        self.assertEqual([r['title'] for r in result if r['tag']=='p'], ['A','B'])

    def test_bold_heading(self):
        result = blocks('<article><p><b>Saturn</b></p><p>Rings</p></article>')
        self.assertEqual(result[-1]['title'], 'Saturn')

