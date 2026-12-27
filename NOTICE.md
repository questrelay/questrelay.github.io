# Notice and attribution

Quest Relay is an independent project. Its application code is original and
released under the MIT license (see `LICENSE`).

## Addon gear comparisons

Run `python scripts/gear-data.py` to rebuild `GearData.lua` or add `--check` to
verify it. The generator checks the downloads against pinned hashes. Normal
addon packaging and the game itself use the checked-in catalog offline.

Quest Relay converts fixed equipment from the WoWSims Forever
[item database](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/assets/database/db.json)
and [additional items](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/assets/database/leftover_db.json)
using the [stat definitions](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/proto/common.proto).
The [MIT license](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/LICENSE)
is reproduced in the addon's `Data-NOTICE.txt`.

The generator also reads the pinned [spell records](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/spelldata/spells_auto_gen.go),
[set registrations](https://github.com/wowsims/forever/tree/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/common/forever)
and [weapon proc measurements](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/tools/database/overrides/weapon_procs.go).
It extracts numeric bonuses and estimates average effects without executing
upstream code. [The preset importer](scripts/gear_presets.py) checks the
pinned [Forever presets](https://github.com/wowsims/forever/tree/e877441dff80326cc98ac5c3095e1773d5a86f3c/ui/specs)
and copies numeric stat and weapon weights into the catalog. The addon
adjusts hit and expertise against boss caps without running combat simulations.
For a zero or missing rating, Quest Relay checks for the client's
[direct rating conversion](https://warcraft.wiki.gg/wiki/API%3AGetCombatRatingBonusForCombatRatingValue)
before using the default conversion.
For shields, the generator separates intrinsic block value from bonus block
value so the addon can reconcile a client reading of either the bonus or total.
For 84 random-enchantment shields it keeps the item level and intrinsic
block value. For 1,671 items the catalog also stores valid suffixes and
their stat allocations. When an enchant overlaps a roll, Quest Relay
rounds each allocation times the item's random property points divided
by 10,000, following [WoWSims](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/database.go#L729).
For 149 weapons with random bonuses, it checks the level and
suffix against the pinned database before using the weapon's speed and
damage range. Some caster suffixes have lower weapon damage, as in the
[WoWSims weapon selection](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/database.go#L581-L598).
Matching these records requires a successful live stat read.
The catalog also records 187 enchant IDs from the same two WoWSims
databases. These include 31 enchants with spell damage or healing and
14 with fixed percentage bonuses. Some enchants have both kinds of stats.
Another 13 add damage per swing or shot to the enchanted weapon.
The addon uses the enchant ID on a matching item link to fill gaps in
the client readings. It checks each reader before merging spell stats
so a complete total counts only once.

The 168 supported sets include 42 with class-specific registrations, such
as [Justice Battleplate](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/paladin/item_sets.go).
The [set importer](scripts/gear_effects.py) records their piece counts and
spell IDs, checks class restrictions and reads the corresponding numeric
effects from the pinned spells. It keeps flat rating separate from fixed
percentages. For example, four pieces of Justice Battleplate grant 12
Expertise rating and five pieces of Deathbone Guardian grant 2% Expertise.
Ability-specific bonuses still need individual evaluation.

Weapon comparisons use the pinned [Hunter Auto Shot test](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/hunter/hunter_test.go#L122-L170)
and [Assassination dagger requirement](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/rogue/talents_assassination.go#L205-L207).
The client supplies equipped item limits through its
[item API](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_APIDocumentationGenerated/ItemDocumentation.lua).
When the client omits the current Artisan's Tier unlock, Quest Relay uses
the catalog maximum of two pieces.

Six melee weapons with averaged stat buffs use the pinned
[weapon proc registrations](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/common/forever/stat_bonus_procs_auto_gen.go)
and [trigger rules](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/spelldata/resolve_proc.go#L94-L109).
The ranged and caster presets assume no melee swings. This restriction
does not apply to on-use effects. For Ragehammer, the linked Enrage spell
supplies the 6% melee speed increase alongside the attack power bonus.
The [Ragehammer test](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/common/forever/items_weapons_test.go#L608-L642)
checks both parts of that effect.

The Block adjustment follows the simulator's [shield check on equipment
changes](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/item_swaps.go#L466)
and [attack resolution](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/spell_outcome.go#L763).
The comparison applies this check to both outfits, including gear that
stays equipped when switching weapons.

Where the ID and item level agree, Quest Relay takes numeric readings from
[Efficient Games](https://efficient.games) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The generator maps the client keys in [build 71427](https://github.com/JIVESCORP/eg-link-output-wowf/blob/b0d2b4e293834cf6113b69d29aa71dfd959bb6da/data/wowf/1.60.1.71427/tooltip_scan.enUS.json)
and [build 71542](https://github.com/JIVESCORP/eg-link-output-wowf/blob/b0d2b4e293834cf6113b69d29aa71dfd959bb6da/data/wowf/1.60.1.71542/stat_scan.enUS.json)
to the addon's supported stats. It fills gaps such as Dungeon Set 2 from
the existing [Forever reward cards](src/data/reward-item-tooltips.json).
The comparison code checks the live item before using these defaults and
uses live stats for random enchantments. It adds conditional bonuses only
for the enemy and environment selected in the character's gear settings.

### Warrior gear checks

The pinned WoWSims revision above was tested using `RunRaidSim` with a
Tauren, a single boss, a 180-second encounter with 5 seconds of variation
and the Warrior test suites. Arms used the pre-raid Arms set, rotation
and talents. Fury used pre-raid Fury. Protection used its default tank
suite and the same healing model as the Protection Paladin test below.
Each trial kept enchants, buffs, talents and other slots fixed.

The helmet tests used 4,096 iterations for each seed (1425 and 6501) per
build and item. The 12 IDs were 280076, 12640, 12587, 12620, 13113, 13359,
16731, 18421, 18479, 18718, 20551 and 22407. For Horns of Varrox to
Lionheart Helm, mean Arms DPS went from 966.34 to 1,013.68, Fury DPS from
935.21 to 974.66, Protection threat per second from 1,843.59 to 1,906.31
and Protection damage taken per second from 358.70 to 346.43. These are
example builds. Percentages in the addon compare the items' scores.

With Horns equipped, Fury had 7% hit including the Devilsaur two-piece
bonus. Separate 8,192-iteration runs measured the DPS gain per point of hit
rating divided by the gain per point of attack power (AP). The following
entries are DPS for the indicated amounts added to the same character.

| Seed | Baseline | +10 hit | +30 hit | +50 hit | +50 AP | +30 hit and 50 AP | +50 hit and 50 AP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1157 | 934.910 | 948.443 | 960.110 | 971.008 | 950.988 | 976.584 | 987.644 |
| 6581 | 935.203 | 948.303 | 959.895 | 970.408 | 951.285 | 976.363 | 987.046 |

From 7% to 8%, dividing the first 10 rating's gain by the gain from 50 AP
and multiplying by five gives 4.21 and 4.07. From 8% to 12%, the next 40
rating versus the mean benefit of 50 AP at 10% and 12% hit gives 1.70 and
1.67 after scaling by 50/40. The addon uses
4.14 up to 8% and keeps the published 1.69 for subsequent dual-wield hit.
Values outside the measured range are extrapolations. The helmet check helped
identify the problem, so it is a regression check on the calibration build.
Using the pre-raid inventory and the two-piece set bonus, the installed
addon's `ItemUpgrade` matched the mean DPS ordering of all 66 Arms pairs
and 65 of 66 Fury pairs, including one tie per build. For Fury it favored
Grand Crusader's Helm (18718) over Darkrune Helm (20551). Darkrune averaged
0.32 more DPS and the winner changed between seeds.

To estimate each hand's share of dual-wield Hit above 8%, the same Fury
setup ran 8,192 iterations per seed and configuration. The first two
configurations used 30 extra Hit rating. Changing only Furious Precision
from rank 0 to rank 3 isolated the off-hand gain. Rank 0 with 130 extra Hit
rating measured the gain on both hands. All three stayed below the
[dual-wield auto-attack cap](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/spell_outcome.go#L599-L624).

| Seed | DPS at 10% main, 10% off | DPS at 10% main, 20% off | DPS at 20% main, 20% off | Off-hand share |
| --- | ---: | ---: | ---: | ---: |
| 1157 | 935.873 | 960.110 | 989.382 | 45.3% |
| 6581 | 936.000 | 959.895 | 989.332 | 44.8% |

Dividing the off-hand gain by the gain on both hands gives about 45%.
Quest Relay uses this split only for the extra auto-attack weight when
one hand reaches 27% first. The split is an approximation for other
weapons, rotations and specs. The 4.14 weight for Fury below 8% already
includes the effect of rank 3 Furious Precision in the test build.

The [Protection Warrior Pre-BiS Balanced preset](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/ui/specs/warrior/protection/presets.ts#L50-L111)
has 8.3% hit. Its 0.04 weight measures additional rating beyond the 8% cap.
To measure useful hit, the [preset test](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/warrior/protection/ep_test.go)
ran with the same Orc, shield, talents, encounter and healing model. Only
Strength, Stamina and hit rating were requested. Subtracting 33 or 13 hit
rating in bonus stats gave 5% or 7% on the character sheet. Each run requested
65,536 iterations. WoWSims measured the next 10 hit rating on 32,768 paired
samples. The preset combines threat relative to Strength at weight 0.6 with
the tank damage spike metric (TMI) relative to Stamina at weight 1.15.

| Starting hit | Seed | Threat contribution | TMI contribution | Points per hit rating |
| --- | ---: | ---: | ---: | ---: |
| 5% | 5041 | 1.0795 | 0.0216 | 1.1010 |
| 5% | 12917 | 1.0860 | 0.0070 | 1.0930 |
| 7% | 351 | 1.0598 | −0.0566 | 1.0031 |
| 7% | 9823 | 1.0839 | −0.0416 | 1.0423 |

Quest Relay uses the mean, rounded to 1.06, below 8%. The usual one-third
estimate for dual wielding above 8% remains an extrapolation for Protection.
In separate Tauren runs, Blackcrow (12651) and Unsophisticated Hand Cannon
(18460) replaced the preset ranged weapon. Each result averages 16,384
iterations per seed (1547 and 8529). The hit column excludes Blackcrow's 0.9%.

| Hit from other gear | Weapon | Threat per second | Damage taken per second |
| --- | --- | ---: | ---: |
| 6% | Blackcrow | 1,799.62 | 363.56 |
| 6% | Unsophisticated Hand Cannon | 1,787.53 | 364.80 |
| 8% | Blackcrow | 1,825.79 | 363.39 |
| 8% | Unsophisticated Hand Cannon | 1,834.23 | 364.70 |

### Dual-wield weapon comparisons

The Arms preset uses a two-hander and the Protection preset uses a shield.
Their off-hand DPS weights are zero or absent. For dual-wield comparisons,
we ran the pinned WoWSims [weapon speed calculation](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/statweight.go#L322-L408)
on each Warrior test build above with Ravenholdt Slicer (22378) and Bone
Slicing Hatchet (18737), without weapon enchants or stones. We requested
8,192 iterations per seed (413 and 8741), weighing physical damage and
pseudo-stats 0, 1, 40, 41, 43 and 44. Arms and Fury use attack power as
the reference. Protection uses the threat and TMI mix described above.

| Spec | Hand | DPS | Average damage | Seconds per swing | Shared physical damage |
| --- | --- | ---: | ---: | ---: | ---: |
| Arms | Main | 5.23 | 3.61 | 126.10 | 7.28 |
| Arms | Off | 2.45 | 0 | −22.91 | 7.28 |
| Fury | Main | 5.17 | 1.95 | 47.88 | 7.50 |
| Fury | Off | 2.98 | 0.41 | −20.03 | 7.50 |
| Protection | Main | 1.07 | 0.19 | −9.24 | 1.41 |
| Protection | Off | 0.375 | 0 | 6.05 | 1.41 |

For two weapons with known speeds competing for the same hand, the addon
replaces the preset DPS contribution with the first three terms above.
Average damage equals DPS times speed. The speed term measures the
difference from 2.8 seconds in the main hand or 1.7 in the off hand.
Shared physical damage such as Talon's +2 counts once, regardless of
which slot supplies it. With one weapon, Arms and Protection use their
original weights of 4.69 and 1.34 per point. With two weapons they use
7.28 and 1.41, including on gear that stays equipped during a swap.
Fury always uses 7.50. Missing off-hand DPS weights use the measured DPS term.

The Arms test uses [Weaponmaster](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/warrior/talents_arms.go#L269-L353)
at rank five. We held both weapons' stats fixed and varied each weapon
type from fist to axe, sword or mace for 4,096 iterations per seed.
Relative to adding 50 attack power, axes gained 127.38 points in the
main hand and 16.96 in the off hand. Swords gained 159.79 and 63.49.
One or two maces gave the same 63.01 points. These estimates assume
the preset talents and trained weapons. Below 40 weapon DPS the addon
scales the speed and Weaponmaster terms by DPS divided by 40. With two
maces it counts the larger scaled armor reduction once. This is a leveling
approximation. No simulation runs inside WoW.

Stat weights measure small changes within one setup. To compare two
one-handers with a two-hander, we also measured the difference between
the setups in WoWSims. The same pre-raid Tauren DPS builds above used
22378 and 18737 against each of 12784, 18520, 13167 and 18759. Each run
used 4,096 iterations per seed (213 and 8741), no weapon enchants or
stones, and the same boss. We repeated the pair with 50 extra attack
power to convert the mean DPS change to points.

| Build | Pair DPS | Mean two-handed DPS | DPS from 50 AP | Two-handed minus pair in points | Difference from weapon weights alone |
| --- | ---: | ---: | ---: | ---: | ---: |
| Arms | 765.00 | 875.95 | 12.44 | +446.01 | −35.02 |
| Fury | 872.91 | 792.28 | 16.16 | −249.44 | +75.08 |

The gap between the last two columns gives an estimated 481.03 points
for Arms using a two-hander and 324.52 for Fury using a pair. These
amounts scale down linearly below 50 two-handed DPS or 40 off-hand DPS.
Both sides of a swap use the same rules, including the retained weapon
when equipping or removing a shield. Protection gets no setup bonus.
These estimates use pre-raid talents and buffs. They are less reliable
while leveling or playing different builds.

For [Hand of Justice and Ironfoe](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/common/forever/items_weapons.go#L1285-L1311),
we repeated the simulator's [extra attack test](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/common/forever/items_trinkets_test.go#L1171-L1226)
using 40,000 landed off-hand swings per target family. Only Hand of
Justice triggered from the off hand. The addon estimates unbuffed auto
attacks, with no allowance for misses or special attacks in this estimate.

### Builds using both melee and spells

For six builds, the addon splits the existing hit weight between melee
and spells so that each component can stop at its own cap. The spell
portion also values temporary spell-only hit, including the loss of
useful uptime on an equipped Eye of the Beast when another slot gains hit.

These tests used the same pinned engine, target and duration as the Warrior
tests, with 4,096 iterations for each of seeds 337 and 1549. Each row uses
four trials per seed. Set physical and spell hit to 3% each (B), then raise
only physical (M), only spell (S), or both (C) to 7%, using 40 shared rating
for the last trial. Verify both percentages in `ComputeStats`. Estimate the
spell fraction as `((S - B) + (C - M)) / (2 * (C - B))` and average the two seeds.
The two differences give equal weight to adding spell hit first and last.

| Build | Seed 337 | Seed 1549 | Spell share used |
| --- | ---: | ---: | ---: |
| Enhancement, Orc Windfury | 34.523% | 34.476% | 34.5% |
| Retribution, Unsealed Wrath | 12.860% | 12.893% | 12.9% |
| Protection Paladin, default tank | 28.209% | 28.410% | 28.3% |
| Combat, Sinister Strike | 13.130% | 13.215% | 13.2% |
| Assassination, Mutilate | 16.243% | 16.138% | 16.2% |
| Subtlety, Hemorrhage | 8.204% | 8.183% | 8.2% |

Rogues use the Human pre-raid sets and default rotation. The output is
DPS except for Protection Paladin. That build combines threat and damage
taken in each trial as `TPS / 0.398145721 - DTPS / 0.025900097`, using
mean reference slopes from the two tank weight runs. For example, the
first seed gained 146.82, 57.37 and 205.24 combined points for M, S and C
relative to B. Use this experiment only to estimate the share. Its combined
gain was about 5.12 points per hit rating at 3–7% hit. The addon keeps the
original shared rating weight of 4.3812. Other gear or a different balance of threat
and mitigation can change that split.

### Calculating missing weights

The [optional runner](scripts/gear-sim.py) uses the
[WoWSims Forever stat weight engine](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/statweight.go)
for nine specs without preset weights. It runs Go tests in a trusted checkout
of revision `e877441dff80326cc98ac5c3095e1773d5a86f3c` with the Go protos
already generated in `sim/core/proto`. A Go overlay provides the extra test
files without editing the checkout. Run
`python scripts/gear-sim.py PATH_TO_FOREVER --check` to verify
[the saved results](scripts/gear-simulated.json). To update them, omit
`--check` and then run `python scripts/gear-data.py`. The conversion follows
the [WoWSims UI](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/ui/features/stat-weights/model/ep_math.ts)
and divides signed slopes by the reference slope before combining metrics.
One point of damage prevented per five seconds contributes −0.2 damage
taken per second, independent of the simulated weight of health regeneration.

Each build uses a three-minute encounter with five seconds of variation.
The runner requests 8,192 iterations per seed, averages the normalized
weights for seeds 109 and 863 and rounds to four decimal places.

- Mage uses the pre-raid Arcane, Deep Fire and Frost test builds.
  Warlock uses SM/Ruin, Demonology Shadow Brand and Destruction.
  Damage is normalized to spell damage. The inverse of the measured DPS
  gain per spell damage values direct damage from trinkets.
- Holy Paladin uses the raid healing test. Restoration Shaman uses Chain
  Heal with the pre-raid healer Priest gear, minus the wand, because the
  fixture supplies no Shaman equipment. Healing is normalized to healing power.
- Protection Paladin uses the default tank build and WoWSims'
  [default tank priorities](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/ui/sim/player/player.ts#L626-L650).
  Threat normalized to Strength and damage taken normalized to Armor
  contribute equally. This does not measure the risk of dying to a burst.

The [Restoration Druid test](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/druid/restoration/restoration_test.go)
is disabled upstream. Quest Relay instead estimates the marginal healing
gain per stat for one rank 11 Healing Touch and a full rank 11 Rejuvenation
on rotating targets. The model uses Forever spell records 25297 and 25299,
the level 60 rating conversions and full Reflection (50% Spirit regeneration
while casting). It assumes 400 bonus healing, 10% direct heal crit chance,
6,000 mana, 250 Spirit, 50 mana per five seconds and no overhealing. It
weights relative burst throughput and mana-limited healing over 180 seconds
equally. It omits other talents, mana consumables and spell downranking.

### Cross-checking player-seen equipment

Data from [ForeverDB.net](https://foreverdb.net) serves as a cross-check.
The [player-seen filter](https://foreverdb.net/items?src=seen) joins
[items](https://foreverdb.net/data/items.json) to [sources](https://foreverdb.net/data/sources-short.json)
by ID. The fourth source field must equal 1. The December 21, 2026 snapshot
contained 9,718 IDs, including 6,103 in the armor and weapon classes.
Of those, 4,624 had catalog entries, 1,410 had variable enchantments and
69 had no comparable fixed stat. Of the catalog entries, 4,604 matched the
base fields, five matched client corrections and 15 differed. Twelve of
those bonuses appear in the snapshot's equip spell descriptions. The
other three have separate evidence. [Bandalar's Grasp](https://www.wowhead.com/forever/item=278209/bandalars-grasp)
lists 98 spell power. The damage ranges for [Torturing Poker](https://www.wowhead.com/forever/item=7682/torturing-poker)
and [Iceblade Hacker](https://www.wowhead.com/forever/item=13952/iceblade-hacker)
give 19.7059 and 20.25 DPS using the midpoint divided by weapon speed.
Live client DPS takes priority over these catalog estimates.

The audit compares the base fields and any client corrections separately.
It also checks the wider catalog for missing penalties and bonus block.
The [numeric supplement](scripts/gear-reviewed.json) contains only stats
independently read from matching Wowhead Forever tooltips, including
[Half-Eaten Boots](https://foreverdb.net/item/273646-half-eaten-boots)
with 143 armor and a 100 armor penalty. For Dungeon Set 2, the exact 1% crit,
1% hit and 2% hit lines match 14, 10 and 20 rating respectively. Fractional
percentages and attack-specific effects are excluded from this conversion.

To repeat the comparison, use a fresh directory for each snapshot. The
audit caches Wowhead responses under `wh/`. For an offline run, reuse the
cache and pass `--source` to both Python scripts with a directory containing
the files named in `SOURCES` in [gear-data.py](scripts/gear-data.py).

```powershell
$cache = Join-Path $env:TEMP 'QuestRelay-Gear-Audit'
New-Item -ItemType Directory -Force -Path $cache
curl.exe -fsSL --compressed https://foreverdb.net/data/items.json -o (Join-Path $cache 'items.json')
curl.exe -fsSL --compressed https://foreverdb.net/data/sources-short.json -o (Join-Path $cache 'sources-short.json')
python scripts/audit-gear.py --cache $cache --report (Join-Path $cache 'report.json')
python scripts/gear-data.py --check
```

Use `--write` on the audit to refresh the supplement, review its diff, then
regenerate the catalog. The game and regular builds never query ForeverDB.

### Defense verification

For the December 21, 2026 snapshot, Wowhead Forever confirmed the item level
and bonus for 340 of 341 items with Defense. The [Fallen World Girdle entry](https://www.wowhead.com/forever/item=278926/fallen-world-girdle)
showed armor alone. Both [ForeverDB](https://foreverdb.net/item/278926-fallen-world-girdle)
and [ForeverChanges](https://foreverchanges.pro/item/278926/fallen-world-girdle)
list the +9 Defense on that belt.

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

The Forever tooltips for [Cap of the Scarlet Savant](https://nether.wowhead.com/forever/tooltip/item/12752),
[Leggings of Arcana](https://nether.wowhead.com/forever/tooltip/item/12756)
and [Breastplate of Bloodthirst](https://nether.wowhead.com/forever/tooltip/item/12757)
replaced the earlier Classic references. Remove cached 404 responses for
these IDs before rebuilding with an older tooltip cache.
