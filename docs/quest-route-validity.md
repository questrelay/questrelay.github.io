# Quest validity in generated routes

The route audit covers every quest shipped with Quest Relay. It distinguishes a quest the planner can complete from pickup, a quest it can finish using the character's inventory or log, and a quest it withheld in the tested conditions.

## December 18 quest prerequisites

The original catalog used Classic quest 2521 for *To Serve Kum'isha*. Its record had the correct name, giver and sphere, but no required turn-in. Checking that guide against the same record missed the problem. Forever uses [quest 93685](https://www.wowhead.com/forever/quest=93685/to-serve-kumisha).

Start with *Draenethyst Crystals* at Magtoor in the Swamp of Sorrows. *The Visiting Mage* takes you to Azore Aldamort in Desolace. Complete *Notes on Draenethyst*, bring *Abridged Notes on Draenethyst* back to Magtoor, and watch the vision in [Visions of Another](https://www.wowhead.com/forever/quest=93679/visions-of-another). Turn in [The Found One](https://www.wowhead.com/forever/quest=93684/the-found-one) to Kum'isha in the Blasted Lands. He can then offer the sphere quest. The separate Imperfect Draenethyst Fragment quest remains available independently.

The initial correction restored 13 quests, retired two obsolete IDs and corrected the required turn-ins on 56 previously listed quests. For example, [Smuggler's Paradise](https://www.wowhead.com/forever/quest=95288/smugglers-paradise) follows either *The Goblin Trader* or *A Few Furs for Friz*, depending on faction. Both branches leading to *Twilight No More!* must be finished before pickup.

After the [Factoruide issue review](factoruide-issues.md), the [catalog replay](quest-route-coverage.csv) exercised 5,014 quests across 63,932 scenarios and 89,719 exported guide steps. No route violated the tested rules. In at least one scenario, 4,788 quests produced a hand-in. The other 226 were withheld under the tested conditions. Both factions could progress through each Draenethyst stage with its prerequisites, and the planner withheld every follow-up when the previous turn-in was missing.

### Wowhead review of the 90 flagged quests

The [quest-by-quest review](quest-wowhead-review.csv) covers the original 90 quests and each proposed predecessor. It links 211 distinct Wowhead Forever quest pages. Each row records what the page, its quest links or players' reports show and how the planner treats the proposed link. The comparison used [Factoruide 4135357](https://github.com/brouznouf/factoruide/tree/4135357e4f693e309804a3d38035ab3ece232095/data) and [Efficient Games' Forever recordings](https://github.com/JIVESCORP/eg-link-output-wowf/tree/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf) alongside Wowhead. The decision applies to the flagged link. A quest can have other conditions.

| Decision in the CSV | Quests | Effect on new guides |
| --- | ---: | --- |
| `require` | 27 | Wait for each listed turn-in. For example, [This Land Was Their Land](https://www.wowhead.com/forever/quest=98230/this-land-was-their-land#comments) needs both the spellbook and Defeat Nek'rosh. |
| `order` | 22 | Wait for the earlier turn-in as a precaution. The later quest database specifies this order. Evidence varies across the quest pages and the exact server checks remain unconfirmed. |
| `alternative` | 4 | Accept one matching introduction. Both [Gelkis](https://www.wowhead.com/forever/guide/reputation/gelkis-clan-centaur-quests-quartermaster-rewards) and [Magram](https://www.wowhead.com/forever/guide/reputation/magram-clan-centaur-quests-quartermaster-rewards) repeatable deliveries follow their clan's Buying Friendship quest. |
| `history` | 6 | Recognize extra completion IDs from character sync. Keep separate class and faction exchanges, including Deliana's and Mokvar's versions of [Bodley's Unfortunate Fate](https://www.wowhead.com/forever/quest=9032/bodleys-unfortunate-fate). |
| `restore` | 3 | Restore the missing prerequisites for the two versions of Get to the Roots of It and for [Eye of Mugg](https://www.wowhead.com/forever/quest=94982/eye-of-mugg#comments). |
| `keep` | 28 | Retain the existing behavior. Examples include separate racial quest lines, replacement items and [an escort that requires an active quest](https://www.wowhead.com/forever/quest=93125/going-home#comments). |

The eight restored quests are both faction versions of Beneath Nordrassil, News to Farholde, Hunting the Hunters, Preventative Measures, Abominable Magics, Clerical Quarantine and [Foreman's Plight](https://www.wowhead.com/forever/quest=95943/foremans-plight). For the last one, the guide sends the player to the crate at 51.11, 57.33 in Riverglades and back to Bertrand Ironbrow before High Stakes. [Rekindle](https://www.wowhead.com/forever/guide/cozy-sleeping-bag-locations-rewards) comes after Stepping Stones and remains optional for the sleeping bag.

For the 62 affected quests, the planner withheld the offer in all 80 applicable faction scenarios with no prerequisite history. All 12 additional precautions passed both checks in every eligible faction. The planner withheld the pickup without the preceding turn-in and planned the quest from pickup to hand-in with it. Live server requirements can differ from the evidence used to build those checks.

The raw comparison still reports 32 quests. These are the 28 retained cases, three restored cases and Horde turn-ins that belong to a separate offer for Bodley. The audit checks the exact proposed IDs so new suggestions for a reviewed quest still appear under `unreviewedPredecessors`.

### Twelve additional precautions in new guides

These 12 rules are included in the 22 precautionary decisions above. Questie lists 11 of the links. A manual entry in the later Factoruide snapshot supplies the Sen'jin link. The planner waits for each listed hand-in before scheduling a new pickup. This can add an extra quest or delay a pickup the server would already allow. A follow-up already in the character's log can still proceed.

To test an individual link, check the NPC or object at the right level, class and reputation. See whether the follow-up appears when you turn in just the listed quest. A report that the follow-up was already available would also be useful.

| Follow-up | Earlier turn-in used by the planner | What remains unclear |
| --- | --- | --- |
| [A New Need for Shadow Protection](https://www.wowhead.com/forever/quest=92754/a-new-need-for-shadow-protection) | [Broken Tears](https://www.wowhead.com/forever/quest=1369/broken-tears) | Does Friendly standing suffice for the potion request? |
| [Call of Water](https://www.wowhead.com/forever/quest=94495/call-of-water) | [Call of Water](https://www.wowhead.com/forever/quest=94494/call-of-water) | Can a shaman skip this trainer's referral? |
| [Water Sapta](https://www.wowhead.com/forever/quest=94616/water-sapta) | [Call of Water](https://www.wowhead.com/forever/quest=94501/call-of-water) | When can a shaman request a replacement? |
| [The Sharpest of Blades](https://www.wowhead.com/forever/quest=95184/the-sharpest-of-blades) | [Stuff 'Em and Stick 'Em](https://www.wowhead.com/forever/quest=95156/stuff-em-and-stick-em) | Are the two training jobs independent? |
| [Out in the Field](https://www.wowhead.com/forever/quest=95329/out-in-the-field) | [Saving Sunnyglade](https://www.wowhead.com/forever/quest=94877/saving-sunnyglade) | When does Brant first send a player to Cornelius? |
| [High Stakes](https://www.wowhead.com/forever/quest=96009/high-stakes) | [Foreman's Plight](https://www.wowhead.com/forever/quest=95943/foremans-plight) | Can the foreman request lumber before his crate is back? |
| [A Miner Problem](https://www.wowhead.com/forever/quest=96015/a-miner-problem) | [The Western Front](https://www.wowhead.com/forever/quest=94886/the-western-front) | Can players go straight to Riftan for this job? |
| [Wound Dressings](https://www.wowhead.com/forever/quest=96081/wound-dressings) | [Saving Sunnyglade](https://www.wowhead.com/forever/quest=94877/saving-sunnyglade) | Does the quest open from standing, a different hand-in or both? |
| [Forgotten Loa Idols](https://www.wowhead.com/forever/quest=97225/forgotten-loa-idols) | [Report to Sen'jin Village](https://www.wowhead.com/forever/quest=805/report-to-senjin-village) | Can a new character go directly to the village? |
| [Swelling Forces](https://www.wowhead.com/forever/quest=98013/swelling-forces) | [Return to Onu](https://www.wowhead.com/forever/quest=950/return-to-onu) | Does Arbal require Onu's chain or can the two simply be done together? |
| [Old Habits](https://www.wowhead.com/forever/quest=98223/old-habits) | [From the Ashes](https://www.wowhead.com/forever/quest=98221/from-the-ashes) | When does the spellbook become clickable? Players found it with Defeat Nek'rosh still active. |
| [Show of Force](https://www.wowhead.com/forever/quest=98407/show-of-force) | [Encroaching Gnolls](https://www.wowhead.com/forever/quest=244/encroaching-gnolls) | Is the report to Deputy Feldon optional? |

A separate report on [Something's in the Water](https://www.wowhead.com/forever/quest=96084/somethings-in-the-water#comments) describes a missing offer after the three known steps. The planner now includes those steps. Another condition may still apply.

## December 15 reputation replay

The [reputation methods](reputation-methods.md) describe which dungeon clears, kills and hand-ins count toward a goal. The [evidence review](reputation-audit.md) explains how much of that behavior could be checked against live observations. All 53 level 60 faction test guides passed route checks and preserved their 16,448 steps on addon export and reimport. With empty bags and no quest history, nine reached Exalted, including Timbermaw Hold and the Argent Dawn.

The catalog replay checked 4,818 quests across 60,796 scenarios and 86,665 steps. Of those quests, 4,592 produced a hand-in in at least one scenario. A separate run checked 340 mixed guides and 44,984 steps. Both passed all tested rules. The [coverage report](quest-route-coverage.csv) identifies which scenarios required materials, prior progress or an active quest.

## December 13 dungeon replay

The planner now routes each Dire Maul and Scarlet Monastery wing separately. *Into the Scarlet Monastery* and *In the Name of the Light* each have bosses in the Library, Armory and Cathedral. The guide records the bosses credited in each wing and schedules the hand-in once the character has all four kills.

The five added Forever party dungeons have 28 reviewed quest records. In Alcaz Prison, the two factions have separate prerequisites for their naga hunt. For the Alliance, Sully offers *A Bit of Wet Work* at the Theramore graveyard. In Shaper’s Terrace, *Mapping the Way Forward* uses the cartographer’s kit at five landmarks. [Recorded Forever quests](https://github.com/JIVESCORP/eg-link-output-wowf/blob/d74e924305bd6b602a99ee6973e0d3b0c6b6ea89/data/wowf/1.60.1.71346/quests.enUS.json) · [Alcaz Prison quests](https://www.icy-veins.com/wow-forever/alcaz-prison-quests) · [Sully’s quest-giving spawn](https://db.icy-veins.com/wow-forever/npcs/260271) · [Shaper’s Terrace quests](https://www.wowhead.com/forever/guide/the-shapers-terrace-dungeon-overview-location-rewards)

The planner can continue *Digestible Research* from the character’s active quest log. Its starting journal beside the entry pool in Shaper’s Terrace still lacks a verified object ID. The Barrow Deeps and Hyjal Summit currently have clear-only runs. [Journal location](https://www.warcrafttavern.com/forever/guides/shapers-terrace-quests/)

The catalog replay checked 4,811 quest IDs across 60,700 scenarios and 86,213 steps. With the required prerequisites, 27 of the 28 reviewed dungeon quests produced a hand-in starting at pickup. The mixed-route replay checked 340 guides and 45,202 steps. Both replays passed every checked rule. [Coverage by quest and faction](quest-route-coverage.csv)

## December 4 route replay

With *Proving Allegiance* active, the guide now includes the *Candles of Beckoning* exchange at the crate beside Gunther. A character carrying a candle goes straight to Lillith's Dinner Table on the smaller island. Lighting the candle summons Lillith Nefara. After the kill, return to Gunther. [Crate exchange](https://www.wowhead.com/forever/quest=431/candles-of-beckoning#comments) · [Proving Allegiance](https://www.wowhead.com/forever/quest=409/proving-allegiance#comments)

Two Horde laboratory exchanges appear in the ledger without a separate hand-in. Chemist Fuely's parent quests already send the player to gather raw slime, exchange each sample at the Undercity equipment, open the tested sample, and deliver five good results. The red bowl handles Felwood samples and the green bowl handles Un'Goro samples. An unopened tested sample can contain junk. [Testing for Corruption](https://www.wowhead.com/forever/quest=4661/testing-for-corruption-felwood) · [Testing for Impurities](https://www.wowhead.com/forever/quest=4561/testing-for-impurities-ungoro-crater) · [Players' bowl descriptions](https://www.wowhead.com/forever/quest=4293/a-sample-of-slime#comments)

The per-quest run exercised 60,976 scenarios and replayed 85,491 emitted steps across 4,784 quest IDs and 6,295 eligible quest/faction pairs. It found zero violations of the checked rules. Each ID appears once in the breakdown below, using its earliest successful scenario on either eligible faction.

| First scenario that produced a hand-in | Quest IDs |
| --- | ---: |
| Starting at pickup with the required character eligibility | 3,802 |
| Starting with the needed materials | 565 |
| Starting with the quest already active | 20 |
| Planning alongside a parent quest or dungeon | 3 |
| Starting with an explicit client-ready hand-in | 180 |
| No hand-in in the tested scenarios | 214 |

Of the 214 IDs without a separate hand-in in the replay, 149 depend on a live event or encounter, 41 fell outside the selected level-60 goals, nine are optional exchanges or dungeon interactions, and four are performed within another quest. Five are marked unused, disabled or placeholders. For six, the available sources still leave an offer, contact or waypoint unverified. The [coverage table](quest-route-coverage.csv) records the scenarios exercised for each faction.

Four timed escorts now reach a hand-in from pickup in the replay. The guide walks with Mist, Shay, Ringo or Kerlonian until the escort objective is complete. Five paid libram enchantments in the Burning Steppes no longer appear in a leveling-only replay, even with the materials in the bags. Each costs 30 gold and awards zero XP. [Libram exchanges](direct-item-exchanges.md)

The mixed-route sweep generated 340 guides across all 56 playable race/class combinations and replayed 43,748 steps covering 1,475 distinct quests. It found zero violations of the checked rules.

## Review of the remaining 215 quest IDs

The [quest-by-quest review](quest-hand-in-review.csv) covers every ID left after the candle-crate fix. Each row links to its Wowhead Forever page and records what the quest text and available player comments establish, what the planner did, and which facts remain uncertain. The review changed the shipped data for 137 of the 215 quests. The focused replay exercised 2,609 scenarios across 284 eligible quest/faction pairs. Captured Forever quest definitions were available for 141 of the 215. These can confirm a cost or base reward. The NPC present in a player's current instance and the realm's event phase still need live confirmation. [Captured quest definitions and turn-ins](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf)

- A level-10 dwarf priest picking up *Desperate Prayer* in Darnassus now travels to High Priestess Laurena in Stormwind's Cathedral of Light. The old route looked for a different priest. [Desperate Prayer](https://www.wowhead.com/forever/quest=5640/desperate-prayer#comments)
- Twenty-four of the 32 Alliance and Horde signet exchanges had a wrong officer. For example, Officer Porterhouse can offer the Stormwind ten-signet quest, and Officer Maloof takes the signets. Signet exchanges require the officer to be present. Material donations also require an open realm quota. Historical databases give conflicting upper levels for eight supply-box exchanges. The planner retains the documented minimum levels while the Forever upper limits remain unverified. [Stormwind signets](https://www.wowhead.com/forever/quest=8837/ten-commendation-signets)
- The Scourge investigation directions now keep players in the capital that offered their quest. Summoning your own Shadow of Doom costs eight Necrotic Runes, and the crystal left by a Pallid Horror is temporary. In Ashenvale, the two token deliveries identify the battlefield commanders and the between-battle inns recorded for each faction. The realm's current event state still determines where to go. [Shadows of Doom](https://www.wowhead.com/forever/quest=9085/shadows-of-doom#comments) · [Ashenvale event hotfix](https://news.blizzard.com/en-us/article/24030413/hotfixes-january-8-2024)
- Warlocks entering Shadow Hold get a reachable tunnel waypoint and directions to Ulathek or Ur'dan. The route budgets six gold for three Shadowy Potions if needed and 150 gold base price for the stardust. It tracks the disguise for 20 minutes during a generated trip. The addon advances the drinking step on a successful cast or when it sees a sufficiently fresh disguise at the stop. An imported profile does not supply the remaining duration of a disguise already in effect. [Xorothian Stardust](https://www.wowhead.com/forever/quest=7625/xorothian-stardust#comments)
- For *Examine the Vessel*, show Highlord Demitrian either Binding of the Windseeker to receive the vessel. For *Welcome!*, the guide can name Dalia Windbreeze and Thendal Grove. Her exact delivery point remains unverified. [Examine the Vessel](https://www.wowhead.com/forever/quest=7785/examine-the-vessel) · [Welcome!](https://www.wowhead.com/forever/quest=92454/welcome)

The review also corrected XP and reputation values used to compare routes. In particular, 102 Ahn'Qiraj exchanges had positive XP estimates where the reviewed rewards give zero. For *Aurius' Reckoning*, five Forever build captures specify a reward tier and multiplier that yield **21,900 base XP**. The capture contains no player payout for that quest, so the figure remains a server-data estimate. [Forever reward calculation](https://efficient.games/wowf/quests/id5125)

## Zero-XP quests that help with another task

Lotwil's introduction in the Badlands awards zero XP. Completing it opens Lucien's 3,450-XP delivery of Cog #5 and, when the character can fight the guardian, Lotwil's 4,850-XP follow-up. The planner prices the trip to the introduction together with the delivery it unlocks. [Forever reward records](recorded-quest-xp.md)

For *Keeping Pace*, speak to Zamek and trigger the diversion. Open the plans in Rizzle's western hut while he investigates, and accept *Rizzle's Schematics* there. The guide keeps the diversion open even when the client already marks *Keeping Pace* ready. After leaving the hut without the follow-up, the planner needs a current quest-log entry to verify that the player obtained it. [Keeping Pace](https://www.wowhead.com/forever/quest=1190/keeping-pace#comments)

In Azshara, *Meeting with the Master* is a repeatable teleport from Sanath Lim-yo to the path up to Archmage Xylem. Xylem's pickup and hand-in cards explain how to get there from below the cliffs. The service itself awards zero XP. [Meeting with the Master](https://www.wowhead.com/forever/quest=3503/meeting-with-the-master)

## Quest gold on Forever

The Scrimshank Redemption pays 66 silver in Gadgetzan. A character who arrives penniless can use the payout for a subsequent flight. Ripple Delivery pays 1 gold 1 silver in Orgrimmar. New guides save the amount per hand-in so their replay retains the original budget. Forever gives the listed quest money at level 60 and disables the Classic Era XP-to-gold conversion. [Blizzard's explanation](https://us.forums.blizzard.com/en/wow/t/gold-at-60-for-quests/2405161/165)

The [payout manifest](../scripts/forever-quest-money.csv) corrects 716 amounts against matching positive rewards in at least two server-query builds collected after the hotfix. Of those, 240 amounts also have matching recorded player turn-ins. The remaining 476 have server-query evidence alone. The review preserves hand-in fees and excludes missing or conflicting money values. [Server queries and turn-in receipts](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf)

## Hammerfall and The Hammer May Fall

Tallow offers *The Hammer May Fall* until the player accepts Drum Fel’s first *Call to Arms*. Turning in *Call to Arms* permanently closes Tallow’s offer. Other Hammerfall quests can be done beforehand. When a guide visits Hammerfall before the pickup from Tallow, the reminder appears on the first quest interaction with Drum Fel. If the guide only visits other nearby quest givers, it shows the reminder at the first such stop. [Wowhead player reports](https://www.wowhead.com/forever/quest=676/the-hammer-may-fall#comments) · [Questie’s Forever quest rules](https://github.com/Questie/QuestieDB/blob/aa1d7e7294596cf50a6fd0946dfae0d969cb9623/src/corrections/Forever/legacy/classicQuestFixes.lua#L525-L531)

During sync and regeneration, a partial addon export can omit earlier turn-ins. Quest Relay carries forward confirmed completions for the same character when the catalog verifies that the quest permanently closes an introduction. This includes the first *Call to Arms*. An earlier acceptance alone leaves the player free to abandon the quest and return to Tallow.

If the guide omits the quest, search for *The Hammer May Fall* or `#676` in the Steps tab. When the saved starting profile contains *Call to Arms*, the search names the quest that blocked Tallow’s offer.

The [Hammerfall regression](../src/core/foreverQuestGates.test.ts) generates routes for every playable race and class. Completing Gor’mul’s *Hammerfall* (#655) still leaves Tallow available to Horde characters. Separate runs cover carrying Drum Fel’s first hunt and having turned it in.

All three stages share the title *Call to Arms*. If an older export lists that title as completed, every possible stage establishes that the character turned in the first Witherbark hunt. If both earlier turn-ins are known, an active *Call to Arms* belongs to the third stage. When the quest log returns a translated title, a fresh addon export checks the same entry for its numeric quest ID.

The original addon sometimes copied a quest ID from a later guide step with the same title. If an original-format export pairs the last *Call to Arms* ID with all three Witherbark objectives from the first stage, the planner keeps the stage unresolved. Abandoning the first hunt then leaves Tallow's offer available.

The addon checks the unfinished guide before it accepts a ready quest or claims a reward at an NPC. For example, bringing eight Painted Gnoll Armbands to Deputy Rainer leaves *Westbrook Garrison Needs Help!* open until its planned hand-in. The same rule protects the Horde introduction *Sergra Darkthorn* when the player already has the beaks for *Plainstrider Menace*.

When an NPC offers a quest that would close an introduction planned for later, the addon can name both quests during an earlier visit. For example, when delivering *The Perfect Stout* to Rejold Barleybrew, a player who also plans to do *Rejold’s New Brew* should turn it in before accepting *Shimmer Stout*. The reminder uses the actual NPC and quest offer, and works with automatic acceptance turned off. [Rejold player reports](https://www.wowhead.com/forever/quest=415/rejolds-new-brew#comments) · [Mountaineer Stormpike player reports](https://www.wowhead.com/forever/quest=1339/mountaineer-stormpikes-task#comments)

## Timed deliveries

The planner checks how much time remained when the addon read the quest log, how long ago that happened, and how long the route takes to reach the recipient. For *Scalding Mornbrew Delivery*, the five-minute limit starts at pickup. If the search outlasts the delivery window, the preview can replace the expired route before saving. The follow-up, *Bring Back the Mug*, remains available when an older addon export mistakenly copied the delivery timer onto it. Sync again to capture an active timer if the export lacks a reliable countdown. [Forever quest timer UI](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_QuestTimer/Blizzard_QuestTimer.lua#L62-L70)

The per-quest audit exercises every cataloged timed quest with a fresh countdown. It also checks two ready-to-deliver characters already at the recipient, one with an expired timer and one with a missing countdown. Neither can earn credit for that timed hand-in in the generated route.

## Carried quest items

The game can retain a completed objective after the player deposits the items in the bank. With four Akiris Reeds in the bags, both Horde and Alliance guides now ask for the remaining six even if the log still reports ten. For *Caught!*, the guide keeps credit for Dark Iron Geologist kills while checking how much Silk Cloth the player still carries. Exports without a readable bag inventory continue to use the quest log. An eligible worn set piece also counts toward its equipment exchange.

## Buying and completing flights

The flight step keeps its departure pin and a separate landing point. A ticket purchase leaves the step active until the character lands. A manually selected flight to the same destination counts too. The addon includes landing points for the 79 taxi destinations used by the planner, so existing guides can use their saved destination node IDs.

An outdoor walking step advances when the character reaches it alive and on foot. An instance entrance can remain the last outdoor position while the player is inside. The compass ignores that stale position when checking an outdoor destination.

For a new hearthstone binding, the addon checks where the interaction took place. Binding at Grom'gol keeps a planned Booty Bay binding open. If indoor coordinates are unavailable, a matching bind name, settlement and zone can confirm the destination.

## Outdoor combat levels in Forever

For 17 outdoor enemies, the imported level range was missing or disagreed with both a Forever NPC record and kills recorded in the same region. At level 38, a solo Alliance or Horde character on *A Taste of the Sea* can collect eyes from Murloc Oracles. The stronger Murloc Warriors first qualify at level 39 under the planner’s solo combat setting. [Oracle](https://nether.wowhead.com/forever/tooltip/npc/255898) · [Warrior](https://nether.wowhead.com/forever/tooltip/npc/256801) · [Reviewed levels](../scripts/reviewed_combat_camps.py)

Both fights for *Unfriendly Competition* become eligible at level 41. Both fights for *Unchecked Expansion* become eligible at 43. The Eastsea Bombardier objective now has a waypoint at 78.23, 34.71 in Riverglades. A player recorded that kill while working on the quest, and the location is within two yards of the Forever map point. The waypoint applies only to the kill objective. The location of a separate Silk Cloth drop remains unverified. [Bombardier](https://nether.wowhead.com/forever/tooltip/npc/257916) · [Recorded build](https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71037)

## December 2 contact and fishing checks

The Horde and dwarf shaman fire chains use separate shrines even though both maps share the same spirit and brazier IDs. The water chains also use their respective Silverpine and Westfall sites. The Westfall waypoint is the Forever quest's search area. A shaman who already has the bracers can bring them and the remaining pure water straight to the shrine. [Dwarf fire chain](https://www.wowhead.com/forever/quest=94467/call-of-fire) · [Dwarf water chain](https://www.wowhead.com/forever/quest=94502/call-of-water)

For *Raene's Cleansing*, either Ashenvale ancient can supply the Wooden Key for the Worn Chest at 54.42, 35.40. The next quest in the chain uses a separate chest that appears when a Rotting Slime dies. [Wooden Key](https://www.wowhead.com/forever/item=5475/wooden-key) · [Iron Shaft quest](https://www.wowhead.com/forever/quest=1026/raenes-cleansing)

The Blackrock Depths vault step explains the party's twelve coffer keys and Doomgrip encounter. The Lower Blackrock Spire guide includes the Roughshod Pike, Omokk's Head and the tribute pile that summons Urok. The Dire Maul East guide collects a Felvine Shard after Alzzin and seals it for Rabine in Moonglade. A player who already has the shard can seal it with the supplied reliquary in Moonglade. [Vault script](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/scripts/eastern_kingdoms/burning_steppes/blackrock_depths/instance_blackrock_depths.cpp#L844) · [Urok Doomhowl](https://www.wowhead.com/forever/quest=4867/urok-doomhowl) · [Shards of the Felvine](https://www.wowhead.com/forever/quest=5526/shards-of-the-felvine)

The terrain check compared 2,367 distinct mapped pickup and hand-in positions across 4,769 quests with up to eight nearby quest, flight or inn locations in the same zone. Twelve positions had a one-way barrier against every tested neighbor. Of 21 quests using those positions, 14 failed to generate from a nearby town or tunnel with terrain enabled and completed with terrain disabled. All 14 now generate from those same starting positions with terrain enabled. Three level-60 warlock exchanges remained unavailable under both settings. That comparison does not establish their offer or disguise requirements.

| Place | Directions used by the guide |
| --- | --- |
| Tower of Azora | Enter at the foot of the ramps and go upstairs to Theocritus or Kitta Firewind. The Forever spawn records place them at elevation 99 and the guards on multiple floors below them. [Theocritus](https://www.wowhead.com/forever/npc=313/theocritus) |
| Auberdine | Approach the inn from town. The guide distinguishes the outdoor wanted poster, Laird downstairs, Wizbang upstairs and Cerellean on the raised dock. A beach-to-pier segment on the original mesh only allowed dropping into the water. [Auberdine contacts in the World of Warcraft Atlas](https://ptgmedia.pearsoncmg.com/imprint_downloads/brady/connected/wowatlas/RegionalIndices_hr.pdf#page=17) |
| Shadow Hold | Follow the outer tunnel to the equipment room, then use the quest directions for the inner rooms. Arko’narin's escort in the original database walks to the chest and back out. The terrain showed a 95-yard drop through the ceiling on the way to the inner rooms. [Rescue From Jaedenar](https://www.wowhead.com/forever/quest=5203/rescue-from-jaedenar) · [Ulathek's room](https://www.wowhead.com/forever/npc=14523/ulathek) |
| Mazthoril | Take the cobalt rune in the back chamber at 52.65, 55.78 to Haleh's summit. The two VMaNGOS rune objects, 176164 and 176165, cast the reciprocal teleport spells 17159 and 17160. The route keeps the separate lower and upper floors. [The Matron Protectorate](https://www.wowhead.com/forever/quest=5160/the-matron-protectorate) |
| Blackrock Mountain | Loot Blackhand's Command from the Scarshield Quartermaster in the hallway outside Blackrock Spire. The former Stranglethorn pin was a recorded player kite. The current Classic database spawn projects to 34.94, 27.86 on the Burning Steppes map. [Quartermaster location](https://www.wowhead.com/forever/npc=9046/scarshield-quartermaster) |

The local terrain scan also found 206 positions without an unambiguous sampled floor and 71 contact records without a mapped position. Those cases need other evidence to distinguish missing map coverage from a genuine obstacle. The route continues to use estimates where the walking mesh cannot identify the floor.

Fishing stops now require the learned skill. *The Family and the Fishing Pole* awards its named pole at turn-in. A player without Fishing can bring or buy the tradeable Darkshore Grouper. Wizbang's two quests require Fishing 30. Nat Pagle's four catches retain their own named waters. For the Stonescale Eel writ, the guide checks the mapped ordinary fishing pools against the minimum Fishing rank for the water. The seasonal School of Tastyfish is omitted from normal routes. [Darkshore Grouper](https://www.wowhead.com/forever/item=12238/darkshore-grouper) · [Nat Pagle quest](https://www.wowhead.com/forever/quest=6607/nat-pagle-angler-extreme) · [Stonescale Eel](https://www.wowhead.com/forever/item=13422/stonescale-eel)

## December 2 spawn map checks

The addon resolves guide pins against the 50 outdoor maps by area ID, including on clients with localized zone names. A profile captured in a cave or city sub-map uses coordinates from its mapped outdoor parent. When that position is unavailable, the profile carries the area alone. For 31 identifiable interior maps, including the City of Dalaran and the Deeprun Tram, the addon reports the instance area without treating dungeon-floor coordinates as an outdoor pin. The mapping comes from the Forever client's Map and AreaTable records. [Extraction](../scripts/extract-data.py) · [In-game API regression cases](../tests/addon/zone-maps.lua)

Of 196,630 Forever spawn records, 178,673 name a zone with its own map. None of the remaining records has a mapped parent in the client's area hierarchy. The extractor preserves known instance coordinates on their original map. An outdoor waypoint from a separate interior map needs a verified coordinate transform or an identified entrance.

Deadwind Pass has a Forever map and outdoor spawns, even though no route quest lists it as its home zone. The planner can now start in the pass and compare its camps for quests from other zones. A character carrying three Buzzard Wings can finish *Barbecued Buzzard Wings* at the Sky Shadow camp near 43.2, 44.9. [Forever map and zone level ranges](https://www.wowhead.com/forever/classicplus-world-map-outro)

Two off-map destinations illustrate the limit of a zone pin. VMaNGOS places Mistress Natalia next to the Hive'Regal crystal beyond the southern edge of the Silithus map. *Into the Maw of Madness* marks the southwest tunnel at 55, 87 and identifies the final chamber. The outdoor combat limit still applies to the level-62 elite. The dirt for *Draconic for Dummies* and *rAnS0m* lies on the southernmost island across fatigue water. The collector remains unpinned because the island is outside the Tanaris map. Meridith offers her swim-speed song after *Love Song for Narain*. [Into the Maw of Madness](https://www.wowhead.com/classic/quest=8306/into-the-maw-of-madness) · [Freshly Dug Dirt](https://www.wowhead.com/classic/object=180652/freshly-dug-dirt) · [Scepter quest guide](https://www.wowhead.com/classic/guide/scepter-of-the-shifting-sands-scarab-lord-legendary-mount)

## Dungeon loot that requires an encounter

For *Hot Fiery Death*, the smith can loot the Unfired Plate Gauntlets beside the Human Remains during the first Lower Blackrock Spire visit. Malyfous Darkhammer needs the gauntlets for the next quest in Everlook. The planner checks the character's bags before scheduling another trip. [Hot Fiery Death](https://www.wowhead.com/forever/quest=5103/hot-fiery-death) · [Fiery Plate Gauntlets](https://www.wowhead.com/forever/quest=5124/fiery-plate-gauntlets)

Alliance paladins can complete *The Test of Righteousness* by collecting Whitestone Oak Lumber in the Deadmines and Jordan's Smithing Hammer in Shadowfang Keep. The guide also includes Bailor's ore and Thundris's gem exchanges. A paladin who already owns a finished component can take it straight to Jordan. [The Test of Righteousness](https://www.wowhead.com/forever/quest=1654/the-test-of-righteousness)

Warlocks can collect the three small fragments for *The Orb of Soran'ruk* from Twilight Acolytes in Blackfathom Deeps and the large fragment from a Shadowfang Darksoul in Shadowfang Keep. The guide counts fragments already in the character's bags and schedules the hand-in with Doan Karhan in the Barrens once both quantities are ready. For *Collection of Goods*, Alliance paladins need five Stratholme Holy Water, the other materials and 150 gold to pay Grimand Elmore. [The Orb of Soran'ruk](https://www.wowhead.com/forever/quest=1740/the-orb-of-soranruk) · [Collection of Goods](https://www.wowhead.com/forever/quest=7642/collection-of-goods)

For the Horde shaman quest *Elemental Aid*, completing one version of *Call of Air* unlocks the run to Razorfen Kraul. Orgrimmar, Thunder Bluff, and the Windshaper Skyborne trainer each offer a version. Both factions collect Charlga Razorflank’s Tattered Note during the run and return it to their outdoor quest giver. A shaman who already has the note can hand it in without another run. Windshaper Skyborne shamans can continue to *Storm, Earth, and Fire* after *Eyes on the Sky*. [Horde quest and trainer alternatives](https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/zones/kalimdor/thousand%20needles.lua#L162-L175) · [Forever shaman races](https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/.config/constants/races.lua#L15-L23) · [Alliance quest](https://www.wowhead.com/forever/quest=96264/elemental-aid)

Both factions can collect Atal'ai Haze in the Sunken Temple. Alliance characters return it to Muigin in Un'Goro Crater, and Horde characters return it to Larion there. Class quests can also send players into the temple for items before an outdoor hand-in. Warriors can collect Roogug's Vial of Phlogiston in Razorfen Kraul alongside the outdoor parts of their armor quests. In Scholomance, a shaman uses the supplied Divination Scryer to summon Death Knight Darkreaver. [Haze of Evil](https://www.wowhead.com/forever/quest=4143/haze-of-evil) · [Zapper Fuel](https://www.wowhead.com/forever/quest=4146/zapper-fuel) · [Vial of Phlogiston](https://www.wowhead.com/forever/item=6841/vial-of-phlogiston) · [The Darkreaver Menace](https://www.wowhead.com/forever/quest=8258/the-darkreaver-menace)

For *Blueleaf Tubers*, both factions collect the crate, manual and command stick from Mebok’s tables in Ratchet before entering Razorfen Kraul. The dungeon step explains how to summon the gopher, command it to dig and loot six tubers. A character carrying some supplies only collects what is missing. [Forever quest instructions](https://www.wowhead.com/forever/quest=1221/blueleaf-tubers)

For *The Ancient Leaf*, the hunter’s raid first makes Majordomo Executus surrender by defeating his guards. The next step tells the hunter to use the leaf if the cache awards it. The group’s loot allocation and a subsequent raid reset can affect when the player obtains it. For Narain’s goggles, ordinary Molten Core enemies also supply the item. [Majordomo encounter](https://www.wowhead.com/classic/guide/majordomo-executus-molten-core-strategy-wow-classic) · [Molten Core cache script](https://github.com/vmangos/core/blob/development/src/scripts/eastern_kingdoms/burning_steppes/molten_core/instance_molten_core.cpp#L447-L453) · [Narain’s goggles](https://www.wowhead.com/forever/item=20951/narains-scrying-goggles)

In Dire Maul North, the suit materials include tannin from the basket upstairs. The player gives Knot those materials before using the shackle key to release him. The release removes his quest-giver flag. Gordok Tribute becomes available when the tribute encounter is complete, so potion writs use ordinary sources when that encounter is unscheduled. [Ogre Tannin Basket](https://www.wowhead.com/classic/object=179499/ogre-tannin-basket) · [Knot’s release script](https://github.com/vmangos/core/blob/development/src/scripts/kalimdor/feralas/dire_maul/instance_dire_maul.cpp#L987-L1000) · [Gordok Tribute script](https://github.com/vmangos/core/blob/development/src/scripts/kalimdor/feralas/dire_maul/instance_dire_maul.cpp#L332-L349)

## Dialogue, followers and scripted creature objectives

The December 2 review screened all 820 creature objectives and three kill-credit objectives in the starting catalog, comparing the stored counters with Forever quest instructions, client dialogue objectives and available Classic scripts. It corrected 27 quests. A creature ID can record credit for finishing a conversation, examining a body, protecting someone, or reaching a landmark. The Stone Watcher and Great Bear Spirit now have dialogue steps. *Lost in Battle* directs the player to examine the Beaten Corpse. *Get the Scoop* explains how to beckon to Plucky in chicken form. [The Stone Watcher](https://www.wowhead.com/forever/quest=2954/the-stone-watcher) · [Lost in Battle](https://www.wowhead.com/forever/quest=4921/lost-in-battle) · [Plucky's scripted transformation](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/scripts/kalimdor/thousand_needles/thousand_needles.cpp#L236-L269)

In Tanaris, the player leads Tooga to Torta on foot. In Darkshore, the player inserts Gyromast's key, leads the machine to Gelkak, and fights it when it turns hostile. These follower legs stay on foot even when the player can hearth close to the destination. For *Mother's Milk*, the group engages Mother Smolderweb in Lower Blackrock Spire before the player asks Ragged John to remove the poison outside. [Tooga's follower script](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/scripts/kalimdor/tanaris/tanaris.cpp#L125-L189) · [Gyromast's machine](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/scripts/kalimdor/darkshore/darkshore.cpp#L368-L420) · [Mother's Milk](https://www.wowhead.com/forever/quest=4866/mothers-milk)

For *The Manor, Ravenholdt*, rogues can ask Mathias Shaw in Stormwind or Shenthul in Orgrimmar for the Elegant Letter. Inside the tunnel, they approach the trapped chest and leave it closed. In Mulgore, Kyle takes Tender Strider Meat and a player carrying it can go straight to the dog. On the Scourge Invasion caravan, the player presents the writ to Field Marshal Chambers for his signature. Its current availability depends on the live caravan. For Ardin Grassman in Excavation Site: Wetlands, the guide describes his platform by the Relic Guardian. His exact floor coordinates remain unverified. [Ravenholdt letter and chest](https://www.wowhead.com/forever/quest=6681/the-manor-ravenholdt) · [Kyle's Gone Missing!](https://www.wowhead.com/forever/quest=99411/kyles-gone-missing) · [Writ of Safe Passage](https://www.wowhead.com/forever/quest=9165/writ-of-safe-passage) · [Ardin's location](https://www.wowhead.com/forever/quest=95647/lost-in-the-thicket-things)

## Check a particular quest

For quests started by an item, two Forever client builds agree on 281 item IDs, the quest each item opens and the level at which the player can use it. For example, the quest record for *Partial Mystical Notes* allows level 32, but reading the scroll requires level 35. A fresh route can collect the scroll from a Skullsplitter Mystic, read it and give that same copy to Dudd Fizzlescroll. A player who already holds the scroll can start the quest from their bags. The Classic server also checks whether the starter is needed for hand-in before removing it. [Matched client records](../src/core/questStarterLevels.json) · [Forever item tooltip](https://www.wowhead.com/forever/item=213127/partial-mystical-notes) · [Classic acceptance code](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/Player.cpp#L12922)

To reproduce that comparison, export the ItemSparse table for builds 1.60.1.70862 and 1.60.1.71091, then run `python scripts/quest-starter-levels.py EARLIER.csv LATER.csv`. The tool matches each item's `StartQuestID` against the shipped catalog and retains agreements on both quest and level. An item missing from the two client tables can still have separately recorded evidence. [Earlier client table](https://wago.tools/db2/ItemSparse?build=1.60.1.70862) · [Later client table](https://wago.tools/db2/ItemSparse?build=1.60.1.71091)

- Search its ID in the [route replay results](quest-route-coverage.csv). Each eligible faction has a row. Read the assessment, the individual scenarios and any reason the candidate was withheld.
- Look up its giver, collector and objective sources in the [quest evidence table](quest-evidence.csv). The [offer comparison](quest-offer-gates.csv) records source-specific prerequisites and availability conditions.
- For quests with no upstream objective rows, the [text-objective review](quest-text-check.csv) records the work represented in Quest Relay or the evidence for a contact-only step. Named events, costs, missing recipients and supplied parcels can all affect a quest with zero raw counters.
- The [catalog findings](forever-data-findings.csv) include references to quests outside the guide, unmapped sources, unknown yields and repeatables whose farming rules have yet to be established.
- The [outdoor loot audit](quest-loot-farms.md) records which repeat-drop waypoints were replayed, which camps changed and where Forever spawn or yield evidence is incomplete.
- The [intermediate material review](quest-source-materials.csv) covers keys, bait, tools and other inputs that can be missing even when the final quest counter is present.

## What the route checks caught

*A Bijou for Zanza* used to credit a hand-in at Vinchaxa without sending the player to the altar. The planner now checks for any of the nine Hakkari Bijou colors, directs the player to use one on Yojamba Isle and consumes that copy. A player who has already destroyed it can use the completion reported by the game. [Forever quest record](https://www.wowhead.com/forever/quest=8240/a-bijou-for-zanza)

*Locating the Lost City* had the same NPC at both ends. Its new objective sends the player to the Vile Reef cavern before returning. *Philmor's Favor* directs the player upstairs to place the shipment and then downstairs to Elaine. [Locating the Lost City](https://www.wowhead.com/forever/quest=95770/locating-the-lost-city) · [Philmor's Favor](https://www.wowhead.com/forever/quest=97220/philmors-favor)

The planner checks supplied items, trainer tools, hand-in fees, mutually exclusive chains, timers, and the outdoor work attached to dungeon quests. Taming, curing and resurrection now have distinct instructions. For quests with unverified work, the addon must report the quest ready before the planner can assume the work is complete. A known, accessible collector is still required.

In *A Shred of Hope*, General Angerforge and Golem Lord Argelmach each drop a signed document. Both items display the same name. A synced bag distinguishes the two copies and the route retains the boss whose document is missing. The same ID check covers the two Bindings of the Windseeker and the four Nightmare fragments. For rescues, towers and ships that share an object name, the tracker follows the individual quest-log instruction. [Angerforge’s document](https://www.wowhead.com/forever/item=11464/marshal-windsors-lost-information) · [Argelmach’s document](https://www.wowhead.com/forever/item=11465/marshal-windsors-lost-information)

Paid deliveries use the character’s money and the reward from each completed turn-in. Two deliveries of *Refuel for the Zapping* pay 42 silver, enough for the 30-silver ring upgrade. Both ring quests also need the Brilliant Gold Ring, a Silver Bar and a Moss Agate. A full bag snapshot takes precedence over an older quest-log completion flag. The same inventory check covers the camera and photograph for *The Super Snapper FX*. [Refuel for the Zapping](https://www.wowhead.com/forever/quest=7726/refuel-for-the-zapping) · [Gnome Improvement](https://www.wowhead.com/forever/quest=2948/gnome-improvement) · [The Super Snapper FX](https://www.wowhead.com/forever/quest=2944/the-super-snapper-fx)

The 64 Dungeon Set upgrade quests can exchange armor the character is wearing. A synced equipment snapshot supplies the item ID. The guide asks the player to unequip each piece into their bags before handing it over and continues to require the other materials and payment. A worn quest item such as the Brilliant Gold Ring can also be returned, and a worn quest starter such as Noboru’s Cudgel can be used from the player’s bags. [An Earnest Proposition](https://www.wowhead.com/forever/quest=8920/an-earnest-proposition) · [Just Compensation](https://www.wowhead.com/forever/quest=8944/just-compensation) · [Noboru’s Cudgel](https://www.wowhead.com/forever/quest=1392/noboru-the-cudgel)

Two Forever client builds agree on 281 item-to-quest starter links across this catalog. All 48 Craftsman’s Writs open in the player’s bags, and the collector takes the writ alongside the merchandise. The two Squirrel Tokens can open Monty’s quests if a character already owns them. Monty still offers those quests in the Deeprun Tram and supplies the flute or carton. The 18 Duskwood Nightmare Incursion documents retain their client identities and their existing Forever availability restriction. *Welcome!* names Dalia Windbreeze as the recipient of the Thendal Grove Gift Voucher, but no verified hand-in position is available. [Forever quest text for Welcome!](https://www.wowhead.com/forever/quest=92454/welcome) · [Deeprun Rat Roundup](https://www.wowhead.com/forever/quest=6661/deeprun-rat-roundup)

## Running the checks

```sh
npm run audit:routes -- --catalog --csv=docs/quest-route-coverage.csv
npm run audit:routes -- --all-levels
node scripts/audit-quest-evidence.mjs --out docs/quest-evidence.csv
python scripts/audit-quest-prose.py --forever PATH_TO_FOREVER_SQLITE --classic PATH_TO_CLASSIC_WORLD_SQLITE --out docs/quest-text-check.csv
python scripts/audit-offer-gates.py --source PATH_TO_FOREVER_SQLITE --classic-db PATH_TO_CLASSIC_WORLD_SQLITE --csv docs/quest-offer-gates.csv
python scripts/audit-offer-gates.py --source PATH_TO_FOREVER_SQLITE --comparison-db NEWER_FOREVER_SQLITE --recordings EG_LINK_WOWF_DIRECTORY --csv work.local/quest-gate-comparison.csv
python scripts/audit-data.py --database PATH_TO_FOREVER_SQLITE --csv docs/forever-data-findings.csv
```

The single-quest run uses real quest data, terrain, contacts and helpers, and exercises each quest on every eligible faction. The mixed-route run covers playable race/class combinations, level windows, complete routes and imported logs. Both replay the generated guide after addon export. The app also checks the final step order before offering a route to save.

The Pages workflow runs both replays before publishing the web planner.

The Forever SQLite input has SHA-256 `64b05f5c05046ca404a4b81a3585a29fffbea674fdc7168a6d93c8c768ed2d14`. The CMaNGOS Classic world SQLite reference has SHA-256 `2a26513e22e617946c2a751c68d6c787931f2896a2b248c0bb8f2d63c7d69ffc`. Classic coverage applies only to IDs present in both sources.

World events, temporary NPC availability, market stock, server scripts and character changes since the last sync can still affect a live route. A successful replay means the guide satisfied the checks against that data and snapshot. An unverified prerequisite or source can also leave a selected reputation goal open.
