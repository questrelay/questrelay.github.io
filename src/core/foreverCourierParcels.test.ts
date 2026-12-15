import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { hasClass, hasRace, loadDataset } from "./data";
import { parseProfile } from "./addon";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { questMaterialCosts } from "./questInventory";
import type { CharacterProfile, Dataset } from "./types";

let catalog: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { catalog = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function errands(ids: number[], race: number, level: number, character: Partial<CharacterProfile>) {
  const quests = ids.map(id => catalog.questById.get(id)!);
  const data = { ...catalog, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const start = quests[0].start!;
  return (await planRoute(data, { character: { ...emptyCharacter(race, 1, level), zone: start.zone!, x: start.x!, y: start.y!,
    ...character }, preferences: defaultPreferences(level + 1) })).steps.filter(s => s.questId != null);
}

it.each([[8, 7628, 2, 3], [123, 2223, 1, 10], [819, 4926, 2, 15]])(
  "requires the supplied parcel for held courier %i and consumes one copy", async (id, parcel, race, level) => {
    const quest = catalog.questById.get(id)!;
    const held = [{ questId: id, title: quest.name, readyForTurnIn: false }];
    expect((await errands([id], race, level, { questLog: held, bagItems: {} })).map(s => s.kind)).toEqual([]);
    expect((await errands([id], race, level, { questLog: held })).map(s => s.kind)).toEqual([]);
    const unrelated = [{ questId: id, title: quest.name, objectives: [{ text: "Conversation complete", done: true }] }];
    expect((await errands([id], race, level, { questLog: unrelated })).map(s => s.kind)).toEqual([]);
    expect(questMaterialCosts(quest).get(parcel)).toBe(1);
    expect((await errands([id], race, level, { questLog: held, bagItems: { [parcel]: 1 } })).map(s => s.kind)).toContain("turnin");
    const ready = [{ ...held[0], readyForTurnIn: true }];
    expect((await errands([id], race, level, { questLog: ready, bagItems: {} })).map(s => s.kind)).toEqual([]);
    expect((await errands([id], race, level, { questLog: ready })).map(s => s.kind)).toContain("turnin");
    const fresh = await errands([id], race, level, { bagItems: quest.sourceItem ? { [quest.sourceItem]: 1 } : {} });
    expect(fresh.map(s => s.kind)).toEqual(["accept", "turnin"]);
    expect(fresh[0].sourceItem).toBe(quest.sourceItem || undefined);
  });

it("does not deliver the same parcel twice when two active errands use it", async () => {
  const ids = [94, 248];
  const held = ids.map(id => ({ questId: id, title: catalog.questById.get(id)!.name, readyForTurnIn: false }));
  const one = await errands(ids, 1, 20, { questLog: held, bagItems: { 1083: 1 } });
  expect(one.filter(s => s.kind === "turnin")).toHaveLength(1);
});

it.each([[2948, 1, 2947], [2950, 2, 2949]])("retains the ring and the entire fee for quest %i", async (id, race, prerequisite) => {
  const quest = catalog.questById.get(id)!;
  const active = [{ questId: id, title: quest.name, readyForTurnIn: false }];
  const profile = { questsDone: [prerequisite], bagItems: { 2842: 1, 1206: 1 }, moneyCopper: 3000 };
  expect((await errands([id], race, 35, { ...profile, questLog: active })).map(s => s.kind)).toEqual([]);
  const worn = await errands([id], race, 35, { ...profile, questLog: active, equippedGear: [9362] });
  expect(worn.map(s => s.kind)).toEqual(["use", "turnin"]);
  expect(worn[0].shoppingItem).toEqual({ id: 9362, bagTarget: 1 });
  expect((await errands([id], race, 35, { ...profile, bagItems: { ...profile.bagItems, 9362: 1 },
    questLog: active, moneyCopper: 2999 })).map(s => s.kind)).toEqual([]);
  expect((await errands([id], race, 35, profile)).map(s => s.kind)).toEqual(["accept","turnin"]);
  const legacy = [{ ...active[0], objectives: ["Brilliant Gold Ring", "Silver Bar", "Moss Agate"].map(name =>
    ({ text: name + ": 1/1", done: true })) }];
  expect((await errands([id], race, 35, { questLog: legacy, moneyCopper: 3000 })).some(s => s.kind === "turnin")).toBe(true);
});

it.each([[8912, 1], [8920, 2]])("exchanges the warrior's worn bracers once for quest %i", async (id, race) => {
  const quest = catalog.questById.get(id)!;
  const samples = quest.objectives.find(o => o.amount === 15)!;
  const character = { questLog: [{ questId: id, title: quest.name }], bagItems: { [samples.target!]: 15 },
    equippedGear: [16735], moneyCopper: 200000 };
  const steps = await errands([id], race, 59, character);
  const handIn = steps.findIndex(s => s.kind === "turnin");
  expect(handIn).toBeGreaterThan(0);
  expect(steps[handIn - 1]).toMatchObject({ kind: "use", title: "Unequip Bracers of Valor", shoppingItem: { id: 16735, bagTarget: 1 } });
  expect((await errands([id], race, 59, { ...character, moneyCopper: 199999 })).some(s => s.kind === "turnin")).toBe(false);
  const bagged = await errands([id], race, 59, { ...character, bagItems: { ...character.bagItems, 16735: 1 } });
  expect(bagged.map(s => s.kind)).toEqual(["turnin"]);
});

it("exchanges only the still-worn pieces for every class-specific Dungeon Set upgrade", async () => {
  const upgrades = catalog.quests.filter(q => q.objectives.some(o => o.type === "item" && o.target! >= 16666 && o.target! <= 16740));
  expect(upgrades).toHaveLength(64);
  for (const q of upgrades) {
    const race = catalog.meta.races.find(r => hasRace(q, r.id) && r.classes.some(cls => hasClass(q, cls)))!;
    const cls = race.classes.find(c => hasClass(q, c))!;
    const gear = q.objectives.filter(o => o.target! >= 16666 && o.target! <= 16740);
    const worn = gear.slice(gear.length > 1 ? 1 : 0).map(o => o.target!);
    const bagItems = Object.fromEntries(q.objectives.filter(o => !worn.includes(o.target!)).map(o => [o.target!, o.amount]));
    const profile = parseProfile(JSON.stringify({ ...emptyCharacter(race.id, cls, 59), bagItems,
      equippedGear: [...worn, -1], moneyCopper: -Math.min(0, q.rewardMoney), questLog: [{ questId: q.id, title: q.name }] }), catalog);
    expect(profile.equippedGear).toEqual(worn);
    const steps = await errands([q.id], race.id, 59, { ...profile, zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y! });
    expect(steps.filter(s => s.kind === "use").map(s => s.shoppingItem?.id), q.name + " " + q.id).toEqual(worn);
    expect(steps.at(-1), q.name + " " + q.id).toMatchObject({ kind: "turnin" });
  }
});

it("takes Ash of Asharell to Bodley for the Forever Dungeon Set 2 chain", async () => {
  const quest = catalog.questById.get(8961)!;
  expect(quest.objectives.map(o => o.target)).toEqual([21987, 21988, 279415, 22014]);
  expect(quest.objectivesText).toContain("Ash of Asharell");
  expect(quest.objectives[2].locations).toMatchObject([{ source: "npc", sourceId: 270451, zone: 46 }]);
  expect(catalog.npcs[270451]).toMatchObject({ name: "Executor Asharell", level: 62, rank: 1 });
  const player = { questLog: [{ questId: 8961, title: quest.name }] };
  const bagItems = { 21987: 1, 21988: 1, 22014: 1 };
  const steps = await errands([8961], 6, 59, { ...player, bagItems: { ...bagItems, 279415: 1 } });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", questId: 8961, npcId: 16033 });
  const old = await errands([8961], 6, 59, { ...player, bagItems: { ...bagItems, 21989: 1 } });
  expect(old.some(s => s.kind === "turnin")).toBe(false);
});

it("retains the same copy for three Forever starters missing explicit item relations", () => {
  for (const [quest, item] of [[78916, 209693], [79090, 211814], [79098, 211813]]) {
    expect(catalog.questById.get(quest)).toMatchObject({ sourceItem: item, requiredParcel: item });
    expect(questMaterialCosts(catalog.questById.get(quest)!).get(item)).toBe(1);
  }
});

it("moves Noboru's worn Cudgel to the bags once for pickup and the later hand-in", async () => {
  const q = catalog.questById.get(1392)!;
  const steps = await errands([q.id], 2, 39, { zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y!, bagItems: {}, equippedGear: [6196] });
  expect(steps.map(s => s.kind)).toEqual(["use", "accept", "turnin"]);
  expect(steps[0].shoppingItem).toEqual({ id: 6196, bagTarget: 1 });
  expect(steps[1].detail).toMatch(/in your bags/);
});

it("keeps the client's completed Morbent Fel fight when the required offhand is worn", async () => {
  const q = catalog.questById.get(55)!;
  const steps = await errands([q.id], 1, 38, { zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y!, bagItems: {},
    equippedGear: [7297], questLog: [{ questId: q.id, title: q.name, readyForTurnIn: true }] });
  expect(steps.map(s => s.kind)).toEqual(["use", "turnin"]);
});
