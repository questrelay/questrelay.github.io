"""Forever prerequisite corrections to the merged quest database."""

# The quest descriptions and faction variants identify which delivery unlocks
# each follow-up. Keep unrelated, optional directions to a giver as breadcrumbs.
# https://www.wowhead.com/forever/quest=95748/the-gurubashi-legends-of-old
# https://warcraft.wiki.gg/wiki/Murloc_Gills
# https://warcraft.wiki.gg/wiki/Highland_Hides
# https://www.wowhead.com/forever/quest=93227/buying-friendship-gelkis
# Players tested approaching Modera before An Alarming Request and could
# not start the Alliance version. The Horde variant has its own chain.
# https://www.wowhead.com/forever/quest=92458/heart-of-disruption#comments
DELIVERIES = {92458: 92432, 92744: 92742, 95748: 629, 98815: 484, 93226: 93224, 93227: 93224,
              94872: 93225, 94873: 93225}

# Factoruide 4135357's explicit Questie prerequisites corroborated by Forever
# next-quest packets or turn-in histories (EG Link cc1a3c7a). A next-quest
# pointer or the order of a player's completions alone is not an offer gate.
# Each row is a sequence of turn-ins. Keep converging branches separate.
CHAINS = (
    (1389, 93464, 93465, 93678, 93679, 93684, 93685, 93686),  # Draenethyst
    (78823, 78830), (79229, 79235), (79624, 79677), (91861, 91862),
    (92914, 96010, 96018, 93016, 93394, 93341, 93362),  # Shen'dralas
    (93341, 93594), (93394, 99257, 99258),
    (93787, 94480, 94481), (94483, 94672), (94483, 94680),
    (94727, 95417, 95601), (94727, 95602), (94829, 94858),
    (94613, 94615, 94617), (96204, 95034), (95147, 95148),
    (95119, 95122), (95119, 95123, 95124), (95123, 95165), (95260, 95261),
    (93788, 93976), (94925, 94928), (95288, 95293, 95294),  # Friz
    (95294, 95295, 95322, 95325, 95326), (95294, 95296, 95383, 95312),
    (95561, 95913, 95961), (95988, 95957, 95975),
    (96107, 96108, 96109, 94532), (96109, 94533), (96109, 94535),
    (757, 96130), (96259, 96261), (97242, 97275), (97249, 97326), (95748, 95773),
    # Wowhead Forever review of the comparison candidates. See
    # docs/quest-wowhead-review.csv for links, evidence and remaining doubts.
    (7648, 7643), (79235, 79236, 79242), (79192, 80001),
    (1370, 92755), (1370, 92814), (1370, 92817), (1369, 92818),
    (93045, 93058), (93045, 93062),
    (94842, 94843), (95562, 94884), (94890, 94891, 94894),
    (94924, 95064), (94924, 95426), (94877, 95561), (95603, 95613, 95615),
    (95770, 95775), (95786, 95787), (95786, 95788),
    (95961, 95988), (96081, 96082, 96083, 96084), (96125, 96126),
    (6681, 96779), (6681, 96781), (6681, 96783), (96784, 96785, 96786),
    (97047, 97048), (1465, 97284), (949, 98042),
    (98223, 98230),  # in addition to Defeat Nek'rosh (474)
    # Precautionary order for the remaining twelve reviewed links. Factoruide
    # 4135357 has explicit Questie links, or a manual link for Sen'jin. The
    # server may also offer these without the preceding turn-in.
    (1369, 92754), (94494, 94495), (94501, 94616), (95156, 95184),
    (94877, 95329), (95943, 96009), (94886, 96015), (94877, 96081),
    (805, 97225), (950, 98013), (98221, 98223), (244, 98407),
)
TURN_INS = {child: (parent,) for chain in CHAINS for parent, child in zip(chain, chain[1:])}
TURN_INS.update({
    545: (93680,),  # in addition to Prison Break In (544) in the base data
    94483: (93786, 93787), 94727: (94672, 94680), 95427: (95601, 95602),
    95776: (95770, 95773), 97332: (97328, 97331),
    95066: (95064, 95426), 95562: (95642, 95643), 96125: (94924, 94925),
    98291: (98245, 98246),
})
# https://www.wowhead.com/forever/quest=95288/smugglers-paradise
ALTERNATIVES = {
    95288: (93976, 94928),
    92811: (93226, 94872), 92812: (93227, 94873),  # clan, then either faction
    98888: (98887, 98889, 98891, 98893), 98896: (98895, 98897, 98899, 98901),
}
# Recognize completed Forever variants in a synced history. They are not
# additional pickups. Preserve the catalog's original alternatives, including
# separate Alliance (Deliana) and Horde (Mokvar) offers for Bodley's quest.
HISTORY_ALTERNATIVES = {
    6501: (99435,),
    8922: (*range(84147, 84155), 97447), 8923: (*range(84155, 84163), 97411),
    8929: (*range(84163, 84171), 97448), 8930: (*range(84171, 84179), 97412),
    8960: (*range(84179, 84187), 97449), 9032: (*range(84187, 84195), 97413),
}
# The newer packets have an unrestricted race mask. A faction inferred
# from one observed character would cut off the other faction mid-chain.
SHARED_OFFERS = {92812, 93045, 96784}
LIBRARIANS = (211022, 211033)
# Each book has its own one-time donation quest shared by the two librarians.
# https://www.wowhead.com/forever/guide/library-book-locations-and-rewards
BOOK_REWARDS = {97286: (1, None), 78150: (10, None), 79536: (20, 78150), 82208: (25, 79536)}


