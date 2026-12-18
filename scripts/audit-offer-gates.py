"""Compare every shipped quest's offer gates to Forever and optional CMaNGOS SQLite.

python scripts/audit-offer-gates.py --classic-db path/to/classic-world.sqlite --csv offer-gates.csv

Classic inputs are available from https://github.com/cmangos/classic-db/releases/tag/latest.
Classic and Forever can disagree. Keep source-specific differences in the results
instead of automatically substituting Classic rules on the Forever realm.
"""
import argparse
import csv
import json
import os
import sqlite3
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

from forever_chain_gates import ALTERNATIVES, HISTORY_ALTERNATIVES, SHARED_OFFERS, TURN_INS
from forever_chain_quests import MISSING_CONTACTS
from forever_dungeons import quest_packets

ROOT = Path(__file__).resolve().parent.parent

# Allow only the specific reviewed field, so a newly dropped condition on
# the same quest is flagged. The CSV preserves the source and shipped values.
REVIEWED_FIELDS = {
    "preAny": {1502, 1517, 1520, 1640, 1680, 1681, 1686, 1820, 1821, 3505, 4961, 8554,
               8966, 8967, 8968, 8969, 8989, 8990, 8991, 8992, 78150, 79192, 79360, 79536, 82208, 93546},
    "preAll": {930, 3450, 4961, 4964, 4975, 5059, 7629, 8251, 8259, 78150, 79192, 79360, 79536, 82208, 92458, 92744,
               93226, 93227, 93450, 94861, 94872, 94873, 94907, 94927, 94963, 94992, 95748,
               96060, 96067, 98221, 98815},
    "breadcrumb": {1681, 1821, 2206, 2238, 2242, 8414, 92458, 97243, 98221},
    "exclusive": {1524, 1531, 1532, 96136, 97243},
    "classes": {78270, 95771}, "races": {79361, 95534, 95771},
}


# Later catalog corrections are scoped to the exact gate they change.
# Level/race values for the Riverglades, class and riding quests
# come from recorded Forever quest packets. The riding follow-up requires
# the trained spell; the Skyborne stable also requires its training quest.
PACKET_GATES = {94879, 94885, 94886, 94888, 94892, 95511, 95986, 96982, 96994, 97045, 97200, 97203, 97204, 97205}
REVIEWED_FIELDS["minLevel"] = PACKET_GATES
REVIEWED_FIELDS["races"].update(PACKET_GATES, {1883, 79362, 79363, 92867, 95818, 96137, 96138, 96996, 98096, 98192})
REVIEWED_FIELDS["requiredSpell"] = {95511, 96982, 96989, 96994, 96996, 96997, 97017, 97045, 97046}
# Campaign and class story chains, the reviewed quest starter, and the
# faction-specific handling of Sisters In Duty (reviewed_faction_contacts).
REVIEWED_FIELDS["preAll"].update({94886, 94887, 94888, 94889, 94890, 94892, 94893,
                                  95786, 95984, 95986, 96104, 96105, 96996, 98096})
REVIEWED_FIELDS["unavailableWhileActive"] = {8249}  # Fahrad's alternate Junkboxes Needed packet (98529).
REVIEWED_FIELDS["preAll"].update(TURN_INS)
REVIEWED_FIELDS["preAny"].update(ALTERNATIVES, HISTORY_ALTERNATIVES)
REVIEWED_FIELDS["races"].update(SHARED_OFFERS)
REVIEWED_FIELDS["minLevel"].update(row[0] for row in MISSING_CONTACTS)
REVIEWED_FIELDS["races"].update(row[0] for row in MISSING_CONTACTS if row[4])
# The dungeon supplement supplies some earlier links as well as the newly
# reviewed ones. Check them separately so losing either link is visible.
DUNGEON_TURN_INS = {qid: set(row["preAll"]) for qid, row in quest_packets().items() if row["preAll"]}
REVIEWED_FIELDS["preAll"].update(DUNGEON_TURN_INS)


def rows_by_id(connection, table, key):
    return {r[key]: r for r in connection.execute(f"SELECT * FROM {table}")}


