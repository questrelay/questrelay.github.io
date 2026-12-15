"""Verify one-time Forever quest rewards shared between a faction's four capitals."""
import argparse
import csv
import json
import math
import sqlite3
from collections import defaultdict
from functools import cache
from pathlib import Path

from forever_quest_xp import datasets
from forever_riverglades_rewards import tiers

MANIFEST = Path(__file__).with_name("forever-city-quest-rewards.csv")
CITIES = {67: {68, 76, 81, 530}, 469: {47, 54, 69, 72}}
SIDE = {67: "Horde", 469: "Alliance"}
SIDE_MASK = {67: 8589934770, 469: 4294967373}
RACES = {"Human": 1, "Orc": 2, "Dwarf": 3, "NightElf": 4, "Scourge": 5, "Tauren": 6, "Gnome": 7, "Troll": 8}


def check_family(rows):
    """Only visible reputation bars participate. Player/combat factions share the same parent."""
    tracked = {row["ID"]: row for row in rows if row["ReputationIndex"] >= 0}
    for side, cities in CITIES.items():
        actual = {key for key, row in tracked.items() if row["ParentFactionID"] == side}
        if actual != cities:
            raise ValueError(f"Review changed capital membership for {side}: {actual}")
        for key in cities | {side}:
            row = tracked[key]
            observed = tuple(row[k] for k in ("ParentFactionID", "ParentFactionMod_0", "ParentFactionMod_1", "ParentFactionCap_0"))
            expected = (0, 1, 1, 5) if key == side else (side, 1, 0.25, 7)
            if observed != expected:
                raise ValueError(f"Review changed incoming/outgoing reputation rules for {key}: {observed}")


def expected_rewards(direct, side):
    towns = CITIES[side]
    # A city keeps its full quest award. Only other city awards spill into it.
    rewards = dict(direct)
    for recipient in towns | {side}:
        rewards[recipient] = direct.get(recipient, 0) + sum(amount for faction, amount in direct.items()
                                                            if faction in towns and faction != recipient) * .25
    return rewards


def eligible_receipt(event, quest, side):
    if event.get("repFrom") != "event" or event.get("diplomat") or event.get("sources", 0) < 1:
        return False
    # Two changes to the same bar in one event window can come from
    # adjacent hand-ins. Neither supports or contradicts this quest in isolation.
    recipients = [r.get("factionId") for r in event.get("rep", [])]
    if len(set(recipients)) != len(recipients):
        return False
    race = event.get("race")
    if event.get("faction") != SIDE[side] or race in (None, "Human"):
        return False
    bit = (32 if side == 469 else 33) if race == "Skyborne" else RACES.get(race, 0) - 1
    return bit >= 0 and bool(quest["races"] & (1 << bit)) and type(event.get("level")) == int and 1 <= event["level"] <= 60


def matches(event, expected, side):
    values = event.get("rep", [])
    if (len(values) != len(expected) or {r.get("factionId") for r in values} != set(expected)
            or any(r.get("bonus") or type(r.get("to")) != int or type(r.get("change")) != int for r in values)):
        return False
    for row in values:
        key, change = row["factionId"], row["change"]
        if key == side and row["to"] - change >= 21000:
            return False
        # Quarter-point city shares sometimes differ by one displayed point
        # on two characters at the same level. Never promote that rounding to a fixed bonus.
        if not math.floor(expected[key]) <= change <= math.ceil(expected[key]):
            return False
    return True


def packet_direct(pkts, quest, amounts):
    direct = None
    for packet in pkts.values():
        slots = packet.get("rewards", {}).get("reputation", [])
        if (not slots or packet.get("sources", 0) < 1 or packet.get("title") != quest["name"]
                or packet.get("minLevel", 1) != quest["minLevel"] or packet.get("level") != quest["level"]
                or packet.get("flags", 0) & (0x1000 | 0x8000)):
            return
        if any(set(s) != {"factionId", "tier"} or not 0 < s["tier"] < len(amounts) or amounts[s["tier"]] <= 0 for s in slots):
            return
        # A packet can permit both sides when the giver is side-specific.
        # An explicit exclusion of the catalog's eligible race is a disagreement.
        mask = int(packet.get("raceMask", "ffffffffffffffff"), 16)
        if mask and quest["races"] & ~mask:
            return
        values = {s["factionId"]: amounts[s["tier"]] for s in slots}
        if len(values) != len(slots) or (direct is not None and values != direct):
            return
        direct = values
    return direct


