# Quest Relay

A simpler, visual World of Warcraft leveling planner for **WoW Forever**.

[Generate your route online](https://questrelay.github.io/). Guides are calculated and saved in your browser. You can export a guide to keep a backup or use it with the in-game addon.

Quest Relay plans a route around your character and the content you choose.
Follow the route on a map, read each step and track your progress in **Journey**.
A companion addon brings the same route into the game.

This is an independent project. It reuses Factoruide's **quest data only** under
GPL-3.0; the app, planner and addon are new. See [NOTICE.md](NOTICE.md).

![A Human Warrior guide with the current quest step beside its route through Elwynn Forest](docs/guide.png)

## What is in this first version

- **Desktop setup** — connect your WoW folder, install the addon and choose a character.
- **Journey** — level and XP, guide progress, current step and upcoming steps.
  Open **Map** or **Insights** for the route, XP breakdown and level curve.
- **Character** — equipped items with tooltips, stats, quest log, professions
  and hearthstone from the latest addon sync.
- **Guide generation** — character, professions, preferred/excluded zones,
  specific dungeons and reputation goals. It builds a greedy route first, then
  keeps trying variations and keeps the best one; **Save guide** takes what
  is on screen at any point.
- **A guide you can read** — every accept, kill, collect, use, turn-in, travel
  and dungeon step, grouped by zone, searchable and filterable.
- **Flight paths, boats and zeppelins** — the route compares walking with
  faction-accessible flight and transport connections. A trip can include a
  flight to Ratchet, a boat to Booty Bay and a walk to the quest giver.
- **Hearthstone** — the planner can bind during an earlier visit and hearth back
  when the return trip saves time, including the inn detour, cast, cooldown
  and travel from the inn. When a flight from the inn saves time, the guide
  includes the boarding and landing steps in its comparison and shows the flight.
- **Reputation goals**: pick factions and a target (Friendly, Honored, Revered
  or Exalted). Only factions your race can actually gain reputation with are
  offered, so a Horde character never sees Stormwind or Ironforge. Quests
  awarding them are favoured during leveling. At the selected level, the planner
  schedules remaining quests and repeatable turn-ins before grinding. It moves a
  grind earlier when waiting would lose points that later sources cannot recover.
- **Progress tracking** — mark steps done, jump to a step, reset, and sync your
  real level/quests from the addon.
- **Guide library** — set an active guide, clone, export/import `.questrelay.json`,
  and keep every version you generate.
- **In-game addon** — current step, next steps, progress bar, compass,
  world-map pins, automatic quest progress, profile export, `/qr` commands.
- **Local-first storage** — guides, progress and settings stay on your machine.
  Backup and restore as one JSON file.
- **Desktop + web** — one React app; Tauri adds the WoW folder, addon install and
  automatic profile sync. The browser build works without either.

![The web planner welcome screen with the Create my first guide button and optional addon download](docs/welcome.png)

![Route preferences with Honored selected as the Stormwind reputation goal](docs/preferences.png)

![Alden’s progress toward level 10, the current quest turn-in and the next four steps](docs/dashboard.png)

![The Addon connection tab with downloads, a button to copy the active guide, and in-game commands](docs/addon.png)

Use the double chevrons at the bottom of the sidebar to collapse or expand it. [View the Settings screen](docs/settings.png).

## Quick start

### Browser build

On the website, choose **Create my first guide** to pick your character and route preferences. The **Addon** page has the optional in-game download.

Requirements: Node.js 22+.

```sh
npm install
npm run dev
```

Open the printed URL. The Forever data is already in `public/data/forever/`.
To build the static site:

```sh
npm run build
# serve dist/ with any static file server
npm run preview
```

The browser cannot read your WoW folder. Import a character profile by pasting
the text from `/qr profile`, and download the addon zip from the Addon page.

### Desktop app

Quest Relay for Windows x64 includes the desktop planner and the in-game guide addon. [Download the portable ZIP or a Windows installer from GitHub Releases](https://github.com/questrelay/questrelay.github.io/releases/latest).

- **Portable ZIP** — Extract the entire `-portable.zip` into a folder you can write to and open `Start Quest Relay.cmd`. Your guides and settings live in the `Data` folder beside the launcher. Close the app before moving the whole folder. The portable app uses the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download).
- **Windows installer** — Run the `-setup.exe` or `.msi`, then open **Quest Relay** from the Start menu.

To move existing guides between editions or PCs, use **Settings → Data & backups → Export backup** in the original copy, then **Restore backup** in the new one.

Before upgrading from v0.0.2 or earlier, open **Settings → Data & backups → Export backup** in the desktop app and close it. After installing the new version, use **Restore backup** to bring over your guides, settings and progress. Browser saves on the same site migrate automatically.

In either edition, use **Settings → Install / update addon** to update the in-game guide.

### Personal farming estimates

While you follow a solo outdoor kill, collection or reputation step, the addon times consecutive kills of the listed enemies. The interval includes looting, moving between pulls and short recovery breaks. Six consecutive kills give five intervals, enough to start using your average for similar enemies. The planner keeps separate averages for enemies near your level and those six or more levels below you.

To use these measurements on desktop, type `/reload` in WoW or log out, then sync the character. On the website, paste a fresh `/qr profile` export. Check **Solo farming** in the **Character** step when creating or regenerating a guide. Existing guides keep their original estimates.

### Building the desktop app

To build the desktop app from source, you'll need Node.js 22+, Rust 1.82+, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS
(Windows: WebView2 and MSVC build tools).

```sh
npm install
npm run desktop:dev      # development with hot reload
npm run desktop:build    # release installers in src-tauri/target/release/bundle
npm run desktop:portable # Windows x64 portable ZIP (requires Python 3)
```

On Windows the desktop app can find a World of Warcraft install containing
`_forever_` or `_classic_beta_`, install the addon into
`<client>/Interface/AddOns`, and read your profile from
`WTF/Account/.../SavedVariables/QuestRelay_Guide.lua`.

### Finding your character and guide

**My guides** opens first once you have a saved guide or character. Select a saved
guide to open **Journey**, then choose **Character**, **Map** or **Insights**.
Use **Open guide** for the full step list. Selecting a character with several
guides opens their active guide or the one with the most recent activity.
Use the guide picker to switch between them. Browsing leaves the addon's active
guide unchanged. Choose **Follow this guide** to change it.

The list comes from this device's guides and saved profiles. Sync each character in
the desktop app or paste their `/qr profile` export on the website. Quest Relay keeps
the latest profile for each character locally, including alts without guides.
Forever profiles include the character's first and last name. If a name is
missing its surname, update the addon and sync that character again. Older guides
with the same game ID pick up the full name without losing progress.

Select an alt without a guide to open **Character** directly and start a guide
from there. Hover over or tap an equipped item for details. If an older profile is
missing item details, update the addon and sync again.

Profession cards show trained skill and any active bonus reported by WoW.
The planner uses their sum for skinning, fishing and gathering nodes. For
example, 300 Skinning with a +10 bonus qualifies for a 310-skill Core Hound.
Sync while your gathering gear or lure is active. Earlier addon exports
provide the trained rank only.

In **New guide → Your journey → Training**, choose routine class trainer visits and select
profession cards. Selecting a card includes its optional quests. Turn on
**Skill target** to set a base skill from 1 to 300. For training alone,
turn off **Quests** on that card. The guide groups eligible class lessons
at trainer visits as you level. Profession steps identify a trainer, book or
quest for the next rank, then give gathering or crafting work for skill points.
The addon tracks the base skill reported by WoW. Craft counts, reagent acquisition
time and skill gain chances vary. Check the guide for the highest planned skill
and any missing source. [Forever training coverage](docs/forever-training.md)

### Choose a different starting position

When creating or regenerating a guide, open **Generate → Change start**.
Choose a zone or city, then click the map, enter X and Y coordinates from
0 to 100, or pick an available flight point or innkeeper. Select **Use this
start** to plan from that spot. Travel to the starting point is excluded
from the estimate.

The guide remembers this choice when you regenerate it. **Reset start** goes
back to your character's location. Your synced profile stays unchanged.

### Replay travel on the map

Open a guide, select **Steps**, and press **Play**. The turquoise marker follows
the approach to the selected step, starting from the guide's chosen position
for step one. Switch between **Zone** and **Atlas**, pause, or change **Speed**
without losing your place. Selecting a different step stops playback. Previewing
a route leaves your saved progress alone.

At **1×**, the marker runs at 7 yards per second. On eligible ground, a mount
confirmed in the guide's addon profile raises that to 11.2 yards per second
for a +60% mount or 14 for a +100% mount. The replay allows time to mount
and dismount. It also accounts for swimming, escorts, scheduled departures,
and travel after landing. Dashed turquoise lines show flight and vessel paths.
The clock estimates travel for the current step. Quest work and combat get
a brief pause. Unmapped ground and manual transfers are skipped.

### Compare or edit a saved guide

In **My guides**, choose **Compare** to see how two routes perform against
their level, dungeon, reputation and profession goals. Open a guide's **Steps** tab,
select a step, and choose **Edit a copy** to attach a personal note.

For a newly generated route with a reproducible sequence, **Change quest
order** lets you move adjacent independent quests or exclude one. The
planner recalculates the result and checks your goals before you save.
Older guides and linked quest steps still support notes. **Save edited copy**
opens a separate guide. Choose **Use this copy** when you're ready to follow
it. Edited copies carry their notes, completed steps and cursor into the addon.

## Using the addon

On a **Run** step, the tracker advances when the dungeon quest work listed for
that visit is complete. Open **Details** to see which quests are done. A quest
that is ready to turn in counts, so you can follow the next step out of the
instance. For a clear-only run, the addon can recognize the final boss in
supported dungeons. Use **Mark done** if you choose to leave objectives behind
or the client cannot confirm the clear.

At the planned merchant the tracker shows the outstanding
quantity and the price of the lots needed. In **Settings → Automation** you
can enable **Automatically buy planned training** and set the character's
allowance in copper. Exact, verified Apprentice Riding offers are supported
at four trainers. Other lessons are bought manually. [Riding trainer coverage](docs/riding-quests.md)

### Desktop (automatic)

1. Settings → choose the World of Warcraft folder.
2. **Install / update addon**.
3. **Write guides to game** (also happens automatically when the active guide
   or progress changes).
4. Restart the game once if it was already running.
5. In game: `/qr`.

### Browser

1. Addon page → **Download addon files** (a zip with
   `QuestRelay_Guide` and `QuestRelay_Data`).
2. Extract both folders into `Interface/AddOns`.
3. Open your guide and choose **Copy addon string**. One string includes
   all steps, walking paths, notes, the original character and planner settings.
4. In WoW, type `/qr import`, paste once and press **Import**. If you just
   updated the addon, type `/reload` first.

You can also choose **Download guide data** on the Addon page and replace
`QuestRelay_Data/Guides.lua`, then type `/reload` in WoW.

Use `/qr` or `/questrelay` to open the guide. Each character follows its own
guide and resumes at its own saved step. To start an alt, log in on that
character, right-click the compass and choose **Import route**. If an older
guide has no character ID or realm, use `/qr list` and `/qr use <name>`
on the character that should follow it.

### Bring an in-game route back to the planner

In WoW, type `/qr export` and copy the guide string. In Quest Relay, open
**My guides → Import from addon**, paste the string and choose **Import guide**.
From **Create my first guide**, you can also choose **Paste profile or guide**
and paste the same string.
The new library entry keeps your step order, current step and completion marks.
You can refresh the browser and continue from the same place.

Desktop writes, downloaded guide data and addon strings (`QRZ2:`, addon
0.0.79 or newer) preserve the character and options used to generate the guide.
Older strings without those settings still import the playable steps.

### Keep your in-game progress when upgrading

If you used v0.0.2 or earlier, exit WoW normally so it saves your latest step.
Close the desktop planner and download **migrate-addon.py** and
**QuestRelay_Addon.zip** from the [v0.0.3 release](https://github.com/questrelay/questrelay.github.io/releases/tag/v0.0.3).
In the download folder, run the following with Python 3.9 or later. Replace the
example path with the game folder containing `Interface` and `WTF`.

```powershell
python migrate-addon.py "C:\Games\World of Warcraft\_forever_" --archive QuestRelay_Addon.zip
```

The utility installs both renamed addons and brings over your exported guides,
character progress, settings and addon enablement. It prints the location of a
dated backup in the game folder. Add `--check` for a read-only preview. Start
WoW again and open your current guide with `/qr`.

For later updates, replace just `QuestRelay_Guide` to keep your exported guide
data in `QuestRelay_Data`. The desktop app's **Install / update addon** button
preserves that data for you.

Starting with addon 0.0.94, Quest Relay prints a private chat notice once per
newer release it sees. It compares addon versions with other Quest Relay users
in your guild, party, raid or instance group. The hidden addon messages contain
only the installed version number. A guide written or copied from a newer
planner can also trigger a notice when you play solo.

Type `/qr version` to see your installed version and any newer version detected.
The addon cannot poll CurseForge, so a quiet check doesn't guarantee you're
up to date. Use `/qr version off` to stop the messages and notices for your
account, or `/qr version on` to resume them.

The tracker keeps **Previous**, **Next**, and **Mark done** beneath the current
step. **Mark done** remains available as an override. Reputation summaries,
source warnings and training reminders appear in chat and advance automatically.
Open **Tools** for Rejoin, Dungeons, Profile, Import, and Settings.
Use the header to switch between compact and full views. Open **Details**
to see other objectives, rewards, and upcoming steps. The top compass
shows distance in yards and the live counts for each objective in the current
quest. For a reputation farm, the compass and tracker show how much reputation
is left to earn, along with your current standing and the target for that step.
**Killed** counts kills the addon observed while you had the farm selected.
**Est. kills left** uses your live standing and the guide's reputation per kill.
Reputation from quests and other sources lowers the estimate without adding
kills. If the standing or reward is unknown, the original kill quota is shown.
The guide advances when you reach the target. If you use **Previous** to revisit
a marked farm below its target, tracking resumes while you browse. Use **Next**
when you're ready to leave the step.

On Booty Bay farms, ordinary Bloodsail
crew such as Deckhands, Mages and Sea Dogs share a kill counter. Named Bloodsail
pirates have their own shared counter. Kill counters carry over when you reload
or log back in.

During a farm, shaded patches on the world map and minimap show eligible spawn
locations. Toggle each overlay under **Tools → Settings → Map**. The tracker estimates the
time left, then shows your measured pace after 30 seconds on site. Open
**Details** for gains by faction and a time comparison with a nearby camp when
one is known. The move estimate includes walking there.

Use **Tools → Rejoin** after a detour to find an outdoor walking path back to the active
step on your continent. The compass and both maps follow the connector. For a
dungeon invite, open **Tools → Dungeons** or type `/qr dungeon Uldaman` to check held
quests, available pickups, prerequisites and completed quests against your
current character. Search by name or abbreviation (for example, `BRD`).
The dungeon list shows recommended levels. Pickups in your zone appear first.
The map stays beside the checklist, or above it on narrow screens. It opens on
the dungeon's first floor. Select a quest to see its contacts, then use **Start**
and **Turn in** to switch between them. Contacts on the same map appear
together. Each pin shows its name and coordinates. **Source map** locates a
known source for a quest item. **Entrance** marks the entrance when it is the
only recorded location. **Enlarge map** opens the full map for a closer look.
Held quests also show live objectives, and **Locked**
quests show their missing prerequisites. On a dungeon step, **Checklist**
opens that run. The compass and tracker show the unfinished objectives in
your quest log. If one quest item remains after a run, you can watch its count
and finish collecting it wherever it drops. The guide advances when all the
planned quest work is complete, including after you leave the instance.

When regenerating a guide in the app, expand a faction under **Compared with
your saved guide** before saving. It shows how quests, kills, repeatable
deliveries and farms changed the planned finish. Older guides can contain
unattributed or estimated payouts.

Right-click the top compass and choose **Import route** to paste a guide from
the planner, or **Settings** to open the addon settings. The compass shows this
shortcut when your character has no route.

The compass fits the current step and centers the arrow and distance
beside the objectives. In **Tools → Settings → Compass**, **Maximum width** sets how wide
the panel can grow, and **Compass size** scales the whole panel. **Center panel
on screen** keeps it horizontally centered at your chosen height. Turn this off
to restore your manual horizontal placement.

Hover an item to see its gear-score changes by spec under the **Quest Relay**
heading. The white slot label shows which equipment you would replace. When
you dual-wield, a **One-Hand** weapon shows **Off hand** first by default.
To put **Main hand** first, clear **Show off hand first when dual-wielding**
in **Settings → Gear**. Each character keeps its own choice. With a one-handed
weapon equipped, Quest Relay also checks the shield slot or an empty off hand
when the client confirms [Dual Wield](https://www.wowhead.com/forever/spell=674/dual-wield).
A two-handed weapon has one **Both hands** row.
Rings show **Ring top** and **Ring bot**, and trinkets show **Trinket top** and
**Trinket bot**. Each row compares the item with the equipment in that position
on your character sheet. An unused position shows **Empty slot**.
Enable **Show stat changes on item tooltips** in the Gear
settings to see the individual stat gains and losses under each row,
including set bonuses. Use `/qr gear` to check the item under your mouse.
For an equipped item it shows the current slot and score. For a replacement,
the **swap score** includes bonuses the change would activate. For example,
completing Dal'Rend's set adds 50 attack power to the swap. Once you equip
both weapons, neither weapon gets that bonus in its individual score. If both slots
hold identical copies and WoW cannot identify which one you hovered, it
only reports that the item is equipped.
Open **Tools → Settings → Gear weights** or type `/qr weights` to inspect
each spec. Previewing another spec leaves your quest reward choice alone.
Change the active spec on **Gear**. Use `/qr weights list` to print its
weights in chat.

Quest Relay reads stats from the actual item link first. On Forever, an offline
catalog fills in missing stats for matching fixed items, including Defense,
stat penalties, bonus block value, regeneration, weapon DPS and speed.
For matching items, the addon can recover missing stats from 187 known
enchants. These include weapon damage, spell damage, healing, and percentage bonuses
such as the 3% ranged Hit on a Biznicks scope. Other enchants still
depend on the stats WoW reports.
The [gear audit](NOTICE.md#cross-checking-player-seen-equipment) checks these
values against items seen by ForeverDB players. The game supplies random rolls,
bonus variants and items with a different item level. For a known roll, Quest
Relay checks the suffix and item level to fill in missing bonuses and tell
an enchant bonus from a total that already includes it. For 84 shields with random
rolls, the catalog also supplies the shield's base block value. For 149
weapons, a matching random suffix identifies the correct damage range
and speed. When Defense, weapon DPS or speed is still unknown, Quest
Relay can read the English tooltip.
Gear comparisons and reward choices use the same values. They account for
supported set bonuses gained or lost when swapping gear. **Item score change**
compares a replacement with the gear it would displace for each spec. A +50%
score can mean a much smaller change in total DPS, healing or survivability.
If the equipped gear scores zero or less, the comparison shows the change in
score points. For example, `~+1.83 pts` means an estimated gain of 1.83 points.
Compare items within a spec. Different specs use different units. Quest Relay
checks known equip limits across rings, trinkets, weapons and armor. It uses
your current limit when WoW reports a lower unlock for crafted armor. If WoW
reports that you cannot use an item, the tooltip flags it and you can still
compare its stats. Quest Relay waits for missing item links, item levels
needed to identify the gear, and any swing speed needed to value bonus attacks.

When a Warrior compares two one-handed weapons while dual wielding, the
addon estimates each swap using that hand's weapon DPS, average damage per
swing and swing speed. The same weapon can help in one hand and hurt in
the other. Arms assumes the preset's five points in Weaponmaster when WoW
reports the weapon types. A second mace gives no extra armor ignore.
Switching to a shield or a two-hander also updates the value of the other
weapon and any bonus physical damage on gear you keep equipped.
Arms and Fury use estimates from pre-raid comparisons of weapon setups.
For Fury, the off-hand score includes the dual-wield bonus, scaled down
for weapons below 40 DPS. This applies to both the equipped weapon and
its replacement.
The `~` marks these estimates. A small difference can reverse with buffs
or talents. [Warrior weapon checks](NOTICE.md#dual-wield-weapon-comparisons)
describe the test builds and their limits.

Off-hand weapon comparisons respect your dual wield training. If you know
Mutilate and wield two daggers, the Assassination comparison warns when
a swap would disable Mutilate. Automatic upgrade selection for that spec
skips the swap. Hunters get credit for stats on thrown weapons, but their
damage and speed contribute nothing to Auto Shot. For bows, crossbows and
guns, Quest Relay limits the points for firing rate to the points for base
weapon DPS. This estimate keeps a fast starter bow from earning the full
level-60 speed bonus. Scopes add damage per shot separately.
If the game cannot confirm an ability that could change the recommended
reward, you choose the item.

On Forever, **Gear weights** shows where each spec's numbers come from.
All 27 specs use tables built ahead of time. These include defensive and
healing stats, with zero points for item level and unlisted stats.
For flat Health bonuses, a spec with a Stamina weight and no separate Health
weight values 10 Health like 1 Stamina.
The [published WoWSims presets](https://github.com/wowsims/forever/tree/e877441dff80326cc98ac5c3095e1773d5a86f3c/ui/specs)
cover 17 specs. For example, +4 Defense gives Protection Warriors 1.28 points under
Pre-BiS Balanced. Arms and Fury give it zero.

| Class | WoWSims Forever presets |
| --- | --- |
| Warrior | Pre-BiS Arms, Pre-BiS Fury, Pre-BiS Balanced for Protection |
| Hunter | Turret for Beast Mastery, Marksmanship and Survival |
| Rogue | Assassination, Combat Sinister, Subtlety |
| Priest | Discipline and Holy single-target healing, Shadow |
| Paladin | Unsealed Wrath for Retribution |
| Shaman | Elemental Default, Enhancement Pre-Raid BiS |
| Druid | Balance Pre-Raid BiS, Feral Cat |

**Simulated with WoWSims** marks nine more specs. Quest Relay uses damage
output for the three Mage and three Warlock specs, healing output for Holy
Paladin and Restoration Shaman, and equal weights for threat and damage
taken for Protection Paladin. That tank score favors mitigation and can
undervalue extra health. The results reflect fixed builds and encounters.
Your current rotation, talents and gear can change what works best.

**Estimated** marks Restoration Druid. Its Forever simulator is unfinished,
so Quest Relay estimates burst and sustained healing from Healing Touch
and Rejuvenation. The [gear data notes](NOTICE.md#calculating-missing-weights)
describe the assumptions and how to reproduce the results.

On Forever, built-in gear comparisons and reward choices assume **a boss
three levels above you**. The addon reads your hit and expertise for each
tooltip or reward list. Every slot uses the Hit you would have after the
swap, including set bonuses and both weapons when equipping a two-hander.
The score uses these caps automatically. If you have zero rating, the addon
asks WoW how much ten rating would grant. When the client provides no
conversion, it assumes ten rating per percentage point.

Turn on **Settings → Gear → Show Hit changes and caps on tooltips** to see
your selected spec's current Hit, projected Hit and boss cap for each swap.
For example, replacing Blackcrow with a gun that has no Hit takes melee
specials from 8.0% to 7.1%. The preview highlights results below the cap in
gold. Temporary effects count toward estimated scores and stay out of the
permanent Hit preview. Stat changes show the full rating change before
caps. When a swap adds or removes a fixed percentage of Hit or Expertise,
the stat line combines it with the rating change and shows the net percent.
Fixed Crit and Block Chance bonuses show their percentages separately
from rating changes. The line distinguishes melee and ranged Crit from
spell Crit, even when both bonuses carry the same score.

Block and Block Value count toward an upgrade only while you have a
shield equipped. Equipping or removing a shield also changes the value of
Block on gear you keep. The stat line still lists the item's Block bonuses.

When you dual wield, the preview shows **Main hand** and **Off hand**
separately. The [Forever character sheet](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_UIPanels_Game/Camelot/PaperDollFrameStats.lua)
shows the highest Hit value in its headline. With 5.1% melee Hit and a
10% off-hand bonus, it shows 15.1%. Your main-hand specials still need
2.9 percentage points to reach the boss cap. Losing 1% Hit on a necklace
would bring those hands to 4.1% and 14.1% respectively.

With trained weapon skill, the [WoWSims attack tables](https://github.com/wowsims/forever/blob/e877441dff80326cc98ac5c3095e1773d5a86f3c/sim/core/target.go#L558-L605)
give an 8% hit cap for melee specials and ranged attacks, 17% for spells
and 6.5% expertise to prevent dodges. Up to 8%, Fury uses 4.14 points per hit
rating and Protection Warrior uses 1.06. These values come from
[pre-raid Warrior tests](NOTICE.md#warrior-gear-checks). With a shield or a
two-hander, extra melee hit above 8% scores zero. While dual wielding,
Fury gets 1.69 points per rating above 8% while both hands can benefit.
Other dual wielders get one-third of the melee weight above 8% for auto attacks.
Each hand stops benefiting at 27%. Quest Relay estimates that the main
hand contributes 55% of this extra value and the off hand 45%. Switching
weapons also recalculates the value of Hit on the gear you keep. If WoW
hides the off-hand modifier, the addon uses main-hand Hit as an estimate.
Rogues, Enhancement Shamans, and Retribution and Protection Paladins
[split hit between melee and spells](NOTICE.md#builds-using-both-melee-and-spells).
Extra hit can still help spells after melee specials stop missing.
Protection gets half credit for expertise between 6.5% and 14% against a
boss that can parry. Other melee specs assume attacks from behind on bosses.
Expertise rating benefits both weapons regardless of which item supplies it.
If the hands reach their caps at different times, Quest Relay estimates
the benefit using the same 55% main-hand and 45% off-hand split. When
replacing a shield with a weapon, Quest Relay keeps a positive off-hand
reading that covers the shared rating, including any extra bonus for
that hand. When an off-hand reading is missing, the
estimate uses shared Expertise rating and known set bonuses, up to the
main-hand total. In Mount Hyjal, Hyjal Summit and The Barrow Deeps it
also includes the 2% bonus from an active Flask of Natural Precision.

If WoW hides your Hit rating, Quest Relay estimates it from equipped items,
active set bonuses and any readable Hit modifiers. A zero or missing modifier
triggers a check for fixed bonuses such as Trueaim Gauntlets' ranged Hit.
When WoW reports zero Hit or Expertise, Quest Relay also checks for
rating on equipped gear before treating the character as having none.
Quest Relay assumes a nonzero modifier already includes these bonuses.
It removes Eye of the Beast's temporary spell Hit from the permanent total
when it can identify the buff. A `~` flags estimates. Buffs or talents that
WoW hides can change the result.
If equipped item data is missing too, affected comparisons show **Hit
unavailable** and automatic upgrade selection waits for item data.

Under **Settings → Gear**, choose an **Enemy type** or **Environment** to include matching bonuses.
**Incoming magic** values one resistance against direct hits from that boss.
It estimates how a swap changes maximum health from Stamina and flat Health,
including set bonuses. That change also affects the value of resistance on
gear you keep. With effect estimates enabled, the calculation uses average
Stamina from Mark of the Chosen. When WoW reports the active buff, Quest
Relay removes its temporary 21 Stamina from the starting health total
to avoid counting it twice. The estimate assumes 10 Health per Stamina and leaves out
buffs that multiply the extra health. These three options leave situational
bonuses out by default. Click to cycle forward, right-click to go back or
middle-click to reset.

A `~` beside a comparison indicates an estimate, including temporary effects.
**Estimate on-use and triggered effects** is on by default for built-in
scales. It assumes you use cooldowns whenever ready. Weapon estimates use
recorded rates or swing speed. Bonus swings use the main hand's base damage.
On Forever, only builds with an independent damage weight score direct
damage from trinkets. The tooltip flags missing estimates. Timed marks assume
you keep attacking the same target. Percentage-based effects generally assume one
eligible event every two seconds. Only melee builds get credit for stat
buffs that require hitting with a melee weapon. **Hand of Justice** uses the swing speeds
of both equipped melee weapons to estimate how often it grants an extra
main-hand attack. **Ironfoe** uses its own swing speed. **Force of Will** uses
[combat log measurements](https://github.com/wowsims/forever/pull/1114)
and averages about 7.9 damage prevented per five seconds at that pace.
Protection Paladin uses the measured value of reducing damage taken.
Other builds use a positive health regeneration weight where available.

These scores compare gear for leveling. Your actual results depend on fight
length, abilities, hit rates and cooldown timing. A tooltip warning flags
known special effects the calculation skips. Some effects, including stacks,
summons and ability-specific set bonuses, still need individual evaluation.

The gold outer ring marks your current world-map pin. When a guide has a terrain
path, the compass points to the next turn and shows the distance to it. The
world map shows your remaining walk in gold and upcoming walks in blue.
The minimap shows the trail near your character. On both maps the gold trail
shortens as you walk and disappears when you reach the destination. You can toggle the two paths
independently under **Tools → Settings → Map**.

Choose **Write to game** on an existing desktop guide, then type `/reload` in
WoW to load its walking paths. For a guide shared by clipboard, copy and import
a fresh addon string. Flights and boats have separate walking paths for
boarding and landing. Where terrain coverage is unavailable, the compass
points directly to the objective.

Quest Relay does nothing automatically until you choose it. Under
**Tools → Settings → Automation** you can let it take the guide's flights, accept
the guide's quests, turn in completed quests, choose quest rewards, sell junk,
repair equipment and buy planned training. Repairs use your character's money
and are skipped if you can't afford the full bill. Reward choices prefer gear
upgrades over vendor value when you check that option. This includes better
gear you can wear after leveling up. Class and proficiency restrictions
still apply. If WoW flags higher-level gear as unusable and Quest Relay
can't confirm why, you choose the reward yourself. A question mark on
a reward means Quest Relay can't score its special effect. With upgrade preference on, you
choose that reward yourself. The vendor comparison uses the total value
of each stack. If no upgrade is selected and none of the choices can be
sold, you choose the reward. A quest that charges money waits for your confirmation.
If WoW shows fewer choices than the quest offers or the color of a requirement
is still loading, Quest Relay leaves the choice to you. It retries the marks for up to a second.
It refreshes missing marks when WoW finishes loading item data.
While the reward window is open, it also checks the marks when your
equipment, buffs, combat ratings or reward choices change.
The choice stays yours even if WoW redraws the reward window. When Spoken
delays a turn-in, Quest Relay checks the reward again before claiming it.
If you click a choice, press Shift, or the recommendation changes, it
leaves the window open.
If WoW still shows the previous quest's ID, Quest Relay waits for the
new ID before choosing a reward. For every quest in the catalog it also
checks the number of choices and their item IDs, in any display order.
A known repeatable exchange can use the
same ID again after a fresh offer or progress screen with matching rewards.
You always choose the reward yourself on class
quests, when no reward is usable, and when a quest offers a mount, companion
pet, bag, recipe, profession book, Field Duty assignment, trinket, tabard,
shirt, or a rare or epic item. `/qr auto`
switches accepting, turning in and reward choices on or off together.
If a turn-in stalls, leave the quest open and type `/qr auto status`.
It shows your automation settings, the quest ID and the live and expected
reward counts without changing settings or taking a reward.

**Accept guide quests and select matching dialogue** also handles supported
NPC conversations. For example, after *Cleansing Felwood* the guide asks
for a Cenarion Beacon before opening a Salve quest. It checks your bags
before requesting a replacement and waits for the item to arrive. If the
wording is unfamiliar or more than one option matches, choose the line
yourself. Dialogue matching currently uses English menu text.

Hold **Shift** while you talk to a quest giver or flight master to handle that
conversation yourself, even with automation on. If WoW redraws the same quest
page after you release Shift, your choice stays in effect.

Settings are saved per character. Since version 0.0.91 every automatic action
starts off, also for players who had them on. The first time each character
logs in with this version, it starts from the settings you last played with,
and the settings window opens on **Automation** so you can choose its automatic
actions.

For fights, the tracker shows the minimum level when your character is below it.
The compass resumes directions when you reach that level. The tracker and
compass count quest materials in your equipped reagent bag, including on steps
that combine kills and collections. Shopping stops show
how many items you have in your bags for all planned deliveries. If your client
cannot read the bag count, check the quantity and press **Done**.

Open a flight map to record which destinations your character can use. For
desktop sync, run `/reload` or log out after visiting the flight master so WoW
saves the observations. The browser planner can import them with `/qr profile`.
Regenerate your guide to use the latest flight observations and bag contents.

### Addon says “incompatible”

1. Check the folder layout — the TOC must sit directly in the addon folder:

   ```text
   Interface\AddOns\QuestRelay_Guide\QuestRelay_Guide.toc
   Interface\AddOns\QuestRelay_Data\QuestRelay_Data.toc
   ```

   If you see `Interface\AddOns\QuestRelay_Addon\QuestRelay_Guide\...`, move the two folders up one level.

2. The shipped TOCs support interface versions `11508`, `11509`, `16001`,
   `20505` and `20506`. If your client uses another number, the addon list
   tooltip shows it. Replace the first line of both TOCs with that number, or
   enable **Load out of date AddOns** in the addon list.

3. Restart the game, not just `/reload`: the client reads addon folders at
   startup.

### Commands

| Command | What it does |
| --- | --- |
| `/qr` | Show or hide the guide window |
| `/qr next` / `/qr prev` | Move between steps |
| `/qr done` | Mark the current step done |
| `/qr min` | Minimal window |
| `/qr list` | List guides |
| `/qr use <name>` | Follow a guide |
| `/qr import` | Paste a guide string |
| `/qr export` | Copy the active route and progress for **My guides → Import from addon** |
| `/qr profile` | Copy your compressed character profile for the planner. The string starts with `QRPZ1:`. |
| `/qr version` | Show the installed addon version and any newer one seen. Add `on` or `off` to control update checks. |
| `/qr export chat` / `/qr profile chat` | Print the same text to chat instead |

The export windows open with the text already selected. Click **Select all** if
needed, then press **Ctrl+C** to copy it. WoW blocks addons from writing to the
clipboard directly, so one click cannot do the copy itself.
| `/qr compass` | Show or hide the compass |
| `/qr rejoin` | Find an outdoor walk back to the current step |
| `/qr dungeon [name]` | Open a dungeon readiness checklist |
| `/qr minimap` | Reset the minimap button position |
| `/qr way` | Restore the current step's waypoint or next walking turn. You can also left-click the compass arrow after placing a manual map pin. |
| `/qr reset` | Reset the current guide's progress |

Left-click the Quest Relay minimap button to show or hide the guide.
Right-click it to open **Settings**, or drag it around the minimap to move it.
The **Map** tab groups options under **World map** and **Minimap**.
If you hide the button, type `/qr settings` and choose **Map → Minimap → Show minimap button** to restore it.

## How the guide is generated

The planner is deliberately transparent and small:

1. Read the Forever quests from the extracted dataset.
2. Keep quests that fit the character's race/class, level, prerequisites,
   zone/dungeon choices and class/profession choices.
   **Your journey → Content → Include rare mob quests** is off by default.
   The planner skips hunts for rare and rare elite spawns and uses other
   sources when possible. For example, it can still send you to Jorn Skyseer
   if you already have the Harvester's Head. Turn this on if you're willing
   to wait for rare spawns. Regenerate an existing guide to apply the change.
3. Score each quest by **XP per estimated minute**: travel, fights, loot,
   turn-in, plus bonuses for chains and class quests.
4. Work through one region at a time, then move to the next. City quests belong
   to the surrounding zone so the route does not alternate between Stormwind
   and Elwynn every second quest.
5. Compare promising quest batches using their shared objectives and actual travel.
   Under **Your journey → Content → Quest pickups**, you
   can adjust two limits for each guide. Both default to 10.
   - **Outdoor quest batch size** (1–40) limits how many quests with overlapping
     objectives the planner groups into one trip. Larger batches can save travel.
     Smaller batches leave more space in your log and fewer quests to track.
   - **Advance pickup reserve** (0–40) keeps slots free when you accept a quest
     for a fight at a higher level. With 10 reserved, advance pickups stop at
     30 of 40 occupied slots. Set 0 to allow the last slot or 40 to turn off
     advance pickups. Current quests can still use the reserved slots.

   When a guide already includes two independent offers
   from the same NPC, it can pick up the second before a local errand if there
   is room. Timed quests and prerequisite hand-ins keep their pickup windows.
   The search tries fresh routes and alternatives that reuse the beginning of its
   best route. It compares flight stations by walking and riding time and tries
   several hearthstone schedules against the same sequence of quests.

Outdoor walking costs come from Forever terrain on Eastern Kingdoms, Kalimdor
and Zephras Isle. The planner compares walking with flying even when both stops
are in the same zone. It estimates each flight from its recorded 3D path at
30 yards per second, and includes boarding and the walks at both ends. On the zone map or
atlas, select a step to see its walking path and nearby turns.
The Darnassus portal and both Thunder Bluff lift towers connect outdoor
segments. Lift travel includes an estimated 30 seconds per ride. Ride either
platform and walk off toward the city at the top or Mulgore at the bottom.
The addon advances on arrival or as you follow the exit path. The time
estimate never completes a ride.

Item stops weigh travel time and the expected number of kills or gathering
actions using recorded drop rates. A matching Craftsman’s Writ in your bags
unlocks that delivery. The planner credits materials you already carry and
combines compatible auction-house trips to the same quest giver. When a flight
point is known to be unavailable, the guide can visit the master to learn it
before routing a flight there.

Hover over a faction or focus it with the keyboard to see farming advice.
For reputation goals, the planner first follows the route through the selected
level, finishes available reputation quests and deliveries, and compares
eligible outdoor camps, repeatable quests and selected dungeon runs. It checks
for newly available quests as standing increases. See the [reputation methods
and limits](docs/reputation-methods.md) for the boss paths and standing caps.
If a goal falls short, it tests grinding before a quest reward or
level change closes a source, or farming enough to unlock a needed quest.
Known reputation from required creature kills counts as the route progresses.
For outdoor farms, Quest Relay compares nearby spawn groups by travel time, time
between pulls, respawn timers and the reputation each eligible mob gives at the
character's level and standing. A farm can combine several types of mob. Its
guide step gives the kill counts and estimated farming time.
When a route still needs farming after its quests, Quest Relay prices detours to
camps in the starting zone and in zones visited while leveling. It can move
some farming earlier while the mobs still pay full reputation. The comparison
includes travel, selected standings and required dungeon coverage.
For Gadgetzan, it can farm ordinary Southsea pirates in Tanaris through the
end of Honored, then earn shared reputation from the pirates south of Ratchet.
It also compares the time for repeatable cartel quests against pirate kills.
The steps identify Classic-based estimates where upper-standing payouts on
Forever still need confirmation.
The planner keeps an early grind when it improves a selected
standing and preserves the other goals and required dungeon coverage. Equal
progress favors the shorter guide.

## Data

The committed data in `public/data/forever/` is extracted from Factoruide's
Forever database. The terrain and quest-loot camp build requires Node.js 22.15
or newer and the project dependencies installed with `npm ci`.
Rebuilding the dungeon floor textures requires Python with Pillow 11.2.1 or newer.
Use the [pinned database and Mount Hyjal supplement](docs/mount-hyjal.md) to reproduce the bundled catalog.

```sh
# default source: ../factoruide/data (or set FG_DATA_DIR)
python scripts/extract-data.py

# or point at a clone
python scripts/extract-data.py --source "C:\path\to\factoruide\data"

# refresh the addon's dungeon and terrain data, then rebuild its zip
npm run addon:data
npm run addon:zip
```

Outputs:

- `quests.json`, `zones.json`, `dungeons.json`, `factions.json`,
  `repeatables.json`, `mobReputation.json`, `npcs.json`, `objects.json`,
  `items.json`, `maps.json`, `meta.json`, `dungeonContacts.json`
- `reputation` data is generated from Factoruide's Forever and Classic
  reputation catalogs; see `NOTICE.md`.
- `maps/*.webp`
- `terrain.bin` contains the outdoor walking graph used by the desktop and web planners.
- `ground-mounts.bin` adds ground-riding estimates for characters whose addon confirms a usable mount.
  For coverage and extraction instructions, see [ground mount travel](docs/ground-mount-travel.md).
- `LICENSE` (GPL-3.0 text for the data)

The extraction script lives in this repository. The source data and its license
are described in [NOTICE.md](NOTICE.md).

The [Forever data audit](docs/forever-data-audit.md) documents verified corrections
and remaining coverage gaps. Run `python scripts/audit-data.py` to check the
export, or pass `--database PATH_TO_FOREVER_SQLITE --csv findings.csv` to include
upstream comparisons and save the individual findings.

Run `npm run audit:loot` to replay outdoor quest-item farms from scarce spawns.
The [quest-loot audit](docs/quest-loot-farms.md) documents corrected waypoints and remaining gaps in spawn and drop evidence.

## Project layout

```
src/
  core/          data loading, planner, guide format, storage, desktop bridge
  components/    UI primitives, map, step list, editors, charts
  pages/         setup, library, journey, character, new guide, guide, addon, settings
  state.tsx      app state, persistence, addon sync, toasts
  styles.css     design system and responsive layout
addon/
  QuestRelay_Guide/   new Lua addon (UI, compass, profile, automation)
  QuestRelay_Data/    guide data written by the app
src-tauri/       Tauri 2 desktop shell (Rust)
scripts/         data extraction and addon packaging
public/          extracted data, maps, addon zip, fonts
docs/            screenshots
```

## Development

```sh
npm run typecheck
npm test                 # planner and guide-format tests
npm run test:addon       # in-game tracker, compass, pins and import behavior (requires LuaJIT)
npm run build            # web + desktop frontend
cd src-tauri && cargo check
python scripts/package-addon.py
```

The addon is syntax-checked in CI-friendly fashion with `luaparser` if you have
it installed; the Lua is written for the 1.15/1.16 and Classic-era APIs, using
guards for optional modern APIs.

### Publish the addon on CurseForge

The **Release addon on CurseForge** workflow packages `QuestRelay_Guide` and its
licenses for WoW Forever. Players keep the separate `QuestRelay_Data` folder
that holds desktop-written guides.

1. Set the new addon version in `addon/QuestRelay_Guide/QuestRelay_Guide.toc`,
   `QuestRelay.VERSION` in `addon/QuestRelay_Guide/Core.lua`, and
   `GUIDE_ADDON_VERSION` in `src/core/addon.ts`. Run `npm run addon:zip`
   and commit the updated files.
2. Tag the release commit with `addon-v` followed by the exact addon version.
   For example, `git tag -a addon-v0.0.81 -m "Describe the changes for players"`
   and `git push origin addon-v0.0.81`. The tag message becomes the CurseForge
   changelog. Versions ending in `-beta.1` or `-alpha.1` use the corresponding
   channel and can use any numbered preview.
3. The workflow tests the addon, verifies the ZIP and submits it for moderation.
   The run summary gives the CurseForge file ID. Running the workflow manually
   on `main` builds a downloadable preview and checks the publishing credential.

## Known limits

- **Supported edition and language.** Quest Relay targets WoW Forever. The interface and guide data are in English.
- **Heuristic routes.** The planner compares candidate routes within the
  search budget. A faster route may still exist.
- **Travel estimates.** Outdoor paths account for terrain, obstacles and swimming.
  Dungeon interiors, missing terrain and uncertain floors use estimates. Taxi
  rides and scheduled transports also use estimated durations.
- **Dungeon choices.** By default the planner can use dungeons in the
  character's level range and higher that have quests for their race and class.
  Allowed dungeons compete with outdoor quests for a place in the route.
  Mark a dungeon as mandatory to prioritize including a run.
- **Reputation estimates are approximate.** The reputation phase uses remaining
  quests, repeatable/daily turn-ins and outdoor kill rewards. It uses verified
  Forever base rewards where available and Classic estimates elsewhere.
  Competition for spawns and live respawn timers can change farming time.
  For Water Pouch Bounty, Zorbin's quests and Knot's Dire Maul deliveries, the
  planner estimates time to collect the mapped inputs and turn them in. The
  Gordok Ogre Suit also requires bolts, leather and thread in the character's
  bags. Capital runecloth donations use the character's faction and completed
  donation chain. Additional Zandalar coin sets, Timbermaw feathers and beads,
  and Thorium Brotherhood supplies use the quantities available in bags.
  Other repeatables list the materials needed. Daily resets, material
  availability and Forever-specific rates can affect the result. The guide
  reports remaining shortfalls for each target.
- **Training coverage.** Trainer menus, recipe sources, materials and the
  character's level can limit which profession targets a route covers. The guide
  reports the planned skill and the next blocker. Some class visits ask you to
  check the trainer's services. You choose which lessons to buy. Closing the
  named class trainer's window completes a review. Recipe steps wait for the
  game to report the learned spell.
  [Class and profession coverage](docs/forever-training.md)
- **Character sync is desktop-first.** The browser accepts a pasted profile.
- **No accounts, no cloud, no telemetry.** Guides are local; share them as
  files or addon strings.

## Roadmap

Development focuses on WoW Forever.

- **Zone order and travel time.** The search tries staying in the current region
  and comparing eligible quests across regions. It uses measured times for 105
  directed taxi tickets, including through-flights, and timetables for 11
  passenger services. A fresh personal MapUtils observation can refine the
  wait for a departure. Other trips use estimates.
  [Forever transport timing sources](docs/passenger-transit.md#timing-sources-for-zone-scheduling)
- **Profession and class training.** The Training tab covers all nine classes
  and twelve Forever professions. Profession routes use reviewed Wowhead
  Forever guides alongside client data for trainer visits, recipe exchanges
  and gathering stops. Late Tailoring may require obtaining a tradeable pattern.
  Some class trainers still lack recorded lesson lists.
  [Profession sources and limits](docs/forever-training.md)
- **Manual editing and comparison.** Saved-route comparison, notes and
  validated edits to independent quest blocks are implemented.
  [Route editing and comparison plan](docs/superpowers/plans/2026-12-05-route-editing-and-comparison.md)
- **In-game addon automation.** Dungeon arrival, planned vendor purchases and
  budgeted training assistance build on the existing objective tracking,
  repairs and junk sales. Live-client checks still outstanding include a paid
  trainer transaction, a dungeon loading transition, and switching between an
  original and an edited guide. Each new automatic purchase also needs verified
  Forever trainer data.
  [Addon automation plan](docs/superpowers/plans/2026-12-05-addon-automation.md)

## License

Code: MIT (`LICENSE`). Quest data and maps: GPL-3.0 (`NOTICE.md` and
`public/data/forever/LICENSE`). Not affiliated with Blizzard Entertainment.
