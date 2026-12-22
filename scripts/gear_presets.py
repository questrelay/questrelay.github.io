"""Import Forever stat weights and model the one spec without a working rotation."""
import json
from pathlib import Path
import re


HASHES = {
    "warrior/dps/presets.ts": "8e1731373dce2ca24e44c4f8b50490d429e67e9ce4cfefdb35f1389f0ad42d5f",
    "warrior/protection/presets.ts": "9ad392df7c46d0d027c20bc775dc0c402eb1c54e04486e1d4aa766cf69dc5460",
    "hunter/dps/presets.ts": "e42b225e7c7c15bf6a2687d03c721d6e3e93d49683770e6673dc7c4cc8313286",
    "paladin/retribution/presets.ts": "1e5d4215d7786de0cb39d30ca1dfe7493c79418b25cefb8cc8bb0ea87374ed52",
    "rogue/dps/presets.ts": "6d026d85a787b2d55d20a37cc0b140fbf83cfd110ff5d1dcdc0746f4e32f1b0e",
    "priest/dps/presets.ts": "910f6875259b0b8b68746987ca9bd9023a4d86a041745223412fb0106b57e4ef",
    "priest/healer/presets.ts": "ff770742e1ab90b94b8d06ab6341d069371a1a3716ede464cd9a3db8f510d165",
    "shaman/elemental/presets.ts": "6bade0a86007942daa858b1016bcf60f2b0183e1c956b697627385b227d1deb7",
    "shaman/enhancement/presets.ts": "6a3afb184f2a12280489c07c641176ab671758c7ff18da4237b292158246d00e",
    "druid/balance/presets.ts": "c61ffa86ec6cf69d3d4fb43ee9dbf6fac489fdcfb270080f3b85fdbacd453931",
    "druid/feral_ep.ts": "5bb825597ef544c49e56b7724c6b4ff6fa61715786e0255dfe8e578ae04be6ab"
}


# Prefer pre-raid gear where several gear tiers exist. Hunter's BM, MM and
# standard Survival builds all reference Turret. Feral here is the Cat role.
PRESETS = {
    "warrior/dps/presets.ts": {"PreBiSArmsEpWeights": ("arms",), "PreBiSFuryEpWeights": ("fury",)},
    "warrior/protection/presets.ts": {"PreBiSBalancedEpWeights": ("protection",)},
    "hunter/dps/presets.ts": {"TurretEpWeights": ("beastmastery", "marksmanship", "survival")},
    "paladin/retribution/presets.ts": {"UnsealedWrathEpWeights": ("retribution",)},
    "rogue/dps/presets.ts": {
        "EP_PRESET_COMBAT_SINISTER": ("combat",), "EP_PRESET_ASSASSINATION": ("assassination",),
        "EP_PRESET_SUBTLETY": ("subtlety",),
    },
    "priest/dps/presets.ts": {"ShadowEpWeights": ("shadow",)},
    "priest/healer/presets.ts": {
        "DiscSingleTargetEpWeights": ("discipline",), "HolySingleTargetEpWeights": ("holy",),
    },
    "shaman/elemental/presets.ts": {"DefaultEpWeights": ("elemental",)},
    "shaman/enhancement/presets.ts": {"PreRaidEpWeights": ("enhancement",)},
    "druid/balance/presets.ts": {"DefaultEpWeights": ("balance",)},
    "druid/feral_ep.ts": {"CatEp": ("feral",)},
}


# Names on the right match the compact fields in GearData.lua.
FIELDS = {
    "Strength": "str", "Agility": "agi", "Stamina": "sta", "Intellect": "int", "Spirit": "spi",
    "HitRating": "hit", "CritRating": "crit", "HasteRating": "haste", "ExpertiseRating": "expertise",
    "AttackPower": "ap", "RangedAttackPower": "rap", "ArmorPenetration": "armorPen",
    "DefenseRating": "def", "DodgeRating": "dodge", "BlockRating": "block", "ParryRating": "parry",
    "BlockValue": "bv", "Armor": "armor", "BonusArmor": "armor", "ArmorNoMods": "armor",
    "HP5": "hp5", "MP5": "mp5", "HealingPower": "heal", "SpellDamage": "sp", "SpellPiercing": "pierce",
    "PhysicalDamage": "physical", "FireDamage": "fire", "HolyDamage": "holy", "NatureDamage": "nature",
    "ArcaneDamage": "arcane", "ShadowDamage": "shadow", "FeralCombatSkill": "feralSkill",
    "RangedHitPercent": "rangedHitPercent", "SchoolHitPercentHoly": "holyHitPercent",
    "MainHandDps": "mainHandDps", "OffHandDps": "offHandDps", "RangedDps": "rangedDps",
    "RangedAverageHit": "rangedAverageHit", "RangedAttacksPerSecond": "rangedAttacksPerSecond",
}


