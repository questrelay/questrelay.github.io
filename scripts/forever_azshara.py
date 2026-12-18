"""Forever replacements and Timbermaw branches. Sources and rebuild in docs/factoruide-issues.md."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sqlite3

import forever_hyjal

DATA = Path(__file__).with_name("forever-azshara.json")
TABLES = {**forever_hyjal.TABLES, "m_quest": forever_hyjal.TABLES["m_quest"] +
          " special_flags required_min_rep_faction required_min_rep_value"}
QUESTS = (
    86746, 86747, 86752, 86791, 86777, 86792, 86796, 86797, 86798, 87346, 86814,
    86799, 86804, 86925, 86926, 86927, 86812, 86813, 91497, 91500, 91531,
)


def include(con):
    forever_hyjal.insert_supplement(con, json.loads(DATA.read_bytes()), TABLES, "Azshara")
    # The letter is no longer offered. The two Classic follow-ups were
    # replaced, and the three Villard quests disappeared after beta.
    con.execute("UPDATE m_quest SET status='removed' WHERE id IN (3504,3506,3507,87318,88757,88758)")
    con.execute("DELETE FROM m_quest_link WHERE quest_id=3505 AND other_id=3504")
    con.execute("""UPDATE m_quest SET zone_or_sort=16, next_in_chain=91497,
                   objectives_text='Defeat 6 Blood Elf Reclaimers and 6 Blood Elf Surveyors, then find the tome at Rimtori''s camp.'
                   WHERE id=3505""")
    con.execute("UPDATE m_quest_objective SET amount=6 WHERE quest_id=3505 AND target_id IN (6198,6199)")
    con.execute("UPDATE m_quest_relation SET entity_type='npc', entity_id=247449 WHERE quest_id=3505 AND role='end'")


def confirm_loot(sources):
    # Confirmed sources, not measured drop rates. The test NPC also listed
    # for the Seal of the Ranger is not a playable alternative to Lydrea.
    legashi = (6200, 6201, 6202)
    targets = {235256: legashi, 235334: (236496,), 235645: legashi, 236631: (9462,),
               246721: (246991,), 246722: (247013,), 246725: (247006,)}
    for item, npcs in targets.items():
        for source in sources[item]:
            if source["type"] == "npc" and source["id"] in npcs:
                source["documentedLoot"] = True


def apply(q, spawns):
    qid = q["id"]
    if qid == 86747:
        q.update(instantTurnIn=True, requestItemsNpc=235903)
        q["objectives"][0]["lootAfterQuest"] = 86746
    elif qid == 86814:
        q["itemOnAccept"] = 235518
        q["objectives"][0].update(requiredTool=235518, groupRecommended=True, eventCombatLevel=55,
                                  actionTitle="Plant the Timbermaw War Banner and defeat Prince Halanox",
                                  instruction="Use the banner in the summoning circle to call the Timbermaw reinforcements.")
    elif qid in (86812, 86813):
        # Both journal entries use the same invisible credit creature.
        # The actual targets are sick wildlife, then Furze, never the dummy.
        test = qid == 86812
        q["itemOnAccept"] = tool = 235509 if test else 235510
        names = "Satyrweed Tincture tested" if test else "Panacea administered"
        title = "Test the Satyrweed Tincture" if test else "Use Bramblesnap's Panacea on Furze"
        directions = ("Find Mosshoof Coursers or Thunderhead Skystormers with a green aura. "
                      "Weaken three to about 30% health and use the tincture on each." if test else
                      "Use the panacea on Furze in Ursolan and report back to Elder Bramblesnap.")
        targets = (8761, 6378) if test else (235909,)
        points = [{**p, "source": "interact", "sourceId": npc} for npc in targets
                  for p in spawns["npc", npc] if p["zone"] == 16]
        q["objectives"] = [dict(i=1, type="use", name=names, text=names, target=236987,
                                amount=3 if test else 1, locations=points, requiredTool=tool,
                                actionTitle=title, instruction=directions)]
        if test:
            q["objectives"][0]["eventCombatLevel"] = 53


def generate(base, launch, recordings):
    """Project the reviewed quest subset from the later catalog and client records."""
    packets = {}
    for file in sorted(recordings.glob("*/quests.enUS.json")):
        packets.update(json.loads(file.read_bytes())["quests"])
    output = {name: [] for name in TABLES}
    entities, loot = defaultdict(set), set()

    def insert(table, row):
        output[table].append([row.get(field) for field in TABLES[table].split()])

    def load(table, field, ids):
        if not ids:
            return []
        marks = ",".join("?" for _ in ids)
        rows = launch.execute(f"SELECT * FROM {table} WHERE {field} IN ({marks})", sorted(ids))
        return [dict(row) for row in rows if not (table == "m_item_source" and row["from_id"] == 252865)]

    for qid in sorted(QUESTS):
        row, = load("m_quest", "id", [qid])
        packet = packets[str(qid)]
        if (row["name"], row["level"], row["min_level"]) != (packet["title"], packet["level"], packet["minLevel"]) \
                or not row["xp_observed"] or row["status"] != "available":
            raise ValueError(f"Check Forever quest {qid} against the current client")
        contacts = load("m_quest_relation", "quest_id", [qid])
        if sorted(c["role"] for c in contacts) != ["end", "start"]:
            raise ValueError(f"Check quest contacts for {qid}")
        for c in contacts:
            insert("m_quest_relation", c)
            entities[c["entity_type"]].add(c["entity_id"])
        for link in load("m_quest_link", "quest_id", [qid]):
            insert("m_quest_link", link)
        if qid == 86797:
            # The database lists the two errands. All three recorded quest
            # packets point here and Wowhead groups the escort with them.
            # Finish the escort before leaving Korsa as a precaution.
            if not all(packets[str(q)].get("nextQuestId") == qid for q in (86777, 86792, 86796)):
                raise ValueError("Recheck the return to Rageroar")
            if [qid, "pre_all", 86796] not in output["m_quest_link"]:
                output["m_quest_link"].append([qid, "pre_all", 86796])
        rewards = packet["rewards"]
        row.update(quest_flags=packet["flags"], source_item_id=packet.get("startItemId"),
                   reward_money=rewards.get("money", 0))
        if row["source_item_id"]:
            entities["item"].add(row["source_item_id"])
        for key in ("items", "choices"):
            for item in rewards.get(key, []):
                entities["item"].add(item["itemId"])
                output["m_quest_reward"].append([qid, item["itemId"], item.get("count", 1), int(key == "choices")])
        goals = packet.get("objectives", [])
        for idx, goal in enumerate(goals, 1):
            target = goal["objectId"]
            if target == row["source_item_id"] or qid in (86812, 86813):
                continue  # Supplied parcel or scripted item use.
            kind = {"monster": "creature", "item": "item"}[goal["type"]]
            entities["npc" if kind == "creature" else "item"].add(target)
            if kind == "item":
                loot.add(target)
            output["m_quest_objective"].append([qid, idx, kind, target, goal["amount"], goal.get("text")])
        row["objectives_text"] = re.sub(r"\$(\d+)oa", lambda m: str(goals[int(m[1])-1]["amount"]),
                                       packet["objectivesText"])
        if qid == 86747:
            row["objectives_text"] = "Bring five Severed Legashi Horns to Ekkal."
        insert("m_quest", row)
    forever_hyjal.include_entities(base, output, entities, loot, load, insert)
    return output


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
