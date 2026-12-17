import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, parseProfile } from "./addon";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { farmPaceText, farmSeconds, soloFarmPace } from "./farmPace";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("uses a synced solo pace for the same drop work, leaving yields, XP and the bag goal unchanged", async () => {
  const q = world.questById.get(7818)!;
  const quest = { ...q, objectives: [{ ...q.objectives[0], locations: [] }] };
  const cloth = world.items[14047];
  const data = { ...world, items: { ...world.items, 14047: { ...cloth,
    sources: cloth.sources.filter(s => [1802, 1804, 4472].includes(s.id)) } },
    quests: [quest], questById: new Map([[q.id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const sample = { npcId: 1802, level: 58, ms: 20000 };
  const run = async (n: number, grouped = false) => {
    const character = parseProfile(JSON.stringify({ ...emptyCharacter(6, 1, 58), name: "Farmer",
      questsDone: q.preAll, zone: 28, x: 62.47, y: 57.9, farmSamples: Array(n).fill(sample) }), data);
    const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(59),
      allowGroupQuests: grouped } }, { background: true });
    return guide.steps.find(s => s.shoppingItem?.id === 14047)!;
  };
  const baseline = await run(0);
  const timed = await run(5);
  expect(baseline.time).toBeCloseTo(12.3044, 3);
  expect(timed.time).toBeCloseTo(30.7611, 3);
  expect(timed).toMatchObject({ xp: baseline.xp, shoppingItem: { bagTarget: 60 } });
  expect((await run(4)).time).toBe(baseline.time);
  expect((await run(5, true)).time).toBe(baseline.time);
});

it("keeps easier targets separate and retires old observations as the route levels up", () => {
  const parse = (ms: number[]) => parseProfile(JSON.stringify({
    ...emptyCharacter(6, 1, 58), name: "Farmer",
    farmSamples: ms.map(ms => ({ npcId: 1804, level: 56, ms })),
  }), world);
  expect(farmPaceText(world, parse([10000, 20000]))).toContain("2/5");
  const character = parse([10000, 20000, 30000, 15000, 25000]);
  const pace = soloFarmPace(world, character);
  expect(farmPaceText(world, character)).toContain("20 s/kill (5 samples)");
  expect(farmSeconds(pace, world, 1804, 58)).toBe(20);
  // The planner's existing elite multiplier also applies to a timed solo pull.
  expect(farmSeconds(pace, world, 9447, 58)).toBe(40);
  const low = Object.values(world.npcs).find(n => n.rank === 0 && (n.maxLevel || n.level || 60) < 50)!;
  expect(farmSeconds(pace, world, low.id, 58)).toBeUndefined();
  expect(soloFarmPace(world, character, 59)).toBeUndefined();
});

it("drops invalid, stale and elite samples on profile import", () => {
  const valid = { npcId: 4472, level: 58, ms: 15000 };
  const parse = (farmSamples: unknown[]) => parseProfile(JSON.stringify({
    ...emptyCharacter(6, 1, 58), name: "Farmer", farmSamples,
  }), world);
  expect(parse([null, { ...valid, ms: -1 }, { ...valid, ms: 100000 }, { ...valid, level: 50 },
    { ...valid, npcId: 9447 }, { ...valid, npcId: 99999999 }, valid]).farmSamples).toEqual([valid]);
  expect(parse(Array(45).fill(valid)).farmSamples).toHaveLength(40);
});

it("keeps Forever Runecloth drop frequency separate from the expected number of pieces", () => {
  const objective = world.questById.get(7818)!.objectives[0];
  const locations = eligibleItemLocations(world, objective, 58, "solo", 60, 6, []);
  for (const [id, looted, samples, max] of [
    [4472, 491, 1440, 3], [1802, 635, 1768, 3], [1804, 260, 791, 3],
    [4494, 3899, 10394, 3], [1831, 103, 436, 2], [8561, 915, 2403, 3],
    [8563, 569, 1502, 3], [11880, 1944, 5311, 3], [9447, 295, 787, 4],
  ]) {
    const src = world.items[14047].sources.find(s => s.type === "npc" && s.id === id)!;
    expect(src.reportedChance, src.id.toString()).toBeCloseTo(looted / samples, 7);
    expect(src.chance).toBeCloseTo(looted / samples * (1 + max) / 2, 7);
    expect(locations.find(p => p.sourceId === id)).toMatchObject({
      reportedChance: src.reportedChance, chance: src.chance, dropQuantity: [1, max],
    });
  }
  expect(locations.find(p => p.sourceId === 1804)?.sharedLootNpcs).toEqual([1802, 4472]);
  for (const [id, rate] of [[7371, 769 / 2010], [7372, 803 / 2107]]) {
    const source = world.items[14047].sources.find(s => s.id === id)!;
    expect(source.reportedChance).toBeCloseTo(rate, 7);
    expect(source.chance).toBe(source.reportedChance);
    expect(source.dropQuantity).toBeUndefined();
  }
});

it("keeps Runecloth quest pins consistent with the catalog and counts named targets once", () => {
  const sources = world.items[14047].sources.filter(s => s.type === "npc");
  const scoped = sources.filter(s => s.reportedChance);
  expect(new Set(scoped.map(s => s.id)).size).toBe(scoped.length);
  expect(sources.find(s => s.id === 264570)).toMatchObject({ documentedLoot: true, locations: [{ zone: 616 }] });
  // The map lists multiple sightings for the one named target of A Revenge So Sweet.
  expect(world.npcs[260440].locations[0].lootSpawns).toBe(1);
  for (const quest of world.quests) {
    for (const objective of quest.objectives.filter(o => o.type === "item" && o.target === 14047)) {
      for (const p of objective.locations.filter(p => p.source === "npc")) {
        const source = sources.find(s => s.id === p.sourceId)!;
        expect(p.chance).toBe(source.chance);
        expect(p.dropQuantity).toEqual(source.dropQuantity);
        if (p.dropQuantity) expect(p.reportedChance).toBe(source.reportedChance);
      }
    }
  }
});

it("compares the ghost farm with elites using the same solo character's pace", async () => {
  const quest = world.questById.get(7818)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = parseProfile(JSON.stringify({ ...emptyCharacter(6, 1, 58), zone: 28, x: 62.47, y: 57.9,
    questsDone: quest.preAll, farmSamples: Array(6).fill({ level: 58, npcId: 1804, ms: 20000 }) }), data);
  const route = await planRoute(data, { character, preferences: defaultPreferences(59) }, { background: true });
  const farm = route.steps.find(s => s.shoppingItem?.id === 14047);
  expect(farm?.detail).toContain("Wailing Death");
  expect(farm?.time).toBeCloseTo(30.7611, 3);
});

it.each([0, 58, 59, 60])("plans the Undercity donation with %i Runecloth already in the bags", async held => {
  const quest = world.questById.get(7818)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = { ...emptyCharacter(6, 1, 58), zone: 28, x: 62.47, y: 57.9,
    questsDone: quest.preAll, bagItems: { 14047: held } };
  const route = await planRoute(data, { character, preferences: defaultPreferences(59) }, { background: true });
  const farm = route.steps.find(s => s.shoppingItem?.id === 14047);
  expect(route.steps.some(s => s.kind === "turnin" && s.questId === 7818)).toBe(true);
  if (held === 60) return expect(farm).toBeUndefined();
  expect(farm).toMatchObject({ zone: 28, shoppingItem: { bagTarget: 60 } });
  expect(decodeGuide(encodeGuide(route)).steps.find(s => s.id === farm!.id)?.shoppingItem?.bagTarget).toBe(60);
  // At the Wailing Death waypoint every ghost can contribute. For two pieces
  // there is a one-in-three chance that the first stack leaves one to collect.
  if (held === 59 || held === 58) {
    const drops = held === 59 ? 1 : 1 + 1 / 3;
    expect(farm!.time).toBeCloseTo(drops / (260 / 791) * 8 / 60, 3);
  } else {
    expect(farm!.detail).toContain("Wailing Death or Hungering Wraith or Haunting Vision");
    expect(farm!.time).toBeGreaterThan(12);
    expect(farm!.time).toBeLessThan(13);
  }
});
