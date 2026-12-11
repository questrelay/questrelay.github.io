import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Quest, Dungeon } from "./types";
import { PlannerQuestIndex } from "./plannerIndex";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { planRoute } from "./planner";

const data = new URL("../../public/data/forever/", import.meta.url);
const quests: Quest[] = JSON.parse(readFileSync(new URL("quests.json", data), "utf8"));
const byId = new Map(quests.map(q => [q.id, q]));
const dungeons: Dungeon[] = JSON.parse(readFileSync(new URL("dungeons.json", data), "utf8"));

it("looks up spell objectives in the spell catalog and keeps them independent of creature spawns", () => {
  const casts = byId.get(97979)!.objectives.filter(o => o.type === "spell");
  expect(casts.map(o => [o.name, o.locations])).toEqual([["Elune's Light", []], ["Shadowmeld", []]]);
});

it("routes each Warlock's Binding ritual to the summoning circle named by that quest", () => {
  for (const [ids, zone, x, y] of [
    [[1471, 1474, 65597], 1497, 86.62, 27.05],
    [[1504, 1513, 65604], 1637, 49.43, 50.04],
    [[1689, 1739, 65603], 1519, 39.09, 84.37],
    [[1795], 17, 62.61, 35.24],
  ] as const) {
    for (const id of ids) {
      expect(byId.get(id)?.objectives.find(o => o.type === "use" && o.actionTitle?.startsWith("Summon"))?.locations)
        .toEqual([expect.objectContaining({ zone, x, y })]);
    }
  }
});

it("keeps recorded Stormwind Keep coordinates when another map uses a different origin", () => {
  expect(byId.get(6182)?.start).toMatchObject({ name: "Highlord Bolvar Fordragon", x: 79.86, y: 38.37 });
  expect(byId.get(6182)?.start?.locations[0].z).toBe(123);
});

