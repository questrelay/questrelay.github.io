"""Quest-bound item acquisition, reviewed against docs/wowhead-loot-check.csv.

The client tracks the resulting item. These entries describe the action that
produces it, and are deliberately scoped to the individual quest.
"""
from itertools import zip_longest


# Source modes distinguish defeated enemies from living contacts and objects.
# "fight" also covers weakening a living enemy: screen its level, without
# predicting a kill or awarding kill XP.
ACTIONS = {
    (95036, 267454): ("Ask Trevan Rol for his weapon notes", "Speak to Trevan beside Lumina and keep the notes in your bags while collecting the materials.", "interact", (248840,)),
    (92683, 253595): ("Swat Flutterflies and collect their dust", "Use Aamelia's Flutterfly Swatter on a living Flutterfly near the orchard. Pick up the pile of dust it shakes onto the ground. Some Flutterflies fight back.", "fight", (251622,)),
    (78270, 210187): ("Pickpocket a Venture Co. Logger", "At Windshear Crag, take a Venture Co. Work Order with Pick Pocket, then exchange it with Veenix for the Breaching Charge.", "interact", (3989,)),
    (592, 3913): ("Use the Soul Gem on Yenniku", "At the Ruins of Aboraz, speak with Yenniku while the Soul Gem has him stunned to receive the filled gem.", "interact", (2530,)),
    (1435, 6435): ("Drain a weakened Burning Blade member with the Burning Gem", "Activate the Burning Gem just before the enemy dies and keep draining it through death.", "npc", (4663, 4664, 4665, 4666, 4667, 4668, 4705, 13019)),
    (2206, 7675): ("Pickpocket the Defias Dockmaster", "At Jerod's Landing, use Stealth and Pick Pocket for the Defias Shipping Schedule.", "interact", (6846,)),
    (2242, 7737): ("Pickpocket Sethir the Ancient", "Use Stealth and Pick Pocket on Sethir, on a branch by the Oracle Glade.", "interact", (6909,)),
    (2926, 9284): ("Use the Empty Leaden Collection Phial on an irradiated trogg", "Target an Irradiated Invader or Irradiated Pillager and use the phial while it is alive.", "fight", (6213, 6329)),
    (2944, 9330): ("Photograph Gammerita with the Super Snapper FX", "Target Gammerita on the Hinterlands coast and use the camera.", "interact", (7977,)),
    (2962, 9365): ("Use the Heavy Leaden Collection Phial on a radioactive slime", "In Gnomeregan, sample Irradiated Slimes, Corrosive Lurkers or Irradiated Horrors until the phial holds high-potency fallout.", "fight", (6218, 6219, 6220)),
    (4005, 11522): ("Summon Aquementas with the Book of Aquor", "Open Eridan's Supplies and take the book, Silvery Claws and Irontree Heart to the stone circle in Lost Rigger Cove. Read the book there to have Aquementas transform the materials.", "interact", (9453,)),
    (4024, 11230): ("Use the Altered Black Dragonflight Molt on Bael'Gar's corpse", "Defeat Bael'Gar inside Blackrock Depths, then use the molt on his remains.", "npc", (9016,)),
    (4512, 11947): ("Fill Cursed Ooze Jars from fallen Cursed Oozes", "Open the Package of Empty Ooze Containers. Use an Empty Cursed Ooze Jar on each slain Cursed Ooze in Felwood.", "npc", (7086,)),
    (4512, 11949): ("Fill Tainted Ooze Jars from fallen Tainted Oozes", "Open the Package of Empty Ooze Containers. Use an Empty Tainted Ooze Jar on each slain Tainted Ooze in Felwood.", "npc", (7092,)),
    (4513, 11954): ("Fill Pure Sample Jars from fallen Un'Goro oozes", "Open the Bag of Empty Ooze Containers. Use an Empty Pure Sample Jar on slain Muculent, Primal or Glutinous Oozes.", "npc", (6556, 6557, 6559)),
    # https://www.wowhead.com/forever/spell=1120/drain-soul. Prefer the same
    # Burning Exiles needed for coals, with ordinary alternatives if grey.
    (4784, 6265): ("Finish a non-grey enemy with Drain Soul", "Use Drain Soul to deliver the killing blow and create a Soul Shard. Any non-grey enemy works.", "npc", (2760, 1108, 1561, 6507, 8602)),
    (4962, 12648): ("Drain a dying felhound with the Felhas Ruby", "Weaken a Mana Eater or Mage Hunter in Desolace. Start channeling the Felhas Ruby before it dies to capture its spirit.", "npc", (4678, 4681)),
    (4963, 12649): ("Drain a dying Lesser Infernal with the Infus Emerald", "Weaken a Lesser Infernal in Desolace. Channel the Infus Emerald as it dies to capture its spirit.", "npc", (4676,)),
    (5127, 12847): ("Use the Blood Stained Pike on Goraluk Anvilcrack's corpse", "Kill Goraluk Anvilcrack in Upper Blackrock Spire, then use the pike on his remains.", "npc", (10899,)),
    (5386, 13546): ("Trade Shellfish to Jinar'Zillen for Bloodbelly Fish", "At Shadowprey Village, turn in Fish in a Bucket once per fish. Each exchange costs five Shellfish.", "interact", (11317,)),
    (6142, 15924): ("Open Soft-shelled Clams for their meat", "Gather Soft-shelled Clams along the Desolace coast and open them for the meat.", "object", (177784,)),
    (6621, 16976): ("Defend Karang's Banner and defeat Chief Murgut", "Place Karang's Banner on the Foulweald Totem Mound. Defend it from the furbolgs, then defeat Chief Murgut for his totem.", "npc", (12918,)),
}
for quest in (2203, 2501):
    ACTIONS[quest, 7867] = ("Fill the thaumaturgy vessels from Scorched Guardians", "Open the Thaumaturgy Vessel Lockbox, use an empty vessel on a living Scorched Guardian and finish channeling.", "fight", (2726,))
