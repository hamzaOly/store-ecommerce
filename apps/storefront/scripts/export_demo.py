import argparse
import json
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TARGET = Path(__file__).resolve().parent.parent / "demo"
CURRENCIES = ("JOD", "USD")
SLUG = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
LIMIT = 5 * 1024 * 1024


def fetch(url):
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=20) as res:
                return res.read(LIMIT + 1)
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 5:
                raise
            time.sleep(10)


def products(api, currency, skip):
    slugs = []
    page = 1
    while True:
        query = urllib.parse.urlencode(
            {"sort": "newest", "page": page, "currency": currency}
        )
        data = json.loads(fetch(f"{api}/catalog/products?{query}"))
        slugs += [item["slug"] for item in data["items"]]
        if not data["items"] or page * data["pageSize"] >= data["total"]:
            break
        page += 1
    return [
        json.loads(fetch(f"{api}/catalog/products/{slug}?currency={currency}"))
        for slug in slugs
        if slug not in skip
    ]


def extension(data):
    if len(data) > LIMIT:
        sys.exit("FAIL: a photo is over 5 MB")
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    sys.exit("FAIL: a photo is not JPEG or PNG")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://localhost:5173/api")
    parser.add_argument("--skip", action="append", default=[])
    args = parser.parse_args()
    api = args.api.rstrip("/")
    try:
        categories = json.loads(fetch(f"{api}/catalog/categories"))
        found = {c: products(api, c, args.skip) for c in CURRENCIES}
    except (urllib.error.URLError, TimeoutError) as error:
        sys.exit(f"FAIL: the store did not answer at {api} ({error})")
    if not all(found.values()):
        sys.exit("FAIL: no products with a price in both currencies")

    images = {}
    files = {}
    for product in found["JOD"] + found["USD"]:
        slug = product["slug"]
        if not SLUG.fullmatch(slug):
            sys.exit(f"FAIL: bad slug {slug!r}")
        for number, image in enumerate(product["images"], 1):
            key = image["id"]
            if key not in images:
                data = fetch(f"{api}/catalog/products/{slug}/images/{key}")
                images[key] = f"{slug}-{number}.{extension(data)}"
                files[images[key]] = data
            image["id"] = images[key]

    tops = {c["slug"]: c["parentSlug"] for c in categories}

    def inside(slug, root):
        seen = set()
        while slug is not None and slug not in seen:
            if slug == root:
                return True
            seen.add(slug)
            slug = tops.get(slug)
        return False

    for category in categories:
        cover = next(
            (
                p
                for p in found["JOD"]
                if p["images"] and inside(p["category"]["slug"], category["slug"])
            ),
            None,
        )
        category["coverSlug"] = cover and cover["slug"]
        category["coverImageId"] = cover and cover["images"][0]["id"]

    shutil.rmtree(TARGET, ignore_errors=True)
    (TARGET / "images").mkdir(parents=True)
    for name, data in files.items():
        (TARGET / "images" / name).write_bytes(data)
    catalog = {"categories": categories, "products": found}
    (TARGET / "catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    for product in found["JOD"]:
        print(f"{product['slug']}: {product['nameEn']}, {len(product['images'])} photo(s)")
    size = sum(map(len, files.values())) / 1024 / 1024
    print(
        f"OK: {len(found['JOD'])} products in JOD, {len(found['USD'])} in USD, "
        f"{len(files)} photos, {size:.1f} MB in {TARGET}"
    )


if __name__ == "__main__":
    main()
