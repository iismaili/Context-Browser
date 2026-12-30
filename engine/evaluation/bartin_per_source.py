from bartin_focused import PAGES, sentences, schema, LABELS, FOCUS, run
from pathlib import Path
import json

results = {}
for page in PAGES:
    lines = sentences(page)
    if not lines:
        continue
    result = run("qwen2.5:7b", FOCUS + " hakkında sadece bu kaynaktaki açık ifadeleri çıkar. "
                 "Salatanın kendisini malzeme sayma. Yiyecek isimlerini yalın halde tek tek yaz. "
                 "Kanıt yoksa boş liste döndür.",
                 schema({"malzemeler": dict(LABELS,maxItems=12),
                         "yanında yenen yiyecek": LABELS, "restoranın adı": LABELS}),
                 " ".join(lines))
    results[page["name"]] = result
Path("evaluation/bartin-per-source.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
