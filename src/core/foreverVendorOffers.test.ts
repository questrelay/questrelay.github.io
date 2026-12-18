import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { PlannerQuestIndex } from "./plannerIndex";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
function subset(quests: Quest[]) {
  return { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
}
function standing(id: number, points: number) {
  return { id, name: "Reputation", standing: points >= 9000 ? 6 : points >= 3000 ? 5 : 4, value: points,
    min: points >= 9000 ? 9000 : points >= 3000 ? 3000 : 0, max: points >= 9000 ? 21000 : points >= 3000 ? 9000 : 3000 };
}

it.each([[1, 95816, 2586, 270888], [2, 95819, 2587, 270887]])("charges the verified price for the race %i application", async (race, id, faction, item) => {
  const q = world.questById.get(id)!;
  const vendor = q.start!.locations[0];
  const character = { ...emptyCharacter(race, 1, 59), zone: vendor.zone, x: vendor.x, y: vendor.y, reputations: [standing(faction, 9000)], bagItems: { 270897: 1 } };
  async function pickup(extra: Partial<CharacterProfile>) {
    const route = await planRoute(subset([q]), { character: { ...character, ...extra }, preferences: defaultPreferences(60) });
    return route.steps.find(s => s.kind === "accept" && s.questId === id);
  }
  // Both Forever applications are returned at hand-in. They must fit alongside
  // the paperwork issued on acceptance, even when the starter is already held.
  for (const free of [0, 1, 2]) {
    expect(Boolean(await pickup({ bagItems: {}, bagFreeSlots: free, merchantsFavor: 1200 }))).toBe(free >= 2);
    expect(Boolean(await pickup({ bagItems: { [item]: 1 }, bagFreeSlots: free }))).toBe(free >= 1);
  }
  expect(await pickup({ bagItems: { [item]: 1, 270896: 1 }, bagFreeSlots: 0 })).toBeDefined();
  const funded = await planRoute(subset([q]), { character: { ...character, bagItems: {}, merchantsFavor: 1200 }, preferences: defaultPreferences(60) });
  expect(funded.steps.filter(s => s.questId === id).map(s => s.kind)).toEqual(["accept", "use", "turnin"]);
  expect(funded.steps.some(s => s.title === "Sign the Massive Pile of Forms")).toBe(true);
  expect(await pickup({ merchantsFavor: 1199 })).toBeUndefined();
  expect(await pickup({})).toBeUndefined();
  expect((await pickup({ merchantsFavor: 1200 }))?.detail).toContain("1,200 Merchant's Favor");
  expect((await pickup({ bagItems: { 270897: 1, [item]: 1 } }))?.detail).toMatch(/in your bags/);
});

it("checks Argent Dawn standing when directing a player to buy the brazier", async () => {
  const q = world.questById.get(8961)!;
  const character = { ...emptyCharacter(1, 1, 59), zone: 139, x: 75.5, y: 54, questsDone: [8960],
    bagItems: { 21987: 1, 21988: 1, 279415: 1 }, questLog: [{ questId: q.id, title: q.name }] };
  async function route(points: number, own = false) {
    const bagItems: Record<number, number> = { ...character.bagItems };
    if (own) bagItems[22014] = 1;
    const guide = await planRoute(subset([q]), { character: { ...character, bagItems, reputations: [standing(529, points)] },
      preferences: defaultPreferences(60) });
    return guide.steps.filter(s => s.questId === q.id);
  }
  expect((await route(9000)).some(s => /Buy Hallowed Brazier/.test(s.title))).toBe(true);
  expect((await route(8999)).some(s => s.kind === "turnin" || /Hallowed Brazier/.test(s.title))).toBe(false);
  expect((await route(8999, true)).some(s => s.kind === "turnin")).toBe(true);
});
it("allows the tradable biscuits below Friendly and the Argent Dawn quartermaster at Friendly", async () => {
  const quests = [7643, 7644, 7645].map(id => world.questById.get(id)!);
  const dungeon = world.dungeons.find(d => d.id === 10023)!;
  const catalog = { ...subset(quests), dungeons: [{ ...dungeon, quests: [7643, 7644] }] };
  const preferences = { ...defaultPreferences(60), dungeons: [10023], mandatoryDungeons: [10023], includeClassQuests: true };
  const feed = quests[2];
  const seller = world.items[13724].sources.find(s => s.id === 11536)!.locations![0];
  async function source(points: number) {
    const character = { ...emptyCharacter(1, 2, 60), zone: seller.zone, x: seller.x, y: seller.y, moneyCopper: 502400,
      reputations: [standing(529, points)], questsDone: [7642, 7648] };
    const guide = await planRoute(catalog, { character, preferences });
    return guide.steps.filter(s => s.questId === feed.id);
  }
  const below = await source(2999);
  expect(below.find(s => s.title.startsWith("Buy Enriched Manna Biscuit"))?.title).toMatch(/auction house/);
  expect(below.some(s => s.kind === "turnin")).toBe(true);
  const friendly = await source(3000);
  expect(friendly.find(s => s.title.startsWith("Buy Enriched Manna Biscuit"))?.title).toMatch(/from (Argent Quartermaster Lightspark|Miranda Breechlock)/);
});
it.each([[242498, 40, 51.4, 52.2], [254695, 10, 74.92, 46.68]])("shops at a permanent merchant even from an old position of camp bot %i", async (bot, zone, x, y) => {
  const q = world.questById.get(1218)!;
  const character = { ...emptyCharacter(1, 1, 59), zone, x, y,
    questLog: [{ questId: q.id, title: q.name }] };
  const guide = await planRoute(subset([q]), { character, preferences: defaultPreferences(60) });
  const purchase = guide.steps.find(s => s.questId === q.id && s.title.startsWith("Buy Soothing Spices"));
  expect(purchase).toBeDefined();
  expect(purchase!.title).not.toMatch(/Reagent Bot|Repair Bot/);
  expect(world.items[3713].sources.some(s => s.type === "vendor" && s.id === bot && s.locations?.length)).toBe(false);
});

it("reevaluates a cached vendor objective when a route reaches Friendly", () => {
  const q = world.questById.get(7645)!;
  const character = { ...emptyCharacter(1, 2, 60), reputations: [standing(529, 2999)] };
  const index = new PlannerQuestIndex(subset([q]), { character, preferences: defaultPreferences(60) });
  const vendors = (points: number) => index.workObjectives(q, 60, "solo", undefined, undefined, undefined,
    new Map([[529, points]]))?.flatMap(o => o.locations.filter(p => p.source === "vendor")) ?? [];
  expect(vendors(2999)).toHaveLength(0);
  expect(vendors(3000).length).toBeGreaterThan(0);
  expect(vendors(2999)).toHaveLength(0);
});

it("reads the available Favor from pasted and saved profiles and rejects invalid balances", () => {
  const value = (amount?: unknown) => JSON.stringify({ ...emptyCharacter(1, 1, 59), merchantsFavor: amount });
  expect(parseProfile(value(0), world).merchantsFavor).toBe(0);
  expect(parseProfile("QuestRelayProfileJSON = " + JSON.stringify(value(1200)), world).merchantsFavor).toBe(1200);
  for (const invalid of [undefined, -1, 1200.5, "1200"]) expect(parseProfile(value(invalid), world).merchantsFavor).toBeUndefined();
});