for quest, item, name, ids in (
    (3123, 9594, "Wildkin", (2927, 2928, 2929)),
    (3124, 9595, "Frayfeather Hippogryphs", (5300, 5304, 5305, 5306)),
    (3125, 9596, "Sprite Darters or Sprite Dragons", (5276, 5278)),
    (3126, 9593, "Wandering Forest Walkers", (7584,)),
    (3127, 9597, "Land Walkers or Cliff Giants", (5357, 5358)),
):
    ACTIONS[quest, item] = (f"Use the Muisek Vessel on fallen {name}", f"Kill {name} and use the quest's Muisek Vessel on each corpse.", "npc", ids)
for quest, item, npc, name, place in (
    (8534, 21158, 15610, "Cenarion Scout Azenel", "inside Hive'Zora"),
    (8738, 21160, 15609, "Cenarion Scout Landion", "inside Hive'Regal"),
    (8739, 21161, 15611, "Cenarion Scout Jalia", "inside Hive'Ashi"),
    (99141, 286200, 1496, "Deathguard Dillinger", "near Brill"),
    (99141, 286201, 251001, "Deathguard Kristof", "near Brill"),
    (99141, 286202, 10666, "Gordo", "near Brill"),
):
    ACTIONS[quest, item] = (f"Request the report from {name}", f"Speak with {name} {place} to receive the report.", "interact", (npc,))

# These items are guaranteed supplier-quest rewards. The existing inventory
# ledger credits them on the supplier's actual turn-in (or from synced bags).
SUPPLIER_QUESTS = {
    (812, 4904): (813, "Complete Finding the Antidote for Kor'ghan in Orgrimmar."),
    (1654, 6993): (1655, "Complete Bailor's Ore Shipment for Bailor Stonehand in Loch Modan."),
    (1654, 7083): (1442, "Complete Seeking the Kor Gem for Thundris Windweaver in Darkshore."),
    (95036, 272448): (95042, "Complete Seeking the Kor Gem for Ulric Frostveil on the Zoram Strand in Ashenvale."),
    (3909, 11243): (4041, "Trade Evoroot to Gregan Brewspewer in Feralas for the Videre Elixir."),
    (4784, 12293): (4785, "Complete Fine Gold Thread with Xizk Goodstitch in Booty Bay."),
    (6571, 16742): (6581, "Deliver a Deadly Blunderbuss to Pixel at Splintertree Post for the Warsong Saw Blades."),
}