def build(root, catalog, database, reward_table):
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as con:
        con.row_factory = sqlite3.Row
        check_family(con.execute("SELECT * FROM client_faction"))
    amounts = tiers(reward_table)[1]
    quests = json.loads((catalog / "quests.json").read_bytes())
    recurring = {q["id"] for q in json.loads((catalog / "repeatables.json").read_bytes()) if q["schedule"] != "once"}
    packets, events = defaultdict(dict), defaultdict(list)
    for version, data in datasets(root, "quests.enUS"):
        for key, p in data["quests"].items():
            packets[int(key)][version] = p
    for version, data in datasets(root, "turn_ins"):
        for key, entries in data["quests"].items():
            if version in packets[int(key)]:
                events[int(key)].extend((version, e) for e in entries)
    for q in sorted(quests, key=lambda q: q["id"]):
        key, pkts = q["id"], packets[q["id"]]
        if key in recurring or len(pkts) < 2 or not q["races"] or any(r["amount"] < 0 or r.get("races") for r in q["reputationRewards"]):
            continue
        direct = packet_direct(pkts, q, amounts)
        if not direct:
            continue
        side = next((k for k, cities in CITIES.items() if cities & direct.keys() and not q["races"] & ~SIDE_MASK[k]), None)
        if not side or set(direct) - CITIES[side] - {2787}:
            continue
        expected = expected_rewards(direct, side)
        if any(r["faction"] not in expected for r in q["reputationRewards"]):
            continue
        # Exclude inconsistent attribution, including dupes adjacent to a turn-in.
        samples = [(v, e) for v, e in events[key] if eligible_receipt(e, q, side)]
        if (not any(abs(e["level"] - q["level"]) <= 5 for _, e in samples)
                or not all(matches(e, expected, side) for _, e in samples)):
            continue
        versions = sorted({v for v, e in samples if abs(e["level"] - q["level"]) <= 5})
        # Singles need independent builds. A multi-city packet plus a complete
        # matching event distinguishes its combined direct and spillover amounts.
        if len(versions) < 2 and len(CITIES[side] & direct.keys()) < 2:
            continue
        yield key, q["name"], side, "|".join(f"{k}:{v}" for k, v in sorted(direct.items())), "|".join(sorted(pkts)), "|".join(versions)


@cache
def reviewed():
    with MANIFEST.open(encoding="utf-8", newline="") as f:
        return {int(r["quest"]): (int(r["side"]), {int(k): int(v) for k, v in (field.split(":") for field in r["direct"].split("|"))})
                for r in csv.DictReader(f)}


def apply(quest, rewards):
    row = reviewed().get(quest)
    if not row:
        return
    side, direct = row
    expected = expected_rewards(direct, side)
    for old in rewards:
        key, value = old["faction"], old["amount"]
        if (key not in expected or old.keys() - {"faction", "amount", "standingBelow"} or value <= 0
                or ("standingBelow" in old and (key != side or old["standingBelow"] != 21000))
                or not (value == direct.get(key) or math.floor(expected[key]) <= value <= math.ceil(expected[key]))):
            raise ValueError(f"Review changed existing reward for {quest}: {old}")
    rewards[:] = [{"faction": k, "amount": v, **({"standingBelow": 21000} if k == side else {})} for k, v in sorted(expected.items())]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("packets", "catalog", "database", "reward_table"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--out", type=Path, default=MANIFEST)
    args = parser.parse_args()
    rows = list(build(args.packets, args.catalog, args.database, args.reward_table))
    if not rows:
        raise ValueError("No confirmed city hand-ins")
    with args.out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("quest", "name", "side", "direct", "packet_builds", "receipt_builds"))
        writer.writerows(rows)
    print(f"{len(rows)} verified city hand-ins")
