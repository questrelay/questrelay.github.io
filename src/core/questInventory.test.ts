import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { planRoute } from "./planner";
import { defaultPreferences } from "./guide";
import { questMaterialCosts, missingTurnInMaterials } from "./questInventory";
import { decodeGuide, encodeGuide, guideToLua, parseProfile } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { combineAuctionTrips } from "./shoppingTrips";
import { completeHandins, questItemRequirements } from "./questItems";
import type { CharacterProfile, Dataset, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const warrior: CharacterProfile = { name: "Warrior", race: 6, class: 1, level: 60, xp: 0, zone: 139,
  questsDone: [], questLog: [], professions: [], source: "addon" };

function generate(quests: Quest[], profile: Partial<CharacterProfile> = {}, repeatables: Dataset["repeatables"] = []) {
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    repeatables, dungeons: [], mobReputation: [] };
  return planRoute(data, { character: { ...warrior, ...profile }, preferences: {
    ...defaultPreferences(60), reputationGoals: [{ factionId: 529, target: "exalted" }] } }, { background: true });
}

it("requires a matching writ even when its merchandise or the unopened container is held", async () => {
  const writ = world.questById.get(9179)!;
  for (const bagItems of [undefined, { 12422: 3, 22568: 1, 22603: 1 }]) {
    const guide = await generate([writ], { bagItems });
    expect(guide.steps.some(s => s.questId === writ.id)).toBe(false);
  }
  const confirmed = await generate([writ], { bagItems: { 22601: 1, 12422: 2 } });
  expect(confirmed.steps.filter(s => s.kind === "collect").map(s => s.title)).toEqual(["Buy Imperial Plate Chest at the auction house"]);
  expect(confirmed.steps.some(s => s.kind === "turnin" && s.questId === writ.id)).toBe(true);
  expect(questItemRequirements(world)[9179]).toContainEqual([22601, 1]);
  const supplyWrit = world.questById.get(94249)!;
  expect(supplyWrit.requiredWrit).toBe(264049);
  expect(questItemRequirements(world)[supplyWrit.id].filter(([id]) => id === supplyWrit.requiredWrit)).toEqual([[264049, 1]]);
});

it("requires complete hand-in evidence for optional quest automation", () => {
  const catches = world.questById.get(4449)!;
  const donation = world.questById.get(7824)!;
  const repeatable = { ...world.repeatables[0], id: catches.id, requiredItems: [{ id: 4306, name: "Silk Cloth", amount: 15 }] };
  const unreviewed = { ...donation, id: 123456, unresolvedRequirements: ["Meet the courier"] };
  const data = { ...world, quests: [...world.quests, unreviewed], repeatables: [...world.repeatables, repeatable] };
  const rows = completeHandins(data);
  expect(rows[4449]).toBeUndefined();
  expect(rows[unreviewed.id]).toBeUndefined();
  expect(rows[7824].items).toContainEqual([14047, 60]);
  expect(rows[2953].money).toBe(300);
  expect(rows[1369].minimum).toContainEqual([93, 3000]);
  expect(rows[7737].maximum).toContainEqual([59, 9000]);
  expect(rows[5122]).toBeUndefined();
  const old = questItemRequirements(data);
  expect(old[4449]).toBeUndefined();
  expect(old[2953]).toBeUndefined();
  expect(old[1369]).toBeUndefined();
});

it("uses carried materials once, including quantities already reported by quest-log counters", async () => {
  const template = world.questById.get(9179)!;
  const delivery = (id: number) => ({ ...template, id, start: template.end, sourceItem: null, requiredWrit: undefined,
    name: `Delivery ${id}`, preAll: id === 20001 ? [20000] : [] });
  const quests = [delivery(20000), delivery(20001)];
  const guide = await generate(quests, { bagItems: { 12422: 3 }, questLog: [{ questId: 20000, title: "Delivery 20000",
    objectives: [{ text: "Imperial Plate Chest: 3/3", done: true }] }] });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([20000, 20001]);
  expect(guide.steps.filter(s => s.kind === "collect").map(s => s.title)).toEqual(["Buy Imperial Plate Chest ×3 at the auction house"]);
  const partial = await generate(quests, { bagItems: { 12422: 1 }, questLog: [{ questId: 20000, title: "Delivery 20000",
    objectives: [{ text: "Imperial Plate Chest: 1/3", done: false }] }] });
  expect(partial.steps.filter(s => s.kind === "collect").map(s => s.title))
    .toEqual(["Buy Imperial Plate Chest ×2 at the auction house", "Buy Imperial Plate Chest ×3 at the auction house"]);
});

