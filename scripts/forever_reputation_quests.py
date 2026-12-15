"""Additional Forever objectives checked against the live quest packets.

See docs/reputation-audit.md. Neither battleground outcomes nor buff-dependent
loot are deterministic. Leave acquisition to the player and use synced stock.
"""
import json

MARKS = {8367, 8371, 8385, 8388}
MOTE = 274964
MOTE_NAME = "Mote of Unstable Magic"
TOOLS = {275730: "Arcane Censer", 281371: "Elemental Attractor"}
# Intro, repeat, faction, playable races, outdoor zone, NPC, provided item.
MOTES = (
    (96603, 96602, 2740, 4294967373, 36, 252085, 275730),
    (98477, 98476, 2787, 8589934770, 215, 272633, 281371),
)
REPEATS = {8385, 8388, *(row[1] for row in MOTES)}


def add_quests(rows):
    existing = {row["id"] for row in rows}
    empty = dict.fromkeys(rows[0].keys())
    for first, repeat, faction, races, zone, _, _ in MOTES:
        if {first, repeat} & existing:
            raise ValueError(f"Reconcile new source rows for Unstable Magic {first}/{repeat}")
        for qid in (first, repeat):
            intro = qid == first
            rows.append(dict(empty, id=qid, name="Unstable Magic" if intro else "More Unstable Magic",
                             zone_or_sort=zone, level=60 if intro else 58, min_level=48, races_mask=races,
                             quest_flags=0, special_flags=0 if intro else 1, xp=14550 if intro else 0,
                             reward_money=33900 if intro else 6500,
                             reputation_reward=json.dumps([[faction, 500 if intro else 150]])))


def add_contacts(relations):
    for first, repeat, _, _, _, npc, _ in MOTES:
        for qid in (first, repeat):
            for role in ("start", "end"):
                relations[qid][role] = [("npc", npc)]


def apply(quest):
    qid = quest["id"]
    if qid in (92466, 92467, 92468):
        # Build 71346 raised all three Windshaper Call of Earth offers from 3 to 4.
        quest["minLevel"] = 4
    if qid in MARKS:
        costs = [(o["target"], o["amount"]) for o in quest["objectives"] if o["type"] == "item"]
        if sorted(costs) != [(20558, 3), (20559, 3), (20560, 3)]:
            raise ValueError(f"Review the combined battleground requirements for {qid}")
        quest["objectives"].append(dict(i=4, type="item", target=274895, amount=3, locations=[],
                                        name="Darkspear Islands Mark of Honor", text=None))
        quest["objectivesText"] = ("Bring three Marks of Honor from each of Alterac Valley, Arathi Basin, "
                                   "Warsong Gulch and Darkspear Islands.")
        quest["flags"] = 264 if qid in REPEATS else 8
    for first, repeat, faction, _, zone, npc, tool in MOTES:
        if qid not in (first, repeat):
            continue
        if any(not quest[side] or quest[side]["id"] != npc or quest[side]["zone"] != zone
               for side in ("start", "end")):
            raise ValueError(f"Missing mote hand-in contact for {qid}")
        count = 10 if qid == first else 5
        quest["objectives"] = [dict(i=1, type="item", target=MOTE, amount=count,
                                    name=MOTE_NAME, text=None, locations=[])]
        quest["objectivesText"] = f"Bring {count} Motes of Unstable Magic to {quest['end']['name']}."
        if qid == first:
            quest["itemOnAccept"] = tool
        else:
            quest.update(xp=0, preAll=[first], maxRepGate=[faction, 9000], instantTurnIn=True)
