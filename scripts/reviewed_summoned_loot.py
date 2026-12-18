"""Quest-specific access to scripted loot. The same mobs cannot supply ordinary farms.

The Forever quest text, extra_objectives and item-source records supply the
objectives and coordinates. The controllers in forever-triggered-loot.csv and
VMaNGOS quest_template identify how an encounter starts. Extra sources below
are identified where the controller alone does not describe the player's action.
"""

# These controllers live in C++ or newer game content, outside the Classic SQL
# summon/transform tables used by quest-loot-triggers.py.
# VMaNGOS 78b4ad2: silithus.cpp go_wind_stoneAI::OnActivateBySpell,
# stormwind_city.cpp npc_dashel_stonefistAI, desolace.cpp go_ghost_magnetAI.
COUNCIL = (
    ((15209, 15211, 15212, 15307), (180456, 180518, 180529, 180544, 180549, 180564),
     (20406, 20407, 20408), "Lesser Wind Stone", "Twilight Cultist cowl, mantle and robe"),
    ((15206, 15207, 15208, 15220), (180461, 180534, 180554),
     (20406, 20407, 20408, 20422), "Wind Stone", "Twilight Cultist set and Medallion of Station"),
    ((15203, 15204, 15205, 15305), (180466, 180539, 180559),
     (20406, 20407, 20408, 20422, 20451), "Greater Wind Stone", "Twilight Cultist set, Medallion of Station and Ring of Lordship"),
)
# VMaNGOS spell_template reagents for guaranteed named summons. Without the
# elemental calling item the stone picks one of the four members at random.
CALLING_ITEMS = {15209: (20416, "Crest of Beckoning: Fire"), 15211: (20420, "Crest of Beckoning: Water"),
                 15212: (20418, "Crest of Beckoning: Thunder"), 15307: (20419, "Crest of Beckoning: Stone"),
                 15206: (20432, "Signet of Beckoning: Fire"), 15207: (20436, "Signet of Beckoning: Water"),
                 15208: (20435, "Signet of Beckoning: Stone"), 15220: (20433, "Signet of Beckoning: Thunder")}
SCRIPTED_NPCS = {
    *(npc for members, *_ in COUNCIL for npc in members),
    4969, 11560,
    # Alliance and Horde Field Duty encounters. VMaNGOS silithus.cpp spawns
    # the Horde Hunter-Killer; the Alliance encounter is recorded in-game.
    # https://www.wowhead.com/classic/guide/wow-classic-field-duty-cenarion-circle-silithus
    15449, 15620,
    # Rifts of different strengths summon the corresponding Fel Interloper.
    # https://www.wowhead.com/forever/quest=85486/soul-of-enthralling
    223340, 223542, 223543, 223544, 230146,
    # Release the friendly imprisoned Frijidar to start the encounter.
    # https://www.wowhead.com/forever/npc=226982/frijidar#quotes
    226982,
    # Forever: Ombassa is called with the whistle, Kuramaa emerges from the
    # stump and the Ravaging Tempest is the final steam-pool wave.
    263315, 268605, 216474,
    # The mallet summons the Goliath and both Champions in one encounter.
    # https://www.wowhead.com/forever/item=216483/witherbark-mallet#comments
    218029, 218032,
}

