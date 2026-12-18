"""Forever quest instructions that locate a specific action inside an instance.

Evidence: https://nether.wowhead.com/forever/tooltip/quest/<quest ID>.
The area identifies the instance. No indoor coordinates are inferred.
"""

# These Forever dungeon enemies either have no position or project the instance
# onto Alterac's outdoor map. The quest log and encounter journal place them
# inside the City of Dalaran. Keep actual floor records if the input adds them.
# https://www.wowhead.com/forever/dungeon-journal/city-of-dalaran
DALARAN_RESIDENTS = {246016, 246017, 246020, 246600, 246664, 247001, 247003, 247126}

# Outdoor quest contacts with required work in a specific instance. Membership
# leaves the outdoor pickup and hand-in intact, including a carried quest item.
# IDs have matching Forever quest/item tooltips and the Classic quest text or
# encounter source. A marketable material alone does not establish membership.
OUTDOOR_DUNGEON_QUESTS = {
    719: {1740},  # Small Soran'ruk fragments in Blackfathom Deeps.
    209: {1654, 1740, 95036},  # Jordan's hammer, the large Soran'ruk fragment and Trevan's ingot.
    1581: {1654, 95036},  # Whitestone Oak Lumber from Goblin Woodcarvers.
    491: {1701, 1838, 79360, 96264},  # Roogug's vial and Charlga's note.
    796: {1951},  # Rituals of Power, in the Monastery library.
    1337: {1956},  # Obsidian Sentinel's power source.
    1477: {4143, 4146, 8232, 8236, 8253, 8257, 8413, 8418, 8422, 8425, 9053},
    1583: {5124, 5306, 6821},  # Unfired gauntlets, Vosh'gajin and Pyroguard Emberseer.
    2017: {5305, 5307, 7642},  # The two swordsmiths and Stratholme Holy Water.
    2057: {8258},  # Death Knight Darkreaver in the Great Ossuary.
    2557: {7581, 7631},  # Whole Dire Maul includes Warpwood Quarter and the Dreadsteed ritual.
    10023: {7631},  # The west wing continues to Immol'thar's Prison (10025).
    10027: {7581},
    2717: {6822, 6824},  # Duke Hydraxis's kills and four boss hands.
}

# These item/source combinations have documented loot inside the instance.
# Some source IDs also occur outside. Preserve those independent sightings.
INSTANCE_LOOT = {
    (251961, "npc", 246020): 16544, (275997, "npc", 246017): 16544, (275997, "npc", 246664): 16544,
    (270180, "npc", 260808): 16732,
    (274289, "object", 652227): 16919, (274289, "object", 652228): 16919,
}


def loot_locations(item, source, locations, entrances):
    key = (item, source["type"], source["id"])
    area = INSTANCE_LOOT.get(key)
    if area is None or area not in entrances or any(p["area"] == area for p in locations):
        return locations
    return [*locations, {**entrances[area], "instanceEntrance": True}]


def correct_dalaran_spawns(npcs, spawns):
    for npc in DALARAN_RESIDENTS:
        if npc not in npcs:
            continue
        if npcs[npc]["zone_id"] in (None, 36):
            npcs[npc]["zone_id"] = 16544
        key = ("npc", npc)
        spawns[key] = [p for p in spawns.get(key, []) if p["area"] != 36]


