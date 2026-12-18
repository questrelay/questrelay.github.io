"""Playable runs, distinct from the physical maps used by the Forever client.

AreaTable / Map (1.60.1.71346), Blizzard's Forever dungeon overview, the
Forever Dungeon Journal entrance pins and the Classic dungeon_floor records.
The Scarlet route IDs combine world 189 and the corresponding client floor.
"""

import json
from collections import defaultdict
from pathlib import Path


GY, LIB, ARM, CATH = 189302, 189303, 189304, 189305
EAST, WEST, NORTH = 10027, 10023, 10022
# route id, wing, levels, floor preview, outdoor portal (percent), internal areas
WINGS = {
    796: (
        (GY, "Graveyard", 28, 38, 302, (84.80, 30.31), (GY,)),
        (LIB, "Library", 29, 39, 303, (85.38, 32.46), (LIB,)),
        (ARM, "Armory", 32, 42, 304, (85.70, 31.85), (ARM,)),
        (CATH, "Cathedral", 35, 45, 305, (85.29, 30.28), (CATH,)),
    ),
    2557: (
        (EAST, "East", 55, 60, 239, (64.86, 29.43), (EAST, 10026)),
        (WEST, "West", 58, 60, 236, (60.31, 31.75), (WEST, 10025)),
        (NORTH, "North", 58, 60, 235, (62.92, 24.91), (NORTH,)),
    ),
}
FLOOR_WINGS = {796: {302: GY, 303: LIB, 304: ARM, 305: CATH},
               2557: {235: NORTH, 236: WEST, 237: WEST, 238: WEST, 239: EAST, 240: EAST}}

# area, physical map, name, levels, instance type, outdoor entrance
FOREVER = (
    (16919, 3065, "The Hall of Thanes", 13, 18, 1, None),
    (16611, 2999, "Ruins of Lordaeron", 15, 20, 1, None),
    (16732, 2998, "Excavation Site: Wetlands", 26, 31, 1, None),
    (16544, 2959, "City of Dalaran", 28, 33, 1, None),
    (16550, 2970, "The Drowned City", 35, 40, 1, (33, 21.4, 27.9)),
    (16842, 3039, "Krol'dok Stronghold", 40, 45, 1, (16591, 37.5, 37.3)),
    (16620, 2994, "Alcaz Prison", 48, 53, 1, (15, 75.3, 14.1)),
    (16554, 2974, "Blackmaw Hold", 55, 60, 1, (16, 38.6, 33.2)),
    (16667, 3001, "Shaper's Terrace", 58, 60, 1, (490, 48.1, 6.1)),
    (16871, 3052, "The Barrow Deeps", 60, 60, 2, (618, 49.62, 47.39)),
    (16597, 2981, "Hyjal Summit", 60, 60, 2, (616, 85.32, 33.02)),
)

# A run can have its own entrance even before the source database includes a
# dungeon row. Register these before extracting quests so their area resolves.
def add_source_rows(rows):
    known = {r["area"] for r in rows}
    for area, _, name, _, _, kind, entrance in FOREVER:
        if entrance and area not in known:
            zone, x, y = entrance
            rows.append(dict(area=area, name=name, alt_areas=None, entrance_zone=zone,
                             entrance_x=x, entrance_y=y, instance_type=kind, client_name=name))


def quest_packets():
    records = json.loads(Path(__file__).with_name("forever-dungeon-quests.json").read_bytes())
    return {r["id"]: r for r in records}


def merge_quest_rows(rows, packets):
    """Keep existing quest relationships and bring missing launch quests through normal extraction."""
    indexed = {row["id"]: row for row in rows}
    empty = dict.fromkeys(rows[0].keys())
    for qid, r in packets.items():
        indexed[qid] = {**indexed.get(qid, empty), "id": qid, "name": r["name"], "zone_or_sort": r["area"],
                        "level": r["level"], "min_level": r["minLevel"], "races_mask": r["races"],
                        "quest_flags": r["flags"], "xp": r["xp"], "reward_money": r["money"],
                        "reputation_reward": json.dumps(r["reputation"])}
        if r.get("repeatable"):
            indexed[qid]["special_flags"] = 1
    return [indexed[qid] for qid in sorted(indexed)]


def apply_packet(q, packet):
    area = packet["area"]
    directions = {95775: "Use the hide and charcoal to take rubbings of the four tablets.",
                  95787: "Use the hide and charcoal to take rubbings of the four tablets.",
                  94968: "Loot the eye from Overseer Mugg.", 94982: "Loot the eye from Overseer Mugg.",
                  94972: "Loot the tome from Nar'gurk.", 94984: "Loot the tome from Nar'gurk.",
                  96772: "Loot Zarla's Journal from Blazeroar.",
                  97173: "Loot the ritual totem from Elder Shaman Bloodmane.",
                  97198: "Loot the ritual totem from Elder Shaman Bloodmane."}
    item_directions = {249692: "Loot the head from Varrox Bleakhoof.",
                       249694: "Collect the Totem of Ursoc before entering the Blackmaw Behemoth arena.",
                       249693: "Look opposite Elder Shaman Bloodmane for the Totem of Ursol.",
                       273050: "Collect five Blackmaw Pouches from furbolgs in Blackmaw Hold. Save extra sets for Ekkal.",
                       249697: "Loot the claws from Withermaw.", 249696: "Loot the tusks from Bonesnout the Unbroken.",
                       271771: "Collect the fragment beside the Achromatic Crystal.",
                       273883: "Loot the head from Tidemistress Ca'zass."}
    q["objectives"] = []
    for i, (kind, target, count, name) in enumerate(packet["objectives"], 1):
        action = "Defeat" if kind == "monster" else "Collect"
        instruction = directions.get(q["id"], item_directions.get(target, f"{action} {name} ({count})."))
        objective = dict(i=i, type="creature" if kind == "monster" else kind, target=target, amount=count,
                         text=None, name=name, locations=[], instanceArea=area, instruction=instruction)
        if q["id"] == 95925:
            q["itemOnAccept"] = 271770
            objective.update(actionItems=[271770], instruction=f"Use the Explorers' League Cartographer's Kit at {name}.")
        q["objectives"].append(objective)
    q.pop("unresolvedRequirements", None)
    q["preAll"] = sorted(set(q["preAll"]) | set(packet["preAll"]))
    if q["id"] in (92065, 92066, 97327, 96246):
        q["minRepGate"] = [576, 0]
    if q["id"] == 96246:
        # Ekkal accepts additional carried sets outside the instance (client type 0).
        # A new clear has no guaranteed yield of pouches.
        q.update(area=16, zone=16, instantTurnIn=True, xp=0)
        q["objectives"][0].pop("instanceArea")
    q["rewardItems"] = [r for r in q["rewardItems"] if not r["choice"]] + [
        dict(id=item, count=1, choice=True) for item in packet["choices"]]
    if q["id"] == 95790:
        q["liveOffer"] = "The torn journal offers this quest just inside Shaper's Terrace. Pick it up there and sync your quest log."

