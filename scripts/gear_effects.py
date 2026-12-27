"""Read the pinned WoWSims Forever records without executing any upstream code."""
from collections import Counter
from math import expm1, isfinite
import re


def spells(source):
    # Only constant effect amounts are safe outside a fight simulation.
    table = {}
    for block in source.split("\n\t{ID: ")[1:]:
        # A weapon restriction can turn a physical bonus into one for a
        # particular hand or weapon family. Keep those out of general stats.
        if "EquipClass:" in block.partition("\n")[0]:
            continue
        key = int(block.partition(",")[0])
        rows = []
        for line in block.splitlines():
            if "Type: dbcenums.E_" not in line:
                continue
            fields = dict(re.findall(r"\b(\w+): (?:dbcenums\.)?([-\w.]+)", line))
            if any(k in fields for k in ("PPL", "Scaling", "PointsPerCombo", "TriggerSpell")):
                rows = []
                break
            rows.append((fields.get("Type"), fields.get("Aura"), float(fields.get("BasePoints", 0)),
                         int(fields.get("Misc", 0)), int(fields.get("PeriodMs", 0))))
        if rows:
            table[key] = rows
    return table


def normalized(stats):
    if stats.get("ap") == stats.get("rap"):
        stats.pop("rap", None)
    if stats.get("sp") and stats["sp"] == stats.get("heal"):
        stats["power"] = stats.pop("sp")
        del stats["heal"]
    return stats


def numeric(stats, fields):
    raw = stats.items() if isinstance(stats, dict) else enumerate(stats)
    out = Counter()
    for index, amount in raw:
        if not amount:
            continue
        if int(index) in (27, 28, 38):
            out["armor"] += amount
        elif int(index) in fields:
            out[fields[int(index)][0]] += amount
    return normalized(out)


def pseudo_stats(unit):
    # Preserve attack-specific bonuses on both the item and its area effects.
    values = unit.get("pseudoStats", [])
    fields = ((9, "holyHitPercent"), (14, "meleeCrit"), (15, "spellCrit"),
              (24, "rangedHit"), (25, "rangedCrit"), (37, "feralSkill"))
    return {field: values[index] for index, field in fields if index < len(values) and values[index]}


def set_stats(effects):
    # Tier 1 grants one shared attack and cast speed increase. Count it
    # once at level 60's 10 haste rating per percent, only with both auras.
    if (len(effects) == 2 and {row[1] for row in effects} ==
            {"A_MOD_MELEE_RANGED_HASTE_2", "A_MOD_CASTING_SPEED_NOT_STACK"}
            and all(row[0] == "E_APPLY_AURA" and row[2] == effects[0][2] > 0 for row in effects)):
        return {"haste": effects[0][2] * 10}
    result = Counter()
    for kind, aura, amount, misc, _ in effects:
        # Blessed Plate's party aura also applies to its wearer (WoWSims R-0059).
        if kind == "E_APPLY_AREA_AURA_PARTY" and aura == "A_MOD_HEALTH_REGEN_IN_COMBAT" and amount:
            result["hp5"] += amount
            continue
        if kind != "E_APPLY_AURA" or not amount:
            return {}
        if aura == "A_MOD_STAT" and 0 <= misc <= 4:
            result[("str", "agi", "sta", "int", "spi")[misc]] += amount
        elif aura == "A_MOD_RESISTANCE" and (misc in SCHOOLS or misc in (124, 126)):
            for mask, school in SCHOOLS.items():
                if misc & mask:
                    result[school + "Res"] += amount
        elif aura == "A_MOD_SKILL" and misc == 95:  # Defense, one rating per level.
            result["def"] += amount
        elif aura == "A_MOD_EXPERTISE":
            # Deathbone Guardian grants a percentage absent from the rating API.
            result["expertise"] += amount * 10
            result["fixedExpertise"] += amount
        elif aura == "A_MOD_RATING" and misc == 1 << 23:
            result["expertise"] += amount
        elif aura == "A_MOD_DODGE_PERCENT":
            # Forever's level-60 DodgeRatingPerDodgePercent (sim/core/base_stats_auto_gen.go).
            result["dodge"] += amount * 12
        elif aura == "A_MOD_RATING" and misc in (224, 1792):
            # All melee, ranged and spell bits. The amount is already a rating.
            result["hit" if misc == 224 else "crit"] += amount
        elif aura == "A_MOD_TARGET_RESISTANCE" and misc in (124, 126):
            result["pierce"] += abs(amount)
        elif aura == "A_MOD_DAMAGE_DONE" and misc == 126:
            result["sp"] += amount
        elif aura == "A_MOD_DAMAGE_DONE" and misc == 2:
            result["holy"] += amount
        elif aura == "A_MOD_HEALING_DONE" and misc == 126:
            result["heal"] += amount
        elif aura == "A_MOD_POWER_REGEN" and misc == 0:
            result["mp5"] += amount
        elif aura in SET_FIELDS:
            result[SET_FIELDS[aura]] += amount
        else:
            return {}
    return normalized(result)


