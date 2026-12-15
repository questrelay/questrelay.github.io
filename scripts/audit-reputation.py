"""Compare the shipped reputation catalog with unmodified live EG Link data.

Coverage counts describe fields, not proof of every offer condition. See
docs/reputation-audit.md for the snapshot, client reward tiers and exceptions.
"""
import argparse
import csv
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from forever_quest_xp import datasets
from forever_riverglades_rewards import tiers


def records(root):
    packets, receipts = {}, defaultdict(set)
    for version, data in datasets(root, "quests.enUS"):
        for key, packet in data["quests"].items():
            packets[int(key)] = (version, packet)
    for version, data in datasets(root, "turn_ins"):
        for key, events in data["quests"].items():
            for event in events:
                changes = event.get("rep", [])
                if (event.get("repFrom") != "event" or not event.get("race") or event["race"] == "Human"
                        or event.get("diplomat") or any(c.get("bonus") for c in changes)
                        or len({c["factionId"] for c in changes}) != len(changes)):
                    continue
                for change in changes:
                    if type(change.get("change")) is int and type(change.get("to")) is int:
                        receipts[int(key), change["factionId"]].add(
                            (version, change["change"], change["to"] - change["change"]))
    return packets, receipts


def direct_rewards(packet, values):
    amounts = {}
    for slot in packet.get("rewards", {}).get("reputation", []):
        tier = slot.get("tier", 0)
        override = slot.get("override")
        amount = override / 100 if override else values[1 if tier >= 0 else 2][abs(tier)]
        amounts[slot["factionId"]] = amount
    return amounts


