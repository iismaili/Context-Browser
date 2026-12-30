"""Render only the entries from a verified JSON report."""
import argparse
import json
import re
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

from verify_graph import norm


def render(data):
    sources = data["sources"]
    focus = data["focus"]
    question = data["question"]
    for source in sources:
        url = urlsplit(source["url"])
        if url.scheme not in ("http", "https") or not url.hostname:
            raise ValueError("Geçersiz bağlantı")

    def refs(entry):
        parts = []
        for index, sentence in entry["evidence"].items():
            source = sources[int(index)]
            hint = escape(source["name"] + " · " + sentence)
            parts.append(f'<a class="cite" title="{hint}" href="{escape(source["url"])}">{int(index)+1}</a>')
        return " ".join(parts)

    def branch(label, body, color):
        return f'<div class="row {color}"><b>{label}</b><div class="chips">{body}</div></div>'

    def chip(row):
        return f'<span>{escape(row["label"])} {refs(row)}</span>'

    def grouped(rows):
        groups = {}
        for row in rows:
            groups.setdefault(row["group"], []).append(chip(row))
        return "".join(branch(escape(label), "".join(items), "grey") for label, items in groups.items())

    root = ""
    detail = ""
    for level in ("ana", "dal"):
        rows = [r for r in data["entries"] if r["level"] == level]
        repeated = [r for r in rows if r["support"] >= 2]
        single = [r for r in rows if r["support"] == 1]
        if level == "ana":
            for row in repeated[:7]:
                title = escape(row["label"])
                active = norm(row["label"]) == norm(focus)
                if active:
                    title = f'<a href="#focus">{title} ↗</a>'
                root += branch(title, refs(row), "blue" if active else "green")
            root += grouped(repeated[7:])
        else:
            detail += grouped(repeated)
        extra = ""
        if single:
            extra = (f'<details><summary>Tek yayın · inceleme bekleyen {len(single)} aday</summary>'
                     f'{grouped(single)}</details>')
        if not rows:
            extra = "<p>Kaynak desteği bulunan aday çıkmadı.</p>"
        if level == "ana":
            root += extra
        else:
            detail += extra
    pubs = "".join(f'<a href="{escape(s["url"])}">{i+1} · {escape(s["name"])}</a>'
                   for i, s in enumerate(sources))
    template = Path(__file__).with_name("bartin-view.html").read_text()
    values = {"QUESTION":escape(question), "FOCUS":escape(focus), "ROOT":root, "DETAIL":detail, "PUB":pubs}
    html = re.sub(r"@([A-Z]+)@", lambda m: values[m[1]], template)
    if "comparisons" in data:
        scores = data["comparisons"]
        vetoed = [x for x in scores if x["qwen"] and x["score"] < 0.75]
        pairs = "".join(
            f'<li>{escape(pair["labels"][0])} ↔ {escape(pair["labels"][1])} · {pair["similarity"]:.3f}</li>'
            for pair in data["similar"]
        )
        removed = "".join(
            f'<li>{escape(x["group"])} — {escape(x["label"])} · {x["score"]:.3f}</li>'
            for x in vetoed
        )
        summary = (
            f'<p>Alt dalda Qwen ve MiniLM birlikte değerlendirildi. '
            f'MiniLM, {len(scores)} kaynak bağlantısını puanladı. Ana sorgu önceki Qwen sonucunu kullanıyor.</p>'
            f'<details><summary>MiniLM elemesi · {len(vetoed)}</summary><ul>{removed}</ul></details>'
            f'<details><summary>EmbeddingGemma · {len(data["similar"])} benzer ad çifti</summary>'
            f'<p>Adlar ayrı tutuldu. Benzerlik aynı kavramı ifade ettiklerini kanıtlamaz.</p><ul>{pairs}</ul></details>'
        )
        html = html.replace("</header>", "</header>" + summary, 1)
    return html


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    args.report.with_suffix(".html").write_text(render(json.loads(args.report.read_text())))
