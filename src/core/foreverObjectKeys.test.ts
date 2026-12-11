import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { eligibleItemLocations, questStarterObjective } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, race: number, level: number, profile: Partial<CharacterProfile> = {}, dungeon?: number) {
  const quest = world.questById.get(id)!;
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(q => q === id) }));
  const dataset = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons,
    dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, level), zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!,
    bagItems: {}, questsDone: [...quest.preAny, ...quest.preAll], ...profile };
  const selected = dungeon ? [dungeon] : [];
  return (await planRoute(dataset, { character, preferences: { ...defaultPreferences(Math.min(level + 1, 60)),
    dungeons: selected, mandatoryDungeons: selected } })).steps;
}

async function dalsonFarm(race: number, profile: Partial<CharacterProfile> = {}) {
  const ids = [5058, 5059, 5060];
  const quests = ids.map(id => world.questById.get(id)!);
  const dataset = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [],
    dungeonById: new Map(), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, 55), zone: 28, x: 48, y: 50, bagItems: {}, ...profile };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(56) });
  return guide.steps.filter(s => s.questId && ids.includes(s.questId));
}

it.each([1, 6])("reads the diary and unlocks each Dalson object with its own key for race %i", async race => {
  const steps = await dalsonFarm(race);
  expect(steps.map(s => [s.kind, s.questId, s.shoppingItem?.id])).toEqual([
    ["turnin", 5058, undefined], ["collect", 5059, 12738], ["turnin", 5059, undefined],
    ["collect", 5060, 12739], ["turnin", 5060, undefined],
  ]);
  expect(steps[0]).toMatchObject({ x: 47.8, y: 50.67 });
  expect(steps[1]).toMatchObject({ npcId: 10816, shoppingItem: { bagTarget: 1 } });
  expect(steps[2]).toMatchObject({ x: 48.11, y: 49.65 });
  expect(steps[3]).toMatchObject({ npcId: 10836, x: 48.11, y: 49.65, shoppingItem: { bagTarget: 1 } });
  expect(steps[4]).toMatchObject({ x: 47.35, y: 49.63, detail: expect.stringMatching(/upstairs/i) });
  expect(steps.filter(s => s.kind === "turnin").map(s => s.xp ?? 0)).toEqual([0, 0, 7050]);
});

it("uses a carried Dalson key and can release Farmer Dalson again on a later visit", async () => {
  const key = await dalsonFarm(6, { bagItems: { 12738: 1 } });
  expect(key.map(s => [s.kind, s.questId])).toEqual([["turnin", 5059], ["collect", 5060], ["turnin", 5060]]);
  const cabinet = await dalsonFarm(6, { bagItems: { 12739: 1 } });
  expect(cabinet.map(s => [s.kind, s.questId])).toEqual([["turnin", 5060]]);
  const returned = await dalsonFarm(6, { questsDone: [5058, 5059] });
  expect(returned.filter(s => s.kind === "collect").map(s => [s.npcId, s.shoppingItem?.id])).toEqual([[10816, 12738], [10836, 12739]]);
  expect(returned.at(-1)).toMatchObject({ kind: "turnin", questId: 5060 });
});

it("takes a carried Hippogryph Egg straight to the Egg-O-Matic", async () => {
  const steps = (await route(2741, 1, 47, { bagItems: { 8564: 1 } })).filter(s => s.questId === 2741);
  expect(steps.map(s => s.kind)).toEqual(["turnin"]);
  expect(steps[0]).toMatchObject({ zone: 440, x: 52.39, y: 26.97, detail: expect.stringContaining("Egg-O-Matic") });
});

it("allows Nafien to take carried feathers before Grazle unlocks fresh feather drops", async () => {
  const visits = async (questsDone: number[], feathers: number) => (await route(8467, 6, 55,
    { questsDone, bagItems: { 21377: feathers } })).filter(s => s.questId === 8467);
  expect(await visits([8461], 4)).toEqual([]);
  expect((await visits([8461], 5)).map(s => s.kind)).toEqual(["turnin"]);
  expect((await visits([8460, 8461], 4)).map(s => s.kind)).toEqual(["collect", "turnin"]);
});

it("distinguishes direct object and NPC exchanges from normal offers at the same contacts", () => {
  for (const id of [1193, 2952, 2953, 4083, 4381, 4382, 4383, 4384, 4385, 4386, 5218, 5221, 5224, 5227,
    8466, 8467, 8469, 80001, 91736]) expect(world.questById.get(id)?.instantTurnIn, String(id)).toBe(true);
  expect(world.questById.get(2953)).toMatchObject({ rewardMoney: -300, xp: 0 });
  expect(world.questById.get(2951)?.instantTurnIn).not.toBe(true);
  expect(world.questById.get(8461)?.instantTurnIn).not.toBe(true);
});