SCHOOLS = {4: "fire", 8: "nature", 16: "frost", 32: "shadow", 64: "arcane"}
SET_FIELDS = {
    "A_MOD_ATTACK_POWER": "ap", "A_MOD_RANGED_ATTACK_POWER": "rap",
    "A_MOD_ARMOR_NO_MODS": "armor", "A_MOD_WEAPON_CRIT_PERCENT": "physicalCrit",
    "A_MOD_SPELL_CRIT_CHANCE": "spellCrit", "A_MOD_HIT_CHANCE": "physicalHit",
    "A_MOD_SPELL_HIT_CHANCE": "spellHit", "A_MOD_CRIT_PCT": "allCrit",
    "A_MOD_BLOCK_PERCENT": "blockPercent",
}
# Creature type masks and proto MobType IDs have different orders (spelldata/mob_types.go).
MOB_TYPES = {1: 1, 2: 3, 4: 2, 8: 4, 16: 5, 32: 8, 64: 6, 256: 7}
VERSUS_FIELDS = {
    "A_MOD_MELEE_ATTACK_POWER_VERSUS": "ap", "A_MOD_RANGED_ATTACK_POWER_VERSUS": "rap",
    "A_MOD_FLAT_SPELL_DAMAGE_VERSUS": "sp",
}


def set_bonus(ids, table, areas):
    base, targets, extra = [], {}, {}
    for spell in ids:
        if not table.get(spell):
            return {}
        for effect in table[spell]:
            kind, aura, amount, mask, _ = effect
            # Only these caster sets call shared.AttachSpellDamageVersus.
            if aura == "A_MOD_DAMAGE_DONE_CREATURE" and spell in (1301073, 1301079, 1301087, 1301092, 1301094):
                aura = "A_MOD_FLAT_SPELL_DAMAGE_VERSUS"
            if kind == "E_APPLY_AURA" and aura in VERSUS_FIELDS:
                if spell in areas:
                    return {}  # The catalog cannot express a combined target and area requirement.
                for bit, target in MOB_TYPES.items():
                    if mask & bit:
                        targets.setdefault(target, Counter())[VERSUS_FIELDS[aura]] += amount
                continue
            base.append(effect)
            # AreaMultiplier is the total in the matching area. The ordinary
            # bonus is already in base, so add only the difference at night.
            if spell in areas:
                area, multiplier = areas[spell]
                extra.setdefault(area, []).append((kind, aura, amount * (multiplier - 1), mask, 0))
    stats = set_stats(base)
    if base and not stats:
        return {}
    if targets:
        stats["target"] = {key: normalized(row) for key, row in targets.items()}
    if extra:
        stats["area"] = {key: set_stats(rows) for key, rows in extra.items()}
    return stats


