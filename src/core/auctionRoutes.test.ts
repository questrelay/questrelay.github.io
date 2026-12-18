import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { compareRouteScores, planRoute, scoreRoute } from "./planner";
import { auctionShoppingList } from "./shoppingTrips";
import type { Dataset, GuideStep } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function route(ids: number[], race: number, faction: number, moneyCopper: number | undefined, bagItems: Record<number, number>) {
  const quests = ids.map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    mobReputation: [], repeatables: world.repeatables.filter(r => ids.includes(r.id)), dungeons: [] };
  const { zone, x, y } = quests[0].end!.locations[0];
  const character = { ...emptyCharacter(race, 1, 60), zone, x, y, bagItems, moneyCopper,
    reputations: [{ id: faction, name: "Supply", standing: 4, min: 0, max: 3000, value: 3000 - 175 * ids.length }] };
  return planRoute(data, { character, preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: faction, target: "friendly" }] } });
}

it.each([[94221, 1, 2586, 264021, 11128], [94227, 6, 2587, 264027, 3848]])(
  "distinguishes owned, unfunded and conditional auction supplies for writ %i", async (id, race, faction, writ, output) => {
    const poor = await route([id], race, faction, 0, { [writ]: 1 });
    expect(poor.summary.reputations[0]).toMatchObject({ earned: 2825, reached: false });
    for (const money of [1, undefined]) {
      const buy = await route([id], race, faction, money, { [writ]: 1 });
      expect(buy.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
      expect(auctionShoppingList(buy.steps)).toEqual([{ id: output, quantity: 1 }]);
      expect(buy.steps.find(s => s.auctionPurchase)?.detail).toContain("Check live listings and prices");
    }
    const owned = await route([id], race, faction, 0, { [writ]: 1, [output]: 1 });
    expect(owned.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
    expect(auctionShoppingList(owned.steps)).toEqual([]);
  });

it("requires separate transactions for two different tradeable writ outputs", async () => {
  const ids = [94221, 94227], bags = { 264021: 1, 264027: 1 };
  const short = await route(ids, 1, 2586, 1, bags);
  expect(short.summary.reputations[0]).toMatchObject({ earned: 2825, reached: false });
  expect(auctionShoppingList(short.steps)).toHaveLength(1);
  const enough = await route(ids, 1, 2586, 2, bags);
  expect(enough.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  expect(auctionShoppingList(enough.steps)).toHaveLength(2);
});

it("uses the Forever supply writ rates and never plans a second reward for a completed writ", async () => {
  const writs = world.repeatables.filter(r => r.rewards.some(p => p.faction === 2586));
  expect(writs).toHaveLength(24);
  for (const writ of writs) {
    const expert = writ.id === 94256;
    expect(writ.schedule).toBe("once");
    expect(writ.rewards.map(r => r.amount)).toEqual(expert ? [225, 225] : [175, 175]);
    expect(world.questById.get(writ.id)).toMatchObject({ minLevel: expert ? 20 : 1, reputationRewards: writ.rewards });
  }
  const first = await route([94221], 1, 2586, 0, { 264021: 1, 11128: 1 });
  const quest = world.questById.get(94221)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: writs.filter(r => r.id === quest.id), mobReputation: [], dungeons: [] };
  const done = await planRoute(data, { character: { ...first.character, questsDone: [quest.id] }, preferences: first.preferences });
  expect(done.summary.reputations[0]).toMatchObject({ earned: 2825, reached: false });
  expect(done.steps.some(s => s.questId === quest.id)).toBe(false);
});

it("prefers the verified nearby Tanaris seller when affordable and preserves faster or unpriced AH options", async () => {
  const quest = world.questById.get(80001)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const supplies = (x: number, moneyCopper: number) => planRoute(data, { character: { ...emptyCharacter(6, 1, 40),
    zone: 440, x, y: 26, moneyCopper, bagItems: { 4470: 1 }, questLog: [{ questId: quest.id, title: quest.name }] },
    preferences: defaultPreferences(41) });
  const known = await supplies(59, 135);
  expect(known.steps.find(s => s.shoppingItem?.id === 4471)).toMatchObject({ npcId: 8139, vendorCopper: 135 });
  expect(auctionShoppingList((await supplies(56, 135)).steps)).toEqual([{ id: 4471, quantity: 1 }]);
  expect(auctionShoppingList((await supplies(59, 134)).steps)).toEqual([{ id: 4471, quantity: 1 }]);
});

it("reserves the Paladin hand-in fee before the required biscuit auction purchase", async () => {
  const quests = [7643, 7644, 7645].map(id => world.questById.get(id)!);
  const dungeon = world.dungeons.find(d => d.id === 10023)!;
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: [], mobReputation: [],
    dungeons: [{ ...dungeon, quests: [7643, 7644] }] };
  const seller = world.items[13724].sources.find(s => s.id === 11536)!.locations![0];
  const preferences = { ...defaultPreferences(60), dungeons: [10023], mandatoryDungeons: [10023], includeClassQuests: true };
  async function buy(moneyCopper: number, bagItems: Record<number, number> = {}) {
    const character = { ...emptyCharacter(1, 2, 60), zone: seller.zone, x: seller.x, y: seller.y, moneyCopper, bagItems,
      reputations: [{ id: 529, name: "Argent Dawn", standing: 4, value: 2999, min: 0, max: 3000 }], questsDone: [7642, 7648] };
    return (await planRoute(data, { character, preferences })).steps.filter(s => s.questId === 7645);
  }
  expect(await buy(500000)).toEqual([]);
  expect(auctionShoppingList(await buy(500001))).toEqual([{ id: 13724, quantity: 20 }]);
  expect((await buy(500000, { 13724: 20 })).at(-1)?.kind).toBe("turnin");
});

it("reads saved auction steps, groups the quantities, and ignores looted or vendor goods", () => {
  const step = (title: string, quantity = 1, auction?: true): GuideStep => ({
    id: title, kind: "collect", title, zone: 1, zoneName: "Dun Morogh", shoppingItem: { id: 11128, bagTarget: 2, quantity }, auctionPurchase: auction,
  });
  const legacy = { ...step("Buy Frost Oil ×2 at the auction house"), shoppingItem: undefined };
  expect(auctionShoppingList([legacy])).toEqual([{ name: "Frost Oil", quantity: 2 }]);
  expect(auctionShoppingList([step("Buy Golden Rod at the auction house"), step("Another locale", 2, true),
    step("Collect Golden Rod"), step("Buy Golden Rod from a vendor")])).toEqual([{ id: 11128, quantity: 3 }]);
});

it.each([[1, 2586], [6, 2587]])("keeps a supported writ ahead of a faster unpriced alternative for race %i", async (race, faction) => {
  const choices = [94227, 94221], bags = { 264021: 1, 264027: 1, 11128: 1 };
  const knifeReceipt = await route([94227], race, faction, 100, bags);
  // The single-writ control and mixed guide use the same opening standing.
  const quests = choices.map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    repeatables: choices.map(id => world.repeatables.find(r => r.id === id)!), mobReputation: [], dungeons: [] };
  const result = await planRoute(data, { character: knifeReceipt.character, preferences: knifeReceipt.preferences });
  expect(result.summary.reputations[0].earned).toBe(3000);
  expect(result.steps.some(s => s.questId === 94221 && s.deliveryCount === 1)).toBe(true);
  expect(auctionShoppingList(result.steps)).toEqual([]);
  expect(knifeReceipt.summary.estimatedMinutes).toBeLessThan(result.summary.estimatedMinutes);
  expect(compareRouteScores(scoreRoute(result), scoreRoute(knifeReceipt))).toBeGreaterThan(0);
  expect(compareRouteScores(scoreRoute(knifeReceipt), scoreRoute(result))).toBeLessThan(0);
  const onlyMarket = await planRoute(data, { character: { ...knifeReceipt.character, bagItems: { 264027: 1 } }, preferences: knifeReceipt.preferences });
  expect(onlyMarket.summary.reputations[0].reached).toBe(true);
  expect(auctionShoppingList(onlyMarket.steps)).toEqual([{ id: 3848, quantity: 1 }]);
});

it("keeps supported partial progress and treats a loss exchanged between selected goals as incomparable", async () => {
  const market = await route([94221], 1, 2586, 100, { 264021: 1 });
  const base = scoreRoute(market);
  expect(base.auctionDeficits).toEqual({ 2586: 175 });
  // When neither route has confirmed supplies, an auction option may still improve a partial route.
  const partial = { ...base, reputationDeficits: { 2586: 175 }, auctionDeficits: undefined };
  expect(compareRouteScores(base, partial)).toBeGreaterThan(0);
  const a = { ...base, reputationDeficits: { 2586: 0, 47: 0 }, auctionDeficits: { 2586: 175, 47: 0 } };
  const b = { ...a, minutes: a.minutes - 10, auctionDeficits: { 2586: 0, 47: 50 } };
  expect(compareRouteScores(a, b)).toBeNull();
  expect(compareRouteScores(b, a)).toBeNull();
});