# The multi-wing kill objectives use the game's quest-log order.
BOSS_WINGS = (CATH, CATH, ARM, LIB)
SM_QUESTS = {GY: {1051, 1113}, LIB: {1048, 1049, 1050, 1053, 1113, 1160, 1951, 96800},
             ARM: {1048, 1053, 1113}, CATH: {1048, 1053, 1113}}
DM_ACTIVITY = {7441: EAST, 7488: EAST, 7489: EAST, 8967: EAST, 8990: EAST,
               7481: WEST, 7482: WEST, 7703: WEST}


def wing_quests(con, quests):
    floors = defaultdict(set)
    for kind, eid, ui_map in con.execute("SELECT DISTINCT entity_type,entity_id,ui_map FROM dungeon_spawn WHERE area=796"):
        floors[kind, eid].add(189000 + ui_map)

    def mark(point, area):
        if point.get("zone") == 796:
            point["zone"] = area
        if point.get("area") == 796:
            point["area"] = area

    for q in quests:
        qid = q["id"]
        if qid in (7492, 7494):
            q["area"] = q["zone"] = 357  # Both are outdoor introductions in Feralas.
        if q["area"] == 2557:
            contact_area = (q.get("end") or {}).get("area")
            q["area"] = DM_ACTIVITY.get(qid, contact_area if contact_area in (NORTH, WEST, 10025) else 2557)
        if qid in (1048, 1053):
            q["wingEncounters"] = True
        elif qid == 1051:
            q["area"] = GY
        elif qid in SM_QUESTS[LIB] - {1113}:
            if q["area"] == 796:
                q["area"] = LIB
        if not any(qid in ids for ids in SM_QUESTS.values()):
            continue
        for role in ("start", "end"):
            ref = q.get(role)
            if ref and ref.get("area") == 796:
                wings = floors[ref["type"], ref["id"]]
                if len(wings) == 1:
                    wing = next(iter(wings))
                    mark(ref, wing)
                    for point in ref.get("locations", []):
                        mark(point, wing)
        for obj in q["objectives"]:
            wing = (BOSS_WINGS[obj["i"]-1] if q.get("wingEncounters") else
                    LIB if qid in SM_QUESTS[LIB] - {1113} else None)
            if wing:
                obj["instanceArea"] = wing
            if qid == 96800:
                obj["instruction"] = "Retrieve The Lost Magic of the Runemasters in the Library, in Arcanist Doan's room."
            points = []
            for point in obj["locations"]:
                if point.get("area") != 796:
                    points.append(point)
                    continue
                wings = {wing} if wing else floors[point.get("source"), point.get("sourceId")]
                for area in sorted(wings):
                    tagged = point.copy()
                    mark(tagged, area)
                    points.append(tagged)
            obj["locations"] = points


def playable_runs(dungeons, quests):
    by_id = {d["id"]: d for d in dungeons}
    for area, _, name, lo, hi, kind, entrance in FOREVER:
        if area not in by_id:
            zone, x, y = entrance
            by_id[area] = dict(id=area, name=name, areas=[area], entrance=dict(zone=zone, x=x, y=y),
                               instanceType=kind, map=None, quests=[])
        by_id[area].update(levelMin=lo, levelMax=hi, allowClear=True)
        if area == 16871:
            by_id[area]["multipleExitPoints"] = True
    for parent_id, wings in WINGS.items():
        parent = by_id[parent_id]
        parent["wingIds"] = [wing[0] for wing in wings]
        for wid, label, lo, hi, _, (x, y), areas in wings:
            if parent_id == 796:
                ids = SM_QUESTS[wid] & set(parent["quests"])
            else:
                ids = {q["id"] for q in quests if q["area"] in areas or
                       any((q.get(k) or {}).get("area") in areas for k in ("start", "end"))}
                ids.update(i for area in areas for i in by_id.get(area, {}).get("quests", []))
                ids.update(qid for qid, wing in DM_ACTIVITY.items() if wing == wid and qid in parent["quests"])
            by_id[wid] = dict(id=wid, name=f"{parent['name']} {label}", areas=list(areas),
                              levelMin=lo, levelMax=hi, quests=sorted(ids), instanceType=1, allowClear=True,
                              map=parent["map"], entrance=dict(zone=parent["entrance"]["zone"], x=x, y=y))
    for alias in (10025, 10026):
        by_id.pop(alias, None)
    return sorted(by_id.values(), key=lambda d: (d["levelMin"], d["name"]))
