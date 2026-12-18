"""Living targets and encounter credit in the Forever quest journal.

The CMaNGOS creature counts identify the credit target. The Forever quest
instructions, supplied items and extra_objectives identify what the player does.
Each quest ID below is also its Wowhead Forever quest page.
"""
import json
from reviewed_text_objectives import event


TAMING = {6061, 6062, 6063, 6064, 6082, 6083, 6084, 6085, 6087, 6088, 6101, 6102,
          94013, 94792, 94863, 94864, 94978, 94979}
BINDINGS = {1471, 1474, 1504, 1513, 1689, 1739, 1795, 65597, 65603, 65604}
DUELS = {590, 1249, 1324, 1447, 1640}


def confirm_fire_totem_loot(sources):
    # The Forever quest text identifies these two camps but gives no rate.
    for item, npc in ((5026, 1174), (6652, 1166)):
        for source in sources[item]:
            if source["type"] == "npc" and source["id"] == npc:
                source["documentedLoot"] = True


def action(obj, title, instruction, points=None, **fields):
    obj.update(type="use", actionTitle=title, instruction=instruction, **fields)
    obj["locations"] = [{**p, "source": "interact"} for p in (points if points is not None else obj["locations"])]


def affray(q, grate, bounds):
    # Client area trigger 522 is the second journal slot but starts the fight.
    north, west, continent = grate
    if continent != bounds["map"] or q["start"]["id"] != 6236:
        raise ValueError("Check Fray Island arena and trainer")
    point = {"zone": 17, "area": 17,
             "x": round(100 * (bounds["maxY"] - west) / (bounds["maxY"] - bounds["minY"]), 2),
             "y": round(100 * (bounds["maxX"] - north) / (bounds["maxX"] - bounds["minX"]), 2)}
    will, start = q["objectives"]
    assert will["target"] == 6238 and start["type"] == "trigger"
    start.update(locations=[point], instruction="Step on the grate in the arena and stay inside the ring.")
    will.update(instruction="Defeat the challengers as they enter the ring, then defeat Big Will.",
                eventMinutes=3)  # Allow time for the waves without crediting extra kills.
    q.update(orderedObjectives=True, objectives=[start, will])