def extract(text, name):
    declaration = re.search(rf"export const {name}\s*=\s*([^;]+);", text)
    if not declaration:
        raise ValueError(f"Missing WoWSims preset {name}")
    body = re.sub(r"//[^\n]*", "", declaration[1])
    title = re.search(r"makePresetEpWeights\(\s*'([\w -]+)'", body)
    if (not title and name != "CatEp") or "Stats.fromMap(" not in body:
        raise ValueError(f"Unrecognized WoWSims preset {name}")
    label = title[1] if title else "Cat"
    weights = {}
    entries = re.findall(r"\[(?:PseudoStat\.PseudoStat|Stat\.Stat)(\w+)\]:\s*([^,\n]+)", body)
    if not entries or len(entries) != body.count("["):
        raise ValueError(f"Unexpected stat table in {name}")
    for stat, expr in entries:
        if stat not in FIELDS:
            raise ValueError(f"Unsupported WoWSims stat {name}.{stat}")
        key = FIELDS[stat]
        # Forever defines ten hit rating per percentage point.
        number = re.fullmatch(r"(-?\d+(?:\.\d+)?)(\s*\*\s*Mechanics.HIT_RATING_PER_HIT_PERCENT)?", expr.strip())
        if not number:
            raise ValueError(f"Unknown expression for {name}.{stat}: {expr}")
        value = float(number[1]) * (10 if number[2] else 1)
        if key in weights and weights[key] != value:
            raise ValueError(f"Cannot merge different {key} weights for {name}")
        weights[key] = value
    return label, weights


SIMULATED = {
    "MAGE.arcane": "Arcane", "MAGE.fire": "Deep Fire", "MAGE.frost": "Frost",
    "WARLOCK.affliction": "SM/Ruin", "WARLOCK.demonology": "Shadow Brand",
    "WARLOCK.destruction": "Destruction", "PALADIN.holy": "Raid healing",
    "PALADIN.protection": "Threat and mitigation", "SHAMAN.restoration": "Chain Heal",
}


def simulated(revision):
    data = json.loads(Path(__file__).with_name("gear-simulated.json").read_bytes())
    if data["revision"] != revision or data["weights"].keys() != SIMULATED.keys():
        raise ValueError("Rebuild gear-simulated.json for this WoWSims revision and spec list")
    supported = set(FIELDS.values()) | {"frost", "effectDps", "prevented"}
    for spec, row in data["weights"].items():
        if not row or row.keys() - supported or not all(type(v) in (float, int) and -1000 < v < 1000
                                                       for v in row.values()):
            raise ValueError(f"Invalid simulated weights for {spec}")
    return data["weights"]


def restoration_druid(spells):
    """Relative marginal gains for one direct heal and one full HoT on rotating targets."""
    def spell(key, name):
        start = spells.index(f'{{ID: {key}, Name: "{name}"')
        record = spells[start:spells.index("\n\t{ID: ", start)]
        return {field: float(value) for field, value in re.findall(
            r"\b(BasePoints|SPCoef|PeriodMs|DurationMs|Cost|CastTimeMs|GCDMs): ([\d.]+)", record)}

    touch, hot = spell(25297, "Healing Touch"), spell(25299, "Rejuvenation")
    ticks = hot["DurationMs"] / hot["PeriodMs"]
    seconds = (touch["CastTimeMs"] + hot["GCDMs"]) / 1000
    cost = touch["Cost"] + hot["Cost"]
    # Rank 3 Reflection (spell 17106) uses the Forever talent curve.
    reflection = spell(17106, "Reflection")["BasePoints"] / 100
    if not re.search(r"17106:\s*\{\{17, 33, 50\}\}", spells) or reflection != 0.5:
        raise ValueError("Check Forever Reflection ranks")

    def rates(heal=0, crit=0, haste=0, int=0, spi=0, mp5=0, mana=0):
        # Representative level 60, no overhealing. Only Healing Touch crits.
        # Conversion factors from sim/core/base_stats_auto_gen.go and mana.go.
        power = 400 + heal
        chance = 0.10 + (crit / 14 + int * 0.0167) / 100
        amount = (touch["BasePoints"] + power * touch["SPCoef"]) * (1 + 0.5 * chance)
        amount += ticks * (hot["BasePoints"] + power * hot["SPCoef"])
        regen = (50 + mp5) / 5 + reflection * (50 / 4 + (250 + spi - 50) / 8)
        pool = 6000 + mana + 15 * int + 180 * regen
        burst = amount * (1 + haste / 1000) / seconds
        return burst, min(burst, amount * pool / cost / 180)

    # Equal relative emphasis on emergency throughput and a three-minute fight.
    baseline = rates()
    def gain(stat):
        return sum((after - before) / before for after, before in zip(rates(**{stat: 1}), baseline))

    reference = gain("heal")
    return {key: round(gain(key) / reference, 4) for key in ("heal", "int", "spi", "crit", "haste", "mp5", "mana")}


def generate(load, source, revision, spells):
    lines = ["-- Forever stat weights. Omitted stats contribute zero.", "QuestRelay.ForeverPresets = {"]

    def add(name, label, weights, origin=None):
        fields = ",".join(f"{k}={v}" for k, v in sorted(weights.items()))
        info = f'source="{origin}",' if origin else ""
        lines.append(f'  ["{name}"]={{label="{label}",{info}{fields}}},')

    for path, specs in PRESETS.items():
        text = load(path.replace("/", "-"), source)
        for key, targets in specs.items():
            label, weights = extract(text, key)
            for spec in targets:
                add(path.split("/")[0].upper() + "." + spec, label, weights)
    for name, weights in sorted(simulated(revision).items()):
        add(name, SIMULATED[name], weights, "simulation")
    add("DRUID.restoration", "Healing Touch and Rejuvenation", restoration_druid(spells), "model")
    return "\n".join([*lines, "}", ""])
