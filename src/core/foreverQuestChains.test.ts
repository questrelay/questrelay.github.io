import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { hasClass, hasRace, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { mandatoryQuestHistory } from "./questInventory";
import { prerequisiteTurnInsMet } from "./questOfferRelations";
import type { Dataset } from "./types";

const chain = [1389, 93464, 93465, 93678, 93679, 93684, 93685, 93686];
let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(ids: number[], questsDone: number[], zone = 4) {
  const quests = world.quests.filter(q => ids.includes(q.id));
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(6, 1, 55), questsDone, zone,
    x: zone === 4 ? 51.98 : 25.98, y: zone === 4 ? 35.65 : 31.4,
    bagItems: { 8244: 1, 10593: 1 } };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(56) });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId);
}

it("requires the previous turn-in at each stage from Magtoor to Kum'isha", () => {
  for (const [i, id] of chain.entries()) {
    const quest = world.questById.get(id)!;
    expect(quest, String(id)).toBeDefined();
    expect(quest.start, String(id)).toBeTruthy();
    expect(quest.end, String(id)).toBeTruthy();
    if (i) expect(prerequisiteTurnInsMet(quest, new Set(chain.slice(0, i - 1))), quest.name).toBe(false);
    expect(prerequisiteTurnInsMet(quest, new Set(chain.slice(0, i))), quest.name).toBe(true);
  }
  expect(world.questById.get(93678)).toMatchObject({ itemOnAccept: 260518, requiredParcel: 260518 });
  expect(world.questById.get(93465)?.objectives[0].instruction).toContain("Burning Keystone");
  expect(world.questById.get(93685)).toMatchObject({ rewardItems: [], rewardMoney: 29965 });
  expect(world.questById.get(93686)?.rewardItems).toContainEqual({ id: 10752, count: 1, choice: false });
});

it("keeps the independent fragment quest open without offering either version of the sphere quests", async () => {
  const steps = await route([2521, 2522, 93685, 93686, 3501], []);
  expect(steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([3501]);
  expect(world.questById.has(2521) || world.questById.has(2522)).toBe(false);
});

it("routes the vision and The Found One before offering the Forever sphere quest", async () => {
  const steps = await route(chain.slice(4, 7), chain.slice(0, 4), 8);
  expect(steps.filter(s => s.kind === "accept" || s.kind === "turnin").map(s => [s.kind, s.questId, s.npcId])).toEqual([
    ["accept", 93679, 1776], ["turnin", 93679, 1776],
    ["accept", 93684, 1776], ["turnin", 93684, 7363],
    ["accept", 93685, 7363], ["turnin", 93685, 7363],
  ]);
  expect(steps.find(s => s.kind === "explore")).toMatchObject({ zone: 8, x: 24.69, y: 31.48, title: expect.stringMatching(/Onku/) });
});

it("accepts either faction's delivery to Friz, then requires each leg of the smuggling chain", () => {
  const paradise = world.questById.get(95288)!;
  expect(prerequisiteTurnInsMet(paradise, new Set())).toBe(false);
  for (const id of [93976, 94928]) expect(prerequisiteTurnInsMet(paradise, new Set([id]))).toBe(true);
  expect(world.questById.get(93976)).toMatchObject({ preAll: [93788], requiredParcel: 263973 });
  expect(world.questById.get(95293)).toMatchObject({ preAll: [95288], requiredParcel: 268824, end: { id: 260390 } });
  expect(world.questById.get(95296)).toMatchObject({ preAll: [95294], requiredParcel: 268811, rewardMoney: -1000 });
  for (const [child, parent] of [[95122, 95119], [95261, 95260], [95294, 95293], [95295, 95294],
    [95322, 95295], [95325, 95322], [95326, 95325], [95383, 95296], [95312, 95383]]) {
    expect(world.questById.get(child)?.preAll, String(child)).toEqual([parent]);
    expect(world.questById.get(parent)?.end, String(parent)).toBeTruthy();
  }
});

it("requires both branches at a convergence and restores missing quest contacts and objectives", () => {
  for (const [id, first, second] of [[545, 544, 93680], [94727, 94672, 94680], [95427, 95601, 95602],
    [95776, 95770, 95773], [97332, 97328, 97331]]) {
    const q = world.questById.get(id)!;
    expect(prerequisiteTurnInsMet(q, new Set([first])), q.name).toBe(false);
    expect(prerequisiteTurnInsMet(q, new Set([second])), q.name).toBe(false);
    expect(prerequisiteTurnInsMet(q, new Set([first, second])), q.name).toBe(true);
  }
  expect(world.questById.get(93016)?.objectives[0]).toMatchObject({ type: "talk", target: 253471 });
  expect(world.questById.get(93341)?.objectives[0]).toMatchObject({ type: "trigger", locations: [{ zone: 16651 }] });
  expect(world.questById.get(94615)?.objectives[0].locations[0]).toMatchObject({ source: "object", sourceId: 625779 });
});

it("requires every turn-in for the Wetlands, Riverglades and Drowned City follow-ups", () => {
  for (const [id, ...parents] of [[98230, 474, 98223], [98291, 98245, 98246], [96125, 94924, 94925],
    [95066, 95064, 95426], [95562, 95642, 95643], [95775, 629, 95770], [95787, 205, 95786], [95788, 205, 95786]]) {
    const q = world.questById.get(id)!;
    for (const parent of parents) {
      expect(prerequisiteTurnInsMet(q, new Set(parents.filter(p => p !== parent))), `${id} without ${parent}`).toBe(false);
    }
    expect(prerequisiteTurnInsMet(q, new Set(parents)), q.name).toBe(true);
  }
});

it("places the optional campfire after its supplies without making it a step toward the sleeping bag", () => {
  const fire = world.questById.get(80001)!;
  expect(prerequisiteTurnInsMet(fire, new Set())).toBe(false);
  expect(prerequisiteTurnInsMet(fire, new Set([79192]))).toBe(true);
  expect(prerequisiteTurnInsMet(world.questById.get(79980)!, new Set([79192]))).toBe(true);
  for (const id of [4470, 4471]) {
    expect(world.questById.get(79192)?.rewardItems).toContainEqual({ id, count: 1, choice: false });
  }
});

it("waits for the precautionary turn-ins and keeps them accessible to every eligible character", () => {
  for (const [id, previous] of [[92754, 1369], [94495, 94494], [94616, 94501], [95184, 95156],
    [95329, 94877], [96009, 95943], [96015, 94886], [96081, 94877], [97225, 805],
    [98013, 950], [98223, 98221], [98407, 244]]) {
    const q = world.questById.get(id)!;
    const parent = world.questById.get(previous)!;
    expect(parent?.start, String(previous)).toBeTruthy();
    expect(parent?.end, String(previous)).toBeTruthy();
    expect(prerequisiteTurnInsMet(q, new Set()), q.name).toBe(false);
    expect(prerequisiteTurnInsMet(q, new Set([previous])), q.name).toBe(true);
    for (const race of world.meta.races) {
      for (const cls of race.classes) {
        if (hasRace(q, race.id) && hasClass(q, cls)) {
          expect(hasRace(parent, race.id) && hasClass(parent, cls), `${q.name}, ${race.name}, ${cls}`).toBe(true);
        }
      }
    }
  }
  expect(world.questById.get(92754)?.repObjectives).toContainEqual([93, 3000]);
});

it("collects the foreman's crate and returns it before sending the player for timber", async () => {
  const quests = [95943, 96009].map(id => world.questById.get(id)!);
  expect(quests[0]?.objectives[0]).toMatchObject({ target: 271620, amount: 1,
    locations: [expect.objectContaining({ zone: 16591, source: "object", sourceId: 645449 })] });
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(1, 1, 38), zone: 16591, x: 63.37, y: 80.55 };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(39) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  expect(steps.filter(s => s.questId && ["accept", "collect", "turnin"].includes(s.kind))
    .map(s => [s.kind, s.questId])).toEqual([
      ["accept", 95943], ["collect", 95943], ["turnin", 95943],
      ["accept", 96009], ["collect", 96009], ["turnin", 96009],
    ]);
});

