"""Forever quest work which is described in prose but has no structured counter.

Quest IDs below identify the corresponding wowhead.com/forever/quest=<id>
record. Geographical corrections use the named contact's Forever spawn.
"""
import json

# The Classic comparison marks these records removed. Forever still has
# text or rewards for some of them, but neither database links a giver.
# See docs/quest-hand-in-review.md for the evidence per quest.
LEGACY_RECORDS = {
    912: "The alpha version listed a rogue disguise as the reward.",
    1174: "The Gnome Race Ticket exchange was marked unused in Classic.",
    1283: "The historical quest title calls for NPC dialogue instead of a quest.",
    7962: "This was a test quest for collecting LeCraft Rabbit Pelts.",
}

# These still need positive completion from the client. Distinguish them from
# pickups and return visits whose only gameplay action is speaking to the NPC.
UNRESOLVED = {
    3912: "Use the Videre Elixir at the Gadgetzan graveyard and reach Gaeriyan as a ghost.",
    92521: "Spy on the imp at the tower. The location that awards credit is unverified.",
    93122: "Investigate both centaur camps and maintain Gelkis standing. The required standing is unverified.",
    94901: "The Forever record has placeholder text for collecting Gustjumper frogs. The quantity, source and quest giver are unverified.",
    94902: "The Forever record has placeholder text for collecting grapes in the vineyard. The quantity, source and quest giver are unverified.",
    81570: "Provide a Moonsteel Broadsword. The Forever offer and hand-in are unverified.",
    92880: "Deliver Yorana's report. The supplied item is unverified.",
}

COLLECTORS = {
    **{qid: (11406, 1537) for qid in range(5634, 5639)},  # Dwarf priest referrals to Rohan in Ironforge
    94778: (376, 1519),  # Ironforge referral to Laurena, Cathedral of Light
    95349: (259119, 215),  # Alaana Stormwalker at the skycutter landing
}

# Forever-specific courier records without a Classic template. The source item
# or explicit item-start relation identifies the parcel in the delivery text.
# In 96294 the Broodmother's satchel starts the quest; the parchment is handed in.
FOREVER_PARCELS = {
    79442, 86614, 88758, 91740, 91741, 91746, 91921, 92415, 92454, 92468, 92579, 92644,
    92701, 92751, 92910, 93443, 93678, 93948, 94375, 94465, 94468, 94480, 94490, 94491,
    94501, 94505, 94841, 94884, 94893, 94894, 94928, 94930, 95059, 95062, 95066, 95126,
    95147, 95148, 95161, 95189, 95204, 95315, 95330, 95383, 95495, 95803, 95957, 95983,
    96016, 96103, 96294, 96391, 96628, 96630, 96652, 96659, 96876, 96877, 97234,
    97236, 97243, 97249, 97263, 97275, 97281, 97289, 97332, 97891, 97914, 97926, 98027,
    98028, 98046, 98065, 98156, 98189, 98190, 98191, 98209, 98223, 98240, 98300, 98313,
    98323, 98423, 98459, 98461, 98545, 99073, 99081, 99101, 99158,
}

def waypoint(zone, x, y):
    return {"zone": zone, "area": zone, "x": x, "y": y, "source": "quest-report"}


def event(quest, title, instruction, points, **attributes):
    quest["objectives"].append({"i": len(quest["objectives"]) + 1, "type": "trigger", "target": None,
                               "name": title, "text": title, "amount": 1, "actionTitle": title,
                               "instruction": instruction, "locations": points, **attributes})
    quest["orderedObjectives"] = True


