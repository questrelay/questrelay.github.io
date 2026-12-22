"""Generate the offline quest reward stat cards from English Wowhead Forever tooltips.

    python scripts/reward-item-tooltips.py --cache PATH

The cache holds item-ID.json responses (the same layout as check-wowhead.py).
Delete an item from the cache to refresh it. Only a complete catalog replaces the
shipped file. HTML, links, and Wowhead's drop metadata never enter the app.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
from runpy import run_path


ROOT = Path(__file__).resolve().parents[1]
# Wowhead appends an entire second item to a recipe after the taught-spell block.
# Its damage, requirements and sell price belong to the crafted product.
CRAFTED_PRODUCT = re.compile(r'<span class="q\d+">\s*<a href="/forever/item=[^"]+">[^<]+</a></span>\s*<!--ndstart-->')
COINS = {"gold": 10000, "silver": 100, "copper": 1}
HIDDEN = {"whtt-droppedby", "whtt-dropchance", "whtt-sellprice"}


class StatLines(HTMLParser):
    """Read displayed rows and paired columns without keeping any markup."""

    def __init__(self):
        super().__init__()
        self.stack = []
        self.lines = []
        self.left = []
        self.right = []
        self.tone = None

    def flush(self):
        text = " ".join("".join(self.left).split())
        right = " ".join("".join(self.right).split())
        if text or right:
            line = {"text": text or right}
            if text and right:
                line["right"] = right
            if self.tone:
                line["tone"] = self.tone
            if line["text"].startswith("Item Level "):
                line["tone"] = "muted"
            self.lines.append(line)
        self.left, self.right, self.tone = [], [], None

    def handle_starttag(self, tag, attrs):
        if tag in ("br", "div", "table", "tr"):
            self.flush()
        if tag not in ("br", "img", "hr"):
            self.stack.append((tag, dict(attrs).get("class", "").split()))

    def handle_endtag(self, tag):
        if tag in ("div", "table", "tr"):
            self.flush()
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        classes = {name for _, names in self.stack for name in names}
        if HIDDEN & classes or any(t in ("script", "style") for t, _ in self.stack):
            return
        column = self.right if any(t == "th" for t, _ in self.stack) else self.left
        if data.strip() and not any(v.strip() for v in self.left):
            if "q2" in classes:
                self.tone = "effect"
            elif "q0" in classes:
                self.tone = "muted"
            elif "q" in classes:
                self.tone = "flavor"
        column.append(data)


def item_tooltip(raw):
    name = unescape(raw["name"])
    quality = raw["quality"]
    if not name or not isinstance(quality, int) or not 0 <= quality <= 8:
        raise ValueError("Invalid item name or quality")
    _, marker, body = raw["tooltip"].partition("<!--nend-->")
    if not marker:
        raise ValueError("Missing item title boundary")
    body = CRAFTED_PRODUCT.split(body, maxsplit=1)[0]
    parser = StatLines()
    parser.feed(body)
    parser.close()
    parser.flush()
    lines = []
    for row in parser.lines:
        # Some entries split an empty 'Use:' link from the actual use effect.
        if lines and lines[-1]["text"] == "Use:" and row.get("tone") == "effect":
            lines.pop()
            row["text"] = "Use: " + row["text"].removeprefix("Use: ")
        if row.get("tone") == "flavor":
            row["text"] = re.sub(r" \(0/(\d+)\)$", r" (\1 pieces)", row["text"])
        lines.append(row)
    result = {"name": name, "quality": quality, "lines": lines}
    price = re.search(r'<div class="whtt-sellprice">(.*?)</div>', body, re.S)
    if price:
        values = re.findall(r'<span class="money(gold|silver|copper)">(\d+)</span>', price[1])
        if not values:
            raise ValueError("Unrecognized sell price")
        result["sellCopper"] = sum(int(amount) * COINS[unit] for unit, amount in values)
    return result


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", type=Path, default=ROOT / "work.local/reward-tooltip-sources")
    args = cli.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    download = run_path(str(Path(__file__).with_name("check-wowhead.py")))["download"]
    quests = json.loads((ROOT / "public/data/forever/quests.json").read_bytes())
    items = sorted({item["id"] for quest in quests for item in quest["rewardItems"]})

    def fetch(item):
        try:
            raw = download(("item", item), args.cache)
            if "error" in raw:
                raise ValueError(raw["error"])
            return item_tooltip(raw)
        except (ValueError, KeyError) as error:
            raise ValueError(f"Invalid Forever tooltip for reward item {item}: {error}") from error

    with ThreadPoolExecutor(max_workers=6) as pool:
        catalog = dict(zip(items, pool.map(fetch, items)))
    target = ROOT / "src/data/reward-item-tooltips.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(f".{os.getpid()}.tmp")
    temporary.write_bytes((json.dumps(catalog, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
    temporary.replace(target)
    print(f"{len(catalog):,} quest reward items with tooltips.")


if __name__ == "__main__":
    main()
