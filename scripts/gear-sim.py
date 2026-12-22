"""Reproduce missing stat weights offline with a built WoWSims Forever checkout."""
import argparse
import json
import math
from runpy import run_path
from pathlib import Path
import subprocess
import tempfile

GEAR = run_path(str(Path(__file__).with_name("gear-data.py")))
ITERATIONS = 8192
SEEDS = (109, 863)
SPECS = {
    "arcane": "MAGE.arcane", "fire": "MAGE.fire", "frost": "MAGE.frost",
    "affliction": "WARLOCK.affliction", "demonology": "WARLOCK.demonology", "destruction": "WARLOCK.destruction",
    "holy": "PALADIN.holy", "protection": "PALADIN.protection", "shaman": "SHAMAN.restoration",
}

TEMPLATE = """
package PACKAGE
import (
    "encoding/json"
    "fmt"
    "testing"
    "github.com/wowsims/forever/sim/core"
    "github.com/wowsims/forever/sim/core/proto"
)
func TestQuestRelayEP(t *testing.T) {
    measure := func(key string, raid *proto.Raid, encounter *proto.Encounter, reference proto.Stat, stats []proto.Stat) {
        player := raid.Parties[0].Players[0]
        opts := &proto.SimOptions{Iterations: ITERATIONS, RandomSeed: SEED, IsTest:true}
        request := &proto.StatWeightsRequest{Player:player, Raid:raid, PartyBuffs:raid.Parties[0].Buffs, RaidBuffs:raid.Buffs, Debuffs:raid.Debuffs, Tanks:raid.Tanks,
            Encounter:encounter, SimOptions:opts, EpReferenceStat:reference, HpsReferenceStat:reference, StatsToWeigh:stats}
        if key=="protection" {
            request.PseudoStatsToWeigh=[]proto.PseudoStat{proto.PseudoStat_PseudoStatMainHandDps,proto.PseudoStat_PseudoStatRangedHitPercent}
            player.HealingModel=&proto.HealingModel{Hps:760,CadenceSeconds:0.3,CadenceVariation:0.64,AbsorbFrac:0.015,BurstWindow:6,InspirationUptime:0.25}
        }
        res := core.StatWeights(request)
        if res.Error != nil { t.Fatalf("%s: %s",key,res.Error) }
        b,err:=json.Marshal(res)
        if err!=nil{t.Fatal(err)}
        fmt.Println("EP_DATA", key, string(b))
    }
    BODY
}
"""
CONFIG = """
    simulate := func(key string, config core.CharacterSuiteConfig) {
        _, base, _, _ := core.FullCharacterTestSuiteGenerator([]core.CharacterSuiteConfig{config})[0].GetTest(0)
        encounter := core.MakeSingleTargetEncounter(5)
        encounter.Duration=180
        measure(key, base.Raid, encounter, REFERENCE, STATS)
    }
"""
WARLOCK = """
    for _, test := range []struct{key, name string}{
        {"affliction","sm_ruin"},{"demonology","demo_shadow_brand"},{"destruction","destro"},
    } {
        build:=core.GetTestBuildFromJSON(proto.Class_ClassWarlock,"../../ui/specs/warlock/dps/builds",test.name,core.ItemFilter{},nil,nil)
        simulate(test.key, core.CharacterSuiteConfig{
            Class:proto.Class_ClassWarlock,Race:build.Race,
            SpecOptions:build.SpecOptions,
            GearSet:core.GetGearSet("../../ui/specs/warlock/dps/gear_sets",test.name),
            Talents:build.Talents,Consumables:build.Consumables,
            Profession1:build.Profession1, Profession2:build.Profession2,
            Rotation:core.RotationCombo{Rotation:build.Rotation.Rotation},StartingDistance:20,
        })
    }
"""
CASTER = "Intellect Spirit SpellDamage SpellPiercing HitRating CritRating HasteRating MP5"
HEAL = "Intellect Spirit HealingPower CritRating HasteRating MP5"
TANK = "Strength Agility Stamina AttackPower Armor ArmorPenetration DefenseRating DodgeRating ParryRating BlockRating BlockValue HitRating HasteRating ExpertiseRating CritRating SpellDamage HP5"
JOBS = {
    "mage": (CASTER+" ArcaneDamage FrostDamage FireDamage", "SpellDamage", CONFIG+"""
        simulate("arcane",arcaneSuite())
        simulate("fire",fireSuite())
        simulate("frost",frostSuite())
    """),
    "warlock": (CASTER+" FireDamage ShadowDamage","SpellDamage",CONFIG+WARLOCK),
    "paladin/protection": (TANK+" HolyDamage", "Strength", CONFIG+'simulate("protection",protectionSuite())'),
    "shaman/restoration": (HEAL, "HealingPower", """
        p:=core.WithSpec(&proto.Player{Class:proto.Class_ClassShaman,Race:proto.Race_RaceDwarf,
            Equipment:core.GetGearSet("../../../ui/specs/priest/healer/gear_sets","preraid").GearSet,
            TalentsString:"--5533523315513151", Buffs:core.FullIndividualBuffs,
            Rotation:core.GetAplRotation("../../../ui/specs/shaman/restoration/rotations","chain_heal").Rotation,
        }, &proto.Player_RestorationShaman{RestorationShaman:&proto.RestorationShaman{Options:&proto.RestorationShaman_Options{ClassOptions:&proto.ShamanOptions{}}}})
        p.Equipment.Items[proto.ItemSlot_ItemSlotRanged]=&proto.ItemSpec{} // Remove the priest wand.
        raid:=core.SinglePlayerRaidProto(p,core.FullPartyBuffs,core.FullRaidBuffs,core.FullDebuffs)
        raid.Parties=append(raid.Parties,&proto.Party{})
        raid.TargetDummies=9
        enc:=core.MakeSingleTargetEncounter(5)
        enc.Duration=180
        measure("shaman",raid,enc,REFERENCE,STATS)
    """),
    "paladin/holy": (HEAL, "HealingPower", """
        req:=raidHealingRequest("holy_testing",StandardTalents)
        measure("holy",req.Raid,req.Encounter,REFERENCE,STATS)
    """),
}


