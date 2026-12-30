"""Run one local routing decision and an optional live search."""

import argparse
import json
from urllib.error import URLError
from xml.etree.ElementTree import ParseError

from inference.router import predict
from skills.web_search import search, search_searxng


def main():
    parser = argparse.ArgumentParser(description="Web araması seçilirse sorgu seçilen sağlayıcıya gönderilir.")
    parser.add_argument("question")
    parser.add_argument("--provider", choices=["searxng", "news"], default="searxng")
    args = parser.parse_args()
    question = args.question.strip()
    if not question or len(question) > 500:
        parser.error("1–500 karakterlik bir soru girin.")
    try:
        tool = predict(question)
    except (URLError, TimeoutError, ValueError, KeyError) as error:
        raise SystemExit(f"Ollama yanıtı alınamadı: {error}") from error

    report = {"question": question, "tool": tool}
    if tool == "web_search":
        try:
            if args.provider == "searxng":
                report["source"] = "SearXNG (TR)"
                report.update(search_searxng(question))
            else:
                report["source"] = "Google Haberler RSS (TR)"
                report["results"] = search(question)
        except (URLError, TimeoutError, ValueError, KeyError, ParseError) as error:
            raise SystemExit(f"Arama tamamlanamadı: {error}") from error
    else:
        report["status"] = "Web araması seçilmedi. Başka bir işlem yapılmadı."
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
