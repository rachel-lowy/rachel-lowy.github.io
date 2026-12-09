"""Refresh data/publications.json from Rachel Lowy's Google Scholar profile.

Runs weekly from .github/workflows/update-publications.yml (or by hand from the Actions tab).
Google Scholar has no official API, so this uses the `scholarly` package. Google sometimes
blocks automated requests; when that happens the script changes nothing and exits cleanly,
so the site keeps showing the last good list.
"""
import json
import os
import sys
import time
from datetime import datetime, timezone

SCHOLAR_ID = os.environ.get("SCHOLAR_ID", "wfEyZh8AAAAJ")
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "publications.json")


def load_previous():
    try:
        with open(OUT, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"items": []}


def key(title):
    return "".join(ch for ch in (title or "").lower() if ch.isalnum())[:60]


def main():
    previous = load_previous()
    old = {key(p.get("title")): p for p in previous.get("items", [])}

    try:
        from scholarly import scholarly
        author = scholarly.search_author_id(SCHOLAR_ID)
        author = scholarly.fill(author, sections=["basics", "publications"])
    except Exception as e:  # blocked, network trouble, profile not found
        print(f"Could not reach Google Scholar ({e}). Keeping the existing list.")
        return 0

    pubs = author.get("publications", [])
    if not pubs:
        print("Scholar returned no publications. Keeping the existing list.")
        return 0

    items = []
    for pub in pubs:
        bib = pub.get("bib", {})
        title = bib.get("title", "").strip()
        if not title:
            continue
        prev = old.get(key(title), {})
        item = {
            "title": title,
            "authors": prev.get("authors", ""),
            "venue": prev.get("venue", "") or bib.get("citation", ""),
            "year": str(bib.get("pub_year", "") or prev.get("year", "")),
            "citations": pub.get("num_citations", 0),
            "url": prev.get("url", ""),
        }
        # Only look up full details (authors, venue, link) for papers missing them, to keep requests low.
        # Google sometimes slows down automated requests, so try a few times with a pause.
        if not item["authors"]:
            for attempt in range(3):
                try:
                    full = scholarly.fill(pub)
                    fb = full.get("bib", {})
                    item["authors"] = fb.get("author", "").replace(" and ", ", ")
                    item["venue"] = fb.get("venue") or fb.get("journal") or fb.get("conference") or fb.get("citation") or item["venue"]
                    item["url"] = full.get("pub_url", "") or item["url"]
                    if item["authors"]:
                        break
                except Exception as e:
                    print(f"Try {attempt + 1}: could not get details for '{title}' ({e}).")
                time.sleep(10 * (attempt + 1))
            if not item["authors"]:
                print(f"Still missing authors for '{title}'. Will try again next run.")
        items.append(item)

    items.sort(key=lambda p: int(p["year"]) if p["year"].isdigit() else 0, reverse=True)

    if items == previous.get("items", []):
        print("No changes since last time.")
        return 0

    missing = [p["title"] for p in items if not p["authors"]]
    if missing:
        print(f"{len(missing)} paper(s) still without authors; they'll be retried next run.")

    data = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Google Scholar",
        "scholarId": SCHOLAR_ID,
        "items": items,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"Saved {len(items)} publications.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
