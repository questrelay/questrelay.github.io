"""Generate the addon's offline Forever gear catalog. Only this build step needs the network."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from runpy import run_path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "addon/QuestRelay_Guide/GearData.lua"
REVIEWED = ROOT / "scripts/gear-reviewed.json"
SIM = "e877441dff80326cc98ac5c3095e1773d5a86f3c"
EG = "b0d2b4e293834cf6113b69d29aa71dfd959bb6da"
UPSTREAM = f"https://raw.githubusercontent.com/wowsims/forever/{SIM}"
DATABASE = UPSTREAM + "/assets/database"
RECORDINGS = f"https://raw.githubusercontent.com/JIVESCORP/eg-link-output-wowf/{EG}/data/wowf"
SOURCES = {
    "weapon_procs.go": (UPSTREAM + "/tools/database/overrides/weapon_procs.go", "0b18822a333562bb5ab95a28d0f41cdc81ab4f7572ac7392e44900690d88889f"),
    "db.json": (DATABASE + "/db.json", "41e02013fa4a41e27280b36464f324e4a6d9dc43cdca66c959c388419cc607d7"),
    "spells_auto_gen.go": (UPSTREAM + "/sim/core/spelldata/spells_auto_gen.go", "9ac635be0e6e63255b921bf32f31eb740b61e7cbd71dc9d9495b4324b5064b7a"),
    "item_sets_auto_gen.go": (UPSTREAM + "/sim/common/forever/item_sets_auto_gen.go", "92225e3fd7750bdd9adba84d9e2a3726805a2b0f935334e6dfcfe1becdf3abf4"),
    "items_sets.go": (UPSTREAM + "/sim/common/forever/items_sets.go", "dd32220bb91c7909645c4e7af85d20973308d2e7648ae8e361b059230b3c833a"),
    "leftover_db.json": (DATABASE + "/leftover_db.json", "6b284cf9fa44afbc02c5e884f0b4bb7cd467465d403d43a03b9188f0a6c87e30"),
    "tooltip_scan.json": (RECORDINGS + "/1.60.1.71427/tooltip_scan.enUS.json", "921380f4ff881dd61c3ad428d7ae857822b176040222163133084718eecd5fe3"),
    "stat_scan.json": (RECORDINGS + "/1.60.1.71542/stat_scan.enUS.json", "b14957190b2e137a2fe563f7014fa2bc94613fff4e6d6da9be78509942670c9f"),
}
PRESETS = run_path(str(ROOT / "scripts/gear_presets.py"))
EFFECTS = run_path(str(ROOT / "scripts/gear_effects.py"))
for path, digest in PRESETS["HASHES"].items():
    SOURCES[path.replace("/", "-")] = (f"{UPSTREAM}/ui/specs/{path}", digest)


def load(name, source):
    url, digest = SOURCES[name]
    if source:
        data = (source / name).read_bytes()
    else:
        with urlopen(url, timeout=45) as response:
            data = response.read()
    data = data.replace(b"\r\n", b"\n")
    if sha256(data).hexdigest() != digest:
        raise ValueError(f"Unrecognized {name}. Check the upstream revision and stat definitions.")
    return data.decode() if name.endswith((".go", ".ts")) else json.loads(data)


# WoWSims proto/common.proto Stat IDs and corresponding Forever GetItemStats keys.
FIELDS = {
    0: ("str", "STRENGTH"), 1: ("agi", "AGILITY"), 2: ("sta", "STAMINA"),
    3: ("int", "INTELLECT"), 4: ("heal", "SPELL_HEALING_DONE"), 5: ("sp", "SPELL_DAMAGE_DONE"),
    6: ("arcane", "SPELL_DAMAGE_DONE_ARCANE"), 7: ("fire", "SPELL_DAMAGE_DONE_FIRE"),
    8: ("frost", "SPELL_DAMAGE_DONE_FROST"), 9: ("holy", "SPELL_DAMAGE_DONE_HOLY"),
    10: ("nature", "SPELL_DAMAGE_DONE_NATURE"), 11: ("shadow", "SPELL_DAMAGE_DONE_SHADOW"),
    12: ("pierce", "SPELL_PENETRATION"),
    13: ("spi", "SPIRIT"), 14: ("ap", "ATTACK_POWER"), 15: ("rap", "RANGED_ATTACK_POWER"),
    16: ("feral", "FERAL_ATTACK_POWER"), 17: ("hit", "HIT_RATING"), 18: ("crit", "CRIT_RATING"),
    19: ("haste", "HASTE_RATING"), 20: ("armorPen", "ARMOR_PENETRATION_RATING"), 21: ("expertise", "EXPERTISE_RATING"),
    22: ("def", "DEFENSE_SKILL_RATING"), 23: ("block", "BLOCK_RATING"), 24: ("bv", "BLOCK_VALUE"),
    25: ("dodge", "DODGE_RATING"), 26: ("parry", "PARRY_RATING"),
    29: ("health", "HEALTH"), 30: ("mana", "MANA"), 31: ("mp5", "MANA_REGENERATION"),
    32: ("arcaneRes", "ARCANE_RESISTANCE"), 33: ("fireRes", "FIRE_RESISTANCE"),
    34: ("frostRes", "FROST_RESISTANCE"), 35: ("natureRes", "NATURE_RESISTANCE"),
    36: ("shadowRes", "SHADOW_RESISTANCE"), 37: ("physical", "DAMAGE_DONE"),
    39: ("hp5", "HEALTH_REGEN"),
}
NATIVE = {f"ITEM_MOD_{key}_SHORT": field for field, key in FIELDS.values()}
for school in ("arcane", "fire", "frost", "holy", "nature", "shadow", "physical"):
    NATIVE[f"ITEM_MOD_{school.upper()}_DAMAGE_DONE_SHORT"] = school
NATIVE.update(RESISTANCE0_NAME="armor", ITEM_MOD_SPELL_POWER_SHORT="power", ITEM_MOD_DAMAGE_PER_SECOND_SHORT="dps")
NATIVE.update({f"RESISTANCE{k}_NAME": v for k, v in enumerate(
    ["fireRes", "natureRes", "frostRes", "shadowRes", "arcaneRes"], 2)})


def item_row(item, observed):
    # Select only unconditional base stats. Never add use/proc, set, zone or target effects.
    base = item["scalingOptions"]["0"]
    stats = base.get("stats", {})
    fields = {FIELDS[int(k)][0]: v for k, v in stats.items() if int(k) in FIELDS}
    if fields.get("ap") == fields.get("rap"):
        fields.pop("rap", None)  # Ordinary attack power also benefits ranged attacks.
    if fields.get("sp") and fields["sp"] == fields.get("heal"):
        fields["power"] = fields.pop("sp")
        del fields["heal"]
    if item.get("weaponType") == 7:
        fields.pop("bv", None)  # The sim includes the shield's intrinsic block in this value.
    armor = stats.get("27", 0) + stats.get("28", 0)
    if armor:
        fields["armor"] = armor
    speed = item.get("weaponSpeed")
    if observed and observed["itemLevel"] == base["ilvl"]:
        # Real numeric client readings resolve discrepancies such as Atiesh's group aura
        # and the bonus-only block value on The Immovable Object. Ignore tooltip prose.
        native = observed["stats"]
        supplemental = {FIELDS[k][0] for k in (*range(6, 13), *range(32, 38))}
        fields = {k: v for k, v in fields.items() if k in supplemental}
        fields.update({NATIVE[k]: v for k, v in native.items() if k in NATIVE})
        if stats.get("16") and native.get("ITEM_MOD_MELEE_ATTACK_POWER_SHORT") == stats["16"]:
            fields["feral"] = stats["16"]
    elif speed and base.get("weaponDamageMin") and base.get("weaponDamageMax"):
        # The client calculates DPS from the final damage range, not the sim's budget.
        fields["dps"] = round((base["weaponDamageMin"] + base["weaponDamageMax"]) / (2 * speed), 4)
    if speed and "dps" in fields:
        fields["speed"] = speed
    fields.update(EFFECTS["pseudo_stats"](item))
    return {"level": base["ilvl"], **fields}


def reward_row(card):
    # Fixed bonuses only. The audit also uses this on independent Forever cards.
    fields = {}
    for line in card["lines"]:
        text = line["text"]
        if match := re.fullmatch(r"Item Level (\d+)", text):
            fields["level"] = int(match[1])
        elif match := re.fullmatch(r"([+-]\d+) (Strength|Agility|Stamina|Intellect|Spirit)", text):
            fields[match[2][:3].lower()] = int(match[1])
        elif match := re.fullmatch(r"([+-]\d+) (Arcane|Fire|Frost|Nature|Shadow) Resistance", text):
            fields[match[2].lower() + "Res"] = int(match[1])
        elif match := re.fullmatch(r"([+-]?[\d,]+) Armor", text):
            fields["armor"] = fields.get("armor", 0) + int(match[1].replace(",", ""))
        elif match := re.fullmatch(r"\+(\d+) Block Value", text):
            fields["bv"] = int(match[1])
        elif match := re.fullmatch(r"Restores \+(\d+) (health|mana) per 5 sec\.", text):
            fields[match[2][0] + "p5"] = int(match[1])
        elif match := re.fullmatch(r"(\d+) - (\d+) Damage Speed (\d+\.\d+)", text + " " + line.get("right", "")):
            fields["speed"] = float(match[3])
            fields["dps"] = round((int(match[1]) + int(match[2])) / (2 * fields["speed"]), 4)
        elif match := re.fullmatch(r"Equip: Increased Defense \+(\d+)\.", text):
            fields["def"] = int(match[1])
        elif match := re.fullmatch(r"Equip: Your spells pierce (\d+) Magical Resistance\.", text):
            fields["pierce"] = int(match[1])
        # Whole percentages verified against the numeric ratings on the Forever
        # Dungeon Set 2 items. Never infer ratings from rounded fractions.
        elif match := re.fullmatch(r"Equip: Improves your chance to hit by ([12])\.0%\.", text):
            fields["hit"] = int(match[1]) * 10
        elif text == "Equip: Improves your chance to get a critical strike by 1.0%.":
            fields["crit"] = 14
        elif match := re.fullmatch(r"Equip: Increases damage and healing done by magical spells and effects by up to (\d+)\.", text):
            fields["power"] = int(match[1])
        elif match := re.fullmatch(r"Equip: Increases healing done by up to (\d+) and damage done by up to (\d+) for all magical spells and effects\.", text):
            fields["heal"], fields["sp"] = int(match[1]), int(match[2])
    return fields


def base_catalog(source, items=None, tooltips=None, enchants=None, suffixes=None):
    records = {}
    for name in ("tooltip_scan.json", "stat_scan.json"):
        scan = load(name, source)["items"]
        records.update(scan)
        if tooltips is not None:
            for key, item in scan.items():
                if item.get("tooltip"):
                    tooltips[int(key)] = item["tooltip"]
    rewards = {int(k): v for k, v in json.loads((ROOT / "src/data/reward-item-tooltips.json").read_bytes()).items()}
    rows = {}
    known = set()
    random = set()
    for name in ("db.json", "leftover_db.json"):
        database = load(name, source)
        if enchants is not None:
            enchants.extend(database["enchants"])
        if suffixes is not None:
            suffixes.update((row["id"], row) for row in database["randomSuffixes"])
        for item in database["items"]:
            key = item["id"]
            if items is not None:
                items[key] = item
            known.add(key)
            if item.get("randomSuffixOptions"):
                random.add(key)
                continue
            if not item.get("type") or rewards.get(key, {}).get("source"):
                continue
            row = item_row(item, records.get(str(key)))
            if len(row) > 1:
                rows[key] = row
    slots = {"Head", "Shoulder", "Chest", "Wrist", "Hands", "Waist", "Legs", "Feet", "Held In Off-hand"}
    for key, card in rewards.items():
        if key in known or card.get("source") or not any(line["text"] in slots for line in card["lines"]):
            continue
        row = reward_row(card)
        if "level" in row and len(row) > 1:
            rows[key] = row
    return rows, random


def add_reviewed(rows, random, reviewed):
    """Apply verified omissions. A changed upstream record needs fresh review."""
    fields = set(NATIVE.values()) | {"speed"}
    for raw, row in reviewed.items():
        key = int(raw)
        level = row.get("level")
        current = rows.get(key, {})
        # Some tooltips list a penalty separately from intrinsic armor. Replace
        # only the exact, unadjusted amount that was independently confirmed.
        if "baseArmor" in row:
            row = row.copy()
            if current.get("armor") != row.pop("baseArmor") or not 0 <= row["armor"] < current["armor"]:
                raise ValueError(f"Recheck armor penalty for item {key}")
            # Preserve the exact amount to recognize a base-only client read.
            current = {**current, "baseArmor": current["armor"]}
            del current["armor"]
        extra = row.keys() - {"level"}
        if (key in random or not level or not extra or extra - fields or extra & current.keys()
                or current.get("level", level) != level):
            raise ValueError(f"Recheck reviewed gear for item {key} with scripts/audit-gear.py")
        rows[key] = {**current, **row}


def catalog(source, items=None, tooltips=None, enchants=None, suffixes=None):
    if items is None:
        items = {}
    rows, random = base_catalog(source, items, tooltips, enchants, suffixes)
    add_reviewed(rows, random, json.loads(REVIEWED.read_bytes()))
    # The simulator includes a shield's intrinsic Block in stat 24. The client
    # exposes only the bonus. Keep them separate through the live stat merge.
    for key, row in rows.items():
        item = items.get(key, {})
        if item.get("weaponType") == 7:
            total = item["scalingOptions"]["0"]["stats"]["24"]
            row["baseBlock"] = total - row.get("bv", 0)
            if row["baseBlock"] <= 0:
                raise ValueError(f"Check intrinsic shield block for {key}")
    return rows


def unique_groups(items, rewards, tooltips):
    # A single unique item can conflict with itself in an interchangeable slot.
    groups = {key: key for key, item in items.items()
              if item.get("unique") and (item.get("type") in (11, 12) or item.get("handType") == 2)}
    names = {}
    for raw, card in rewards.items():
        tooltips.setdefault(int(raw), []).extend(line["text"] for line in card.get("lines", []))
    for key, lines in sorted(tooltips.items()):
        if key in items and items[key].get("type") not in (11, 12, 13):
            continue
        for text in lines:
            if match := re.fullmatch(r"Unique-Equipped: (.+) \(1\)", text):
                groups[key] = names.setdefault(match[1], -len(names) - 1)
            elif text in ("Unique", "Unique-Equipped"):
                groups.setdefault(key, key)
    # WoWSims also groups different IDs that count toward the same equip limit.
    # Extend any named tooltip group to the members without recorded tooltips.
    categories, limits = {}, {}
    for key, item in items.items():
        if category := item.get("limitCategory"):
            quantity = max(1, item.get("limitQuantity", 0))
            if limits.setdefault(category, quantity) != quantity:
                raise ValueError(f"Inconsistent equip limit for category {category}")
            categories.setdefault(category, []).append(key)
    cross_slot, paired = {}, {}
    labels = {group: label for label, group in names.items()}
    for category, members in categories.items():
        kinds = {items[k].get("type") for k in members}
        if limits[category] == 1 and kinds in ({11}, {12}):
            group = next((groups[k] for k in members if groups.get(k, 0) < 0), min(members))
            groups.update(dict.fromkeys(members, group))
            # A newer item can expose just the client ID or the name.
            # Keep both on the family, without repeating them per item.
            if group in paired:
                raise ValueError(f"Ambiguous paired equip category for group {group}")
            label = ",name=" + json.dumps(labels[group], ensure_ascii=False) if group in labels else ""
            paired[group] = f"{{id={category}{label}}}"
            del limits[category]
        else:
            cross_slot.update(dict.fromkeys(members, category))
    return "".join("QuestRelay." + name + " = {\n" + "".join(
        f"  [{key}]={value},\n" for key, value in sorted(table.items())) + "}\n"
        for name, table in (("ForeverUnique", groups), ("ForeverPairedCategory", paired),
                            ("ForeverEquipCategory", cross_slot),
                            ("ForeverEquipLimit", limits)))


def random_shields(items):
    """A suffix changes the bonus stats, while intrinsic Block stays on the base item."""
    lines = ["QuestRelay.ForeverShieldBlock = {"]
    for key, item in sorted(items.items()):
        if item.get("weaponType") != 7 or not item.get("randomSuffixOptions"):
            continue
        base = item["scalingOptions"]["0"]
        level, block = base["ilvl"], base["stats"]["24"]
        if not (isinstance(level, int) and isinstance(block, int) and level > 0 and block > 0):
            raise ValueError(f"Check random shield level and Block for {key}")
        lines.append(f"  [{key}]={{level={level},baseBlock={block}}},")
    return "\n".join([*lines, "}", ""])


def random_items(items, suffixes):
    """Share valid suffix lists and stat allocations across item levels."""
    groups, rolls, allocations = {}, {}, {}
    for key, suffix in sorted(suffixes.items()):
        values = suffix.get("unitStats", {}).get("stats", [])
        allocations[key] = {FIELDS[i][0]: n for i, n in enumerate(values) if n and i in FIELDS}
    for key, item in sorted(items.items()):
        options = tuple(sorted(set(item.get("randomSuffixOptions", ())).intersection(suffixes)))
        if not options:
            continue
        base = item["scalingOptions"]["0"]
        group = groups.setdefault(options, len(groups)+1)
        record = dict(level=base["ilvl"], points=base["randPropPoints"], group=group)
        for field, value in base.get("stats", {}).items():
            if int(field) in FIELDS:
                record[FIELDS[int(field)][0]] = value
        record["armor"] = sum(base.get("stats", {}).get(i, 0) for i in ("27","28"))
        if not record["armor"]:
            del record["armor"]
        rolls[key] = record
        speed = item.get("weaponSpeed")
        if not speed or not base.get("weaponDamageMin"):
            continue

        def dps(row):
            return round((row["weaponDamageMin"] + row["weaponDamageMax"]) / (2 * speed), 6)

        record.update(speed=speed, dps=dps(base))
        if any(suffixes[n].get("reducedCasterDps") for n in options):
            record["caster"] = dps(base["reducedCasterWeaponDamage"])
    kinds = {group: {n: 2 if suffixes[n].get("reducedCasterDps") else 1 for n in ids}
             for ids, group in groups.items()}
    return "".join("QuestRelay." + name + " = {\n" +
                   "".join(f"  [{k}]={EFFECTS['lua'](v)},\n" for k, v in rows.items()) + "}\n"
                   for name, rows in (("ForeverSuffixGroups", kinds), ("ForeverSuffixStats", allocations),
                                      ("ForeverRandomItems", rolls)))


def gear_enchants(enchants):
    """Index permanent numeric bonuses by the enchant ID in the item link."""
    # PseudoStat numbers in proto/common.proto. These are percentages,
    # kept separate so each attack channel and cap uses them only once.
    percentages = {4: "dodgePercent", 12: "meleeHit", 13: "spellHit", 14: "meleeCrit",
                   15: "spellCrit", 16: "blockPercent", 20: "meleeHaste", 21: "rangedHaste",
                   22: "spellHaste", 24: "rangedHit", 25: "rangedCrit"}
    bonuses = {}
    for enchant in enchants:
        unit = enchant.get("unitStats", {})
        values, pseudo = unit.get("stats", []), unit.get("pseudoStats", [])
        damage = enchant.get("weaponDamage", 0)
        if not any(values) and not any(pseudo) and not damage:
            continue
        key = enchant["effectId"]
        if not all(type(n) is int and n >= 0 for n in (key, damage, *values, *pseudo)) or key == 0:
            raise ValueError(f"Invalid gear enchant {key}")
        stats = {}
        if damage:
            stats["weaponDamage"] = damage
        if any(values[4:6]):
            stats.update(sp=values[5] if len(values) > 5 else 0, heal=values[4])
        for index, value in enumerate(values):
            if value and index not in (4, 5):
                field = "armor" if index in (27, 28, 38) else FIELDS[index][0]
                stats[field] = stats.get(field, 0) + value
        if any(pseudo):
            fixed = {percentages[i]: n for i, n in enumerate(pseudo) if n}
            if fixed.get("meleeHit") and fixed["meleeHit"] == fixed.get("rangedHit"):
                fixed["physicalHit"] = fixed.pop("meleeHit")
                del fixed["rangedHit"]
            stats["fixed"] = fixed
        if bonuses.setdefault(key, stats) != stats:
            raise ValueError(f"Conflicting gear enchant {key}")
    lines = ["QuestRelay.ForeverGearEnchants = {"]
    for key, stats in sorted(bonuses.items()):
        fields = ",".join(f"{name}={EFFECTS['lua'](value)}" for name, value in stats.items())
        lines.append(f"  [{key}]={{{fields}}},")
    return "\n".join([*lines, "}", ""])


def render(rows):
    lines = [
        "-- Generated by scripts/gear-data.py. Sources and licenses in Data-NOTICE.txt.",
        "-- Base item ID -> item level, permanent stats and weapon characteristics.",
        "local interface = GetBuildInfo and select(4, GetBuildInfo())",
        'if type(interface) ~= "number" or interface < 16000 or interface >= 17000 then return end',
        "QuestRelay.ForeverGear = {",
    ]
    for key, row in sorted(rows.items()):
        if type(key) is not int or key <= 0 or ("dps" in row) != ("speed" in row):
            raise ValueError(f"Invalid item or weapon data for {key}")
        if not all(type(v) in (int, float) and -10000 < v < 100000 for v in row.values()):
            raise ValueError(f"Invalid numeric stat on {key}")
        fields = ",".join(f"{name}={value}" for name, value in sorted(row.items()))
        lines.append(f"  [{key}]={{{fields}}},")
    return "\n".join([*lines, "}", ""])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, help="Offline directory containing the pinned inputs from SOURCES")
    cli.add_argument("--check", action="store_true", help="Check the generated Lua without writing it")
    args = cli.parse_args()
    items, tooltips, enchants, suffixes = {}, {}, [], {}
    rows = catalog(args.source, items, tooltips, enchants, suffixes)
    rewards = json.loads((ROOT / "src/data/reward-item-tooltips.json").read_bytes())
    spells = load("spells_auto_gen.go", args.source)
    data = render(rows) + EFFECTS["generate"](items, FIELDS, spells,
                                             load("item_sets_auto_gen.go", args.source),
                                             load("items_sets.go", args.source),
                                             load("weapon_procs.go", args.source), rewards, rows)
    data += unique_groups(items, rewards, tooltips)
    data += random_shields(items)
    data += random_items(items, suffixes)
    data += gear_enchants(enchants)
    data += PRESETS["generate"](load, args.source, SIM, spells)
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != data:
            raise SystemExit("GearData.lua is stale. Run python scripts/gear-data.py.")
    else:
        OUTPUT.write_bytes(data.encode())
    print(f"{len(rows):,} items, {sum('def' in row for row in rows.values())} with Defense.")


if __name__ == "__main__":
    main()
