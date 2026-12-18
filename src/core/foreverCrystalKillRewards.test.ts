import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { minimumCrystalKills } from "./lootTiming";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function collect(quest: Quest, npc: number, carried: number | null = 0, group = false, extra?: Quest, dataset = world) {
  const item = quest.objectives[0];
  const point = item.locations.find(p => p.sourceId === npc)!;
  const quests = extra ? [quest, extra] : [quest];
  const data = { ...dataset, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    repeatables: [], dungeons: [], mobReputation: world.mobReputation.filter(m => m.creatureId === npc) };
  const level = quest.level + 1;
  const character = { ...emptyCharacter(6, 1, level), name: "Miner", source: "addon" as const,
    zone: point.zone, x: point.x, y: point.y, xp: world.meta.xpTable[level] - 1,
    questLog: quests.map(q => ({ questId: q.id, title: q.name, objectives: q.objectives.map(o => ({
      text: (o.name ?? "") + " 0/" + o.amount, done: false })) })), questsDone: quest.preAny,
    bagItems: carried == null ? undefined : { [item.target!]: carried }, reputations: [{ id: 21, name: "Booty Bay", value: 3200, min: 3000, max: 9000, standing: 5 }] };
  // These tests pin a particular source, including the rare Verifonix.
  const preferences = { ...defaultPreferences(level + 1), includeRareQuests: true,
    allowGroupQuests: group, reputationGoals: [{ factionId: 21, target: "friendly" as const }] };
  return planRoute(data, { character, preferences }, { background: true });
}

it.each([[600, 674, 0, 5], [600, 674, 9, 5], [213, 1096, 0, 40], [213, 1096, 6, 10]])(
  "includes verified solo kill reputation in quest %i from NPC %i with %i in bags", async (id, npc, carried, points) => {
    const quest = world.questById.get(id)!;
    const guide = await collect(quest, npc, carried);
    expect(guide.steps.find(s => s.kind === "collect" && s.questId === id)).toMatchObject({ npcId: npc });
    const sources = guide.summary.reputations[0].sources!;
    expect(sources.find(r => r.key === "kill/" + npc)?.points).toBe(points);
    expect(sources.find(r => r.key === "quest/" + id)?.points).toBe(100);
  });

it.each([[213, 1096], [600, 674]])("requires a new solo looting step for quest %i", async (id, npc) => {
  const quest = world.questById.get(id)!;
  for (const guide of [await collect(quest, npc, quest.objectives[0].amount), await collect(quest, npc, 0, true), await collect(quest, npc, null)]) {
    expect(guide.summary.reputations[0].sources?.some(r => r.key === "kill/" + npc)).toBe(false);
  }
});

it.each([3, 8, 12])("credits at most one set of shared Geologist kills alongside a %i-kill objective", async kills => {
  const quest = world.questById.get(213)!;
  const item = quest.objectives[0];
  const point = item.locations.find(p => p.sourceId === 1096)!;
  const companion: Quest = { ...quest, id: 999001, name: "Shared geologists", preAll: [], preAny: [],
    objectives: [{ i: 1, type: "creature", target: 1096, name: "Venture Co. Geologist", text: null,
      amount: kills, locations: [point] }], reputationRewards: [] };
  const guide = await collect(quest, 1096, 0, false, companion);
  expect(guide.steps.some(s => s.objectiveRefs?.some(o => o.questId === companion.id) &&
    s.objectiveRefs?.some(o => o.questId === quest.id))).toBe(true);
  expect(guide.summary.reputations[0].sources!.find(r => r.key === "kill/1096")?.points).toBe(Math.max(8, kills) * 5);
});

it("does not add kill XP twice when crediting a loot-only quest", async () => {
  const quest = world.questById.get(213)!;
  const solo = await collect(quest, 1096);
  const grouped = await collect(quest, 1096, 0, true);
  const gain = (guide: typeof solo) => guide.steps.find(s => s.questId === 213 && s.kind === "collect")?.xp;
  expect(gain(solo)).toBeGreaterThan(0);
  expect(gain(solo)).toBe(gain(grouped));
});

it("only credits the reviewed personal corpse and applies the later gray level and standing gates", async () => {
  const quest = world.questById.get(213)!;
  const point = quest.objectives[0].locations.find(p => p.sourceId === 1096)!;
  for (const change of [{ source: "pickpocket" }, { source: "object" }, { source: "vendor" },
    { zone: 440 }, { instanceEntrance: true }, { skinningSkill: 1 }, { sharedLootNpcs: [674] },
    { sharedCamp: { slots: 1, seconds: 300, entries: [674, 1096] } }]) {
    expect(minimumCrystalKills(4106, { ...point, ...change }, 8)).toBe(0);
  }
  expect(minimumCrystalKills(3917, point, 10)).toBe(0);
  expect(minimumCrystalKills(4106, point, 0)).toBe(0);
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [], dungeons: [], mobReputation: world.mobReputation.filter(m => m.creatureId === 1096) };
  for (const [level, standing, expected] of [[60, 8992, 8], [60, 9000, 0], [37, 8995, 5]]) {
    const guide = await planRoute(data, { character: { ...emptyCharacter(6, 1, level), source: "addon",
      zone: point.zone, x: point.x, y: point.y, bagItems: {}, questLog: [{ questId: quest.id, title: quest.name }],
      reputations: [{ id: 21, name: "Booty Bay", value: standing, min: standing >= 9000 ? 9000 : 3000,
        max: standing >= 9000 ? 21000 : 9000, standing: standing >= 9000 ? 6 : 5 }] },
      preferences: { ...defaultPreferences(Math.min(60, level + 1)), reputationGoals: [{ factionId: 21, target: standing >= 9000 ? "revered" : "honored" }] } },
      { background: true });
    const points = guide.summary.reputations[0].sources?.find(r => r.key === "kill/1096")?.points ?? 0;
    expect(points).toBe(expected);
  }
});