# (quest, item): (NPC after activation, trigger object if mapped, player action).
# Without an object, use only this NPC's recorded quest waypoint.
ENCOUNTERS = {
    (437, 3622): (1983, None, "Kill Rot Hide gnolls in the Dead Fields until Nightlash appears, then loot her essence"),
    (611, 4034): (2624, 2576, "Destroy the submerged Altar of the Tides with Catelyn's Blade and loot Gazban"),
    (656, 4473): (2755, 138492, "Use the scroll at the Shards of Myzrael, defeat Myzrael and take her shackles"),
    (778, 4847): (2919, None, "Stay with Lotwil as he summons the Fam'retor Guardian, then defeat it for the shackles"),
    (851, 5023): (3395, None, "Kill Kolkar near the Stagnant Oasis command tent until Verog appears, then take his head"),
    (881, 5100): (3475, 164651, "Blow the Horn of Echeyakee among the kodo bones, then defeat Echeyakee for his hide"),
    (882, 5101): (3257, None, None),  # Existing exchange for the Fresh Zhevra Carcass.
    (1126, 17346): (13301, 178553, "Open the Hive'Ashi Pod in the Southwind tower and loot an ambusher"),
    (1136, 5811): (4504, 1770, None),  # Existing exchange at the Flame of Uzel.
    (1380, 6077): (5402, 138497, None),
    (1381, 6077): (5402, 138497, None),
    (1713, 6894): (6239, None, "Follow Bath'rah to the ritual site and defeat Cyclonian for his heart"),
    (2381, 7968): (7168, None, "Pick the ship's chest, weaken Polly with the E.C.A.C. and loot the Southsea Treasure"),
    (2937, 9324): (2707, 142716, "Read the parchment at the Shadra'Alor altar and loot Shadra's venom"),
    (3062, 9528): (8075, None, None),  # Existing exchange for the Horn of Hatetalon.
    (91500, 10597): (8578, None, "Break the Seals of the Sin'dorei by the tome, then defeat Magus Rimtori and loot her head"),
    (3628, 10759): (7664, 153205, "Use the teleport rune, then use the Ward at the altar and take Razelikh's horn"),
    (4021, 11227): (9456, None, "Defeat the Kolkar waves and Krom'zar, then take a piece from his fallen banner"),
    (4023, 10575): (9461, None, "Ask Cyrus to begin the challenge and loot the Frenzied Black Drake"),
    (4292, 11510): (9684, 172619, "Place the meat on the flat rock, add the pheromones and defeat Lar'korwi"),
    (4507, 11835): (10041, 174792, "Use the lure at the hatchery crystal, defeat the guards and loot the Gorishi Hive Queen"),
    (5060, 12739): (10836, 175925, "Defeat Farmer Dalson and loot the Dalson Cabinet Key"),
    (5088, 12925): (10882, 175944, "Use the Incendia Powder at the Sacred Fire of Life and loot Arikara's skin"),
    (5781, 14613): (11886, 177240, "Disturb the Loose Dirt Mound at the Undercroft, then loot Mercutio Filthgorger"),
    (6027, 15803): (12369, 177673, "Place the Gem of the Serpent on the statue and take the book from Lord Kragaru"),
    (6134, 15849): (11560, None, "Place a Ghost Magnet between the Dead Goliaths and loot the approaching ghosts"),
    (8315, 20465): (14862, None, "Draw the Glyphs of Calling at the Bones of Grakkarond and defeat the overlords and emissary"),
    (8729, 21137): (15571, 180669, "Use the Arcanite Buoy at the Swirling Maelstrom and loot Maws for the shard"),
    (96222, 6077): (5402, 138497, "Fit the War Horn Mouthpiece, blow the horn, then defeat the waves and Khan Hratha"),
    (5381, 13542): (11876, 176581, "Use the Demon Pick on the Hand of Iruxos Crystal and loot the Demon Box from the spirit"),
    (7840, 19034): (14748, 179910, "Open Lard's Picnic Basket, defeat the Vilebranch Kidnappers and loot Lard's Lunch"),
}
# VMaNGOS npc_the_scourge_cauldronAI checks the incomplete quest and the
# cauldron's area before creating its lord. Each faction approaches the same site.
for left, right, item, npc, name, cauldron in (
    (5216, 5229, 13194, 11075, "Bilemaw", 176361),
    (5219, 5231, 13195, 11077, "Malvinious", 177289),
    (5222, 5233, 13197, 11076, "Razarch", 176393),
    (5225, 5235, 13196, 11078, "Soulwrath", 176392),
):
    for quest_id in (left, right):
        ENCOUNTERS[quest_id, item] = (npc, cauldron, f"Approach the cauldron, defeat Cauldron Lord {name} and loot the key")
for qid in (735, 736):
    # The two quest notes (page_text 373 and 377) and Forever extra_objectives
    # agree on the Seaworn Altar and the Enchanted Sea Kelp.
    ENCOUNTERS[qid, 4641] = (2937, 2871, "Place Enchanted Sea Kelp on the Seaworn Altar and take Dagun's hand")

ISSUED_TOOLS = {611: 4027, 656: 4472, 881: 10327, 2937: 9323, 3628: 10757, 91500: 249390,
                4507: 11833, 5088: 12785, 5381: 14523, 6027: 15766, 6134: 15848, 8315: 20464, 8729: 21136}