it("can route the missing intermediate quests and follows their actual quest-log actions", () => {
  for (const id of [92345, 92346, 94891, 94924, 95064, 95642, 96083]) {
    const q = world.questById.get(id)!;
    expect(q, String(id)).toBeDefined();
    expect(q.start?.locations.length, q.name).toBeGreaterThan(0);
    expect(q.end?.locations.length, q.name).toBeGreaterThan(0);
    expect(q.unresolvedRequirements, q.name).toBeUndefined();
    for (const objective of q.objectives) expect(objective.locations.length, q.name).toBeGreaterThan(0);
  }
  expect(world.questById.get(94891)).toMatchObject({ preAll: [94890], itemOnAccept: 265837, requiredParcel: 265837 });
  expect(world.questById.get(95642)).toMatchObject({ itemOnAccept: 269990,
    objectives: [{ type: "use", amount: 25, actionItems: [269990] }] });
  for (const id of [95601, 95642, 95643]) {
    const ritualist = world.questById.get(id)?.objectives.find(o => o.target === 262169);
    expect(ritualist?.locations[0], String(id)).toMatchObject({ zone: 16591, sourceId: 262169 });
  }
  expect(world.questById.get(94924)?.objectives[0]).toMatchObject({ type: "creature", target: 259052, amount: 12 });
  expect(world.questById.get(95064)?.objectives[0]).toMatchObject({ type: "creature", target: 256749, amount: 12 });
  for (const path of [[96084, 96083, 96082, 96081], [94982, 94891, 94890], [79242, 79236, 79235],
    [96786, 96785, 96784, 96783, 6681], [95615, 95613, 95603], [95988, 95961, 95913, 95561, 94877]]) {
    const history = mandatoryQuestHistory(world, [path[0]]);
    for (const id of path) expect(history.has(id), `${path[0]} requires ${id}`).toBe(true);
  }
});

it("accepts individual class, faction and level variants without requiring every version", () => {
  for (const [id, ...options] of [[6501, 6403, 99435], [8922, 8905, 84147, 97447], [8923, 8920, 84162, 97411],
    [8929, 8926, 84163, 97448], [8930, 8927, 84171, 97412], [8960, 8951, 84179, 97449], [9032, 9016, 84187, 97413],
    [92811, 93226, 94872], [92812, 93227, 94873], [98888, 98887, 98893], [98896, 98895, 98901]]) {
    const q = world.questById.get(id)!;
    expect(prerequisiteTurnInsMet(q, new Set()), q.name).toBe(false);
    for (const parent of options) expect(prerequisiteTurnInsMet(q, new Set([parent])), `${id} after ${parent}`).toBe(true);
  }
  for (const [id, right, wrong] of [[92343, 92346, 92345], [92344, 92345, 92346], [92459, 92458, 96984],
    [79442, 79366, 96135], [1517, 1516, 94373], [98362, 98739, 98731], [8960, 84179, 84187], [9032, 84187, 84179]]) {
    const q = world.questById.get(id)!;
    expect(prerequisiteTurnInsMet(q, new Set([right])), q.name).toBe(true);
    expect(prerequisiteTurnInsMet(q, new Set([wrong])), q.name).toBe(false);
  }
});