it("can complete a legacy ready writ once and use a guaranteed quest reward for a later delivery", async () => {
  const writ = world.questById.get(9179)!;
  const followup = { ...writ, id: 20004, start: writ.end, requiredWrit: undefined, sourceItem: null, name: "Deliver the chest",
    preAll: [writ.id], objectives: [{ ...writ.objectives[0], amount: 1 }] };
  const guide = await generate([{ ...writ, rewardItems: [{ id: 12422, count: 1, choice: false }] }, followup],
    { questLog: [{ questId: writ.id, title: writ.name, objectives: [{ text: "Imperial Plate Chest: 3/3", done: true }] }] });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([writ.id, followup.id]);
  expect(guide.steps.some(s => s.kind === "collect")).toBe(false);
});

it("limits otherwise unverified repeatable deliveries to the number supported by bags", async () => {
  const q = world.questById.get(5402)!;
  const record = world.repeatables.find(r => r.id === q.id)!;
  const item = record.requiredItems[0];
  const guide = await generate([q], { questsDone: [5405], bagItems: { [item.id]: item.amount * 2 + 1 } }, [record]);
  expect(guide.steps.filter(s => s.title.startsWith("Turn in Minion's Scourgestones")).map(s => s.title))
    .toEqual(["Turn in Minion's Scourgestones ×2"]);
});

it("can use the quest starter already in the backpack at the character's current location", async () => {
  const claw = world.questById.get(2)!;
  const guide = await generate([{ ...claw, reputationRewards: [{ faction: 529, amount: 50 }] }],
    { bagItems: { 16305: 1 }, questsDone: [6383], x: 70, y: 48 });
  const step = guide.steps.find(s => s.kind === "accept");
  expect(step).toMatchObject({ zone: 139, x: 70, y: 48, sourceItem: 16305 });
  expect(step?.detail).toContain("in your bags");
  expect(step?.minCombatLevel).toBeUndefined();
});