def apply(q, raw, items, npcs, spawns):
    qid = q["id"]
    item = raw["source_item_id"]
    # Forever quest links and recorded rewards. The Skyborne trainer offers
    # another way to obtain each totem, not another required chain.
    if qid in (1531, 1532, 96136, 1524, 97243):
        peers = {1531, 1532, 96136} if qid in (1531, 1532, 96136) else {1524, 97243}
        q["exclusive"] = sorted((set(q["exclusive"]) | peers) - {qid})
    if qid == 97243 and 98517 not in q["breadcrumb"]:
        q["breadcrumb"].append(98517)
    if qid == 96136:
        q["rewardItems"] = [{"id": 5178, "choice": False, "count": 1}]
    if qid in (97257, 95042):
        for reward in q["rewardItems"]:
            reward["choice"] = False
    if qid == 95042:
        q["activeParent"] = 95036
    if qid == 95036:
        q["orderedObjectives"] = True
        # Trevan hands out the notes. The woodcarvers will not drop lumber
        # if the player left the notes behind.
        notes = next(o for o in q["objectives"] if o["target"] == 267454)
        notes["beforeDungeon"] = True
    if qid == 95125:
        assert q["start"]["id"] == 3539
        q["objectives"][0].update(locations=q["start"]["locations"], eventMinutes=0.5,
                                  instruction="Stay with Ott while he forges the blade, then speak to him again.")
    if qid in (1525, 94466):
        # The two trainers ask for the same items from different camps.
        # https://www.wowhead.com/forever/quest=94466/call-of-fire
        for obj in q["objectives"]:
            zone = 38 if qid == 94466 else {5026: 17, 6652: 14}[obj["target"]]
            obj["lootZone"] = zone
            obj["locations"] = [p for p in obj["locations"] if p["zone"] == zone]
            if not obj["locations"]:
                raise ValueError(f"Missing Call of Fire source in {zone}")
    if qid in (1526, 1527, 94467, 94468):
        # The same brazier object and fire spirit IDs exist on both continents.
        # Each trainer sends the shaman up their own mountain.
        zone = 14 if qid in (1526, 1527) else 38
        contact = q["end"] if qid in (1526, 94467) else q["start"]
        sites = [p for p in contact["locations"] if p["zone"] == zone]
        contact.update(**sites[0], locations=sites)
        if qid in (1527, 94468):
            q["zone"] = zone
    if qid in (63, 1526, 94467, 94502):
        fire = qid in (1526, 94467)
        sapta, parcel = (6636, 6653) if fire else (6637, 7811)
        assert item == parcel
        q["itemOnAccept"] = q["requiredParcel"] = parcel
        drink = "Fire Sapta" if fire else "Water Sapta"
        spirit = "Minor Manifestation of Fire" if fire else "Corrupt Minor Manifestation of Water"
        source = 5893 if fire else 5894
        zone = q["end"]["zone"]
        if qid == 94502:
            # Forever's manual objective supplies a Westfall search area. The
            # Classic creature spawn is in Silverpine, so do not borrow its pin.
            points = [{"zone": zone, "x": 47.5, "y": 60.4, "source": "search"}]
        else:
            points = [{**p, "source": "npc", "sourceId": source, "chance": 1}
                      for p in spawns["npc", source] if p["zone"] == zone]
        objective = q["objectives"][0]
        objective.update(type="item", target=6655 if fire else 7812, name="Glowing Ember" if fire else "Corrupt Manifestation's Bracers",
                         text=None, amount=1, locations=points, eventCombatLevel=12 if fire else 22,
                         itemAction=f"Defeat the {spirit}",
                         instruction=f"Drink the {drink} at the shrine, then defeat the spirit and take its {'ember' if fire else 'bracers'} to the shrine.",
                         exchangeInput={"id": sapta, "perItem": 1, "action": f"Get another {drink} from {q['start']['name']}",
                                        "locations": [{**p, "source": "interact", "sourceId": q["start"]["id"]} for p in q["start"]["locations"]]})
    if qid in (94466, 94467, 94473, 94501, 94616) and len(q["rewardItems"]) == 1:
        # These hand-ins award the sapta or lit torch used on the next quest.
        q["rewardItems"][0]["choice"] = False
    if qid == 7583:
        assert item == 18601
        q["itemOnAccept"] = q["requiredParcel"] = item
        objective = q["objectives"][0]
        objective.update(requiredTool=item, itemAction="Imprison a living Doomguard Commander",
                         instruction="Channel the Glowing Crystal Prison on a living commander in the Tainted Scar. Survive the channel, then collect the crystal it leaves.",
                         locations=[{**p, "source": "interact", "sourceId": 12396}
                                    for p in spawns["npc", 12396] if p["zone"] == 4])
    if qid == 97257:
        assert item == 277329
        q.update(itemOnAccept=item, orderedObjectives=True)
        for obj in q["objectives"]:
            if obj["target"] == 268762:
                action(obj, "Complete the ritual with Olariaan", "Wait at the Brazier of Offering for the spirits to light your torch.",
                       requiredTool=item)
                obj["name"] = "Complete the Ritual with Olariaan"
            elif obj["target"] == 268679:
                action(obj, "Light the Brazier of Eternal Flame", "Carry the lit torch to Valanaar, light the brazier and speak with Sessaria before the six-minute timer expires.")
                obj["name"] = "Light the Brazier of Eternal Flame"
    if qid in (1517, 1520, 1518, 1521):
        # The same elemental NPC has spawns on three starter maps. These two
        # rites and their follow-ups use the rock named by the local trainer.
        zone = 14 if qid in (1517, 1518) else 215
        contact = q["end" if qid in (1517, 1520) else "start"]
        points = [p for p in contact["locations"] if p["zone"] == zone]
        contact.update(**points[0], locations=points)
        if qid in (1517, 1520):
            q["itemOnAccept"] = 6635
            rock = "Spirit Rock" if qid == 1517 else "Kodo Rock"
            event(q, f"Drink the Earth Sapta at {rock}", "Drink the sapta and speak to the Minor Manifestation of Earth while you can see it.",
                  points, actionItems=[6635], consumesActionItem=True)
    for obj in q["objectives"]:
        if obj["type"] != "creature":
            continue
        name, target = obj["name"], obj["target"]
        level = npcs.get(target, {}).get("max_level")
        if qid in TAMING:
            q["itemOnAccept"] = q["requiredParcel"] = item
            action(obj, f"Tame {name}", "Use the supplied Taming Rod on the living beast and finish channeling. Return to your trainer.",
                   requiredTool=item)
        elif qid in (6124, 6129):
            q["itemOnAccept"] = item
            action(obj, f"Cure {name}", "Use the Curative Animal Salve on a living sick animal. Repeat until ten are cured.",
                   amount=10, requiredTool=item)
        elif qid in BINDINGS:
            tool = items[item]["name"]
            circle = json.loads(raw["extra"])["extra_objectives"][0]["5"][0][1]
            points = [p for p in spawns.get(("object", circle), ()) if p["zone"] == q["start"]["zone"]]
            q["itemOnAccept"] = q["requiredParcel"] = item
            action(obj, f"Summon and subdue the {name.removeprefix('Summoned ').lower()}",
                   f"Use {tool} at the summoning circle, then defeat the demon and return to your trainer.",
                   points or obj["locations"], requiredTool=item, eventCombatLevel=level)
        elif qid in DUELS:
            action(obj, f"Subdue {name}", f"Fight {name} until they yield and the quest log gives credit.", eventCombatLevel=level)
        elif qid in (4786, 92596, 93737, 92693) and target in (6266, 251903, 256083, 252800):
            obj.update(type="talk", actionTitle={
                4786: "Wait for Menara Voidrender to finish the robe",
                92596: "Sit down and speak with Rathiril Sunlance",
                93737: "Speak with Riaani Nightwind and listen",
                92693: "Tell Aamelia Windfield you are ready",
            }[qid])
            if qid == 92693:
                q["orderedObjectives"] = True
        elif qid == 93746:
            # https://www.wowhead.com/forever/quest=93746/a-firm-response#comments
            action(obj, "Confront Belathaan Brightwish", "Speak with Belathaan on the road to the Shrine of Akir and fend off the Living Storms.",
                   eventCombatLevel=npcs[256250]["max_level"])
        elif qid == 3982:
            action(obj, "Defend Commander Gor'shak", "When the party is ready, accept the quest in his cell and intercept the Anvilrage attackers.",
                   groupRecommended=True, eventCombatLevel=npcs[8901]["max_level"])
        elif qid == 503:
            obj.update(type="talk", actionTitle="Free Gol'dir with the Rusted Iron Key")
        elif qid == 1273:
            action(obj, "Accompany Ogron to question Reethe", "Follow Ogron to Reethe, stay for the conversation, and defend against the ambush.",
                   followNpc=True, eventCombatLevel=q["level"])
        elif qid == 2118:
            q["itemOnAccept"] = item
            action(obj, "Trap a living Rabid Thistle Bear", "Set the trap, draw a living bear into it, then return to Tharnariun.",
                   requiredTool=item)
        elif qid == 6661:
            q["itemOnAccept"] = q["requiredParcel"] = item
            action(obj, "Charm Deeprun Rats", "Use the Rat Catcher's Flute on five rats and lead them back to Monty.",
                   requiredTool=item, amount=5)
        elif qid in (5097, 5098):
            q["itemOnAccept"] = item
            action(obj, f"Mark {name}", "Stand in the tower's doorway and use the Beacon Torch.", requiredTool=item)
        elif qid == 6041:
            q["itemOnAccept"] = item
            action(obj, "Plant Smokey's Special Compound", "Use the compound at a Mark of Detonation inside a marked building, then leave.",
                   [p for p in spawns.get(("object", 177668), ()) if p["zone"] == 139] or obj["locations"], requiredTool=item, amount=8)
        elif qid in (6001, 6002):
            zone = 148 if qid == 6001 else 17
            q["itemOnAccept"] = item
            action(obj, "Summon Lunaclaw and speak with his spirit",
                   f"Use {items[item]['name']} at the Moonkin Stone, defeat Lunaclaw, then speak to his spirit.",
                   [p for p in spawns.get(("object", 177525), ()) if p["zone"] == zone] or
                   [p for p in obj["locations"] if p["zone"] == zone],
                   requiredTool=item, eventCombatLevel=npcs[12138]["max_level"])
        elif qid == 5211:
            # The spirit is friendly. The three ghouls are listed in the raw extra_objectives.
            points = [p for p in spawns.get(("npc", 8530), ()) if p["zone"] == 139]
            action(obj, "Free a Darrowshire Spirit", "Kill a Cannibal Ghoul, Gibbering Ghoul or Diseased Flayer, then speak with the spirit that appears.",
                   points or obj["locations"], eventCombatLevel=npcs[8530]["max_level"])
        elif qid == 3520:
            q["itemOnAccept"] = item
            points = [p for p in spawns.get(("npc", 5307), ()) if p["zone"] == 357]
            action(obj, "Capture a Screecher Spirit", "Kill a Vale Screecher in Feralas and use Yeh'kinya's Bramble on its corpse.",
                   points or obj["locations"], requiredTool=item, eventCombatLevel=npcs[5307]["max_level"])
        elif qid == 2681:
            action(obj, f"Free the {name}", "Weaken the servant at its binding stone, then activate the stone to free it.",
                   eventCombatLevel=level)
        elif qid in (9419, 9422):
            action(obj, "Carry Silithyst to your camp's extractor",
                   "Collect Silithyst from a geyser or dropped mound and carry it on foot to your faction's extractor.")
        elif qid in (9664, 9665):
            tower = {17689: "Crown Guard", 17690: "Eastwall", 17696: "Northpass", 17698: "Plaguewood"}[target]
            action(obj, f"Capture {tower} Tower", "Remain by the tower flag while your faction captures it.")
            q["routeRestriction"] = "Tower capture credit depends on current control of all four towers. Confirm completion in the quest log."
    if qid == 503:
        # Find the prison, obtain the key, then give it to Gol'dir.
        q["orderedObjectives"] = True
        q["objectives"].sort(key=lambda o: {"trigger": 0, "item": 1, "talk": 2}.get(o["type"], 3))
    if qid in (590, 1273):
        # Both merged records describe the same single event.
        q["objectives"] = [o for o in q["objectives"] if o["type"] != "trigger" or o["target"] is not None]
