import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { killStandings } from "./reputationSources";
import { reputationAdvice } from "./reputationAdvice";
import { decodeGuide, encodeGuideText, guideToLua } from "./addon";
import { PlannerQuestIndex } from "./plannerIndex";
import { validateRoute } from "./routeValidation";
import type { Dataset } from "./types";

const magram = [4638, 4639, 4640, 4641, 4642, 4644, 4645];
const furbolgs = [7153, 7154, 7155, 7438, 7439, 7440];
let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("keeps the two signed centaur slots independent at their Classic standing boundaries", () => {
  for (const id of magram) {
    const mob = world.mobReputation.find(row => row.creatureId === id)!;
    expect(mob, String(id)).toBeDefined();
    expect(mob.spawnPoints).toHaveLength(id === 4642 ? 8 : 0);
    expect(mob.spawnPoints?.every(p => p.zone === 405)).toBe(true);
    expect(killStandings(mob, new Map([[92, 8990], [93, 1500]]), 36)).toEqual(new Map([[92, 9010], [93, 1400]]));
    expect(killStandings(mob, new Map([[92, 9010], [93, 1500]]), 36)).toEqual(new Map([[93, 1400]]));
    expect(killStandings(mob, new Map([[92, 8500], [93, 10000]]), 36)).toEqual(new Map([[92, 8520]]));
  }
});

it("credits each confirmed furbolg but counts only independently matched populations for a repeated farm", () => {
  for (const id of furbolgs) {
    const mob = world.mobReputation.find(row => row.creatureId === id)!;
    expect(mob, String(id)).toBeDefined();
    expect(mob.spawnPoints).toHaveLength(({ 7153: 12, 7154: 6, 7155: 5, 7438: 1, 7439: 0, 7440: 7 } as Record<number, number>)[id]);
    expect(killStandings(mob, new Map([[576, 20999]]), 57)).toEqual(new Map([[576, 21004]]));
    expect(killStandings(mob, new Map([[576, 21004]]), 57).size).toBe(0);
  }
  for (const id of [5601, 10916, 14372, 252063]) expect(world.mobReputation.find(mob => mob.creatureId === id)?.outdoor).toBeFalsy();
});

function standing(id: number, value: number, atWar = false) {
  return { id, value, atWar, name: "Standing", standing: value < 0 ? 2 : value < 3000 ? 4 : 5, min: -42000, max: 42999 };
}

async function route(race: number, source: number[], goals: number[], standings: ReturnType<typeof standing>[]) {
  const mobs = world.mobReputation.filter(mob => source.includes(mob.creatureId));
  const location = world.npcs[source[0]].locations[0];
  const data = { ...world, quests: [], questById: new Map(), children: new Map(), mobReputation: mobs, repeatables: [], dungeons: [] };
  return planRoute(data, { character: { ...emptyCharacter(race, 1, 60), source: "addon", zone: location.zone,
    x: location.x, y: location.y, reputations: standings }, preferences: { ...defaultPreferences(60),
      reputationGoals: goals.map(factionId => ({ factionId, target: "friendly" as const })) } });
}

it.each([[1, 7438], [6, 7153]])("routes race %i to a measured Timbermaw source and stops at the selected standing", async (race, id) => {
  const guide = await route(race, [id], [576], [standing(576, 2995)]);
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  expect(guide.steps.find(s => s.reputationFarm)).toMatchObject({ npcId: id, zone: world.npcs[id].zone, reputationTarget: { faction: 576, points: 3000 } });
});

it("only farms for the first of the mutually exclusive clan goals the player selected", async () => {
  const rep = [standing(92, 2988), standing(93, 3150, true)];
  const magramFirst = await route(6, magram, [93, 92], rep);
  expect(magramFirst.summary.reputations.map(r => [r.factionId, r.earned])).toEqual([[93, 3150]]);
  expect(magramFirst.steps.some(s => s.reputationFarm)).toBe(false);
  const gelkisFirst = await route(6, magram, [92, 93], rep);
  expect(gelkisFirst.summary.reputations.map(r => [r.factionId, r.earned])).toEqual([[92, 3000]]);
  expect(gelkisFirst.steps.find(s => s.reputationFarm)?.detail).toMatch(/Magram Clan Centaur [−-]300 rep/);
});