it("delivers carried Frost Oil and Gyrochronatom to Lotwil without shopping twice", async () => {
  const quests = [713, 714].map(id => ({ ...world.questById.get(id)!, reputationRewards: [{ faction: 529, amount: 50 }] }));
  const held = await generate(quests, { zone: 3, x: 25.95, y: 44.87, bagItems: { 3829: 1, 4389: 1 } });
  expect(held.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([713, 714]);
  expect(held.steps.some(s => s.kind === "collect")).toBe(false);
  const missing = await generate(quests, { zone: 3, x: 25.95, y: 44.87, bagItems: { 4389: 1 } });
  expect(missing.steps.filter(s => s.kind === "collect").map(s => s.title)).toEqual(["Buy Frost Oil at the auction house"]);
});

it("accepts two confirmed Light's Hope writs and shops for both before returning", async () => {
  const writs = [9179, 9181].map(id => world.questById.get(id)!);
  const guide = await generate(writs, { x: 70.68, y: 48.46, bagItems: { 22601: 1, 22602: 1 } });
  const actions = guide.steps.filter(s => s.questId && writs.some(q => q.id === s.questId));
  expect(actions.map(s => s.kind)).toEqual(["accept", "accept", "collect", "collect", "turnin", "turnin"]);
  expect(actions.slice(0, 2).map(s => s.sourceItem).sort()).toEqual([22601, 22602]);
  expect(actions.slice(0, 2).every(s => s.zone === 139 && s.x === 70.68 && s.y === 48.46)).toBe(true);
  expect(actions.filter(s => s.kind === "collect").map(s => s.title).sort()).toEqual([
    "Buy Imperial Plate Chest ×3 at the auction house", "Buy Volcanic Hammer ×3 at the auction house",
  ]);
  expect(guide.steps.filter(s => s.kind === "fly" && s.title === "Fly to Undercity")).toHaveLength(1);
});

it("keeps the Hammerfall riding trail once when two Undercity purchases share a return to Muggol", async () => {
  const writs = [94212, 94221].map(id => world.questById.get(id)!);
  const profile = { level: 59, zone: 45, x: 48.62, y: 55.84, usableMountBuild: 71139, usableMountSpells: [23249],
    bagItems: { 264012: 1, 264021: 1 }, questLog: writs.map(q => ({ questId: q.id, title: q.name })) };
  // Both original outings have a real mounted approach from the Hammerfall flight master.
  const guides = await Promise.all(writs.map(q => generate([q], { ...profile, questLog: [{ questId: q.id, title: q.name }] })));
  const prepared = await prepareAddonGuides(guides, world);
  let elapsed = 0;
  const separate = prepared.flatMap((g, i) => {
    const [out, buy, back, turn] = g.steps;
    expect(buy.title).toMatch(/at the auction house/);
    expect(back.title).toBe("Fly to Hammerfall");
    expect(back.arrivalPath).toBeTruthy();
    expect(turn).toMatchObject({ kind: "turnin", npcId: 257296, rideApproach: true });
    // An encoded approach can also be stored on the objective itself.
    const steps = [out, buy, back, { ...turn, walkPath: back.arrivalPath }].map(s =>
      ({ ...s, id: `${i}-${s.id}`, time: elapsed + s.time! }));
    elapsed = steps.at(-1)!.time;
    return steps;
  });
  const steps = combineAuctionTrips(world, { ...warrior, ...profile }, separate);
  expect(steps.map(s => s.kind)).toEqual(["fly", "collect", "collect", "fly", "turnin", "turnin"]);
  const guide = { ...guides[0], steps };
  const rewards = decodeGuide(encodeGuide(guide)).steps.filter(s => s.kind === "turnin");
  expect(rewards.map(s => s.walkPath)).toEqual([separate[3].walkPath, undefined]);
  expect(rewards.map(s => Boolean(s.detail?.includes("Ride the outdoor stretch")))).toEqual([true, false]);
  expect(steps[3].arrivalPath).toBe(separate[2].arrivalPath);
  const lua = guideToLua([guide], guide.id).split("\n").filter(line => line.includes('kind="turnin"'));
  expect(lua.map(line => line.includes("Ride the outdoor stretch"))).toEqual([true, false]);
  expect(lua.map(line => line.includes('walkPath="'))).toEqual([true, false]);
});

it("retains a complete bag snapshot across profile import and distinguishes unavailable bags", () => {
  expect(parseProfile(JSON.stringify({ ...warrior, bagItems: { 3829: 2, invalid: 6, 7: -2 } }), world).bagItems)
    .toEqual({ 3829: 2 });
  expect(parseProfile(JSON.stringify(warrior), world).bagItems).toBeUndefined();
  expect(parseProfile(JSON.stringify({ ...warrior, bagItems: {} }), world).bagItems).toEqual({});
  expect(parseProfile(JSON.stringify({ ...warrior, bagFreeSlots: 0, bagStackSizes: { 3829: 5, 4389: -3 } }), world))
    .toMatchObject({ bagFreeSlots: 0, bagStackSizes: { 3829: 5 } });
  expect(parseProfile(JSON.stringify({ ...warrior, bagFreeSlots: -5 }), world).bagFreeSlots).toBeUndefined();
});

it("guides Crystal Ward to ground crystals even when starting next to a Stegodon", async () => {
  const quest = world.questById.get(4383)!;
  const guide = await generate([quest], { zone: 490, x: 33.1, y: 60.8, level: 52,
    questsDone: [...quest.preAll, ...quest.preAny], questLog: [{ questId: quest.id, title: quest.name }] });
  const crystals = guide.steps.filter(step => step.questId === quest.id && step.kind === "collect");
  expect(crystals.map(step => step.title).sort()).toEqual(["Collect Green Power Crystal ×10", "Collect Red Power Crystal ×10"]);
  for (const step of crystals) {
    expect(step.detail).toContain("Gather from");
    expect(step.minCombatLevel).toBeUndefined();
    expect(step.xp ?? 0).toBe(0);
  }
});

it("counts worn equipment only for the quests that explicitly take it back", () => {
  const exchange = world.questById.get(8905)!;
  const costs = questMaterialCosts(exchange);
  const bats = new Map([[21928, 15]]);
  expect([...missingTurnInMaterials(exchange, costs, bats, new Set())]).toEqual([16714]);
  expect(missingTurnInMaterials(exchange, costs, bats, new Set([16714])).size).toBe(0);
  const ordinary = world.questById.get(617)!;
  expect([...missingTurnInMaterials(ordinary, questMaterialCosts(ordinary), new Map(), new Set([4029]))]).toEqual([4029]);
});
