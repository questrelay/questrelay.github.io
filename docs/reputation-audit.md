# Reputation evidence by faction

Reviewed December 15, 2026, using [public Forever recordings through December 14](https://github.com/JIVESCORP/eg-link-output-wowf/tree/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf), the [client reward table](https://wago.tools/db2/QuestFactionReward?build=1.60.1.71139), [Blizzard's hotfixes](https://worldofwarcraft.blizzard.com/en-us/news/24315281/wow-forever-hotfixes-december-8-2026) and the [farming references](reputation-methods.md). The [55-faction table](reputation-audit.csv) counts the evidence available for each faction in Quest Relay. Support varies by activity and rank.

## What the records establish

| Question | Result | Limit |
| --- | --- | --- |
| Does a quest have a recorded definition? | 2,576 of 2,952 quests that pay reputation or require a standing | A quest definition can omit conditions the server checks when you speak to an NPC. |
| Does the minimum level match? | 2,575 of those 2,576 | The Expert Frost Protection Potion writ retains Blizzard's level 20 requirement. Its recorded quest minimum is 1. |
| Do the item quantities match? | 75 of 84 material exchanges have recorded definitions. All 75 match exactly. | The other nine have published material lists below. These counts include one-time writs and exclude kill-only circuits. |
| Do explicit standing objectives match? | All 86 available definitions match out of 176 quests with minimum standing objectives | Pickup conditions and maximum ranks are separate checks. |
| Is there a recorded gain? | 1,301 of 2,929 paying quests have a matching gain for at least one selected faction. This covers 33 factions. | A match cannot establish every rank, bonus, alternative faction or repeat limit. |
| Can we tell what standing the player had when handing in a gated quest? | For 10 of 412 quests with a standing condition, a usable event changed that same bar. All observed starting values satisfied the modeled conditions. | Even a valid hand-in above a threshold cannot prove the exact point at which the quest first appeared. |

The [quest requirements table](reputation-requirements.csv) lists each modeled minimum, the first excluded standing, prerequisite quest IDs and available evidence. Two quests each have conditions on two factions, giving 414 rows for 412 quests. Caer Darrow is a hidden condition outside the selectable goals. A blank packet or observation field means that evidence is unavailable. Prior points are cumulative from Neutral. A listed objective can be a condition for completion even if the quest is offered earlier.

For Timbermaw Hold, the recorded direct rewards agree for all 18 paying quests. Eight also have a matching player event. None of its nine quests with a standing requirement had a usable event that establishes the starting reputation on the gated bar. The [Timbermaw route](reputation-methods.md#timbermaw-hold) therefore also relies on published unlocks and synced quest history.

The [Mount Hyjal supplement](mount-hyjal.md) adds 18 Barkskin Burrow and five Guardians of Hyjal quest rewards. All 23 match recorded client definitions. Six and three respectively also match observed gains. The two Barkskin standing objectives have recorded thresholds. The Unfriendly cutoff for approaching villagers is a planning precaution based on the opening sequence. The recordings do not confirm every NPC’s first offer.

## Changes to generated guides

- The combined battleground quests now require all four sets of marks. The Darkspear Islands faction receives reputation on the [first exchange](https://www.wowhead.com/forever/quest=8367/for-great-honor) and [repeats](https://www.wowhead.com/forever/quest=8388/for-great-honor).
- [Kirin Tor](https://www.icy-veins.com/wow-forever/kirin-tor-reputation-guide) and [Earthen Ring](https://www.icy-veins.com/wow-forever/earthen-ring-reputation-guide) use carried motes at level 48 and above. The introductory quest consumes ten. Repeats consume five and stop at Honored. The [Horde records](https://github.com/JIVESCORP/eg-link-output-wowf/blob/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf/1.60.1.71037/turn_ins.json) include both deliveries. The Alliance side has quest definitions and published requirements but lacks a matching mote receipt in this sample.
- Taking a side in Desolace now accounts for both the gain and the opposing loss on 11 quests. The [Gelkis](https://www.wowhead.com/forever/guide/reputation/gelkis-clan-centaur-quests-quartermaster-rewards) and [Magram](https://www.wowhead.com/forever/guide/reputation/magram-clan-centaur-quests-quartermaster-rewards) quests include Friendly objectives. The records for [Gelkis Alliance and Stealing Supplies](https://github.com/JIVESCORP/eg-link-output-wowf/blob/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf/1.60.1.70888/turn_ins.json) show both gains and losses. [Test Your Theory](https://db.icy-veins.com/wow-forever/quests/93045) requires Honored.
- [Southsea Freebooters](https://db.icy-veins.com/wow-forever/quests/887) pays 100 Ratchet. [Stolen Booty](https://www.wowhead.com/forever/quest=888/stolen-booty) and [Baron Longshore](https://db.icy-veins.com/wow-forever/quests/895) pay 150 each. Only Stolen Booty had clean evidence for all six corresponding gains. The [city and cartel review](observed-quest-rewards.md) now covers 263 capital quests and 65 cartel quests with observed shared rewards.
- The new [Windshaper Call of Earth offer](https://db.icy-veins.com/wow-forever/quests/92466) and both [subsequent](https://db.icy-veins.com/wow-forever/quests/92467) [quests](https://db.icy-veins.com/wow-forever/quests/92468) start at level 4. The newest build supersedes level 3 in earlier records.

The [quest definitions](https://github.com/JIVESCORP/eg-link-output-wowf/blob/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf/1.60.1.71346/quests.enUS.json) also supply direct rewards missing from earlier data, including [The Orphan](https://db.icy-veins.com/wow-forever/quests/96797) and [Understanding Our Present](https://db.icy-veins.com/wow-forever/quests/98216). Quest Relay can only schedule a hand-in if the route has the required contacts and prerequisites.

## Materials documented outside the sample

| Exchange | Published requirements |
| --- | --- |
| [Free Knot!](https://db.icy-veins.com/wow-forever/quests/7429) | One Gordok Shackle Key |
| [Restoring Fiery Flux Supplies](https://www.magicgameworld.com/wow-forever-thorium-brotherhood-reputation-and-how-much-dark-iron-residue-to-save/) | Two Incendosaur Scales, one Coal and either four Kingsblood, four Iron Bars or ten Heavy Leather. Each alternative has its own quest. |
| [Gaining Acceptance](https://www.wowhead.com/forever/quest=7737/gaining-acceptance) | Four Dark Iron Residue |
| [Zulian set](https://db.icy-veins.com/wow-forever/quests/8195) and [Gurubashi set](https://db.icy-veins.com/wow-forever/quests/8238) | One of each named coin in the selected set of three |
| [Mending Old Wounds](https://db.icy-veins.com/wow-forever/quests/9267) | 40 Linen Cloth and four Empty Vials |
| [War at Sea](https://db.icy-veins.com/wow-forever/quests/9268) | 40 Mageweave Cloth and four Strong Flux |

## What would help in game

No new recordings are needed to use the planner. If a step is unavailable, the most useful evidence is the quest or NPC name, character level, exact standing and progress, relevant completed quests, and the NPC's quest window. A screenshot of the same NPC immediately before and after a standing change is particularly useful. For dungeon reputation, capture the reputation log around a named kill, including any bonuses, before turning in a quest. A single total for a run can mix boss kills, ordinary kills and hand-ins.

## Reproducing the counts

Use the 11 live build directories from 1.60.1.70790 through 1.60.1.71346 in the linked snapshot. Each directory needs `quests.enUS.json` and `turn_ins.json`. The source is [Efficient Games](https://efficient.games), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Quest Relay aggregates fields and excludes mixed or bonus events. The newest available definition is used per quest. Records and database websites can draw on the same client data, so agreement alone is weaker than a matching turn-in.

```sh
python scripts/audit-reputation.py data/wowf QuestFactionReward-71139.csv --out docs/reputation-audit.csv --gates docs/reputation-requirements.csv --details work.local/reputation-details.csv
```

Each faction row counts distinct quests. `paying` includes projected shared gains. `packet` counts those with a definition. `direct` requires the direct amount to equal the projection, which can differ because of sharing. `receipt` counts matching whole-point events, allowing rounding of fractional shares. `both` requires both kinds of match. `items` and `cost_match` count exchanges and matching material lists. `conditions` and `prior` count quests gated on that faction and those whose starting value can be reconstructed. One quest can appear under several factions.
