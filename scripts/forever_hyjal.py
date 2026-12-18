"""Mount Hyjal launch quests. Rebuild the supplement with the sources in docs/mount-hyjal.md."""
import argparse
import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path


DATA = Path(__file__).with_name("forever-hyjal.json")
# Include the journeys to Hyjal and the intermediate hand-ins outside the zone.
CONNECTORS = (91877, 91952, 92612, 96209, 95006, 94832)
# The quest log uses creature credit for conversations, item uses and scripted
# events as well as kills. Only these objectives actually call for combat.
KILLS = {92449, 92594, 93422, 93584, 93826, 93832, 93952, 95026, 95107, 95318, 95379, 95793, 96255}
VISITS = {92016, 92593, 96494}
USES = {95611, 96302, 96550, 97010}
# Balance Through Strength takes a new character from Hostile to Unfriendly.
# Keep the villagers inside the burrow out of the initial hostile visit.
BURROW = {93828, 93830, 93832, 93833, 93834, 95107, 95108, 96666}
TABLES = {
    "m_quest": "id name level min_level races_mask zone_or_sort objectives_text source_item_id quest_flags "
               "required_skill_id required_skill_value reputation_reward time_limit xp xp_observed reward_money reward_spell",
    "m_quest_link": "quest_id kind other_id",
    "m_quest_relation": "quest_id role entity_type entity_id",
    "m_quest_objective": "quest_id idx type target_id amount text",
    "m_quest_reward": "quest_id item_id count choice",
    "m_npc": "id name subname min_level max_level rank zone_id faction_id friendly_to npc_flags",
    "m_object": "id name zone_id",
    "m_item": "id name item_level required_level class subclass start_quest",
    "m_item_source": "item_id from_type from_id chance sources",
    "m_spawn": "entity_type entity_id zone_id x y z sources",
}


def include(source):
    """Keep the pinned database untouched and reuse the normal extraction of contacts, costs and loot."""
    patch = json.loads(DATA.read_bytes())
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    source.backup(con)
    insert_supplement(con, patch, TABLES, "Mount Hyjal")
    return con, {int(k): v for k, v in patch["work"].items()}


def insert_supplement(con, patch, tables, region):
    existing = {row[0] for row in con.execute("SELECT id FROM m_quest")}
    if existing.intersection(r[0] for r in patch["m_quest"]):
        raise ValueError(f"Reconcile the {region} supplement with the new source before extraction")
    for table, fields in tables.items():
        columns = fields.split()
        marks = ",".join("?" for _ in columns)
        con.executemany(f"INSERT INTO {table} ({','.join(columns)}) VALUES ({marks})", patch[table])
    # The earlier client knows most names, but not the level or elite rank.
    con.executemany("""UPDATE m_npc SET min_level=COALESCE(min_level, ?),
                        max_level=COALESCE(max_level, ?), rank=COALESCE(rank, ?) WHERE id=?""",
                    patch["npc_levels"])


def apply(quest, work):
    """Attach the quest-specific actions after normal location and reward resolution."""
    qid = quest["id"]
    if work.get("provided"):
        quest["itemOnAccept"] = work["provided"]
    if work.get("manual"):
        quest.setdefault("unresolvedRequirements", []).append(work["manual"])
    if qid in BURROW:
        quest["minRepGate"] = [2747, -3000]
    if work.get("point"):
        zone, x, y, label = work["point"]
        item = work.get("provided") if qid in USES else None
        quest["objectives"] = [dict(i=1, type="use" if item else "trigger", target=item,
                                    amount=1, name=label, text=label, instruction=quest["objectivesText"],
                                    locations=[dict(zone=zone, area=zone, x=x, y=y)])]
        if item:
            quest["objectives"][0].update(requiredTool=item, actionTitle=quest["objectivesText"].rstrip("."))
    if qid == 91770:
        quest["objectives"][0].update(type="use", target=247963, requiredTool=247963, name="Poultice",
                                      instruction="Use the poultice on Fraxinus.")
    for objective in quest["objectives"]:
        if work.get("group"):
            objective.update(groupRecommended=True, eventCombatLevel=quest["level"])
        if objective["type"] == "object" and not objective["locations"]:
            quest.setdefault("unresolvedRequirements", []).append(
                f"Confirm the location of {objective['name']} in the game.")


