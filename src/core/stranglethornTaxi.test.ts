import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset, travelEstimate } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, Location } from "./types";

const questId = 95773; // Enemies in the Water
let world: Dataset;
let inn: Location;
let commander: Location;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const quest = data.questById.get(questId)!;
    inn = data.inns.find(i => i.id === 6807)!; // Innkeeper Skindle, Booty Bay
    commander = quest.start!.locations[0];
    world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
      repeatables: [], mobReputation: [], dungeons: [] };
  } finally {
    vi.unstubAllGlobals();
  }
});

async function visitCommander(start: Location, gromgolKnown: boolean, terrain: Dataset["terrain"]) {
  const character: CharacterProfile = {
    name: "Newby", source: "addon", race: 6, class: 1, level: 48, xp: 0,
    zone: start.zone, x: start.x, y: start.y, professions: [], questsDone: [95748], questLog: [],
    flightPoints: { known: gromgolKnown ? [18, 20] : [18], unavailable: gromgolKnown ? [] : [20] },
    reputations: [{ id: 530, name: "Darkspear Trolls", value: 2990, standing: 4, min: 0, max: 3000 }],
  };
  const guide = await planRoute({ ...world, terrain }, { character, preferences: {
    ...defaultPreferences(48), targetLevel: 48, dungeons: [], mandatoryDungeons: [],
    reputationGoals: [{ factionId: 530, target: "friendly" }],
  } });
  const pickup = guide.steps.findIndex(s => s.kind === "accept" && s.questId === questId);
  expect(pickup).toBeGreaterThanOrEqual(0);
  return { approach: guide.steps.slice(0, pickup), pickup: guide.steps[pickup] };
}

it.each(["mapped street", "inn", "no terrain"] as const)(
  "flies from Booty Bay to the Grom'gol pickup (%s)", async origin => {
    const terrain = origin === "no terrain" ? undefined : world.terrain;
    const start = origin === "mapped street" ? { zone: 33, x: 27.5, y: 77 } : inn;
    const result = await visitCommander(start, true, terrain);
    const departure = world.flightById.get(18)!, landing = world.flightById.get(20)!;
    expect(result.approach).toHaveLength(1);
    expect(result.approach[0]).toMatchObject({ kind: "fly", flightTo: 20, zone: 33, x: departure.x, y: departure.y,
      walkFrom: { zone: 33, x: start.x, y: start.y }, arrival: { zone: 33, x: landing.x, y: landing.y } });
    expect(result.pickup.npcId).toBe(2464);
    // All 16 normal-speed Booty Bay → Grom'gol recordings timed this ticket at 102 seconds.
    const ride = 102 / 60;
    const profilePosition = { zone: start.zone, x: start.x, y: start.y };
    const walkToMaster = Math.max(0.3, (terrain?.distance(profilePosition, departure) ?? 0) / 420);
    const walkFromMaster = Math.max(0.3, (terrain?.distance(landing, commander) ?? 0) / 420);
    expect(result.approach[0].time).toBeCloseTo(walkToMaster + 1 + ride + walkFromMaster);
    const walk = travelEstimate({ ...world, terrain }, start, commander);
    if (origin === "mapped street") expect(walk.terrainYards).toBeGreaterThan(2000);
    expect(result.approach[0].time).toBeLessThan(walk.minutes);
  },
);

it("walks the short approach to the Commander from within Grom'gol", async () => {
  const fromCamp = { ...commander, x: commander.x + 2 };
  const nearby = await visitCommander(fromCamp, true, world.terrain);
  expect(nearby.approach).toHaveLength(0);
  expect(nearby.pickup.travelMinutes).toBeCloseTo(travelEstimate(world, fromCamp, commander).minutes);
});

it("walks from Booty Bay when Grom'gol is explicitly unavailable", async () => {
  const onFoot = await visitCommander(inn, false, world.terrain);
  expect(onFoot.approach.some(s => s.kind === "fly")).toBe(false);
  expect(onFoot.pickup.walkFrom).toMatchObject({ zone: 33, x: inn.x, y: inn.y });
  expect(onFoot.pickup.travelMinutes).toBeCloseTo(travelEstimate(world, { zone: inn.zone, x: inn.x, y: inn.y }, commander).minutes);
});
