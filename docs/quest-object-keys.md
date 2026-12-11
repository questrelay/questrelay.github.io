# Quest object keys

The lock review covered the 1,072 object entries at the start of the audit. Patch-10 VMaNGOS matched 827 entries. The CMaNGOS Classic 1.12.1 database matched 21 further entries. For those 848 objects, the object type determines which template field contains the lock ID. The Forever client provides the permitted item IDs and skills for each lock. [VMaNGOS object layout](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/GameObjectDefines.h#L559) · [CMaNGOS Classic database](https://github.com/cmangos/classic-db) · [Forever Lock, build 1.60.1.70862](https://wago.tools/db2/Lock?build=1.60.1.70862)

| Object interaction | Entries |
| --- | ---: |
| No lock ID | 157 |
| Ordinary interaction | 545 |
| Mining or Herbalism, including records with another permitted interaction | 85 |
| Item key, sometimes with Pick Lock as an alternative | 59 |
| Scarab coffers listing both a key and Open, with the locked object flag | 2 |
| No matching Vanilla template | 224 |

The following corrections use matching quest text, knock-on quest rewards, object loot, or NPC loot in addition to the lock record. An item's name alone cannot establish who issues it or whether the quest giver takes it back. The reference spell handler checks the individual alternatives and the player's attained skill. Forever's Pick Lock spell also requires Thieves' Tools. [Classic lock spell handler](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Spells/Spell.cpp#L7885) · [Forever SpellTotems](https://wago.tools/db2/SpellTotems?build=1.60.1.70862)

| Quests | Player action |
| --- | --- |
| 830 | Defeat Lieutenant Benedict for his key, then open the chest atop Tiragarde Keep. A carried key or 100 Lockpicking with Thieves' Tools permits a direct visit. A carried Aged Envelope starts the quest immediately. |
| 498, 1182 | A rogue with Thieves' Tools can pick the prisoners' shackles at skill 100, or Cozzle's Footlocker at 160. The regular key sources still serve other characters. |
| 553, 849, 957, 1197, 3449, 3463, 5245 | Use the rod, explosive, seal, filled phial, drawing kit, torch, or pick that the quest giver issues. A carried quest with a missing tool cannot claim a new one on acceptance. |
| 868, 1038, 5901, 5903 | The Digging Claw, Velinde's Key and the Empty Termite Jar must also return to the giver. The two termite quests send players to mapped mounds in Plaguewood. The reference also lists Small Termite Mounds, but the Forever catalog has no coordinates for them. |
| 717/779, 793/795 | Both faction chains issue the Sign of the Earth on the parent quest. Its three pillar interactions require the same sign. |
| 2841, 4734, 4735 | Rig Wars uses Thermaplugg's combination on the safe. Tinkee first issues a prototype and rewards the working Eggscilloscope. For Egg Collection, freeze each egg and use the separate Collectronic Module, then return the module and eight eggs. |

Kolkars' Booty, the Captain's Chest, the Hidden Strongbox, Scarab Coffers and the Naxxramas wall runes require a key or another documented activation. Their incidental contents are unsuitable for an unrestricted repeat farm. This check preserves ordinary vendors, other chests and creature sources for the same items. [Benedict's Chest](https://www.wowhead.com/forever/object=3239/benedicts-chest) · [Captain's Chest](https://www.wowhead.com/forever/object=142184/captains-chest) · [Frozen Rune](https://www.wowhead.com/forever/object=181287/frozen-rune)

The 224 unmatched entries have no transferable Vanilla lock record. The Forever client GameObjects table describes selected world placements and did not add matching templates for these entries. Their behavior remains unverified without a corresponding server query, quest text, or in-game observation. The two entries added to the catalog during this audit, Felvine Shard and the internal test egg chest, have ordinary lock records. The Rookery quest routes to the actual eggs. [Forever GameObjects](https://wago.tools/db2/GameObjects?build=1.60.1.70862)

## Quests that go straight to hand-in

At Dalson's Tears, read Mrs. Dalson's Diary on the barn floor. Loot the outhouse key from the Wandering Skeleton and unlock the outhouse behind the barn. Defeat Farmer Dalson when he emerges, take his cabinet key, and open the cabinet upstairs in the farmhouse. The diary and outhouse award zero quest XP. The cabinet awards 7,050 base quest XP before any level adjustment. The CMaNGOS and VMaNGOS loot conditions both require the rewarded diary for the skeleton's key. A character already carrying either key can continue from that point. [Forever quest records](https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/quests.enUS.json) · [Player reports for the diary and both keys](https://www.wowhead.com/forever/quest=5058/mrs-dalsons-diary)

The review covered 4,784 shipped quests. Ten Forever client builds had quest-query records for 4,285 of them, including 176 of the 182 quests with an object as the receiver. For a direct exchange, the review checked the quest method, contact, required items, quantities and fee. It identified 83 quests with an unnecessary pickup step. Of those, 22 end at objects and 61 at NPCs. For example, take a Hippogryph Egg to the Egg-O-Matic and bring the requested crystals to the Un'Goro pylons. The first Sparklematic quest enters the log. Its later exchanges require the materials at the machine. [Reviewed exchanges and evidence by build](../scripts/forever-contact-handins.csv) · [The Super Egg-O-Matic](https://www.wowhead.com/forever/quest=2741/the-super-egg-o-matic) · [More Sparklematic Action](https://www.wowhead.com/forever/quest=2953/more-sparklematic-action)

Gahrron's Withering Cauldron lacked a Forever query. Both Classic databases record the direct exchange for one Arcane Quickener, four Ectoplasmic Resonators and four Runecloth. The three sister cauldrons have matching Forever quest methods. The Scarab Gong still requires the realm's live event state. Of the four other object recipients without a query, all four receive quests that start at an NPC. [Gahrron's Withering Cauldron](https://www.wowhead.com/forever/quest=5227/gahrrons-withering-cauldron) · [Bang a Gong!](https://www.wowhead.com/forever/quest=8743/bang-a-gong)

Nafien accepts five carried Deadwood Headdress Feathers once Deadwood of the North is complete. To farm missing feathers, the planner waits for Grazle's Timbermaw Ally. The two Classic loot tables and player reports identify the southern introduction as the drop condition. Forever quest queries confirm the exchange and omit server-side loot conditions. [Deadwood Headdress Feather reports](https://www.wowhead.com/forever/item=21377/deadwood-headdress-feather#comments) · [Classic loot conditions](https://keldurn.com/en/classic/db/item/21377-deadwood-headdress-feather)

To rebuild the evidence CSV from local database copies, run `python scripts/forever_contact_handins.py PACKET_DIRECTORY FOREVER_SQLITE CMANGOS_SQLITE VMANGOS_SQLITE`. The packet directory contains one `quests.enUS.json` per build. [Packet dataset definitions](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/DATASETS.md)