it("can deliver a Library Scrip supplied at pickup without inventing a collection stop", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    // The real library exchange has no XP. Give the isolated delivery a
    // leveling reward so this test exercises the scrip supplied by the giver.
    const pair = [data.questById.get(578)!, { ...data.questById.get(579)!, level: 35, xp: 80 }];
    const world = { ...data, quests: pair, questById: new Map(pair.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
    const guide = await planRoute(world, { character: { name: "Tester", race: 1, class: 1, source: "addon",
      level: 35, xp: 0, zone: 33, x: 27, y: 77, professions: [], questLog: [], questsDone: [616] },
      preferences: { ...defaultPreferences(35), targetLevel: 36, dungeons: [], mandatoryDungeons: [], reputationGoals: [] } });
    const gift = guide.steps.findIndex(s => s.kind === "accept" && s.questId === 578);
    expect(gift).toBeGreaterThanOrEqual(0);
    expect(guide.steps.findIndex(s => s.questId === 579 && s.kind === "turnin")).toBeGreaterThan(gift);
    expect(guide.steps.some(s => s.questId === 579 && s.kind === "collect")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("routes Ysida's turn-in and subsequent pickup inside Stratholme", () => {
  const entrance = dungeons.find(d => d.id === 2017)!.entrance;
  for (const contact of [byId.get(8945)?.end, byId.get(8946)?.start]) {
    expect(contact).toMatchObject({ name: "Ysida Harmon", area: 2017,
      locations: [expect.objectContaining({ ...entrance, area: 2017 })] });
  }
});

it("retains class-sorted dungeon quests with no outdoor contact", () => {
  const quest = byId.get(7463);
  expect(quest).toMatchObject({ name: "Arcane Refreshment", classes: 128, zone: 357,
    start: { id: 14368 }, end: { id: 14368 } });
  expect(dungeons.some(d => d.name === "Dire Maul" && d.quests.includes(7463))).toBe(true);
});

it("recognizes verified exploration coordinates for Frostmane Hold and the Dead Fields", () => {
  for (const [quest, zone, x, y] of [[287, 1, 21.2, 54], [437, 130, 45.91, 21.27]]) {
    expect(byId.get(quest)?.objectives.find(o => o.type === "trigger")?.locations)
      .toEqual([expect.objectContaining({ zone, x, y })]);
  }
});

it("honors excluded zones for objectives outside the quest's home zone and keeps alternative spawns", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const index = new PlannerQuestIndex(data, {
      character: { name: "Tester", source: "manual", race: 6, class: 3, level: 45, xp: 0, questsDone: [], questLog: [], professions: [] },
      preferences: { ...defaultPreferences(45), excludedZones: [36, 1638] },
    });
    // The Crown of Will is filed in Hillsbrad. Its Maulers only spawn in Alterac.
    expect(index.workObjectives(data.questById.get(518)!, 45, "group")).toBeNull();
    // Prairie Stalkers for Taming the Beast still have a Mulgore spawn.
    const taming = data.questById.get(6087)!;
    const rod = new Map([[taming.itemOnAccept!, 1]]);
    expect(index.workObjectives(taming, 45, "solo", undefined, rod)?.[0].locations.map(p => p.zone)).toEqual([215]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("retains recorded work when the quest log supplies text instead of objective IDs", () => {
  expect(byId.get(93035)?.objectives).toContainEqual(expect.objectContaining({
    type: "creature", target: 11561, amount: 6, name: "Undead Ravager",
  }));
  expect(byId.get(95818)?.objectives).toContainEqual(expect.objectContaining({
    type: "item", target: 3860, amount: 25, name: "Mithril Bar",
  }));
  expect(byId.get(95034)?.unresolvedRequirements).toBeUndefined(); // Speak with the turn-in NPC.
});

it("uses the Forever client's ordered objectives and absolute reputation thresholds", () => {
  expect(byId.get(93058)).toMatchObject({ repObjectives: [[92, 9000]],
    objectives: [expect.objectContaining({ type: "trigger", target: 254825, amount: 5,
      locations: [expect.objectContaining({ source: "quest-report", zone: 16651, x: 49, y: 29 })] })] });
  expect(byId.get(92893)).toMatchObject({ repObjectives: [[93, 9000]],
    objectives: [expect.objectContaining({ type: "creature", target: 253431, amount: 5 })] });
  expect(byId.get(93226)?.repObjectives).toEqual([[93, 0]]);
  expect(byId.get(93125)).toMatchObject({ repObjectives: [[92, 9000]], pickupWhileActive: 93122,
    objectives: [expect.objectContaining({ followNpc: true, locations: [], groupRecommended: true })] });
  expect(byId.get(93174)?.objectives.map(o => [o.type, o.target, o.locations[0]?.zone]))
    .toEqual([["talk", 256083, 16593], ["talk", 251684, 16593]]);
  const charges = byId.get(95165)!;
  expect(charges.itemOnAccept).toBe(268505);
  expect(charges.objectives.map(o => [o.i, o.target])).toEqual([[1, 629425], [2, 629426], [3, 629427], [4, 268505]]);
  expect(byId.get(94533)?.objectives[0].locations).toContainEqual(expect.objectContaining({ zone: 16591, sourceId: 255906 }));
});

it("routes three separate ship charges and the Illari confrontation through their real endpoints", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    for (const id of [95165, 79242]) {
      const quest = data.questById.get(id)!;
      const start = quest.start!;
      const level = Math.max(quest.level, 40);
      const character = { name: "Traveler", source: "addon" as const, race: 1, class: 1, level, xp: 0,
        zone: start.zone!, x: start.x!, y: start.y!, professions: [], questLog: [], questsDone: [...quest.preAll, ...quest.preAny] };
      const request = { character, preferences: { ...defaultPreferences(level), targetLevel: level + 1, dungeons: [],
        mandatoryDungeons: [], reputationGoals: [] } };
      const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
      const guide = await planRoute(world, request);
      const steps = guide.steps.filter(s => s.questId === id);
      if (id === 95165) {
        expect(steps.filter(s => s.kind === "use").map(s => s.title)).toEqual([
          "Plant the charge on the first ship", "Plant the charge on the second ship", "Plant the charge on the third ship",
        ]);
        expect(steps.some(s => s.kind === "collect")).toBe(false);
      } else {
        expect(steps.find(s => s.kind === "talk")?.detail).toContain("rowboat");
        expect(steps.find(s => s.kind === "collect")).toMatchObject({ title: "Recover Illari's Key from the Dropped Pouch", minCombatLevel: 38 });
        expect(steps.find(s => s.kind === "turnin")).toMatchObject({ zone: 45 });
        expect(quest.end).toMatchObject({ id: 418855, type: "object" });
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reserves separate bundles of mana for each outstanding pylon repair", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const q = data.questById.get(96018)!;
    const index = new PlannerQuestIndex(data, { character: { source: "addon", name: "Pylon", race: 1, class: 1,
      level: 45, xp: 0, professions: [], questLog: [], questsDone: [] }, preferences: defaultPreferences(45) });
    const work = index.workObjectives(q, 45, "solo", undefined, new Map([[255662, 1], [271882, 1], [255667, 6]]));
    expect(work?.map(o => [o.target, o.amount])).toEqual([[263435, 1], [255667, 2], [263436, 1]]);
    expect(work?.[1].locations[0]).toMatchObject({ zone: 16651, source: "interact", sourceId: 264149 });
    expect(data.questById.get(93045)).toMatchObject({ start: { id: 5397, zone: 405 }, end: { id: 253177, zone: 16651 } });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("collects the druid trial items before using the shrine for either faction", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    for (const [race, lake, sea, zones] of [[4, 29, 272, [148, 40]], [6, 28, 30, [17, 130]]] as const) {
      const character = { name: "Druid", source: "addon" as const, race, class: 11, level: 16, xp: 0, zone: 493,
        x: 36, y: 41, professions: [], questLog: [], questsDone: [] };
      const request = { character, preferences: { ...defaultPreferences(16), targetLevel: 17, reputationGoals: [] } };
      const index = new PlannerQuestIndex(data, request);
      const lakeWork = index.workObjectives(data.questById.get(lake)!, 16, "solo", undefined, new Map());
      expect(lakeWork?.map(o => o.target)).toEqual([15877, 15885]);
      expect(lakeWork?.[1].type).toBe("object");
      const q = data.questById.get(sea)!;
      const work = index.workObjectives(q, 16, "solo", undefined, new Map());
      expect(work?.map(o => o.target)).toEqual([15883, 15882, 15885]);
      expect(work?.map(o => [...new Set(o.locations.map(p => p.zone))])).toEqual([[zones[0]], [zones[1]], [493]]);
      const world = { ...data, quests: [q], questById: new Map([[sea, q]]), children: new Map(), dungeons: [], repeatables: [] };
      const guide = await planRoute(world, { ...request, character: { ...character, questsDone: [...q.preAny, ...q.preAll],
        bagItems: { 15883: 1, 15882: 1 }, zone: 33 } });
      expect(guide.steps.find(s => s.questId === sea && s.kind === "use")).toMatchObject({ zone: 493, x: 36, y: 41.42 });
      expect(guide.steps.some(s => s.questId === sea && s.kind === "collect")).toBe(false);
    }
  } finally { vi.unstubAllGlobals(); }
});

it("distinguishes trained fishers, an optional auction purchase and the Darkshore quest gates", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const settings = { ...defaultPreferences(23), professions: [356] };
    for (const [race, cls] of [[4, 11], [3, 3], [1, 1]]) {
      const character = { name: "Tester", race, class: cls, source: "addon" as const, level: 22, xp: 0,
        zone: 148, x: 35.71, y: 44.68, professions: [], questLog: [], questsDone: [1579] };
      const index = (skill: number, selected = true) => new PlannerQuestIndex(data, {
        character: { ...character, professions: skill ? [{ id: 356, name: "Fishing", skill, max: 75 }] : [] },
        preferences: { ...settings, professions: selected ? [356] : [] },
      });
      for (const [id, x, y] of [[1141, 35.71, 44.68], [1579, 35.71, 44.68], [1580, 50.7, 23.8]]) {
        const q = data.questById.get(id)!;
        expect(index(30).workObjectives(q, 22, "solo")?.[0].locations).toContainEqual({ source: "fishing", zone: 148, area: 148, x, y });
        for (const untrained of [index(0), index(30, false)]) {
          const work = untrained.workObjectives(q, 22, "solo");
          if (id === 1141) expect(work?.[0].locations).toEqual([]); // Tradeable grouper can be bought.
          else expect(work).toBeNull();
        }
      }
      const chain = [1579, 1580].map(id => data.questById.get(id)!);
      const chainWorld = { ...data, quests: chain, questById: new Map(chain.map(q => [q.id, q])), children: new Map(), dungeons: [], repeatables: [] };
      const chainRequest = (skill: number) => ({ preferences: { ...settings, targetLevel: 14 }, character: {
        ...character, level: 12, questsDone: [], professions: [{ id: 356, name: "Fishing", skill, max: 75 }],
      } });
      const novice = await planRoute(chainWorld, chainRequest(29));
      expect(novice.steps.some(s => s.questId === 1579 || s.questId === 1580)).toBe(false);
      const qualified = await planRoute(chainWorld, chainRequest(30));
      const turnIn = qualified.steps.findIndex(s => s.kind === "turnin" && s.questId === 1579);
      expect(turnIn).toBeGreaterThan(-1);
      expect(qualified.steps[turnIn].detail).toMatch(/upper floor of the Auberdine inn/i);
      expect(qualified.steps.findIndex(s => s.kind === "accept" && s.questId === 1580)).toBeGreaterThan(turnIn);
      expect(qualified.steps.find(s => s.kind === "collect" && s.questId === 1580)?.detail).toMatch(/fishing pole/i);

      const q = data.questById.get(1141)!;
      const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), children: new Map(), dungeons: [], repeatables: [] };
      const route = await planRoute(world, { character: { ...character, questLog: [{ questId: q.id, title: q.name }] },
        preferences: settings });
      expect(route.steps.some(s => s.questId === q.id && s.shoppingItem?.id === 12238)).toBe(true);
      const supplied = await planRoute(world, { character: { ...character, bagItems: { 12238: 6 },
        questLog: [{ questId: q.id, title: q.name }] }, preferences: settings });
      expect(supplied.steps.filter(s => s.questId === q.id).map(s => s.kind)).toEqual(["turnin"]);
      const trained = await planRoute(world, { character: { ...character, professions: [{ id: 356, name: "Fishing", skill: 1, max: 75 }],
        questLog: [{ questId: q.id, title: q.name }] }, preferences: settings });
      expect(trained.steps.find(s => s.questId === q.id && s.kind === "collect")?.detail).toMatch(/fishing pole/i);
    }
  } finally { vi.unstubAllGlobals(); }
});

it("uses fishing directions for Nat Pagle and Stonescale Eels, preserving skill and inventory alternatives", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const nat = data.questById.get(6607)!;
    for (const [race, cls] of [[4, 11], [6, 7]]) {
      const character = { name: "Angler", race, class: cls, source: "addon" as const,
        level: 45, xp: 0, zone: 15, professions: [{ id: 356, name: "Fishing", skill: 225, max: 225 }], questLog: [], questsDone: [] };
      const preferences = { ...defaultPreferences(46), professions: [356] };
      const world = { ...data, quests: [nat], questById: new Map([[6607, nat]]), children: new Map(), dungeons: [], repeatables: [] };
      const route = await planRoute(world, { character, preferences });
      const catches = route.steps.filter(s => s.questId === 6607 && s.kind === "collect");
      expect(catches).toHaveLength(4);
      expect(catches.map(s => s.zone).sort()).toEqual([357, 8, 405, 33].sort());
      expect(catches.every(s => /fishing pole/i.test(s.detail ?? ""))).toBe(true);
      expect(route.steps.some(s => s.kind === "turnin" && s.questId === 6607)).toBe(true);
    }
    expect(data.items[13422].sources.map(s => [s.type, s.id])).toEqual([["fishing", 180712]]);
    const writ = data.questById.get(9204)!;
    const req = { name: "Angler", race: 6, class: 7, source: "addon" as const,
      level: 60, xp: 0, zone: 33, questLog: [], questsDone: [] };
    for (const skill of [0, 129, 130, 205]) {
      const fishing = new PlannerQuestIndex(data, { character: { ...req, professions: [{ id: 356, name: "Fishing", skill, max: 300 }] },
        preferences: { ...defaultPreferences(60), professions: [356] } });
      const catches = fishing.workObjectives(writ, 60, "solo")?.find(o => o.target === 13422)?.locations ?? [];
      expect([...new Set(catches.map(p => p.zone))].sort()).toEqual((skill < 130 ? [] : skill < 205 ? [33] : [16, 33, 357, 440]).sort());
    }
    expect(data.items[1017].sources.some(s => s.id === 180685)).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});
