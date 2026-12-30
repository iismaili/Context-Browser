"""Local FunctionGemma tool selection."""


import json
import os
from urllib.request import Request, urlopen

MODEL = "functiongemma:270m"
PORT = int(os.environ.get("CONTEXT_AI_PORT", "11434"))
EXAMPLES = [
    ("Trabzon'da hangi yemekler meşhur?", "web_search"),
    ("adana kebabı nerede yenir", "web_search"),
    ("Bursa'da ne yapılır?", "web_search"),
    ("Geçmişimde müze ara", "history_lookup"),
    ("https://example.org adresini aç", "open_website"),
    ("İzmir'de nereler gezilir?", "web_search"),
    ("geçmişte okuduğum kitaplar", "history_lookup"),
    ("www.example.net", "open_website"),
    ("antalya hava durumu", "web_search"),
]
SCHEMA = {
    "type": "object",
    "properties": {
        "tool": {
            "type": "string",
            "enum": ["web_search", "open_website", "history_lookup"],
        }
    },
    "required": ["tool"],
}


def predict(question):
    prompt = "Choose the tool for each request.\n"
    for example, tool in EXAMPLES:
        prompt += example + " => " + json.dumps({"tool": tool}) + "\n"
    payload = {
        "model": MODEL,
        "prompt": prompt + question + " => ",
        "format": SCHEMA,
        "stream": False,
        "raw": True,
        "options": {"temperature": 0, "num_predict": 30, "num_ctx": 2048},
    }
    request = Request(
        f"http://127.0.0.1:{PORT}/api/generate",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=120) as response:
        result = json.load(response)
    return json.loads(result["response"])["tool"]
