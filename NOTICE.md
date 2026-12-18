# Notice and attribution

Quest Relay is an independent project. Its application code is original and
released under the MIT license (see `LICENSE`).

## Quest data and maps

The Forever dungeon catalog uses Blizzard’s published instance list and client
build 1.60.1.71346. Quest objectives and rewards for the five added party
dungeons are adapted from data recorded by Efficient Games under CC BY 4.0.
Quest contacts are checked against recorded interactions and dungeon guides.
The entrances are cross-checked against Forever Dungeon Routes.
[Blizzard’s dungeon overview](https://news.blizzard.com/en-us/article/24301455/explore-the-new-dungeons-of-world-of-warcraft-forever) ·
[Efficient Games](https://efficient.games) ·
[Recorded quests](https://github.com/JIVESCORP/eg-link-output-wowf/blob/d74e924305bd6b602a99ee6973e0d3b0c6b6ea89/data/wowf/1.60.1.71346/quests.enUS.json) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ·
[Alcaz Prison quest contacts](https://www.icy-veins.com/wow-forever/alcaz-prison-quests) ·
[Forever Dungeon Routes entrances](https://github.com/Checkov23/ForeverDungeonRoutes/blob/main/ForeverDungeonRoutes/Data/Entrances.lua)

The [reputation audit](docs/reputation-audit.md), quest requirements and
reward tables use selected fields from [Efficient Games recordings through
December 14, 2026](https://github.com/JIVESCORP/eg-link-output-wowf/tree/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Quest Relay
filters turn-ins, matches the client reward tiers, and groups the results by
quest and faction.

Efficient Games recorded native flight-master offers on Forever 1.60.1.71139
under CC BY 4.0. `python scripts/recorded-taxi-itineraries.py` extracts the
station sequence for each recorded multi-stop ticket. For example, Thorium Point
offers Rog'mar via Kargath. The planner uses the catalog base fares for these
rides. Direct-fare tests also use the recordings. A personal fare quote comes
from the character's own taxi menu, and the addon rechecks the character's
Frequent Flier rank after a reload. [Recorded flights](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/flights.json) ·
[Recording format](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/DATASETS.md#flights) ·
[Blizzard’s 71139 Legacy tree UI](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_LegacySystem/Blizzard_LegacyTree.lua)

Quest Relay derives airborne times for 82 direct tickets and 23 through-tickets
from Efficient Games' Forever recordings under CC BY 4.0. Run
`python scripts/recorded-taxi-times.py` to repeat the extraction from nine
builds, 70790 through 71139. It groups normal-speed rides by the ordered
stations on one ticket and takes the lower median when at least two rides agree
within two seconds. The addon uses the direct-ticket results. InFlight's
Forever measurements corroborate the 74-second Sepulcher–Tarren Mill ride in
each direction. Its speed calculation also documents the 20% Frequent Flier
bonus. [Efficient Games recordings](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ·
[InFlight's Forever measurements](https://github.com/LudiusMaximus/InFlight/blob/38c6a71a612f9dc0b0fa756f985bc518f21d36e4/Defaults.lua#L22946-L22959) ·
[Frequent Flier calculation](https://github.com/LudiusMaximus/InFlight/blob/38c6a71a612f9dc0b0fa756f985bc518f21d36e4/Converter.lua#L374-L401)

The Forever quest database, zone metadata, NPC/object/item records, dungeon
records, reputation catalogs, outdoor walking terrain and map images under `public/data/forever/` are
derived from the [Factoruide](https://github.com/brouznouf/factoruide) project's
Forever data (`data/forever.sqlite`, `data/maps/forever/` and
`data/reputation/`).

Factoruide distributes its database compilation under **GPL-3.0**. Individual
contributions retain their original terms. The bundled license and upstream
notice describe the sources, including VMaNGOS, pfQuest, Questie and Blizzard.
[Bundled data license](public/data/forever/LICENSE) · [Upstream source credits and terms](https://github.com/brouznouf/factoruide/blob/main/NOTICE.md)

The data is transformed by `scripts/extract-data.py` into compact JSON. The
transformation is part of this repository; the source project and its authors
are credited here.

Mount Hyjal and Azshara quest data in `scripts/forever-hyjal.json` and
`scripts/forever-azshara.json`, along with the reviewed shaman and paladin
quest links and rewards, combine a selection of
[Factoruide's December database](https://github.com/brouznouf/factoruide/tree/4135357e4f693e309804a3d38035ab3ece232095/data)
with quest objectives, supplied items and rewards adapted from
[Efficient Games](https://efficient.games)
[Forever recordings](https://github.com/JIVESCORP/eg-link-output-wowf/tree/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
See [Mount Hyjal](docs/mount-hyjal.md) and the [Factoruide issue review](docs/factoruide-issues.md)
for the transformations and additional references.

The planner’s close-up outdoor terrain comes from Blizzard’s Forever minimap
textures in Factoruide’s `data/maps/forever/minimap.pack`. To rebuild these
images at the native tile resolution, run
`python scripts/map-terrain-images.py PATH_TO_MINIMAP_PACK`.
[Factoruide’s Forever map assets](https://github.com/brouznouf/factoruide/tree/main/data/maps/forever)

The in-game addon's dungeon checklist and outdoor rejoin grid are generated
from the same data by `scripts/dungeon-checklist.mjs` and `scripts/rejoin-terrain.mjs`.
The dungeon floor and zone preview textures in the addon are converted from the corresponding
Forever map images by `scripts/dungeon-floor-art.py`. The addon includes the
upstream data license.

The outdoor farm data uses Questie spawn positions and NPC respawn estimates
from Factoruide's Forever database. For Steamwheedle Cartel farms Quest Relay
checks the direct rewards against Wowhead's Forever NPC entries. For mobs with
only a listing of “stops at Honored,” the estimate ends when Friendly is complete.
Examples include [Foreman Cozzle](https://www.wowhead.com/forever/npc=4723/foreman-cozzle),
[Bloodsail Deckhand](https://www.wowhead.com/forever/npc=4505/bloodsail-deckhand),
[Brutus](https://www.wowhead.com/forever/npc=2551/brutus),
[Southsea Brigand](https://www.wowhead.com/forever/npc=3381/southsea-brigand)
and [Caliph Scorpidsting](https://www.wowhead.com/forever/npc=7847/caliph-scorpidsting).

For quest loot, Quest Relay counts distinct Questie positions attributable to a
single creature type and reachable within a 175-yard walk each way. The data
build also checks the original VMaNGOS world database (migration
`20261127164610`) for creatures summoned by scripts or spells and for timers
controlled by world events. The reviewed export records each controller ID. Recreate
it with `python scripts/quest-loot-triggers.py PATH_TO_VMANGOS_SQLITE`.
The Lurking Feral Scar, for example, can drop a hide during the OOX-22/FE
ambush. Its quest-eligible loot chance says nothing about how often an escort
passes. [VMaNGOS world database](https://github.com/vmangos/core/releases/tag/db_latest) ·
[VMaNGOS summon spell effects](https://github.com/vmangos/core/blob/development/src/game/Spells/SpellEffects.cpp) ·
[Scourge Invasion capital spawns](https://github.com/vmangos/core/blob/development/src/scripts/world/scourge_invasion.cpp#L1154-L1167) ·
[Script and event records](scripts/forever-triggered-loot.csv) ·
[Rescue OOX-22/FE!](https://www.wowhead.com/forever/quest=2767/rescue-oox-22-fe)

Arados the Damned and Judge Thelgram have only retired Purgation Isle positions
in the original world database and no positions on their Forever maps. Baron
Bloodbane has a recorded patrol point at 33.6, 20.4 in Eastern Plaguelands,
shared with both of his escorts. [Arados](https://www.wowhead.com/forever/npc=7073/arados-the-damned) ·
[Judge Thelgram](https://www.wowhead.com/forever/npc=7074/judge-thelgram) ·
[Baron Bloodbane](https://www.wowhead.com/forever/npc=10819/baron-bloodbane)

Isha Awak has one roaming spawn in the original database (GUID 15085, 109
patrol waypoints). Players describe following and waiting for this creature
off Northwatch Hold. Quest Relay counts it once when costing quest loot.
[Isha Awak](https://www.wowhead.com/forever/npc=3476/isha-awak)

The ordinary Southsea crews in Tanaris and the Barrens have additional evidence.
Quest Relay models direct gains up to 11,999/12,000 Honored with the local town
and half-rate gains for the other three original cartel towns through Exalted.
This upper-standing behavior is a Classic estimate for live Forever. A Forever
beta player observed the Ratchet cutoff and crossed it with a Bloodsail kill.
Level-60 Forever players have also reported reduced rewards for gray pirates.
[Classic farming account](https://www.reddit.com/r/classicwow/comments/hm9fb5/comment/fx3yj5u/) ·
[Direct reward cutoff](https://www.reddit.com/r/classicwow/comments/p2zqrd/comment/h8p51jm/) ·
[Forever beta Ratchet test](https://www.reddit.com/r/wowforever/comments/1wojcfx/revered_with_ratchet/) ·
[Level-60 Forever kill test](https://www.reddit.com/r/classicwow/comments/1xz1dv8/npcs_that_give_goblin_rep_on_kill_only_give_1_rep/)

On Forever, ordinary Southsea Pirates, Freebooters, Dock Workers and
Swashbucklers at Lost Rigger Cove have paid 5 Gadgetzan and 2 or 3 Powderfuse
on the same kind of kill. The planner credits the half share while the crew
still pays Gadgetzan, including the final kill that fills its estimated cap.
Whether Powderfuse continues after Gadgetzan stops paying is unknown. The
recordings identify the recipients and amounts but omit their starting standings.
[Forever kill recordings](https://github.com/JIVESCORP/eg-link-output-wowf/blob/62b0bbc6786fb719ace03c57b39f3255e908f06f/data/wowf/1.60.1.70959/creatures.json)

In Riverglades, Eastsea Buccaneers, Musketeers, Raiders and Bombardiers give
5 Powderfuse directly and half shares to the other towns and the cartel.
The planner counts these kills through Friendly, including the kill that
reaches Honored. Higher-standing payouts and respawn times are unverified.
[Eastsea kill recordings](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70938/creatures.json) ·
[Powderfuse kill rewards](https://zephras.com/forever/enUS/faction/2827/)

Water Pouch Bounty lists 10 Gadgetzan reputation per five pouches on repeat
deliveries. A live Forever player confirmed repeat gains. The upper standing is
estimated from a historical report. The repeatable Free Knot! lists 150 cartel
reputation, the Gordok Ogre Suit lists 50, and Zorbin's two repeatables list 25
each. Upper-standing payouts to individual towns on Forever remain estimates.
The giant farm uses the Ultra-Shrinker's listed 30-second cooldown and counts
the original giant spawn once when estimating how many can be farmed.
[Water Pouch Bounty](https://www.wowhead.com/forever/quest=1878/water-pouch-bounty) ·
[Free Knot!](https://www.wowhead.com/forever/quest=7429/free-knot) ·
[The Gordok Ogre Suit](https://www.wowhead.com/forever/quest=5519/the-gordok-ogre-suit) ·
[Refuel for the Zapping](https://www.wowhead.com/forever/quest=7726/refuel-for-the-zapping) ·
[Again With the Zapped Giants](https://www.wowhead.com/forever/quest=7725/again-with-the-zapped-giants) ·
[Zorbin's Ultra-Shrinker](https://www.wowhead.com/forever/item=18904/zorbins-ultra-shrinker)

Forever turn-in receipts for *Zapped Giants*, *Fuel for the Zapping* and the
repeatable *Refuel for the Zapping* include Powderfuse. A character with five
ranks of Diplomat gained 27 Powderfuse on the repeat, moving from 10,563 to
10,590 cumulative reputation while Honored. The quest lists a base reward of
25. A payment at Revered remains unverified.
[Forever turn-in recordings](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/turn_ins.json)

Selected vendor prices pair the Forever client's full lot price and quantity with a
regular merchant quote for the same NPC and item. The observations come from
Efficient Games' EG Link datasets under CC BY 4.0. Quest Relay filters these
records and checks the reference merchant's stock and offer conditions. Where a
character has a known standing, the planner can use the ordinary price recorded
for that merchant, item, lot and rank. Unsampled ranks use the base lot.
[Standing price observations](scripts/forever-vendor-standing-prices.csv) ·
[Merchant recordings](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf) ·
[Recording format](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/DATASETS.md#vendors) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Quest Relay's quest coin corrections use Efficient Games' server-query records
from at least two Forever builds collected after the November gold hotfix. The
review also checks player turn-in receipts where available. The manifest lists
the recording builds for each change. [Review manifest](scripts/forever-quest-money.csv) ·
[EG Link data](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

A level-47 player recorded 76 ordinary Bloodsail kills on Forever while Friendly
with Booty Bay. The sample included Deckhands, Mages, Elder Magi, Sea Dogs,
Raiders, Swabbies, Swashbucklers and Warlocks. Each kill gave 5 Booty Bay
reputation, cost 25 Bloodsail Buccaneers reputation and gave 2 or 3 points to
each other cartel town and the Steamwheedle Cartel. Quest Relay uses those
observations through Friendly. The payout after reaching Honored is unverified.

Quest Relay also uses observed per-kill gains from Efficient Games' EG Link data.
Recorded kills award reputation with the other cartel towns, including
Powderfuse, and with the Steamwheedle Cartel itself. A player recorded the
same recipients for a Venture Co. Strip Miner in Stranglethorn Vale. The
planner uses the Forever client's faction modifiers to estimate the average
of the whole-point gains. It uses the client's incoming rank limits except
where the Southsea evidence above supports a separate town reward.
These limits are estimates. Sources include [Venture Co. and Cozzle kills](https://github.com/JIVESCORP/eg-link-output-wowf/blob/62b0bbc6786fb719ace03c57b39f3255e908f06f/data/wowf/1.60.1.70938/creatures.json),
[Southsea pirates and Andre Firebeard](https://github.com/JIVESCORP/eg-link-output-wowf/blob/62b0bbc6786fb719ace03c57b39f3255e908f06f/data/wowf/1.60.1.70959/creatures.json),
[Venture Co. Lumberjack](https://github.com/JIVESCORP/eg-link-output-wowf/blob/62b0bbc6786fb719ace03c57b39f3255e908f06f/data/wowf/1.60.1.71091/creatures.json)
and [Baron Longshore](https://github.com/JIVESCORP/eg-link-output-wowf/blob/62b0bbc6786fb719ace03c57b39f3255e908f06f/data/wowf/1.60.1.70450/creatures.json).
Four regular Southsea pirates in the Barrens and five Wastewander bandits in
Tanaris also paid Powderfuse and the Steamwheedle Cartel. The records identify
each creature, race, faction and whole-point change. They do not record the
standing before the kill. The planner keeps its existing standing limits and
counts the cartel once when a Wastewander kill also triggers a team award.
[Barrens build 71139](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71139/creatures.json) ·
[Tanaris build 70959](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70959/creatures.json) ·
[Recording format](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/DATASETS.md#creatures)

The recorded cartel quest payouts use Efficient Games’ Forever quest queries
and player turn-ins from builds 70938 through 71139 under CC BY 4.0. Quest
Relay matches six changes from the same turn-in to the game’s faction table.
[Reviewed quest rewards](docs/observed-quest-rewards.md) ·
[Recording snapshot](https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

For seven Magram centaurs, recorded kills give 20 Gelkis reputation and cost
100 Magram reputation. Six Deadwood and Winterfall furbolgs give 5 Timbermaw
reputation. The amounts match the corresponding VMaNGOS 1.12 reward slots.
The planner uses the Classic rank limits as estimates and uses identified
Forever outdoor spawns to place the farms. Each repeated pull uses one
Questie position matched to a single-species Classic spawn within 12 yards.
Patrols, pooled positions and slots that can produce a different mob are
excluded from the estimated population. The records contain no pre-kill
standings that would establish live caps. [Magram recordings](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70888/creatures.json) ·
[Furbolg recordings](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71037/creatures.json) ·
[Classic snapshot](https://github.com/vmangos/core/releases/tag/db_latest) ·
[Creature list and verification script](scripts/recorded_clan_farms.py)

Quest Relay uses [Wowhead Forever's Runecloth records](https://www.wowhead.com/forever/item=14047/runecloth)
and individual NPC loot tables for [reviewed drop counts and quantity ranges](scripts/forever-runecloth.csv).
The [Runecloth notes](docs/quest-loot-farms.md#runecloth) describe how those observations affect estimates.

Quest Relay also uses solo corpse loot recorded by EG Link to corroborate quest-item
sources. The bundled observation list gives the item, NPC, confirmed drop count
and applicable quest. A quest ID of zero denotes ordinary loot recorded outside
an active quest context. When a creature has no mapped spawn, the list includes
an observed looting position with matching world and zone coordinates. Drop
counts establish that the item dropped. Quest Relay retains the source without a
waypoint when the recording cannot place that specific item. The additional
quest-specific farms and ground pickups are documented in the
[outdoor quest loot review](docs/quest-loot-farms.md).
To reproduce the list, run
`python scripts/quest-loot-evidence.py PATH_TO_EG_LINK PATH_TO_FOREVER_SQLITE`
with [this EG Link revision](https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf).
Quest Relay also uses observed object-opening positions from the same collection,
[Forever Scout's Wetlands egg locations](https://guide.wow4ever.se/en/objects/671892)
and supplemental object names from [Forever tooltips](https://nether.wowhead.com/forever/tooltip/object/424002).
The EG Link dataset is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

For quest requirements and contacts, Quest Relay combines recorded English client objective IDs, amounts, quest offers and hand-ins with the Forever quest text and named entity maps. The contact snapshot uses observed positions whose outdoor world and map coordinates agree. Its inputs, attribution and reproduction steps are listed in the [quest-data review](docs/wowhead-findings.md).

## Factoruide

Factoruide is a separate project by Joël Wurtz and contributors:
<https://github.com/brouznouf/factoruide>. Quest Relay does not include
Factoruide's Rust planner, its Tauri app or its Lua addon. It only reuses the
game data described above, with a new planner and a new companion addon written
from scratch.

## World of Warcraft

World of Warcraft, Warcraft and Blizzard Entertainment are trademarks or
registered trademarks of Blizzard Entertainment, Inc. in the U.S. and/or other
countries. This project is not affiliated with or endorsed by Blizzard
Entertainment. Map artwork originates from the game data and is used here for
the planner's route display.

The race portraits and class icons in `public/character-icons/` are Blizzard
Entertainment artwork from the WoW Forever 1.60.1.71139 character creation
screen. Quest Relay bundles 64-pixel crops of `CharacterCreateIcons.blp`
(file ID 1662186) and `CharacterCreateIconsC60.blp` (file ID 8200220).
The client assigns the same Skyborne portrait to both factions.

The gold, silver and copper coins in `public/money-icons/` are Blizzard
Entertainment's original 16-pixel MoneyFrame textures from WoW Forever.
[Forever MoneyFrame textures](https://github.com/Gethe/wow-ui-textures/tree/04522546e468ac33a7685d5ee5a5f47a9404da76/MONEYFRAME)

The Darkmoon Prize Ticket icon comes from Blizzard's 64-pixel texture
134481, identified by currency 515 in the Forever 1.60.1.71139 CurrencyTypes
table. The recorded Forever voucher quest pays five of these tickets.
[Currency record](https://www.wowhead.com/forever/currency=515/darkmoon-prize-ticket) · [Forever quest records](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/quests.enUS.json)

The quest hand-in item icons in `src/data/reward-items.webp` are Blizzard
Entertainment artwork from WoW Forever 1.60.1.71139. Each item uses the icon
file ID from the client’s hotfixed Item table. For 81 rewards with a blank
icon field, the Forever tooltip supplies the icon filename and the client’s
ManifestInterfaceData table identifies the texture. [Reviewed tooltip icon names](scripts/forever-reward-icon-names.csv) · [Example Forever tooltip](https://nether.wowhead.com/forever/tooltip/item/263329)

To regenerate the hand-in icons, export `Item` and `ManifestInterfaceData` with
their corresponding hotfix CSVs using the [client extraction instructions](docs/ground-mount-travel.md).
Then run `python scripts/reward-item-icons.py --tables PATH --game WOW_ROOT --casclib LIBRARY`
with Pillow installed. The script packs the reward textures from that game
installation and writes the matching item index. [Icon packing script](scripts/reward-item-icons.py)

The equipment icons in `src/data/equipment-items.webp` are Blizzard Entertainment
artwork from WoW Forever 1.60.1.71542. The addon records the texture ID reported
by the client. To rebuild the local index and sprite sheet, download
`community-listfile.csv` from [wowdev](https://github.com/wowdev/wow-listfile/releases)
and run `python scripts/reward-item-icons.py --equipment-listfile PATH --game WOW_ROOT --casclib LIBRARY`.

The fallback names in `src/data/equipment-item-names.json` use data from
[Efficient Games](https://efficient.games), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Quest Relay retains only valid item IDs and their English base names.
Run `python scripts/equipment-names.py PATH` on the
[Forever 1.60.1.71346 item hotfixes](https://github.com/JIVESCORP/eg-link-output-wowf/blob/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf/1.60.1.71346/item_hotfixes.enUS.json)
to regenerate the file.

The reward stat cards include Blizzard's item data and English in-game effect
descriptions as displayed by Wowhead for WoW Forever. Quest Relay bundles the
item's own tooltip rows, including equipment stats, restrictions, and effects.
The item cards work offline. Regenerate them from the current quest catalog with
`python scripts/reward-item-tooltips.py`. The generator caches individual item
responses locally for repeat builds.
[Forever item data for Silent Hunter](https://nether.wowhead.com/forever/tooltip/item/9520) · [Stat card generator](scripts/reward-item-tooltips.py)

Three epics named in Forever quests lack a published Forever item tooltip.
Forever build 71139 includes their item IDs and icons but no corresponding
ItemSparse rows after applying the available hotfixes.
Their cards identify the Classic Era reference, whose armor, base attributes
and vendor prices agree with the Factoruide catalog. The Forever server's
exact item stats remain unverified. [Cap of the Scarlet Savant](https://nether.wowhead.com/classic/tooltip/item/12752) · [Leggings of Arcana](https://nether.wowhead.com/classic/tooltip/item/12756) · [Breastplate of Bloodthirst](https://nether.wowhead.com/classic/tooltip/item/12757)
