import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const smith = 1654;
const ore = 1655;
const gem = 1442;
async function run(selected: number[], profile: Partial<CharacterProfile> = {}, full = false) {
  const q = world.questById.get(smith)!;
  const quests = [q, world.questById.get(ore)!, world.questById.get(gem)!];
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => id === smith) }));
  const data = full ? world : { ...world, quests, questById: new Map(quests.map(quest => [quest.id, quest])), children: new Map(),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const start = q.start!;
  const character = { ...emptyCharacter(1, 2, 26), zone: start.zone!, x: start.x!, y: start.y!, questsDone: [1653], ...profile };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(28), dungeons: selected, mandatoryDungeons: selected } },
    { background: true });
  return guide.steps;
}

it.each([1, 3])("gathers Jordan's four materials for Alliance paladin race %i with two actual instances", async race => {
  const steps = await run([1581, 209], { race }, true);
  const start = steps.findIndex(s => s.questId === smith && s.kind === "accept");
  const finish = steps.findIndex(s => s.questId === smith && s.kind === "turnin");
  expect(start).toBeGreaterThanOrEqual(0);
  const work = steps.slice(start + 1, finish);
  const dungeons = work.filter(s => s.kind === "dungeon");
  expect(dungeons).toHaveLength(2);
  expect(new Set(dungeons.map(s => s.dungeonId))).toEqual(new Set([1581, 209]));
  expect(dungeons[0].questRewards?.some(r => r.id === smith)).toBe(false);
  expect(dungeons[1].questRewards?.some(r => r.id === smith)).toBe(true);
  for (const helper of [ore, gem]) {
    expect(work.filter(s => s.kind === "turnin" && s.questId === helper)).toHaveLength(1);
  }
  expect(work.some(s => s.questId === ore && s.kind === "collect" && s.zone === 38)).toBe(true);
  expect(work.some(s => s.questId === gem && s.kind === "collect" && [148, 331].includes(s.zone))).toBe(true);
  expect(steps[finish].zone).toBe(world.questById.get(smith)!.end!.zone);
}, 15000);

it("keeps Jordan's refined rewards separate from raw materials, both dungeon items, and lost one-time rewards", async () => {
  const succeeds = async (selected: number[], profile: Partial<CharacterProfile>) =>
    (await run(selected, profile)).some(s => s.kind === "turnin" && s.questId === smith);
  const refined = { 6993: 1, 7083: 1 };
  expect(await succeeds([209], { bagItems: { ...refined, 6994: 1 } })).toBe(true);
  expect(await succeeds([1581], { bagItems: { 6895: 1 } })).toBe(true);
  expect(await succeeds([1581], { bagItems: refined })).toBe(false);
  expect(await succeeds([], { bagItems: { ...refined, 6994: 1, 6895: 1 } })).toBe(true);
  expect(await succeeds([1581, 209], { bagItems: {}, questsDone: [1653, gem] })).toBe(false);
  expect(await succeeds([1581, 209], { race: 5 })).toBe(false);
  expect(await succeeds([1581, 209], { class: 1 })).toBe(false);
  const carried = await run([1581, 209], { questsDone: [], questLog: [{ title: "The Test of Righteousness", questId: smith }],
    bagItems: { 6992: 1, 6995: 1 } });
  expect(carried.filter(s => s.kind === "turnin" && [gem, ore, smith].includes(s.questId!)).map(s => s.questId)).toEqual([ore, gem, smith]);
  expect(carried.some(s => s.kind === "collect" && [gem, ore].includes(s.questId!))).toBe(false);
});
