import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { isKillObjective } from "./combat";
import { loadDataset } from "./data";
import { objectiveMarkerItemDrops, objectiveMarkerTargets } from "./objectiveMarkerTargets";
import type { Dataset, ItemSource } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("exports a creature ID for every kill objective in the quest catalog", () => {
  const rows = objectiveMarkerTargets(world);
  for (const quest of world.quests) {
    for (const objective of quest.objectives.filter(isKillObjective)) {
      const key = `${quest.id} / ${quest.name} / ${objective.i}`;
      expect(objective.target, key).toBeGreaterThan(0);
      expect(rows[quest.id]?.[objective.i], key).toMatchObject({ kill: objective.target, name: objective.name });
    }
  }
});

it("marks Wastewander kills and verified pouch drops while excluding corrected conversations and item actions", () => {
  const rows = objectiveMarkerTargets(world);
  expect(rows[1690]).toEqual({ 1: { name: "Wastewander Bandit", kill: 5618 }, 2: { name: "Wastewander Thief", kill: 5616 } });
  expect(rows[379][1]).toMatchObject({ dropsByZone: { 440: expect.arrayContaining([5618, 5616]) } });
  expect(world.questById.get(3441)?.objectives[0]).toMatchObject({ type: "talk", name: "Velarok Windblade" });
  expect(rows[3441]?.[1]).toBeUndefined();
  expect(rows[5441]?.[1]).toBeUndefined(); // Use the Foreman's Blackjack on a Lazy Peon.
  expect(rows[714]?.[1]).toBeUndefined(); // Gyrochronatom is procured as a trade craft.
  expect(rows[95122][1]).toMatchObject({ name: "Eastsea Raider", text: "Eastsea Raider x 8" });
  expect(rows[8306][1]).toMatchObject({ name: "Mistress Natalia Mar'alith", text: "The Fate of Mistress Natalia Mar'alith" });
});

it("keeps unverified, skinned, purchased, pickpocketed and wrong-zone loot out of kill markers", () => {
  const pouch = world.questById.get(379)!;
  const target = world.questById.get(1690)!;
  const camp = { zone: 440, x: 63, y: 30 };
  const objective = { ...pouch.objectives[0], locations: [{ ...camp, source: "npc", sourceId: 5618, documentedLoot: true }] };
  const testDrops = (source: ItemSource) => objectiveMarkerTargets({
    quests: [target, { ...pouch, objectives: [objective] }],
    items: { 8483: { ...world.items[8483], sources: [source] } },
  })[379][1];
  const thief = { id: 5616, type: "npc", chance: 0, locations: [camp] };
  for (const changes of [{}, { chance: 1, skinningSkill: 1 }, { type: "vendor", chance: 1 },
    { type: "pickpocket", chance: 1 }, { chance: 1, locations: [{ ...camp, zone: 45 }] }]) {
    const source = { ...thief, ...changes };
    expect(testDrops(source)).toMatchObject({ dropsByZone: { 440: [5618] } });
    const item = { ...world.items[8483], sources: [source] };
    if (!changes.locations) {
      expect(objectiveMarkerItemDrops({ 8483: item })[8483]).toBeUndefined();
    }
  }
  expect(testDrops({ ...thief, observedLoot: true })).toMatchObject({ dropsByZone: { 440: [5616, 5618] } });
});

it("identifies ordinary loot named by a guide even when that mob has no kill objective", () => {
  const rows = objectiveMarkerTargets(world);
  const drops = objectiveMarkerItemDrops(world.items);
  expect(rows[680][1]).toMatchObject({ item: 4551, dropsByZone: { 45: [2773] } }); // Or'Kalar's Head
  const feathers = rows[7842][1];
  expect(feathers).toMatchObject({ item: 4589, dropsByZone: { 47: expect.arrayContaining([2658, 2659]), 267: [2474] } });
  if ("dropsByZone" in feathers) expect(feathers.dropsByZone[47]).not.toContain(2474);
  expect(rows[2862][1]).toMatchObject({ item: 9237 });
  expect(drops[9237]).toEqual(expect.arrayContaining([5258, 5254, 5255])); // Woodpaw
  expect(rows[8365][1]).toMatchObject({ item: 20519 });
  expect(drops[20519]).toEqual(expect.arrayContaining([7856, 7855])); // Southsea pirates
  expect(drops[14047]).toEqual(expect.arrayContaining([4472, 1802, 1804, 7939])); // Runecloth
  expect(drops[9530]).toEqual(expect.arrayContaining([5362, 5363, 5364, 5366])); // Horn of Hatetalon
  expect(drops[3829]).toBeUndefined(); // Frost Oil
});
