# Why eight quests produced no hand-in

The December 18, 2026 [catalog replay](quest-route-coverage.csv) left 226 quests without a hand-in under the tested conditions. Eight needed closer inspection of the source records. One has a known destination beyond the map used for routing. The other seven lack a verified quest contact. All eight remain searchable.

The other 218 fall into six groups. In 149 cases the planner needs a live event, encounter or NPC state. In 41 cases leveling has already ended at 60. Twenty exchanges award no recorded XP or reputation. Four quests run as part of a parent quest, three are disabled or unused, and one falls outside the tested dungeon level range. These counts describe the scenarios in the audit. An individual character can have different goals and access.

## Draconic for Dummies (8597)

After *Translating the Ledger* (8576), Narain Soothfancy sends you to [Freshly Dug Dirt](https://www.wowhead.com/classic/object=180652/freshly-dug-dirt). The [Forever chain records](https://github.com/Questie/QuestieDB/blob/d878530d1ccbbe1a7f01022f3b7b67075cdf6534/data/Forever/foreverQuestDB.lua#L3671-L3673) and [player reports](https://www.wowhead.com/forever/quest=8597/draconic-for-dummies) agree on the hand-in.

1. While *Draconic for Dummies* is active, you can take [Love Song for Narain](https://www.wowhead.com/forever/quest=8599/love-song-for-narain) from Meridith the Mermaiden underwater near **Tanaris 59.43, 96.05**. Take her letter to Narain and return to her for a swim-speed buff. This is optional.
2. The crossing from the crashed gyrocopter on Land’s End Beach goes through fatigue water. The dirt is on the [second island to the south, past the metal framework](https://warcraft.wiki.gg/wiki/Freshly_Dug_Dirt).
3. Turn in the quest at the dirt. Pick up [rAnS0m](https://www.wowhead.com/forever/quest=8598/rans0m) there and take the note back to Narain.

[Questie’s point for object 180652](https://github.com/Questie/QuestieDB/blob/d878530d1ccbbe1a7f01022f3b7b67075cdf6534/src/corrections/Forever/legacy/classicObjectFixes.lua#L439-L442) is **29.99, 89.15 on the Azeroth world map**. Questie [defines area 10089](https://github.com/Questie/QuestieDB/blob/d878530d1ccbbe1a7f01022f3b7b67075cdf6534/src/corrections/enum/zones.lua#L13) and [maps it to UI map 947](https://github.com/Questie/QuestieDB/blob/d878530d1ccbbe1a7f01022f3b7b67075cdf6534/support/Forever/Zones/areaIdToUiMapId.lua#L17). Projecting the point through the client map bounds gives 65.46, 129.80 on Tanaris. VMaNGOS spawn 50475 projects to 65.82, 129.70. Both fall outside the zone. Quest search shows the directions on both quests. The planner has no verified path through the fatigue water and leaves the object unpinned.

## Four historical records

The Classic database marks these four records removed. Both Forever snapshots list them as incomplete, without a known giver or recipient. Quest search now explains the historical evidence. A retained item or quest description alone cannot establish availability on a live Forever realm.

| Quest | What the sources establish |
| --- | --- |
| [Stonesplinter Trogg Disguise (912)](https://www.wowhead.com/forever/quest=912/stonesplinter-trogg-disguise) | Seven client builds retain the reward. [Warcraft Wiki dates the rogue disguise to the alpha](https://warcraft.wiki.gg/wiki/Knowledge%3A_Stonesplinter_Disguise). |
| [Gnomes Win! (1174)](https://www.wowhead.com/forever/quest=1174/gnomes-win) | The exchange requires one [Gnome Race Ticket](https://www.wowhead.com/forever/item=5768/gnome-race-ticket), which expires after ten minutes. The [Mirage Raceway guide](https://theforeverguides.com/quests/thousand-needles-racing/) lists the exchange as unused in Classic. The ticket source in Forever is unknown. |
| [Fire at the Shady Rest (1283)](https://www.wowhead.com/forever/quest=1283/fire-at-the-shady-rest-change-to-gossip) | The title contains `<CHANGE TO GOSSIP>`. There is no evidence that any of the other Shady Rest quests should give credit for this ID. |
| [Wabbit Pelts (7962)](https://www.wowhead.com/forever/quest=7962/wabbit-pelts) | Twelve client builds retain a requirement for three [LeCraft Rabbit Pelts](https://warcraft.wiki.gg/wiki/LeCraft_Rabbit_Pelt). The test NPC Jon LeCraft has no confirmed Forever spawn. |

## Three Zephras Isle records

| Quest | What the player can rely on | Evidence still needed |
| --- | --- | --- |
| [Welcome! (92454)](https://www.wowhead.com/forever/quest=92454/welcome) | The [Collector’s Edition voucher](https://www.foreverdb.app/en/forever/quests/92454/welcome) names Dalia Windbreeze in Thendal Grove and offers a choice of three companion pets. | A live turn-in linking 92454 to a specific NPC and location. In seven builds, records for [Dalia the Collector (251363)](https://www.wowhead.com/forever/npc=251363/dalia-the-collector) only link her to *Harvesting Windstones* (93552). [Questie’s NPC observations](https://github.com/Questie/QuestieDB/blob/d878530d1ccbbe1a7f01022f3b7b67075cdf6534/src/corrections/Forever/traces/foreverNpcTraces.lua#L23634-L23642) also leave the voucher unconfirmed. |
| [Hopping Helpers (94901)](https://www.wowhead.com/forever/quest=94901/hopping-helpers) | [ForeverDB](https://www.foreverdb.app/en/forever/quests/94901/hopping-helpers) has placeholder text about Gustjumper frogs. A creature by that name exists. | A quest offer, credit from catching or looting a frog, the required count and a hand-in. |
| [Valanaar Vintages (94902)](https://www.wowhead.com/forever/quest=94902/valanaar-vintages) | [ForeverDB](https://www.foreverdb.app/en/forever/quests/94902/valanaar-vintages) has placeholder text about vineyard grapes. | A quest offer, a confirmed source for the grapes, the required count and a hand-in. |

Both collection quests appear in ten recorded builds each. Their descriptions begin with `[PH]` and the count field in the objective text is an unfilled `$1oa`. Neither record supplies an objective with a number. Quest Relay keeps the objectives unresolved.

## Scope of the checks

The review compared the pinned November Forever and Classic databases, the [December Factoruide data](https://github.com/brouznouf/factoruide/tree/c1d8b5622b2ae0b90138d3aea1cb1886148aaff7/data), Wowhead, ForeverDB, Questie and [Efficient Games’ Forever client observations](https://github.com/JIVESCORP/eg-link-output-wowf/tree/ed9a5e5e5d873b602be3cbfc99d0892db0618c4c/data/wowf) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) across 12 builds from 1.60.1.70790 through 1.60.1.71427. The observations contain no hand-in for any of these eight IDs. They cover only recorded interactions. A live character may have access to a quest or event that nobody in that sample recorded.

The [quest evidence report](quest-evidence.csv) distinguishes a known contact with directions but no map pin (`unmapped-contact-with-directions`) from a missing hand-in (`missing-hand-in`). The former applies to Freshly Dug Dirt and two event crystals. A written location alone does not produce a route step.
