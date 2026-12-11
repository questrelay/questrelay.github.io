"""Verify direct hand-ins against the Forever quest query packets (questType 0).

Run with BUILD/quests.enUS.json directories, forever.sqlite, classic-world.sqlite
and vmangos.sqlite. Classic evidence only fills the unrecorded fourth cauldron.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

from forever_direct_exchanges import base_xp, direct_contact, load as reviewed_npc_exchanges, materials, packet_matches

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE / "forever-contact-handins.csv"
# Both Classic loot tables gate feathers on Timbermaw Ally, even at Nafien,
# and gate beads on Winterfall Activity. Carried stacks can still be delivered.
GATED_DROPS = {8466: (21377, 8460), 8467: (21377, 8460), 8469: (21383, 8464)}


def contact(q):
    end = q.get("end") or {}
    start = q.get("start") or {}
    if any(q.get(k) for k in ("sourceItem", "itemOnAccept", "timeLimit", "activeParent", "turnInHelpers",
                              "liveOffer", "liveTurnIn", "unresolvedRequirements", "routeRestriction")):
        return None
    if end.get("type") == "object" and (not start or (start["type"], start["id"]) == ("object", end["id"])):
        return "object", end["id"]
    npc = direct_contact(q)
    if npc and materials(q):
        return "npc", npc
    return None


def costs(q):
    return materials(q) if q["objectives"] else []


def matches(p, q, items, fee):
    if p.get("title") != q["name"] or p.get("questType") != 0 or p.get("startItemId") or p.get("timeLimitSeconds"):
        return False
    if q["end"]["type"] == "npc":
        return packet_matches(p, q, items)
    objectives = p.get("objectives") or []
    money = [o["amount"] for o in objectives if o.get("typeId") == 8 and o.get("objectId") == 0]
    if money != ([fee] if fee else []):
        return False
    required = [(o["objectId"], o["amount"]) for o in objectives if o.get("type") == "item"]
    return len(required) + len(money) == len(objectives) and sorted(required) == items


def load():
    with EVIDENCE.open(encoding="utf-8", newline="") as f:
        return {int(row["quest"]): row for row in csv.DictReader(f)}


def apply(q, rows):
    row = rows.get(q["id"])
    if not row or q.get("instantTurnIn") or contact(q) != (row["type"], int(row["contact"])) or q["name"] != row["name"]:
        return
    if costs(q) != [tuple(pair) for pair in json.loads(row["items"])] or max(0, -q["rewardMoney"]) != int(row["fee"]):
        return
    q["instantTurnIn"] = True
    if row["type"] == "npc":
        q["requestItemsNpc"] = int(row["contact"])
    if q["id"] in GATED_DROPS:
        item, parent = GATED_DROPS[q["id"]]
        for obj in q["objectives"]:
            if obj["target"] == item:
                obj["lootAfterQuest"] = parent
    if row["xp"]:
        q["xp"] = int(row["xp"])


def build(args):
    existing = reviewed_npc_exchanges()
    quests = {q["id"]: q for q in json.loads(args.quests.read_bytes())
              if q["id"] not in existing and contact(q) and costs(q) is not None}
    samples = defaultdict(dict)
    for f in sorted(args.packets.glob("*/quests.enUS.json")):
        for key, packet in json.loads(f.read_bytes())["quests"].items():
            if int(key) in quests:
                samples[int(key)][f.parent.name] = packet
    if not samples:
        raise ValueError("No matching Forever records")
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as db:
        tables = {r[0]: r[1:] for r in db.execute("SELECT * FROM client_questxp")}
        reported = {i: xp for i, xp in db.execute("SELECT id,xp FROM m_quest WHERE xp_observed AND xp IS NOT NULL")}
    for i, q in sorted(quests.items()):
        kind, receiver = contact(q)
        items, fee = costs(q), max(0, -q["rewardMoney"])
        observations = samples[i]
        if observations:
            if not all(matches(p, q, items, fee) for p in observations.values()):
                continue
            xp = base_xp(observations.values(), tables)
            if i in reported and reported[i] != xp:
                xp = None  # Keep an independently observed Forever reward.
            evidence = "|".join(observations)
        elif i == 5227 and items == [(13320, 1), (13354, 4), (14047, 4)]:
            # All three sibling cauldrons have Forever packets. For this one,
            # also require both Classic records to agree on method and inputs.
            for path in (args.classic, args.vmangos):
                with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
                    row = db.execute("SELECT Method,ReqItemId1,ReqItemCount1,ReqItemId2,ReqItemCount2,"
                                     "ReqItemId3,ReqItemCount3 FROM quest_template WHERE entry=5227").fetchone()
                    if not row or row[0] != 0 or sorted(zip(row[1::2], row[2::2])) != items:
                        raise ValueError("Gahrron's Withering Cauldron no longer matches the reviewed hand-in")
            xp, evidence = None, "CMaNGOS|VMaNGOS"
        else:
            continue
        yield i, q["name"], kind, receiver, json.dumps(items, separators=(",", ":")), fee, xp, evidence


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("packets", "forever", "classic", "vmangos"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--quests", type=Path, default=HERE.parent / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=EVIDENCE)
    args = parser.parse_args()
    with args.out.open("w", newline="", encoding="utf-8") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(("quest", "name", "type", "contact", "items", "fee", "xp", "evidence"))
        out.writerows(build(args))
