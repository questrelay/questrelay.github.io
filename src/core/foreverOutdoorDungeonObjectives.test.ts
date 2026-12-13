import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([
  [1951, 796, 1, 8, 40], [1956, 1337, 8, 8, 45],
  [4143, 1477, 1, 1, 55], [4146, 1477, 2, 1, 55],
  [8232, 1477, 3, 3, 55], [8236, 1477, 2, 4, 55], [8253, 1477, 1, 8, 55],
  [8257, 1477, 5, 5, 55], [8413, 1477, 2, 7, 55], [8418, 1477, 1, 2, 55],
  [8422, 1477, 2, 9, 55], [8425, 1477, 1, 1, 55], [9053, 1477, 4, 11, 55],
  [1701, 491, 1, 1, 32], [1838, 491, 2, 1, 32],
  [5305, 2017, 1, 1, 60], [5306, 1583, 2, 1, 60], [5307, 2017, 2, 1, 60], [6821, 1583, 1, 1, 60],
  [6822, 2717, 2, 1, 60], [6824, 2717, 1, 1, 60], [7581, 10027, 2, 9, 60], [7581, 2557, 1, 9, 60],
])("collects the bound instance objective for outdoor quest %i only with its dungeon selected", async (id, dungeonId, race, cls, level) => {
  const quest = data.questById.get(id)!;
  const dungeons = data.dungeons.map(d => ({ ...d, quests: d.quests.filter(q => q === id) }));
  const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const start = quest.start!;
  const character = { ...emptyCharacter(race, cls, level), zone: start.zone!, x: start.x!, y: start.y!,
    questsDone: [...quest.preAny, ...quest.preAll], knownSpells: [9787],
    professions: [{ id: 164, name: "Blacksmithing", skill: 300, max: 300 }] };
  const run = async (selected: number[], items: Record<number, number> = {}) => {
    const preferences = { ...defaultPreferences(Math.min(60, level + 1)), professions: [164], dungeons: selected, mandatoryDungeons: selected };
    const guide = await planRoute(world, { character: { ...character, bagItems: items }, preferences }, { background: true });
    return guide.steps.filter(s => s.questId === id || s.questRewards?.some(r => r.id === id));
  };
  const steps = await run([dungeonId]);
  expect(steps[0]).toMatchObject({ kind: "accept", zone: start.zone });
  const wing = dungeonId === 796 ? 189303 : dungeonId === 2557 ? 10027 : dungeonId;
  expect(steps.find(s => s.kind === "dungeon")?.dungeonId).toBe(wing);
  if (id === 1838) expect(steps.some(s => s.shoppingItem?.id === 3575)).toBe(true);
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", zone: quest.end!.zone });
  expect((await run([])).some(s => s.kind === "turnin")).toBe(false);
  if (quest.objectives.every(o => o.type === "item") && level < 60) {
    const items = Object.fromEntries(quest.objectives.map(o => [o.target!, o.amount]));
    expect((await run([], items)).map(s => s.kind)).toEqual(["accept", "turnin"]);
  }
});

it("needs the supplied Divination Scryer for Darkreaver when the head is still outstanding", async () => {
  const quest = data.questById.get(8258)!;
  const d = data.dungeonById.get(2057)!;
  const dungeon = { ...d, quests: d.quests.filter(id => id === quest.id) };
  const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [dungeon],
    dungeonById: new Map([[dungeon.id, dungeon]]), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 7, 60), zone: 1637, x: 38, y: 36, questsDone: [7667] };
  const preferences = { ...defaultPreferences(60), dungeons: [2057], mandatoryDungeons: [2057] };
  for (const [accepted, item, turnIn] of [[false, 0, true], [true, 0, false], [true, 18746, true], [true, 18880, true]] as const) {
    const guide = await planRoute(world, { preferences, character: { ...character,
      questLog: accepted ? [{ questId: quest.id, title: quest.name }] : [], bagItems: item ? { [item]: 1 } : {} } });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === quest.id)).toBe(turnIn);
    if (turnIn && item !== 18880) expect(guide.steps.find(s => s.kind === "dungeon")?.detail).toMatch(/Use the Divination Scryer.*Great Ossuary/);
  }
});