def write(path, rows):
    with path.open("w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def standing(points):
    if points is None:
        return ""
    ranks = [(-42000, "Hated"), (-6000, "Hostile"), (-3000, "Unfriendly"), (0, "Neutral"),
             (3000, "Friendly"), (9000, "Honored"), (21000, "Revered"), (42000, "Exalted")]
    start, label = max(r for r in ranks if r[0] <= points)
    return label if points == start else f"{label} +{points - start}"


def audit(args):
    def catalog(name):
        return {row["id"]: row for row in json.loads((args.catalog / (name + ".json")).read_bytes())}

    factions, quests, exchanges = catalog("factions"), catalog("quests"), catalog("repeatables")
    packets, receipts = records(args.recordings)
    values = tiers(args.table)
    counts = {f: Counter() for f in factions}
    total, details, requirements = Counter(), [], []
    for qid, q in quests.items():
        version, packet = packets.get(qid, ("", {}))
        direct = direct_rewards(packet, values)
        goals = {r["faction"]: r["amount"] for r in q["reputationRewards"] if r["amount"] > 0}
        gates = [*q.get("repObjectives", [])]
        for field in ("minRepGate", "maxRepGate"):
            if q.get(field):
                gates.append(q[field])
        if not (goals or gates or qid in exchanges):
            continue
        total["catalog"] += 1
        level = q["minLevel"] == packet.get("minLevel")
        if packet:
            total["packet"] += 1
            total["minimum_level"] += level
            if not level:
                print(f"Check level for {qid}: catalog {q['minLevel']}, packet {packet.get('minLevel')}")
        if q.get("repObjectives"):
            total["standing_objective"] += 1
            expected = sorted([o["objectId"], o["amount"]] for o in packet.get("objectives", []) if o["typeId"] == 6)
            if expected == sorted(q["repObjectives"]):
                total["standing_match"] += 1
            elif packet:
                print(f"Check standing objective for {qid}")
        # A successful hand-in proves one point in a range. Reconstruct
        # starting points only when this very event changed the gated bar.
        total["gated"] += bool(gates)
        seen = False
        for faction in sorted({g[0] for g in gates}):
            # Caer Darrow is a hidden contact condition, outside the 53 selectable goals.
            name = factions[faction]["name"] if faction in counts else {574: "Caer Darrow"}[faction]
            if faction in counts:
                counts[faction]["conditions"] += 1
            lower = [n for f, n in [*q.get("repObjectives", []), q.get("minRepGate", [None, None])]
                     if f == faction and n is not None]
            f, upper = q.get("maxRepGate", (None, None))
            if f != faction:
                upper = None
            events = receipts[qid, faction]
            if events:
                seen = True
                if faction in counts:
                    counts[faction]["prior"] += 1
                for build, _, points in sorted(events):
                    if any(points < n for n in lower) or (upper is not None and points >= upper):
                        raise ValueError(f"Review {qid} in {build}: faction {faction} had {points} at hand-in")
            objectives = [o for o in packet.get("objectives", []) if o["objectId"] == faction]
            requirements.append(dict(faction=name, quest_id=qid, quest=q["name"], minimum_level=q["minLevel"],
                                     minimum_inclusive=standing(max(lower, default=None)), stop_before=standing(upper),
                                     packet_build=version, packet_minimum=" | ".join(
                                         standing(o["amount"]) for o in objectives if o["typeId"] == 6),
                                     packet_stop_before=" | ".join(
                                         standing(o["amount"] + 1) for o in objectives if o["typeId"] == 7),
                                     observed_prior_points=" | ".join(str(n) for n in sorted({e[2] for e in events})),
                                     required_quests=" | ".join(map(str, q["preAll"])),
                                     any_of_quests=" | ".join(map(str, q["preAny"]))))
        total["prior"] += seen

        # A repeatable can be a kill circuit. Only compare item costs for
        # exchanges that actually require items, including one-time writs.
        exchange = exchanges.get(qid)
        cost = None
        if exchange and exchange["requiredItems"]:
            total["exchange"] += 1
            items = sorted((o["objectId"], o["amount"]) for o in packet.get("objectives", []) if o["typeId"] == 1)
            cost = items == sorted((i["id"], i["amount"]) for i in exchange["requiredItems"])
            total["cost_match"] += cost
            if not cost:
                print(f"Check exchange {qid} {q['name']}: " + ("item mismatch" if packet else "no quest record"))

        witnessed = False
        for faction, amount in goals.items():
            if faction not in counts:
                continue
            cnt = counts[faction]
            matches = sorted({b for b, delta, _ in receipts[qid, faction]
                              if math.floor(amount) <= delta <= math.ceil(amount)})
            if matches:
                witnessed = True
            cnt["paying"] += 1
            cnt["packet"] += bool(packet)
            cnt["direct"] += direct.get(faction) == amount
            cnt["receipt"] += bool(matches)
            cnt["both"] += bool(matches) and direct.get(faction) == amount
            cnt["items"] += cost is not None
            cnt["cost_match"] += bool(cost)
            details.append(dict(quest=qid, name=q["name"], faction=faction, amount=amount,
                                build=version, direct=direct.get(faction, ""), receipt_builds="|".join(matches),
                                minimum_level=q["minLevel"], packet_level=packet.get("minLevel", ""),
                                items_match=cost if cost is not None else ""))
        total["paying"] += bool(goals)
        total["witnessed"] += witnessed

    columns = ("paying", "packet", "direct", "receipt", "both", "items", "cost_match", "conditions", "prior")
    rows = [dict(id=f, faction=factions[f]["name"], **{c: cnt[c] for c in columns}) for f, cnt in counts.items()]
    write(args.out, rows)
    if args.gates:
        write(args.gates, sorted(requirements, key=lambda row: (row["faction"], row["quest_id"])))
    if args.details:
        write(args.details, details)
    print(dict(total))
    print({key: sum(row[key] > 0 for row in rows) for key in columns})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recordings", type=Path, help="Root containing the live wowf build directories")
    parser.add_argument("table", type=Path, help="QuestFactionReward client CSV")
    parser.add_argument("--catalog", type=Path, default=Path("public/data/forever"))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--gates", type=Path, help="Optional standing requirements and prior point observations")
    parser.add_argument("--details", type=Path, help="Optional quest-by-faction comparison")
    audit(parser.parse_args())
