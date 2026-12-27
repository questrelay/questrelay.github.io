from pathlib import Path
from runpy import run_path
import unittest


gear = run_path(str(Path(__file__).resolve().parents[1] / "scripts/gear_effects.py"))


def aura(name, amount, misc=0):
    return ("E_APPLY_AURA", "A_MOD_" + name, amount, misc, 0)


class GearSetTest(unittest.TestCase):
    def test_tuft_averages_dodge_chance_as_rating(self):
        effect = {"buffId": 1315844, "effectDurationMs": 15000,
                  "onUse": {"cooldownMs": 300000, "categoryCooldownMs": 15000}}
        table = {1315844: [aura("DODGE_PERCENT", 5)]}
        self.assertEqual(gear["estimate"]({"id": 280060}, effect, table, {}), {"dodge": 3})

    def test_physical_hit_includes_ranged_and_remains_separate_from_spell_hit(self):
        source = """
\tshared.NewParsedItemSet(143, "Devilsaur Armor", nil, map[int32][]int32{
\t\t2: {460230},
\t\t// 3: {7597},
\t})
"""
        table = {460230: [aura("HIT_CHANCE", 2), aura("SPELL_HIT_CHANCE", 2)],
                 7597: [aura("WEAPON_CRIT_PERCENT", 1)]}
        self.assertEqual(gear["set_bonuses"](source, "", table),
                         {143: {2: {"physicalHit": 2, "spellHit": 2}}})

    def test_weapon_restricted_hit_is_not_general_physical_hit(self):
        spells = """
\t{ID: 22780, Name: "Ranged Hit Bonus +3", EquipClass: 2, EquipSubclass: 262156,
\t\tEffects: []Effect{
\t\t\t{Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_MOD_HIT_CHANCE, BasePoints: 3},
\t\t}},
"""
        self.assertNotIn(22780, gear["spells"](spells))

    def test_arathi_leather_helper_is_shared_by_both_factions(self):
        manual = """
func arathiLeatherSet(id int32, name string) *core.ItemSet {
\treturn core.NewItemSet(core.ItemSet{
\t\tID: id, Name: name,
\t\tBonuses: map[int32]core.ApplySetBonus{
\t\t\t3: shared.ParsedSetBonus(spelldata.MustFind(7597)),
\t\t},
\t})
}
var a = arathiLeatherSet(471, "The Highlander's Purpose")
var h = arathiLeatherSet(486, "The Defiler's Purpose")
"""
        table = {7597: [aura("WEAPON_CRIT_PERCENT", 1)]}
        self.assertEqual(gear["set_bonuses"]("", manual, table),
                         {471: {3: {"physicalCrit": 1}}, 486: {3: {"physicalCrit": 1}}})

    def test_manual_sets_accept_name_before_id_and_multiple_spells(self):
        manual = """
\tdungeonSpellDamage = spelldata.MustFind(9346)
\tdungeonTwoAttack = spelldata.MustFind(14049)
\tdungeonTwoDamage = spelldata.MustFind(14047)
var mage = core.NewItemSet(core.ItemSet{
\tName: "Magister's Regalia",
\tID: 181,
\tBonuses: map[int32]core.ApplySetBonus{
\t\t3: shared.ParsedSetBonus(dungeonSpellDamage),
\t\t5: suddenInsightMana(magisterManaProc, "Magister's Regalia - 5PC"),
\t},
})
var druid = core.NewItemSet(core.ItemSet{
\tID: 185,
\tBonuses: map[int32]core.ApplySetBonus{
\t\t3: shared.ParsedSetBonus(dungeonSpellDamage, spelldata.MustFind(9336)), // Wildheart
\t},
})
var reissue = core.NewItemSet(core.ItemSet{
\tID: 1667,
\tBonuses: map[int32]core.ApplySetBonus{
\t\t6: shared.ParsedSetBonus(dungeonTwoAttack, dungeonTwoDamage),
\t},
})
"""
        table = {9346: [aura("DAMAGE_DONE", 18, 126), aura("HEALING_DONE", 18, 126)],
                 9336: [aura("ATTACK_POWER", 30), aura("RANGED_ATTACK_POWER", 30)],
                 14049: [aura("ATTACK_POWER", 40), aura("RANGED_ATTACK_POWER", 40)],
                 14047: [aura("DAMAGE_DONE", 23, 126), aura("HEALING_DONE", 23, 126)]}
        self.assertEqual(gear["set_bonuses"]("", manual, table), {
            181: {3: {"power": 18}}, 185: {3: {"power": 18, "ap": 30}},
            1667: {6: {"power": 23, "ap": 40}},
        })

    def test_handwritten_plate_bonuses_use_only_fixed_stat_auras(self):
        manual = """
var plate = core.NewItemSet(core.ItemSet{
\tID: 321,
\tBonuses: map[int32]core.ApplySetBonus{
\t\t2: func(_ core.Agent, setBonusAura *core.Aura) {
\t\t\tsetBonusAura.
\t\t\t\tAttachStatBuff(stats.DefenseRating, 7*core.DefenseRatingPerDefenseLevel).
\t\t\t\tExposeToAPL(13385)
\t\t},
\t\t3: func(_ core.Agent, setBonusAura *core.Aura) {
\t\t\tsetBonusAura.
\t\t\t\tAttachStatsBuff(stats.Stats{stats.PhysicalHitPercent: 1, stats.SpellHitPercent: 1}).
\t\t\t\tExposeToAPL(1251990)
\t\t},
\t\t4: func(_ core.Agent, setBonusAura *core.Aura) {
\t\t\tsetBonusAura.AttachProcTrigger(trigger).ExposeToAPL(13385)
\t\t},
\t},
})
"""
        table = {13385: [aura("SKILL", 7, 95)], 1251990: [aura("HIT_CHANCE", 1), aura("SPELL_HIT_CHANCE", 1)]}
        self.assertEqual(gear["set_bonuses"]("", manual, table),
                         {321: {2: {"def": 7}, 3: {"physicalHit": 1, "spellHit": 1}}})

    def test_ratings_resistances_and_non_defense_skills(self):
        stats = gear["set_stats"]
        self.assertEqual(stats([aura("RATING", 21, 1792), aura("RATING", 5, 224),
                                aura("EXPERTISE", 2), aura("WEAPON_CRIT_PERCENT", 1)]),
                         {"crit": 21, "hit": 5, "expertise": 20, "fixedExpertise": 2, "physicalCrit": 1})
        self.assertEqual(stats([aura("RATING", 12, 8388608)]), {"expertise": 12})
        self.assertFalse(stats([aura("RATING", 12, 8388609)]))
        self.assertEqual(stats([aura("RESISTANCE", 10, 32), aura("DAMAGE_DONE", 29, 2)]),
                         {"shadowRes": 10, "holy": 29})
        self.assertFalse(stats([aura("SKILL", 1, 173)]))

    def test_target_and_night_bonuses_keep_their_conditions(self):
        source = """
\tshared.NewParsedItemSet(241, "Scale of the Gods", nil, map[int32][]int32{
\t\t2: {18681, 1308237},
\t})
\tshared.NewParsedItemSet(261, "Spirit of Eskhandar", nil, map[int32][]int32{
\t\t2: {1298478},
\t\t3: {1314828},
\t})
"""
        table = {18681: [aura("RESISTANCE", 10, 126)], 1308237: [aura("FLAT_SPELL_DAMAGE_VERSUS", 53, 2)],
                 1298478: [aura("MELEE_ATTACK_POWER_VERSUS", 30, 64), aura("RANGED_ATTACK_POWER_VERSUS", 30, 64)],
                 1314828: [aura("CRIT_PCT", 1)]}
        header = '\n\t{ID: 1314828, Name: "Spirit of Eskhandar", AreaBonusTypes: []int32{12}, AreaMultiplier: 2,'
        sets = gear["set_bonuses"](source, "", table, header)
        self.assertEqual(sets[241][2]["target"], {3: {"sp": 53}})
        self.assertEqual(sets[241][2]["fireRes"], 10)
        self.assertNotIn("sp", sets[241][2])
        self.assertEqual(sets[261], {2: {"target": {6: {"ap": 30}}},
                                     3: {"allCrit": 1, "area": {12: {"allCrit": 1}}}})


if __name__ == "__main__":
    unittest.main()
