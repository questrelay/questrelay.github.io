import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { catalogQuestMatches } from "./questLookup";
import { canDoUnmappedInstanceObjective, eligibleItemLocations } from "./combat";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset, PlanPreferences, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function barrens() {
  return { ...emptyCharacter(6, 1, 25), zone: 17, x: 42, y: 70, bagItems: {} };
}

function route(quests: Quest[], options: Partial<PlanPreferences> = {}, player: Partial<CharacterProfile> = {}) {
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], repeatables: [], mobReputation: [] };
  return planRoute(data, { character: { ...barrens(), ...player },
    preferences: { ...defaultPreferences(26), ...options } }, { background: true });
}

it("skips the Silithid Harvester by default, including for a group or reputation goal", async () => {
  const quest = world.questById.get(897)!;
  const config = { character: barrens(), preferences: defaultPreferences(26) };
  expect(config.preferences.includeRareQuests).toBe(false);
  expect(catalogQuestMatches(world, config, "#897")[0].reason).toMatch(/rare.*Silithid Harvester/i);
  const off = await route([quest], { allowGroupQuests: true, reputationGoals: [{ factionId: 81, target: "friendly" }] });
  expect(off.steps.some(s => s.questId === 897)).toBe(false);
  const on = await route([quest], { includeRareQuests: true });
  expect(on.steps.some(s => s.questId === 897 && s.kind === "turnin")).toBe(true);
  expect(on.preferences.includeRareQuests).toBe(true);
  const legacy = await route([quest], { includeRareQuests: undefined });
  expect(legacy.steps.some(s => s.questId === 897)).toBe(false);
});

it("lets you use a Harvester's Head already in your bags or hand it in from the log", async () => {
  const q = world.questById.get(897)!;
  for (const questLog of [[], [{ questId: q.id, title: q.name, readyForTurnIn: true }]]) {
    const guide = await route([q], {}, { bagItems: { 5138: 1 }, questLog });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
    expect(guide.steps.some(s => s.npcId === 3253)).toBe(false);
    expect(catalogQuestMatches(world, guide, "#897")[0].reason).not.toMatch(/rare/i);
  }
});

it("does not start a rare elite chain or bypass its prerequisite", async () => {
  const scroll = world.questById.get(3513)!, next = world.questById.get(3514)!;
  const off = await route([scroll, next], { allowGroupQuests: true });
  expect(off.steps.some(s => s.questId === scroll.id || s.questId === next.id)).toBe(false);
  const on = await route([scroll, next], { allowGroupQuests: true, includeRareQuests: true });
  expect(on.steps.some(s => s.kind === "turnin" && s.questId === scroll.id)).toBe(true);
});

it("uses ordinary loot or ground objects when a rare is only one possible source", () => {
  const character = barrens();
  const objective = world.questById.get(1110)!.objectives[0];
  const sources = (include: boolean) => eligibleItemLocations(applyPlanningOverrides(world, character, [], include),
    objective, 60, "group", 31, character.race, []);
  const ordinary = sources(false);
  expect(ordinary.some(p => p.source === "object")).toBe(true);
  expect(ordinary.some(p => p.source === "npc")).toBe(false);
  expect(sources(true).some(p => p.sourceId === 5935)).toBe(true);
  const config = { character: { ...character, level: 32 }, preferences: defaultPreferences() };
  expect(catalogQuestMatches(world, config, "#1110")[0].reason).not.toMatch(/rare/i);
});

it("does not assume a dungeon clear includes a rare spawn, but keeps summoned encounters", () => {
  const character = emptyCharacter(1, 8, 60);
  const instanceLoot = (questId: number, area: number, include: boolean) => {
    const data = applyPlanningOverrides(world, character, [], include);
    const dungeon = data.dungeons.find(d => d.areas.includes(area))!;
    const quest = data.questById.get(questId)!;
    const item = quest.objectives[0];
    const locations = eligibleItemLocations(data, item, 60, "dungeon", quest.level, character.race, [],
      { dungeon, outdoor: "solo" });
    return locations.length > 0 || canDoUnmappedInstanceObjective(data, dungeon, item, 60, quest.level, character.race);
  };
  expect(instanceLoot(8953, 2017, false)).toBe(false); // Hearthsinger Forresten
  expect(instanceLoot(8953, 2017, true)).toBe(true);
  expect(instanceLoot(4867, 1583, false)).toBe(true); // Urok Doomhowl
});

it("checks remaining kills even for a quest in progress, without blocking completed objectives", async () => {
  const base = world.questById.get(868)!;
  const mob = world.npcs[3253];
  const quest: Quest = { ...base, requiredParcel: undefined, itemOnAccept: undefined, objectives: [
    { i: 1, type: "creature", target: mob.id, name: mob.name, text: null, amount: 1, locations: mob.locations },
  ] };
  const active = { questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: false }] };
  const off = await route([quest], {}, active);
  expect(off.steps.some(s => s.questId === quest.id)).toBe(false);
  const on = await route([quest], { includeRareQuests: true }, active);
  expect(on.steps.some(s => s.questId === quest.id && s.kind === "kill")).toBe(true);
  const ready = await route([quest], {}, { questLog: [{ ...active.questLog[0], readyForTurnIn: true }] });
  expect(ready.steps.some(s => s.questId === quest.id && s.kind === "turnin")).toBe(true);
  expect(ready.steps.some(s => s.kind === "kill")).toBe(false);
});
