import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function orb(race: number, selected: number[], bags: Record<number, number> = {}, full = false, cls = 9, xp = 0) {
  const quest = world.questById.get(1740)!;
  const start = quest.start!;
  const character = { ...emptyCharacter(race, cls, 26), xp, zone: start.zone!, x: start.x!, y: start.y!, bagItems: bags };
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => id === quest.id) }));
  const data = full ? world : { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  return (await planRoute(data, { character, preferences: { ...defaultPreferences(28), dungeons: selected, mandatoryDungeons: selected } },
    { background: true }));
}

it.each([1, 2])("fits both Soran'ruk pieces into two full-catalog dungeon runs for race %i", async race => {
  const guide = await orb(race, [719, 209], {}, true);
  const clears = guide.steps.filter(s => s.kind === "dungeon" && [719, 209].includes(s.dungeonId!));
  expect(clears).toHaveLength(2);
  expect(new Set(clears.map(s => s.dungeonId))).toEqual(new Set([719, 209]));
  expect(clears[0].questRewards?.some(r => r.id !== 1740)).toBe(true);
  expect(clears[0].questRewards?.some(r => r.id === 1740)).toBe(false);
  expect(clears[1].questRewards?.some(r => r.id === 1740)).toBe(true);
  const accept = guide.steps.findIndex(s => s.questId === 1740 && s.kind === "accept");
  const turnin = guide.steps.findIndex(s => s.questId === 1740 && s.kind === "turnin");
  expect(accept).toBeGreaterThanOrEqual(0);
  expect(accept).toBeLessThan(guide.steps.indexOf(clears[0]));
  expect(turnin).toBeGreaterThan(guide.steps.indexOf(clears[1]));
  const ref = clears[0].dungeonId === 719 ? 1 : 2;
  expect(clears[0].objectiveRefs).toContainEqual(expect.objectContaining({ questId: 1740, index: ref }));
  expect(clears[0].questId).toBe(1740);
  const firstBag = clears[0].dungeonId === 719 ? { id: 6914, bagTarget: 3 } : { id: 6915, bagTarget: 1 };
  expect(decodeGuide(encodeGuide(guide)).steps.some(s => s.shoppingItem?.id === firstBag.id && s.shoppingItem.bagTarget === firstBag.bagTarget)).toBe(true);
}, 15000);

it("credits the dungeon level-up before the warlock collects its fragment", async () => {
  const guide = await orb(1, [719, 209], {}, true, 9, 30000);
  const run = guide.steps.findIndex(s => s.kind === "dungeon" && s.questId === 1740);
  expect(guide.steps[run]).toMatchObject({ level: 26 });
  expect(guide.steps[run + 1]).toMatchObject({ kind: "collect", questId: 1740, level: 27 });
});

it("uses carried fragments and requires both selected instances for missing pieces", async () => {
  const completes = async (dungeons: number[], bags: Record<number, number>, cls = 9) => {
    const guide = await orb(1, dungeons, bags, false, cls);
    return guide.steps.filter(s => s.kind === "turnin" && s.questId === 1740).length;
  };
  expect(await completes([209], { 6914: 3 })).toBe(1);
  expect(await completes([719], { 6915: 1 })).toBe(1);
  expect(await completes([], { 6914: 3, 6915: 1 })).toBe(1);
  expect(await completes([209], { 6914: 2 })).toBe(0);
  expect(await completes([719], {})).toBe(0);
  expect(await completes([719, 209], {}, 1)).toBe(0);
});

it("keeps five Stratholme Holy Water vials, the outdoor materials and the fee distinct", async () => {
  const quest = world.questById.get(7642)!;
  const dungeon = world.dungeonById.get(2017)!;
  const d = { ...dungeon, quests: dungeon.quests.filter(id => id === quest.id) };
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [d], dungeonById: new Map([[2017, d]]), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 2, 60), questsDone: [...quest.preAll, ...quest.preAny], zone: 1519, x: 55, y: 65 };
  const run = async (gold: number, selected: number[], vials: number) => {
    const guide = await planRoute(data, { character: { ...character, moneyCopper: gold * 10000,
      bagItems: { 14047: 40, 12360: 6, 8836: 10, 13180: vials } },
      preferences: { ...defaultPreferences(60), dungeons: selected, mandatoryDungeons: selected } });
    return guide.steps.filter(s => s.questId === quest.id || s.questRewards?.some(r => r.id === quest.id)).map(s => s.kind);
  };
  expect(await run(150, [2017], 0)).toEqual(["accept", "dungeon", "turnin"]);
  expect(await run(149, [2017], 0)).toEqual([]);
  expect(await run(150, [], 4)).toEqual([]);
});

it("exports the standalone first dungeon with its partial quest and bound item identity", async () => {
  const first = decodeGuide(encodeGuide(await orb(2, [719, 209]))).steps.find(s => s.kind === "dungeon")!;
  const small = first.dungeonId === 719;
  expect(first.questId).toBe(1740);
  expect(first.shoppingItem).toMatchObject({ id: small ? 6914 : 6915, bagTarget: small ? 3 : 1 });
  expect(first.objectiveRefs).toContainEqual(expect.objectContaining({ questId: 1740, index: small ? 1 : 2 }));
  expect(first.questRewards?.length ?? 0).toBe(0);
});
