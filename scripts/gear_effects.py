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


def set_stats(effects):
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
            result["expertise"] += amount * 10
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
        if len(cards) != 8 or set(first) != {2, 6, 8} or not all(card == first for card in cards.values()):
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
            stats = {"allCrit": rows[0][2]}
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
                values = condition[selector]
                for choice in values if isinstance(values, list) else [values]:
                    if stats:
                        entry.setdefault(field, {}).setdefault(choice, Counter()).update(stats)
        for effect in item.get("itemEffects", []):
            stats = estimate(item, effect, table, fields, rates)
            if stats:
                entry.setdefault("average", Counter()).update(stats)
            elif key != 11810:
                # Force of Will has a separate damage-prevention model in Gear.lua.
                entry["unscored"] = 1
        if entry:
            data[key] = {"level": base["ilvl"], **entry}
    reward_sets(rewards, rows, data, bonuses)
    if not bonuses or not data:
        raise ValueError("Missing Forever equipment effects")
    print(f"{len(bonuses)} sets, {sum('average' in e for e in data.values())} estimated items, "
          f"{sum('target' in e or 'area' in e for e in data.values())} conditional items.")
    return "".join("QuestRelay." + name + " = {\n" +
                   "".join(f"  [{k}]={lua(v)},\n" for k, v in sorted(rows.items())) + "}\n"
                   for name, rows in (("ForeverGearEffects", data), ("ForeverSetBonuses", bonuses)))
