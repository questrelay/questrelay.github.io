import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset, xpForLevel } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import { replayRewards } from "./replayRewards";
import type { CharacterProfile, Dataset, PlanPreferences } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, value: number, profile: Partial<CharacterProfile> = {}, prefs: Partial<PlanPreferences> = {}, include: number[] = []) {
  const quest = world.questById.get(id)!;
  const quests = [quest, ...include.map(other => world.questById.get(other)!)];
  const questById = new Map(quests.map(q => [q.id, q]));
  const data = { ...world, quests, questById, children: new Map(),
    repeatables: world.repeatables.filter(r => questById.has(r.id)), mobReputation: [] };
  const character: CharacterProfile = { name: "Miner", race: 6, class: 1, level: 60, xp: 0, zone: quest.zone,
    questsDone: quest.preAny, questLog: [], professions: [], source: "addon",
    reputations: [{ id: 369, name: "Gadgetzan", standing: 6, min: 9000, max: 21000, value }], ...profile };
  return planRoute(data, { character, preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
    reputationGoals: [{ factionId: 369, target: "exalted" }], ...prefs } }, { background: true });
}

it("pairs dungeon summaries with their turn-in, including zero XP, without consuming repeat deliveries", () => {
  const gold = world.questById.get(7725)!; // 21s per repeat.
  const step = { zone: 357, zoneName: "Feralas", title: gold.name };
  const grouped = { id: gold.id, name: gold.name, xp: 400, money: gold.rewardMoney };
  const steps = [
    { ...step, id: "clear", kind: "dungeon" as const, questRewards: [grouped, grouped], xp: 800 },
    { ...step, id: "handin", kind: "turnin" as const, questId: gold.id, xp: 0 },
    { ...step, id: "again", kind: "reputation" as const, questId: gold.id, deliveryCount: 3 },
    { ...step, id: "another", kind: "turnin" as const, questId: gold.id, xp: 10 },
    { ...step, id: "grind", kind: "reputation" as const, questId: gold.id, title: "Grind for Gadgetzan", xp: 100 },
  ];
  const ledger = replayRewards(steps, world);
  expect(ledger.rewards.map(r => [r.stepIndex, r.count, r.xp, r.money])).toEqual([[1,1,0,2100], [2,3,0,6300], [3,1,10,2100]]);
  expect(ledger.totals).toMatchObject({ handins: 5, xp: 910, money: 10500 });
  expect(ledger.rewardXp).toBe(10);
  expect(replayRewards(steps.slice(0,1), world).rewardXp).toBe(400);
  const repeatRun = { ...steps[0], id: "another-dungeon-run" };
  expect(replayRewards([steps[0], steps[1], repeatRun], world).rewards.map(r => r.stepIndex)).toEqual([1,2]);
  expect(replayRewards([steps[0], {...steps[1], xp: undefined}], world).rewardXp).toBe(400);
  const cashIn = { ...steps[1], xp: undefined };
  const priorDelivery = { ...cashIn, id: "before-the-run" };
  expect(replayRewards([priorDelivery, steps[0], cashIn], world).rewards.map(r => r.xp)).toEqual([0, 400]);
});

it("shows paid fees apart from gold earned and the possible number of choice items", () => {
  const steps = [2953, 61, 8].map(id => ({ id: String(id), kind: "turnin" as const, title: "Turn in",
    zone: 0, zoneName: "", questId: id }));
  const ledger = replayRewards(steps, world);
  expect(ledger.stepTotals[0].fees).toBe(300);
  const grant = world.questById.get(2953)!.rewardItems.filter(i => !i.choice).reduce((sum,i) => sum+i.count,0);
  expect(ledger.totals).toMatchObject({ handins: 3, fees: 300, itemsMin: grant + 7, itemsMax: grant + 20 });
});

it("pays ten Gadgetzan per five pouches beyond fifty turn-ins, stopping at the estimated Honored ceiling", async () => {
  const guide = await route(1878, 20389, { bagItems: { 8483: 305 } });
  const steps = guide.steps.filter(s => s.reputationFarm);
  expect(steps.map(s => s.reputationFarm?.gain)).toEqual([610]);
  const ledger = replayRewards(guide.steps, world);
  expect(ledger.rewards).toHaveLength(1);
  expect(ledger.rewards[0]).toMatchObject({ questId: 1878, count: 61, xp: 0, items: [{ id: 8484, count: 1 }] });
  expect(ledger.totals).toMatchObject({ handins: 61, itemsMin: 61, itemsMax: 61 });
  const old = guide.steps.map(step => ({ ...step, deliveryCount: undefined }));
  expect(replayRewards(old, world).totals).toEqual(ledger.totals);
  expect(steps[0].reputationTarget?.points).toBe(20999);
  expect(steps[0].detail).toMatch(/Honored/);
  expect(guide.steps.at(-1)?.detail).toMatch(/Water Pouch Bounty.*Revered/);
  expect(guide.summary.reputations[0].reached).toBe(false);
  expect(guide.summary.reputations[0].sources).toEqual([
    { key: "delivery/1878", name: "Water Pouch Bounty", points: 610 },
  ]);
});