def apply_item_action(quest, objective, spawns, entrances, raw_locations):
    if objective["type"] != "item":
        return
    key = quest, objective["target"]
    if quest == 3845 and objective["target"] in (11104, 11105, 11106):
        objective.update(itemAction="Open A Small Pack in your bags", bagContainer=11107,
                         instruction="Open the pack from the wreckage to recover the Large Compass, Curled Map Parchment and Lion-headed Key.",
                         locations=[])
        return
    if quest in (98216, 98310) and objective["target"] in (279993, 280395, 280396, 280397, 280398):
        # Keep the verified loot yield and source alternatives supplied by the loot audit.
        objective["instruction"] = "Use the Goaz Stone near the target before fighting it."
        return
    if key in SUPPLIER_QUESTS:
        supplier, instruction = SUPPLIER_QUESTS[key]
        objective.update(itemAction=instruction.rstrip("."), instruction=instruction, supplierQuest=supplier, locations=[])
        return
    if key == (4041, 11242):
        objective["instruction"] = "Buy Bait from Gregan Brewspewer before leaving him. Place it near Miblon Snarltooth and gather the Evoroot from the enclosure."
        return
    if key == (65610, 190232):
        # The quest comments name the successful kill. A separate ForeverDB
        # companion recording locates that same objective and mob at the lake.
        # https://www.wowhead.com/forever/quest=65610/wish-you-were-here#comments
        # https://foreverdb.net/quest/65610-wish-you-were-here
        objective.update(itemAction="Collect the Withered Scarf from Shadethicket Stone Movers",
                         instruction="Kill Shadethicket Stone Movers at Fallen Sky Lake in Ashenvale for the scarf.",
                         locations=[{"zone": 331, "area": 331, "x": 66.8, "y": 80.4, "source": "npc",
                                     "sourceId": 3782, "observedLoot": True}])
        return
    if quest == 654 and objective["target"] in (9440, 9441, 9438):
        objective["itemAction"] = f"Test {objective['name'].removeprefix('Acceptable ').removesuffix(' Sample').lower()} samples with the Field Testing Kit"
        return
    if key == (1846, 7134):
        points = [{k: v for k, v in p.items() if k != "chance"} for p in raw_locations(7131, 11)
                  if p["source"] == "npc" and p["zone"] == 11]
        objective.update(itemAction="Break Dragonmaw Shinbones to find sturdy ones",
                         instruction="Loot ordinary Dragonmaw Shinbones from Dragonmaw orcs in the Wetlands. Use each bone to test it for sturdiness.",
                         locations=points)
        return
    if key not in ACTIONS:
        return
    title, detail, source, ids = ACTIONS[key]
    spawn_type = "object" if source == "object" else "npc"
    by_target = []
    for entity in ids:
        points = spawns.get((spawn_type, entity), [])
        if not points and spawn_type == "npc" and entity in entrances:
            points = [entrances[entity]]
        by_target.append([{**p, "source": source, "sourceId": entity,
                           **({"chance": 1} if source == "npc" else {})} for p in points])
    # Preserve at least one spot per verified alternative before additional spawns.
    locations = [p for row in zip_longest(*by_target) for p in row if p][:max(8, len(ids))]
    objective.update(itemAction=title, instruction=detail, locations=locations)
    if key == (4784, 6265):
        objective["requiresNonGrey"] = True
    if key == (5386, 13546):
        objective["exchangeInput"] = {"id": 13545, "perItem": 5}
