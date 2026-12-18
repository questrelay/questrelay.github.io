import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function guideFor(id: number, race: number, level: number, extra: Partial<CharacterProfile> = {}) {
  const quest = data.questById.get(id)!;
  const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  const character: CharacterProfile = { source: "addon", name: "Traveler", race, class: 1, level, xp: 0,
    professions: [], questsDone: quest.preAll, questLog: [], zone: quest.zone!, x: 61, y: 45, ...extra };
  const guide = await planRoute(world, { character, preferences: { ...defaultPreferences(level),
    targetLevel: level + 1, dungeons: [], mandatoryDungeons: [], reputationGoals: [] } });
  return guide.steps.filter(step => step.questId === id);
}

it("routes the bellows fight from the dropped note to the correct faction's recipient", async () => {
  for (const [race, recipient] of [[1, 2378], [2, 2402]]) {
    const steps = await guideFor(95534, race, 36);
    expect(steps.find(s => s.kind === "accept")).toMatchObject({ sourceItem: 213421, zone: 36 });
    expect(steps.find(s => s.kind === "kill")).toMatchObject({ x: 60.6, y: 45.4, detail: expect.stringContaining("bellows") });
    expect(steps.find(s => s.kind === "turnin")?.npcId).toBe(recipient);
  }
});

it("can finish Curious Trinkets at either recorded cultist's mapped camp in Sunnyglade", async () => {
  const questId = 94881;
  const quest = data.questById.get(questId)!;
  for (const [npcId, x, y] of [[256798, 45.02, 52.40], [254560, 46.26, 53.98]]) {
    const steps = await guideFor(questId, 1, 40, { zone: 16591, x, y,
      questLog: [{ questId, title: quest.name }], bagItems: { 266425: 24 } });
    expect(steps.find(s => s.kind === "collect")).toMatchObject({ npcId, x, y });
    expect(steps.at(-1)?.kind).toBe("turnin");
  }
});

it("keeps the western vial on the Alterac summit and assigns distinct quest log indices to all three stops", async () => {
  const steps = await guideFor(98095, 2, 26);
  const placements = steps.filter(step => step.objectiveIndex).map(step => [step.objectiveIndex, step.zone, step.x, step.y]);
  expect(placements.sort()).toEqual([[1, 36, 38.6, 94.1], [2, 267, 71.6, 30], [3, 267, 74.2, 73.5]]);
  for (const step of steps.filter(s => s.objectiveIndex)) {
    const label = ["Western vial placed", "Northern vial placed", "Southern vial placed"][step.objectiveIndex! - 1];
    expect(step.objectiveRefs).toEqual([{ questId: 98095, index: step.objectiveIndex, name: label }]);
  }
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("plans the resurrection, capture, execution and refuse actions between their real quest contacts", async () => {
  const cases: [number, number, number, number, number, string, Partial<CharacterProfile>][] = [
    [93196, 2, 42, 253136, 254357, "Khan Jehn's body", {
      reputations: [{ id: 93, name: "Magram Clan Centaur", standing: 6, min: 9000, max: 21000, value: 9000 }],
    }],
    [94907, 1, 44, 257591, 257591, "purple portal", {}],
    [96060, 1, 41, 254717, 254717, "finish it", {}],
    [97536, 1, 42, 14743, 14743, "clear sand", {}],
  ];
  for (const [id, race, level, giver, receiver, instruction, extra] of cases) {
    const steps = await guideFor(id, race, level, extra);
    expect(steps.find(s => s.kind === "accept")?.npcId, `giver for ${id}`).toBe(giver);
    expect(steps.find(s => s.objectiveIndex === 1)?.detail, `action for ${id}`).toContain(instruction);
    expect(steps.find(s => s.kind === "turnin")?.npcId, `recipient for ${id}`).toBe(receiver);
    if (id === 94907) expect(steps.some(s => s.kind === "collect")).toBe(false);
  }
});

it("retains standing and supplied-item requirements and keeps the later Valor Family quest gated", () => {
  expect(data.questById.get(93196)).toMatchObject({ repObjectives: [[93, 9000]], objectives: [
    { target: 254362, locations: [{ zone: 405, x: 73.8, y: 73.8 }] },
  ] });
  expect(data.questById.get(94907)).toMatchObject({ preAll: [94881], itemOnAccept: 268646,
    objectives: [{ target: 271293, locations: [{ zone: 16591, x: 26.57, y: 47.28 }] }, { target: 268646 }] });
  expect(data.questById.get(96060)).toMatchObject({ preAll: [93546], itemOnAccept: 271992,
    objectives: [{ amount: 8, target: 263491, instruction: expect.stringContaining("20%") }] });
  expect(data.questById.get(97536)?.objectives[0]).toMatchObject({ amount: 5, instruction: expect.stringContaining("30-second") });
  expect(data.questById.get(98447)?.unresolvedRequirements).toContain("Raven Hill investigated");
});
