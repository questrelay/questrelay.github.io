import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { prerequisiteTurnInsMet } from "./questOfferRelations";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("leaves retired Wetlands and Classic Betrayed offers out of new guides", () => {
  for (const id of [87318, 88757, 88758, 3504, 3506, 3507]) expect(world.questById.has(id), String(id)).toBe(false);
});

it("starts Betrayed in Valormok and follows the Forever tome, seals and head", () => {
  const first = world.questById.get(3505)!;
  expect(prerequisiteTurnInsMet(first, new Set())).toBe(true);
  expect(first.start).toMatchObject({ id: 8576, zone: 16 });
  expect(first.end).toMatchObject({ id: 247449, zone: 16 });
  expect(first.objectives.filter(o => o.type === "creature").map(o => o.amount)).toEqual([6, 6]);
  expect(world.questById.get(91497)?.objectives.map(o => o.target)).toEqual([246725, 246721, 246722]);
  expect(world.questById.get(91500)).toMatchObject({ itemOnAccept: 249390, objectives: [{ requiredTool: 249390, target: 10597 }] });
  expect(world.questById.get(91531)).toMatchObject({ requiredParcel: 10597, itemOnAccept: 10597, end: { id: 4485 } });
});

it.each([
  [3505, 91497, 91500, 91531],
  [86746, 86752, 86791, 86777],
  [86791, 86792],
  [86797, 86798, 87346, 86814, 92065],
  [86799, 86804, 86925, 86926, 86927, 86812, 86813],
  [86746, 86747],
])("requires each intervening turn-in from %i", (...ids) => {
  for (const [i, id] of ids.entries()) {
    const q = world.questById.get(id)!;
    expect(q, String(id)).toBeDefined();
    expect(q.start, String(id)).toBeTruthy();
    expect(q.end, String(id)).toBeTruthy();
    if (!i) continue;
    expect(prerequisiteTurnInsMet(q, new Set()), q.name).toBe(false);
    expect(prerequisiteTurnInsMet(q, new Set([ids[i - 1]])), q.name).toBe(true);
  }
});

it("finishes Korsa's errands and Graal's escort before leaving, but allows the Legashi introduction and horns below Neutral", () => {
  const back = world.questById.get(86797)!;
  const errands = [86777, 86792, 86796];
  for (const omitted of errands)
    expect(prerequisiteTurnInsMet(back, new Set(errands.filter(id => id !== omitted)))).toBe(false);
  expect(prerequisiteTurnInsMet(back, new Set(errands))).toBe(true);
  for (const id of [86746, 86747]) expect(world.questById.get(id)?.minRepGate).toBeUndefined();
  expect(world.repeatables.find(r => r.id === 86747)).toMatchObject({ requiredItems: [{ id: 235256, amount: 5 }] });
  for (const id of [86752, 86791, 86777, 86792, 86796, 86797, 86798, 87346, 86814, 86799, 86804, 86927, 86812, 86813, 92065, 92066])
    expect(world.questById.get(id)?.minRepGate, String(id)).toEqual([576, 0]);
});

it("gates both pouch deliveries at Neutral even when all five pouches are carried", () => {
  for (const id of [97327, 96246]) expect(world.questById.get(id)?.minRepGate, String(id)).toEqual([576, 0]);
});

it.each([86752, 86799])("only routes the Timbermaw handoff %i after Neutral", async id => {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  for (const value of [-1, 0]) {
    const character = { ...emptyCharacter(6, 1, 54), questsDone: [86746], zone: 16, x: q.start!.x!, y: q.start!.y!,
      reputations: [{ id: 576, value, name: "Timbermaw Hold", standing: value < 0 ? 3 : 4, min: -42000, max: 42999, atWar: false }] };
    const route = await planRoute(data, { character, preferences: defaultPreferences(55) });
    expect(route.steps.filter(s => s.questId === id).map(s => s.kind)).toEqual(value < 0 ? [] : ["accept", "turnin"]);
  }
});

it("keeps both Call of Fire components on the correct continent in the exported guide", async () => {
  const q = world.questById.get(94466)!;
  const local = q.objectives.map(o => eligibleItemLocations(world, o, 14, "solo", 14, 3, []).map(p => p.sourceId));
  expect(local).toEqual([[1174], [1166]]);
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(3, 7, 14), questsDone: [94465], zone: 38, x: 32, y: 66 };
  const route = await planRoute(data, { character, preferences: defaultPreferences(15) });
  const steps = decodeGuide(encodeGuide(route)).steps.filter(s => s.questId === q.id);
  expect(steps.filter(s => s.kind === "collect").map(s => s.zone)).toEqual([38, 38]);
  expect(steps.at(-1)?.kind).toBe("turnin");
  for (const o of world.questById.get(1525)!.objectives)
    expect(o.locations.some(p => p.zone === 38)).toBe(false);
});
