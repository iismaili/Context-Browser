import unittest

from verify_graph import mentions, validate


def page(url, text, labels):
    return dict(name="Test", url=url, text=text, ana=[],
                dal=[dict(line=0, group="Bileşenler", label=x) for x in labels])


def evaluate(pages, judge=lambda topic, batch: set(range(len(batch)))):
    return validate(dict(question="Nasıl çalışır?", focus="Teleskop",
                         groups={"ana": [], "dal":["Bileşenler"]}, pages=pages), judge)


class VerificationTest(unittest.TestCase):
    def test_span(self):
        self.assertTrue(mentions("ışık", "ışığın hızı"))
        self.assertTrue(mentions("Venüs", "Venüs’ün yüzeyi"))
        self.assertFalse(mentions("Mars", "Marsilya"))
        self.assertFalse(mentions("ray", "saray"))

    def test_untrusted_label_and_self_edge(self):
        data = page("https://a.test", "Teleskop ayna kullanır.", ["ayna", "Teleskop", "pil"])
        result = evaluate([data])
        self.assertEqual([r["label"] for r in result["entries"]], ["ayna"])
        self.assertEqual(len(result["rejected"]), 2)

    def test_judge_veto(self):
        data = page("https://a.test", "Teleskop pil içermez.", ["pil"])
        self.assertFalse(evaluate([data], lambda topic, batch: set())["entries"])

    def test_missing_subject(self):
        data = page("https://a.test", "Banyoda ayna var.", ["ayna"])
        self.assertEqual(evaluate([data])["rejected"][0]["reason"], "odak eksik")

    def test_invalid_source(self):
        data = page("file:///tmp/example", "Teleskop ayna kullanır.", ["ayna"])
        with self.assertRaises(ValueError):
            evaluate([data])

    def test_support(self):
        sources = [page("https://a.test", "Teleskop ayna kullanır.", ["ayna"]),
                   page("https://b.test", "Teleskop ayna kullanır.", ["ayna"]),
                   page("https://www.a.test/x", "Ayna teleskopta bulunur.", ["Ayna"])]
        self.assertEqual(evaluate(sources)["entries"][0]["support"], 1)
        sources.append(page("https://c.test", "Teleskop parçası: ayna.", ["AYNA"]))
        self.assertEqual(evaluate(sources)["entries"][0]["support"], 2)


if __name__ == "__main__":
    unittest.main()
