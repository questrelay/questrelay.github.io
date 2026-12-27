from pathlib import Path
from runpy import run_path
import unittest


SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
gear = run_path(str(SCRIPTS / "gear-data.py"))


class GearDataTest(unittest.TestCase):
    def test_reward_effects_require_matching_catalog_rows(self):
        def card(line):
            return {"lines": [{"text": "Item Level 25"}, {"text": line}]}
        rewards = {"5323": card("Use: Heal your target for 135 to 165."),
                   "2263": card("Chance on hit: Blasts a target for 35 Nature damage."),
                   "5": card("Use: A different variant."), "6": card("Use: No catalog match."),
                   "7": card("Use: Already estimated."), "8": card("Equip: +10 Attack Power.")}
        rows = {key: {"level": 25} for key in (5323,2263,7,8)}
        rows[5] = {"level": 24}
        data = {2263: {"level": 25, "set": 12}, 7: {"level": 25, "average": {"ap": 2}}}
        gear["EFFECTS"]["reward_effects"](rewards, rows, data)
        self.assertEqual(data, {5323: {"level": 25, "unscored": 1},
                                2263: {"level": 25, "set": 12, "unscored": 1},
                                7: {"level": 25, "average": {"ap": 2}}})

    def test_effect_only_equipment_needs_a_slot_and_level(self):
        def card(*lines):
            return {"lines": [{"text": line} for line in lines]}
        data = {}
        rewards = {"280766": card("Item Level 33", "Trinket", "Use: Reach into the bag."),
                   "1131": card("Item Level 25", "Held In Off-hand", "Equip: When struck in combat ..."),
                   "1": card("Item Level 33", "Use: Drink the potion."),
                   "2": card("Trinket", "Use: Unknown level."),
                   "3": card("Item Level 1", "Quest Item", "Two-Hand", "Use: Light a brazier."),
                   "4": card("Item Level 33", "Trinket", "Use: Different variant.")}
        gear["EFFECTS"]["reward_effects"](rewards, {4: {"level": 31}}, data)
        self.assertEqual(data, {280766: {"level": 33, "unscored": 1},
                                1131: {"level": 25, "unscored": 1}})

    def test_rolled_items_share_only_known_suffix_allocations(self):
        roll = {"randomSuffixOptions": [12733,12688],
                "scalingOptions":{"0":{"ilvl":63,"randPropPoints":21,"stats":{"27":253}}}}
        suffixes = {12733: {"unitStats":{"stats":[0]*14+[20000,20000]}}}
        data = gear["random_items"]({15686:roll,15687:roll},suffixes)
        self.assertIn("[12733]={ap=20000,rap=20000}",data)
        self.assertEqual(data.count("[12733]=1"),1)
        self.assertEqual(data.count("points=21"),2)
        self.assertNotIn("12688",data)

    def test_same_per_swing_damage_is_shared_by_weapon_enchants(self):
        render = gear["gear_enchants"]
        data = render([{"effectId":664,"weaponDamage":7},
                       {"effectId":805,"weaponDamage":4,"enchantType":1},
                       {"effectId":805,"weaponDamage":4}])
        self.assertIn("[664]={weaponDamage=7}", data)
        self.assertEqual(data.count("[805]={weaponDamage=4}"), 1)
        with self.assertRaises(ValueError):
            render([{"effectId":805,"weaponDamage":4},{"effectId":805,"weaponDamage":5}])

    def test_spell_enchants_use_item_link_effect_ids_and_both_channels(self):
        render = gear["gear_enchants"]
        def enchant(effect, healing, damage):
            return {"effectId": effect, "spellId": 123456, "unitStats": {"stats": [0]*4+[healing, damage]}}
        data = render([enchant(8211,55,55), enchant(2505,55,19), enchant(2584,24,0),
                       enchant(1,0,0), {"effectId": 2}])
        self.assertIn("[8211]={sp=55,heal=55}", data)
        self.assertIn("[2505]={sp=19,heal=55}", data)
        self.assertIn("[2584]={sp=0,heal=24}", data)
        self.assertNotIn("[1]=", data)
        self.assertNotIn("[2]=", data)
        with self.assertRaises(ValueError):
            render([enchant(2505,55,19), enchant(2505,6,6)])
        aura = enchant(2590,24,0)
        aura["unitStats"]["stats"] = [0,0,10,0,24] + [0]*26 + [4]
        kit = {"effectId": 8482, "unitStats": {"stats": [0]*4 + [2,2] + [0]*22 + [16]}}
        self.assertIn("[2590]={sp=0,heal=24,sta=10,mp5=4}",render([aura]))
        self.assertIn("[8482]={sp=2,heal=2,armor=16}",render([kit]))
        self.assertIn("[1886]={sta=9}",render([{"effectId":1886,"unitStats":{"stats":[0,0,9]}}]))
        scope = {"effectId":2523,"unitStats":{"pseudoStats":[0]*24+[3]}}
        self.assertIn("[2523]={fixed={rangedHit=3}}",render([scope]))

    def test_class_sets_keep_piece_counts_classes_and_creature_requirements(self):
        read = gear["EFFECTS"]["class_set_bonuses"]
        def aura(name, amount, mask=0):
            return ("E_APPLY_AURA", "A_MOD_" + name, amount, mask, 0)
        items = [{"setId": 2108, "classAllowlist": [2]}, {"setId": 2098, "classAllowlist": [8]},
                 {"setId": 2102, "classAllowlist": [1]}]
        table = {
            1300949: [aura("SKILL", 7, 95)], 1301083: [aura("RATING", 12, 8388608)],
            1300947: [aura("HIT_CHANCE", 1), aura("SPELL_HIT_CHANCE", 1)],
            1301079: [aura("DAMAGE_DONE_CREATURE", 21, 8)],
            1335846: [aura("DAMAGE_DONE", 14, 126), aura("HEALING_DONE", 14, 126)],
            1300968: [aura("MELEE_RANGED_HASTE_2", 1), aura("CASTING_SPEED_NOT_STACK", 1)],
            1301095: [aura("MELEE_ATTACK_POWER_VERSUS", 36, 64), aura("RANGED_ATTACK_POWER_VERSUS", 36, 64)],
            1335843: [aura("ATTACK_POWER", 24), aura("RANGED_ATTACK_POWER", 24)],
        }
        self.assertEqual(read(items, table), {
            2108: {2: {"def": 7}, 4: {"expertise": 12}},
            2098: {2: {"physicalHit": 1, "spellHit": 1}, 4: {"power": 14, "target": {4: {"sp": 21}}}},
            2102: {2: {"haste": 10}, 4: {"ap": 24, "target": {6: {"ap": 36}}}},
        })
        with self.assertRaises(ValueError):
            read(items + [{"setId": 2108, "classAllowlist": [1, 2]}], table)
        table[1300968].pop()
        with self.assertRaises(ValueError):
            read(items, table)

    def test_missing_specs_use_pinned_results(self):
        read = gear["PRESETS"]["simulated"]
        with self.assertRaises(ValueError):
            read("other-revision")
        tables = read(gear["SIM"])
        self.assertEqual(len(tables), 9)
        for key, row in tables.items():
            with self.subTest(key=key):
                if key == "PALADIN.protection":
                    for stat in ("def", "armor", "parry", "dodge", "bv", "mainHandDps"):
                        self.assertGreater(row[stat], 0)
                elif key in ("PALADIN.holy", "SHAMAN.restoration"):
                    self.assertEqual(row["heal"], 1)
                    self.assertGreater(row["mp5"], 0)
                    self.assertNotIn("hit", row)
                else:
                    self.assertEqual(row["sp"], 1)
                    self.assertGreater(row["effectDps"], 0)

    def test_simulation_uses_tank_ep_and_counts_armor_once(self):
        sim = run_path(str(SCRIPTS / "gear-sim.py"))
        self.assertEqual(set(sim["SPECS"].values()), set(gear["PRESETS"]["SIMULATED"]))
        def result(strength, armor, haste, weapon):
            stats = [0] * 40
            stats[0], stats[27], stats[38], stats[19] = strength, armor, 10, haste
            return {"weights": {"stats": stats, "pseudo_stats": [weapon] + [0] * 24}}
        row = sim["metrics"]("protection", {"tps": result(2, 0.2, 3, 8), "dtps": result(-0.03, -0.1, 0.3, 0.1)})
        self.assertAlmostEqual(row["str"], 1.3)
        self.assertAlmostEqual(row["armor"], 1.1)
        self.assertAlmostEqual(row["haste"], -1.5)
        self.assertAlmostEqual(row["mainHandDps"], 3)

    def test_caster_ep_preserves_damage_losses(self):
        sim = run_path(str(SCRIPTS / "gear-sim.py"))
        raw = [0] * 40
        raw[5], raw[19] = 0.5, -0.125
        row = sim["metrics"]("fire", {"dps": {"weights": {"stats": raw},
                                             "ep_values": {"stats": list(map(abs, raw))}}})
        self.assertEqual(row["haste"], -0.25)
        self.assertEqual(row["effectDps"], 2)
        raw[5] = 0
        with self.assertRaises(ValueError):
            sim["metrics"]("fire", {"dps": {"weights": {"stats": raw}}})

    def test_restoration_druid_uses_healing_and_mana_costs(self):
        model = gear["PRESETS"]["restoration_druid"]
        spells = """
\t{ID: 17106, Name: "Reflection", BasePoints: 50},
\t{ID: 25297, Name: "Healing Touch", BasePoints: 2332, SPCoef: 1, CastTimeMs: 3500, Cost: 840},
\t{ID: 25299, Name: "Rejuvenation", BasePoints: 194, SPCoef: 0.2, GCDMs: 1500,
     DurationMs: 12000, PeriodMs: 3000, Cost: 360},
\t{ID: 25300},
    17106:   {{17, 33, 50}},
"""
        weights = model(spells)
        self.assertEqual(weights["heal"], 1)
        self.assertGreater(weights["int"], 15 * weights["mana"])
        self.assertAlmostEqual(weights["spi"], weights["mp5"] * 5 * 0.5 / 8, places=4)
        self.assertGreater(weights["crit"], 0)
        self.assertGreater(weights["haste"], 0)
        cheap = model(spells.replace("Cost: 840", "Cost: 1").replace("Cost: 360", "Cost: 1"))
        self.assertEqual(cheap["mp5"], 0)
        self.assertGreater(cheap["haste"], weights["haste"])
        with self.assertRaises(ValueError):
            model(spells.replace("17, 33, 50", "5, 10, 15"))

    def test_preset_weights_keep_defense_zero_negative_and_weapon_terms(self):
        extract = gear["PRESETS"]["extract"]
        text = """export const Example = PresetUtils.makePresetEpWeights('Example',
            Stats.fromMap({
                [Stat.StatDefenseRating]: 0.32, [Stat.StatBlockRating]: 0,
                [Stat.StatArmor]: 0.07, [Stat.StatBonusArmor]: 0.07,
                [Stat.StatHasteRating]: -0.09,
            }, {
                [PseudoStat.PseudoStatRangedHitPercent]: 0.25 * Mechanics.HIT_RATING_PER_HIT_PERCENT,
                [PseudoStat.PseudoStatMainHandDps]: 1.39,
            }));"""
        self.assertEqual(extract(text, "Example"), ("Example", {
            "def": 0.32, "block": 0, "armor": 0.07, "haste": -0.09, "rangedHitPercent": 2.5, "mainHandDps": 1.39,
        }))
        for bad in ("StatMystery", "StatParryRating + 1"):
            with self.assertRaises(ValueError):
                extract(text.replace("StatDefenseRating", bad), "Example")
        with self.assertRaises(ValueError):
            extract(text.replace("0.32", "adjust(0.32)"), "Example")
        with self.assertRaises(ValueError):
            extract(text.replace("StatBonusArmor]: 0.07", "StatBonusArmor]: 0.12"), "Example")

    def test_fixed_stats_only(self):
        texts = ["Item Level 61", "-3 Strength", "+4 Stamina", "2,089 Armor", "38 Block",
                 "+24 Block Value", "Restores +2 mana per 5 sec.", "Use: +500 Strength",
                 "Equip: Improves your chance to get a Critical Strike with Spells by 1.0%.",
                 "Equip: Improves your chance to hit by 1.0%.", "Set: Increased Defense +20."]
        card = {"lines": [{"text": t} for t in texts]}
        self.assertEqual(gear["reward_row"](card),
                         dict(level=61, str=-3, sta=4, armor=2089, bv=24, mp5=2, hit=10))
        self.assertEqual(gear["reward_row"]({"lines": [{"text": "143 Armor"}, {"text": "-100 Armor"}]}),
                         {"armor": 43})

    def test_sorcerers_robes_keep_permanent_spell_piercing(self):
        card = {"lines": [{"text": "Equip: Your spells pierce 5 Magical Resistance."},
                          {"text": "Use: Your spells pierce 20 Magical Resistance."},
                          {"text": "(4) Set : Your spells pierce 10 Magical Resistance."}]}
        self.assertEqual(gear["reward_row"](card), {"pierce": 5})

    def test_review_cannot_overwrite_other_sources_or_insert_random_items(self):
        merge = gear["add_reviewed"]
        rows = {1: dict(level=15, sta=6)}
        merge(rows, {2}, {"1": dict(level=15, agi=-2), "3": dict(level=12, armor=20)})
        self.assertEqual(rows[1], dict(level=15, sta=6, agi=-2))
        self.assertEqual(rows[3], dict(level=12, armor=20))
        correction = {"3": dict(level=12, baseArmor=20, armor=15)}
        merge(rows, {2}, correction)
        self.assertEqual(rows[3], dict(level=12, baseArmor=20, armor=15))
        with self.assertRaises(ValueError):
            merge(rows, {2}, correction)
        for key, row in [("1", dict(level=16, spi=5)), ("1", dict(level=15, sta=7)),
                         ("2", dict(level=11, armor=8)), ("4", dict(level=13, unknown=4))]:
            with self.subTest(key=key, row=row), self.assertRaises(ValueError):
                merge(rows, {2}, {key: row})

    def test_seen_filter_joins_by_id(self):
        audit = run_path(str(SCRIPTS / "audit-gear.py"))
        self.assertEqual(audit["differences"]({"level": 40, "dps": 28.9063, "speed": 3.2},
                                              {"il": 40, "dmg": [74, 111, 0], "spd": 3200}), {})
        items = [{"id": n, "c": 4} for n in (1, 2, 3, 4)] + [{"id": 5, "c": 9}]
        sources = {"3": ["q", "", 0, 1], "1": ["v", "", 1, 0], "5": ["c", "", 0, 1]}
        self.assertEqual(audit["seen_ids"](items, sources), {3, 5})
        self.assertEqual(audit["base_stats"]({"st": [[5, 12], [5, 10], [6, -3], [52, 10]]}),
                         dict(int=22, spi=-3, frostRes=10))

    def test_effects_need_rates_and_fixed_stats(self):
        effects = run_path(str(SCRIPTS / "gear_effects.py"))
        self.assertAlmostEqual(effects["uptime"](10, 0.03, 30), 10 / (30 + 1/0.03))
        self.assertLess(effects["uptime"](60, 1/60, 0), 1)
        stats = {"scalingOptions": {"0": {"stats": {"14": 12, "15": 12}}}, "effectDurationMs": 10000}
        def estimate(**effect):
            return effects["estimate"]({"id": 1}, {**stats, **effect}, {}, gear["FIELDS"])
        self.assertEqual(estimate(onUse={"cooldownMs": 60000}), {"ap": 2})
        self.assertFalse(estimate(proc={}))
        self.assertFalse(estimate(onUse={"cooldownMs": 0}))
        self.assertFalse(estimate(onUse={"cooldownMs": 60000}, maxCumulativeStacks=2))
        self.assertFalse(estimate(onUse={"cooldownMs": 60000}, stackingAura={"buffId": 1}))
        for key in (4696, 273137, 12532, 15873, 23047):
            with self.subTest(item=key):
                self.assertFalse(effects["estimate"]({"id": key}, {**stats, "onUse": {"cooldownMs": 600000}},
                                                      {}, gear["FIELDS"]))

    def test_measured_weapon_rates_require_both_ids_and_a_matching_rate(self):
        effects = run_path(str(SCRIPTS / "gear_effects.py"))
        raw = ('ItemID: 937, SpellID: 18138, PPM: 1.05, Reason: "test", Source: "EV-0136",\n'
               'ItemID: 938, SpellID: 18138, PPM: 1.05, Reason: "test", Source: "Classic",')
        rates = effects["measured_rates"](raw)
        self.assertEqual(rates, {(937, 18138): 1.05})
        table = {18138: [("E_SCHOOL_DAMAGE", None, 125, 0, 0)]}
        def check(item, ppm):
            return effects["estimate"]({"id": item, "weaponSpeed": 2.5},
                                       {"proc": {"ppm": ppm}, "buffId": 18138}, table, gear["FIELDS"], rates)
        self.assertEqual(check(937, 1.05), {"dps": 2.1875})
        self.assertFalse(check(938, 1.05))
        self.assertFalse(check(937, 2))


if __name__ == "__main__":
    unittest.main()