def ravasaur_nests(quest, area_triggers, bounds):
    # These five at_scent_larkorwi triggers also match play-tested nests in
    # Questie issue 1942. Point at the active trigger, not the looted corpse.
    pins = []
    for trigger in (1734, 1735, 1736, 1737, 1740):
        north, west, map_id = area_triggers[trigger]
        if map_id != bounds["map"]:
            raise ValueError(f"Unexpected map for ravasaur nest {trigger}")
        pins.append({"zone": 490, "area": 490,
                     "x": round(100 * (bounds["maxY"] - west) / (bounds["maxY"] - bounds["minY"]), 2),
                     "y": round(100 * (bounds["maxX"] - north) / (bounds["maxX"] - bounds["minX"]), 2),
                     "source": "fight", "sourceId": 9683, "chance": 1})
    glands = next(o for o in quest["objectives"] if o["target"] == 11509)
    glands.update(itemAction="Approach ravasaur nests and loot the mates' glands",
                  instruction="Step onto a clutch of eggs to draw out a Lar'korwi Mate. Kill it and loot its gland. Visit another nest for the second gland.",
                  locations=pins)


def apply(quest, row, spawns):
    qid = quest["id"]
    if qid == 92707:
        # The mapped Goliath is a kill site. The verified approach is the
        # cave mouth; the player reports locate the gong inside by landmarks.
        # https://www.wowhead.com/forever/item=216483/witherbark-mallet#comments
        # https://www.wowhead.com/forever/quest=92707/the-giant-in-the-den#comments
        entrance = {"zone": 45, "area": 45, "x": 68, "y": 74}
        instruction = ("Enter the cave behind Witherbark Village. Take the middle path at the first camp "
                       "to the southeastern chamber (about 69, 81). Use the Witherbark Mallet at the gong. "
                       "Defeat the Witherbark Goliath and "
                       "two Witherbark Champions, then loot Goliath's Wristguards from the Goliath.")
        quest["starterEncounter"] = {"toolItem": 216483, "npc": 218032, "adds": [{"id": 218029, "count": 2}],
                                     "location": entrance, "instruction": instruction}
        wristguards = next(o for o in quest["objectives"] if o["target"] == 253711)
        wristguards.update(instruction=instruction, locations=[{**entrance, "source": "fight", "sourceId": 218032}])
    if qid == 5721:
        # VMaNGOS spell 18987 requires focus 944. The Forever focus is in
        # the Eastern Plaguelands town square. Joseph gives credit by gossip.
        if row["source_item_id"] != 15209:
            raise ValueError("Recheck the Relic Bundle for the Battle of Darrowshire")
        quest["itemOnAccept"] = 15209
        spirit = next(o for o in quest["objectives"] if o["target"] == 10936)
        spirit.update(type="use", requiredTool=15209, groupRecommended=True, eventCombatLevel=60,
                      locations=[p for p in spawns["object", 177528] if p["zone"] == 139],
                      actionTitle="Place the Relic Bundle at Darrowshire town square",
                      instruction="Protect Davil Lightfire until Horgus falls, then protect Captain Redpath. "
                                  "Defeat Redpath the Corrupted and speak with Joseph Redpath's spirit.")
        if not spirit["locations"]:
            raise ValueError("Missing Forever Darrowshire town square for quest 5721")
    # Both Riverglades hunters make the call from the beak the player
    # brings after identifying the Picked Carcass. ForeverDB recorded the
    # consecutive offers at Cornelius and Neza.
    # https://foreverdb.net/quest/95986-king-of-the-wild-plains
    previous = {95984: 95983, 95986: 95984, 96104: 96103, 96105: 96104}.get(qid)
    if previous and previous not in quest["preAll"]:
        quest["preAll"].append(previous)
    if qid in (79366, 96135, 95986, 96105):
        if qid in (95986, 96105):
            npc, tool, loot = 263315, 271779, 281052
            # Recorded whistle cast, distinct from the position of the looted corpse.
            # https://efficient.games/wowf/quests/id95986
            pin = {"zone": 16591, "area": 16591, "x": 59.6, "y": 53.4}
            title = "Use the Tallstrider Call and take Ombassa's hide"
            instruction = "Blow the call on top of the lions' hill in Riverglades, defeat Ombassa and take its hide."
        else:
            npc, tool, loot = 216474, 268582, 212792
            # Horde and Alliance versions use the same rune and final elemental.
            # https://efficient.games/wowf/quests/id79366 (item-use coordinates)
            # https://www.wowhead.com/forever/quest=79366/heed-my-call#comments
            pin = {"zone": 400, "area": 400, "x": 36.6, "y": 39.0}
            title = "Use the Corrupted Totems and collect the Eye of the Tempest"
            instruction = "Activate the blue rune at the steam pools with the totems. Defeat the elemental waves, then loot the Ravaging Tempest."
        if row["source_item_id"] != tool:
            raise ValueError(f"Quest {qid} no longer supplies the expected summoning tool")
        objective = next(o for o in quest["objectives"] if o["target"] == loot)
        objective.update(requiredTool=tool, itemAction=title, instruction=instruction,
                         locations=[{**pin, "source": "fight", "sourceId": npc}])
        quest["itemOnAccept"] = tool
    if qid == 97245:
        # The quest text and extra_objectives both identify Kuramaa's Stump.
        objective = next(o for o in quest["objectives"] if o["target"] == 277269)
        objective.update(itemAction="Knock on Kuramaa's Stump and recover the mask",
                         instruction="Knock on the stump near the highlands Anchor Pylon. Fight Kuramaa with fire and take the mask.",
                         locations=[{**p, "source": "fight", "sourceId": 268605} for p in spawns["object", 660848]])
    if qid == 94897:
        objective = next(o for o in quest["objectives"] if o["target"] == 266434)
        objective.update(itemAction="Retrieve the heirloom from Resaan's body",
                         instruction="Find Resaan's body in the Ruins of Ban'aethal and choose Retrieve the heirloom.",
                         locations=[{**p, "source": "interact", "sourceId": 259013} for p in spawns["npc", 259013]])
    for o in quest["objectives"]:
        for token, (members, stones, gear, stone, attire) in zip((20513, 20514, 20515), COUNCIL, strict=True):
            named = o["type"] == "creature" and o["target"] in CALLING_ITEMS and o["target"] in members
            if not named and (o["type"] != "item" or o["target"] != token):
                continue
            sites = [p for obj in stones for p in spawns[("object", obj)]]
            if not sites:
                raise ValueError(f"No {stone} mapped for quest {qid}")
            o["summonReagents"] = list(gear)
            quest["orderedObjectives"] = True
            if named:
                # Each Tactical Task Briefing is also surrendered with the kill.
                quest["itemOnAccept"] = quest["requiredParcel"] = quest["sourceItem"]
                calling, name = CALLING_ITEMS[o["target"]]
                o["summonReagents"].append(calling)
                o.update(actionTitle=f"Summon and defeat {o['name']} at a {stone}", locations=sites,
                         instruction=f"Equip the {attire}. With {name} in your bags, choose {o['name']} at the stone. The summoning items are consumed.")
            else:
                # All four possible summons drop one rank-specific token in
                # creature_loot_template. Use a stone marker, keeping every
                # eligible opponent for the combat gate.
                o.update(itemAction=f"Summon at a {stone} and collect {o['name']}",
                         instruction=f"Equip the {attire}. Activate the stone and loot the elemental. Each summon consumes one set.",
                         locations=[{**p, "source": "fight", "sourceId": npc, "chance": 1} for p in sites for npc in members])
    if qid in (6804, 7003, 7725):
        objective = quest["objectives"][0]
        tool, action, originals = (
            (17310, "Use the Aspect of Neptulon on a plagued elemental and loot its discordant form", (8519, 8520, 8521, 8522))
            if qid == 6804 else
            (18904, "Use Zorbin's Ultra-Shrinker on a shore giant and loot the residue", ()))
        if row["source_item_id"] != tool:
            raise ValueError(f"Missing transformation tool for quest {qid}")
        quest["itemOnAccept"] = objective["requiredTool"] = tool
        if qid == 6804:
            quest["requiredParcel"] = tool  # The Aspect is returned with the bracers.
        objective["itemAction"] = action
        if originals:
            objective["locations"] = [{**p, "source": "fight", "sourceId": 13279, "chance": 1}
                                      for npc in originals for p in spawns[("npc", npc)]]
    if qid == 2882:
        key = next(o for o in quest["objectives"] if o["target"] == 9275)
        key.update(itemAction="Dig at the Inconspicuous Landmark and take Cuergo's Key from the pirates",
                   instruction="Find the mast and bones on Land's End Beach. Use the landmark, defeat the treasure hunters, then open the chest.",
                   locations=[{**p, "source": "npc", "sourceId": pirate, "chance": 1}
                              for p in spawns[("object", 142189)] for pirate in (7899, 7901, 7902)])
    if qid in (4971, 7640):
        npc, tool, anchor, title = {
            4971: (10717, 12627, 175795, "Use the Temporal Displacer at a glowing Andorhal silo and defeat the parasites"),
            7640: (14564, 18752, 179747, "Use the Exorcism Censer at Terrordale's green auras and defeat the spirits"),
        }[qid]
        hunt = next(o for o in quest["objectives"] if o["target"] == npc)
        hunt.update(actionTitle=title, requiredTool=tool, locations=spawns[("object", anchor)])
        if row["source_item_id"] != tool:
            raise ValueError(f"Missing summoning tool for quest {qid}")
        quest["itemOnAccept"] = tool
        quest["orderedObjectives"] = True
    if qid == 9085:
        hunt = next(o for o in quest["objectives"] if o["target"] == 16143)
        # The invasion changes zones independently of the character's quest
        # log. Only recorded objective completion establishes this kill.
        hunt["manualAction"] = ("During an active Scourge Invasion, kill the defenders until the Necrotic Shard is damaged. "
                                "Spend 8 Necrotic Runes at a summoning circle to challenge a cultist, then kill the Shadow of Doom.")
        quest["liveTurnIn"] = hunt["manualAction"] + " Return to Commander Thomas Helleran at Light's Hope Chapel."
    if qid == 9364:
        clones = next(o for o in quest["objectives"] if o["target"] == 16479)
        clones["instruction"] = ("With the Prismatic Shell in your bags, cast Polymorph on a Spitelash naga in Azshara. "
                                 "Wait for the sheep to split, then kill the fleeing clones. Repeat until you have killed 50.")
    if qid == 434:
        # Forever extra.trigger_end is the observation spot. The conversation
        # must finish before either NPC is attacked.
        wait = next(o for o in quest["objectives"] if o["type"] == "trigger")
        wait.update(actionTitle="Overhear Lescovar and Marzon in the garden",
                    instruction="Stay in the garden while Spybot works. Wait for the guards to leave and the conversation to finish.",
                    locations=[{"zone": 1519, "area": 1519, "x": 72.8, "y": 35.61}])
        quest["objectives"].sort(key=lambda obj: obj is not wait)
        quest["orderedObjectives"] = True
    if qid == 5056:
        hunt = next(o for o in quest["objectives"] if o["target"] == 10737)
        hunt.update(exchangeInput={"id": 12733, "perItem": 1},
                    actionTitle="Place the Sacred Frostsaber Meat on the stone and defeat Shy-Rotam",
                    instruction="At Frostsaber Rock use the meat on the Stone of Shy-Rotam. Be ready for Sian-Rotam to join her.",
                    locations=spawns[("object", 177684)])
        quest["orderedObjectives"] = True
    if qid == 5581:
        portal = next(o for o in quest["objectives"] if o["target"] == 11937)
        portal.update(actionTitle="Banish a Demon Portal with the Hand of Iruxos",
                      instruction="Activate six separate portals in Mannoroc Coven. Defeat the guardian that appears at each.",
                      requiredTool=14547, locations=[p for oid in (177243, 177365, 177366, 177367, 177368, 177369, 177397, 177398, 177399, 177400)
                                                     for p in spawns[("object", oid)]])
        quest["itemOnAccept"] = 14547
        quest["orderedObjectives"] = True
    if qid == 6148:
        quest["start"]["instruction"] = "Accept when ready to intercept Demetria's procession on the road out of Tyr's Hand."
        hunt = next(o for o in quest["objectives"] if o["target"] == 12339)
        hunt["instruction"] = "Follow the road north from Tyr's Hand and intercept Demetria with her escort."
        quest["orderedObjectives"] = True
    # CMaNGOS loot condition 1336 and VMaNGOS condition 75 both check for
    # the rewarded diary before the Wandering Skeleton drops the outhouse key.
    if qid == 5058:
        quest["end"].update(actionTitle="Read Mrs. Dalson's Diary", instruction="Read the diary on the barn floor at Dalson's Tears and finish its dialogue.")
    if qid == 5059:
        quest["summonsLootFor"] = 5060
        if 5058 not in quest["preAll"]:
            quest["preAll"].append(5058)
        quest["end"].update(actionTitle="Unlock the Outhouse", instruction="Use the Dalson Outhouse Key behind the barn to release Farmer Dalson.")
    if qid == 5060:
        quest["end"].update(actionTitle="Open the Locked Cabinet", instruction="Use the Dalson Cabinet Key upstairs in the farmhouse at Dalson's Tears.")
    if qid == 96222:
        # Keep the Forever quest's original log indices and collect the mouthpiece first.
        quest["objectives"].sort(key=lambda obj: obj["target"] != 6074)
        quest["orderedObjectives"] = True
    if qid == 4022:
        # 3481 rewards the Hoard; item_loot_template 10569 contains 10575.
        # Cyrus's separate duel is only for the mutually exclusive quest 4023.
        for o in quest["objectives"]:
            if o["target"] == 10575:
                o.update(itemAction="Open the Hoard of the Black Dragonflight for the molt",
                         bagContainer=10569, requiredTool=10569, locations=[])
            elif o["target"] == 9459:
                o.update(type="talk", actionTitle="Show the Black Dragonflight Molt to Cyrus Therepentous")
        quest["orderedObjectives"] = True
    for o in quest["objectives"]:
        encounter = ENCOUNTERS.get((qid, o["target"]))
        if o["type"] != "item" or not encounter:
            continue
        npc, anchor, action = encounter
        original = [p for p in o["locations"] if p.get("sourceId") == npc]
        if qid == 2381:
            # The chest's recorded sea-level Z snaps to a sealed terrain layer.
            # Both Polly forms are independently mapped in the same ship's hold.
            points = spawns[("npc", npc)]
        elif qid == 6134:
            # Forever's extra_objectives maps the placement between the two
            # skeletons. The ghost's sighting is down the valley from it.
            points = [{"zone": 405, "area": 405, "x": 63.71, "y": 91.9}]
        elif qid == 91500:
            points = spawns[("npc", 247449)]  # Sin'dorei Tome of Summoning
        elif anchor:
            points = spawns.get(("object", anchor), [])
        elif qid == 8315:
            # The Forever extra_objectives glyph site; the emissary appears away from it.
            points = [{"zone": 1377, "area": 1377, "x": 47.5, "y": 54.5}]
        else:
            points = original
        if not points:
            raise ValueError(f"Missing summon location for quest {qid}, item {o['target']}")
        # Krom'zar creates a guaranteed loot object on death, Polly is weakened
        # by spell 9998 before the kill. Their encounter loot is one per event.
        chance = original[0].get("chance", 1) if original and qid not in (4021, 2381) else 1
        o["locations"] = [{**p, "source": "npc", "sourceId": npc, "chance": chance} for p in points]
        if action:
            o["itemAction"] = action
        if qid in ISSUED_TOOLS:
            tool = ISSUED_TOOLS[qid]
            if row["source_item_id"] != tool:
                raise ValueError(f"Quest {qid} no longer supplies the expected tool {tool}")
            quest["itemOnAccept"] = o["requiredTool"] = tool
            if qid == 6134:
                quest["requiredParcel"] = tool  # Hornizz wants the crate back.
        if qid in (735, 736):
            o["exchangeInput"] = {"id": 4639, "perItem": 1}
        elif qid == 2381:
            quest["start"]["instruction"] = "Get Thieves' Tools and an E.C.A.C. from Wrenix's Gizmotronic Apparatus before boarding the ship."
            o.update(requiredTool=7970, toolPickup=[{**p, "source": "interact", "sourceId": 7166}
                                                    for p in spawns[("npc", 7166)]],
                     instruction="Pick the lock on The Jewel of the Southsea in the hold. Use the E.C.A.C. on the hostile parrot before fighting.")
        elif qid == 5060:
            # 5059 is repeatable. A previous completion does not keep Farmer
            # Dalson spawned. A fresh outhouse key guarantees access again.
            o["exchangeInput"] = {"id": 12738, "perItem": 1, "locations": [
                {**p, "source": "npc", "sourceId": 10816} for p in spawns[("npc", 10816)]
            ], "instruction": "If Farmer Dalson is already outside, skip this spare key. Otherwise loot the Wandering Skeleton to reopen the outhouse."}
            o["instruction"] = "Fight Farmer Dalson as he comes out behind the barn. If he has gone, use an outhouse key to release him again."
        elif qid == 96222:
            o["instruction"] = "If the horn consumes the mouthpiece and the quest still asks for one, recover another from the Maraudine."
        elif qid == 4292:
            o["instruction"] = "Open Torwa's Pouch for both bait items. Use the Preserved Threshadon Meat first and the Preserved Pheromone Mixture second."
