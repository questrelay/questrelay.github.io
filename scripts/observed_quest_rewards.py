"""Reviewed Forever quest payouts.

See docs/observed-quest-rewards.md and docs/reputation-audit.md. A direct
quest award does not establish any unobserved gains for related factions.
"""

import forever_city_quests

# Quest: (faction, previous Classic amount or None, standard Forever amount).
REWARDS = {
    # Ratchet. The six observed payouts for 888 are in the cartel manifest.
    887: ((470, 75, 100),),
    895: ((470, 100, 150),),
    3505: ((76, 75, 100),),
    # Both the first and repeat exchanges pay the fourth battleground faction.
    8367: ((2798, None, 150),), 8371: ((2799, None, 150),),
    8385: ((2799, None, 100),), 8388: ((2798, None, 100),),
    # Missing direct rewards in the merged quest database. Do not extend
    # race-specific awards to the other side (e.g. Horde on Alliance 95786).
    78916: ((47, None, 200),),
    78917: ((81, None, 200), (76, None, 200), (68, None, 200)),
    92858: ((470, None, 100),),
    94841: ((2827, None, 10),),
    95315: ((2826, None, 10),),
    95786: ((72, None, 100),),
    96797: ((2740, None, 100),),
    97405: ((54, None, 100),),
    97536: ((369, None, 100),),
    98096: ((69, None, 10),),
    98205: ((369, None, 100),),
    98215: ((369, None, 100),),
    98216: ((47, None, 150),),
    98231: ((369, None, 100),),
    98233: ((72, None, 100),),
    98310: ((47, None, 150),),
    98313: ((47, None, 10),),
    890: ((470, 10, 50),),
    892: ((470, 10, 50),),
    902: ((470, 100, 150),),
    # Wabbit Pelts: five Forever packet builds and the published quest reward.
    7962: ((72, None, 150),),
    # Exalted Naxxramas attunement: Forever quest page and VMaNGOS quest
    # template agree with both sister attunements. This is the base reward.
    9123: ((529, 1000, 200),),
    92706: ((470, 100, 150),),
    92753: ((72, 50, 100),),
    95141: ((76, None, 75),),
    95143: ((76, None, 10),),
    96996: ((2778, None, 25), (2779, None, 25)),
    96997: ((68, None, 25),),
    97196: ((81, None, 150), (2787, None, 300)),
}

# These are signed client override amounts in hundredths of a point, converted
# to whole points. Receipts for 1368, 1370 and 1373 show both bars changing.
for ally, opponent, groups in (
    (92, 93, ((1368, 1382), (1370, 1384, 93045), (1373,))),
    (93, 92, ((1367, 1385), (1369, 1386), (1371,))),
):
    for (old, gain, loss), ids in zip(((100, 250, -1250), (None, 500, -2500), (None, 1000, -5000)), groups):
        for qid in ids:
            REWARDS[qid] = ((ally, old, gain), (opponent, -500 if old else None, loss))

SKYBORNE_MOUNT_QUEST = 96996
SKYBORNE_RACES = 0x0000000300000000


def apply(quest, rewards):
    for faction, previous, amount in REWARDS.get(quest, ()):
        matches = [r for r in rewards if r["faction"] == faction]
        if not matches:
            reward = {"faction": faction, "amount": amount}
            rewards.append(reward)
        elif len(matches) == 1 and matches[0]["amount"] in (previous, amount):
            reward = matches[0]
            reward["amount"] = amount
        else:
            raise ValueError(f"Unexpected source reward for quest {quest}, faction {faction}: {matches}")
        if quest == SKYBORNE_MOUNT_QUEST:
            # Intersect the quest's Skyborne-only mask with the faction's client
            # race mask: High Order is Alliance, Windshapers is Horde.
            reward["races"] = 1 << (33 if faction == 2778 else 32)
    forever_city_quests.apply(quest, rewards)