def readonly(path):
    connection = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def alternate_ids(quests, recordings):
    """Flag titles found exclusively under other IDs. Never merge quests by title."""
    seen, by_title = set(), defaultdict(set)
    for path in recordings.glob("*/quests.enUS.json"):
        for key, packet in json.loads(path.read_bytes())["quests"].items():
            seen.add(int(key))
            if packet.get("title"):
                by_title[packet["title"]].add(int(key))
    if not seen:
        raise ValueError(f"No Forever quest recordings in {recordings}")
    return {qid: sorted(ids) for qid, q in quests.items()
            if qid not in seen and (ids := by_title.get(q["name"])) and ids.isdisjoint(quests)}


def new_predecessors(quests, comparison, links):
    """Compare to a later snapshot without treating every proposed link as mandatory."""
    missing = defaultdict(set)
    for child, kind, parent in comparison.execute(
            "SELECT quest_id, kind, other_id FROM m_quest_link WHERE kind IN ('pre_any','pre_all')"):
        q = quests.get(child)
        if q and parent and parent not in links[child][kind] and parent not in q["preAll"] + q["preAny"]:
            missing[child].add(parent)
    return {qid: sorted(ids) for qid, ids in missing.items()}


def wowhead_reviews():
    """Match the exact candidate IDs. A new suggestion for an old quest still needs review."""
    with (ROOT / "docs/quest-wowhead-review.csv").open(encoding="utf-8", newline="") as f:
        return {int(row["questId"]): (row["decision"], set(map(int, row["candidateIds"].split())))
                for row in csv.DictReader(f)}


def event_contacts(db, event_names):
    contacts = {}
    for kind, table in (("npc", "creature"), ("object", "gameobject")):
        rows = db.execute(f"SELECT t.id, e.event FROM {table} t LEFT JOIN game_event_{table} e ON t.guid = e.guid")
        entries = defaultdict(set)
        for entry, event in rows:
            entries[entry].add(event)
        for entry, events in entries.items():
            if all(event and event > 0 for event in events):
                contacts[kind, entry] = sorted(event_names[event] for event in events)
    return contacts


def expression(conditions, condition_id):
    if not condition_id:
        return ""
    row = conditions[condition_id]
    values = [row[f"value{i}"] for i in range(1, 5)]
    kind = row["type"]
    if kind in (-1, -2, -3):
        return {-1: "all", -2: "any", -3: "not"}[kind] + "(" + ",".join(
            expression(conditions, v) for v in values if v) + ")"
    # Include the raw type, arguments and reverse flag. Comments sometimes omit an argument.
    return f"{'not ' if row['flags'] & 1 else ''}{kind}({','.join(str(v) for v in values)})"


def classic_requirements(row, incoming, classic, groups):
    """Each group is an alternative. Positive IDs must be rewarded; negative IDs active."""
    previous = row["PrevQuestId"]
    alternatives = []
    for quest in sorted(set(incoming) | ({previous} if previous else set())):
        parent = classic.get(abs(quest))
        members = {abs(quest)}
        if parent is not None and parent["ExclusiveGroup"] < 0:
            branch = previous and parent["NextQuestId"] != (previous if quest > 0 else abs(previous))
            if not branch:
                members = groups[parent["ExclusiveGroup"]]
        wanted = sorted(i if quest > 0 else -i for i in members)
        if wanted not in alternatives:
            alternatives.append(wanted)
    return alternatives


def prerequisite_check(q, classic_options, quests):
    if not classic_options:
        return "no Classic previous quest"
    held = q.get("activeParent") or q.get("pickupWhileActive")
    base = set(q["preAll"]) | ({-held} if held else set())
    variants = set(q["preAny"])
    # Traverse completed prerequisites. An alternative's parent is guaranteed
    # only if every way into that quest goes through it.
    def ancestors(qid, visited):
        if qid <= 0 or qid not in quests or qid in visited:
            return {qid}
        prior = quests[qid]
        visited = visited | {qid}
        known = {qid}
        for pid in prior["preAll"]:
            known.update(ancestors(pid, visited))
        if prior["preAny"]:
            known.update(set.intersection(*(ancestors(pid, visited) for pid in prior["preAny"])))
        return known
    required = set().union(*(ancestors(k, set()) for k in base))
    states = [required | ancestors(k, set()) for k in variants] if variants else [required]
    if all(any(set(alt) <= state for alt in classic_options) for state in states):
        return "represented directly or by prerequisite"
    return "compare source-specific previous quests"