def set_bonuses(source, manual, table, spell_source=""):
    bonuses = {}
    areas = {int(spell): (int(area), float(multiplier)) for spell, area, multiplier in re.findall(
        r"\n\t\{ID: (\d+),[^\n]*AreaBonusTypes: \[\]int32\{(\d+)\}, AreaMultiplier: ([\d.]+),", spell_source)}

    def register(key, pieces, ids):
        if bonus := set_bonus(ids, table, areas):
            bonuses.setdefault(int(key), {})[int(pieces)] = bonus

    # Match active registrations only. Commented-out entries, profession
    # requirements and bespoke class effects need their own rules.
    for key, body in re.findall(r"\n\tshared\.NewParsedItemSet\((\d+),(.+?)\n\t\}\)", source, re.S):
        for pieces, ids in re.findall(r"\n\t\t(\d+): \{([\d, ]+)\}", body):
            register(key, pieces, map(int, ids.split(",")))

    manual = re.sub(r"//[^\n]*", "", manual)
    names = dict(re.findall(r"(\w+)\s*=\s*spelldata\.MustFind\((\d+)\)", manual))
    arathi = re.findall(r"= arathiLeatherSet\((\d+),", manual)
    pattern = r"(func arathiLeatherSet\([^\n]+\n\treturn )?core\.NewItemSet\(core\.ItemSet\{(.+?)\n\t?\}\)"
    for helper, body in re.findall(pattern, manual, re.S):
        keys = arathi if helper else re.findall(r"\n\tID:\s+(\d+),", body)
        for pieces, tokens in re.findall(r"\n\t+(\d+):\s+shared\.ParsedSetBonus\((.*)\),", body):
            ids = [names.get(token, token.removeprefix("spelldata.MustFind(").removesuffix(")"))
                   for token in re.split(r",\s*", tokens)]
            if all(spell.isdigit() for spell in ids):
                for key in keys:
                    register(key, pieces, map(int, ids))
        # Imperial and Blessed Plate attach permanent stat buffs by hand.
        # ExposeToAPL names the matching spell. Never import a proc's buff.
        for pieces, spell in re.findall(
                r"\n\t\t(\d+): func\(_ core\.Agent, setBonusAura \*core\.Aura\) \{\s+"
                r"setBonusAura\.\s*AttachStats?Buff\([^\n]+\)\.\s*ExposeToAPL\((\d+)\)\s+\},", body):
            for key in keys:
                register(key, pieces, [int(spell)])
    return bonuses


# Fixed-stat registrations outside sim/common/forever at the pinned revision.
# sim/{warrior,mage}/items.go and sim/{paladin,hunter,priest,shaman,warlock,druid}/item_sets.go
# supply the thresholds and spell IDs. Read values and creature masks from
# spells_auto_gen.go. Never apply a class spell modifier as a general stat.
CLASS_SETS = {
    # Set ID -> (required class ID, spells by piece count)
    2098: (8, {2: [1300947], 4: [1301079, 1335846]}),  # Manaflare Regalia
    2100: (9, {2: [1300966], 4: [1301094, 1335846]}),  # Demonheart Raiment
    2101: (3, {2: [1300945], 4: [1301078, 1335843]}),  # Wildstalker Armor
    2102: (1, {2: [1300968], 4: [1301095, 1335843]}),  # Battlegear of Glory
    2103: (1, {2: [1300970], 4: [1301096]}),           # Battleplate of Glory
    2104: (5, {2: [1300954], 4: [1301085]}),           # Vestments of Conviction
    2105: (5, {2: [1300955], 4: [1301087, 1335846]}),  # Raiments of Conviction
    2106: (2, {2: [1300951], 4: [1301084, 1335843]}),  # Justice Battlegear
    2107: (2, {2: [1300948], 4: [1301080]}),           # Justice Armor
    2108: (2, {2: [1300949], 4: [1301083]}),           # Justice Battleplate
    2109: (7, {2: [1300960], 4: [1301093]}),           # The Spiritcaller
    2110: (7, {2: [1300957], 4: [1301090, 1335843]}),  # The Spiritcaller's Rage
    2111: (7, {2: [1300959], 4: [1301092, 1335846]}),  # The Spiritcaller's Storm
    2113: (11, {2: [1300942], 4: [1301076]}),          # Grovekeeper Rage
    2114: (11, {2: [1300940], 4: [1301073, 1335846]}), # Grovekeeper Eclipse
    2115: (11, {2: [1300934], 4: [1301075, 1335843]}), # Grovekeeper Ferocity
    # Zul'Gurub
    479: (11, {2: [21618]}), 480: (5, {2: [9408]}),
    481: (9, {2: [9417]}), 482: (8, {2: [9417]}),
    # PvP. The higher ranks reverse the two- and six-piece thresholds.
    **dict.fromkeys((344, 549), (5, {2: [14047], 6: [14467]})),
    **dict.fromkeys((389, 390), (5, {2: [14467], 6: [14047]})),
    **dict.fromkeys((2072, 2075), (5, {2: [467550], 6: [14467]})),
    **dict.fromkeys((2073, 2074), (5, {2: [14467], 6: [467550]})),
    **dict.fromkeys((345, 346, 541, 547), (9, {2: [14047], 6: [14467]})),
    **dict.fromkeys((391, 392), (9, {2: [14467], 6: [14047]})),
    **dict.fromkeys((539, 551), (11, {2: [467550], 6: [14467]})),
    **dict.fromkeys((2076, 2077), (11, {2: [14467], 6: [467550]})),
    **dict.fromkeys((2080, 2081), (11, {2: [14047], 6: [14467]})),
    **dict.fromkeys((2078, 2079), (11, {2: [14467], 6: [14047]})),
}


