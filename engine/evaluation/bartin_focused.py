"""Second pass: constrain graph structure and select relevant evidence."""
import json
import re
from pathlib import Path

from bartin_graph import PAGES, ROOT, FOCUS, MODELS, LABELS, TEXT, run


def schema(fields):
    return {"type": "object", "properties": fields, "required": list(fields)}


def sentences(page):
    return [line.strip() for line in re.split(r"(?<=[.!?])\s+", page["text"])
            if re.search(r"\bsalata", line, re.I) and len(line) < 480]


if __name__ == "__main__":
    related = [p for p in PAGES if FOCUS.casefold() in p["text"].casefold()]
    excerpts = "\n".join(p["name"] + ": " + " ".join(sentences(p)) for p in related)
    graphs = []
    for model in MODELS:
        root = run(model, ROOT + " İlk alanda dört farklı yayında tekrar eden dört yemek ismi, "
                   "ikinci alanda yemek isimleri dışında üç genel başlık yaz.",
                   schema({"yemekler": dict(LABELS, minItems=4, maxItems=4),
                           "kategoriler": dict(LABELS, minItems=3, maxItems=3)}), TEXT)
        detail = run(model, FOCUS + " için yalnızca açıkça belirtilen malzemeleri yalın adlarıyla yaz. "
                     "Her malzeme ayrı öğe olsun. Yanında önerilen yiyeceği ve salatayı öneren "
                     "mekanın tam adını bul. Bilinmeyen alanı boş bırak.",
                     schema({"İçindekiler": dict(LABELS, maxItems=12),
                             "Birlikte önerilen": LABELS, "Mekânlar": LABELS}), excerpts)
        graphs.append(dict(model=model, root=root, detail=detail,
                           sources=[p["name"] for p in related]))
        Path("evaluation/bartin-focused.json").write_text(json.dumps(graphs, ensure_ascii=False, indent=2))
