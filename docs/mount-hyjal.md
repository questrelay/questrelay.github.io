# Mount Hyjal in Forever

Mount Hyjal appears on the Zones tab at [levels 55–60](https://raiddex.com/en/wow-forever/guides/mount-hyjal-guide).
Individual quests keep their own level requirements. Set the zone to Preferred to
give it more weight in a new route. The planner still checks travel time, combat,
quest history, eligibility and the target level. Hyjal Summit is a separate raid.

## Rebuild

Use [Factoruide at 1a08abf](https://github.com/brouznouf/factoruide/tree/1a08abf935e9f61575d2d76381d1186551b203ea/data)
for the normal extraction. The extractor applies the checked-in supplement to an
in-memory copy of the database. It stops on overlapping quest IDs so a source
upgrade cannot silently replace newer quest data.

To refresh the supplement, use a separate copy of
[Factoruide at 4135357](https://github.com/brouznouf/factoruide/tree/4135357e4f693e309804a3d38035ab3ece232095/data)
with its database decompressed, and the [Efficient Games recordings at cc1a3c7](https://github.com/JIVESCORP/eg-link-output-wowf/tree/cc1a3c7a35079b9d1b5e4fdbbd742d7fbaad036a/data/wowf).
The paths below assume the three checkouts are siblings of Quest Relay.

```sh
python scripts/forever_hyjal.py ../factoruide/data/forever.sqlite ../factoruide-dec/data/forever.sqlite ../eg-link-output-wowf/data/wowf
python scripts/extract-data.py --source ../factoruide/data
npm test -- src/core/foreverHyjal.test.ts
npm run audit:routes -- --catalog
```

## Coverage and limits

The generator matches quest IDs, names and levels against recorded client queries.
It imports quest links, contacts, spawns and XP from Factoruide and uses the
query objectives to distinguish kills, conversations, quest items and standing
requirements. The [Rocket Gnomes hand-in](https://www.forever-xp.com/quests/92094/)
at [Fenwick Togglespring](https://zephras.com/forever/enUS/quest/92094/) connects
Winterspring to Branch Out.

The route starts [Barkskin Burrow](https://wowfwiki.com/wiki/Barkskin_Burrow)
with Brerufa while Hostile and waits until Unfriendly before sending a player
to the villagers. Barkskin Beginnings and Burrow Bonding require Neutral and
Friendly respectively. The advice for [Guardians of Hyjal](https://www.method.gg/wow-forever/guardians-of-hyjal-reputation-guide-and-all-item-rewards-in-wow-forever)
does not project reputation from unmeasured raid kills.

The Demon Tower lacks a verified objective location. Last Wishes lacks a
verified pickup. The planner leaves unresolved events, escorts and interactions
without reliable coordinates out of automatic leveling. A synced quest marked
complete can still use a known hand-in. Catalog checks exercise planning and
guide export, and cannot establish every live quest offer or scripted condition.