def class_set_bonuses(items, table):
    bonuses = {}
    for item in items:
        key = item.get("setId")
        if key not in CLASS_SETS:
            continue
        required, tiers = CLASS_SETS[key]
        if item.get("classAllowlist") != [required]:
            raise ValueError(f"Review class eligibility for set {key}")
        if key not in bonuses:
            bonuses[key] = {pieces: set_bonus(ids, table, {}) for pieces, ids in tiers.items()}
            if not all(bonuses[key].values()):
                raise ValueError(f"Review fixed stat spells for set {key}")
    return bonuses


def reward_effects(rewards, rows, data):
    """Keep use and triggered effects missing from the simulator's item effects."""
    for raw, reward in rewards.items():
        key = int(raw)
        if key == 11810 or "average" in data.get(key, {}):
            continue
        lines = [line["text"] for line in reward["lines"]]
        if not any(line.startswith(("Use: ", "Chance on hit: ", "Equip: When struck in combat")) for line in lines):
            continue
        # A trinket or held item can have an effect and no passive stats.
        # Require a slot on these cards to avoid treating potions as gear.
        if key not in rows and not ("Trinket" in lines or "Held In Off-hand" in lines):
            continue
        level = next((int(m[1]) for line in lines if (m := re.fullmatch(r"Item Level (\d+)", line))), None)
        if not level or any(key in table and table[key]["level"] != level for table in (rows, data)):
            continue
        data.setdefault(key, {"level": level})["unscored"] = 1


def reward_sets(rewards, rows, data, bonuses):
    # Original Dungeon Set 2 quest pieces have different effects from the
    # reissues. Use a separate key and verify the thresholds on all eight cards.
    groups = {}
    for key in range(21994, 22114):
        if str(key) not in rewards or key not in rows:
            continue
        lines = [row["text"] for row in rewards[str(key)]["lines"]]
        name = next((line for line in lines if line.endswith("(8 pieces)")), None)
        if not name:
            continue
        found = {}
        for text in lines:
            if text == "(2) Set : +8 All Resistances.":
                found[2] = dict.fromkeys(("arcaneRes", "fireRes", "frostRes", "natureRes", "shadowRes"), 8)
            elif text.startswith("(4) Set : "):
                # All nine original sets have a chance effect at four pieces.
                found[4] = {"unscored": 1}
            elif text == "(8) Set : +200 Armor.":
                found[8] = {"armor": 200}
            elif m := re.fullmatch(r"\(6\) Set : \+(\d+) Attack Power\.", text):
                found.setdefault(6, {})["ap"] = int(m[1])
            elif m := re.fullmatch(r"\(6\) Set : Increases damage and healing done by magical spells and effects by up to (\d+)\.", text):
                found.setdefault(6, {})["power"] = int(m[1])
        groups.setdefault(name, {})[key] = found
    if len(groups) != 9:
        raise ValueError("Dungeon Set 2 reward groups changed")
    for name, cards in groups.items():
        group = -min(cards)
        first = next(iter(cards.values()))
        if len(cards) != 8 or set(first) != {2, 4, 6, 8} or not all(card == first for card in cards.values()):
            raise ValueError(f"Review reward bonuses for {name}")
        bonuses[group] = first
        for key in cards:
            data[key] = {"level": rows[key]["level"], "set": group}


def uptime(duration, rate, cooldown):
    """Fraction of a renewal cycle covered by a refreshing, non-stacking buff."""
    if rate <= 0 or duration <= 0:
        return 0
    active = min(duration, cooldown) - expm1(-rate * max(0, duration - cooldown)) / rate
    return active / (cooldown + 1 / rate)