it("farms the Water Pouch Bounty repeat directly and tracks the first five in bags", async () => {
  const guide = await route(1878, 20989, { bagItems: { 8483: 4 } });
  const cards = guide.steps.filter(s => s.questId === 1878);
  expect(cards.map(s => s.kind)).toEqual(["collect", "reputation"]);
  expect(cards[0].shoppingItem).toMatchObject({ id: 8483, bagTarget: 5 });
});

it("counts both Zorbin repeatables for each original town and requires a feasible source", async () => {
  for (const id of [7725, 7726]) {
    const record = world.repeatables.find(r => r.id === id);
    expect(record?.rewards.filter(r => [21,369,470,577].includes(r.faction)).map(r => r.amount)).toEqual([25,25,25,25]);
    expect(record?.requiredItems[0].amount).toBe(id === 7726 ? 6 : 10);
  }
  const guide = await route(7726, 41950);
  expect(guide.steps.find(s => s.reputationFarm)?.reputationFarm?.gain).toBe(50);
  expect(guide.steps.find(s => s.reputationFarm)?.detail).toMatch(/Classic/);
  expect(guide.steps.find(s => s.reputationFarm)?.detail).toMatch(/6× Water Elemental Core per turn-in/);
  expect((await route(7726, 41950, { questsDone: [] })).steps.some(s => s.reputationFarm)).toBe(false);
  expect((await route(7726, 41950, {}, { excludedZones: [357] })).steps.some(s => s.reputationFarm)).toBe(false);
});

it.each([7003, 7721])("pays Powderfuse once for Zorbin's introductory quest %i", async id => {
  const quest = world.questById.get(id)!;
  const record = world.repeatables.find(r => r.id === id)!;
  expect(quest.reputationRewards).toEqual(record.rewards);
  expect(new Set(record.rewards.map(r => r.faction)).size).toBe(6);
  const powderfuse = { id: 2827, name: "Powderfuse", standing: 6, value: 10000, min: 9000, max: 21000 };
  for (const [rank, gain] of [[0, 150], [5, 165]]) {
    const guide = await route(id, 0, { diplomatRank: rank, reputations: [powderfuse],
      bagItems: Object.fromEntries(record.requiredItems.map(item => [item.id, item.amount])),
      questLog: [{ questId: id, title: quest.name, readyForTurnIn: true }] },
      { reputationGoals: [{ factionId: 2827, target: "revered" }] });
    expect(guide.summary.reputations[0].earned).toBe(10000 + gain);
    expect(guide.summary.reputations[0].sources).toHaveLength(1);
  }
});

it.each([[0, 21000], [3, 21003], [5, 21004]])("ends Zorbin's Powderfuse farm at the crossing turn-in with Diplomat rank %i", async (rank, earned) => {
  const quest = world.questById.get(7726)!;
  const record = world.repeatables.find(r => r.id === quest.id)!;
  expect(quest.reputationRewards).toEqual(record.rewards);
  expect(world.repeatables.find(r => r.id === 7725)!.rewards.some(r => r.faction === 2827)).toBe(false);
  const guide = await route(7726, 0, { diplomatRank: rank, bagItems: { 18958: 30 }, reputations: [
    { id: 2827, name: "Powderfuse", standing: 6, value: 20950, min: 9000, max: 21000 },
  ] }, { reputationGoals: [{ factionId: 2827, target: "exalted" }] });
  expect(guide.steps.filter(s => s.reputationFarm).map(s => s.deliveryCount)).toEqual([2]);
  expect(guide.summary.reputations[0]).toMatchObject({ earned, reached: false });
});

it("checks Powderfuse on each turn-in while five rank-five deliveries finish Gadgetzan", async () => {
  const reputations = [
    { id: 369, name: "Gadgetzan", standing: 7, value: 41865, min: 21000, max: 42000 },
    { id: 2827, name: "Powderfuse", standing: 6, value: 20950, min: 9000, max: 21000 },
    { id: 169, name: "Steamwheedle Cartel", standing: 6, value: 9205, min: 9000, max: 21000 },
  ];
  const guide = await route(7726, 0, { reputations, diplomatRank: 5, bagItems: { 18958: 30 } },
    { reputationGoals: [{ factionId: 369, target: "exalted" }, { factionId: 2827, target: "friendly" },
      { factionId: 169, target: "friendly" }] });
  expect(guide.steps.filter(s => s.reputationFarm).map(s => s.deliveryCount)).toEqual([5]);
  expect(guide.summary.reputations.map(r => r.earned)).toEqual([42000, 21004, 9340]);
});

