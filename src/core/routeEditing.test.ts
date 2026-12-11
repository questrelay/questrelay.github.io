import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { encodeGuide, readAddonRoute } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { loadDataset } from "./data";
import { createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { readGuideFile } from "./guideFile";
import { optimizeRoute, planRoute } from "./planner";
import { editQuestBlock, prepareStructuralEdits, structuralGoalIssue, structuralProgressIssue } from "./routeEditing";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function couriers() {
  const quests = [783, 85, 106].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, 6), zone: 12, x: 48, y: 43 };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(7) });
  return { data, guide };
}

it("retains the winning candidate actions on real Northshire and Elwynn quest routes", async () => {
  const { guide } = await couriers();
  const handIns = guide.steps.filter(step => step.kind === "turnin").map(step => step.questId);
  expect(handIns.sort()).toEqual([106, 783, 85]);
  expect(guide).toHaveProperty("replayRecipe.actions");
});

it("moves complete Elwynn errands after round-tripping a generated guide", async () => {
  const { data, guide: original } = await couriers();
  const guide = readGuideFile(JSON.parse(JSON.stringify(original)))!;
  const progress = createProgress(guide);
  const { blocks, issue } = await prepareStructuralEdits(data, guide, progress);
  expect(issue).toBeUndefined();
  const ids = guide.steps.filter(s => s.kind === "turnin").map(s => s.questId!);
  expect(blocks.filter(b => b.exclude)).toHaveLength(3);
  const annotated = { ...guide, steps: guide.steps.map(s => s.kind === "turnin" && s.questId === 783 ?
    { ...s, personalNote: "Do this before logging off" } : s) };
  const moved = await editQuestBlock(data, annotated, progress, ids[1], "earlier");
  if ("issue" in moved) throw Error(moved.issue);
  expect(moved.guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([ids[1], ids[0], ids[2]]);
  expect(moved.guide.steps.find(s => s.personalNote)?.questId).toBe(783);
  expect(moved.guide.summary.estimatedMinutes).not.toBe(guide.summary.estimatedMinutes);
  const reload = readGuideFile(JSON.parse(JSON.stringify(moved.guide)))!;
  expect((await prepareStructuralEdits(data, reload, progress)).issue).toBeUndefined();
  expect(guide.steps.filter(s => s.kind === "turnin")).toHaveLength(3);
});

it("protects noncontiguous completions and a manually positioned cursor", async () => {
  const { data, guide } = await couriers();
  const latest = guide.steps.filter(s => s.kind === "turnin")[1];
  const progress = { ...createProgress(guide), completed: [latest.id] };
  const { blocks } = await prepareStructuralEdits(data, guide, progress);
  expect(blocks.find(b => b.questId === latest.questId)?.exclude).toBe(false);
  const cursor = { ...progress, completed: [], currentStepId: latest.id };
  expect(structuralProgressIssue(guide, { ...guide, steps: guide.steps.slice(1) }, cursor)).toMatch(/played|cursor/i);
});

it("keeps the level goal when a Northshire player excludes a quest from a full-catalog route", async () => {
  const request = { character: { ...emptyCharacter(1, 1, 1), zone: 12, x: 48, y: 43 }, preferences: defaultPreferences(3) };
  const generated = await planRoute(world, request, { background: true });
  const source = { ...generated, steps: generated.steps.map(s => s.questId === 333 && s.kind === "turnin" ?
    { ...s, personalNote: "Remember this hand-in" } : s) };
  const progress = createProgress(source);
  const result = await editQuestBlock(world, source, progress, 333, "exclude");
  if ("issue" in result) throw Error(result.issue);
  expect(result.lostNotes).toEqual([source.steps.find(s => s.personalNote)!.title]);
  expect(result.guide.summary.reachedLevel).toBe(3);
  expect(result.guide.summary.totalXp).toBeLessThan(source.summary.totalXp);
  const file = readGuideFile(JSON.parse(JSON.stringify(result.guide)))!;
  expect((await prepareStructuralEdits(world, file, progress)).issue).toBeUndefined();
  const moved = await editQuestBlock(world, file, progress, 33, "later");
  if ("issue" in moved) throw Error(moved.issue);
  expect(moved.guide.steps.find(s => s.kind === "turnin")?.questId).not.toBe(33);
  expect(moved.guide.steps.some(s => s.questId === 333)).toBe(false);
});

it("rejects a changed dungeon identity and a reduced auction-independent standing", async () => {
  const { guide } = await couriers();
  const factionId = 72;
  const goal = { factionId, target: "friendly" as const };
  const source = { ...guide, preferences: { ...guide.preferences, mandatoryDungeons: [11, 12], reputationGoals: [goal] },
    steps: [{ ...guide.steps[0], kind: "dungeon" as const, dungeonId: 11, title: "First dungeon" }],
    summary: { ...guide.summary, reputations: [{ ...goal, name: "Stormwind", targetPoints: 3000, earned: 3000,
      standing: "friendly" as const, reached: true, startingPoints: 0, auctionIndependentFloor: 3000 }] } };
  const other = { ...source, steps: [{ ...source.steps[0], dungeonId: 12 }] };
  expect(structuralGoalIssue(source, other)).toContain("First dungeon");
  const reduced = { ...source, summary: { ...source.summary, reputations: [{ ...source.summary.reputations[0], auctionIndependentFloor: 2999 }] } };
  expect(structuralGoalIssue(source, reduced)).toContain("Stormwind");
});

it("reproduces a search winner after addon export and regenerates the edited walking paths", async () => {
  const wins: number[] = [];
  const result = await optimizeRoute(world, { character: emptyCharacter(1, 1, 1), preferences: defaultPreferences(4) },
    { maxRuns: 8, startSeed: 1, onRoute: (_guide, _score, run) => wins.push(run) });
  expect(wins.at(-1)).toBeGreaterThan(1);
  const [prepared] = await prepareAddonGuides([result.guide], world);
  expect(prepared.steps.some(s => s.walkPath)).toBe(true);
  const source = readAddonRoute(encodeGuide(prepared)).guide;
  const progress = createProgress(source);
  const { blocks, issue } = await prepareStructuralEdits(world, source, progress);
  expect(issue).toBeUndefined();
  const movable = blocks.filter(b => b.later);
  expect(movable.length).toBeGreaterThan(0);
  for (const block of movable) {
    const edited = await editQuestBlock(world, source, progress, block.questId, "later");
    if ("issue" in edited) continue;
    expect(edited.guide.steps.some(s => s.walkPath)).toBe(true);
    expect((await prepareStructuralEdits(world, readAddonRoute(encodeGuide(edited.guide)).guide, progress)).issue).toBeUndefined();
    return;
  }
  throw Error("No supported quest pair could be moved on the imported search winner");
});

it("rejects a faster, incomplete route that loses progress on the current XP bar", async () => {
  const { guide } = await couriers();
  const source = { ...guide, summary: { ...guide.summary, reachedLevel: 6 } };
  const candidate = { ...source, summary: { ...source.summary, totalXp: source.summary.totalXp - 1 } };
  expect(structuralGoalIssue(source, candidate)).toMatch(/level 7/i);
});

it("keeps a playable itinerary when the only remaining quest is excluded", async () => {
  const quest = world.questById.get(783)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], dungeons: [], mobReputation: [] };
  const source = await planRoute(data, { character: emptyCharacter(1, 1, 6), preferences: defaultPreferences(7) });
  expect(source.steps.filter(s => s.kind === "turnin")).toHaveLength(1);
  expect(await editQuestBlock(data, source, createProgress(source), quest.id, "exclude")).toMatchObject({ issue: expect.stringMatching(/no playable steps/) });
});

it("accepts the addon representation of an unchanged paid trainer step in played progress", async () => {
  const { guide } = await couriers();
  const step = { ...guide.steps[0], kind: "talk" as const, ridingFee: 900000, trainerLesson: { trainerId: 7953, spellId: 33388 } };
  const source = { ...guide, steps: [step, ...guide.steps.slice(1)] };
  const returned = readAddonRoute(encodeGuide(source)).guide;
  const progress = { ...createProgress(source), completed: [step.id] };
  expect(structuralProgressIssue(source, returned, progress)).toBeUndefined();
  const newPrice = { ...returned, steps: [{ ...returned.steps[0], routePaymentCopper: 1000000 }, ...returned.steps.slice(1)] };
  expect(structuralProgressIssue(source, newPrice, progress)).toBeTruthy();
});
