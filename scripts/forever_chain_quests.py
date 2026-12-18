"""Restore missing intermediate quests for the turn-ins in forever_chain_gates.

Factoruide 4135357 (Questie links, objectives and contacts), EG Link cc1a3c7a
(Forever quest IDs, flags, items and payouts, including 93686 in build 71139).
https://www.wowhead.com/forever/quest=93685/to-serve-kumisha
https://www.wowhead.com/forever/quest=93465/notes-on-draenethyst#comments
https://www.wowhead.com/forever/quest=93016/a-brief-history-lesson
https://www.wowhead.com/forever/quest=93341/forlorn-gardens#comments
https://www.wowhead.com/forever/quest=94615/foal-play
https://www.wowhead.com/forever/quest=95293/smugglers-special
https://www.wowhead.com/forever/quest=95943/foremans-plight
"""
import json

VISION = "Watch Onku's vision with Magtoor"
ALLIANCE, HORDE = 4294967373, 8589934770


def powderfuse(amount):
    # The four restored deliveries also pay half to each Cartel faction.
    # For the 75-point award, use the whole points guaranteed by the receipts.
    return [(2827, amount), *((city, amount // 2) for city in (21, 169, 369, 470, 577))]


# The pinned rows have titles and descriptions but no level, zone or giver.
# ID, level, minimum, zone, races, XP, flags, parcel, money, reputation, giver, recipient
MISSING_CONTACTS = (
    (93016, 43, 35, 16651, 0, 360, 573571080, None, 0, None, 253471, 253471),
    (93341, 43, 35, 16651, 0, 1800, 36700168, None, 0, None, 254578, 254578),
    (93976, 36, 36, 16591, HORDE, 280, 36700160, 263973, 0, None, 256657, 255897),
    (94613, 38, 36, 16591, ALLIANCE, 290, 36700160, None, 0, [(2826, 10)], 257558, 258317),
    (94615, 38, 36, 16591, ALLIANCE, 1450, 36700168, None, 0, [(2826, 75)], 258317, 258317),
    (94891, 46, 38, 16591, ALLIANCE, 4050, 36700160, 265837, 0, [(2826, 100)], 258023, 257591),
    (94924, 39, 36, 16591, ALLIANCE, 3000, 36700168, None, 2500, [(2826, 100)], 259352, 259352),
    (95064, 39, 36, 16591, ALLIANCE, 3000, 36700168, None, 0, [(2826, 100)], 259352, 259352),
    (95293, 42, 38, 16591, 0, 1700, 36700160, 268824, 0, powderfuse(100), 255897, 260390),
    (95295, 40, 36, 16591, 0, 320, 36700168, None, 0, powderfuse(10), 255897, 3945),
    (95296, 40, 36, 16591, 0, 320, 36700160, 268811, -1000, powderfuse(10), 255897, 260405),
    (95325, 40, 36, 16591, 0, 2350, 36700168, None, 0, powderfuse(75), 3945, 630887),
    (95642, 40, 36, 16591, ALLIANCE, 3150, 36700160, 269990, 0, [(2826, 100)], 256831, 256831),
    (95943, 38, 36, 16591, ALLIANCE, 2150, 36700168, None, 0, None, 260070, 260070),
    (96083, 40, 36, 16591, ALLIANCE, 320, 8, None, 0, None, 263613, 262031),
)


def include(con):
    """Patch only the in-memory extraction copy, before resolving item sources and NPCs."""
    if con.execute("SELECT 1 FROM m_quest WHERE id IN (93679,93684,93685,93686)").fetchone():
        raise ValueError("Reconcile the Draenethyst chain with the new source before extraction")
    # Keep historical IDs distinct from their replacements. Neither a sphere
    # in the bags nor completion of 2521 proves the Forever chain was done.
    con.execute("UPDATE m_quest SET status='removed' WHERE id IN (2521,2522)")
    con.executemany("""INSERT INTO m_quest
        (id, name, level, min_level, zone_or_sort, quest_flags, special_flags, xp, xp_observed,
         reward_money, objectives_text, status) VALUES (?, ?, 55, 45, ?, ?, ?, ?, 1, ?, ?, 'available')""", [
        (93679, "Visions of Another", 8, 11, 0, 550, 0, VISION + "."),
        (93684, "The Found One", 4, 8, 0, 2800, 0, "Find Kum'isha the Collector in the Blasted Lands."),
        (93685, "To Serve Kum'isha", 4, 8, 0, 8450, 29965,
         "Bring a Flawless Draenethyst Sphere to Kum'isha the Collector. It is a rare drop in the Blasted Lands."),
        (93686, "Kum'isha's Endeavors", 4, 0, 1, 5650, 0, "Bring Kum'isha another Flawless Draenethyst Sphere."),
    ])
    # The two Azshara introductions point at different capitals. Quest packets
    # link each to the other-numbered faction variant of Get to the Roots of It.
    con.executemany("""INSERT INTO m_quest
        (id, name, level, min_level, zone_or_sort, races_mask, quest_flags, special_flags, xp,
         reward_money, objectives_text, status)
        VALUES (?, 'Beneath Nordrassil', 55, 45, 16, ?, 36700168, 0, 550, 0, ?, 'available')""", [
        (92345, ALLIANCE, "Find Mathrengyl Bearwalker in the Cenarion Enclave in Darnassus."),
        (92346, HORDE, "Find Nara Wildmane on Elder Rise in Thunder Bluff."),
    ])
    con.executemany("""INSERT INTO m_quest_relation (quest_id, role, entity_type, entity_id)
                       VALUES (?, ?, 'npc', ?)""", [
        (92345, "start", 239822), (92345, "end", 4217), (92346, "start", 8587), (92346, "end", 5770),
        (93678, "start", 11863), (93679, "start", 1776), (93679, "end", 1776),
        (93684, "start", 1776), (93684, "end", 7363),
        (93685, "start", 7363), (93685, "end", 7363), (93686, "start", 7363), (93686, "end", 7363),
    ])
    con.executemany("""INSERT INTO m_quest_objective (quest_id, idx, type, amount, target_id)
                       VALUES (?, 1, 'item', 1, 8244)""", [(93685,), (93686,)])
    con.execute("INSERT INTO m_quest_reward (quest_id,item_id,count,choice) VALUES (93686,10752,1,0)")

    for qid, level, minimum, zone, races, xp, flags, parcel, money, rep, giver, end in MISSING_CONTACTS:
        updated = con.execute("""UPDATE m_quest SET level=?, min_level=?, zone_or_sort=?, races_mask=?,
            xp=?, quest_flags=?, source_item_id=?, reward_money=?, reputation_reward=?, status='available'
            WHERE id=? AND level IS NULL AND status='incomplete'""",
            (level, minimum, zone, races, xp, flags, parcel, money, json.dumps(rep or []), qid))
        if updated.rowcount != 1:
            raise ValueError(f"Reconcile the missing contact supplement for quest {qid}")
        con.executemany("""INSERT INTO m_quest_relation (quest_id, role, entity_type, entity_id)
                           VALUES (?, ?, ?, ?)""", [(qid, "start", "npc", giver),
                                                    (qid, "end", "object" if qid == 95325 else "npc", end)])
    con.executemany("INSERT INTO m_item (id, name, item_level, class, subclass) VALUES (?, ?, 1, 12, 0)", [
        (263973, "Beguiler's Blade"), (268824, "The Friz Special"), (267223, "Pawprint Tracing"),
        (269990, "Crystal Catalyst"), (271620, "Foreman's Crate")])
    con.executemany("INSERT INTO m_item (id, name, item_level, class, subclass) VALUES (?, ?, ?, 4, ?)", [
        (274959, "Farholde Horns", 39, 3), (274961, "Brute Slayer Band", 39, 0),
        (275042, "Farholde Keep Tabard", 20, 0)])
    # Stepping Stones supplies the materials for the optional campfire.
    # https://www.wowhead.com/forever/guide/cozy-sleeping-bag-locations-rewards
    con.executemany("INSERT INTO m_quest_reward (quest_id,item_id,count,choice) VALUES (?,?,1,?)", [
        (79192, 4470, 0), (79192, 4471, 0), (94891, 275042, 0), (95064, 274959, 1), (95064, 274961, 1)])
    con.executemany("INSERT INTO m_object (id, name, zone_id) VALUES (?, ?, ?)", [
        (630887, "Venture Co. Ledger", 33), (625779, "Track", 16591), (645449, "Foreman's Crate", 16591)])
    con.executemany("""INSERT INTO m_spawn (entity_type,entity_id,zone_id,x,y,seen,sources)
                       VALUES (?,?,?,?,?,1,'questie')""", [
        ("npc", 260390, 16591, 91.22, 39.74), ("object", 630887, 33, 42.77, 18.54),
        ("object", 625779, 16591, 54.53, 78.08)])
    con.executemany("""INSERT INTO m_spawn (entity_type,entity_id,zone_id,x,y,seen,sources)
                       VALUES ('npc',?,16591,?,?,?,?)""", [
        (256831, 47.71, 47.39, 7, "collector"), (261711, 47.30, 50.50, 2, "collector")])
    con.execute("""INSERT INTO m_spawn (entity_type,entity_id,zone_id,x,y,seen,sources)
                   VALUES ('object',645449,16591,51.11,57.33,1,'collector')""")
    con.executemany("""INSERT INTO m_item_source (item_id,from_type,from_id,chance,sources)
                       VALUES (?,'object',?,?,'client_cache,collector,questie')""", [
        (267223, 625779, 1.0), (271620, 645449, None)])
    con.executemany("""INSERT INTO m_quest_objective (quest_id, idx, type, amount, target_id)
                       VALUES (?, 1, 'item', 1, ?)""", [(94615, 267223), (95943, 271620)])
    con.executemany("""INSERT INTO m_quest_objective (quest_id, idx, type, amount, target_id)
                       VALUES (?, 1, 'creature', ?, ?)""", [
        (94924, 12, 259052), (95064, 12, 256749), (95642, 25, 262169)])


def apply(quest):
    if quest["id"] == 95943:
        # Collector evidence links this crate to the required item without a measured rate.
        for point in quest["objectives"][0]["locations"]:
            if point.get("sourceId") == 645449:
                point["observedLoot"] = True
    if quest["id"] in (95601, 95642, 95643):
        # Questie's cave waypoint identifies a ritualist for these objectives.
        # It does not locate the corpse that yielded Silk Cloth in a loot sample.
        for objective in quest["objectives"]:
            if objective["target"] == 262169:
                objective["locations"] = [dict(zone=16591, area=16591, x=47.18, y=50.11, source="npc", sourceId=262169)]
    if quest["id"] == 95642:
        # The counter measures samples, not kills. The credit NPC itself is invisible.
        # https://www.wowhead.com/forever/quest=95642/abominable-magics#comments
        quest.update(sourceItem=None, itemOnAccept=269990)
        quest["objectives"][0].update(
            type="use", actionItems=[269990], actionTitle="Fill the Crystal Catalyst",
            text="Crystal Catalyst filled ×25",
            instruction="Enter the cave near 50, 46. Use the Crystal Catalyst on slain cultists or ritual circles.")
    if quest["id"] == 93016:
        # The monster counter credits a conversation with the giver.
        quest["objectives"] = [dict(i=1, type="talk", target=253471, amount=1, name="Mordent Evenshade",
                                    text="Speak with Mordent Evenshade", locations=quest["start"]["locations"])]
    if quest["id"] == 93341:
        quest["objectives"] = [dict(i=1, type="trigger", target=None, amount=1, name="Pedestal",
                                    text="Approach the pedestal inside the shrine in the Forlorn Gardens",
                                    locations=[dict(zone=16651, area=16651, x=70.3, y=79.71, source="trigger")])]
    if quest["id"] == 93679:
        # A scripted vision with no kill or item counter. Wait for quest credit.
        quest["objectives"] = [dict(i=1, type="trigger", target=None, amount=1, name=VISION, text=VISION,
                                    instruction="Stay with Magtoor until the vision ends and the quest is complete.",
                                    locations=[dict(zone=8, area=8, x=24.69, y=31.48, source="trigger")])]
    if quest["id"] == 93465:
        # The door may already be open. The client tracks the notes only.
        quest["objectives"][0]["instruction"] = (
            "If the tower is sealed, take the Burning Keystone from the table at 82.4, 81.0 "
            "and use it at the door before fighting Gimashi.")