STEPS = {
    # quest ID, objective index: instance area, directions
    (1654, 1): (1581, "Loot Whitestone Oak Lumber from a Goblin Woodcarver inside the Deadmines."),
    (1654, 3): (209, "Pick up Jordan's Smithing Hammer in the stables inside Shadowfang Keep."),
    (95036, 2): (1581, "Keep Trevan's notes in your bags and loot Whitestone Oak Lumber from a Goblin Woodcarver in the Deadmines."),
    (95036, 3): (209, "Take an Enchanted Silver Ingot from the table beside Archmage Arugal in Shadowfang Keep."),
    (1740, 1): (719, "Loot three Soran'ruk Fragments from Twilight Acolytes inside Blackfathom Deeps."),
    (1740, 2): (209, "Loot a Large Soran'ruk Fragment from a Shadowfang Darksoul inside Shadowfang Keep."),
    (1144, 1): (491, "Escort Willix from his cage to the Razorfen Kraul exit."),
    (2240, 1): (1337, "Read Baelog's Journal and explore the hidden chamber in Uldaman."),
    (2904, 1): (721, "Escort Kernobee to the Clockwerk Run exit in Gnomeregan."),
    (2936, 1): (1176, "Read the Tablet of Theka in Zul'Farrak."),
    (3525, 1): (722, "Escort Belnistrasz to the idol and protect him through the ritual."),
    (4282, 1): (1584, "Recover General Angerforge's copy of Marshal Windsor's Lost Information in Blackrock Depths."),
    (4282, 2): (1584, "Recover Golem Lord Argelmach's copy of Marshal Windsor's Lost Information in Blackrock Depths."),
    (4729, 1): (1583, "Use the cage on a Bloodaxe Worg Pup inside Blackrock Spire."),
    (4771, 2): (2057, "Place Dawn's Gambit in the Viewing Room in Scholomance."),
    (5124, 1): (1583, "Loot the Unfired Plate Gauntlets beside the Human Remains in the lava beneath the bridge in Lower Blackrock Spire."),
    (5282, 1): (2017, "Use Egan's Blaster on spectral citizens, then on each freed soul in Stratholme."),
    (5384, 1): (2057, "Place the Blood of Innocents in the porch brazier and defeat Kirtonos."),
    (7029, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7041, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7046, 1): (2100, "Assist Celebras the Redeemed through the ritual, then speak with him."),
    (7067, 1): (2100, "Read the Pariah's Instructions and obtain the Amulet of Union in Maraudon."),
    (7509, 1): (2159, "Temper the blade in Onyxia's breath, then drive it into her corpse."),
    (7631, 1): (10025, "In Dire Maul West, clear the five pylons and defeat Immol'thar. Open J'eevee's Jar in his prison. "
                "Use the Black Lodestone and Soul Shards to restore the ritual objects. When the circle is complete, "
                "use the Xorothian Glyphs and defeat the Dreadsteed. A warlock in your party can supply the ritual tools."),
    (7647, 1): (2057, "Use the Divination Scryer in the Great Ossuary and defeat the spirits and Darkreaver to reclaim the charger's soul."),
    (8945, 1): (2017, "Rescue Ysida Harmon from Baron Rivendare in Stratholme."),
    (92401, 1): (16611, "Investigate Edward Heartweaver's disappearance inside the Ruins of Lordaeron."),
    (92456, 1): (16544, "Gather a Fel Infused Blossom inside the City of Dalaran."),
    (92457, 1): (16544, "Defeat Seeking Remnants inside the City of Dalaran."),
    (92457, 2): (16544, "Defeat Saturated Remnants inside the City of Dalaran."),
    (92457, 3): (16544, "Defeat Mana Echoes inside the City of Dalaran."),
    (92458, 1): (16544, "Defeat Shade of the Archmage in the City of Dalaran and loot the Arcane Mote."),
    (92489, 1): (16544, "Defeat Arcanic Enigma inside the City of Dalaran."),
    (92753, 1): (1581, "Plant the supplied explosives near the hidden forge inside the Deadmines."),
    (95646, 1): (16732, "Defeat Highland Horror inside Excavation Site: Wetlands and loot the Horrible Rootcore."),
    (96403, 1): (16919, "Gather eight Dwarven Heirlooms inside the Hall of Thanes."),
    (96800, 1): (796, "Retrieve The Lost Magic of the Runemasters inside the Scarlet Monastery."),
    (96984, 1): (16544, "Defeat Shade of the Archmage in the City of Dalaran and loot the Arcane Mote."),
    (96986, 1): (16544, "Defeat Atrexis the Grave Knight inside the City of Dalaran."),
    (96988, 1): (16544, "Loot Cracked Sentry Cores from Fragmented Sentries and Unstable Sentinels inside the City of Dalaran."),
    (97196, 1): (722, "Recover the Coldbringer's Eye inside Razorfen Downs."),
}

# Forever quest-query packets give these Blackrock Spire / Dire Maul quests
# twice the unmultiplied difficulty-table reward present in the merged DB.
# 5103: 70938, 70959, 71037, 71091, 71139. The three librams: 71037, 71091, 71139.
PACKET_REWARD_DIFFICULTY = {5103: 5, 7483: 2, 7484: 2, 7485: 2}


def packet_reward(quest_id, level, xp, observed, table):
    difficulty = PACKET_REWARD_DIFFICULTY.get(quest_id)
    if difficulty is not None and level == 60 and not observed and table and xp == table[difficulty]:
        return int(table[difficulty] * 2)
    return xp


# These repeatable rewards use a unique book and three other physical
# materials. Preserve the ordinary first run and add a stocked library visit
# only after a recorded prior hand-in.
LIBRARY_BOOKS = {7483: 18332, 7484: 18333, 7485: 18334}
LIBRARY_DIRECTIONS = ("Meet Lorekeeper Lydros in the Athenaeum. The library is accessible from Dire Maul North or West. "
                      "Bring the Crescent Key or a party member who can unlock the doors.")


def apply(quest):
    if quest["id"] in LIBRARY_BOOKS:
        for contact in (quest.get("start"), quest.get("end")):
            if contact and contact["id"] == 14368:
                contact["instruction"] = LIBRARY_DIRECTIONS
    # Independent, unconditional object 176089 is beside the quest giver on map
    # 229. Quest 5103 can still be turned in without it; 5124 consumes it.
    if quest["id"] == 5103 and (quest.get("start") or {}).get("id") == 176090:
        quest["start"]["adjacentLoot"] = {
            "item": 12812,
            "instruction": "Loot the Unfired Plate Gauntlets from the lava beside the Human Remains. Keep them for Malyfous Darkhammer in Everlook.",
        }
    for objective in quest["objectives"]:
        key = (quest["id"], objective["i"])
        if key == (7631, 1):
            # The book supplied in the 71139 quest packet describes this reusable kit.
            # A party can share it, but only personal purchases or actual kill credit can be confirmed.
            # https://www.wowhead.com/forever/item=18818/morzuls-instructions
            # Build 71139 ItemSparse.BuyPrice, one per purchase and no price hotfix.
            # VMaNGOS npc_vendor.condition_id 7631 opens once quest 7631 is active or rewarded.
            quest["dungeonVendorKit"] = {"vendor": 14437, "items": [18663, 18629, 18670]}
            quest["itemOnAccept"] = 18818
            if quest.get("end"):
                quest["end"]["instruction"] = "Speak to the Dreadsteed Spirit at the ritual circle before it disappears. If it has gone, your group must summon the Dreadsteed again."
        if key in STEPS:
            area, directions = STEPS[key]
            objective["instanceArea"] = area
            objective["instruction"] = directions
            if quest["id"] in (95646, 96403):
                objective["locations"] = [p for p in objective["locations"] if p["area"] == area]
            if key in ((5282, 1), (8945, 1), (92753, 1)):
                objective["type"] = "trigger"