def damage(rows, duration, rate, cooldown):
    """Expected single-target DPS, with periodic damage clipped on refresh."""
    result = 0
    for kind, aura, amount, _, interval in rows:
        if kind == "E_SCHOOL_DAMAGE" and amount > 0:
            result += amount * rate / (1 + cooldown * rate)
        elif aura == "A_PERIODIC_DAMAGE" and interval > 0 and amount > 0:
            result += amount * uptime(duration, rate, cooldown) * 1000 / interval
        else:
            return {}
    return {"dps": round(result, 5)} if result else {}


UNMODELED_USES = {
    4696, 273137,  # Must sit and drink.
    12532,         # Cannot attack or cast during the armor buff.
    15873,         # Mixed physical and magical damage taken modifiers.
    18370,         # Vigilance Charm has three charges, so dodge can expire before 20s.
    23047,         # Healing charges are consumed on cast.
    272438,        # Weakness Analyzer expires on the first qualifying crit.
}


# sim/common/forever/stat_bonus_procs_auto_gen.go registers these stat buffs
# as IsWeaponProc. Only hits with the melee weapon can trigger them.
MELEE_STAT_PROCS = {647: 17152, 6622: 8191, 10626: 12686, 11817: 15602, 12790: 16916, 278661: 1308843}

# The numeric portion still contributes when another combat effect
# on the same spell requires encounter or incoming damage information.
UNSCORED_AURAS = {
    "A_SCHOOL_ABSORB", "A_DAMAGE_SHIELD", "A_PROC_TRIGGER_SPELL",
    "A_MECHANIC_IMMUNITY", "A_MOD_REGEN_DURING_COMBAT", "A_MOD_DECREASE_SPEED",
}


def measured_rates(source):
    # Some weapons have per-spell rates only. Ignore commented-out entries
    # and rates carried over from another expansion.
    source = re.sub(r"//[^\n]*", "", source)
    return {(int(item), int(spell)): float(rate) for item, spell, rate in re.findall(
        r'ItemID:\s*(\d+),\s*SpellID:\s*(\d+),\s*PPM:\s*([\d.]+),\s*'
        r'Reason:\s*"[^"]*",\s*Source:\s*"EV-\d+"', source)}


def estimate(item, effect, table, fields, rates=None):
    if (effect.get("maxCumulativeStacks", 1) > 1 or "stackingAura" in effect
            or item["id"] in UNMODELED_USES or item.get("mobTypes") or item.get("areaTypes")):
        return {}
    stats = numeric(effect.get("scalingOptions", {}).get("0", {}).get("stats", {}), fields)
    rows = table.get(effect.get("buffId"), [])
    duration = effect.get("effectDurationMs", 0) / 1000
    if "onUse" in effect:
        cooldown = effect["onUse"].get("cooldownMs", 0) / 1000
        if not cooldown:
            return {}
        if not stats and rows and all(row[0] == "E_SCHOOL_DAMAGE" for row in rows):
            return damage(rows, duration, 1 / cooldown, 0)
        if not 0 < duration <= cooldown:
            return {}
        if (item["id"] == 13965 and len(rows) == 1 and rows[0][1] == "A_MOD_CRIT_CHANCE_FOR_CASTER"):
            # Blackhand's Breadth marks the wearer's current target. Use the
            # base bonus only, since Humanoid doesn't imply Orc or Ogre.
            stats = {"enemyCrit": rows[0][2]}
        if not stats:
            stats = set_stats(rows)
        factor = duration / cooldown
    elif "proc" in effect:
        proc = effect["proc"]
        evidence = item.get("procRate", {})
        if not evidence and rates and item.get("weaponSpeed"):
            pair = (item["id"], effect["buffId"])
            if pair == (13952, 1298414):
                # Iceblade Hacker triggers on every landed swing (EV-0195).
                return damage(rows, duration, 1 / item["weaponSpeed"], 0)
            ppm = rates.get(pair)
            if ppm and ppm == proc.get("ppm") and not stats:
                if pair == (13952, 1298416):
                    # The second effect is a Frostbolt. Ignore its movement slow.
                    rows = [r for r in rows if r[0] == "E_SCHOOL_DAMAGE"]
                return damage(rows, duration, ppm / 60, proc.get("icdMs", 0) / 1000)
        if evidence.get("status") not in (1, 2, 3) or not evidence.get("rate"):
            return {}
        cooldown = evidence.get("icdMs", proc.get("icdMs", 0)) / 1000
        if evidence["kind"] == 1 and proc.get("ppm"):
            rate = evidence["rate"] / 60
        elif evidence["kind"] == 2 and proc.get("procChance"):
            # One eligible event every two seconds, as for Force of Will.
            rate = evidence["rate"] / 200
        else:
            return {}
        if not stats and rows and rows[0][0] == "E_ADD_EXTRA_ATTACKS":
            # Chance effects need the equipped weapon's swing interval.
            unit = "extraChance" if evidence["kind"] == 2 else "extraPpm"
            return {unit: evidence["rate"], "attacks": rows[0][2], "icd": cooldown}
        if not stats and item.get("weaponSpeed") and evidence["kind"] == 1:
            return damage(rows, duration, rate, cooldown)
        factor = uptime(duration, rate, cooldown)
    else:
        return {}
    # Ragehammer's item only lists AP. Its Enrage spell also increases
    # melee attack speed, with the same uptime as the AP.
    if stats and item["id"] == 10626 and effect.get("buffId") == 12686:
        stats["meleeHaste"] = next(row[2] for row in rows if row[1] == "A_MOD_MELEE_HASTE_3")
    average = {k: round(v * factor, 5) for k, v in stats.items() if factor}
    if any(k in average for k in ("hit", "physicalHit", "spellHit", "rangedHit")):
        # Clip hit at the cap while a timed effect is active, then average it.
        average["hitUptime"] = factor
    return average


