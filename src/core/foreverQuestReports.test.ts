import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { defaultDungeons, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { questOfferRelations } from "./questOfferRelations";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, race: number, classId: number, level: number, questsDone: number[] = [], allowGroupQuests = false) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, classId, level), questsDone, zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    reputations: [{ id: 576, value: 0, name: "Timbermaw Hold", standing: 4, min: -42000, max: 42999, atWar: false }] };
  return planRoute(data, { character, preferences: { ...defaultPreferences(level + 1), allowGroupQuests } });
}

async function fromPickup(...args: Parameters<typeof route>) {
  return decodeGuide(encodeGuide(await route(...args))).steps;
}

it("starts the timed Affray on the grate before fighting Big Will, preserving journal slots", async () => {
  const steps = (await fromPickup(1719, 4, 1, 32, [1718])).filter(s => s.questId === 1719);
  expect(steps.map(s => s.kind)).toEqual(["accept", "explore", "kill", "turnin"]);
  expect(steps[1]).toMatchObject({ zone: 17, x: 68.6, y: 48.72, objectiveRefs: [{ questId: 1719, index: 2 }] });
  expect(steps[2].objectiveRefs).toEqual([{ questId: 1719, index: 1, name: "Big Will" }]);
});

it.each([[882, 3261, 22], [1136, 1131, 40]])("uses the perishable lure within its lifetime for quest %i", async (id, previous, level) => {
  const { steps } = await route(id, 6, 1, level, [previous]);
  const bait = steps.findIndex(s => s.questId === id && s.kind === "collect" && s.title.includes("Carcass"));
  expect(bait).toBeGreaterThanOrEqual(0);
  const use = steps.slice(bait + 1).find(s => s.questId);
  expect(use).toMatchObject({ questId: id, kind: "collect" });
  expect(use!.time! - steps[bait].time!).toBeLessThan(30);
});

it("includes both book drops for a player high enough to fight at the Elwynn camp", async () => {
  const steps = await fromPickup(91777, 1, 1, 10, [91775], true);
  expect(steps.filter(s => s.questId === 91777).map(s => s.kind)).toEqual(["accept", "collect", "collect", "turnin"]);
});

it("routes A Final Blow through the mapped tunnel and back to Greta with all three objectives", async () => {
  const steps = (await fromPickup(5242, 6, 1, 58, [5165])).filter(s => s.questId === 5242);
  expect(steps.map(s => s.kind)).toEqual(["accept", "kill", "kill", "collect", "turnin"]);
  for (const step of steps.slice(1, 4)) {
    expect(step.detail).toMatch(/Shadow Hold.*38\.8, 46\.8/);
  }
  expect(steps.at(-1)).toMatchObject({ zone: 361, x: 51.21, y: 82.11 });
  expect(world.npcs[9517].locations[0]).toMatchObject({ x: 38.82, y: 46.78, z: 247 });
});

it.each([[2, 4, true], [1, 9, true], [5, 9, false]] as const)(
  "finishes new pickups by level 38 for race %i and class %i", async (race, classId, withDungeons) => {
    const character = { ...emptyCharacter(race, classId, 35), professions: [{ id: 185, name: "Cooking", skill: 25, max: 75 }] };
    const preferences = { ...defaultPreferences(38), professions: [185], dungeons: withDungeons ? defaultDungeons(world, character) : [] };
    const guide = await planRoute(world, { character, preferences }, { background: true });
    const steps = decodeGuide(encodeGuide(guide)).steps;
    expect(guide.summary.reachedLevel).toBeGreaterThanOrEqual(38);
    const accepted = steps.filter(s => s.kind === "accept").map(s => s.questId);
    const finished = new Set(steps.filter(s => s.kind === "turnin").map(s => s.questId));
    expect(accepted.filter(id => [95789, 95791, 95775, 2283, 3341, 2398].includes(id!))).toEqual([]);
    expect(accepted.filter(id => !finished.has(id))).toEqual([]);
    if (race === 5) expect(finished.has(4963)).toBe(true);
  }, 30000);

