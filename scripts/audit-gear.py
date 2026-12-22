"""Cross-check ForeverDB's player-seen items. Only matched numeric Wowhead stats enter the supplement."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from runpy import run_path


DIR = Path(__file__).resolve().parent
gear = run_path(str(DIR / "gear-data.py"))
tooltip = run_path(str(DIR / "reward-item-tooltips.py"))["item_tooltip"]
download = run_path(str(DIR / "check-wowhead.py"))["download"]
STATS = {
    3: "agi", 4: "str", 5: "int", 6: "spi", 7: "sta", 12: "def", 13: "dodge",
    14: "parry", 15: "block", 31: "hit", 32: "crit", 36: "haste", 37: "expertise",
    38: "ap", 39: "rap", 41: "heal", 42: "sp", 43: "mp5", 45: "power", 46: "hp5", 48: "bv",
    47: "pierce", 51: "fireRes", 52: "frostRes", 54: "shadowRes", 55: "natureRes", 56: "arcaneRes",
    84: "holy", 85: "fire", 86: "nature", 87: "frost", 88: "shadow", 89: "arcane",
}


def seen_ids(items, sources):
    # The website's ?src=seen filter uses the fourth field of sources-short,
    # not the item edition ("src") or the separate Companion addon gear list.
    return {item["id"] for item in items
            if (src := sources.get(str(item["id"]))) and len(src) >= 4 and src[3] == 1}


def base_stats(item):
    stats = Counter()
    for code, amount in item.get("st", []):
        if code == 124:
            for field in ("arcaneRes", "fireRes", "frostRes", "natureRes", "shadowRes"):
                stats[field] += amount
        elif code in STATS:
            stats[STATS[code]] += amount
    if item.get("ar"):
        stats["armor"] = item["ar"]
    if item.get("spd"):
        stats["speed"] = item["spd"] / 1000
        stats["dps"] = round(sum(item["dmg"][:2]) / (2 * stats["speed"]), 4)
    return dict(stats)


def missing_fields(row, stats):
    # Restrict automated additions to the omissions identified in the review.
    if not row:
        if len(stats) == 1 and next(iter(stats)).endswith("Res"):
            return set(stats)
        return set(stats) if set(stats) in ({"armor"}, {"speed", "dps"}) else set()
    return {k for k, value in stats.items() if k not in row
            and (k == "bv" or (k in {"str", "agi", "sta", "int", "spi"} and value < 0))}


def review(items, seen, rows, random, cache):
    cache.mkdir(parents=True, exist_ok=True)
    # Look for penalties and bonus block on existing items even outside the
    # seen list. Never import new unseen IDs or assume a specific enchantment.
    candidates = {}
    for key in ((seen | rows.keys()) & items.keys()) - random:
        item = items[key]
        stats = base_stats(item)
        missing = missing_fields(rows.get(key), stats)
        if (key in rows and rows[key]["level"] == item["il"] and "ar" not in item.get("client", {})
                and 0 < stats.get("armor", 0) < rows[key].get("armor", 0)):
            missing.add("armor")
        if missing or (key in seen and key not in rows):
            candidates[key] = {field: stats[field] for field in missing}

    def fetch(key):
        raw = download(("item", key), cache)
        if "error" in raw:
            raise ValueError(f"Cannot verify item {key}: {raw['error']}")
        return key, tooltip(raw)

    supplement = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for key, card in pool.map(fetch, sorted(candidates)):
            if any("Random enchantment" in line["text"] for line in card["lines"]):
                random.add(key)
                continue
            expected = candidates[key]
            if not expected:
                continue
            item = items[key]
            parsed = gear["reward_row"](card)
            # A newer client observation can explicitly remove an obsolete
            # stat, e.g. Red Winter Hat. Require Wowhead to agree on its absence.
            if "client" in item:
                client = base_stats({**item, **item["client"]})
                if all(k not in client and k not in parsed for k in expected):
                    continue
            if (card["name"] != item["n"] or parsed.get("level") != item["il"]
                    or any(parsed.get(k) != v for k, v in expected.items())):
                raise ValueError(f"Review the ForeverDB and Wowhead disagreement on {key}")
            supplement[key] = {k: parsed[k] for k in ["level", *sorted(expected)]}
            if "armor" in expected and "armor" in rows.get(key, {}):
                base = rows[key]["armor"]
                armor = [line["text"].replace(",", "") for line in card["lines"]]
                if f"{base} Armor" not in armor or f"{parsed['armor'] - base} Armor" not in armor:
                    raise ValueError(f"No explicit armor penalty on {key}")
                supplement[key]["baseArmor"] = base
    return supplement


def differences(row, item):
    other = {"level": item["il"], **base_stats(item)}
    comparable = set(STATS.values()) | {"level", "speed", "armor", "dps"}
    return {k: [row.get(k, 0), other.get(k, 0)] for k in sorted(comparable)
            if round(abs(row.get(k, 0) - other.get(k, 0)), 4) > (0.0001 if k == "dps" else 0)}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", required=True, type=Path, help="ForeverDB items.json, sources-short.json and wh/ tooltip cache")
    cli.add_argument("--source", type=Path, help="Directory of pinned inputs for gear-data.py")
    cli.add_argument("--write", action="store_true", help="Update the reviewed numeric supplement after verification")
    cli.add_argument("--report", type=Path, help="Save unresolved comparisons and excluded gear locally")
    args = cli.parse_args()
    raw = json.loads((args.cache / "items.json").read_bytes())
    sources = json.loads((args.cache / "sources-short.json").read_bytes())
    all_seen = seen_ids(raw, sources)
    items = {i["id"]: i for i in raw if i["c"] in (2, 4)}
    seen = all_seen & items.keys()
    if not seen or len(all_seen) != sum(i["id"] in all_seen for i in raw):
        raise ValueError("Missing or duplicate seen items. Check the ForeverDB snapshot.")
    rows, random = gear["base_catalog"](args.source)
    reviewed = review(items, seen, rows, random, args.cache / "wh")
    gear["add_reviewed"](rows, random, reviewed)
    gear["render"](rows)  # Validate every row before updating the supplement.
    path = gear["REVIEWED"]
    if args.write:
        lines = [f'  "{key}": {json.dumps(row, separators=(",", ":"))}' for key, row in reviewed.items()]
        path.write_bytes(("{\n" + ",\n".join(lines) + "\n}\n").encode())
    elif json.loads(path.read_bytes()) != {str(k): v for k, v in reviewed.items()}:
        raise SystemExit("Reviewed gear changed. Inspect the snapshot before running with --write.")

    report = {}
    counts = Counter()
    for key in sorted(seen):
        item = items[key]
        diff = {}
        if key in random:
            result = "random enchantment"
        elif key not in rows:
            observed = {**item, **item.get("client", {})}
            result = "missing" if base_stats(observed) else "no comparable fixed stat"
        elif not (diff := differences(rows[key], item)):
            result = "match"
        elif "client" in item and not differences(rows[key], {**item, **item["client"]}):
            result = "client match"
        else:
            result = "disagreement"
        counts[result] += 1
        if result != "match":
            report[key] = {"item": item["n"], "result": result, "catalog_vs_base": diff}
    if args.report:
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{len(all_seen):,} seen, {len(seen):,} armor/weapons, {len(seen & rows.keys()):,} catalogued.")
    print(dict(counts))


if __name__ == "__main__":
    main()
