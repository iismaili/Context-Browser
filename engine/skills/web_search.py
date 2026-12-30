"""Search local SearXNG or Google News RSS using the original query."""

import json
import re
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree


def words(text):
    folded = text.translate(str.maketrans("İI", "iı")).lower()
    return set(re.findall(r"\w+", re.sub(r"['’]", "", folded)))


def search(query):
    params = urlencode({"q": query, "hl": "tr", "gl": "TR", "ceid": "TR:tr"})
    request = Request("https://news.google.com/rss/search?" + params)
    with urlopen(request, timeout=15) as response:
        body = response.read(2_000_001)
    if len(body) > 2_000_000:
        raise ValueError("RSS yanıtı çok büyük.")
    terms = words(query)
    results = {}
    for item in ElementTree.fromstring(body).findall("./channel/item"):
        title = " ".join(item.findtext("title", "").split())
        link = item.findtext("link", "").strip()
        url = urlsplit(link)
        if not title or url.scheme != "https" or url.netloc != "news.google.com":
            continue
        results[link] = {
            "title": title,
            "link": link,
            "matched_terms": sorted(terms & words(title)),
        }
    return sorted(results.values(), key=lambda row: -len(row["matched_terms"]))


def search_searxng(query):
    params = urlencode({"q": query, "language": "tr", "format": "json"})
    with urlopen("http://127.0.0.1:8888/search?" + params, timeout=20) as response:
        body = response.read(4_000_001)
    if len(body) > 4_000_000:
        raise ValueError("SearXNG yanıtı çok büyük.")
    data = json.loads(body)
    terms = words(query)
    results = []
    for rank, item in enumerate(data["results"], 1):
        link = item["url"]
        parsed = urlsplit(link)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username:
            continue
        title = item["title"]
        results.append({
            "rank": rank,
            "title": title,
            "link": link,
            "engines": item["engines"],
            "matched_terms": sorted(terms & words(title)),
        })
    return {"results": results, "unresponsive_engines": data.get("unresponsive_engines", [])}