it("treats the Skyborne shaman introductions as alternatives and awards the totems", () => {
  const { exclusiveWith, heldConflicts } = questOfferRelations(world);
  for (const [a, b] of [[96136, 1531], [96136, 1532], [97243, 1524]]) {
    expect(exclusiveWith.get(a)?.has(b)).toBe(true);
    expect(exclusiveWith.get(b)?.has(a)).toBe(true);
    expect(heldConflicts.get(a)?.has(b)).toBe(true);
  }
  expect(world.questById.get(97243)?.breadcrumb).toContain(98517);
  for (const [id, item] of [[96136, 5178], [97257, 5176]]) {
    expect(world.questById.get(id)?.rewardItems).toContainEqual({ id: item, count: 1, choice: false });
  }
});

it("chooses a Kor Gem source with a route back to Thundris for the Alliance paladin", async () => {
  const q = world.questById.get(1442)!;
  const parent = world.questById.get(1654)!;
  const data = { ...world, quests: [q, parent], questById: new Map([[q.id, q], [parent.id, parent]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 2, 22), zone: 148, x: 37.4, y: 40.13,
    questLog: [{ questId: parent.id, title: parent.name }] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(23), allowGroupQuests: true } });
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === q.id);
  expect(steps.map(s => s.kind)).toEqual(["accept", "collect", "turnin"]);
  expect(steps[1].zone).toBe(331);
  expect(steps[2].zone).toBe(148);
});

it("links Trevan's notes, both instances and Ulric's gem before sending the paladin to Ott", async () => {
  const objectives = world.questById.get(95036)!.objectives;
  expect(objectives[0].locations[0]).toMatchObject({ source: "interact", sourceId: 248840 });
  expect(objectives.slice(1, 3).map(o => o.instanceArea)).toEqual([1581, 209]);
  expect(objectives[3].supplierQuest).toBe(95042);
  expect(world.questById.get(95042)).toMatchObject({ activeParent: 95036, rewardItems: [{ id: 272448, choice: false }] });
  const steps = (await fromPickup(95125, 5, 2, 26, [95111])).filter(s => s.questId === 95125);
  expect(steps.map(s => s.kind)).toEqual(["accept", "explore", "turnin"]);
  expect(steps[1].zone).toBe(267);
  expect(world.questById.get(95126)?.requiredParcel).toBe(268359);
});

it("collects Trevan's notes before either dungeon and never credits one run with both materials", async () => {
  const q = world.questById.get(95036)!;
  const quests = [q, world.questById.get(95042)!];
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => id === q.id) }));
  const data = { ...world, quests, questById: new Map(quests.map(t => [t.id, t])), children: new Map(), dungeons,
    dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(5, 2, 26), zone: 130, x: 43.4, y: 41, questsDone: [95034], bagItems: {} };
  for (const selected of [[209], [1581], [1581, 209]]) {
    const { steps } = await planRoute(data, { character, preferences: { ...defaultPreferences(28),
      dungeons: selected, mandatoryDungeons: selected } });
    const finish = steps.findIndex(s => s.questId === q.id && s.kind === "turnin");
    if (selected.length === 1) {
      expect(finish).toBe(-1);
      continue;
    }
    const notes = steps.findIndex(s => s.questId === q.id && s.kind === "collect" && s.title.includes("Trevan"));
    const runs = steps.filter(s => s.kind === "dungeon");
    expect(runs.map(s => s.dungeonId).sort()).toEqual([1581, 209]);
    expect(notes).toBeGreaterThan(steps.findIndex(s => s.questId === q.id && s.kind === "accept"));
    expect(steps.indexOf(runs[0])).toBeGreaterThan(notes);
    expect(finish).toBeGreaterThan(steps.indexOf(runs[1]));
    expect(steps.slice(0, finish).some(s => s.questId === 95042 && s.kind === "turnin")).toBe(true);
  }
});

it.each([898, 1393, 4770, 5821, 5943, 6132, 86796])("keeps escort %i beside the moving NPC immediately after pickup", async id => {
  const q = world.questById.get(id)!;
  expect(q.orderedObjectives).toBe(true);
  expect(q.objectives).toMatchObject([{ followNpc: true, locations: [] }]);
  const steps = await fromPickup(id, 6, 1, q.level + 3);
  const start = steps.findIndex(s => s.questId === id && s.kind === "accept");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(steps[start + 1]).toMatchObject({ kind: "explore", questId: id, objectiveRefs: [{ questId: id, index: 1 }] });
  expect(steps[start + 1].x).toBeUndefined();
  expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
});
