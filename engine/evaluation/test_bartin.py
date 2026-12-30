"""Evaluate tool selection only. No predicted actions are executed."""

import sys
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from inference.router import predict

CASES = [
    ("Bartın'da ne yenir?", "web_search"),
    ("bartında ne yenir", "web_search"),
    ("https://example.com adresini aç", "open_website"),
    ("Geçmişimde Bartın kelimesini ara", "history_lookup"),
    ("Ankara gezilecek yerler", "web_search"),
    ("Dün ziyaret ettiğim sayfalarda ara", "history_lookup"),
]

if __name__ == "__main__":
    correct = 0
    for question, expected in CASES:
        actual = predict(question)
        correct += actual == expected
        print(f"{question} → {actual} (beklenen {expected})")
    print(f"{correct}/{len(CASES)}")
    if correct != len(CASES):
        raise SystemExit(1)
