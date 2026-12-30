"""Validate source spans and request a second, local entailment check."""
import argparse
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit

from bartin_evidence import ask


def norm(text):
    text = unicodedata.normalize("NFC", text).replace("İ", "i").replace("I", "ı")
    return " ".join(text.lower().replace("’", "'").split())


def mentions(label, text):
    term = norm(label)
    if not term or not any(c.isalnum() for c in term):
        return False
    phrase = re.escape(term)
    if re.search(r"(?<!\w)" + phrase + r"(?!\w)", norm(text)):
        return True
    if len(term.split()[-1]) < 3:
        return False
    # Turkish inflections are candidates only. Semantic confirmation follows.
    soft = term[:-1] + term[-1].translate(str.maketrans("pçtk", "bcdğ"))
    endings = r"(?:l[ıiuü]|lar|ler|[ıiuüae]|dan|den|da|de|n[ıiuü]|y[ıiuü])(?:n|m|n[ıiuü]n|[mn][ıiuü]z|n[ıiuü]z[ıiuü]n|[mn][ıiuü]z[ıiuü]n|[ıiuü]n|[ıiuü]|ndan|nde|nda)?\b"
    return bool(re.search(r"(?<!\w)(?:" + phrase + "|" + re.escape(soft) + ")" + endings, norm(text)))


def check(topic, claims):
    if not claims:
        return set()
    valid = set()
    for i, claim in enumerate(claims):
        task = ("Does the text support the proposed relation? Give a short Turkish explanation then a boolean. "
                "For a question the item must answer it. For a component it must be a part of the subject. "
                "Mere co-occurrence in a list does not imply a connection.")
        verdict = ask(task, {"text":claim["evidence"], "subject":topic,
                             "relation": claim["group"], "object":claim["label"]},
                      {"type":"object","properties":{"reason":{"type":"string","maxLength":70},
                                                     "supported":{"type":"boolean"}},
                       "required":["reason","supported"]})
        claim["reason"] = verdict["reason"]
        if verdict["supported"] is True:
            valid.add(i)
    return valid


def validate(report, judge=check):
    accepted = {}
    rejected = []
    seen = set()
    sources = []
    for page in report["pages"]:
        url = urlsplit(page["url"])
        if url.scheme not in ("http", "https") or not url.hostname or url.username is not None:
            raise ValueError("Geçersiz kaynak adresi")
        fingerprint = norm(page["text"])
        if fingerprint in seen:
            continue
        seen.add(fingerprint)
        source = len(sources)
        sources.append({"name":page["name"], "url":page["url"], "host":url.hostname.removeprefix("www.")})
        lines = re.split(r"(?<=[.!?])\s+", page["text"].strip())
        for level, topic in [("ana", report["question"]), ("dal", report["focus"])]:
            candidates = []
            for item in page[level]:
                label = item["label"].strip()
                index = item["line"]
                reason = None
                if type(index) != int or not 0 <= index < len(lines) or not mentions(label, lines[index]):
                    reason = "metin eşleşmedi"
                elif norm(label) == norm(topic):
                    reason = "kendine bağlantı"
                elif item["group"] not in report["groups"][level]:
                    reason = "geçersiz grup"
                elif level == "dal" and not any(
                    norm(word)[:5] in norm(lines[index]) for word in topic.split()
                ):
                    reason = "odak eksik"
                if reason:
                    rejected.append(dict(item, source=source, reason=reason))
                    continue
                candidates.append(dict(label=label, group=item["group"], evidence=lines[index]))
            for offset in range(0, len(candidates), 6):
                batch = candidates[offset:offset+6]
                valid = judge(topic, batch)
                for i, claim in enumerate(batch):
                    if i not in valid:
                        rejected.append(dict(claim, source=source, reason="ilişki desteklenmedi"))
                        continue
                    key = level, norm(claim["label"]), claim["group"]
                    record = accepted.setdefault(key, dict(level=level, label=claim["label"], group=claim["group"], evidence={}))
                    record["evidence"][source] = claim["evidence"]
                    record.setdefault("reasons", {})[source] = claim.get("reason", "")
    for record in accepted.values():
        record["support"] = len({sources[i]["host"] for i in record["evidence"]})
    entries = sorted(accepted.values(), key=lambda x: -x["support"])
    return dict(question=report["question"], focus=report["focus"], sources=sources,
                entries=entries, rejected=rejected)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("raw")
    parser.add_argument("output")
    args = parser.parse_args()
    result = validate(json.loads(Path(args.raw).read_text()))
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2))
    for row in result["entries"]:
        print(row["level"], row["group"], row["label"], row["support"])