it("uses the recorded Magram owner and respects a synced character at peace", async () => {
  const yes = await route(1, magram, [92], [standing(92, 2988), standing(93, 1200, true)]);
  expect(yes.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  expect(yes.steps.find(s => s.reputationFarm)?.detail).toContain("Magram Clan Centaur");
  const peace = await route(1, magram, [92], [standing(92, 2988), standing(93, 1200)]);
  expect(peace.summary.reputations[0]).toMatchObject({ earned: 2988, reached: false });
});

it("credits the eighteen required kills of Timbermaw Ally separately from the quest hand-in", async () => {
  const quest = world.questById.get(8460)!;
  const loc = quest.end!.locations[0];
  const guide = await planRoute(world, { character: { ...emptyCharacter(4, 1, 50), xp: world.meta.xpTable[50] - 1,
    zone: loc.zone, x: loc.x, y: loc.y, questLog: [{ questId: quest.id, title: quest.name,
      objectives: quest.objectives.map(o => ({ text: `${o.name} slain: 0/6`, done: false })) }], reputations: [standing(576, 2760)] },
    preferences: { ...defaultPreferences(51), excludedZones: world.zones.filter(z => z.id !== loc.zone).map(z => z.id), reputationGoals: [{ factionId: 576, target: "friendly" }] } });
  const goal = guide.summary.reputations[0];
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 8460)).toBe(true);
  expect(goal).toMatchObject({ earned: 3000, reached: true });
  expect(goal.sources?.filter(s => s.key.startsWith("kill/")).map(s => s.points)).toEqual([30, 30, 30]);
  expect(goal.sources?.find(s => s.key === "quest/8460")?.points).toBe(150);
  expect(guide.steps.some(s => s.reputationFarm)).toBe(false);
});

it("shows advice for every catalog faction and excludes the disabled Twilight Text repeat", () => {
  for (const f of world.factions) expect(reputationAdvice(f.id), f.name).toBeTruthy();
  expect(world.questById.has(8318)).toBe(true);
  expect(world.questById.has(8319)).toBe(false);
});

it.each([
  [2740, 1, "Archmage Celindra", "Arcane Censer"],
  [2787, 6, "Nuara Tremorhoof", "Elemental Attractor"],
] as const)("shows the level 48 mote requirements and stops recommending repeats at Honored for %i", async (factionId, race, npc, item) => {
  const before = reputationAdvice(factionId, 8999)!;
  for (const text of [npc, item, "level 48", "10 motes", "500", "5 for 150", "Honored"]) expect(before).toContain(text);
  expect(before).not.toContain("City of Dalaran");
  const character = { ...emptyCharacter(race, 1, 60), source: "addon" as const,
    reputations: [{ ...standing(factionId, 9000), standing: 6, min: 9000, max: 21000 }] };
  const preferences = { ...defaultPreferences(60), reputationGoals: [{ factionId, target: "exalted" as const }] };
  const guide = await planRoute(world, { character, preferences });
  const steps = decodeGuide(encodeGuideText(guide)).steps;
  expect(steps.some(s => s.detail?.includes("More Unstable Magic stops at Honored"))).toBe(true);
  expect(steps.some(s => s.detail?.includes("5 for 150"))).toBe(false);
  expect(guide.summary.reputations[0].reached).toBe(false);
});

it("distinguishes the City of Dalaran kill limit from the mote turn-in limit", () => {
  expect(reputationAdvice(2740, 8998)).toContain("City of Dalaran");
  expect(reputationAdvice(2740, 8999)).not.toContain("City of Dalaran");
  expect(reputationAdvice(2787, 0)).not.toContain("City of Dalaran");
});

it("revisits Timbermaw offers at Neutral and Friendly and finishes Exalted after ordinary kills stop", async () => {
  const character = { ...emptyCharacter(6, 1, 60), source: "addon" as const, zone: 361, x: 50.9, y: 85.1,
    reputations: [standing(576, -3500)], moneyCopper: 2000000, bagItems: {} };
  const preferences = { ...defaultPreferences(60), dungeons: [16554],
    reputationGoals: [{ factionId: 576, target: "exalted" as const }] };
  const guide = await planRoute(world, { character, preferences });
  const result = guide.summary.reputations[0];
  expect(result).toMatchObject({ earned: 42000, reached: true });
  expect(result.sources?.find(s => s.key === "dungeon/16554")?.points).toBeGreaterThan(0);
  const steps = decodeGuide(encodeGuideText(guide)).steps;
  const gate = (points: number) => steps.findIndex(s => s.reputationTarget?.points === points);
  expect(gate(0)).toBeGreaterThan(-1);
  for (const id of [8470, 8471, 92066])
    expect(steps.findIndex(s => s.kind === "accept" && s.questId === id)).toBeGreaterThan(gate(0));
  const pickup = (id: number) => steps.findIndex(s => s.kind === "accept" && s.questId === id);
  const handIn = (id: number) => steps.findIndex(s => s.kind === "turnin" && s.questId === id);
  expect(pickup(86752)).toBeGreaterThan(gate(0));
  for (const id of [86777, 86792, 86796]) {
    expect(handIn(id)).toBeGreaterThan(pickup(86752));
    expect(pickup(86797)).toBeGreaterThan(handIn(id));
  }
  expect(handIn(86814)).toBeGreaterThan(pickup(86797));
  expect(pickup(92065)).toBeGreaterThan(handIn(86814));
  expect(gate(3000)).toBeGreaterThan(gate(0));
  expect(steps.findIndex(s => s.kind === "accept" && s.questId === 6031)).toBeGreaterThan(gate(3000));
  expect(gate(21000)).toBeGreaterThan(gate(3000));
  expect(steps.slice(gate(21000)).some(s => s.deliveryCount && s.deliveryCount > 1 &&
    [8466, 8467, 8469].includes(s.questId!))).toBe(true);
  expect(validateRoute(world, character, new PlannerQuestIndex(world, { character, preferences }), guide.steps, new Map())).toBeUndefined();
  expect(guideToLua([guide], guide.id)).toContain("reputationTarget={faction=576");
});

