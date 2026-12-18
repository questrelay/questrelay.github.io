"""Forever quest events checked against the full quest pages, actor pages and player recordings."""

# These six have an existing journal trigger. Follow the actor through to
# credit instead of placing a static pin at the hand-in. Durations estimate
# the escort itself, excluding any wait for the caravan to offer the quest.
# See the corresponding Forever quest pages and docs/factoruide-issues.md.
MOVING_ESCORTS = {
    898: (3465, 20, 20, "Stay close to Gilthares on the walk to Ratchet. Protect him until you receive escort credit."),
    1393: (5391, 6, 38, "Protect Galen as he leaves the cage and crosses the sanctuary. Wait for credit before looking for his strongbox."),
    4770: (10427, 5, 29, "Stay beside Pao'ka as he leaves Highperch. Defend him until he is safe."),
    5821: (11625, 6, 35, "Follow Cork's caravan south and defend it through the centaur ambushes. Stay until you receive credit."),
    5943: (11626, 6, 38, "Follow Rigger's caravan north past Mannoroc Coven. Defend it from the demons until you receive credit."),
    6132: (12277, 6, 40, "Defend Melizza through the centaur ambushes. Stay with her until she reaches safety."),
}
ORDERED = {938, 2845, 4491, 5321, 86796, 93125, 93585, 94861, 94927, 94963, 94992, 96067, 97331, *MOVING_ESCORTS}
PREREQUISITES = {94861: 94857, 94927: 96126, 94963: 94961, 94992: 94618, 96067: 96063}
# https://www.wowhead.com/forever/quest=93125/going-home#comments
ACTIVE_PICKUPS = {93125: 93122}
LEVELS = {94861: 39, 94927: 44, 94963: 40, 94992: 38, 96067: 40}


def npc(npc_id, name, zone, x, y):
    point = {"zone": zone, "area": zone, "x": x, "y": y}
    return {"type": "npc", "id": npc_id, "name": name, **point, "locations": [point]}


def contacts(qid, start, end):
    # The full pages identify the giver and recipient. Walking NPCs' other
    # sightings are not valid pickups. Nerlokh has a second map projection.
    if qid == 93125:
        start = npc(254040, "Rokren", 16651, 34, 77.8)
        end = npc(253177, "Nerlokh", 16651, 21.2, 23.2)
        start["instruction"] = "Look in the tent at Outcast Hideaway while on Checking Things Out."
    elif qid == 93585:
        end = npc(1776, "Magtoor", 8, 26, 31.4)
    elif qid == 94927:
        start = npc(259057, "Dunston Willis", 16591, 68.7, 12.6)
        start["instruction"] = "Enter the cave at the north end of Bolder'ok."
        end = npc(259352, "Watcher Cornelius", 16591, 59.4, 63.8)
    elif qid == 94992:
        start = npc(259254, "Lost Horse", 16591, 53.7, 66.4)
        end = npc(258317, "Benjy Wheeler", 16591, 54.8, 73)
    elif qid == 96067:
        # EG Link's actual offers/takes and the quest report both place
        # Sleebo here. The generic NPC coordinate averages two sightings.
        start = end = npc(263367, "Sleebo Fizzlespout", 16591, 68.18, 48.71)
    return start, end


# Durations cover the escort itself, including movement and fighting. Tuttle,
# Dunston and Fuzzle have timed player reports on Wowhead. For Hurley and the
# horse use rounded estimates from the shortest complete Widsith recordings,
# allowing for the short return to Halligan in Hurley's case.
# https://widsith.app/forever/quest/94861-helping-hands
# https://widsith.app/forever/quest/94992-rescue-roundup
# https://www.wowhead.com/forever/quest=94618/wheelers-fleeing-steeds#comments
# https://www.wowhead.com/forever/npc=255597/father-tuttle#comments
# https://www.wowhead.com/forever/npc=259158/fuzzle#comments
# https://www.wowhead.com/forever/quest=94927/dunston-checks-out#comments
EVENTS = {
    # https://www.wowhead.com/forever/quest=86796/later-satyr#comments
    # Estimate the walk and both ambushes as for the other moving escorts.
    86796: ("Help Graal break out of Legashi Stronghold", None, 5, 54,
            "Stay with Graal. Defend him at the red tents and again beyond the wooden gate."),
    # No timed Rokren run. Use the observed five-minute Tuttle escort as
    # a planning estimate: both have three waves and Rokren's sightings span
    # over 425 yards. The player must wait for actual quest credit.
    93125: ("Escort Rokren out of the Outcast Hideaway", None, 5, 43,
            "Stay with Rokren as he leaves the tent and runs along the lake. Prepare for three ambushes with necromancers that summon ravagers. Keep up until he tells you he can continue alone."),
    93585: ("Escort Father Tuttle to The Harborage", (8, 26, 31.6), 5, 35,
            "Stay with Father Tuttle on the road to the Harborage. Protect him from three pairs of Lost Ones, then speak to Magtoor."),
    94861: ("Go with Hurley to save Curly.", (16591, 46, 71), 2.5, 38,
            "Follow Hurley to the fallen log. Defeat two waves of two Hungry Crocolisks while he frees Curly, then return to Halligan Turner."),
    94927: ("Help Dunston break out of Bolder'ok", (16591, 67, 31), 7, 44,
            "Stay with Dunston through the ogre camp. Follow him through the stone gate to the tree downhill, then report to Watcher Cornelius."),
    94963: ("Help Fuzzle escape Sunnyglade.", (16591, 41.9, 47.2), 5, 39,
            "Follow Fuzzle north through Sunnyglade, then west to the tree by his treasure. Be ready for him and two other gnolls to turn on you."),
    94992: ("Escort the lost horse to Wheeler's Grange.", (16591, 55, 73), 2.75, 37,
            "Stay with Biscuit from the riverbend to Wheeler's Grange. Protect the horse from two waves of coyotes before reporting to Benjy."),
    96067: ("Fight G45-B4G in a stress test of Sleebo's engine.", (16591, 68.2, 48.5), None, 38,
            "Let Sleebo power up G45-B4G. Fight the machine until it announces the test is complete and powers down."),
    # The 4–5 minute walk is timed on the quest page. The northern ruins
    # have level 36–37 Bloodscalp Headhunters and Berserkers. The exact two
    # ambush compositions have not been identified, so there is no kill XP.
    97331: ("Escort Zimmix Sputterspark to safety", None, 4.5, 37,
            "Protect Zimmix from ambushes as he leaves his cage. Follow him to the torch at the foot of the entrance road. Wait for his farewell before going to Booty Bay."),
}


