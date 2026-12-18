import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const imported = (data: object) => parseProfile(JSON.stringify({ name: "Tauren", race: 6, class: 1, level: 59, ...data }), world);

it("keeps both rings, gaps and instance-specific tooltip lines without changing the planner inventory", () => {
  const boots = { id: 9387, slot: 8, quality: 3, name: "Revelosh's Boots of the Beast", icon: 132589,
    lines: [{ text: "Feet", right: "Plate" }, { text: "+6 Strength" }], sellCopper: 8087 };
  const equipment = [boots, { slot: 11, id: 9 }, { slot: 12, id: 9 }];
  const attributes = { health: 5343, strength: 218 };
  const equippedGear = [9387, 9, 9];
  expect(imported({ equippedGear, equipment, attributes })).toMatchObject({ equippedGear, equipment, attributes });
  expect(imported({ equippedGear }).equipment).toBeUndefined();
  expect(imported({ equipment: [] }).equipment).toEqual([]);
});

it("drops invalid and duplicate slots, bad stats and malformed tooltip content from imported profiles", () => {
  const profile = imported({ attributes: { health: -4, agility: 21, strength: "bad", extra: 7 }, equipment: [
    null, { slot: 0, id: 2 }, { slot: 20, id: 2 }, { slot: 3, id: -1 }, { slot: 4, id: 42, quality: 12,
      name: {}, lines: [null, { text: {} }, { text: "Test", right: {}, tone: "bad" }] }, { slot: 4, id: 99 },
  ] });
  expect(profile.attributes).toEqual({ agility: 21 });
  expect(profile.equipment).toEqual([{ slot: 4, id: 42, lines: [{ text: "Test" }] }]);
  expect(profile.equippedGear).toBeUndefined();
});