it("routes an unopened Aged Envelope through Benedict, the chest, or the player's bags", async () => {
  const pickup = async (profile: Partial<CharacterProfile>) => (await route(830, 2, 9, profile)).find(s => s.kind === "accept");
  expect(await pickup({})).toMatchObject({ npcId: 3192, detail: expect.stringMatching(/Defeat Lieutenant Benedict.*key.*Benedict's Chest.*Aged Envelope/) });
  expect(await pickup({ bagItems: { 4882: 1 } })).toMatchObject({ x: 59.26, y: 57.65, detail: expect.stringMatching(/^Open Benedict's Chest/) });
  expect(await pickup({ bagItems: { 4881: 1 } })).toMatchObject({ detail: expect.stringMatching(/Aged Envelope in your bags/) });
  const quest = world.questById.get(830)!;
  const pick = (skill: number, cls: number, tools = true) => questStarterObjective(quest, new Map(tools ? [[5060, 1]] : []), {
    class: cls, professions: [{ id: 633, name: "Lockpicking", skill, max: 150 }] })!.locations[0];
  expect(pick(99, 4)).toMatchObject({ source: "npc", sourceId: 3192 });
  expect(pick(100, 4)).toMatchObject({ source: "object", sourceId: 3239 });
  expect(pick(100, 4, false)).toMatchObject({ source: "npc", sourceId: 3192 });
  expect(pick(100, 1)).toMatchObject({ source: "npc", sourceId: 3192 });
});

it("credits a quest-issued key at pickup and checks the actual carried key for a resumed quest", async () => {
  const fresh = await route(1038, 4, 35);
  expect(fresh.find(s => s.questId === 1038 && s.kind === "collect")?.detail).toMatch(/Velinde's Locker.*key/);
  expect(fresh.some(s => s.questId === 1038 && s.kind === "turnin")).toBe(true);
  const questLog = [{ questId: 1038, title: "Velinde's Effects" }];
  const lost = await route(1038, 4, 35, { questLog, bagItems: { 5520: 1 } });
  expect(lost.some(s => s.questId === 1038 && s.kind === "turnin")).toBe(false);
  const ready = await route(1038, 4, 35, { questLog, bagItems: { 5520: 1, 5521: 1 } });
  expect(ready.some(s => s.questId === 1038 && s.kind === "turnin")).toBe(true);
});

it("includes the Safe Combination procedure for Rig Wars in the dungeon run", async () => {
  const steps = await route(2841, 2, 39, {}, 721);
  expect(steps.find(s => s.kind === "dungeon")?.detail).toMatch(/Thermaplugg.*Combination.*safe.*Rig Blueprints/i);
});

it("uses a trained rogue's tools on Cozzle's Footlocker", async () => {
  const field = async (skill: number) => (await route(1182, 2, 42, { class: 4, bagItems: { 5060: 1 },
    professions: [{ id: 633, name: "Lockpicking", skill, max: 225 }] })).filter(s => s.questId === 1182);
  expect((await field(160)).map(s => s.title)).toContain("Pick Cozzle's Footlocker for the Fuel Regulator Blueprints");
  expect((await field(159)).some(s => /Collect Cozzle's Key/.test(s.title))).toBe(true);
});

it("hands in the eight collected dragon eggs without requiring another visit to the Rookery", async () => {
  const carried = { questLog: [{ questId: 4735, title: "Egg Collection" }], bagItems: { 12241: 8, 12287: 1 } };
  expect(world.items[12241]).toMatchObject({ name: "Collected Dragon Egg", itemLevel: 1, requiredLevel: 0, auctionRestricted: true, sources: [] });
  const steps = await route(4735, 1, 59, carried);
  expect(steps.some(s => s.questId === 4735 && s.kind === "turnin")).toBe(true);
  expect(steps.some(s => s.kind === "dungeon")).toBe(false);
  const noDevice = await route(4735, 1, 59, { ...carried, bagItems: { 12241: 8 } });
  expect(noDevice.some(s => s.questId === 4735 && s.kind === "turnin")).toBe(false);
});

it("maps Flintfire's Shipment to its recorded crate in Dun Morogh", () => {
  const sources = world.items[280413].sources.filter(s => s.type === "object");
  expect(sources.map(s => s.id)).toEqual([672508]);
  expect(sources[0].locations).toContainEqual(expect.objectContaining({ zone: 1, x: 42.3, y: 47.5 }));
  expect(world.objects[672508].name).toBe("Flintfire's Shipment");
});

it("requires the issued tools at both factions' termite mounds and excludes the imported undead sightings", () => {
  for (const id of [5901, 5903]) {
    const q = world.questById.get(id)!;
    const obj = q.objectives.find(o => o.target === 15043)!;
    expect(q).toMatchObject({ itemOnAccept: 15042, requiredParcel: 15042 });
    expect(obj.requiredTool).toBe(15042);
    expect(eligibleItemLocations(world, obj, 60, "solo", 55, 1, []).every(p => p.source === "object")).toBe(true);
    expect(obj.locations.some(p => p.sourceId === 177464)).toBe(true);
  }
});

it("blocks incidental locked chests without blocking open chests, vendors and creatures for the same item", () => {
  const obj = { i: 0, type: "item" as const, name: "Lesser Moonstone", target: 1206, text: null, amount: 1, locations: [] };
  const pins = eligibleItemLocations(world, obj, 60, "solo", 30, 2, []);
  expect([3642, 152608, 152618].every(id => world.objects[id].requiresActivation)).toBe(true);
  expect(pins.some(p => p.source === "object" && [3642, 152608, 152618].includes(p.sourceId!))).toBe(false);
  expect(pins.length).toBeGreaterThan(0);
});
