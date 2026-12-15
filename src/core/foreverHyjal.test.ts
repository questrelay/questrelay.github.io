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

it("offers Mount Hyjal as a late leveling zone alongside the other Forever zones", () => {
  expect(world.zoneById.get(616)).toMatchObject({ name: "Mount Hyjal", levelMin: 55, levelMax: 60 });
  for (const zone of [616, 16591, 16593, 16651]) {
    expect(world.quests.some(q => q.zone === zone && q.start && q.end && !q.unresolvedRequirements?.length)).toBe(true);
  }
});

it.each([1, 6])("plans outdoor Mount Hyjal pickups, work and turn-ins for race %i without raids", async race => {
  const character = { ...emptyCharacter(race, 1, 56), zone: 616, x: 54, y: 84.4 };
  const preferences = { ...defaultPreferences(57), preferredZones: [616], dungeons: [], mandatoryDungeons: [] };
  const guide = await planRoute(world, { character, preferences });
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(s => s.zone === 616);
  const pickup = steps.findIndex(s => s.kind === "accept" && s.questId === 91755);
  // The planner can combine the leaves with the Tainted Shrubbery kills for Kindling, Kinda.
  const gather = steps.findIndex(s => ["kill", "collect"].includes(s.kind) && s.title.includes("Verdant Leaves ×12"));
  const handIn = steps.findIndex(s => s.kind === "turnin" && s.questId === 91755);
  expect(pickup).toBeGreaterThanOrEqual(0);
  expect(gather).toBeGreaterThan(pickup);
  expect(handIn).toBeGreaterThan(gather);
  expect(steps.some(s => s.questId === 92521)).toBe(false);
}, 15000);

it("keeps chains, scripted events and group encounters distinct from ordinary solo kills", () => {
  expect(world.questById.get(91770)?.preAll).toEqual([91754, 91755]);
  expect(world.questById.get(91770)?.objectives[0]).toMatchObject({ type: "use", target: 247963 });
  expect(world.questById.get(92094)?.end).toMatchObject({ name: "Fenwick Togglespring", zone: 616 });
  expect(world.questById.get(92702)?.preAny).toEqual([92094]);
  expect(world.questById.get(91923)?.objectives[0]).toMatchObject({ groupRecommended: true, eventCombatLevel: 57 });
  expect(world.questById.get(91696)?.unresolvedRequirements?.length).toBeGreaterThan(0);
});

it("keeps the introductory Barkskin quest available and respects both standing objectives", () => {
  expect(world.questById.get(93952)?.reputationRewards).toContainEqual({ faction: 2747, amount: 400 });
  expect(world.questById.get(93952)?.minRepGate).toBeUndefined();
  expect(world.questById.get(93832)?.minRepGate).toEqual([2747, -3000]);
  expect(world.questById.get(94504)?.repObjectives).toEqual([[2747, 0]]);
  expect(world.questById.get(96666)?.repObjectives).toEqual([[2747, 3000]]);
});

it("can route into a preferred Hyjal from Winterspring", async () => {
  const character = { ...emptyCharacter(6, 1, 55), zone: 618, x: 51, y: 83.5 };
  const preferences = { ...defaultPreferences(56), preferredZones: [616] };
  const guide = await planRoute(world, { character, preferences });
  expect(guide.steps.some(s => s.kind === "turnin" && s.zone === 616)).toBe(true);
}, 15000);

it("respects an excluded Hyjal", async () => {
  const character = { ...emptyCharacter(6, 1, 56), zone: 618, x: 60.49, y: 36.34 };
  const preferences = { ...defaultPreferences(57), excludedZones: [616] };
  const guide = await planRoute(world, { character, preferences });
  expect(guide.steps.some(s => s.questId && world.questById.get(s.questId)?.zone === 616)).toBe(false);
}, 15000);