def lua(value):
    if isinstance(value, dict):
        return "{" + ",".join((f"[{k}]" if isinstance(k, int) else k) + "=" + lua(v)
                              for k, v in sorted(value.items())) + "}"
    if not isfinite(value):
        raise ValueError("Invalid numeric effect")
    return str(int(value)) if value == int(value) else str(value)


def generate(items, fields, spell_source, set_source, manual, weapon_source, rewards, rows):
    table = spells(spell_source)
    bonuses = set_bonuses(set_source, manual, table, spell_source)
    bonuses.update(class_set_bonuses(items.values(), table))
    rates = measured_rates(weapon_source)
    data = {}
    for key, item in items.items():
        if not item.get("type") or item.get("randomSuffixOptions"):
            continue
        base = item["scalingOptions"]["0"]
        entry = {}
        if item.get("setId") in bonuses:
            entry["set"] = item["setId"]
        for source, field, selector in (("mobTypeStats", "target", "mobTypes"), ("areaStats", "area", "areaType")):
            for condition in base.get(source, []):
                stats = numeric(condition["unitStats"].get("stats", []), fields)
                stats.update(pseudo_stats(condition["unitStats"]))
                values = condition[selector]
                for choice in values if isinstance(values, list) else [values]:
                    if stats:
                        entry.setdefault(field, {}).setdefault(choice, Counter()).update(stats)
        for effect in item.get("itemEffects", []):
            stats = estimate(item, effect, table, fields, rates)
            if stats:
                if any(row[1] in UNSCORED_AURAS for row in table.get(effect.get("buffId"), ())):
                    entry["unscored"] = 1
                if key in MELEE_STAT_PROCS:
                    if "proc" not in effect or effect["buffId"] != MELEE_STAT_PROCS[key]:
                        raise ValueError(f"Review mixed weapon effects for {key}")
                    entry["meleeProc"] = 1
                entry.setdefault("average", Counter()).update(stats)
            elif key != 11810:
                # Force of Will has a separate damage-prevention model in Gear.lua.
                entry["unscored"] = 1
        if entry:
            data[key] = {"level": base["ilvl"], **entry}
    reward_sets(rewards, rows, data, bonuses)
    reward_effects(rewards, rows, data)
    if not bonuses or not data:
        raise ValueError("Missing Forever equipment effects")
    print(f"{len(bonuses)} sets, {sum('average' in e for e in data.values())} estimated items, "
          f"{sum('target' in e or 'area' in e for e in data.values())} conditional items.")
    return "".join("QuestRelay." + name + " = {\n" +
                   "".join(f"  [{k}]={lua(v)},\n" for k, v in sorted(rows.items())) + "}\n"
                   for name, rows in (("ForeverGearEffects", data), ("ForeverSetBonuses", bonuses)))
