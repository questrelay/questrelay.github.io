import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { availableDungeons, characterDungeonQuests, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter, journeyPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const scarlet = [189302, 189303, 189304, 189305];
const forever = [16919, 16611, 16732, 16544, 16550, 16842, 16620, 16554, 16667];

it.each([1, 6])("shows three Dire Maul wings, four Scarlet wings and every Forever dungeon for race %i", race => {
  const player = emptyCharacter(race, 1, 55);
  const runs = availableDungeons(world, player);
  expect(runs.filter(d => d.name.startsWith("Dire Maul")).map(d => d.name).sort())
    .toEqual(["Dire Maul East", "Dire Maul North", "Dire Maul West"]);
  expect(runs.filter(d => d.name.startsWith("Scarlet Monastery")).map(d => d.id)).toEqual(scarlet);
  expect(runs.map(d => d.id)).toEqual(expect.arrayContaining(forever));
  expect(new Set(runs.map(d => d.name)).size).toBe(runs.length);
  if (race === 6) expect(characterDungeonQuests(world, world.dungeonById.get(16919)!, player)).toHaveLength(0);
});

it("expands whole-instance preferences and merges the old West IDs at the stronger selection", () => {
  const player = emptyCharacter(6, 1, 55);
  const saved = { ...defaultPreferences(), dungeons: [796, 2557, 10022, 10023, 10025],
    mandatoryDungeons: [10025] };
  const migrated = journeyPreferences(world, player, saved);
  expect(migrated.dungeons).toEqual([...scarlet, 10027, 10023, 10022]);
  expect(migrated.mandatoryDungeons).toEqual([10023]);
  expect(journeyPreferences(world, player, migrated)).toBe(migrated);
});

async function route(ids: number[], questIds: number[], player: CharacterProfile, excludedZones: number[] = []) {
  const quests = questIds.map(id => world.questById.get(id)!);
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => questIds.includes(id)) }));
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const preferences = { ...defaultPreferences(player.level), dungeons: ids, mandatoryDungeons: ids, excludedZones };
  return (await planRoute(data, { character: player, preferences })).steps;
}

it("requires the three boss wings for the Scarlet hand-in and exports just the counters for each run", async () => {
  const q = world.questById.get(1048)!;
  const player = { ...emptyCharacter(6, 1, 42), zone: 85, x: 85, y: 31, questLog: [{ questId: q.id, title: q.name }] };
  const partial = await route([189304], [q.id], player);
  expect(partial.find(step => step.kind === "dungeon")?.objectiveRefs?.map(r => r.index)).toEqual([3]);
  expect(partial.some(s => s.kind === "turnin")).toBe(false);
  const steps = await route([189303, 189304, 189305], [q.id], player);
  const runs = steps.filter(s => s.kind === "dungeon");
  expect(Object.fromEntries(runs.map(s => [s.dungeonId, s.objectiveRefs?.map(r => r.index)])))
    .toEqual({189303: [4], 189304: [3], 189305: [1, 2]});
  expect(runs.flatMap(s => s.questRewards ?? []).map(r => r.id)).toEqual([q.id]);
  expect(steps.filter(s => s.kind === "turnin" && s.questId === q.id)).toHaveLength(1);
  expect(steps.findIndex(s => s.kind === "turnin")).toBeGreaterThan(steps.indexOf(runs.at(-1)!));
});

it("uses imported Alliance kill credit and sends the party only to the remaining wing", async () => {
  const q = world.questById.get(1053)!;
  const player = { ...emptyCharacter(1, 1, 42), zone: 85, x: 85, y: 31, questsDone: [...q.preAll, ...q.preAny],
    questLog: [{ questId: q.id, title: q.name, objectives: q.objectives.map(o => ({
      text: `${o.name} slain: ${o.i <= 2 ? 0 : 1}/1`, type: "monster", done: o.i > 2, index: o.i,
    })) }] };
  const steps = await route([189305], [q.id], player);
  expect(steps.filter(s => s.kind === "dungeon").map(s => s.objectiveRefs?.map(r => r.index))).toEqual([[1, 2]]);
  expect(steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
});

it.each([[95791, 16550, 6], [94968, 16842, 6], [96772, 16620, 1], [96332, 16620, 6], [96381, 16620, 1],
  [97198, 16554, 6], [92069, 16554, 1], [92343, 16554, 6], [92344, 16554, 1],
  [95928, 16667, 6], [95924, 16667, 1], [95925, 16667, 1], [95926, 16667, 6]])(
  "takes quest %i from its giver through the correct Forever run to its collector", async (id, dungeon, race) => {
    const q = world.questById.get(id)!;
    const player = { ...emptyCharacter(race, 1, q.level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
      questsDone: [...q.preAll, ...q.preAny] };
    const steps = await route([dungeon], [id], player);
    expect(steps.some(s => s.kind === "accept" && s.questId === id)).toBe(true);
    expect(steps.find(s => s.kind === "dungeon" && s.dungeonId === dungeon)?.questRewards?.map(r => r.id)).toContain(id);
    expect(steps.some(s => s.kind === "turnin" && s.questId === id)).toBe(true);
  });

it("uses the cartographer's kit at five landmarks and the graveyard Sully for the Alliance prison run", () => {
  const map = world.questById.get(95925)!;
  expect(map.preAll).toContain(95924);
  expect(map.itemOnAccept).toBe(271770);
  expect(world.items[271770].name).toBe("Explorers' League Cartographer's Kit");
  expect(map.objectives).toHaveLength(5);
  expect(map.objectives.every(o => o.type === "trigger" && o.actionItems?.includes(271770) && o.instruction?.includes("Kit"))).toBe(true);
  const prison = world.questById.get(96381)!;
  expect(prison.preAll).toContain(95198);
  expect(prison.start).toMatchObject({ id: 260271, zone: 15, x: 63.5, y: 42.4 });
  expect(prison.end).toMatchObject({ id: 260271 });
});

it.each([...forever, 16871, 16597])("routes a required clear with no eligible quests to the entrance of instance %i", async id => {
  const d = world.dungeonById.get(id)!;
  const player = { ...emptyCharacter(6, 1, 60), zone: d.entrance.zone!, x: d.entrance.x!, y: d.entrance.y! };
  const steps = await route([id], [], player);
  expect(steps.filter(s => s.kind === "dungeon")).toEqual([expect.objectContaining({
    title: `Run ${d.name}`, dungeonId: id, ...d.entrance, questRewards: [],
  })]);
  expect((await route([id], [], player, [d.entrance.zone!])).some(s => s.kind === "dungeon")).toBe(false);
});