# Player-led followers stay close to their owner. The three Classic endpoints
# are live Forever quest contacts. Forever moved Kerlonian's escort credit to
# his bag; the actual turn-in remains at Maestra's Post in Ashenvale.
# https://www.wowhead.com/forever/quest=5321/the-sleeper-has-awakened#comments
# https://www.wowhead.com/forever/quest=4491/a-little-help-from-my-friends#comments
FOLLOWERS = {
    938: (3568, 3519, "Lead Mist to Sentinel Arynia Cloudsbreak",
          "Stay close to Mist and take her to the moonwell near the Oracle Tree."),
    2845: (7774, 7765, "Lead Shay Leafrunner to Rockbiter",
           "Take Shay's Bell from the chest beside her, then lead her to Rockbiter. Ring the bell whenever she wanders away."),
    4491: (9999, 9997, "Lead Ringo to Marshal's Refuge",
           "Keep Ringo close as you walk to Spraggle Frock. Use Spraggle's Canteen on him whenever he faints."),
    5321: (11218, 11219, "Lead Kerlonian to his bag in southern Darkshore",
           "Stay close to Kerlonian and sound the Horn of Awakening when he sleeps. Cross the road junction by his bag, near the Ashenvale border. Wait for escort credit before leaving Darkshore. Bring the horn to Liladris at Maestra's Post before it expires."),
}
FOLLOWER_TOOLS = {4491: 11804, 5321: 13536}


def apply(qid, objectives, unresolved, start, end, spawns):
    if qid in MOVING_ESCORTS:
        npc_id, duration, level, instruction = MOVING_ESCORTS[qid]
        event, = objectives
        if start["id"] != npc_id or event["type"] != "trigger":
            raise ValueError(f"Check escort start or journal objective for {qid}")
        if qid in (5821, 5943):
            start["instruction"] = "Wait for the caravan to stop here and call for guards. Be ready to leave with it."
        event.update(name=event["text"], locations=[], followNpc=True, eventMinutes=duration,
                     eventCombatLevel=level, instruction=instruction)
        return
    if qid in FOLLOWERS:
        source, recipient, label, instruction = FOLLOWERS[qid]
        if not start or start["id"] != source or not end or end["id"] != recipient:
            return
        event = next((o for o in objectives if o["type"] == "trigger"), None)
        if not event:
            return
        points = ([{"zone": 148, "area": 148, "x": 41.7, "y": 89.8, "source": "quest-report"}]
                  if qid == 5321 else end["locations"])
        event.update(name=label, actionTitle=label, instruction=instruction, leadFollower=True,
                     locations=[{**p, "walkOnly": True} for p in points])
        if qid == 5321:
            event["text"] = "Escort Kerlonian Evershade on the road south to his bag"
            event["eventCombatLevel"] = 20
        if qid == 4491:
            event["requiredTool"] = 11804
        for obj in objectives:
            if obj["type"] == "item":
                obj["locations"] = [{**p, "walkOnly": True} for p in obj["locations"]]
        return
    if qid not in EVENTS:
        return
    label, destination, duration, level, instruction = EVENTS[qid]
    locations = []
    if destination:
        zone, x, y = destination
        locations.append({"zone": zone, "area": zone, "x": x, "y": y, "source": "quest-report" if qid == 96067 else "escort"})
    event = {"i": 2 if qid in (93125, 94963) else 1, "type": "trigger", "target": None, "name": label,
             "text": label.rstrip("."), "instruction": instruction, "amount": 1, "locations": locations}
    if duration is not None:
        event["eventMinutes"] = duration
    if level is not None:
        event["eventCombatLevel"] = level
    if qid in (86796, 93125, 97331):
        event["followNpc"] = True
    if qid == 93125:
        # A level 44 player and several other escort reports describe the
        # close-spaced waves as group work. The planner applies its ordinary
        # solo group-encounter buffer; the game enforces no party requirement.
        event["groupRecommended"] = True
    if qid == 94963:
        # https://www.wowhead.com/forever/quest=94963/biting-the-hand#comments
        # The first log slot is the real kill; it can only happen *after*
        # the escort. Only the single hostile Fuzzle pays a documented kill.
        kill = next(o for o in objectives if o["target"] == 259158)
        kill.update(type="creature", name="Fuzzle", text=None, actionTitle="Defeat Fuzzle at his treasure",
                    instruction="Fight Fuzzle and his two gnoll allies at the chest, then open the treasure.",
                    eventCombatLevel=39, locations=[{**locations[0], "source": "quest-report"}])
    objectives.insert(0, event)
    if locations or event.get("followNpc"):
        unresolved[:] = [s for s in unresolved if s.rstrip(".") != label.rstrip(".")]
