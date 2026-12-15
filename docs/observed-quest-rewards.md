# Observed Forever quest rewards

The planner now counts both parts of *The Missing Shipment* as 50 Ratchet reputation each. *The Coldbringer’s Eye* contributes 150 Thunder Bluff and 300 Earthen Ring reputation. Characters can use these one-time turn-ins toward the corresponding goals. [Ratchet quest packets](https://efficient.games/wowf/quests/id892) · [Coldbringer quest packet](https://efficient.games/wowf/quests/id97196)

These awards were checked against the quest’s declared faction, reward tier or fixed value and recorded player turn-ins. For standard tiers, the positive `QuestFactionReward` client row maps tiers 1 through 6 to 10, 25, 50, 75, 100 and 150. Each listed quest has an unambiguous turn-in event for at least one declared faction. [Forever client reward table](https://wago.tools/db2/QuestFactionReward?build=1.60.1.71139) · [Versioned quest packets and turn-in records](https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf)

| Quest | Standard reward | Build with a matching turn-in |
| --- | --- | --- |
| 890 and 892, The Missing Shipment | 50 Ratchet for each turn-in | 70862 for both, 71139 for 892 |
| 902, Samophlange | 150 Ratchet | 70862 |
| 92706, WANTED: Bruuz | 150 Ratchet | 70790 |
| 92753, Destruction in Deadmines | 100 Stormwind | 70888 |
| 95141, Report to Rog’mar | 75 Orgrimmar | 70938 |
| 95143, Finding Tan’jani | 10 Orgrimmar | 70938 |
| 96996, Your First Riding Galestrider | 25 to the character’s Skyborne faction | 70959 for Windshapers. The quest packet also declares 25 High Order. |
| 96997, A Steed in Death as They Were in Life | 25 Undercity | 70888 |
| 97196, The Coldbringer’s Eye | 150 Thunder Bluff and 300 Earthen Ring | 70888, 70959 and 71037 |

*Your First Riding Galestrider* is available only to High Order and Windshaper Skyborne. Seven packet builds specify the same race mask. The two factions have disjoint race eligibility in the client faction records. The planner applies the award for the character’s faction. [Riding quest](https://efficient.games/wowf/quests/id96996) · [Forever client factions](https://wago.tools/db2/Faction?build=1.60.1.71139)

Earlier builds can differ. Build 70450 recorded 10 Ratchet for quest 892. Two later builds record the current 50. *Lost in the Shadows* illustrates another discrepancy. Its packet specifies 100 each for Orgrimmar and Darkspear Trolls. Clean receipts record a net gain of 125 for each, including the gains shared with allied cities, which the planner already included. Records for *Southsea Freebooters* and *WANTED: Baron Longshore* contain multiple Ratchet changes in the same turn-in window. Those events cannot independently assign the individual payouts. [Build 70450](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70450/turn_ins.json) · [Build 71091](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71091/turn_ins.json)

The earlier comparison outside Riverglades found 70 missing standard quest/faction entries and 26 differing amounts. The ten quests above received individual corrections. Other candidates still need checks for version differences, faction restrictions, secondary gains and attribution. [Riverglades audit](riverglades-reputation.md) · [Reviewed quest IDs and amounts](../scripts/observed_quest_rewards.py)

## Reputation shared by the Steamwheedle towns

Handing in *The Scrimshank Redemption* pays 100 Gadgetzan and 50 each to Booty Bay, Ratchet, Everlook, Powderfuse and the Steamwheedle Cartel. A guide aimed at Booty Bay can now send a player to Gadgetzan for that hand-in. The parent Cartel uses the client’s incoming standing limit. A hand-in can cross into Revered, and later hand-ins stop paying the parent share. The other towns keep their own standings. The receipts cover the recorded characters and ranks. The upper limit comes from the client faction table. [Forever faction table](https://wago.tools/db2/Faction?build=1.60.1.71139) · [Build 71139 turn-ins](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/turn_ins.json)

The review covers 65 quests. Each has matching server rewards across at least two builds and a player turn-in that recorded the entire six-faction payout. For 42 quests the receipts span multiple builds. Two stages of *Samophlange* paid 100 Ratchet each. *Blueleaf Tubers* paid 150 Ratchet, and *Gritty Business* paid 100 Gadgetzan. The review excludes mixed turn-ins, Diplomat bonuses and odd base values that require additional rounding evidence. [Reviewed quests and builds](../scripts/forever-cartel-quest-rewards.csv) · [EG Link collection method](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/DATASETS.md#turn_ins)

To rebuild the review, use `quests.enUS.json` and `turn_ins.json` from the 11 live builds in the [December 14 review](reputation-audit.md#reproducing-the-counts). Pass the build 71139 positive quest reward table and the same Forever SQLite database used for normal extraction.

```sh
python scripts/forever_cartel_quests.py data/wowf public/data/forever forever.sqlite QuestFactionReward-71139.csv --out cartel-quest-rewards.csv
```

## Allied city rewards

The Forever turn-in for *Old Fire-Eye* gave a level-28 Undead paladin 169 Undercity, 112 Orgrimmar, 56 each for Horde, Thunder Bluff and Darkspear Trolls, and 150 Earthen Ring. The quest offers 150 Undercity and 75 Orgrimmar directly. Each capital also shares a quarter of its direct award with the other cities. Quest Relay combines these amounts once per recipient. The reward card shows the possible whole-point change when the underlying share includes a fraction. [Quest packet and turn-in](https://efficient.games/wowf/quests/id95140) · [Build 70938 receipts](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.70938/turn_ins.json)

The capital review identified 191 Horde and 72 Alliance quests. For example, *A Dark Threat Looms* (199) grants 100 Ironforge and 25 each to the other three capitals and Alliance. The umbrella factions, Horde and Alliance, receive these shared gains while below Revered at hand-in. The four capitals on each side can continue receiving shares. The calculations use ordinary base rewards. [Reviewed quests and receipt builds](../scripts/forever-city-quest-rewards.csv) · [Alliance quest](https://efficient.games/wowf/quests/id199)

To reproduce the review, run `python scripts/forever_city_quests.py <EG-Link data/wowf> public/data/forever <forever.sqlite> <71139 QuestFactionReward CSV>`. It verifies the visible city family and sharing modifiers, matches consistent quest packets across builds, and checks the complete per-faction receipt. A single-city packet requires near-level receipts from two builds. A multi-city packet can also qualify with a complete receipt where the combined amounts distinguish the two awards. Diplomat and Human observations, recurring quests, mixed losses and disagreements are excluded from this manifest. [Recorder format and license](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233)

## Diplomat

The Forever Legacy talent *Diplomat* increases reputation gains by 2% per committed rank, up to 10%. The addon reads the rank when the character is synced. At rank five, *The Scrimshank Redemption* pays 110 Gadgetzan and 55 to each eligible cartel faction. A character starting at 2,890 Gadgetzan reaches Friendly with that hand-in. A guide generated without a talent reading uses the base award of 100. [Forever spell and rank values](https://www.wowhead.com/forever/spell=1225485/diplomat) · [Recorded rewards](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf)

The quest review found 52 one-time turn-ins with matching ordinary and trained payouts. Each entry has complete faction changes, a gain that distinguishes the talent from ordinary rounding, and observations spanning at least two builds. Standing limits still apply to each recipient. Other quests use their catalog payouts until their bonus is verified. Run `python scripts/forever_diplomat.py <EG-Link data/wowf> public/data/forever` to reproduce the list. [Quests, ranks and builds](../scripts/forever-diplomat.csv)