def previous_review(q, classic_options, previous_status):
    if not previous_status.startswith("compare"):
        return previous_status
    positive = {v for group in classic_options for v in group if v > 0}
    if q.get("liveOffer") or q.get("liveTurnIn"):
        return "fresh offer or turn-in withheld pending live confirmation"
    if set(q["breadcrumb"]) & positive:
        return "Forever records the Classic prerequisite as an optional introduction"
    if q.get("unavailableWhileActive") in positive:
        return "Forever blocks this offer while the previous quest is active"
    if q.get("requiredSpell") or q.get("unavailableSpells"):
        return "Forever also restricts the offer by known spell or profession school"
    if q["id"] == 526:
        return "Forever makes the Classic parent an exclusive alternative"
    if q["id"] == 1271:
        return "Forever players report reaching this hand-in after the fish quest alone"
    if q["id"] == 427:
        return "Forever page explicitly reports Vital Intelligence is optional"
    if q["id"] in (1639, 1683, 2379):
        return "Classic requires a trainer referral; VMaNGOS also omits it"
    if q["id"] in (972, 1103):
        return "Classic replacement window differs; VMaNGOS corroborates the Forever previous quest"
    if q["id"] in (5221, 5224):
        return "Forever permits the local key quest; the Classic predecessor is Alliance-only"
    if q["id"] == 3903:
        return "Forever uses Brotherhood of Thieves; VMaNGOS omits the Classic wolf quest"
    if positive & set(q["preAny"]):
        return "Forever lists alternatives to the Classic branch"
    if not positive:
        return "sources disagree on active-parent versus completed-quest window"
    return "previous quest differs in the two sources; no equivalent gate established"


def comparable_masks(a, b):
    return all(not a[k] or not b[k] or a[k] & b[k] for k in ("classes", "races"))


def contradictory_prerequisites(quest, quests):
    """Direct, reciprocal exclusions between mandatory turn-ins block every branch."""
    for a, b in combinations(sorted(set(quest["preAll"]) & quests.keys()), 2):
        if b in quests[a]["exclusive"] and a in quests[b]["exclusive"]:
            yield f"{a} and {b}"