it.each([59, 60])("turns in Zorbin's introductory quest once at level %i, then unlocks the repeat and preserves a legacy ready log", async level => {
  const guide = await route(7726, 41800, { level, xp: level === 59 ? xpForLevel(world.meta, 59) - 1 : 0,
    questsDone: [], questLog: [{ questId: 7721, title: "Fuel for the Zapping",
    objectives: [{ text: "Water Elemental Core: 10/10", done: true }] }] }, {}, [7721]);
  const intro = guide.steps.filter(s => s.questId === 7721);
  expect(intro).toHaveLength(1);
  if (level === 59) {
    expect(intro[0].xp).toBe(1);
    expect(guide.summary.totalXp).toBe(1);
    expect(guide.summary.xpBreakdown.quests).toBe(1);
    expect(guide.summary.levelCurve.at(-1)).toMatchObject({level: 60, xp: 0});
  }
  else {
    expect(intro[0].reputationFarm?.gain).toBe(150);
    expect(intro[0].detail).toMatch(/Deliver/);
  }
  expect(guide.steps.filter(s => s.level === 60).every(s => !s.xp)).toBe(true);
  expect(guide.steps.find(s => s.questId === 7726 && s.kind === "reputation")?.reputationFarm?.gain).toBe(50);
  expect(guide.summary.reputations[0].earned).toBe(42000);
});

it("uses both 21-silver payouts for a 30-silver hand-in and collects only the outstanding elemental cores", async () => {
  const quest = world.questById.get(7726)!;
  const fee = world.questById.get(2950)!;
  const item = world.repeatables.find(r => r.id === 7726)!.requiredItems[0].id;
  const profile = { moneyCopper: 0, questsDone: [...quest.preAny, ...fee.preAny], bagItems: { [item]: 4, 9362: 1, 2842: 1, 1206: 1 },
    questLog: [{ questId: fee.id, title: fee.name, readyForTurnIn: true }], reputations: [
      { id: 369, name: "Gadgetzan", standing: 7, min: 21000, max: 42000, value: 41950 },
      { id: 76, name: "Orgrimmar", standing: 7, min: 21000, max: 42000, value: 41990 },
    ] };
  const guide = await route(7726, 41950, profile, { reputationGoals: [
    { factionId: 369, target: "exalted" }, { factionId: 76, target: "exalted" },
  ] }, [fee.id]);
  expect(guide.steps.find(s => s.questId === 7726 && s.kind === "collect")?.title).toMatch(/×2$/);
  expect(guide.steps.find(s => s.questId === 7726 && s.kind === "reputation")?.deliveryCount).toBe(2);
  expect(guide.steps.some(s => s.questId === fee.id && s.kind === "turnin")).toBe(true);
});

it("requires a selected North run for Free Knot and prices a missing key above a carried key", async () => {
  for (const dungeons of [[], [10023]]) {
    const guide = await route(7429, 41850, { bagItems: { 18250: 1 } }, { dungeons });
    expect(guide.steps.some(s => s.reputationFarm)).toBe(false);
  }
  const held = await route(7429, 41850, { bagItems: { 18250: 1 } }, { dungeons: [10022] });
  const missing = await route(7429, 41850, {}, { dungeons: [10022] });
  const heldStep = held.steps.find(s => s.reputationFarm);
  const missingStep = missing.steps.find(s => s.reputationFarm);
  expect(heldStep?.reputationFarm?.gain).toBe(150);
  expect(missingStep?.reputationFarm?.seconds).toBeGreaterThan(heldStep!.reputationFarm!.seconds);
  expect(missingStep?.detail).toMatch(/Dire Maul North/);
});

it("limits suit deliveries to the bolts, leather and thread actually available", async () => {
  const bags = { 14048: 4, 8170: 8, 14341: 2 };
  const guide = await route(5519, 41850, { bagItems: bags }, { dungeons: [10022] });
  expect(guide.steps.filter(s => s.reputationFarm).map(s => s.reputationFarm?.gain)).toEqual([50]);
});

it("waypoints Zorbin, a physical giant spawn and the return, and prices the shrinker's cooldown", async () => {
  const guide = await route(7725, 41975, { zone: 357, x: 44.81, y: 43.42 });
  const pickup = guide.steps.find(s => s.kind === "accept" && s.questId === 7725);
  const collect = guide.steps.find(s => s.kind === "collect" && s.questId === 7725);
  const turnIn = guide.steps.find(s => s.reputationFarm);
  expect(pickup).toMatchObject({ x: 44.81, y: 43.42 });
  expect(collect?.title).toMatch(/shrink|zap/i);
  expect(collect?.objectiveIndex).toBe(1);
  expect(collect?.x).not.toBe(pickup?.x);
  expect(turnIn).toMatchObject({ x: 44.81, y: 43.42 });
  expect(turnIn?.reputationFarm?.seconds).toBeGreaterThan(9 * 30);
  expect(guide.steps.indexOf(collect!)).toBeLessThan(guide.steps.indexOf(turnIn!));
});