def run(folder, seed):
    """Overlay a temporary test in each package to reuse its actual default build."""
    with tempfile.TemporaryDirectory() as tmp:
        overlay = {}
        for path, (fields, ref, body) in JOBS.items():
            stats = "[]proto.Stat{" + ",".join("proto.Stat_Stat" + key for key in fields.split()) + "}"
            src = (TEMPLATE.replace("PACKAGE", path.split("/")[-1]).replace("ITERATIONS", str(ITERATIONS))
                   .replace("SEED", str(seed)).replace("BODY", body)
                   .replace("REFERENCE", "proto.Stat_Stat" + ref).replace("STATS", stats))
            extra = Path(tmp) / (path.replace("/", "_") + "_test.go")
            extra.write_text(src, encoding="utf-8")
            overlay[str(folder / "sim" / path / "quest_relay_test.go")] = str(extra)
        cfg = Path(tmp) / "overlay.json"
        cfg.write_text(json.dumps({"Replace": overlay}), encoding="utf-8")
        cmd = ["go", "test", "-tags=with_db", "-overlay", str(cfg), "-vet=off", "-count=1",
               "-timeout=30m", "-v", "-run", "^TestQuestRelayEP$"]
        cmd.extend("./sim/" + path for path in JOBS)
        results = {}
        print(f"Simulating with seed {seed}", flush=True)
        with subprocess.Popen(cmd, cwd=folder, stdout=subprocess.PIPE, text=True, encoding="utf-8") as proc:
            for line in proc.stdout:
                if line.startswith("EP_DATA "):
                    _, key, values = line.split(maxsplit=2)
                    results[key] = json.loads(values)
                else:
                    print(line.rstrip(), flush=True)
            if proc.wait():
                raise RuntimeError("WoWSims failed")
        return results


def metrics(key, result):
    # Mirror getDefaultEpRatios in ui/sim/player/player.ts. WoWSims normalizes
    # threat to Strength and damage taken to Armor before combining them.
    tank = key == "protection"
    healer = key in ("holy", "shaman")
    # The Go response takes absolute values for many stats. The Forever UI
    # recalculates signed EP from raw slopes (stat-weights/model/ep_math.ts).
    references = {"tps": 0, "dtps": 27} if tank else {"hps": 4} if healer else {"dps": 5}
    scales = {metric: result[metric]["weights"]["stats"][ref] for metric, ref in references.items()}
    if not all(math.isfinite(s) and s != 0 for s in scales.values()):
        raise ValueError(f"Invalid reference weight for {key}")

    def ep(index, channel="stats"):
        return sum(result[m]["weights"][channel][index] / scale for m, scale in scales.items())

    fields = {i: pair[0] for i, pair in GEAR["FIELDS"].items()}
    fields[27] = "armor"  # 38 is a second measurement of armor without modifiers.
    values = {stat: ep(i) for i, stat in fields.items()}
    if tank:
        for i, stat in ((0, "mainHandDps"), (24, "rangedHitPercent")):
            values[stat] = ep(i, "pseudo_stats")
        # One damage prevented per five seconds reduces damage taken by 0.2/s.
        values["prevented"] = -0.2 / scales["dtps"]
    elif not healer:
        # Value a point of independent trinket DPS in spell-damage equivalents.
        values["effectDps"] = 1 / scales["dps"]
    ref = "armor" if tank else "heal" if healer else "sp"
    if values[ref] <= 0 or not all(math.isfinite(v) for v in values.values()):
        raise ValueError(f"Invalid {key} simulation")
    return values


def render(runs):
    if len(runs) != len(SEEDS) or any(set(run) != set(SPECS) for run in runs):
        raise ValueError("Missing WoWSims results")
    tables = {}
    for key, name in SPECS.items():
        samples = [metrics(key, run[key]) for run in runs]
        row = {field: round(sum(s[field] for s in samples) / len(samples), 4) for field in samples[0]}
        tables[name] = {field: value for field, value in row.items() if value}
    return json.dumps({"revision": GEAR["SIM"], "iterations": ITERATIONS, "seeds": SEEDS, "weights": tables},
                      indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path, help="Trusted WoWSims Forever source tree with generated Go protos")
    cli.add_argument("--check", action="store_true", help="Verify the checked-in weights without writing")
    args = cli.parse_args()
    folder = args.folder.resolve()
    if (folder / ".git").exists():
        revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=folder, text=True).strip()
        if revision != GEAR["SIM"]:
            cli.error(f"Use the pinned WoWSims revision {GEAR['SIM']}")
    generated = render([run(folder, seed) for seed in SEEDS])
    output = Path(__file__).with_name("gear-simulated.json")
    if args.check:
        if output.read_text(encoding="utf-8") != generated:
            raise SystemExit("Simulated weights differ from gear-simulated.json")
    else:
        output.write_bytes(generated.encode())
    print(f"Verified {len(SPECS)} simulated gear tables.")
