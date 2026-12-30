"""Compare local NLI against Qwen's previous verdicts on identical candidates."""
import argparse
from itertools import combinations
import json
from pathlib import Path
from time import perf_counter
from urllib.request import Request, urlopen

import numpy as np
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer
from bartin_evidence import PORT
from verify_graph import norm, validate

MODEL = Path(__file__).resolve().parents[1] / "models/minilm-xnli"
RELATIONS = {
    "Bileşenler": "{item}, {subject} içinde bulunan bir bileşendir.",
    "Konum": "{subject} ile ilgili coğrafi yer {item}.",
    "Birlikte kullanılanlar": "{subject} ve {item} birlikte kullanılır.",
    "Kurum veya işletme": "{item}, {subject} ile ilgili bir işletmedir.",
}


def candidates(rows):
    labels = list(dict.fromkeys(norm(r["label"]) for r in rows))
    if len(labels) < 2:
        return []
    payload = {"model": "embeddinggemma", "input": labels, "keep_alive": 0}
    req = Request(f"http://127.0.0.1:{PORT}/api/embed", data=json.dumps(payload).encode(),
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=120) as response:
        vectors = np.array(json.load(response)["embeddings"])
    vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
    scores = vectors @ vectors.T
    pairs = []
    for i, j in combinations(range(len(labels)), 2):
        if scores[i, j] >= 0.75:
            pairs.append(dict(labels=[labels[i], labels[j]], similarity=round(float(scores[i,j]),4)))
    return sorted(pairs, key=lambda p: -p["similarity"])


class NLI:
    def __init__(self):
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL, local_files_only=True)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model = AutoModelForSequenceClassification.from_pretrained(
            MODEL, local_files_only=True, use_safetensors=True).eval().to(device)

    @torch.inference_mode()
    def scores(self, pairs):
        if not pairs:
            return []
        texts, hypotheses = zip(*pairs)
        inputs = self.tokenizer(list(texts), list(hypotheses), padding=True,
                                truncation="only_first", max_length=512, return_tensors="pt")
        logits = self.model(**inputs.to(self.model.device)).logits
        return logits.softmax(-1)[:, self.model.config.label2id["entailment"]].tolist()


def compare(raw, previous):
    if (raw["question"], raw["focus"]) != (previous["question"], previous["focus"]):
        raise ValueError("Soru ve odak eşleşmiyor.")
    started = perf_counter()
    pairs = candidates(previous["entries"])
    print("similar pairs", pairs[:6], flush=True)
    nli = NLI()
    loaded = perf_counter()
    before = {(r["level"], r["group"], norm(r["label"]), text)
              for r in previous["entries"] for text in r["evidence"].values()}
    audit = []

    def judge(topic, batch):
        detail = topic == raw["focus"]
        level = "dal" if detail else "ana"
        supported = set()
        tests = []
        for claim in batch:
            tests.append((claim["evidence"], RELATIONS[claim["group"]].format(
                item=claim["label"], subject=topic)) if detail else None)
        scores = nli.scores(tests) if detail else [None] * len(batch)
        for i, (claim, score) in enumerate(zip(batch, scores)):
            old = (level, claim["group"], norm(claim["label"]), claim["evidence"]) in before
            if old and (score is None or score >= 0.75):
                supported.add(i)
            if detail:
                audit.append(dict(claim, hypothesis=tests[i][1], qwen=old, score=round(score,4)))
        return supported

    result = validate(raw, judge)
    result.update(similar=pairs, comparisons=audit, seconds=round(perf_counter()-loaded, 3),
                  load_and_embedding_seconds=round(loaded-started, 3))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for field in ("raw", "previous", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    result = compare(json.loads(args.raw.read_text()), json.loads(args.previous.read_text()))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(result["seconds"], len(result["comparisons"]))
    for row in result["comparisons"]:
        if row["qwen"] or row["score"] >= 0.75:
            print(row["label"], row["group"], row["qwen"], row["score"])