it("counts new Strip Miner earnings toward a second selected town in a full-world route", async () => {
  const quest = world.questById.get(600)!;
  const point = quest.objectives[0].locations.find(p => p.sourceId === 674)!;
  const level = 42;
  const character = { ...emptyCharacter(6, 1, level), source: "addon" as const, zone: point.zone, x: point.x, y: point.y,
    xp: world.meta.xpTable[level] - 1, bagItems: {}, questLog: [{ questId: quest.id, title: quest.name }],
    questsDone: quest.preAny,
    reputations: [{ id: 21, name: "Booty Bay", min: 3000, max: 9000, standing: 5, value: 8900 },
      { id: 470, name: "Ratchet", min: 0, max: 3000, standing: 4, value: 2998 }] };
  const preferences = { ...defaultPreferences(43), excludedZones: world.zones.filter(z => z.id !== 33).map(z => z.id),
    reputationGoals: [{ factionId: 21, target: "honored" as const }, { factionId: 470, target: "friendly" as const }] };
  const route = await planRoute(world, { character, preferences }, { background: true });
  expect(route.summary.reputations.map(r => r.reached)).toEqual([true, true]);
  expect(route.summary.reputations[1].sources).toEqual([{ key: "kill/674", name: "Venture Co. Strip Miner", points: 2 }]);
  expect(route.steps.some(s => s.reputationFarm)).toBe(false);
});

it("shares a corpse across two different drops without duplicating its reputation", async () => {
  const quest = world.questById.get(213)!;
  const crystal = quest.objectives[0];
  const point = crystal.locations.find(p => p.sourceId === 1096)!;
  const cloth: Quest = { ...quest, id: 999002, name: "Cloth collection", preAny: [], preAll: [], reputationRewards: [],
    objectives: [{ i: 1, type: "item", target: 4306, name: "Silk Cloth", amount: 2, text: null, locations: [point] }] };
  const route = await collect(quest, 1096, 0, false, cloth);
  const stop = route.steps.find(s => s.objectiveRefs?.some(o => o.questId === cloth.id) &&
    s.objectiveRefs.some(o => o.questId === quest.id));
  expect(stop?.kind).toBe("collect");
  expect(route.summary.reputations[0].sources!.find(r => r.key === "kill/1096")?.points).toBe(40);
});

it.each([676, 4723, 14492])("ties the payout to the selected site when the quest uses NPC %i", async npc => {
  const base = world.questById.get(600)!;
  const objective = base.objectives[0];
  const point = objective.locations.find(p => p.sourceId === npc)!;
  const quest = { ...base, objectives: [{ ...objective, locations: [point] }] };
  const item = world.items[3917];
  const dataset = { ...world, items: { ...world.items, 3917: { ...item, sources: item.sources.filter(s => s.id === npc) } } };
  const guide = await collect(quest, npc, 0, false, undefined, dataset);
  expect(guide.steps.find(s => s.questId === quest.id && s.kind === "collect")).toMatchObject({ npcId: npc });
  const sources = guide.summary.reputations[0].sources ?? [];
  expect(sources.filter(s => s.key.startsWith("kill/"))).toEqual([]);
  expect(sources.find(s => s.key === "quest/600")?.points).toBe(100);
});

it("counts a single trip once for duplicate imported log entries when a legacy character has no GUID", async () => {
  const quest = world.questById.get(213)!;
  const item = quest.objectives[0];
  const point = item.locations.find(p => p.sourceId === 1096)!;
  const entry = { questId: quest.id, title: quest.name };
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [], dungeons: [], mobReputation: world.mobReputation.filter(m => m.creatureId === 1096) };
  const level = quest.level + 1;
  const guide = await planRoute(data, { character: { ...emptyCharacter(6, 1, level), source: "addon",
    zone: point.zone, x: point.x, y: point.y, xp: world.meta.xpTable[level] - 1,
    bagItems: { 4106: 6 }, questLog: [entry, { ...entry }], questsDone: quest.preAny,
    reputations: [{ id: 21, name: "Booty Bay", value: 3200, min: 3000, max: 9000, standing: 5 }] },
    preferences: { ...defaultPreferences(level + 1), reputationGoals: [{ factionId: 21, target: "friendly" }] } }, { background: true });
  expect(guide.steps.filter(s => s.kind === "collect" && s.questId === quest.id)).toHaveLength(1);
  expect(guide.summary.reputations[0].sources?.find(s => s.key === "kill/1096")?.points).toBe(10);
  expect(guide.summary.reputations[0].sources?.find(s => s.key === "quest/213")?.points).toBe(100);
});
