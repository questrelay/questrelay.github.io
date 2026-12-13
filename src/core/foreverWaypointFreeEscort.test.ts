import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, guideToLua } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { Dataset, QuestLogEntry } from "./types";

const id = 97331;
let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const quest = data.questById.get(id)!;
    world = { ...data, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  } finally {
    vi.unstubAllGlobals();
  }
});

function request(questLog: QuestLogEntry[] = []) {
  const character = { ...emptyCharacter(1, 1, 38), zone: 33, x: questLog.length ? 25 : 23.4, y: 12.6,
    questsDone: [97329], questLog };
  return { character, preferences: { ...defaultPreferences(38), targetLevel: 39, allowGroupQuests: false } };
}

it.each([false, true])("exports Zimmix's escort without a destination pin, already in log = %s", async (accepted) => {
  const quest = world.questById.get(id)!;
  const log = accepted ? [{ questId: id, title: quest.name, readyForTurnIn: false }] : [];
  const guide = await planRoute(world, request(log));
  const steps = guide.steps.filter(step => step.questId === id);
  expect(steps.map(s => s.kind)).toEqual(accepted ? ["explore", "turnin"] : ["accept", "explore", "turnin"]);
  const index = accepted ? 0 : 1;
  const escort = steps[index];
  expect(escort.time! - (steps[index - 1]?.time ?? 0)).toBeCloseTo(4.5);
  expect(escort.travelMinutes).toBeUndefined();
  expect(escort.detail).toContain("torch");
  expect(escort.xp ?? 0).toBe(0);
  expect(escort.minCombatLevel).toBe(35);
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", npcId: 4631, zone: 33, x: 26.35, y: 73.56 });
  expect(steps.at(-1)?.walkFrom).toBeUndefined();
  const exported = decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "explore" && s.questId === id)!;
  expect(exported.objectiveRefs).toEqual([{ questId: id, index: 1, name: "Escort Zimmix Sputterspark to safety" }]);
  for (const step of [escort, exported]) {
    expect(step.x).toBeUndefined();
    expect(step.y).toBeUndefined();
    expect(step.walkPath).toBeUndefined();
  }
  const lua = guideToLua([guide], guide.id).split("\n").find(line => line.includes('kind="explore"') && line.includes("quest=97331"));
  expect(lua).toContain("x=nil, y=nil");
});

it("screens the ambushes before pickup and allows a ready escort to go straight to Lozgil", async () => {
  const quest = world.questById.get(id)!;
  const index = new PlannerQuestIndex(world, request());
  expect(index.workObjectives(quest, 34, "solo")).toBeNull();
  expect(index.workObjectives(quest, 35, "solo")?.[0]).toMatchObject({ followNpc: true, locations: [] });
  const guide = await planRoute(world, request([{ questId: id, title: quest.name, readyForTurnIn: true }]));
  expect(guide.steps.filter(s => s.questId === id).map(s => s.kind)).toEqual(["turnin"]);
});

it.each([[12, 50, 50], [33, 26.35, 73.56]])("waits for live credit if a carried escort is away from the player at %s, %s, %s", async (zone, x, y) => {
  const quest = world.questById.get(id)!;
  const input = request([{ questId: id, title: quest.name, readyForTurnIn: false }]);
  Object.assign(input.character, { zone, x, y });
  const guide = await planRoute(world, input);
  expect(guide.steps.filter(s => s.questId === id)).toEqual([]);
});

it("does not resume a carried escort by moving only the planning start back to its route", async () => {
  const quest = world.questById.get(id)!;
  const input = request([{ questId: id, title: quest.name, readyForTurnIn: false }]);
  const startPosition = { zone: 33, x: 25, y: 12.6 };
  Object.assign(input.character, { zone: 12, x: 50, y: 50 });
  const guide = await planRoute(world, { ...input, startPosition });
  expect(guide.steps.filter(s => s.questId === id)).toEqual([]);
  const fresh = await planRoute(world, { ...request(), startPosition: { ...startPosition, x: 23.4 } });
  expect(fresh.steps.filter(s => s.questId === id).map(s => s.kind)).toEqual(["accept", "explore", "turnin"]);
});

it("continues a nearby active escort before an unrelated errand", async () => {
  const quest = world.questById.get(id)!;
  const errand = { ...quest, id: -1, name: "Nearby delivery", end: quest.start, objectives: [], xp: 8000 };
  const quests = [errand, quest];
  const guide = await planRoute({ ...world, quests, questById: new Map(quests.map(q => [q.id, q])) },
    request([{ questId: id, title: quest.name, readyForTurnIn: false }]));
  expect(guide.steps[0]).toMatchObject({ kind: "explore", questId: id });
});