async function dungeonFarm(id: number, start: number, selected = true, excludedZones: number[] = [],
  questIds: number[] = [], questsDone: number[] = [], level = 60, mandatory = false) {
  const dungeon = { ...world.dungeonById.get(id)!, quests: questIds };
  const quests = questIds.map(q => world.questById.get(q)!);
  const data = { ...world, dungeons: [dungeon], dungeonById: new Map([[id, dungeon]]), quests,
    questById: new Map(quests.map(q => [q.id, q])), children: new Map(), mobReputation: [], repeatables: [] };
  const factionId = id === 16554 ? 576 : 529;
  const character = { ...emptyCharacter(6, 1, level), source: "addon" as const, questsDone,
    zone: dungeon.entrance.zone!, x: dungeon.entrance.x!, y: dungeon.entrance.y!, reputations: [standing(factionId, start)] };
  return planRoute(data, { character, preferences: { ...defaultPreferences(level), dungeons: selected ? [id] : [],
    mandatoryDungeons: mandatory ? [id] : [], excludedZones, reputationGoals: [{ factionId, target: "exalted" }] } });
}

it("caps Blackmaw boss kills at Friendly and counts a required clear only once", async () => {
  const guide = await dungeonFarm(16554, 1600, true, [], [], [], 60, true);
  expect(guide.summary.dungeons).toBe(2);
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: false });
  expect(guide.summary.reputations[0].sources).toContainEqual(expect.objectContaining({ key: "dungeon/16554", points: 1400 }));
  expect(guide.steps.filter(s => s.kind === "dungeon")).toHaveLength(1);
  expect(guide.steps.find(s => s.reputationFarm)).toMatchObject({ dungeonId: 16554, reputationFarm: { gain: 700 } });
  for (const route of [await dungeonFarm(16554, 3000), await dungeonFarm(16554, 0, false),
    await dungeonFarm(16554, 0, true, [16]), await dungeonFarm(16554, 0, true, [], [], [], 50)])
    expect(route.summary.dungeons).toBe(0);
});

it("pays the two Neutral Blackmaw quests above the boss cap and checks the counter-offensive", async () => {
  for (const done of [[], [86814]]) {
    const guide = await dungeonFarm(16554, 3000, true, [], [92065, 92066], done);
    expect(guide.summary.reputations[0].earned).toBe(done.length ? 3300 : 3150);
    expect(guide.summary.dungeons).toBe(1);
    expect(guide.steps.some(s => s.questId === 92065)).toBe(Boolean(done.length));
  }
});

it("credits only the reputation needed before a mid-run unlock", async () => {
  const guide = await dungeonFarm(16554, -250, true, [], [92066]);
  const first = guide.steps.find(s => s.reputationFarm);
  expect(first).toMatchObject({ dungeonId: 16554, reputationTarget: { points: 0 }, reputationFarm: { gain: 250 } });
  expect(guide.steps.findIndex(s => s.kind === "accept" && s.questId === 92066)).toBeGreaterThan(guide.steps.indexOf(first!));
});

it.each([[2017, 125], [2057, 225]])("can finish Argent Dawn via selected dungeon %i with no remaining quests", async (id, perRun) => {
  const guide = await dungeonFarm(id, 42000 - 2 * perRun);
  expect(guide.summary.dungeons).toBe(2);
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 42000, reached: true });
  expect(guide.steps.find(s => s.reputationFarm)).toMatchObject({ dungeonId: id, reputationTarget: { points: 42000 } });
});

it("rechecks Rivern's second quest at 1,500 and prices full Wintersaber trips", async () => {
  const character = { ...emptyCharacter(4, 1, 60), source: "addon" as const, zone: 618, x: 49.9, y: 9.8,
    bagItems: {}, reputations: [standing(589, 1300)] };
  const preferences = { ...defaultPreferences(60), reputationGoals: [{ factionId: 589, target: "friendly" as const }] };
  const guide = await planRoute(world, { character, preferences });
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  const first = guide.steps.findIndex(s => s.reputationTarget?.points === 1500);
  expect(first).toBeGreaterThan(-1);
  expect(guide.steps[first]).toMatchObject({ questId: 4970, deliveryCount: 3 });
  expect(guide.steps.findIndex(s => s.kind === "accept" && s.questId === 5201)).toBeGreaterThan(first);
  expect(guide.steps.find(s => s.reputationTarget?.points === 3000)).toMatchObject({ questId: 5201, deliveryCount: 29 });
  expect(validateRoute(world, character, new PlannerQuestIndex(world, { character, preferences }), guide.steps, new Map())).toBeUndefined();
  const blocked = await planRoute(world, { character, preferences: { ...preferences, excludedZones: [618] } });
  expect(blocked.summary.reputations[0].earned).toBe(1300);
});