def apply(quest, books):
    qid = quest["id"]
    for parent in TURN_INS.get(qid, ()):
        if parent not in quest["preAll"]:
            quest["preAll"].append(parent)
    if qid in ALTERNATIVES:
        quest["preAny"] = list(ALTERNATIVES[qid])
    if qid in HISTORY_ALTERNATIVES:
        quest["preAny"] = sorted(set(quest["preAny"]).union(HISTORY_ALTERNATIVES[qid]))
    if qid in SHARED_OFFERS:
        quest["races"] = 0
    if qid in DELIVERIES and DELIVERIES[qid] not in quest["preAll"]:
        quest["preAll"].append(DELIVERIES[qid])
    if qid in DELIVERIES and DELIVERIES[qid] in quest["breadcrumb"]:
        quest["breadcrumb"].remove(DELIVERIES[qid])
    if qid in (93226, 94872, 93227, 94873):
        # The tote can only be delivered at Neutral or better with this clan.
        quest["repObjectives"] = [[93 if qid in (93226, 94872) else 92, 0]]
    if qid == 79192:
        # Both notes lead to Stepping Stones, but each is faction-exclusive.
        quest["preAll"] = [q for q in quest["preAll"] if q not in (79007, 79008)]
        quest["preAny"] = [79007, 79008]
    if qid == 79360:
        # ATT names the three Call of Air offers by trainer city / Skyborne race.
        # Orgrimmar and Thunder Bluff are mutually exclusive routes to the same totem.
        # https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/zones/kalimdor/thousand%20needles.lua#L162-L175
        rites = [1531, 1532, 96136]
        quest["preAll"] = [required for required in quest["preAll"] if required not in rites]
        quest["preAny"] = sorted(set(quest["preAny"]) | set(rites))
    if qid == 79361:
        # Forever packets 1.60.1.70840 through 71139 allow the race, and ATT
        # explicitly assigns this quest to HORDE_SHAMANS, including Windshapers.
        # https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/.config/constants/races.lua#L15-L23
        quest["races"] |= 1 << 33
    if qid in BOOK_REWARDS:
        count, previous = BOOK_REWARDS[qid]
        quest.update(preAny=sorted(books), preCount=count, preAll=[previous] if previous else [])
    if qid in books:
        quest.update(instantTurnIn=True, start=quest["end"], sourceItem=None)
        quest.pop("alternateStarterItems", None)