def generate(base, launch, recordings):
    """Project only the new quests and referenced entities into the pinned schema."""
    packets = {}
    for file in sorted(recordings.glob("*/quests.enUS.json")):
        packets.update(json.loads(file.read_bytes())["quests"])
    output = {table: [] for table in TABLES}
    output["work"] = {}
    entities = defaultdict(set)
    loot = set()

    def insert(table, row):
        output[table].append([row.get(field) for field in TABLES[table].split()])

    def load(table, field, ids):
        if not ids:
            return []
        keys = ",".join("?" for _ in ids)
        return [dict(row) for row in launch.execute(f"SELECT * FROM {table} WHERE {field} IN ({keys})", sorted(ids))]

    # 92521 has no real level. Last Wishes lacks a verified starting contact.
    quests = load("m_quest", "zone_or_sort", [616]) + load("m_quest", "id", CONNECTORS)
    for row in sorted(quests, key=lambda r: r["id"]):
        qid = row["id"]
        if qid in (92521, 96561):
            continue
        packet = packets[str(qid)]
        if (row["name"], row["level"], row["min_level"]) != (packet["title"], packet["level"], packet["minLevel"]):
            raise ValueError(f"Quest level or identity conflict for {qid}")
        if not row["xp_observed"] or not row["xp"] or row["status"] != "available":
            raise ValueError(f"Check availability and XP for {qid}")
        work = output["work"][qid] = {}
        if packet.get("questInfoId") == 1:
            work["group"] = True
        contacts = load("m_quest_relation", "quest_id", [qid])
        if qid == 92094:
            # https://www.forever-xp.com/quests/92094/ and https://zephras.com/forever/enUS/quest/92094/
            contacts.append(dict(quest_id=qid, role="end", entity_type="npc", entity_id=249549))
        if sorted(c["role"] for c in contacts) != ["end", "start"]:
            raise ValueError(f"Check quest contacts for {qid}")
        for contact in contacts:
            insert("m_quest_relation", contact)
            entities[contact["entity_type"]].add(contact["entity_id"])
        for link in load("m_quest_link", "quest_id", [qid]):
            insert("m_quest_link", link)
        rewards = packet["rewards"]
        row.update(quest_flags=packet["flags"], reward_money=rewards.get("money", 0),
                   reward_spell=rewards.get("spellId"))
        if not rewards.get("reputation"):
            row["reputation_reward"] = None
        for key in ("items", "choices"):
            for item in rewards.get(key, []):
                entities["item"].add(item["itemId"])
                output["m_quest_reward"].append([qid, item["itemId"], item.get("count", 1), int(key == "choices")])
        if packet.get("startItemId"):
            work["provided"] = packet["startItemId"]
            entities["item"].add(packet["startItemId"])
        goals = packet.get("objectives", [])
        for index, goal in enumerate(goals, 1):
            target = goal["objectId"]
            kind = {"item": "item", "gameObject": "object", "talkTo": "talk"}.get(goal.get("type"))
            if goal["typeId"] == 6:
                kind = "reputation"
            if goal.get("type") == "monster" and qid in KILLS:
                kind = "creature"
            if qid == 91770:
                kind = "killcredit"
            if not kind:
                work["manual"] = "This event needs completion in the game before syncing."
                continue
            output["m_quest_objective"].append([qid, index, kind, target, goal["amount"], goal.get("text")])
            entities["npc" if kind in ("creature", "talk", "killcredit") else kind].add(target)
            if kind == "item" and target != work.get("provided"):
                loot.add(target)
        # These are single-location objectives. Do not turn an escort, a
        # spawned enemy or a sequence into a visit to its last known waypoint.
        if qid in VISITS | USES | {95006}:
            label, points = json.loads(row["extra"])["trigger_end"]
            [(zone, [(x, y)])] = points.items()
            work["point"] = [int(zone), x, y, label]
            work.pop("manual", None)
        if qid in (91696, 91794, 92009, 92102, 92446, 92591, 92592, 93551, 93830, 96931):
            work["manual"] = "Confirm this quest's scripted objective in the game and sync when complete."
        row["objectives_text"] = re.sub(r"\$(\d+)oa", lambda m: str(goals[int(m[1]) - 1]["amount"]), row["objectives_text"])
        insert("m_quest", row)

    include_entities(base, output, entities, loot, load, insert)
    return output


def include_entities(base, output, entities, loot, load, insert):
    """Copy only the missing contacts, spawns and drops shared by the new quests."""
    def existing(table, field):
        return {key for key, in base.execute(f"SELECT DISTINCT {field} FROM {table}")}

    known_quests = existing("m_quest", "id") | {q[0] for q in output["m_quest"]}
    for quest, relation, other in output["m_quest_link"]:
        if other not in known_quests:
            raise ValueError(f"Unresolved {relation} link from {quest} to {other}")
    for src in load("m_item_source", "item_id", loot - existing("m_item_source", "item_id")):
        if src["from_type"] in ("npc", "object"):
            insert("m_item_source", src)
            entities[src["from_type"]].add(src["from_id"])
    output["npc_levels"] = []
    for kind in ("item", "npc", "object"):
        table = "m_" + kind
        known_ids = existing(table, "id")
        for entity in load(table, "id", entities[kind]):
            if entity["id"] not in known_ids:
                insert(table, entity)
            elif kind == "npc" and entity["min_level"]:
                output["npc_levels"].append([entity[f] for f in ("min_level", "max_level", "rank", "id")])
        if kind == "item":
            continue
        known = {key for key, in base.execute("SELECT DISTINCT entity_id FROM m_spawn WHERE entity_type=?", (kind,))}
        for point in load("m_spawn", "entity_id", entities[kind] - known):
            if point["entity_type"] == kind:
                insert("m_spawn", point)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("base", "launch", "recordings"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    base, launch = [sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) for path in (args.base, args.launch)]
    launch.row_factory = sqlite3.Row
    data = generate(base, launch, args.recordings)
    DATA.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print({key: len(rows) for key, rows in data.items()})