def forever_gate_differences(q, r, source_links, raw, quests):
    if r is None:
        return {}, {}
    extra = json.loads(r["extra"] or "{}")
    school = extra.get("required_specialization")
    expected = {
        "minLevel": r["min_level"] or 1, "maxLevel": r["max_level"], "races": r["races_mask"] or 0,
        "classes": r["classes_mask"] or 0, "requiredSkill": r["required_skill_id"] or None,
        "requiredSkillValue": r["required_skill_value"] or None, "timeLimit": r["time_limit"] or None,
        "requiredSpell": school if school and school != 202 else r["required_spell"] or None,
        "rewardSpell": r["reward_spell"] or None, "unavailableWhileActive": extra.get("disabled_by_quest"),
        "unavailableSpells": [20219, 20222] if school == 202 else None,
        "excludedArtisanSkills": [s for s, rank in extra["required_ranks"] if rank == -4] if extra.get("required_ranks") else None,
    }
    for tag, key in (("min", "minRepGate"), ("max", "maxRepGate")):
        faction = r[f"required_{tag}_rep_faction"]
        expected[key] = [faction, r[f"required_{tag}_rep_value"]] if faction else None
    for key, value in (("unavailableAfter", extra.get("available_until_completed")),
                       ("availableAfterStarting", extra.get("available_starting_with"))):
        if value:
            expected[key] = value
    differences = {key: [value, q.get(key)] for key, value in expected.items() if q.get(key) != value}
    for key, field, ids in (("pre_all", "preAll", raw), ("pre_any", "preAny", raw), ("exclusive", "exclusive", raw),
                            ("in_group", "inGroup", quests), ("breadcrumb", "breadcrumb", quests)):
        before, after = source_links[key] & ids.keys(), set(q[field])
        if before != after:
            differences[field] = {"rawOnly": sorted(before - after), "shippedOnly": sorted(after - before)}
    return expected, differences


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(os.getenv("FG_DATA_DIR", ROOT.parent / "factoruide" / "data")) / "forever.sqlite")
    parser.add_argument("--quests", type=Path, default=ROOT / "public/data/forever/quests.json")
    parser.add_argument("--classic-db", type=Path)
    parser.add_argument("--recordings", type=Path, help="EG Link wowf directory containing build folders")
    parser.add_argument("--comparison-db", type=Path, help="Later Forever SQLite snapshot to compare with --source")
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args()
    quests = {q["id"]: q for q in json.loads(args.quests.read_text(encoding="utf-8"))}
    db = readonly(args.source)
    raw = rows_by_id(db, "m_quest", "id")
    links = defaultdict(lambda: defaultdict(set))
    for quest, kind, other in db.execute("SELECT quest_id,kind,other_id FROM m_quest_link"):
        links[quest][kind].add(other)
    title_matches = alternate_ids(quests, args.recordings) if args.recordings else {}
    missing = new_predecessors(quests, readonly(args.comparison_db), links) if args.comparison_db else {}
    reviews = wowhead_reviews() if args.comparison_db else {}
    relations = defaultdict(lambda: defaultdict(list))
    for qid, role, kind, entity in db.execute("SELECT quest_id,role,entity_type,entity_id FROM m_quest_relation"):
        relations[qid][role].append((kind, entity))
    classic, conditions, event_offers, contacts, c_groups, successors = {}, {}, defaultdict(list), {}, defaultdict(set), defaultdict(set)
    if args.classic_db:
        source = readonly(args.classic_db)
        classic = rows_by_id(source, "quest_template", "entry")
        conditions = rows_by_id(source, "conditions", "condition_entry")
        events = {i: name.strip() for i, name in source.execute("SELECT entry, description FROM game_event")}
        for quest, event in source.execute("SELECT quest,event FROM game_event_quest"):
            event_offers[quest].append(events[event])
        contacts = event_contacts(source, events)
        for row in classic.values():
            if row["ExclusiveGroup"]:
                c_groups[row["ExclusiveGroup"]].add(row["entry"])
            if row["NextQuestId"]:
                successors[abs(row["NextQuestId"])].add(row["entry"] * (1 if row["NextQuestId"] > 0 else -1))
    results, counts = [], Counter()
    for qid, q in sorted(quests.items()):
        r = raw.get(qid)
        parent = r["parent_quest"] if r else None
        expected, differences = forever_gate_differences(q, r, links[qid], raw, quests)
        ck = classic.get(qid)
        classic_values, classic_diffs = {}, {}
        classic_options, previous_status = [], "no Classic row"
        missing_exclusives = []
        breadcrumb_result = "no Classic breadcrumb"
        if ck:
            for key, field, default in (("RequiredSkill", "requiredSkill", 0), ("RequiredSkillValue", "requiredSkillValue", 0),
                                        ("RequiredClasses", "classes", 0), ("RequiredRaces", "races", 0),
                                        ("MinLevel", "minLevel", 1), ("MaxLevel", "maxLevel", 0), ("LimitTime", "timeLimit", 0)):
                val = q.get(field) or default
                if field == "races":
                    # Compare only the original eight race bits. Both 0 and all eight are unrestricted in Classic.
                    val = val & 255 or 255
                orig = (ck[key] & 255 or 255) if field == "races" else ck[key] or default
                if field == "maxLevel" and orig == 255:
                    orig = 0  # Classic's maximum sentinel
                if val != orig:
                    classic_diffs[field] = [orig, val]
            for tag in ("Min", "Max"):
                faction, value = ck[f"Required{tag}RepFaction"], ck[f"Required{tag}RepValue"]
                gate = q.get(tag.lower() + "RepGate")
                if gate != ([faction, value] if faction else None):
                    classic_diffs[tag.lower()+"RepGate"] = [[faction, value] if faction else None, gate]
            prev, group = ck["PrevQuestId"], ck["ExclusiveGroup"]
            classic_values = {"prev": prev, "next": ck["NextQuestId"], "incoming": sorted(successors[qid]),
                              "group": group, "groupMembers": sorted(c_groups[group]) if group else [],
                              "breadcrumbFor": ck["BreadcrumbForQuestId"], "nextInChain": ck["NextQuestInChain"]}
            classic_options = classic_requirements(ck, successors[qid], classic, c_groups)
            previous_status = prerequisite_check(q, classic_options, quests)
            if group > 0:
                for peer in sorted(c_groups[group] - {qid}):
                    if (peer in quests and comparable_masks(q, quests[peer])
                            and peer not in q["exclusive"] and qid not in quests[peer]["exclusive"]):
                        missing_exclusives.append(peer)
            crumb = ck["BreadcrumbForQuestId"]
            if crumb:
                target = quests.get(abs(crumb))
                if not target:
                    breadcrumb_result = "target outside shipped catalog"
                elif qid in target["breadcrumb"]:
                    breadcrumb_result = "Forever optional introduction"
                elif qid in target["preAny"] or qid in target["preAll"]:
                    breadcrumb_result = "Forever required predecessor"
                else:
                    breadcrumb_result = "no corresponding Forever breadcrumb"
        conditional_contacts = {}
        for role in ("start", "end"):
            alternatives = relations[qid][role]
            if alternatives and all(a in contacts for a in alternatives):
                conditional_contacts[role] = sorted({name for a in alternatives for name in contacts[a]})
        represented = {q.get(k) for k in ("activeParent", "pickupWhileActive", "availableAfterStarting")}
        parent_result = "represented" if parent in represented else "compare with Forever parent"
        if not parent:
            parent_result = "no raw parent" if r else "no Forever source row"
        unreviewed = sorted(k for k in differences if qid not in REVIEWED_FIELDS.get(k, ()))
        if qid in TURN_INS and not set(TURN_INS[qid]).issubset(q["preAll"]):
            unreviewed.append("missing required turn-in")
        if qid in DUNGEON_TURN_INS and not DUNGEON_TURN_INS[qid].issubset(q["preAll"]):
            unreviewed.append("missing dungeon turn-in")
        if qid in ALTERNATIVES and set(ALTERNATIVES[qid]) != set(q["preAny"]):
            unreviewed.append("wrong alternatives")
        if qid in HISTORY_ALTERNATIVES:
            originals = links[qid]["pre_any"] & raw.keys()
            if originals.union(HISTORY_ALTERNATIVES[qid]) != set(q["preAny"]):
                unreviewed.append("wrong completion alternatives")
        if qid in SHARED_OFFERS and q["races"] != 0:
            unreviewed.append("unexpected faction restriction")
        conflicts = list(contradictory_prerequisites(q, quests))
        counts["questsRequiringExclusiveAlternatives"] += bool(conflicts)
        forever_result = "matches" if r else "no Forever source row"
        if differences or unreviewed:
            forever_result = "needs review: " + ",".join(unreviewed) if unreviewed else "reviewed override"
        if conflicts:
            forever_result += ", requires mutually exclusive quests " + ", ".join(conflicts)
        counts["withoutForeverSourceRow"] += r is None
        counts["catalog"] += 1
        counts["classicMatch"] += bool(ck)
        counts["foreverScalarOrLinkDifferences"] += bool(differences)
        counts["unreviewedForeverDifferences"] += bool(unreviewed)
        counts["classicPreviousQuestComparisons"] += bool(classic_options)
        counts["classicPreviousQuestDifferences"] += previous_status == "compare source-specific previous quests"
        counts["classicScalarDifferences"] += bool(classic_diffs)
        counts["classicConditions"] += bool(ck and ck["RequiredCondition"])
        counts["classicEventOnlyContacts"] += bool(conditional_contacts)
        counts["classicDirectEventGate"] += bool(event_offers[qid])
        counts["classicExclusiveDifferences"] += bool(missing_exclusives)
        counts["classicBreadcrumbDifferences"] += breadcrumb_result == "no corresponding Forever breadcrumb"
        counts["conditionalOffers"] += bool(q.get("liveOffer"))
        counts["conditionalHandIns"] += bool(q.get("liveTurnIn"))
        counts["foreverRawParent"] += bool(parent)
        counts["unrepresentedForeverParent"] += parent_result.startswith("compare")
        results.append({"questId": qid, "name": q["name"], "foreverGates": compact({k:v for k,v in expected.items() if v}),
                        "foreverParent": parent, "foreverNextInChain": r["next_in_chain"] if r else None,
                        "foreverBreadcrumbFor": r["breadcrumb_for"] if r else None,
                        "foreverLinks": compact({k:sorted(v) for k,v in links[qid].items() if v}),
                        "shippedGates": compact({k:q[k] for k in ("activeParent","pickupWhileActive","availableAfterStarting","unavailableAfter","preAll","preAny","preCount","exclusive","inGroup","breadcrumb","liveOffer","liveTurnIn","turnInHelpers","routeRestriction","unavailableWhileActive","unavailableSpells","excludedArtisanSkills","repObjectives") if q.get(k)}),
                        "foreverDifferences": compact(differences), "classicQuest": bool(ck),
                        "foreverResult": forever_result,
                        "foreverParentResult": parent_result,
                        "classicScalarDifferences": compact(classic_diffs), "classicLinks": compact(classic_values),
                        "classicPreviousQuestAlternatives": compact(classic_options), "classicPreviousQuestResult": previous_status,
                        "classicPreviousQuestReview": previous_review(q, classic_options, previous_status),
                        "classicExclusiveWithoutForeverLink": compact(missing_exclusives),
                        "classicBreadcrumbResult": breadcrumb_result,
                        "classicCondition": expression(conditions, ck["RequiredCondition"]) if ck else "",
                        "classicEvents": compact(event_offers[qid]), "classicContactEvents": compact(conditional_contacts)})
        if args.recordings:
            results[-1]["otherRecordedIdsForTitle"] = compact(title_matches.get(qid, []))
        if args.comparison_db:
            results[-1]["possibleMissingPredecessors"] = compact(missing.get(qid, []))
            decision, checked = reviews.get(qid, ("", set()))
            results[-1]["wowheadDecision"] = decision
            results[-1]["unreviewedPredecessors"] = compact(sorted(set(missing.get(qid, [])) - checked))
    summary = dict(counts)
    if args.recordings:
        summary["otherRecordedIdsForTitle"] = title_matches
    if args.comparison_db:
        summary["questsWithNewPredecessorCandidates"] = len(missing)
        summary["candidatesWithoutTurnInGates"] = sum(not (quests[q]["preAll"] or quests[q]["preAny"]) for q in missing)
        summary["wowheadReview"] = dict(Counter(decision for decision, _ in reviews.values()))
        summary["unreviewedPredecessorQuests"] = [r["questId"] for r in results if r["unreviewedPredecessors"] != "[]"]
    # Iterating only the shipped rows cannot detect a missing intermediate quest.
    # History variants are valid completion IDs, not separate quests to route.
    reviewed = set(TURN_INS) | set(ALTERNATIVES) | set(HISTORY_ALTERNATIVES) | set(reviews)
    for child in (92343, 92344, 94982):
        reviewed.update(DUNGEON_TURN_INS[child])
    for parents in (*TURN_INS.values(), *ALTERNATIVES.values()):
        reviewed.update(parents)
    summary["missingReviewedQuestIds"] = sorted(reviewed - quests.keys())
    if args.csv:
        with args.csv.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=results[0], lineterminator="\n")
            writer.writeheader()
            writer.writerows(results)
    print(compact(summary))


if __name__ == "__main__":
    main()