def apply(quest, row, spawns, choose_entity, starter_items):
    qid = quest["id"]
    correction = COLLECTORS.get(qid)
    if correction:
        npc, zone = correction
        quest["end"] = choose_entity([("npc", npc)], zone)
        quest["end"]["locations"] = [p for p in quest["end"]["locations"] if p["zone"] == zone]
    if qid in UNRESOLVED:
        quest.setdefault("unresolvedRequirements", []).append(UNRESOLVED[qid])
    if qid in LEGACY_RECORDS and not quest["start"] and not quest["end"]:
        quest["routeRestriction"] = LEGACY_RECORDS[qid] + " There is no verified quest giver in Forever."
    if qid == 5640:
        # The objective names Rohan in Stormwind. The Darnassus dwarf priest's
        # report and quest 5640's Questie end relation agree on the cathedral.
        assert quest["end"]["id"] == 376
        quest["objectivesText"] = "Speak with High Priestess Laurena in the Cathedral of Light in Stormwind."
    if qid in (7623, 7624, 7625):
        # Taint of Shadow grants access to the Jaedenar contacts for 20 minutes.
        # Gorzeeki and the final delivery of the stardust are outside the hold.
        quest["jaedenarDisguise"] = True
        quest["orderedObjectives"] = True
    if qid == 7623:
        # Wowhead quest 7623 and item 18802: Gorzeeki sells the disguise in
        # the Burning Steppes; drink it before entering Shadow Hold in Felwood.
        quest["objectives"].append({"i": 1, "type": "use", "target": 18802, "amount": 1,
            "name": "Shadowy Potion", "text": None, "actionTitle": "Drink a Shadowy Potion at the entrance to Shadow Hold",
            "instruction": "Enter the hold in disguise and follow the tunnels to Lord Banehollow.",
            "locations": [waypoint(361, 35.4, 58.9)],
            "exchangeInput": {"id": 18802, "perItem": 1, "locations": [
                {**p, "source": "vendor", "sourceId": 14437} for p in quest["start"]["locations"]]}})
    elif qid == 7624:
        for obj in quest["objectives"]:
            if obj.get("target") == 18719:
                obj["instruction"] = "In disguise, speak to Ulathek across the bridge in Shadow Hold. Defeat him once he turns hostile and take his heart."
    elif qid == 7625:
        dust, = quest["objectives"]
        assert dust["target"] == 18687
        dust["disguisedVendor"] = 14522
        dust["instruction"] = "While disguised, buy the stardust from Ur'dan beside Lord Banehollow. The base price is 150 gold; personal discounts may apply."
    elif qid in (7621, 7622):
        quest["requiredContactItem"] = 18646
        quest["start"]["instruction"] = "Equip the Eye of Divinity to see Eris Havenfire."
        quest["end"]["instruction"] = "Equip the Eye of Divinity to see Eris Havenfire."
        if qid == 7622:
            obj, = quest["objectives"]
            obj.update(name="Fleeing peasants", actionTitle="Save 50 peasants before 15 die",
                       instruction="Cure disease and heal the peasants as they flee the cave toward Eris. Check the Death Post for casualties.",
                       locations=quest["start"]["locations"])
    elif qid == 7636:
        for obj in quest["objectives"]:
            obj["instruction"] = "Find the demon's disguised patrol, speak to reveal its true form, then defeat it without help or a pet."
    if qid in (96339, 96383):
        quest["liveOffer"] = "The innkeeper must have this character's legacy reward package."
    if qid in (78307, 78699):
        quest["liveOffer"] = "Wait for C's follow-up letter before returning to the dead drop for payment."
    if qid in (98372, 99267):
        quest["liveOffer"] = "Find the fallen Night Watch guard. The available spawn varies."
    if qid in (93173, 94898):
        quest["routeRestriction"] = f"The Forever quest record labels this quest {('unused' if qid == 93173 else 'temporarily disabled')}."
    if qid == 92454:
        # The recorded interactions with 251363 are for Harvesting Windstones
        # (93552). A similar name alone does not identify the voucher recipient.
        quest.update(xp=0, rewardItems=[{"id": item, "count": 1, "choice": True} for item in (13584, 13583, 13582)])
        if not quest["end"]:
            quest.setdefault("unresolvedRequirements", []).append(
                "This Collector's Edition gift requires the Thendal Grove voucher. "
                "The hand-in location is unverified. Only Harvesting Windstones is confirmed for Dalia the Collector.")
    if qid in FOREVER_PARCELS:
        parcel = row["source_item_id"] or quest.get("sourceItem")
        if not parcel:
            raise ValueError(f"Missing reviewed Forever parcel for quest {qid}")
        if quest.get("sourceItem") == parcel and (quest.get("start") or {}).get("type") != "item" and parcel not in starter_items:
            quest["sourceItem"] = None
        quest["requiredParcel"] = quest["itemOnAccept"] = parcel

    if qid == 3801:
        quest["liveOffer"] = "In ghost form, cross the chain to the central tomb in Blackrock Mountain. Go downstairs to Franclorn Forgewright and listen to his story."
        quest["liveTurnIn"] = "In ghost form, listen to Franclorn's whole story, then speak to him again for the follow-up."
    if qid == 3802:
        quest["liveOffer"] = "Speak to Franclorn Forgewright at his tomb in Blackrock Mountain while in ghost form."

    if qid == 8240:
        # m_quest.extra.required_source_items lists the nine colors as alternatives.
        # Quest text and altar object 180367 agree; the Honor Token is a reward.
        colors = json.loads(row["extra"])["required_source_items"]
        event(quest, "Destroy one Hakkari Bijou at the Altar of Zanza",
              "Stand at the altar on Yojamba Isle and use any one Hakkari Bijou from your bags.",
              spawns["object", 180367], actionItems=colors, consumesActionItem=True)
    elif qid == 95770:
        event(quest, "Find the underwater cavern at the Vile Reef",
              "Dive west of the reef and approach the cavern entrance until the discovery registers.",
              [waypoint(33, 21.7, 27.1)])
    elif qid == 92914:
        # The western pylon is the pickup. The other two are separate sites.
        for name, x, y in (("eastern", 73.5, 23.0), ("temple", 47.4, 77.7)):
            event(quest, f"Investigate the {name} pylon", f"Visit the {name} crystal in Shen'dralas.",
                  [waypoint(16651, x, y)])
    elif qid == 97220:
        # Elaine takes the report after the player places the shipment upstairs.
        quest["itemOnAccept"] = row["source_item_id"]
        shop = quest["end"]["locations"]
        event(quest, "Speak with Elaine Trias", "Ask Elaine about the delivery at the counter in the cheese shop.", shop)
        event(quest, "Place the shipment upstairs", "Go up to the locked stockroom door and use the Gatehouse Shipment from your bags. Then return downstairs to Elaine.",
              [{key: value for key, value in p.items() if key != "z"} for p in shop],
              actionItems=[quest["itemOnAccept"]], consumesActionItem=True)
    elif qid in (92481, 92484):
        quest["itemOnAccept"] = row["source_item_id"]
        event(quest, "Examine the Recall Crystal", "Use the supplied recall crystal and listen to its message before visiting the trainer.",
              quest["start"]["locations"], actionItems=[quest["itemOnAccept"]])
    elif qid in (94946, 95349):
        destination, x, y = ("Dalaran", 65.8, 83.3) if qid == 94946 else ("Mulgore", 57.93, 80.74)
        event(quest, f"Board the skycutter to {destination}", f"Wait at the dock and board the skycutter to {destination}.",
              [waypoint(16593, x, y)])
    elif qid in (975, 4321, 8305, 96896):
        title, detail = {
            975: ("Wait for Witch Doctor Mau'ari", "Stay with Mau'ari until she finishes preparing the charm."),
            4321: ("Wait for J.D. Collie", "Let J.D. finish her work before speaking to her again."),
            8305: ("Examine the Crystalline Tear", "At the gates in Silithus, interact with the tear to see the vision."),
            96896: ("Listen to Danitha and Leonid", "Stay for their conversation at Bandarion Keep before speaking to Danitha."),
        }[qid]
        event(quest, title, detail, quest["end"]["locations"])
    elif qid in (2458, 4122, 8929, 8930, 8960, 9032, 92467, 94374, 96784):
        if qid == 2458:
            title, detail, item = "Signal Taskmaster Fizzule", "At the tower, fire two flares before approaching Fizzule, then target him and /salute.", 8051
        elif qid == 4122:
            title, detail, item = "Subdue Grark Lorkrub", "Use the Thorium Shackles, weaken Grark and shackle him again before speaking to him.", 11286
        elif qid in (92467, 94374):
            title, detail, item = "Drink the Earth Sapta", "At the spirit's stone, drink the Earth Sapta to see the Minor Manifestation of Earth.", 6635
        elif qid == 96784:
            title, detail, item = "Put on the Syndicate Uniform", "Use the uniform to enter Stromgarde Keep in disguise before approaching Anastasia.", 275706
        else:
            title, detail, item = "Use the Extra-Dimensional Ghost Revealer", "Activate the revealer near the ghost and speak to the apparition.", 22115
        if row["source_item_id"] == item:
            quest["itemOnAccept"] = item
        attributes = {"eventCombatLevel": 55, "groupRecommended": True} if qid == 4122 else {}
        if item == 6635:
            attributes["consumesActionItem"] = True
        event(quest, title, detail, quest["end"]["locations"], actionItems=[item], **attributes)
