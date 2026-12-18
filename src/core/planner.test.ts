import { describe, expect, it, vi } from "vitest";
import { deflateSync, strToU8 } from "fflate";
import { betterRoute, createRoutePlanner, RouteSearch, planRoute, optimizeRoute, scoreRoute } from "./planner";
import { optimizeRouteParallel } from "./parallel";
import { editQuestBlock, prepareStructuralEdits } from "./routeEditing";
import { decodeForPrint, decodeGuide, encodeForPrint, encodeGuide, encodeGuideText, guideFromFile, guideToFile, guideToLua, parseProfile, parseProfileExport, readAddonRoute } from "./addon";
import { comparisonInputDifferences } from "./guideComparison";
import { applyProfile, createProgress, filterExclusiveGoals } from "./guide";
import { located, mobXp, questXpFactor, defaultDungeons, factionAvailable, zoneDistance } from "./data";
import { applyCommonQuestOverrides, QUEST_OVERRIDES } from "./foreverData";
import { combineAuctionTrips } from "./shoppingTrips";
import { prerequisiteOrders } from "./reputationPrerequisites";
import type { CharacterProfile, Dataset, DatasetMeta, Dungeon, EntityRef, FactionInfo, FlightLink, FlightPoint, Guide, Location, PlanPreferences, Quest, Zone } from "./types";

const npc = (id: number, zone: number, x: number, y: number, name: string): EntityRef => ({
  type: "npc",
  id,
  name,
  zone,
  x,
  y,
  locations: [{ zone, x, y }],
});

function quest(partial: Partial<Quest> & Pick<Quest, "id" | "name" | "level" | "zone">): Quest {
  return {
    minLevel: 1,
    maxLevel: null,
    races: 0,
    classes: 0,
    area: partial.zone,
    xp: 100,
    flags: 0,
    objectives: [],
    start: npc(partial.zone * 10 + partial.id, partial.zone, 50, 50, "Giver"),
    end: npc(partial.zone * 10 + partial.id, partial.zone, 50, 50, "Giver"),
    preAll: [],
    preAny: [],
    exclusive: [],
    inGroup: [],
    breadcrumb: [],
    classReqs: [],
    requiredSkill: null,
    requiredSkillValue: null,
    requiredSpell: null,
    timeLimit: null,
    rewardSpell: null,
    rewardMoney: 0,
    rewardItems: [],
    sourceItem: null,
    objectivesText: null,
    reputationRewards: [],
    ...partial,
  };
}

function dataset(): Dataset {
  const zone = (id: number, name: string): Zone => ({
    id,
    name,
    internal: name.replace(/\s+/g, ""),
    continent: 0,
    parent: 0,
    levelMin: 1,
    levelMax: 10,
    quests: 2,
    centerX: 50,
    centerY: 50,
    map: {
      file: `${id}.webp`,
      width: 1002,
      height: 668,
      bounds: { map: 0, minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 },
      parent: 1415,
      id: 1000 + id,
    },
  });
  const zones = [zone(12, "Elwynn Forest"), zone(13, "Westfall")];
  const q1 = quest({
    id: 1,
    name: "Wolves",
    level: 1,
    zone: 12,
    xp: 600,
    objectives: [{ i: 1, type: "creature", target: 2, name: "Wolf", amount: 3, text: null, locations: [{ zone: 12, x: 52, y: 52 }] }],
  });
  const q2 = quest({ id: 2, name: "Follow Up", level: 2, zone: 12, xp: 600, preAll: [1] });
  const q3 = quest({ id: 3, name: "Far Away", level: 3, zone: 13, xp: 900 });
  const meta: DatasetMeta = {
    edition: "forever",
    editionName: "WoW Forever",
    builtAt: "2026-01-01T00:00:00Z",
    dataVersion: "test",
    source: "test",
    xpTable: [0, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000],
    races: [{ id: 1, name: "Human", faction: "Alliance", startZone: 12, classes: [1] }],
    classes: [{ id: 1, name: "Warrior", color: "#c79c6e" }],
    professions: [],
    startZones: { "1": 12 },
    classRequirements: [],
    continents: [],
    worldMap: null,
    counts: { quests: 3, zones: 2, dungeons: 0, npcs: 3, objects: 0 },
  };
  const quests = [q1, q2, q3];
  return {
    meta,
    zones,
    quests,
    dungeons: [],
    factions: [{ id: 72, name: "Stormwind", races: 0xff, exclusiveWith: [] }],
    repeatables: [],
    mobReputation: [],
    npcs: {},
    objects: {},
    items: {},
    maps: [],
    flightPoints: [],
    flightLinks: [],
    zoneById: new Map(zones.map((z) => [z.id, z])),
    questById: new Map(quests.map((q) => [q.id, q])),
    dungeonById: new Map(),
    factionById: new Map([[72, { id: 72, name: "Stormwind", races: 0xff, exclusiveWith: [] }]]),
    flightById: new Map(),
    flightByZone: new Map(),
    flightEdges: new Map(),
    flightTransports: new Map(),
    inns: [],
    innByZone: new Map(),
    children: new Map([[1, [2]]]),
  };
}

it("only plans an outdoor quest with unmapped work once the character has completed that work", async () => {
  const data = dataset();
  const q = quest({ id: 950, name: "Lost Courier", level: 1, zone: 12, xp: 800,
    objectives: [{ i: 1, type: "trigger", target: null, name: "Find the courier", amount: 1, text: null, locations: [] }] });
  data.quests = [q];
  data.questById = new Map([[q.id, q]]);
  for (const done of [false, true]) {
    const guide = await planRoute(data, { character: { ...character, questLog: [
      { questId: q.id, title: q.name, objectives: [{ text: "Find the courier", done }] },
    ] }, preferences: { ...preferences, targetLevel: 2 } });
    expect(guide.steps.filter(s => s.questId === q.id).map(s => s.kind)).toEqual(done ? ["turnin"] : []);
  }
});

it("only stages a summon while its parent is open and when the summoned loot is missing", async () => {
  const data = dataset();
  const encounter = quest({ id: 970, name: "Recover the blade", level: 1, zone: 12, xp: 900, preAll: [969],
    objectives: [{ i: 1, type: "item", target: 812, name: "Blade", amount: 1, text: null,
      summonQuest: 971, itemAction: "Recover the blade from the summoned beast",
      locations: [{ zone: 12, x: 52, y: 52, source: "fight", sourceId: 202 }] }] });
  const bait = quest({ id: 971, name: "Offer the bait", activeParent: 970, instantTurnIn: true, level: 1, zone: 12, xp: 0,
    objectives: [{ i: 1, type: "item", target: 813, name: "Bait", amount: 5, text: null,
      itemAction: "Take bait from the shed", locations: [{ zone: 12, x: 50, y: 50, source: "interact" }] }] });
  data.quests = [encounter, bait];
  data.questById = new Map(data.quests.map(q => [q.id, q]));
  async function route(done: number[], stock: Record<number, number> = {}, active = false) {
    const guide = await planRoute(data, { character: { ...character, bagItems: stock,
      questsDone: done, questLog: active ? [{ questId: encounter.id, title: encounter.name }] : [] },
      preferences: { ...preferences, targetLevel: 2 } });
    return guide.steps.filter(s => s.questId).map(s => [s.kind, s.questId]);
  }
  expect(await route([])).toEqual([]);
  expect(await route([969])).toEqual([["accept", 970], ["collect", 971], ["turnin", 971], ["collect", 970], ["turnin", 970]]);
  expect(await route([969, 971], { 813: 5 }, true)).toEqual([["turnin", 971], ["collect", 970], ["turnin", 970]]);
  expect(await route([969], { 812: 1 }, true)).toEqual([["turnin", 970]]);
  expect(await route([], { 813: 5 }, true)).toEqual([["turnin", 971], ["collect", 970], ["turnin", 970]]);
  encounter.objectives.push({ ...encounter.objectives[0], i: 2, target: 814, name: "Claw",
    locations: [{ zone: 12, x: 52, y: 52, source: "fight", sourceId: 203 }] });
  expect(await route([969], { 813: 5 }, true)).toEqual([["turnin", 971], ["collect", 970], ["collect", 970], ["turnin", 970]]);
  expect(await route([969], { 812: 1, 813: 5 }, true)).toEqual([["turnin", 971], ["collect", 970], ["turnin", 970]]);
  expect(await route([969], { 812: 1, 814: 1 }, true)).toEqual([["turnin", 970]]);
  // An active parent is insufficient reason to buy the bait if the player
  // cannot fight the monster, even when the offering itself would pay XP.
  data.npcs[202] = { id: 202, name: "Coastal beast", level: 60, maxLevel: 60, rank: 1,
    subname: null, zone: 12, friendly: null, locations: [] };
  bait.xp = 300;
  expect(await route([969], {}, true)).toEqual([]);
  data.npcs[202] = { ...data.npcs[202], level: 4, maxLevel: 4, rank: 0 };
  const training = quest({ id: 975, name: "Train first", level: 1, zone: 12, xp: 200 });
  data.quests.push(training);
  data.questById.set(training.id, training);
  expect(await route([969], { 813: 5, 814: 1 }, true)).toEqual([
    ["accept", 975], ["turnin", 975], ["turnin", 971], ["collect", 970], ["turnin", 970],
  ]);
});

it("respects start and completion windows, including a quest already accepted inside its window", async () => {
  const data = dataset();
  const offer = quest({ id: 973, name: "Replacement", level: 1, zone: 12, availableAfterStarting: 972, unavailableAfter: 974 });
  data.quests = [offer];
  data.questById = new Map([[offer.id, offer]]);
  async function offered(done: number[], log: number[]) {
    const guide = await planRoute(data, { character: { ...character, questsDone: done,
      questLog: log.map(questId => ({ questId, title: String(questId) })) }, preferences: { ...preferences, targetLevel: 2 } });
    return guide.steps.some(s => s.kind === "turnin" && s.questId === 973);
  }
  expect(await offered([], [])).toBe(false);
  expect(await offered([], [972, 974])).toBe(true);
  expect(await offered([972], [])).toBe(true);
  expect(await offered([972, 974], [])).toBe(false);
  expect(await offered([974], [973])).toBe(true);
});

it("finds counted prerequisite combinations for a reputation quest and its preceding reward", () => {
  const books = [10, 11, 12, 13].map(id => quest({ id, name: String(id), level: 1, zone: 12 }));
  const reward = quest({ id: 14, name: "Reward", level: 1, zone: 12, preCount: 3, preAny: [10, 10, 11, 12, 13] });
  const follow = quest({ id: 15, name: "Follow-up", level: 1, zone: 12, preAll: [14] });
  const catalog = new Map([...books, reward].map(q => [q.id, q]));
  const orders = (q: Quest, pickedUp: number[] = []) =>
    [...prerequisiteOrders(q, undefined, new Set([11]), id => catalog.get(id), new Set(pickedUp))].map(group => group.map(s => s.id));
  expect(orders(reward)).toEqual([[10, 12], [10, 13], [12, 13]]);
  expect(orders(follow)).toEqual([[10, 12, 14], [10, 13, 14], [12, 13, 14]]);
  expect(orders(follow, [14])).toEqual([[14]]);
});

it("claims selected reputation that is available only while the parent is held", async () => {
  const data = dataset();
  const parent = quest({ id: 976, name: "Investigate", level: 1, zone: 12, xp: 900,
    reputationRewards: [{ faction: 72, amount: 100 }] });
  const lead = quest({ id: 977, name: "Report while investigating", level: 1, zone: 12, pickupWhileActive: 976,
    reputationRewards: [{ faction: 72, amount: 100 }] });
  data.quests = [parent, lead];
  data.questById = new Map(data.quests.map(q => [q.id, q]));
  for (const active of [false, true]) {
    const guide = await planRoute(data, { character: { ...character, questLog: active ? [{ questId: 976, title: parent.name, readyForTurnIn: true }] : [] },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [{ factionId: 72, target: "exalted" }] } });
    expect(guide.steps.filter(s => s.questId).map(s => [s.kind, s.questId])).toEqual([
      ...(active ? [] : [["accept", 976]]), ["accept", 977], ["turnin", 977], ["turnin", 976],
    ]);
  }
  parent.end = null;
  parent.reputationRewards = [];
  const guide = await planRoute(data, { character: { ...character, level: 60 },
    preferences: { ...preferences, targetLevel: 60, reputationGoals: [{ factionId: 72, target: "exalted" }] } });
  expect(guide.steps.filter(s => s.questId).map(s => [s.kind, s.questId])).toEqual([
    ["accept", 976], ["accept", 977], ["turnin", 977],
  ]);
});

describe("reputation source eligibility", () => {
  it.each(["optional", "optional on the initial worker route", "optional with another goal already reached", "on a later seeded route",
    "carried", "timed", "level-limited", "standing-limited", "needed by another quest"])(
    "accounts for the camp standing cap when the earlier quest is %s", async condition => {
    const data = dataset();
    const dispatch = quest({ id: 98201, name: "Local dispatch", level: 1, zone: 12, xp: 100,
      reputationRewards: [{ faction: 72, amount: 200 }] });
    const drill = quest({ id: 98202, name: "Border patrol", level: 1, zone: 13, xp: 1400,
      objectives: [{ i: 1, type: "creature", target: 98203, name: "Wolf", amount: 20, text: null,
        locations: [{ zone: 13, x: 44, y: 45 }] }] });
    data.quests = [dispatch, drill];
    const surplus = condition === "optional with another goal already reached";
    if (surplus) {
      dispatch.xp = 200;
      const faction = { id: 47, name: "Ironforge", races: 0xff, exclusiveWith: [] };
      data.factions.push(faction);
      data.factionById.set(faction.id, faction);
      data.quests.push(quest({ id: 98205, name: "A local favor", minLevel: 2, level: 2, zone: 12, xp: 100,
        reputationRewards: [{ faction: 47, amount: 25 }] }));
    }
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.mobReputation = [{ creatureId: 98204, name: "Highland raider", minLevel: 4, outdoor: true,
      awards: [{ faction: 72, amount: 25, maxRank: 3 }], locations: [{ zone: 13, x: 44, y: 45 }] }];
    if (condition === "timed") dispatch.timeLimit = 1200;
    if (condition === "level-limited") dispatch.maxLevel = 3;
    if (condition === "standing-limited") dispatch.maxRepGate = [72, 3000];
    if (condition === "needed by another quest") {
      drill.preAll = [dispatch.id];
      data.children.set(dispatch.id, [drill.id]);
    }
    const worker = new RouteSearch(1, 0);
    const firstWorkerRoute = worker.next();
    const options = condition === "optional on the initial worker route" ? firstWorkerRoute :
      condition === "on a later seeded route" ? worker.next() : undefined;
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50,
      questLog: condition === "carried" ? [{ questId: dispatch.id, title: dispatch.name }] : [],
      reputations: [{ id: 72, name: "Stormwind", value: 2700, standing: 4, min: 0, max: 3000 },
        ...(surplus ? [{ id: 47, name: "Ironforge", value: 3100, standing: 5, min: 3000, max: 9000 }] : [])] },
      preferences: { ...preferences, targetLevel: 4, reputationGoals: [{ factionId: 72, target: "honored" },
        ...(surplus ? [{ factionId: 47, target: "friendly" as const }] : [])] } }, options);
    expect(guide.summary.reachedLevel).toBeGreaterThanOrEqual(4);
    expect(guide.summary.reputations[0].earned).toBe(condition.startsWith("optional") ? 3200 : 3000);
    const farm = guide.steps.findIndex(step => step.npcId === 98204 && step.reputationFarm);
    expect(farm).toBeGreaterThanOrEqual(0);
    const turnIn = guide.steps.findIndex(step => step.kind === "turnin" && step.questId === dispatch.id);
    expect(turnIn).toBeGreaterThanOrEqual(0);
    expect(turnIn > farm).toBe(condition.startsWith("optional"));
    if (surplus) {
      expect(guide.summary.reputations.find(goal => goal.factionId === 47)?.reached).toBe(true);
      expect(guide.steps.some(step => step.kind === "turnin" && step.questId === 98205)).toBe(false);
    }
  });
  it("replaces a slow end-of-route grind with full-rate kills at a camp the player visits while leveling", async () => {
    const data = dataset();
    const spawn = { zone: 12, x: 42, y: 45 };
    const report = quest({ id: 9860, name: "Report to town", zone: 12, level: 47, xp: 100000,
      reputationRewards: [{ faction: 72, amount: 50 }] });
    data.quests = [report];
    data.questById = new Map([[report.id, report]]);
    data.meta.xpTable[47] = 100000;
    data.meta.xpTable[48] = 200000;
    data.mobReputation = [{ creatureId: 9861, name: "Local miner", outdoor: true, minLevel: 38,
      awards: [{ faction: 72, amount: 5, maxRank: 7 }], locations: [spawn], respawnSeconds: 300,
      spawnPoints: Array.from({ length: 20 }, (_, i) => ({ ...spawn, x: spawn.x + i / 50 })) }];
    const request = { character: { ...character, level: 47, ...spawn,
      reputations: [{ id: 72, name: "Stormwind", value: 2850, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 48, reputationGoals: [{ factionId: 72, target: "friendly" as const }] } };
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.killTarget).map(s => [s.level, s.killTarget])).toEqual([[47, 20]]);
    expect(guide.steps.find(s => s.killTarget)?.reputationTarget).toEqual({ faction: 72, name: "Stormwind", points: 2950 });
    expect(guide.steps.some(s => s.questId === report.id && s.kind === "turnin")).toBe(true);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
    // The same farm is worth a short trip across the zone before the pirates turn gray.
    expect(guide.summary.reputations[0].sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "quest/9860", points: 50 }),
      expect.objectContaining({ key: expect.stringMatching(/^farm\/12\//), points: 100 }),
    ]));
    const detour = await planRoute(data, { ...request, character: { ...request.character, x: 10, y: 20 } });
    expect(detour.steps.filter(s => s.killTarget).map(s => [s.level, s.killTarget])).toEqual([[47, 20]]);
    // A genuinely better late camp still wins, even when this mine is nearby.
    data.mobReputation.push({ ...data.mobReputation[0], creatureId: 9862, name: "Late defender", minLevel: 48,
      awards: [{ faction: 72, amount: 100, maxRank: 7 }] });
    const quickLate = await planRoute(data, request);
    expect(quickLate.steps.filter(s => s.killTarget).map(s => [s.level, s.npcId, s.killTarget])).toEqual([[48, 9862, 1]]);
    report.reputationRewards[0].amount = 150;
    const questsOnly = await planRoute(data, request);
    expect(questsOnly.steps.some(s => s.killTarget)).toBe(false);
  });
  it("keeps a faster nearby farm when a separate capped faction benefits from delaying its quest", async () => {
    const data = dataset();
    const ironforge = { id: 47, name: "Ironforge", races: 0xff, exclusiveWith: [] };
    data.factions.push(ironforge);
    data.factionById.set(ironforge.id, ironforge);
    const spawn = { zone: 12, x: 50, y: 50 };
    const dispatch = quest({ id: 9381, name: "Local dispatch", zone: 12, level: 47, xp: 70000,
      reputationRewards: [{ faction: 47, amount: 200 }] });
    const patrol = quest({ id: 9382, name: "Border patrol", zone: 13, level: 47, xp: 100000,
      objectives: [{ i: 1, type: "creature", target: 9390, name: "Wolf", amount: 20, text: null,
        locations: [{ zone: 13, x: 44, y: 45 }] }], reputationRewards: [{ faction: 72, amount: 50 }] });
    data.quests = [dispatch, patrol];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.meta.xpTable[47] = 100000;
    data.meta.xpTable[48] = 200000;
    data.mobReputation = [
      { creatureId: 9383, name: "Local miner", outdoor: true, minLevel: 38,
        awards: [{ faction: 72, amount: 5, maxRank: 7 }], locations: [spawn], respawnSeconds: 300,
        spawnPoints: Array.from({ length: 20 }, (_, i) => ({ ...spawn, x: spawn.x + i / 50 })) },
      { creatureId: 9384, name: "Highland raider", outdoor: true, minLevel: 48,
        awards: [{ faction: 47, amount: 25, maxRank: 3 }], locations: [{ zone: 13, x: 44, y: 45 }] },
    ];
    const guide = await planRoute(data, { character: { ...character, level: 47, ...spawn, reputations: [
      { id: 72, name: "Stormwind", value: 2850, standing: 4, min: 0, max: 3000 },
      { id: 47, name: "Ironforge", value: 2700, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 48, reputationGoals: [
        { factionId: 72, target: "friendly" }, { factionId: 47, target: "honored" }] } });
    expect(guide.summary.reputations.map(goal => [goal.factionId, goal.earned])).toEqual([[72, 3000], [47, 3200]]);
    expect(guide.steps.filter(step => step.npcId === 9383 && step.reputationFarm).map(step => [step.level, step.killTarget]))
      .toEqual([[47, 20]]);
  });
  it("preserves an expiring kill award before leveling when a late grind cannot reach the selected standing", async () => {
    const data = dataset();
    const letter = quest({ id: 9981, name: "A letter for the quartermaster", level: 1, zone: 12,
      xp: 200, reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests = [letter];
    data.questById = new Map([[letter.id, letter]]);
    const mob = { creatureId: 9982, name: "Border raider", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation = [mob];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2995, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [{ factionId: 72, target: "honored" as const }] },
    };
    const reportedTimes: number[] = [];
    const guide = await planRoute(data, request, { onProgress: progress => {
      if (progress.phase === "finish" || progress.phase === "done") reportedTimes.push(progress.minutes);
    } });
    expect(reportedTimes).toEqual([guide.summary.estimatedMinutes, guide.summary.estimatedMinutes]);
    const turnin = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === letter.id);
    const grind = guide.steps.findIndex(s => s.kind === "reputation" && s.npcId === mob.creatureId);
    expect(grind).toBeGreaterThanOrEqual(0);
    expect(grind).toBeLessThan(turnin);
    expect(guide.summary.reachedLevel).toBe(2);
    expect(guide.summary.reputations[0]).toMatchObject({ reached: true, earned: 9000 });

    data.mobReputation.push({ ...mob, creatureId: 9983, minLevel: 2, name: "Hill raider",
      awards: [{ faction: 72, amount: 5, maxRank: 7 }] });
    const late = await planRoute(data, request);
    const lateTurnin = late.steps.findIndex(s => s.questId === letter.id && s.kind === "turnin");
    expect(late.steps.findIndex(s => s.kind === "reputation" && s.npcId === 9983)).toBeGreaterThan(lateTurnin);
    expect(late.steps.some(s => s.npcId === mob.creatureId)).toBe(false);
    expect(late.summary.reputations[0]).toMatchObject({ reached: true, earned: 9000 });
  });

  it("checks the same pending reward again when farming levels the character, then advances when the camp cannot pay", async () => {
    const data = dataset();
    const dungeon: Dungeon = { id: 9974, name: "Border instance", instanceType: 2, levelMin: 1, levelMax: 10,
      areas: [9974], quests: [9975], entrance: { zone: 12, x: 50, y: 50 }, map: null };
    const report = quest({ id: 9975, name: "Border report", zone: 12, area: dungeon.id, level: 2, xp: 11000,
      objectives: [{ i: 1, type: "creature", target: 9976, name: "Guard", amount: 1, text: null,
        locations: [{ zone: 12, area: dungeon.id, x: 50, y: 50 }] }], reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests = [report];
    data.questById = new Map([[report.id, report]]);
    data.dungeons = [dungeon];
    data.dungeonById.set(dungeon.id, dungeon);
    data.meta.xpTable[1] = 1;
    data.meta.xpTable[2] = 10000;
    data.mobReputation = [{ creatureId: 9977, name: "Patrol", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] }];
    const run = (value: number) => planRoute(data, { character: { ...character,
      reputations: [{ id: 72, name: "Stormwind", value, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 3, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id],
        reputationGoals: [{ factionId: 72, target: "revered" }] } });
    const guide = await run(2975);
    expect(guide.steps.filter(s => s.killTarget).map(s => [s.level, s.killTarget])).toEqual([[1, 1], [2, 4]]);
    expect(guide.summary.reputations[0].earned).toBe(9000);
    const closed = await run(3000);
    expect(closed.steps.filter(s => s.killTarget || s.kind === "dungeon").map(s => s.dungeonId)).toEqual([dungeon.id]);
    expect(closed.summary.reputations[0].earned).toBe(9000);
  });

  it("preserves a capped farm before the first deferred dungeon and retains its required quest when the farm would close it", async () => {
    const data = dataset();
    const levelUp = quest({ id: 9952, name: "Report at level 59", minLevel: 59, level: 59, zone: 12, xp: 100 });
    const dungeon: Dungeon = { id: 9953, name: "Last instance", instanceType: 2, levelMin: 60, levelMax: 60,
      entrance: { zone: 12, x: 50, y: 50 }, areas: [9953], quests: [9954], map: null };
    const reward = quest({ id: 9954, name: "At the final boss", minLevel: 60, level: 60, zone: 12, area: dungeon.id,
      objectives: [{ i: 1, type: "creature", target: 9955, amount: 1, name: "Boss", text: null,
        locations: [{ zone: 12, area: dungeon.id, x: 50, y: 50 }] }], reputationRewards: [{ faction: 72, amount: 12000 }] });
    const spawn = { zone: 12, x: 50, y: 50 };
    data.quests = [levelUp, reward];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.dungeons = [dungeon];
    data.dungeonById.set(dungeon.id, dungeon);
    data.meta.xpTable[59] = 100;
    data.mobReputation = [{ creatureId: 9956, name: "Outer guard", minLevel: 60, outdoor: true,
      locations: [spawn], awards: [{ faction: 72, amount: 10, maxRank: 4 }] }];
    const request = { character: { ...character, level: 59, ...spawn,
      reputations: [{ id: 72, name: "Stormwind", value: 8440, standing: 5, min: 3000, max: 9000 }] },
      preferences: { ...preferences, targetLevel: 60, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id],
        reputationGoals: [{ factionId: 72, target: "revered" as const }] } };
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.killTarget || s.kind === "dungeon").map(s => [s.level, s.killTarget ?? s.dungeonId]))
      .toEqual([[60, 56], [60, dungeon.id]]);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 21000, reached: true });
    reward.maxRepGate = [72, 9000];
    const gated = await planRoute(data, request);
    expect(gated.steps.filter(s => s.killTarget || s.kind === "dungeon").map(s => s.killTarget ?? s.dungeonId)).toEqual([dungeon.id]);
    expect(gated.summary.reputations[0].earned).toBe(20440);
  });

  it("preserves spillover lost when a post-target dungeon's XP turns its source gray", async () => {
    const data = dataset();
    const dungeon: Dungeon = { id: 9957, name: "Reward instance", instanceType: 1, levelMin: 45, levelMax: 50,
      areas: [9957], quests: [9958], entrance: { zone: 12, x: 50, y: 50 }, map: null };
    const levelUp = quest({ id: 9959, name: "Report at level 46", level: 46, zone: 12, xp: 100 });
    const reward = quest({ id: 9958, name: "Dungeon reward", level: 47, minLevel: 47, zone: 12, area: dungeon.id, xp: 1100,
      objectives: [{ i: 1, type: "creature", name: "Boss", target: 9962, amount: 1, text: null,
        locations: [{ zone: 12, area: dungeon.id, x: 50, y: 50 }] }], reputationRewards: [{ faction: 47, amount: 3000 }] });
    data.quests = [levelUp, reward];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.dungeons = [dungeon];
    data.dungeonById.set(dungeon.id, dungeon);
    data.meta.xpTable[46] = 100;
    data.meta.xpTable[47] = 1000;
    data.mobReputation = [{ creatureId: 9963, name: "Border guard", outdoor: true, minLevel: 38,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 21, amount: 5, maxRank: 7,
        spillover: [{ faction: 72, rate: 0.25, maxRank: 4 }] }] }];
    const guide = await planRoute(data, { character: { ...character, level: 46,
      reputations: [{ id: 72, name: "Stormwind", value: 2996, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 47, dungeons: [dungeon.id], reputationGoals: [
        { factionId: 47, target: "friendly" }, { factionId: 72, target: "friendly" },
      ] } });
    expect(guide.steps.filter(s => s.killTarget || s.kind === "dungeon").map(s => s.killTarget ?? s.dungeonId)).toEqual([4, dungeon.id]);
    expect(guide.summary.reputations.find(r => r.factionId === 72)).toMatchObject({ earned: 3000, reached: true });
  });

  it("rechecks a nearby full-rate pirate camp after gaining a level instead of leaving the remaining kills until gray", async () => {
    const data = dataset();
    const spawn = { zone: 12, x: 50, y: 50 };
    const letter = quest({ id: 9960, name: "Report to town", level: 47, zone: 12, xp: 10000,
      reputationRewards: [{ faction: 72, amount: 5 }] });
    data.quests = [letter];
    data.questById = new Map([[letter.id, letter]]);
    data.meta.xpTable[47] = 1000;
    data.meta.xpTable[48] = 5000;
    data.meta.xpTable[49] = 15000;
    data.mobReputation = [{ creatureId: 9961, name: "Local pirate", outdoor: true, minLevel: 39,
      awards: [{ faction: 72, amount: 5, maxRank: 7 }], locations: [spawn], respawnSeconds: 300,
      spawnPoints: Array.from({ length: 20 }, (_, i) => ({ ...spawn, x: spawn.x + i / 100 })) }];
    const guide = await planRoute(data, { character: { ...character, ...spawn, level: 47, xp: 999,
      reputations: [{ id: 72, name: "Stormwind", value: 2950, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 49, reputationGoals: [{ factionId: 72, target: "friendly" }] } });
    expect(guide.steps.filter(s => s.killTarget).map(s => [s.level, s.killTarget])).toEqual([[47, 1], [48, 8]]);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  });

  it("keeps the leveling quest when a post-level farm can protect the other faction's reward", async () => {
    const data = dataset();
    const first = quest({ id: 9984, name: "Last dispatch", level: 1, maxLevel: 1, zone: 12, xp: 200,
      reputationRewards: [{ faction: 72, amount: 5 }, { faction: 21, amount: 25 }] });
    const last = quest({ id: 9985, name: "Quartermaster's reward", level: 2, minLevel: 2, zone: 12,
      reputationRewards: [{ faction: 21, amount: 6000 }] });
    data.quests = [first, last];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [72, 21].map(faction => ({ creatureId: 11000 + faction, name: "Raider " + faction, minLevel: 1,
      outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction, amount: 5, maxRank: 3 }] }));
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, xp: 195, reputations: [72, 21].map(id =>
        ({ id, name: "Faction " + id, standing: 4, value: id === 72 ? 2995 : 2970, min: 0, max: 3000 })) },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [72, 21].map(factionId => ({ factionId, target: "honored" })) },
    });
    const levelingTurnIn = guide.steps.findIndex(s => s.questId === first.id && s.kind === "turnin");
    expect(levelingTurnIn).toBeGreaterThanOrEqual(0);
    expect(guide.steps.findIndex(s => s.npcId === 11021)).toBeGreaterThan(levelingTurnIn);
    expect(guide.summary.reputations.find(r => r.factionId === 21)?.reached).toBe(true);
  });

  function repeatable(data: Dataset, id: number, extra: Partial<Dataset["repeatables"][number]>) {
    const source = quest({ id, name: `Delivery ${id}`, level: 60, zone: 12, xp: 0 });
    data.quests.push(source);
    data.questById.set(id, source);
    data.repeatables.push({
      id, name: source.name, minLevel: 1, schedule: "repeatable", maxTurnInsPerReset: 8,
      requiredItems: [], rewards: [{ faction: 72, amount: 499 }], start: source.start, end: source.end, ...extra,
    });
    return source;
  }

  function atCap(data: Dataset, points: number, profile: Partial<CharacterProfile> = {}, prefs: Partial<PlanPreferences> = {}, reputationSeed?: number) {
    return planRoute(data, {
      character: { ...character, level: 60, zone: 12, questsDone: [1, 2, 3],
        reputations: [{ id: 72, name: "Stormwind", standing: 4, value: points, min: 0, max: 3000 }], ...profile },
      preferences: { ...preferences, targetLevel: 60, reputationGoals: [{ factionId: 72, target: "honored" }], ...prefs },
    }, { reputationSeed });
  }

  it("routes and times the missing runecloth before crediting repeat donations", async () => {
    const data = dataset();
    const camp = { zone: 12, x: 70, y: 65 };
    data.npcs[934] = { id: 934, name: "Cloth guard", zone: 12, level: 50, rank: 0,
      friendly: null, subname: null, locations: [camp] };
    data.items[14047] = { id: 14047, name: "Runecloth", requiredLevel: null, itemLevel: 50,
      sources: [{ type: "npc", id: 934, chance: 0.2, locations: [camp] }] };
    repeatable(data, 935, { requiredItems: [{ id: 14047, name: "Runecloth", amount: 20 }],
      rewards: [{ faction: 72, amount: 50 }] });
    const partial = await atCap(data, 8900, { bagItems: { 14047: 7 } });
    const index = partial.steps.findIndex(s => s.kind === "collect" && s.shoppingItem?.id === 14047);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(partial.steps[index]).toMatchObject({ ...camp, title: "Collect Runecloth ×33",
      shoppingItem: { id: 14047, quantity: 33, bagTarget: 40 } });
    expect(partial.steps[index].detail).toContain("Cloth guard");
    expect(partial.steps.slice(index + 1).some(s => s.title === "Turn in Delivery 935 ×2")).toBe(true);
    expect(partial.summary.reputations[0].reached).toBe(true);
    const carried = await atCap(data, 8900, { bagItems: { 14047: 40 } });
    expect(carried.steps.some(s => s.kind === "collect")).toBe(false);
    expect(partial.summary.estimatedMinutes - carried.summary.estimatedMinutes).toBeGreaterThanOrEqual(22);
    const oneStack = await atCap(data, 8900, { bagItems: { 14047: 7 }, bagFreeSlots: 0, bagStackSizes: { 14047: 20 } });
    expect(oneStack.steps.flatMap(s => s.shoppingItem ? [s.shoppingItem.quantity] : [])).toEqual([13, 20]);
    expect(oneStack.summary.reputations[0].reached).toBe(true);
    data.items[14047].sources = [];
    const unsupported = await atCap(data, 8900, { bagItems: { 14047: 27 } });
    expect(unsupported.summary.reputations[0]).toMatchObject({ earned: 8950, reached: false });
  });

  it("compares the time of a repeatable reputation farm with pirate kills after regular quests", async () => {
    const data = dataset();
    repeatable(data, 1878, { schedule: "repeatable", maxTurnInsPerReset: null,
      requiredItems: [{ id: 8483, name: "Water Pouch", amount: 5 }], rewards: [{ faction: 72, amount: 10 }],
      farm: { item: 8483, ceiling: 20999, instruction: "Collect five water pouches." } });
    data.mobReputation = [{ creatureId: 7857, name: "Dock Worker", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 5 }] }];
    const profile = { x: 50, y: 50, bagItems: { 8483: 5 } };
    const guide = await atCap(data, 8995, profile);
    expect(guide.steps.filter(s => s.killTarget).map(s => s.killTarget)).toEqual([1]);
    expect(guide.summary.reputations[0].reached).toBe(true);
    data.mobReputation = [];
    const delivery = await atCap(data, 8995, profile);
    expect(delivery.steps.some(s => s.title.startsWith("Turn in Delivery 1878"))).toBe(true);
    expect(delivery.summary.reputations[0].reached).toBe(true);
  });

  it("prices the first respawn wave when a repeat delivery needs one more kill than the nearby camp holds", async () => {
    const data = dataset();
    const near = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 951, chance: 1 };
    const far = { ...near, x: 65, sourceId: 952 };
    const requiredItems = [{ id: 8483, name: "Water Pouch", amount: 7 }];
    const delivery = repeatable(data, 1878, { requiredItems, rewards: [{ faction: 72, amount: 10 }],
      farm: { item: 8483, ceiling: 20999, instruction: "Collect seven pouches.", pulls: [
        { ...near, count: 6, respawnSeconds: 600 }, { ...far, count: 10, respawnSeconds: 600 },
      ] } });
    delivery.objectives = [{ i: 1, type: "item", target: 8483, name: "Water Pouch", amount: 7, text: null, locations: [near, far] }];
    const guide = await atCap(data, 8995);
    expect(guide.steps.find(s => s.kind === "collect" && s.questId === delivery.id)).toMatchObject({ x: far.x, y: far.y });
    expect(guide.summary.reputations[0].reached).toBe(true);
  });

  it("explains when a planned pirate farm relies on Classic high-standing spillover", async () => {
    const data = dataset();
    data.mobReputation = [{ creatureId: 3381, name: "Southsea Brigand", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 470, amount: 5, maxRank: 4,
        source: "forever", classicStandingCap: 20999,
        spillover: [{ faction: 369, rate: 0.5, fractional: true, maxRank: 7, continuesAfterCap: true }] }] }];
    const { steps, summary } = await atCap(data, 0, { reputations: [
      { id: 470, name: "Ratchet", standing: 6, value: 20999, min: 9000, max: 21000 },
      { id: 369, name: "Gadgetzan", standing: 7, value: 41995, min: 21000, max: 42000 },
    ] }, { reputationGoals: [{ factionId: 369, target: "exalted" }] });
    expect(summary.reputations[0]).toMatchObject({ earned: 42000, reached: true });
    const farm = steps.find(s => s.killTarget);
    expect(farm?.killTarget).toBe(2);
    expect(farm?.detail).toMatch(/Classic.*spillover|spillover.*Classic/i);
    expect(farm?.detail).toMatch(/unverified|unconfirmed/i);
  });

  it("prices the trip to unlock a faster repeatable over all its deliveries", async () => {
    const data = dataset();
    const giver = npc(901, 12, 95, 95, "Quartermaster");
    const supplies = { requiredItems: [{ id: 902, name: "Supplies", amount: 1 }],
      start: giver, end: giver, farm: { item: 902, ceiling: 42000, instruction: "Deliver supplies." } };
    repeatable(data, 903, { ...supplies, schedule: "once", maxTurnInsPerReset: 1,
      rewards: [{ faction: 72, amount: 5 }] });
    repeatable(data, 904, { ...supplies, schedule: "repeatable", maxTurnInsPerReset: null,
      preAny: [903], rewards: [{ faction: 72, amount: 25 }] });
    data.mobReputation = [{ creatureId: 905, name: "Local pirate", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 10, y: 10 }], respawnSeconds: 5, awards: [{ faction: 72, amount: 5, maxRank: 7 }] }];
    const guide = await atCap(data, 8000, { x: 10, y: 10, bagItems: { 902: 41 } });
    expect(guide.steps.filter(s => s.reputationFarm).map(s => s.title)).toEqual(["Turn in Delivery 903", "Turn in Delivery 904 ×40"]);
    expect(guide.summary.reputations[0].reached).toBe(true);
  });

  it.each(["grind", "delivery"])("requires suitable combat for a post-level reputation %s", async source => {
    const data = dataset();
    const mob = { creatureId: 99860, name: "Elite guard", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 1000, maxRank: 7 }] };
    data.npcs[mob.creatureId] = { id: mob.creatureId, name: mob.name, level: 60, rank: 1, friendly: null,
      subname: null, zone: 12, locations: mob.locations };
    if (source === "grind") data.mobReputation.push(mob);
    else {
      data.items[99861] = { id: 99861, name: "Badge", itemLevel: 1, requiredLevel: 1,
        sources: [{ type: "npc", id: mob.creatureId, chance: 1, locations: mob.locations },
          { type: "vendor", id: 99863, chance: 0, locations: mob.locations }] };
      data.npcs[99863] = { ...data.npcs[mob.creatureId], id: 99863, name: "Horde quartermaster", friendly: "H" };
      repeatable(data, 99862, { requiredItems: [{ id: 99861, name: "Badge", amount: 1 }],
        rewards: [{ faction: 72, amount: 1000 }] });
    }
    const solo = await atCap(data, 2000);
    const group = await atCap(data, 2000, {}, { allowGroupQuests: true });
    expect(group.steps.map(s => s.title)).toContain("Level 60 reputation: Stormwind to Honored");
    expect(solo.summary.reputations[0]).toMatchObject({ earned: 2000, reached: false });
    expect(group.summary.reputations[0].reached).toBe(true);
  });

  it("recovers enabled dungeon rewards after the level target, including outdoor turn-ins and follow-up waves", async () => {
    const data = dataset();
    const id = 951;
    const make = (qid: number, reward: number, fields: Partial<Quest> = {}) =>
      quest({ id: qid, name: `Reward ${qid}`, level: 60, minLevel: 60, zone: 12, area: id,
        reputationRewards: [{ faction: 72, amount: reward }], ...fields });
    const objective = { i: 1, type: "creature", target: 101, name: "Boss", amount: 1,
      text: null, locations: [{ zone: 12, area: id, x: 50, y: 50 }] };
    const prerequisite = quest({ id: 958, name: "Get the key", level: 60, zone: 12 });
    const deadEnd = quest({ id: 959, name: "Unusable key", level: 60, zone: 12 });
    const quests = [make(952, 150), make(953, 200, { objectives: [objective], preAll: [958] }),
      make(954, 275, { sourceItem: 986 }), make(955, 500, { objectives: [objective], minRepGate: [72, 3000] }),
      make(956, 50, { preAll: [953] }), make(957, 1000, { objectives: [objective], reputationRewards: [
        { faction: 72, amount: 1000 }, { faction: 21, amount: -100 },
      ] }), make(960, 600, { objectives: [objective], end: null, preAll: [959] })];
    data.quests.push(...quests, prerequisite, deadEnd);
    data.questById.set(prerequisite.id, prerequisite);
    data.questById.set(deadEnd.id, deadEnd);
    for (const q of quests) data.questById.set(q.id, q);
    const dungeon: Dungeon = { id, name: "Raid", levelMin: 60, levelMax: 60, areas: [id], quests: quests.map(q => q.id),
      entrance: { zone: 13, x: 50, y: 50 }, map: null };
    data.dungeons.push(dungeon);
    data.dungeonById.set(id, dungeon);
    const settings: Partial<PlanPreferences> = { dungeons: [id], reputationGoals: [
      { factionId: 72, target: "exalted" }, { factionId: 21, target: "neutral" },
    ] };
    const enabled = await atCap(data, 0, {}, settings);
    expect(enabled.summary.reputations.map(r => r.earned)).toEqual([675, 0]);
    expect(enabled.steps.filter(s => s.kind === "dungeon").map(s => s.dungeonId)).toEqual([id]);
    expect(enabled.steps.find(s => s.kind === "dungeon")?.questRewards?.map(q => q.id).sort()).toEqual([953, 954]);
    expect(enabled.steps.some(s => s.kind === "turnin" && s.questId === prerequisite.id)).toBe(true);
    expect(enabled.steps.some(s => s.questId === deadEnd.id)).toBe(false);
    expect(enabled.steps.findIndex(s => s.questId === 956)).toBeGreaterThan(enabled.steps.findIndex(s => s.kind === "dungeon"));
    expect((await atCap(data, 0, {}, { ...settings, dungeons: [] })).summary.reputations[0].earned).toBe(0);
    const held = await atCap(data, 0, { bagItems: { 986: 1 } }, { ...settings, dungeons: [] });
    expect(held.summary.reputations[0].earned).toBe(275);
    expect(held.steps.some(s => s.kind === "dungeon")).toBe(false);
    const excluded = await atCap(data, 0, {}, { ...settings, excludedZones: [13] });
    expect(excluded.steps.some(s => s.dungeonId === id)).toBe(false);
    expect(excluded.steps.some(s => s.questId === prerequisite.id)).toBe(false);
    expect(excluded.summary.reputations[0].earned).toBe(150);
  });

  it("runs a selected instance for a zero-reputation prerequisite, including an inside hand-off filed outdoors", async () => {
    const data = dataset();
    const id = 9426;
    const inside = { ...npc(800, 12, 50, 50, "Lore Keeper"), area: id, locations: [{ zone: 12, area: id, x: 50, y: 50 }] };
    const discs = quest({ id: 2278, name: "Read the discs", level: 40, zone: 12, area: id, end: inside,
      objectives: [{ i: 1, type: "talk", target: 800, name: "Lore Keeper", amount: 1, text: null, locations: inside.locations }] });
    const carry = quest({ id: 2280, name: "Carry the discs", level: 40, zone: 12, start: inside, preAll: [discs.id] });
    const report = quest({ id: 2440, name: "Report in town", level: 40, zone: 12, preAll: [carry.id],
      reputationRewards: [{ faction: 72, amount: 150 }] });
    const dungeon: Dungeon = { id, name: "Discs instance", instanceType: 1, levelMin: 40, levelMax: 45, areas: [id],
      quests: [discs.id, carry.id], entrance: { zone: 13, x: 50, y: 50 }, map: null };
    data.quests = [discs, carry, report];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.dungeons = [dungeon];
    data.dungeonById.set(id, dungeon);
    const enabled = await atCap(data, 0, {}, { dungeons: [id] });
    expect(enabled.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([discs.id, carry.id, report.id]);
    expect(enabled.steps.filter(s => s.kind === "dungeon").map(s => s.dungeonId)).toEqual([id]);
    expect(enabled.summary.reputations[0].earned).toBe(150);
    for (const options of [{ dungeons: [] }, { dungeons: [id], excludedZones: [13] }]) {
      const blocked = await atCap(data, 0, {}, options);
      expect(blocked.steps.some(s => s.questId != null || s.dungeonId != null)).toBe(false);
    }
    const previouslyRead = await atCap(data, 0, { questsDone: [discs.id] }, { dungeons: [] });
    expect(previouslyRead.summary.reputations[0].earned).toBe(0);
    const reported = await atCap(data, 0, { questsDone: [carry.id] }, { dungeons: [] });
    expect(reported.summary.reputations[0].earned).toBe(150);
  });

  it("visits an enabled prerequisite dungeon before a different raid and rolls back a chain requiring a raid reset", async () => {
    const data = dataset();
    const instance = (id: number, questId: number, raid: boolean): Dungeon => ({
      id, name: `Instance ${id}`, instanceType: raid ? 2 : 1, areas: [id], quests: [questId],
      levelMin: 50, levelMax: 60, entrance: { zone: 12, x: 50, y: 50 }, map: null,
    });
    const first = instance(9425, 9401, false), second = instance(9427, 9402, true);
    const encounter = (d: Dungeon, fields: Partial<Quest>) => quest({
      id: d.quests[0], name: d.name, level: 60, zone: 12, area: d.id,
      objectives: [{ i: 1, type: "creature", target: 4, name: "Champion", text: null, amount: 1,
        locations: [{ zone: 12, area: d.id, x: 50, y: 50 }] }], ...fields,
    });
    const key = encounter(first, {}), victory = encounter(second, { preAll: [key.id], reputationRewards: [{ faction: 72, amount: 150 }] });
    data.quests = [key, victory];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.dungeons = [first, second];
    data.dungeonById = new Map(data.dungeons.map(d => [d.id, d]));
    const both = await atCap(data, 0, {}, { dungeons: [first.id, second.id] });
    expect(both.steps.filter(s => s.kind === "dungeon").map(s => s.dungeonId)).toEqual([first.id, second.id]);
    expect(both.summary.reputations[0].earned).toBe(150);
    for (const dungeons of [[first.id], [second.id]]) {
      expect((await atCap(data, 0, {}, { dungeons })).steps.some(s => s.kind === "dungeon")).toBe(false);
    }
    key.area = second.id;
    key.objectives[0].locations[0].area = second.id;
    second.quests.push(key.id);
    const locked = await atCap(data, 0, {}, { dungeons: [second.id] });
    expect(locked.steps.some(s => s.questId != null || s.dungeonId != null)).toBe(false);
  });

  it("finishes the outdoor conversation after looting a dungeon quest starter", async () => {
    const data = dataset();
    const den: Dungeon = { id: 719, name: "Caverns", areas: [719], levelMin: 19, levelMax: 27, instanceType: 1,
      quests: [6981], entrance: { zone: 12, x: 24, y: 34 }, map: null };
    const starter = { zone: 12, area: den.id, x: 24, y: 34, source: "npc", sourceId: 3654, chance: 1 };
    const questData = quest({ id: 6981, name: "The Glowing Shard", level: 20, zone: 12, area: den.id,
      sourceItem: 10441, start: { type: "item", id: 10441, name: "Glowing Shard", ...starter, locations: [starter] },
      objectives: [{ i: 1, type: "talk", target: 3442, name: "Sputtervalve", text: null, amount: 1,
        locations: [{ zone: 13, x: 62.98, y: 37.22 }] }], reputationRewards: [{ faction: 72, amount: 150 }] });
    data.quests = [questData];
    data.questById = new Map([[questData.id, questData]]);
    data.dungeons = [den];
    data.dungeonById.set(den.id, den);
    const guide = await atCap(data, 0, {}, { dungeons: [den.id] });
    expect(guide.steps.filter(s => ["dungeon", "talk", "turnin"].includes(s.kind)).map(s => s.kind)).toEqual(["dungeon", "talk", "turnin"]);
    expect(guide.steps.find(s => s.kind === "talk")).toMatchObject({ npcId: 3442, zone: 13 });
    expect(guide.steps.find(s => s.kind === "turnin")?.xp).toBeUndefined();
    expect((await atCap(data, 0, {}, { dungeons: [den.id], excludedZones: [13] })).steps.some(s => s.kind === "dungeon")).toBe(false);
  });

  it("uses the raid for a raid objective and visits the separate dungeon containing its quest giver and collector", async () => {
    const data = dataset();
    const hall: Dungeon = { id: 9410, name: "The Library", areas: [9410], quests: [7509], levelMin: 50, levelMax: 60,
      instanceType: 1, entrance: { zone: 12, x: 20, y: 20 }, map: null };
    const raid: Dungeon = { ...hall, id: 9411, areas: [9411], instanceType: 2, name: "Dragon Lair",
      entrance: { zone: 13, x: 30, y: 40 } };
    const keeper = { ...npc(20, 12, 50, 50, "Keeper"), area: hall.id, locations: [{ zone: 12, area: hall.id, x: 50, y: 50 }] };
    const q = quest({ id: 7509, name: "Temper the blade", zone: 13, area: raid.id, level: 60, start: keeper, end: keeper,
      objectives: [{ i: 1, type: "trigger", target: 30, name: "Dragon breath", amount: 1, text: null, locations: [], instanceArea: raid.id }],
      reputationRewards: [{ faction: 72, amount: 150 }] });
    data.quests = [q];
    data.questById = new Map([[q.id, q]]);
    data.dungeons = [hall, raid];
    data.dungeonById = new Map(data.dungeons.map(d => [d.id, d]));
    for (const dungeons of [[hall.id], [raid.id]]) {
      const guide = await atCap(data, 0, {}, { dungeons });
      expect(guide.steps.some(s => s.questId === q.id || s.kind === "dungeon")).toBe(false);
    }
    const guide = await atCap(data, 0, {}, { dungeons: [hall.id, raid.id] });
    expect(guide.steps.filter(s => s.kind === "dungeon").map(s => s.dungeonId)).toEqual([raid.id]);
    const accepts = guide.steps.filter(s => s.questId === q.id && s.kind === "accept");
    const deliveries = guide.steps.filter(s => s.questId === q.id && s.kind === "turnin");
    expect(accepts).toMatchObject([{ zone: 12, x: 20, y: 20, detail: expect.stringContaining(hall.name) }]);
    expect(deliveries).toMatchObject([{ zone: 12, x: 20, y: 20, detail: expect.stringContaining(hall.name) }]);
    expect(guide.summary.reputations[0].earned).toBe(150);
    const ready = { questLog: [{ questId: q.id, title: q.name, objectives: [{ text: "Dragon breath", done: true }] }] };
    expect((await atCap(data, 0, ready, { dungeons: [raid.id] })).summary.reputations[0].earned).toBe(0);
    expect((await atCap(data, 0, ready, { dungeons: [hall.id] })).summary.reputations[0].earned).toBe(150);
    const run = guide.steps.find(s => s.kind === "dungeon")!;
    expect(deliveries[0].time! - run.time!).toBeGreaterThanOrEqual(24);
  });

  it("uses a later eligible farm after a quest closes a better farm's rank window in every variation", async () => {
    const data = dataset();
    const reward = quest({ id: 901, name: "Final Delivery", level: 60, zone: 12,
      reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    const pirate = { creatureId: 903, name: "Coastal Pirate", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 45, y: 45 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation.push(pirate, { ...pirate, creatureId: 904, name: "Uncapped Pirate",
      awards: [{ faction: 72, amount: 1000, maxRank: 7 }] });
    for (const seed of [undefined, 0, 7]) {
      const guide = await atCap(data, 2995, {}, {}, seed);
      expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.npcId)).toEqual([904]);
      expect(guide.summary.reputations[0]).toMatchObject({ earned: 9995, reached: true });
    }
    data.mobReputation.pop();
    const early = await atCap(data, 2995, {}, {}, 0);
    expect(early.summary.reputations[0]).toMatchObject({ earned: 9000, reached: true });
    const farm = early.steps.findIndex(s => s.npcId === 903);
    expect(farm).toBeGreaterThanOrEqual(0);
    expect(farm).toBeLessThan(early.steps.findIndex(s => s.kind === "turnin"));
    expect(early.steps[farm].detail).toMatch(/before|later/i);
    reward.reputationRewards[0].amount = 6005;
    const questsAlone = await atCap(data, 2995, {}, {}, 0);
    expect(questsAlone.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
  });

  it("returns to a regular dungeon for a newly unlocked reputation quest and charges the second run", async () => {
    const data = dataset();
    const id = 9420;
    const dungeon: Dungeon = { id, name: "The Depths", levelMin: 60, levelMax: 60, areas: [id],
      quests: [9421, 9422], entrance: { zone: 12, x: 50, y: 50 }, map: null, instanceType: 1 };
    const objective = { i: 1, type: "creature", target: 905, name: "Guard", amount: 1,
      text: null, locations: [{ zone: 12, area: id, x: 50, y: 50 }] };
    const first = quest({ id: 9421, name: "First dispatch", level: 60, zone: 12, area: id,
      objectives: [objective], reputationRewards: [{ faction: 72, amount: 100 }] });
    const later = quest({ id: 9422, name: "Return to the Depths", level: 60, zone: 12, area: id,
      preAll: [first.id], objectives: [objective], reputationRewards: [{ faction: 72, amount: 200 }] });
    data.dungeons.push(dungeon);
    data.dungeonById.set(id, dungeon);
    for (const q of [first, later]) {
      data.quests.push(q);
      data.questById.set(q.id, q);
    }
    const settings = { dungeons: [id] };
    const guide = await atCap(data, 8700, {}, settings);
    const visits = guide.steps.filter(s => s.kind === "dungeon");
    expect(visits.map(s => s.questRewards?.map(q => q.id))).toEqual([[first.id], [later.id]]);
    expect(guide.summary.reputations[0]).toMatchObject({ reached: true, earned: 9000 });
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([first.id, later.id]);
    expect(visits[1].time! - visits[0].time!).toBeGreaterThanOrEqual(28);
    const satisfied = await atCap(data, 8900, {}, settings);
    expect(satisfied.steps.filter(s => s.kind === "dungeon")).toHaveLength(1);
    for (const instanceType of [2, undefined] as const) {
      dungeon.instanceType = instanceType;
      const locked = await atCap(data, 8700, {}, settings);
      expect(locked.steps.filter(s => s.kind === "dungeon")).toHaveLength(1);
      expect(locked.summary.reputations[0].earned).toBe(8800);
    }
  });

  it("collects an available outdoor prerequisite before a leveling dungeon when it saves a second visit", async () => {
    const data = dataset();
    const dungeon: Dungeon = { id: 9410, name: "The Depths", levelMin: 59, levelMax: 60, areas: [9410],
      quests: [9411, 9412], entrance: { zone: 12, x: 50, y: 50 }, map: null, instanceType: 1 };
    const objective = { i: 1, type: "creature", target: 42, name: "Guard", amount: 1,
      text: null, locations: [{ zone: 12, area: 9410, x: 50, y: 50 }] };
    const required = quest({ id: 9411, name: "First dispatch", level: 59, zone: 12, area: dungeon.id,
      xp: 2000, objectives: [objective] });
    const parent = quest({ id: 9413, name: "Clear the entrance", level: 59, minLevel: 59, xp: 0, zone: 12 });
    const extra = quest({ id: 9412, name: "Second dispatch", level: 59, zone: 12, area: dungeon.id,
      preAny: [parent.id], objectives: [objective], reputationRewards: [{ faction: 72, amount: 100 }] });
    data.dungeons.push(dungeon);
    data.dungeonById.set(dungeon.id, dungeon);
    data.quests = [required, extra, parent];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.meta.xpTable[59] = 1000;
    const run = () => planRoute(data, { character: { ...character, level: 59, zone: 12 },
      preferences: { ...preferences, targetLevel: 60, mandatoryDungeons: [dungeon.id], dungeons: [dungeon.id],
        reputationGoals: [{ factionId: 72, target: "friendly" }] } });
    const guide = await run();
    const visits = guide.steps.filter(s => s.kind === "dungeon");
    expect(visits.map(s => s.questRewards?.map(q => q.id).sort())).toEqual([[required.id, extra.id]]);
    expect(guide.steps.findIndex(s => s.questId === parent.id && s.kind === "turnin")).toBeLessThan(guide.steps.indexOf(visits[0]));
    parent.minLevel = 60;
    const late = await run();
    expect(late.steps.filter(s => s.kind === "dungeon").map(s => [s.level, s.questRewards?.map(q => q.id)]))
      .toEqual([[59, [required.id]], [60, [extra.id]]]);
  });

  it("retries a dungeon with the viable exclusive sibling and drops prerequisites belonging only to an expired quest", async () => {
    const data = dataset();
    const dungeon: Dungeon = { id: 943, name: "Raid", levelMin: 60, levelMax: 60, areas: [943], quests: [944, 945, 946],
      entrance: { zone: 12, x: 50, y: 50 }, map: null };
    data.dungeons.push(dungeon);
    data.dungeonById.set(dungeon.id, dungeon);
    for (const [id, extras] of [
      [944, { timeLimit: 1, preAll: [941], exclusive: [945] }],
      [945, { preAll: [942], exclusive: [944] }], [946, {}],
    ] as const) {
      const q = quest({ id, name: `Reward ${id}`, zone: 12, area: 943, level: 60, sourceItem: id, reputationRewards: [{ faction: 72, amount: 100 }],
        ...extras, preAll: "preAll" in extras ? [...extras.preAll] : [], exclusive: "exclusive" in extras ? [...extras.exclusive] : [] });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    for (const id of [941, 942]) {
      const q = quest({ id, name: `Key ${id}`, zone: 12, level: 60 });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    const guide = await atCap(data, 0, {}, { dungeons: [dungeon.id] });
    expect(guide.summary.reputations[0].earned).toBe(200);
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards?.map(q => q.id)).toEqual([945, 946]);
    expect(guide.steps.some(s => s.questId === 941)).toBe(false);
    expect(guide.steps.some(s => s.questId === 942 && s.kind === "turnin")).toBe(true);
  });

  it("exhausts other factions' available quests and deliveries before farming to unlock their remaining reward", async () => {
    const data = dataset();
    repeatable(data, 907, { schedule: "once", rewards: [{ faction: 21, amount: 25 }] });
    for (const [id, gate] of [[908, false], [909, true]] as const) {
      const q = quest({ id, name: `Quest ${id}`, level: 60, zone: 12, reputationRewards: [{ faction: 21, amount: 25 }],
        minRepGate: gate ? [72, 9000] : undefined });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    data.mobReputation.push({ creatureId: 910, name: "Pirate", minLevel: 60, outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 72, amount: 100, maxRank: 7 }] });
    const prefs: Partial<PlanPreferences> = { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] };
    for (const seed of [undefined, 0, 7]) {
      const guide = await atCap(data, 8900, {}, prefs, seed);
      const grind = guide.steps.findIndex(s => s.title.startsWith("Grind"));
      expect(guide.steps.slice(0, grind).some(s => s.kind === "turnin" && s.questId === 908)).toBe(true);
      expect(guide.steps.slice(0, grind).some(s => s.title === "Turn in Delivery 907")).toBe(true);
      expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 75]);
      expect(guide.steps.slice(grind + 1).some(s => s.kind === "turnin" && s.questId === 909)).toBe(true);
    }
  });

  it.each(["quest", "delivery"])("preserves two independent rank windows before one shared %s reward", async kind => {
    const data = dataset();
    const rewards = [{ faction: 72, amount: 6000 }, { faction: 21, amount: 6000 }];
    if (kind === "delivery") repeatable(data, 924, { schedule: "once", rewards });
    else {
      const q = quest({ id: 924, name: "Two Factions", level: 60, zone: 12, reputationRewards: rewards });
      data.quests.push(q);
      data.questById.set(q.id, q);
    }
    for (const faction of [72, 21]) data.mobReputation.push({ creatureId: faction, name: `Bandit ${faction}`, minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction, amount: 5, maxRank: 3 }] });
    const guide = await atCap(data, 0, { reputations: [72, 21].map(id => ({
      id, name: `Faction ${id}`, standing: 4, value: 2995, min: 0, max: 3000,
    })) }, { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 9000]);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.npcId)).toEqual([72, 21]);
  });

  it("moves the entire payable farm before a small quest reward to keep the points above the later cap", async () => {
    const data = dataset();
    const q = quest({ id: 927, name: "Local Favor", level: 60, zone: 12, reputationRewards: [{ faction: 72, amount: 25 }] });
    data.quests.push(q);
    data.questById.set(q.id, q);
    data.mobReputation.push({ creatureId: 928, name: "Bandit", minLevel: 60, outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 72, amount: 5, maxRank: 3 }] });
    const guide = await atCap(data, 2900);
    expect(guide.summary.reputations[0].earned).toBe(3025);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.title)).toEqual(["Grind 20 Bandit"]);
  });

  it("forecasts the standing cutoff from a required quest kill before losing a different creature's spillover", async () => {
    const data = dataset();
    const locations = [{ zone: 12, x: 50, y: 50 }];
    const guard = { creatureId: 930, name: "Guard", minLevel: 60, outdoor: true, locations,
      awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation.push(guard, { ...guard, creatureId: 931, name: "Pirate",
      awards: [{ faction: 72, amount: 5, maxRank: 3, spillover: [{ faction: 21, rate: 1, maxRank: 7 }] }] });
    const q = quest({ id: 929, name: "Bandit Orders", level: 60, zone: 12, reputationRewards: [{ faction: 21, amount: 8995 }],
      objectives: [{ i: 1, type: "creature", target: guard.creatureId, name: guard.name, text: null, amount: 1, locations }] });
    data.quests.push(q);
    data.questById.set(q.id, q);
    const guide = await atCap(data, 2995, {}, { reputationGoals: [{ factionId: 21, target: "honored" }] });
    expect(guide.summary.reputations[0].earned).toBe(9000);
    const farm = guide.steps.findIndex(s => s.title === "Grind 1 Pirate");
    expect(farm).toBeGreaterThanOrEqual(0);
    expect(farm).toBeLessThan(guide.steps.findIndex(s => s.kind === "kill" && s.questId === q.id));
    expect(guide.steps.filter(s => s.kind === "kill" && s.questId === q.id)).toHaveLength(1);
  });

  it.each(["quest", "delivery"])("farms only to a prerequisite standing when a late farm unlocks a necessary %s", async kind => {
    const data = dataset();
    const rewards = [{ faction: 72, amount: 9000 }];
    if (kind === "delivery") repeatable(data, 923, { schedule: "once", rewards, minRepGate: [21, 3000] });
    else {
      const q = quest({ id: 923, name: "Faction introductions", level: 60, zone: 12, reputationRewards: rewards, minRepGate: [21, 3000] });
      data.quests.push(q);
      data.questById.set(q.id, q);
    }
    const pirate = { creatureId: 925, name: "Pirate", outdoor: true, minLevel: 60, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 21, amount: 5, maxRank: 7 }] };
    data.mobReputation.push(pirate);
    const run = () => atCap(data, 0, { reputations: [{ id: 21, name: "Booty Bay", standing: 4, value: 2995, min: 0, max: 3000 }] },
      { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] });
    const guide = await run();
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 9000]);
    const award = guide.steps.findIndex(s => s.kind === "turnin" || s.title === "Turn in Delivery 923");
    expect(guide.steps.slice(0, award).filter(s => s.title.startsWith("Grind")).map(s => s.title)).toEqual(["Grind 1 Pirate"]);
    expect(guide.steps.slice(award + 1).some(s => s.npcId === 925)).toBe(true);
    data.mobReputation.push({ ...pirate, creatureId: 926, name: "Guard", awards: [{ faction: 72, amount: 9000, maxRank: 7 }] });
    const late = await run();
    expect(late.summary.reputations.every(r => r.reached)).toBe(true);
    expect(late.steps.some(s => s.questId === 923 || s.title === "Turn in Delivery 923")).toBe(false);
  });

  it("uses level-appropriate late farms after a sub-60 target and avoids a farm that damages another selected goal", async () => {
    const data = dataset();
    data.meta.xpTable[2] = 2000; // The leveling quest leaves the character at level two.
    const location = [{ zone: 12, x: 50, y: 50 }];
    const mob = { creatureId: 915, name: "Local Bandit", outdoor: true, minLevel: 2, locations: location,
      awards: [{ faction: 72, amount: 5, maxRank: 7 }] };
    data.mobReputation.push({ ...mob, creatureId: 916, name: "High Level Bandit", minLevel: 60,
      awards: [{ faction: 72, amount: 1000, maxRank: 7 }] },
      { ...mob, creatureId: 917, name: "Allied Bandit", awards: [{ faction: 72, amount: 50, maxRank: 7 }, { faction: 21, amount: -10, maxRank: 7 }] }, mob);
    const prefs: Partial<PlanPreferences> = {targetLevel: 2, reputationGoals: [{ factionId: 72, target: "friendly" }, { factionId: 21, target: "neutral" }] };
    const guide = await atCap(data, 2990, { level: 1, questsDone: [] }, prefs);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, 0]);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => [s.npcId, s.level])).toEqual([[915, 2]]);
    const early = await atCap(data, 2990, { level: 1 }, prefs);
    expect(early.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
    expect(early.steps.some(s => s.detail?.includes("level 2") && s.kind === "reputation")).toBe(true);
  });

  it("revisits a quest when farming another goal opens its standing gate", async () => {
    const data = dataset();
    const reward = quest({ id: 12501, name: "A rival's favor", level: 60, zone: 12,
      maxRepGate: [47, 0], reputationRewards: [{ faction: 72, amount: 3000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    data.mobReputation.push({ creatureId: 12502, name: "Raider", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 21, amount: 3000, maxRank: 7 }, { faction: 47, amount: -5, maxRank: 7 }] });
    const guide = await atCap(data, 0, { reputations: [72, 21, 47].map(id =>
      ({ id, name: String(id), standing: 4, value: 0, min: 0, max: 3000 })) },
      { reputationGoals: [72, 21].map(factionId => ({ factionId, target: "friendly" })) });
    expect(guide.summary.reputations.map(goal => goal.earned)).toEqual([3000, 3000]);
    expect(guide.steps.findIndex(s => s.kind === "turnin" && s.questId === reward.id))
      .toBeGreaterThan(guide.steps.findIndex(s => s.kind === "reputation" && s.npcId === 12502));
  });

  it("explains when an unmet target hits the forecast limit on an estimated repeatable", async () => {
    const data = dataset();
    repeatable(data, 12503, { maxTurnInsPerReset: null, rewards: [{ faction: 72, amount: 50 }] });
    const guide = await atCap(data, 0);
    expect(guide.summary.reputations[0]).toMatchObject({ reached: false, earned: 2500 });
    expect(guide.steps.at(-1)?.detail).toContain("6,500 more");
    expect(guide.steps.at(-1)?.detail).toContain("50 turn-ins of Delivery 12503");
  });

  it("spends a gated delivery before a one-time reward crosses its ceiling", async () => {
    const data = dataset();
    repeatable(data, 905, { maxRepGate: [72, 3000], rewards: [{ faction: 72, amount: 5 }] });
    const reward = quest({ id: 906, name: "Final Delivery", level: 60, zone: 12,
      reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    expect((await atCap(data, 2995)).summary.reputations[0].earned).toBe(8995);
    expect((await atCap(data, 2995, {}, {}, 0)).summary.reputations[0].earned).toBe(9000);
  });

  it("searches alternate faction orders without changing the requested goals or bypassing exclusive quests", async () => {
    const data = dataset();
    for (const [id, faction, other] of [[901, 72, 902], [902, 21, 901]]) {
      const q = quest({ id, name: `Faction quest ${id}`, level: 60, zone: 12,
        reputationRewards: [{ faction, amount: 9000 }], exclusive: [other] });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    const reputationGoals: PlanPreferences["reputationGoals"] = [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }];
    const run = (seed: number) => atCap(data, 0, {}, { reputationGoals }, seed);
    const guides = await Promise.all([0, 7, 7].map(run));
    expect(guides.map(g => g.summary.reputations.map(r => r.earned))).toEqual([[9000, 0], [0, 9000], [0, 9000]]);
    for (const g of guides) expect(g.preferences.reputationGoals).toEqual(reputationGoals);
  });

  it("checks the repair gate before each turn-in and keeps the full crossing reward", async () => {
    const data = dataset();
    repeatable(data, 711, { maxRepGate: [72, 0] });
    const guide = await atCap(data, -500);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 498, reached: false });
    expect(guide.steps.some((step) => step.title.includes("×2"))).toBe(true);
    expect(guide.steps.some((step) => step.title.includes("No reliable Stormwind"))).toBe(true);
  });

  it("caps signed quest rewards at both Classic standing limits", async () => {
    const data = dataset();
    repeatable(data, 720, { schedule: "once", rewards: [
      { faction: 72, amount: 10 }, { faction: 21, amount: -25 }, { faction: 47, amount: 25 },
    ] });
    const guide = await atCap(data, 2999, { reputations: [
      { id: 72, name: "Stormwind", standing: 4, value: 2999, min: 0, max: 3000 },
      { id: 21, name: "Booty Bay", standing: 1, value: -42000, min: -42000, max: -6000 },
      { id: 47, name: "Ironforge", standing: 8, value: 42990, min: 42000, max: 43000 },
    ] }, { reputationGoals: [
      { factionId: 72, target: "friendly" }, { factionId: 21, target: "neutral" }, { factionId: 47, target: "exalted" },
    ] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3009, -42000, 42999]);
  });

  it("requires both current prerequisites and catalog prerequisites and an inclusive lower standing", async () => {
    const data = dataset();
    const source = repeatable(data, 712, { minRepGate: [72, 3000], preAll: [8], preAny: [10, 11] });
    source.preAny = [6, 7];
    for (const [points, done] of [[2999, [7, 8, 11]], [3000, [7, 11]], [3000, [7, 8]], [3000, [8, 10]]] as const) {
      expect((await atCap(data, points, { questsDone: [1, 2, 3, ...done] })).summary.reputations[0].earned).toBe(points);
    }
    expect((await atCap(data, 3000, { questsDone: [1, 2, 3, 7, 8, 10] })).summary.reputations[0].earned).toBe(6992);
  });

  it("does not assume writ supply or repeat a ready daily in a single guide", async () => {
    const data = dataset();
    const source = repeatable(data, 713, { readyOnly: true, schedule: "daily", maxTurnInsPerReset: 1 });
    expect((await atCap(data, 0)).summary.reputations[0].earned).toBe(0);
    const guide = await atCap(data, 0, { questLog: [{ questId: source.id, title: source.name, objectives: [{ text: "Writ", done: true }] }] });
    expect(guide.summary.reputations[0].earned).toBe(499);
  });

  it("honors quest races, excluded zones and one-time completion history for deliveries", async () => {
    const data = dataset();
    repeatable(data, 714, { schedule: "once" });
    repeatable(data, 715, {}).races = 2;
    repeatable(data, 716, {}).zone = 13;
    const guide = await atCap(data, 0, { questsDone: [1, 2, 3, 714] }, { excludedZones: [13] });
    expect(guide.summary.reputations[0].earned).toBe(0);
  });

  it("applies signed Classic slots through their last eligible kill and checks each spawn", async () => {
    const data = dataset();
    const mob = { creatureId: 777, name: "Coastal Pirate", minLevel: 60, outdoor: true,
      locations: [{ zone: 13, x: 20, y: 20 }, { zone: 12, x: 60, y: 60 }],
      awards: [{ faction: 72, amount: 5, maxRank: 4 }, { faction: 21, amount: -25, maxRank: 7 }] };
    data.mobReputation.push(mob, { ...mob, creatureId: 778, name: "Instance Pirate", outdoor: false,
      awards: [{ faction: 72, amount: 250, maxRank: 7 }] });
    const guide = await atCap(data, 8999, {}, { excludedZones: [13], reputationGoals: [
      { factionId: 72, target: "exalted" }, { factionId: 21, target: "neutral" },
    ] });
    expect(guide.summary.reputations.map((r) => r.earned)).toEqual([9004, -25]);
    expect(guide.summary.reputations[1].standing).toBe("unfriendly");
    expect(guide.steps.filter((s) => s.title.includes("Pirate")).map((s) => [s.title, s.zone])).toEqual([["Grind 1 Coastal Pirate", 12]]);
    expect(guide.steps.some((s) => s.title.includes("No reliable Faction 21"))).toBe(true);
  });

  it("chooses the closest legal spawn among equally rewarding ordinary farms", async () => {
    const data = dataset();
    for (const [id, rank, xs] of [[930, 1, [50]], [931, 0, [5]], [932, 0, [95, 53]]] as const) {
      const locations = xs.map(x => ({ zone: 12, x, y: 50 }));
      const name = `Mob ${id}`;
      data.npcs[id] = { id, name, rank, level: 60, subname: null, friendly: null, zone: 12, locations };
      data.mobReputation.push({ creatureId: id, name, minLevel: 60, outdoor: true, locations,
        awards: [{ faction: 72, amount: 5, maxRank: 7 }] });
    }
    const guide = await atCap(data, 8985, { zone: 12, x: 50, y: 50 });
    expect(guide.steps.filter(s => s.title.startsWith("Grind"))).toMatchObject([
      { title: "Grind 3 Mob 932", npcId: 932, npcName: "Mob 932", killTarget: 3, zone: 12, x: 53, y: 50 },
    ]);
    expect(decodeGuide(encodeGuide(guide)).steps.find(s => s.npcId === 932)).toMatchObject({ npcName: "Mob 932", killTarget: 3 });
    expect(guideToLua([guide], guide.id)).toContain("killTarget=3, ");
    expect(guide.summary.reputations[0].earned).toBe(9000);
  });

  it("travels to a mixed camp when its lower-paying mobs finish the reputation goal sooner", async () => {
    const data = dataset();
    const source = (id: number, points: number, zone: number, count: number) => {
      const spawnPoints = Array.from({ length: count }, (_, i) => ({ zone, x: 50 + i * 0.1, y: 50 + id % 2 * 0.1 }));
      return { creatureId: id, name: `Raider ${id}`, minLevel: 60, outdoor: true, locations: [spawnPoints[0]],
        spawnPoints, respawnSeconds: 390, awards: [{ faction: 72, amount: points, maxRank: 7 }] };
    };
    data.mobReputation = [source(11, 5, 12, 1), source(12, 2, 13, 5), source(13, 3, 13, 4)];
    const guide = await atCap(data, 8400, { x: 50, y: 50 });
    const steps = guide.steps.filter(step => step.killTarget || step.killTargets);
    expect(steps).toHaveLength(1);
    expect(steps[0].zone).toBe(13);
    const targets = steps[0].killTargets ?? [];
    expect(targets.map(t => t.npcId).sort()).toEqual([12, 13]);
    expect(steps[0].killGroups).toEqual(targets.map(t => ({ repPerKill: t.npcId === 12 ? 2 : 3, npcIds: [t.npcId] })));
    expect(targets.reduce((rep, t) => rep + t.count * (t.npcId === 12 ? 2 : 3), 0)).toBe(guide.summary.reputations[0].earned - 8400);
    expect(guide.summary.reputations[0].reached).toBe(true);
    expect(guide.summary.estimatedMinutes).toBeLessThan(760);
    const small = await atCap(data, 8995, { x: 50, y: 50 });
    expect(small.steps.find(step => step.killTarget)).toMatchObject({ npcId: 11, killTarget: 1 });
    const excluded = await atCap(data, 8400, { x: 50, y: 50 }, { excludedZones: [13] });
    expect(excluded.steps.find(step => step.killTarget)).toMatchObject({ npcId: 11, killTarget: 120 });
    expect(excluded.summary.estimatedMinutes).toBeGreaterThanOrEqual(119 * 390 / 60);
  });

  it("offers equivalent local kills on a single-target spillover farm", async () => {
    const data = dataset();
    const reward = { faction: 21, amount: 5, maxRank: 7, spillover: [{ faction: 72, rate: 0.5, fractional: true, maxRank: 7 }] };
    for (const [id, x, level] of [[11, 50, 60], [12, 50.1, 60], [13, 50.2, 60], [14, 50.3, 40], [15, 92, 60], [16, 50.4, 61]]) {
      const spawn = { zone: 12, x, y: 50 };
      data.mobReputation.push({ creatureId: id, name: `Raider ${id}`, minLevel: level, outdoor: true,
        locations: [spawn], spawnPoints: [spawn], respawnSeconds: 300,
        awards: id === 13 ? [reward, { faction: 87, amount: -25, maxRank: 7 }] : [reward] });
    }
    const guide = await atCap(data, 8998, { x: 50, y: 50 });
    const farm = guide.steps.find(s => s.killTarget)!;
    expect(farm.killTarget).toBe(1);
    expect(farm.killGroups).toEqual([{ repPerKill: 2.5, npcIds: [11, 12] }]);
    expect(farm.title).toContain("Stormwind");
    expect(farm.detail).toMatch(/Raider 11 or Raider 12/);
  });

  it("starts omitted standings at the matching race and class baseline and prefers synced points", async () => {
    const data = dataset();
    data.meta.reputationBases = { "72": [
      { races: 2, classes: 0, points: 4000 }, { races: 1, classes: 4, points: 200 },
      { races: 1, classes: 1, points: -6500 },
    ] };
    const guide = await atCap(data, 0, { reputations: [] });
    expect(guide.summary.reputations[0]).toMatchObject({ earned: -6500, standing: "hated" });
    expect((await atCap(data, 58)).summary.reputations[0].earned).toBe(58);
  });

  it("plans a mixed rotation only up to the standing cap shared by every mob", async () => {
    const data = dataset();
    for (const [npcId, amount, count] of [[21, 25, 1], [22, 5, 9]]) {
      const spawnPoints = Array.from({ length: count }, (_, i) => ({ zone: 12, x: 50 + i / 10, y: 50 + npcId / 100 }));
      data.mobReputation.push({ creatureId: npcId, name: `Pirate ${npcId}`, minLevel: 60, outdoor: true,
        spawnPoints, locations: [spawnPoints[0]], respawnSeconds: 390,
        awards: [{ faction: 21, amount, maxRank: 3, spillover: [{ faction: 72, rate: 1, maxRank: 7 }] }] });
    }
    const guide = await atCap(data, 0, { reputations: [
      { id: 21, name: "Booty Bay", value: 2500, standing: 4, min: 0, max: 3000 },
    ] });
    expect(guide.summary.reputations[0].earned).toBe(500);
    expect(guide.steps.find(s => s.killTargets)?.killTargets).toHaveLength(2);
    expect(guide.steps.find(s => s.killTargets)?.reputationTarget).toEqual({ faction: 72, name: "Stormwind", points: 500 });
    expect(guide.summary.estimatedMinutes).toBeLessThan(75);
  });

  it("recalculates kill rewards after leveling during a farm for a sub-60 route", async () => {
    const data = dataset();
    const q = quest({ id: 9876, name: "Report back", zone: 12, level: 46, xp: 1000 });
    data.quests = [q];
    data.questById.set(q.id, q);
    data.meta.xpTable[46] = 1;
    data.meta.xpTable[47] = 1000;
    data.meta.xpTable[48] = 2000;
    const spawn = { zone: 12, x: 50, y: 50 };
    data.mobReputation.push({ creatureId: 4723, name: "Foreman Cozzle", minLevel: 38, outdoor: true,
      locations: [spawn], spawnPoints: [spawn], respawnSeconds: 390, awards: [{ faction: 72, amount: 5, maxRank: 7 }] });
    const guide = await atCap(data, 8990, { level: 46, x: 50, y: 50 }, { targetLevel: 47 });
    const grinds = guide.steps.filter(s => s.killTarget);
    expect(grinds.map(s => [s.level, s.killTarget])).toEqual([[47, 1], [48, 5]]);
    expect(grinds.map(s => s.killGroups)).toEqual([[{ repPerKill: 5, npcIds: [4723] }], [{ repPerKill: 1, npcIds: [4723] }]]);
    expect(guide.summary.reputations[0].earned).toBe(9000);
    expect(guide.summary.estimatedMinutes).toBeGreaterThanOrEqual(5 * 390 / 60);
  });

  it("waits for a respawn when two faction goals use the same physical mob", async () => {
    const data = dataset();
    const location = { zone: 12, x: 50, y: 50 };
    data.mobReputation.push({ creatureId: 22, name: "Camp Guard", minLevel: 60, outdoor: true,
      locations: [location], spawnPoints: [location], respawnSeconds: 390,
      awards: [{ faction: 72, amount: 5, maxRank: 7 }, { faction: 21, amount: 5, maxRank: 7 }] });
    const guide = await atCap(data, 0, { x: 50, y: 50, reputations: [72, 21].map(id => ({
      id, name: String(id), standing: 5, value: id === 72 ? 8995 : 8990, min: 3000, max: 9000,
    })) }, { reputationGoals: [72, 21].map(factionId => ({ factionId, target: "honored" })) });
    expect(guide.steps.filter(s => s.killTarget).map(s => s.killTarget)).toEqual([1, 1]);
    expect(guide.summary.estimatedMinutes).toBeGreaterThanOrEqual(390 / 60);
  });

  it("applies gray kill scaling and truncates spillover before batching", async () => {
    const data = dataset();
    data.mobReputation.push({ creatureId: 779, name: "Pirate", minLevel: 35, outdoor: true,
      locations: [{ zone: 12, x: 45, y: 45 }],
      awards: [{ faction: 72, amount: 25, maxRank: 4, spillover: [{ faction: 21, rate: 0.5, maxRank: 7 }] }] });
    const guide = await atCap(data, 8994, {}, { reputationGoals: [
      { factionId: 72, target: "honored" }, { factionId: 21, target: "neutral" },
    ] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9004, 4]);
    expect(guide.steps.some(s => s.title === "Grind 2 Pirate")).toBe(true);
    expect(guide.steps.find(s => s.killTarget)?.reputationTarget?.points).toBe(9000);
  });

  it("uses the next whole point for a farm's fractional spillover endpoint", async () => {
    const data = dataset();
    data.mobReputation.push({ creatureId: 674, name: "Venture Co. Strip Miner", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 21, amount: 5, maxRank: 4,
        spillover: [{ faction: 72, rate: 0.5, fractional: true, maxRank: 7 }] }] });
    const guide = await atCap(data, 0, { reputations: [
      { id: 21, name: "Booty Bay", standing: 5, value: 8995, min: 3000, max: 9000 },
      { id: 72, name: "Stormwind", standing: 4, value: 1000, min: 0, max: 3000 },
    ] });
    expect(guide.summary.reputations[0].earned).toBe(1002.5);
    expect(guide.steps.find(step => step.killTarget)?.reputationTarget).toEqual({ faction: 72, name: "Stormwind", points: 1003 });
    expect(guide.steps.filter(step => step.reputationTarget)).toHaveLength(1);
  });

  it("requires a known standing for a rank-limited kill slot", async () => {
    const data = dataset();
    data.mobReputation.push({ creatureId: 780, name: "Guard", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 40, y: 40 }], awards: [{ faction: 72, amount: 25, maxRank: 4 }] });
    expect((await atCap(data, 0, { reputations: [] })).summary.reputations[0].earned).toBe(0);
  });
});

const character: CharacterProfile = {
  name: "Tester",
  race: 1,
  class: 1,
  level: 1,
  xp: 0,
  questsDone: [],
  questLog: [],
  professions: [],
  source: "manual",
};

const preferences: PlanPreferences = {
  targetLevel: 4,
  professions: [],
  preferredZones: [],
  excludedZones: [],
  dungeons: [],
  mandatoryDungeons: [],
  reputationGoals: [],
  includeClassQuests: true,
};

describe("custom route starts", () => {
  it("chooses the closer quest from the selected zone and preserves the snapshot through exports and replay", async () => {
    const data = dataset();
    data.quests = [12, 13].map(zone => {
      const scout = npc(zone, zone, 50, 50, "Scout");
      return quest({ id: zone, name: "Scout " + zone, level: 1, zone, xp: 200, start: scout, end: scout });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.terrain = { distance: (a, b) => a.zone === b.zone ? Math.abs(a.x - b.x) * 30 : 8000, path: () => undefined };
    const snapshot = { ...character, source: "addon" as const, zone: 12, zoneName: "Elwynn Forest", x: 48, y: 50 };
    const request = { character: snapshot, preferences: { ...preferences, targetLevel: 2 } };
    const normal = await planRoute(data, request);
    const startPosition = { zone: 13, x: 52, y: 50 };
    const custom = await planRoute(data, { ...request, startPosition });
    expect(normal.steps.find(s => s.kind === "accept")).toMatchObject({ questId: 12, walkFrom: { zone: 12, x: 48, y: 50 } });
    expect(normal.startPosition).toBeUndefined();
    expect(custom.steps.find(s => s.kind === "accept")).toMatchObject({ questId: 13, walkFrom: startPosition });
    expect(custom.summary.estimatedMinutes).toBeCloseTo(normal.summary.estimatedMinutes);
    expect(comparisonInputDifferences(normal, custom)).toEqual(["Route starting positions differ."]);
    expect(snapshot).toMatchObject({ zone: 12, x: 48, y: 50 });
    for (const saved of [custom, guideFromFile(guideToFile(custom)), readAddonRoute(encodeGuide(custom)).guide]) {
      expect(saved.character).toEqual(snapshot);
      expect(saved.startPosition).toEqual(startPosition);
      const result = await prepareStructuralEdits(data, saved, createProgress(saved));
      expect(result.blocks.map(block => block.questId)).toContain(13);
    }
  });

  it("rejects invalid starting positions in requests and malformed coordinates in saved guides", async () => {
    const data = dataset();
    const guide = await planRoute(data, { character, preferences });
    for (const point of [{ zone: 12, x: -0.1, y: 10 }, { zone: 12, x: 10, y: 101 },
      { zone: 12, x: NaN, y: 10 }, { zone: 12.5, x: 10, y: 10 }]) {
      expect(() => createRoutePlanner(data, { character, preferences, startPosition: point })).toThrow(/starting zone/);
      expect(() => guideFromFile(guideToFile({ ...guide, startPosition: point }))).toThrow();
    }
    expect(() => createRoutePlanner(data, { character, preferences, startPosition: { zone: 99, x: 10, y: 10 } })).toThrow(/starting zone/);
  });
});

describe("strict quest edits", () => {
  it("rejects a quicker route that loses an expiring selected reputation reward", async () => {
    const data = dataset();
    const favor = quest({ id: 12501, name: "First favor", level: 1, maxLevel: 1, zone: 12, xp: 20,
      reputationRewards: [{ faction: 72, amount: 100 }] });
    const end = npc(12502, 13, 30, 30, "Remote giver");
    const training = quest({ id: 12502, name: "Finish training", level: 1, zone: 13, start: end, end, xp: 200 });
    data.quests = [favor, training];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50,
      reputations: [{ id: 72, name: "Stormwind", standing: 4, min: 0, max: 3000, value: 2900 }] }, preferences: { ...preferences,
      targetLevel: 2, reputationGoals: [{ factionId: 72, target: "friendly" }] } });
    expect(guide.summary.reputations[0].reached).toBe(true);
    const result = await editQuestBlock(data, guide, createProgress(guide), favor.id, "exclude");
    expect(result).toHaveProperty("issue", expect.stringContaining("Stormwind"));
  });

  it("names the missing parent when moving a hand-in chain out of order", async () => {
    const data = dataset();
    data.quests = data.quests.slice(0, 2);
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character, preferences: { ...preferences, targetLevel: 8 } });
    const result = await editQuestBlock(data, guide, createProgress(guide), 2, "earlier");
    expect(result).toHaveProperty("issue", expect.stringMatching(/Follow Up.*Wolves/i));
  });

  it("labels shared objectives and timed quests as indivisible work", async () => {
    const data = dataset();
    const wolf = data.quests[0];
    const shared = { ...wolf, id: 111, name: "Second hunt", objectives: wolf.objectives.map(o => ({ ...o, amount: 1 })) };
    const timed = quest({ id: 112, name: "Hasty delivery", zone: 12, level: 1, timeLimit: 300, xp: 25 });
    data.quests = [wolf, shared, timed];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character, preferences: { ...preferences, targetLevel: 8 } });
    const { blocks } = await prepareStructuralEdits(data, guide, createProgress(guide));
    expect(guide.steps.some(s => s.objectiveRefs?.length === 2)).toBe(true);
    for (const id of [wolf.id, shared.id]) expect(blocks.find(b => b.questId === id)).toMatchObject({ exclude: false, reason: expect.stringMatching(/linked/i) });
    expect(blocks.find(b => b.questId === timed.id)).toMatchObject({ exclude: false, reason: expect.stringMatching(/timed/i) });
  });
});

describe("objective combat readiness", () => {
  it("checks a timed delivery from pickup, and uses only the remaining timer for a carried delivery", async () => {
    const data = dataset();
    const delivery = quest({ id: 984, name: "Timed delivery", zone: 12, level: 1, xp: 1000,
      start: npc(1, 12, 98, 98, "Sender"), end: npc(2, 12, 5, 5, "Receiver"), timeLimit: 30 });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    const player = { ...character, zone: 12, x: 98, y: 98 };
    const cards = async (profile: CharacterProfile) => (await planRoute(data, { character: profile, preferences })).steps.filter(s => s.questId === delivery.id);
    expect(await cards(player)).toEqual([]);
    // Walk to the sender before the timer starts. Delivery itself is immediate.
    delivery.end = delivery.start;
    expect((await cards({ ...player, x: 5, y: 5 })).map(s => s.kind)).toEqual(["accept", "turnin"]);
    for (const ready of [true, false]) {
      const imported = parseProfile(JSON.stringify({ ...player, x: 5, y: 5,
        questLog: [{ title: delivery.name, questId: delivery.id, timeLeftSeconds: 5, readyForTurnIn: ready }] }), data);
      delivery.timeLimit = 3600;
      expect(imported.questLog[0].timeLeftSeconds).toBe(5);
      expect(await cards(imported)).toEqual([]);
    }
    const open = { ...player, updatedAt: new Date().toISOString(), questLog: [{ title: delivery.name, questId: delivery.id, timeLeftSeconds: 120, readyForTurnIn: true }] };
    expect((await cards(open)).map(s => s.kind)).toEqual(["turnin"]);
    expect(await cards({ ...open, updatedAt: new Date(Date.now() - 180_000).toISOString() })).toEqual([]);
  });

  it("restarts on the current clock if the hand-in deadline passes during generation", async () => {
    const data = dataset();
    const delivery = quest({ id: 984, name: "Last-minute delivery", zone: 12, level: 1, timeLimit: 120 });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    const captured = 1_796_200_000_000;
    const player = { ...character, zone: 12, x: 50, y: 50, updatedAt: new Date(captured).toISOString(),
      questLog: [{ title: delivery.name, questId: delivery.id, timeLeftSeconds: 120, readyForTurnIn: true }] };
    const clock = vi.spyOn(Date, "now").mockReturnValue(captured);
    let attempts = 0;
    try {
      const result = await createRoutePlanner(data, { character: player, preferences })({ onProgress: progress => {
        if (progress.phase !== "done") return;
        if (++attempts > 2) throw new Error("Retried with the expired clock");
        clock.mockReturnValue(captured + 180_000);
      } });
      expect(attempts).toBe(2);
      expect(result.steps.some(step => step.questId === delivery.id)).toBe(false);
    } finally { clock.mockRestore(); }
  });

  it("delivers a carried timed quest across a zone boundary before starting a new chain", async () => {
    const data = dataset();
    const delivery = quest({ id: 985, name: "Deliver before nightfall", zone: 13, level: 1, timeLimit: 3600 });
    data.quests.push(delivery);
    data.questById.set(delivery.id, delivery);
    const player = { ...character, updatedAt: new Date().toISOString(), zone: 12, x: 49, y: 49, questLog: [{ questId: delivery.id,
      title: delivery.name, readyForTurnIn: true, timeLeftSeconds: 2500 }] };
    const guide = await planRoute(data, { character: player, preferences: { ...preferences, targetLevel: 2 } });
    expect(guide.steps.find(s => s.questId)).toMatchObject({ questId: delivery.id, kind: "turnin" });
  });

  it("only accepts a new timed delivery once the other active timer clears", async () => {
    const data = dataset();
    const delivery = quest({ id: 986, name: "Hot delivery", zone: 12, level: 1, timeLimit: 3600, xp: 900 });
    const other = quest({ id: 987, name: "Unfinished rescue", zone: 12, level: 1, timeLimit: 3600,
      unresolvedRequirements: ["Find the missing courier"] });
    data.quests = [delivery, other];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const generate = (id: number, remaining: number, verified = true) => planRoute(data, {
      character: { ...character, questLog: [{ questId: id, title: other.name, timeLeftSeconds: remaining, timeLeftVerified: verified }] },
      preferences: { ...preferences, targetLevel: 2 },
    });
    expect((await generate(555555, 1800, false)).steps.some(s => s.kind === "accept" && s.questId === delivery.id)).toBe(true);
    for (const id of [other.id, 555555]) {
      expect((await generate(id, 1800)).steps.some(s => s.kind === "accept" && s.questId === delivery.id)).toBe(false);
      expect((await generate(id, 0)).steps.some(s => s.kind === "accept" && s.questId === delivery.id)).toBe(true);
    }
  });

  it("requires the character's actual profession rank for a fresh pickup", async () => {
    const data = dataset();
    const delivery = quest({ id: 983, name: "An artisan delivery", zone: 12, level: 1, xp: 1000,
      requiredSkill: 185, requiredSkillValue: 50 });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    for (const skill of [0, 49, 50]) {
      const player = { ...character, professions: [{ id: 185, name: "Cooking", skill, max: 75 }] };
      const guide = await planRoute(data, { character: player, preferences: { ...preferences, professions: [185] } });
      expect(guide.steps.some(s => s.kind === "accept" && s.questId === delivery.id)).toBe(skill >= 50);
    }
  });

  it("budgets quest hand-in fees once per payment, including ready quests and quest earnings", async () => {
    const data = dataset();
    const fee = quest({ id: 984, name: "Paid delivery", zone: 12, level: 1, rewardMoney: -3000 });
    const second = { ...fee, id: 988, name: "Another paid delivery" };
    const income = { ...fee, id: 989, name: "Earn the fee", rewardMoney: 3000 };
    async function turns(copper: number, withIncome = false) {
      data.quests = withIncome ? [fee, second, income] : [fee, second];
      data.questById = new Map(data.quests.map(q => [q.id, q]));
      const player = parseProfile(JSON.stringify({ ...character, moneyCopper: copper,
        questLog: [{ questId: fee.id, title: fee.name, readyForTurnIn: true }] }), data);
      return (await planRoute(data, { character: player, preferences: { ...preferences, targetLevel: 5 } }))
        .steps.filter(s => s.kind === "turnin");
    }
    expect(await turns(2999)).toHaveLength(0);
    const enough = await turns(3000);
    expect(enough).toHaveLength(1);
    expect(enough[0].detail).toMatch(/pay 30s/i);
    const earned = await turns(0, true);
    expect(earned[0].questId).toBe(income.id);
    expect(earned).toHaveLength(2);
  });
  const start = { ...character, level: 50, zone: 12, x: 50, y: 50 };
  const goals: PlanPreferences["reputationGoals"] = [{ factionId: 72, target: "friendly" }];

  function huntFixture(trainingXp: number) {
    const data = dataset();
    data.meta.xpTable = Array(61).fill(1000);
    const den = { zone: 12, x: 51, y: 51 };
    const boss = { id: 70001, name: "Den mother", level: 55, rank: 1, subname: null,
      friendly: null, zone: 12, locations: [den] };
    data.npcs[boss.id] = boss;
    const hunt = quest({ id: 70002, name: "Hunt the den mother", level: 55, minLevel: 50,
      zone: 12, xp: 500, reputationRewards: [{ faction: 72, amount: 1000 }],
      objectives: [{ i: 1, type: "creature", target: boss.id, name: boss.name, amount: 1, text: null, locations: [den] }] });
    const reward = quest({ id: 70003, name: "Report the victory", level: 55, zone: 12, preAll: [hunt.id],
      reputationRewards: [{ faction: 72, amount: 2000 }] });
    const training = quest({ id: 70004, name: "Deliver the dispatch", level: 50, zone: 13, xp: trainingXp });
    data.quests = [hunt, reward, training];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children = new Map([[hunt.id, [reward.id]]]);
    return { data, hunt, boss, training, reward };
  }

  it.each([
    { allowGroupQuests: false, readyLevel: 58 },
    { allowGroupQuests: true, readyLevel: 55 },
  ])("picks up a nearby hunt and waits until level $readyLevel to do the work", async ({ allowGroupQuests, readyLevel }) => {
    const { data, hunt, training, reward } = huntFixture(1000 * (readyLevel - start.level));
    const guide = await planRoute(data, { character: start,
      preferences: { ...preferences, allowGroupQuests, targetLevel: readyLevel, reputationGoals: goals } });
    const steps = guide.steps;
    const pickup = steps.findIndex(s => s.kind === "accept" && s.questId === hunt.id);
    const trained = steps.findIndex(s => s.kind === "turnin" && s.questId === training.id);
    const kill = steps.findIndex(s => s.kind === "kill" && s.questId === hunt.id);
    const turnin = steps.findIndex(s => s.kind === "turnin" && s.questId === hunt.id);
    const followup = steps.findIndex(s => s.kind === "accept" && s.questId === reward.id);
    expect(pickup).toBeGreaterThanOrEqual(0);
    expect(steps[pickup].level).toBe(start.level);
    expect(steps[pickup].xp ?? 0).toBe(0);
    expect(trained).toBeGreaterThan(pickup);
    expect(kill).toBeGreaterThan(trained);
    expect(steps[kill].level).toBe(readyLevel);
    expect(steps[kill].minCombatLevel).toBe(readyLevel);
    expect(steps[pickup].minCombatLevel).toBeUndefined();
    expect(steps[turnin].minCombatLevel).toBeUndefined();
    expect(turnin).toBeGreaterThan(kill);
    expect(followup).toBeGreaterThan(turnin);
    expect(steps.filter(s => s.kind === "accept" && s.questId === hunt.id)).toHaveLength(1);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  });

  it("leaves an unfinished carried hunt open, with its rewards and follow-up still locked", async () => {
    const { data, hunt, reward } = huntFixture(1000);
    const guide = await planRoute(data, { character: { ...start, questLog: [{ questId: hunt.id, title: hunt.name,
      objectives: [{ text: "Den mother slain: 0/1", done: false }] }] },
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    expect(guide.steps.filter(s => s.questId === hunt.id || s.questId === reward.id)).toEqual([]);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 0, reached: false });
    expect(guide.summary.xpBreakdown.mobs).toBe(0);
  });

  it.each([
    [undefined, 29, true], [undefined, 30, false],
    [3, 36, true], [3, 37, false], [0, 38, true], [40, 0, false],
  ] as const)(
    "applies an advance pickup reserve of %s with %i slots occupied", async (advancePickupReserve, occupied, takeEarly) => {
      const { data, hunt, training } = huntFixture(8000);
      const questLog = Array.from({ length: occupied }, (_, i) => ({ title: `Occupied ${i}` }));
      const request = { character: { ...start, questLog },
        preferences: { ...preferences, targetLevel: 58, questBatchSize: 2, advancePickupReserve } };
      const guide = await planRoute(data, request);
      const dispatch = guide.steps.findIndex(s => s.kind === "accept" && s.questId === training.id);
      expect(dispatch).toBeGreaterThanOrEqual(0);
      expect(guide.steps.slice(0, dispatch).some(s => s.kind === "accept" && s.questId === hunt.id)).toBe(takeEarly);
      expect((await planRoute(data, request, { replay: guide.replayRecipe })).steps).toEqual(guide.steps);
    });

  it("skips an advance pickup if the fight is safe later but there is no way back", async () => {
    const { data, hunt } = huntFixture(8000);
    data.terrain = { distance: (from, to) => from.x === 51 && to.x !== 51 ? Infinity : 50, path: () => undefined };
    const guide = await planRoute(data, { character: start, preferences: { ...preferences, targetLevel: 58 } });
    expect(guide.steps.some(s => s.kind === "accept" && s.questId === hunt.id)).toBe(false);
  });

  it("finishes a deliberately deferred pickup that becomes safe at the target without a reputation goal", async () => {
    const { data, hunt, training } = huntFixture(8000);
    const guide = await planRoute(data, { character: start, preferences: { ...preferences, targetLevel: 58 } });
    const pickup = guide.steps.findIndex(s => s.questId === hunt.id && s.kind === "accept");
    const dispatch = guide.steps.findIndex(s => s.questId === training.id && s.kind === "turnin");
    const kill = guide.steps.findIndex(s => s.questId === hunt.id && s.kind === "kill");
    expect(pickup).toBeGreaterThanOrEqual(0);
    expect(dispatch).toBeGreaterThan(pickup);
    expect(kill).toBeGreaterThan(dispatch);
    expect(guide.steps[kill].level).toBe(58);
    expect(guide.steps.findIndex(s => s.questId === hunt.id && s.kind === "turnin")).toBeGreaterThan(kill);
  });

  it("finishes an already-carried hunt that becomes safe at the target without a reputation goal", async () => {
    const { data, hunt, training } = huntFixture(8000);
    const guide = await planRoute(data, { character: { ...start, questLog: [{ questId: hunt.id, title: hunt.name,
      objectives: [{ text: "Den mother slain: 0/1", done: false }] }] },
      preferences: { ...preferences, targetLevel: 58 } });
    const dispatch = guide.steps.findIndex(s => s.questId === training.id && s.kind === "turnin");
    const kill = guide.steps.findIndex(s => s.questId === hunt.id && s.kind === "kill");
    expect(dispatch).toBeGreaterThanOrEqual(0);
    expect(kill).toBeGreaterThan(dispatch);
    expect(guide.steps[kill].level).toBe(58);
    expect(guide.steps.filter(s => s.questId === hunt.id).map(s => s.kind)).toEqual(["kill", "turnin"]);
  });

  it("turns in a carried hunt with verified kill credit while its target is still too hard", async () => {
    const { data, hunt } = huntFixture(1000);
    const guide = await planRoute(data, { character: { ...start, questLog: [{ questId: hunt.id, title: hunt.name,
      objectives: [{ text: "Den mother slain: 1/1", done: true }] }] },
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    expect(guide.steps.filter(s => s.questId === hunt.id).map(s => s.kind)).toEqual(["turnin"]);
    expect(guide.summary.reputations[0].reached).toBe(true);
  });

  it("only assesses the unfinished objectives of a partially completed hunt", async () => {
    const { data, hunt } = huntFixture(1000);
    const scout = { ...data.npcs[70001], id: 70007, name: "Den scout", rank: 0, level: 51 };
    data.npcs[scout.id] = scout;
    hunt.objectives.push({ ...hunt.objectives[0], i: 2, name: scout.name, target: scout.id });
    const guide = await planRoute(data, { character: { ...start, questLog: [{ questId: hunt.id, title: hunt.name,
      objectives: [{ text: "Den mother slain: 1/1", done: true }, { text: "Den scout slain: 0/1", done: false }] }] },
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    expect(guide.steps.filter(s => s.questId === hunt.id && s.kind === "kill").map(s => s.npcId)).toEqual([scout.id]);
    expect(guide.summary.reputations[0].reached).toBe(true);
  });

  it.each([false, true])("respects the dungeon selection independently of outdoor grouping (selected: %s)", async selected => {
    const { data, hunt } = huntFixture(1000);
    const dungeon: Dungeon = { id: 70008, name: "The Den", levelMin: 55, levelMax: 57, areas: [70008],
      quests: [hunt.id], entrance: { zone: 12, x: 52, y: 52 }, map: null };
    data.dungeons = [dungeon];
    data.dungeonById.set(dungeon.id, dungeon);
    hunt.area = dungeon.id;
    hunt.objectives[0].locations[0].area = dungeon.id;
    const ids = selected ? [dungeon.id] : [];
    const guide = await planRoute(data, { character: { ...start, level: 55 },
      preferences: { ...preferences, allowGroupQuests: false, targetLevel: 56, dungeons: ids, mandatoryDungeons: ids,
        reputationGoals: goals } });
    expect(guide.steps.some(s => s.kind === "dungeon" && s.dungeonId === dungeon.id &&
      s.questRewards?.some(q => q.id === hunt.id))).toBe(selected);
    expect(guide.steps.some(s => s.kind === "kill" && s.questId === hunt.id)).toBe(false);
    expect(guide.summary.reputations[0].reached).toBe(selected);
  });

  it.each([false, true])("chooses an eligible item source when one exists (alternative available: %s)", async hasAlternative => {
    const { data, hunt, boss } = huntFixture(1000);
    const close = { zone: 12, x: 50, y: 50, source: "npc", sourceId: boss.id, chance: 1 };
    const far = { zone: 12, x: 80, y: 80, source: "npc", sourceId: 70005, chance: 1 };
    data.npcs[far.sourceId] = { ...boss, id: far.sourceId, name: "Cub", rank: 0, level: 52, locations: [far] };
    hunt.objectives = [{ i: 1, type: "item", target: 70006, name: "Tuft of fur", amount: 1,
      text: null, locations: hasAlternative ? [close, far] : [close] }];
    const guide = await planRoute(data, { character: start,
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    const collect = guide.steps.filter(s => s.kind === "collect" && s.questId === hunt.id);
    expect(collect.map(s => [s.x, s.y])).toEqual(hasAlternative ? [[far.x, far.y]] : []);
    if (hasAlternative) expect(collect[0].minCombatLevel).toBe(50);
    expect(guide.summary.reputations[0].reached).toBe(hasAlternative);
  });

  it.each(["giver", "drop", "alternative", "object"] as const)("uses the combat requirements of the actual quest starter (%s)", async kind => {
    const { data, hunt, boss } = huntFixture(1000);
    const item = 70014;
    const hardDrop = { zone: 12, x: 50, y: 50, source: "npc", sourceId: boss.id, chance: 1 };
    const safeDrop = { ...hardDrop, x: 85, y: 85, source: kind === "object" ? "object" : "npc", sourceId: 70015 };
    if (kind === "object") data.objects[safeDrop.sourceId] = { id: safeDrop.sourceId, name: "Courier's satchel", zone: 12, locations: [safeDrop] };
    else data.npcs[safeDrop.sourceId] = { ...boss, id: safeDrop.sourceId, name: "Courier", level: 50, rank: 0, locations: [safeDrop] };
    hunt.objectives = [];
    hunt.sourceItem = item;
    hunt.start = kind === "giver" ? npc(boss.id, 12, 50, 50, "Envoy") : {
      type: "item", id: item, name: "Sealed note", zone: 12, x: 50, y: 50,
      locations: kind === "drop" ? [hardDrop] : [hardDrop, safeDrop],
    };
    if (kind === "giver") data.npcs[boss.id] = { ...boss, friendly: "AH" };
    const guide = await planRoute(data, { character: start,
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    const accepted = guide.steps.filter(s => s.questId === hunt.id && s.kind === "accept");
    expect(accepted.map(s => s.x)).toEqual(kind === "drop" ? [] : [kind === "giver" ? 50 : safeDrop.x]);
    expect(guide.summary.reputations[0].reached).toBe(kind !== "drop");
    if (kind === "alternative" || kind === "object") {
      expect(accepted[0].detail).toContain(kind === "object" ? "Courier's satchel" : "Courier");
      expect(accepted[0].sourceItem).toBe(item);
    }
    if (kind === "giver") {
      expect(accepted[0].title).toBe(`Accept: ${hunt.name}`);
      expect(accepted[0].detail).toContain("Envoy");
      expect(accepted[0].sourceItem).toBeUndefined();
    }
  });

  it("prices farming a quest starter even when the rarest source is underfoot", async () => {
    const { data, hunt, boss } = huntFixture(1000);
    const rare = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 70016, chance: 0.002 };
    const better = { ...rare, x: 60, sourceId: 70017, chance: 0.05 };
    for (const loc of [rare, better]) data.npcs[loc.sourceId] = { ...boss, id: loc.sourceId,
      name: `Courier ${loc.sourceId}`, level: 50, rank: 0, locations: [loc] };
    hunt.objectives = [];
    hunt.sourceItem = 70018;
    hunt.start = { type: "item", id: hunt.sourceItem, name: "Sealed note", zone: 12, x: 50, y: 50, locations: [rare, better] };
    const guide = await planRoute(data, { character: start, preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    const pickup = guide.steps.find(s => s.questId === hunt.id && s.kind === "accept");
    expect(pickup?.npcId).toBe(better.sourceId);
    expect(pickup!.time! - (pickup!.travelMinutes ?? 0)).toBeGreaterThanOrEqual(20 * 8 / 60);
    expect(pickup?.xp).toBeGreaterThan(0);
  });

  it("keeps a shared but unsafe drop source out of a batched trip", async () => {
    const { data, hunt, boss } = huntFixture(1000);
    const den = { zone: 12, x: 50, y: 50, source: "npc", sourceId: boss.id, chance: 1 };
    const scouts = { zone: 12, x: 75, y: 75, source: "npc", sourceId: 70009, chance: 1 };
    const cubs = { ...scouts, x: 25, y: 25, sourceId: 70010 };
    for (const loc of [scouts, cubs]) data.npcs[loc.sourceId] = { ...boss, id: loc.sourceId, level: 50, rank: 0, locations: [loc] };
    hunt.objectives = [{ i: 1, type: "item", target: 70011, name: "Tooth", amount: 1, text: null, locations: [den, scouts] }];
    const claws = quest({ id: 70012, name: "Claws", level: 50, zone: 12, objectives: [
      { ...hunt.objectives[0], target: 70013, name: "Claw", locations: [den, cubs] }] });
    data.quests.push(claws);
    data.questById.set(claws.id, claws);
    const guide = await planRoute(data, { character: start,
      preferences: { ...preferences, targetLevel: 51, reputationGoals: goals } });
    const collect = guide.steps.filter(s => s.kind === "collect");
    const locationFor = (id: number) => collect.find(s => s.questId === id || s.objectiveRefs?.some(r => r.questId === id));
    expect(locationFor(hunt.id)).toMatchObject({ x: scouts.x, y: scouts.y });
    expect(locationFor(claws.id)).toMatchObject({ x: cubs.x, y: cubs.y });
  });
});

describe("planner", () => {
  it("builds a readable route and reaches the target level", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    expect(guide.format).toBe("questrelay");
    expect(guide.steps.length).toBeGreaterThan(4);
    expect(guide.steps.some((s) => s.kind === "accept" && s.questId === 1)).toBe(true);
    expect(guide.steps.some((s) => s.kind === "turnin" && s.questId === 1)).toBe(true);
    expect(guide.summary.reachedLevel).toBe(4);
    expect(guide.summary.questCount).toBeGreaterThanOrEqual(2);
    expect(guide.summary.levelCurve.at(-1)?.level).toBe(4);
  });

  it("tracks selected reputation rewards", async () => {
    const data = dataset();
    data.quests[0].reputationRewards = [{ faction: 72, amount: 100 }];
    const guide = await planRoute(data, {
      character,
      preferences: { ...preferences, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.summary.reputations).toHaveLength(1);
    expect(guide.summary.reputations[0].name).toBe("Stormwind");
    expect(guide.summary.reputations[0].earned).toBeGreaterThanOrEqual(100);
    expect(guide.summary.reputations[0].reached).toBe(false);
  });

  it("keeps a grey quest that still advances a selected reputation goal", async () => {
    const data = dataset();
    const grey = quest({
      id: 500,
      name: "Grey Reputation Quest",
      level: 1,
      zone: 12,
      xp: 100,
      reputationRewards: [{ faction: 72, amount: 150 }],
    });
    data.quests = [grey];
    data.questById = new Map([[grey.id, grey]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 45, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 46, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.steps.some((step) => step.questId === grey.id)).toBe(true);
  });

  it("filters a grey quest when its selected reputation goal is already reached", async () => {
    const data = dataset();
    const grey = quest({
      id: 501,
      name: "Grey Reputation Quest",
      level: 1,
      zone: 12,
      xp: 100,
      reputationRewards: [{ faction: 72, amount: 150 }],
    });
    data.quests = [grey];
    data.questById = new Map([[grey.id, grey]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        reputations: [{ id: 72, name: "Stormwind", standing: 6, value: 15977, min: 9000, max: 21000, atWar: false }],
      },
      preferences: { ...preferences, targetLevel: 46, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.steps.some((step) => step.questId === grey.id)).toBe(false);
  });

  it("prefers a local quest over a distant one", async () => {
    const data = dataset();
    // Remove the chain and move the second quest to another zone so both
    // quests compete directly, with the same reward.
    data.quests[1].preAll = [];
    data.quests[1].zone = 13;
    data.quests[1].start = npc(999, 13, 10, 10, "Far Giver");
    data.quests[1].end = npc(999, 13, 10, 10, "Far Giver");
    data.quests[2].minLevel = 10;
    const guide = await planRoute(data, { character, preferences });
    const order = guide.steps.filter((s) => s.kind === "accept").map((s) => s.questId);
    expect(order[0]).toBe(1);
  });
});

describe("routes starting inside a dungeon", () => {
  function badlands() {
    const data = dataset();
    const outside = { ...data.zones[0], id: 3, name: "Badlands" };
    data.zones.push(outside);
    data.zoneById.set(outside.id, outside);
    const dungeon = {
      id: 1337, name: "Uldaman", areas: [1337, 1517], levelMin: 35, levelMax: 50,
      quests: [], map: null, entrance: { zone: 3, x: 44.6, y: 12.1 },
    };
    data.dungeons.push(dungeon);
    data.dungeonById.set(dungeon.id, dungeon);
    const giver = npc(707, 3, 44.6, 12.1, "Scout");
    const nearby = quest({ id: 707, name: "Meet the scout", level: 1, zone: 3, start: giver, end: giver, xp: 600 });
    data.quests.push(nearby);
    data.questById.set(nearby.id, nearby);
    return data;
  }

  it.each([
    { zoneName: "Uldaman", x: null, y: null },
    { zoneName: "  ULDAMAN ", x: 91, y: 88 },
    { zone: 1517, x: 91, y: 88 },
  ])("uses the outdoor entrance for an imported instance snapshot %j", async (location) => {
    const data = badlands();
    const snapshot = parseProfile(JSON.stringify({ ...character, ...location }), data);
    const inside = await planRoute(data, { character: snapshot, preferences });
    const outside = await planRoute(data, { character: { ...character, zone: 3, x: 44.6, y: 12.1 }, preferences });
    expect(inside.steps[0]).toMatchObject({ kind: "accept", questId: 707, zone: 3 });
    expect(inside.steps).toEqual(outside.steps);
    expect(inside.character).toEqual(snapshot);
  });

  it("keeps a known outdoor position when a saved profile also has an old dungeon name", async () => {
    const data = badlands();
    const snapshot = { ...character, zone: 12, x: 23, y: 31 };
    const direct = await planRoute(data, { character: snapshot, preferences });
    const stale = await planRoute(data, { character: { ...snapshot, zoneName: "Uldaman" }, preferences });
    expect(stale.steps).toEqual(direct.steps);
    expect(stale.steps[0].zone).toBe(12);
  });

  it("recognizes the client map name when it differs from the dungeon catalog", async () => {
    const data = badlands();
    data.dungeons[0].name = "The Temple of Atal'Hakkar";
    data.dungeons[0].aliases = ["Sunken Temple"];
    const snapshot = parseProfile(JSON.stringify({ ...character, zoneName: "Sunken Temple", x: 1, y: 2 }), data);
    const inside = await planRoute(data, { character: snapshot, preferences });
    const outside = await planRoute(data, { character: { ...character, zone: 3, x: 44.6, y: 12.1 }, preferences });
    expect(inside.steps).toEqual(outside.steps);
  });

  it("uses the shared outdoor zone when a dungeon name leaves the wing ambiguous", async () => {
    const data = badlands();
    const dungeon = data.dungeons[0];
    data.dungeons.push({ ...dungeon, id: 999, areas: [999], entrance: { zone: 3, x: 12, y: 90 } });
    const sameZone = await planRoute(data, { character: { ...character, zone: 3 }, preferences });
    const ambiguous = await planRoute(data, { character: { ...character, zoneName: dungeon.name, x: 1, y: 2 }, preferences });
    expect(ambiguous.steps).toEqual(sameZone.steps);
  });
});

describe("flight paths", () => {
  function withFlights() {
    const data = dataset();
    const points = [
      { id: 1, name: "Goldshire, Elwynn", zone: 12, x: 50, y: 50 },
      { id: 2, name: "Sentinel Hill, Westfall", zone: 13, x: 50, y: 50 },
    ];
    data.flightPoints = points;
    data.flightLinks = [
      [1, 2, 100, 1.5],
      [2, 1, 100, 1.5],
    ];
    data.flightById = new Map(points.map((p) => [p.id, p]));
    data.flightByZone = new Map([[12, [points[0]]], [13, [points[1]]]]);
    data.flightEdges = new Map([
      [1, [{ to: 2, cost: 100, rideMinutes: 1.5 }]],
      [2, [{ to: 1, cost: 100, rideMinutes: 1.5 }]],
    ]);
    return data;
  }

  it("replans the return flight when a moved quest first takes the player to an unknown master", async () => {
    const data = withFlights();
    const home = quest({ id: 7771, name: "Home visit", level: 1, zone: 12 });
    const away = quest({ id: 7772, name: "Westfall visit", level: 1, zone: 13 });
    data.quests = [home, away];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const source = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50,
      flightPoints: { known: [1], unavailable: [2] } }, preferences });
    expect(source.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([home.id, away.id]);
    expect(source.steps.some(s => s.kind === "fly")).toBe(false);
    const moved = await editQuestBlock(data, source, createProgress(source), away.id, "earlier");
    if ("issue" in moved) throw Error(moved.issue);
    expect(moved.guide.steps.filter(s => s.flightTo).map(s => [s.kind, s.flightTo])).toEqual([["talk", 2], ["fly", 1]]);
    expect(moved.guide.steps.find(s => s.kind === "fly")).toMatchObject({ zone: 13, arrival: { zone: 12 } });
  });

  it("walks a short terrain crossing and charges the measured approach to the guide", async () => {
    const data = withFlights();
    const start = { zone: 12, x: 50, y: 50 };
    data.terrain = { distance: (a, b) => a.zone === b.zone ? 0 : 210, path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, ...start, questsDone: [1, 2] }, preferences });
    const crossing = guide.steps.find(s => s.kind === "travel" || s.kind === "fly");
    expect(crossing).toMatchObject({ kind: "travel", walkFrom: start, time: 0.8 });
  });

  it("uses transit across disconnected ground and prices the walk away from the landing in the correct direction", async () => {
    const data = withFlights();
    const end = npc(9001, 13, 75, 50, "Courier");
    data.quests = [quest({ id: 9001, name: "Meet the courier", level: 1, zone: 13, xp: 600, start: end, end })];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.terrain = { distance: (a, b) => a.zone !== b.zone ? Infinity : a.x === b.x ? 0 : b.x === 75 ? 840 : Infinity,
      path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    expect(guide.steps.find(s => s.kind === "fly")?.time).toBeCloseTo(0.3 + 1 + 1.5 + 2);
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 9001)).toBe(true);
  });

  it("routes a night elf through the portal, walks to the dock, then boards the boat", async () => {
    const data = dataset();
    data.zones = [141, 1657, 148].map(id => ({ ...data.zones[0], id, name: String(id) }));
    data.zoneById = new Map(data.zones.map(z => [z.id, z]));
    const stops = [
      { id: -527, name: "Darnassus portal", zone: 1657, x: 29, y: 41 },
      { id: -542, name: "Rut'theran portal", zone: 141, x: 56, y: 89 },
      { id: 27, name: "Rut'theran Village", zone: 141, x: 58, y: 94 },
      { id: 26, name: "Auberdine", zone: 148, x: 37, y: 44 },
    ];
    data.flightPoints = stops;
    data.flightById = new Map(stops.map(s => [s.id, s]));
    data.flightByZone = new Map(data.zones.map(z => [z.id, stops.filter(s => s.zone === z.id)]));
    data.flightTransports = new Map([
      [-527, [{ from: -527, to: -542, kind: "portal", minutes: 5 / 60 }]],
      [-542, [{ from: -542, to: 27, kind: "walk" }]],
      [27, [{ from: 27, to: 26, kind: "boat", minutes: 3 }]],
    ]);
    const land = (p: Location) => p.zone === 141 && p.y < 85 ? 1657 : p.zone;
    data.terrain = { distance: (a,b) => land(a) !== land(b) ? Infinity : a.x === b.x && a.y === b.y ? 0 : 420, path: () => undefined };
    const giver = npc(9911, 148, 32, 45, "Courier");
    data.quests = [quest({ id: 9911, name: "Reach the mainland", zone: 148, level: 1, xp: 600, start: giver, end: giver })];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 141, x: 57, y: 60 }, preferences });
    expect(guide.steps.map(s => s.kind)).toEqual(["transport", "travel", "transport", "accept", "turnin"]);
    expect(guide.steps[0].title).toContain("portal");
    expect(guide.steps[1]).toMatchObject({ zone: 141, x: 58, walkFrom: { zone: 141, x: 56 } });
    expect(guide.steps[2].time).toBeCloseTo(1 + 5 / 60 + 1 + 1 + 3 + 1);
  });

  it("chooses the accessible quest first when the closer giver is across a ridge", async () => {
    const data = dataset();
    data.quests = [51, 60].map(x => {
      const giver = npc(x, 12, x, 50, "Scout");
      return quest({ id: x, name: `Scout ${x}`, level: 1, zone: 12, xp: 200, start: giver, end: giver });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.terrain = { distance: (a, b) => a.x === b.x ? 0 : a.x === 51 || b.x === 51 ? 1965 : 210,
      path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 2 } });
    expect(guide.steps.find(s => s.kind === "accept")).toMatchObject({ questId: 60, walkFrom: { zone: 12, x: 50, y: 50 } });
  });

  it("does not complete a leveling errand with its only item source across impassable ground", async () => {
    const data = dataset();
    const spot = { zone: 12, x: 90, y: 50, source: "object", sourceId: 7990 };
    const errand = quest({ id: 7990, name: "Island herbs", zone: 12, level: 1, xp: 600,
      objectives: [{ i: 1, type: "item", target: 7990, name: "Herb", amount: 1, text: null, locations: [spot] }] });
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    data.terrain = { distance: (a, b) => (a.x > 85) === (b.x > 85) ? 0 : Infinity, path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === errand.id)).toBe(false);
  });

  it("uses a reachable spawn across the border when the same-zone spawn is isolated", async () => {
    const data = dataset();
    const questMob = quest({ id: 7992, name: "Border patrol", zone: 12, level: 1, xp: 600,
      objectives: [{ i: 1, type: "creature", target: 13, name: "Wolf", amount: 1, text: null,
        locations: [{ zone: 12, x: 51, y: 50 }, { zone: 13, x: 55, y: 50 }] }] });
    data.quests = [questMob];
    data.questById = new Map([[questMob.id, questMob]]);
    data.terrain = { distance: (a,b) => a.x === b.x ? 0 : a.x === 51 || b.x === 51 ? Infinity : 210, path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    expect(guide.steps.find(s => s.kind === "kill")).toMatchObject({ zone: 13, x: 55 });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === questMob.id)).toBe(true);
  });

  it("requires a crossing before using a quest on a different continent", async () => {
    const data = dataset();
    data.zoneById.get(13)!.continent = 1;
    const errand = quest({ id: 7991, name: "Overseas errand", zone: 13, level: 1, xp: 600 });
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    data.terrain = { distance: (a, b) => a.zone === b.zone ? 0 : undefined, path: () => undefined };
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === errand.id)).toBe(false);
  });

  it("flies instead of walking when the taxi network connects the zones", async () => {
    const data = withFlights();
    data.quests[1].preAll = [];
    // Force the route to need the far quest, so it must cross into zone 13.
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    const flight = guide.steps.find((step) => step.kind === "fly");
    expect(flight).toBeTruthy();
    expect(flight?.title).toContain("Sentinel Hill");
    expect(flight?.detail).toContain("Goldshire");
  });

  it("walks to an unavailable destination, learns it at the master, then uses it on a later journey", async () => {
    const data = withFlights();
    const there = quest({ id: 7771, name: "Deliver the letter", level: 1, zone: 13, xp: 1 });
    const back = quest({ id: 7772, name: "Return home", level: 1, zone: 12, preAll: [there.id], xp: 1 });
    const again = quest({ id: 7773, name: "Meet the courier", level: 1, zone: 13, preAll: [back.id], xp: 1000 });
    data.quests = [there, back, again];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50,
      flightPoints: { known: [1], unavailable: [2] } }, preferences });
    const journey = guide.steps.filter(s => s.kind === "travel" || s.flightTo);
    expect(journey.map(s => [s.kind, s.flightTo])).toEqual([["travel", undefined], ["talk", 2], ["fly", 1], ["fly", 2]]);
    expect(journey[1].title).toContain("Sentinel Hill");
  });

  it("uses observed points from an imported profile without inventing knowledge from an older profile", () => {
    const data = withFlights();
    const observed = parseProfile(JSON.stringify({ ...character,
      flightPoints: { known: ["Goldshire, Elwynn"], unavailable: [2] } }), data);
    expect(observed.flightPoints).toEqual({ known: [1], unavailable: [2] });
    expect(parseProfile(JSON.stringify(character), data).flightPoints).toBeUndefined();
  });

  it("changes flights at a known hub when the final destination was explicitly unavailable at boarding", async () => {
    const data = withFlights();
    const hub = { id: 3, name: "Transit hub", zone: 12, x: 85, y: 85 };
    data.flightById.set(hub.id, hub);
    data.flightPoints.push(hub);
    data.flightEdges.set(1, [{ to: 2, cost: 100, rideMinutes: 1.5 }, { to: 3, cost: 200, rideMinutes: 2 }]);
    data.flightEdges.set(3, [{ to: 2, cost: 200, rideMinutes: 2 }]);
    const guide = await planRoute(data, { character: { ...character, questsDone: [1, 2], zone: 12, x: 50, y: 50,
      flightPoints: { known: [1, 2, 3], unavailable: [], unavailableFrom: [[1, 2]] } }, preferences });
    expect(guide.steps.filter(s => s.kind === "fly").map(s => s.flightTo)).toEqual([3, 2]);
  });

  it("compares the ride and both walks when choosing departure and arrival stations", async () => {
    const data = withFlights();
    const stations = [
      { id: 3, name: "East gate", zone: 12, x: 60, y: 50 },
      { id: 4, name: "West gate", zone: 13, x: 60, y: 50 },
      { id: 5, name: "Distant gate", zone: 13, x: 100, y: 100 },
    ];
    for (const station of stations) {
      data.flightPoints.push(station);
      data.flightById.set(station.id, station);
      data.flightByZone.get(station.zone)!.push(station);
    }
    // Nearest pair takes 12 minutes in the air. The fastest ride has a long final walk.
    data.flightEdges.set(1, [{ to: 2, cost: 1200, rideMinutes: 12 }, { to: 5, cost: 150, rideMinutes: 1.5 }]);
    data.flightEdges.set(3, [{ to: 4, cost: 300, rideMinutes: 3 }]);
    const guide = await planRoute(data, {
      character: { ...character, questsDone: [1, 2], zone: 12, x: 50, y: 50 },
      preferences,
    });
    expect(guide.steps[0]).toMatchObject({ kind: "fly", zone: 12, x: 60, flightTo: 4 });
    expect(guide.steps[0].time).toBeCloseTo(1 + 200 / 420 + 3 + 200 / 420);
  });

  it("keeps the character off the opposing faction's taxi network", async () => {
    const data = withFlights();
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    data.flightPoints[1].factionMask = 2;
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps.some(s => s.questId === 3)).toBe(true);
    expect(guide.steps.some(s => s.kind === "fly")).toBe(false);
  });

  it("falls back to walking when no flight path connects the zones", async () => {
    const data = withFlights();
    data.flightLinks = [];
    data.flightEdges = new Map();
    data.quests[1].preAll = [];
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps.some((step) => step.kind === "fly")).toBe(false);
  });

  it("keeps a walking connection when the nearest stations are disconnected and a remote taxi is slower", async () => {
    const data = withFlights();
    const remote = { id: 9, name: "Remote landing", zone: 13, x: 5, y: 5 };
    data.flightPoints.push(remote);
    data.flightById.set(remote.id, remote);
    data.flightByZone.get(13)!.push(remote);
    data.flightEdges.set(1, [{ to: remote.id, cost: 3000, rideMinutes: 30 }]);
    const guide = await planRoute(data, {
      character: { ...character, questsDone: [1, 2], zone: 12, x: 50, y: 50 },
      preferences,
    });
    expect(guide.steps[0]).toMatchObject({ kind: "travel", zone: 13 });
  });

  it("takes a boat when only a boat connects the zones", async () => {
    const data = withFlights();
    data.flightLinks = [];
    data.flightEdges = new Map();
    data.flightTransports = new Map([
      [1, [{ from: 1, to: 2, minutes: 4, kind: "boat" as const }]],
    ]);
    data.quests[1].preAll = [];
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    const boat = guide.steps.find((step) => step.kind === "transport");
    expect(boat).toBeTruthy();
    expect(boat?.title).toContain("boat");
    expect(boat?.title).toContain("Sentinel Hill");
  });

  it("walks to a reachable port and from its landing when both local stations are disconnected", async () => {
    const data = withFlights();
    const overseas = data.zones[1];
    overseas.continent = 1;
    overseas.map!.bounds.map = 1;
    function port(zone: Zone, id: number, offset: number, name: string) {
      const b = zone.map!.bounds;
      const harbor = { ...zone, id, name, map: { ...zone.map!, bounds: { ...b, minY: b.minY + offset, maxY: b.maxY + offset } } };
      data.zones.push(harbor);
      data.zoneById.set(id, harbor);
      const station = { zone: id, id: id + 10, x: 50, y: 50, name };
      data.flightPoints.push(station);
      data.flightByZone.set(id, [station]);
      data.flightById.set(station.id, station);
      return station;
    }
    const board = port(data.zones[0], 71, 840, "Departure Harbor");
    const dock = port(overseas, 72, 1260, "Arrival Harbor");
    const slow = port(overseas, 73, 420, "Slow Harbor");
    data.flightEdges.clear();
    data.flightTransports.set(board.id, [
      { from: board.id, to: slow.id, kind: "boat", minutes: 20 },
      { from: board.id, to: dock.id, kind: "boat", minutes: 4 },
    ]);
    data.quests = [quest({ id: 329, level: 1, zone: overseas.id, name: "Meet the courier" })];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character, preferences });
    const ferry = guide.steps.find(s => s.kind === "transport");
    expect(ferry?.zone).toBe(board.zone);
    expect(ferry?.arrival?.zone).toBe(dock.zone);
    expect(guide.steps.map(s => s.detail).join(" ")).toContain("Departure Harbor");
    expect(guide.steps.map(s => s.detail).join(" ")).toContain("Westfall");
    // Walk 840 yards, 1 min boarding, 4 min passage, walk 1,260 yards.
    expect(guide.steps.find(s => s.kind === "accept")?.time).toBeCloseTo(10.2);
  });
});

describe("hearthstone", () => {
  it("saves the cooldown for the longer return to the bound inn", async () => {
    const data = dataset();
    const errand = quest({ id: 381, name: "Report back", level: 1, zone: 12, objectives: [
      { i: 1, type: "talk", target: 903, name: "Lookout", amount: 1, text: null, locations: [{ zone: 12, x: 98, y: 50 }] },
    ] });
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    const inn = { id: 295, name: "Farley", zone: 12, x: 50, y: 50 };
    data.inns = [inn];
    data.innByZone = new Map([[12, [inn]]]);
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 29, y: 50, hearth: "Goldshire" }, preferences });
    expect(guide.steps.map(s => s.kind)).toEqual(["accept", "talk", "hearth", "turnin"]);
  });

  it("leaves the route unchanged when an inn has no useful return trip", async () => {
    const data = dataset();
    const walking = await planRoute(data, { character, preferences });
    data.inns = [{ id: 295, name: "Farley", zone: 12, x: 44, y: 66 }];
    data.innByZone = new Map([[12, data.inns]]);
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps).toEqual(walking.steps);
    expect(guide.summary).toEqual(walking.summary);
  });

  it("starts from the hearthstone the character already has", async () => {
    const data = dataset();
    const goldshire = { id: 295, name: "Farley", zone: 12, x: 44, y: 66 };
    const sentinel = { id: 8931, name: "Heather", zone: 13, x: 53, y: 54 };
    data.inns = [goldshire, sentinel];
    data.innByZone = new Map([[12, [goldshire]], [13, [sentinel]]]);
    const guide = await planRoute(data, {
      character: { ...character, hearth: "Goldshire" },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "hearth" && step.title.startsWith("Set hearthstone"))).toBe(false);
  });

  it("can rebind later in the route", async () => {
    const data = dataset();
    const goldshire = { id: 295, name: "Farley", zone: 12, x: 44, y: 66 };
    const sentinel = { id: 8931, name: "Heather", zone: 13, x: 53, y: 54, friendly: "A" };
    data.npcs[sentinel.id] = { ...sentinel, name: "Innkeeper Heather", subname: "Innkeeper",
      level: 30, rank: 0, locations: [sentinel] };
    data.inns = [goldshire, sentinel];
    data.innByZone = new Map([[12, [goldshire]], [13, [sentinel]]]);
    const errand = quest({ id: 310, name: "Return to the inn", level: 1, zone: 13, objectives: [
      { i: 1, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone: 12, x: 95, y: 95 }] },
    ] });
    data.zoneById.get(12)!.map!.bounds.maxX = 10000;
    data.zoneById.get(12)!.map!.bounds.maxY = 10000;
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    const guide = await planRoute(data, {
      character: { ...character, zone: 13, hearth: "Goldshire" },
      preferences: { ...preferences, targetLevel: 8 },
    });
    const rebind = guide.steps.find((step) => step.kind === "hearth" && step.title.startsWith("Set hearthstone"));
    expect(rebind?.title, guide.steps.map(s => s.title).join(", ")).toBe("Set hearthstone: Sentinel Hill");
    const target = { npcId: 8931, npcName: "Innkeeper Heather",
      detail: "Speak to Innkeeper Heather in Sentinel Hill, then return to the route" };
    expect(rebind).toMatchObject(target);
    expect(decodeGuide(encodeGuide(guide)).steps.find(s => s.id === rebind!.id)).toMatchObject(target);
    expect(guideToLua([guide], guide.id)).toContain('npc=8931, npcName="Innkeeper Heather"');
    const cast = guide.steps.find(step => step.title.startsWith("Hearth to Sentinel Hill"));
    expect(cast).toBeDefined();
    expect(cast?.npcId).toBeUndefined();
    sentinel.friendly = "H";
    const hostile = await planRoute(data, {
      character: { ...character, zone: 13, hearth: "Goldshire" },
      preferences: { ...preferences, targetLevel: 8 },
    });
    expect(hostile.steps.some((step) => step.kind === "hearth")).toBe(false);
  });
});

describe("route timeline", () => {
  function shoppingDeliveries() {
    const data = dataset();
    const item = (target: number) => ({ i: target, type: "item", target, name: String(target), amount: 1, text: null, locations: [] });
    const deliveries = [[101, 102], [102]].map((ids, i) => quest({ id: i + 1, name: `Delivery ${i}`, level: 1, zone: 12,
      objectives: ids.map(item) }));
    data.questById = new Map(deliveries.map(q => [q.id, q]));
    const steps = deliveries.flatMap((q, i) => (["accept", "collect", "turnin"] as const).map((kind, n) => ({
      id: `${q.id}/${n}`, kind, title: kind, questId: q.id, zone: 12, zoneName: "Elwynn", x: n === 1 ? 60 : 50, y: 50,
      level: 1, time: i * 3 + n + 1,
      shoppingItem: kind === "collect" ? { id: i === 0 ? 101 : 102, quantity: 1, bagTarget: 1 } : undefined,
    })));
    return { data, steps, deliveries };
  }

  it("keeps carried items for the first delivery when collecting a second delivery's purchase", () => {
    const { data, steps } = shoppingDeliveries();
    const result = combineAuctionTrips(data, { ...character, bagItems: { 102: 1 } }, steps);
    expect(result.map(s => s.kind)).toEqual(["accept", "accept", "collect", "collect", "turnin", "turnin"]);
    expect(result.find(s => s.shoppingItem?.id === 102)?.shoppingItem).toEqual({ id: 102, quantity: 1, bagTarget: 2 });
  });

  it.each(["prerequisite", "standing"])("respects a shopping delivery's separate repeatable %s", condition => {
    const { data, steps, deliveries } = shoppingDeliveries();
    const q = deliveries[1];
    data.repeatables = [{ id: q.id, name: q.name, start: q.start, end: q.end, minLevel: 1, schedule: "once",
      requiredItems: [], rewards: [], maxTurnInsPerReset: null,
      ...(condition === "standing" ? { minRepGate: [72, 3000] as [number, number] } : { preAll: [deliveries[0].id] }),
    }];
    expect(combineAuctionTrips(data, character, steps)).toBe(steps);
  });

  it("preserves the order that allocates a shared bag stack to local deliveries", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    data.quests = [94, 6, 86, 14, 78, 22, 70, 30].map((x, i) => {
      const giver = npc(3900 + i, 12, x, 50, "Giver");
      return quest({ id: 3900 + i, name: `Delivery ${i}`, level: 1, zone: 12, start: giver, end: giver,
        xp: 10 ** ((8 - i) / 2), objectives: [{ i: 1, type: "item", target: 59000, amount: 1,
          text: null, name: "Parcel", locations: [{ zone: 12, x, y: 70, source: "object", sourceId: 126, chance: 1 }] }] });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, bagItems: { 59000: 3 } }, preferences });
    const paid = new Set(guide.steps.filter(s => s.kind === "collect").map(s => s.questId));
    const deliveries = guide.steps.filter(s => s.kind === "turnin").map(s => paid.has(s.questId));
    expect(deliveries).toEqual([false, false, false, true, true, true, true, true]);
  });

  it("keeps a rewarded quest starter ahead of the instruction to use it from the bags", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    const contact = (x: number) => npc(1800 + x, 12, x, 50, "Courier");
    const errands = [
      quest({ id: 691, name: "First visit", level: 1, zone: 12, xp: 30000, start: contact(90), end: contact(90) }),
      quest({ id: 692, name: "Recover the letter", level: 1, zone: 12, xp: 3000, start: contact(10), end: contact(85),
        rewardItems: [{ id: 6301, count: 1, choice: false }] }),
      quest({ id: 693, name: "Read the letter", level: 1, zone: 12, xp: 1000, sourceItem: 6301,
        start: null, end: contact(20) }),
      quest({ id: 694, name: "Final visit", level: 1, zone: 12, xp: 1, start: contact(90), end: contact(90) }),
    ];
    data.quests = errands;
    data.questById = new Map(errands.map(q => [q.id, q]));
    const guide = await planRoute(data, { character, preferences });
    const reward = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 692);
    const use = guide.steps.findIndex(s => s.kind === "accept" && s.sourceItem === 6301);
    expect(reward).toBeGreaterThanOrEqual(0);
    expect(use).toBeGreaterThan(reward);
  });

  it("keeps a pardon ahead of a quest offered by the newly accessible faction", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    const contact = (x: number) => npc(1800 + x, 12, x, 50, "Courier");
    data.npcs[1884] = { ...contact(84), name: "Quartermaster", subname: null, level: 1, rank: 0,
      friendly: "A", reputationFaction: 72 };
    data.quests = [
      quest({ id: 691, name: "First visit", level: 1, zone: 12, xp: 30000, start: contact(90), end: contact(90) }),
      quest({ id: 692, name: "Restore access", level: 1, zone: 12, xp: 3000, start: contact(10), end: contact(85),
        reputationRewards: [{ faction: 72, amount: 100 }] }),
      quest({ id: 693, name: "Speak with the quartermaster", level: 1, zone: 12, xp: 1000, start: contact(84), end: contact(20) }),
      quest({ id: 694, name: "Final visit", level: 1, zone: 12, xp: 1, start: contact(90), end: contact(90) }),
    ];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, reputations: [
      { id: 72, name: "Stormwind", standing: 3, value: -20, min: -3000, max: 0 },
    ] }, preferences });
    const pardon = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 692);
    expect(pardon).toBeGreaterThanOrEqual(0);
    expect(guide.steps.findIndex(s => s.kind === "accept" && s.questId === 693)).toBeGreaterThan(pardon);
  });

  it("avoids a binding detour while a timed quest from the imported log is running", async () => {
    const data = dataset();
    const q = quest({ id: 326, name: "Deliver the parcel", zone: 12, level: 1, timeLimit: 3600,
      end: npc(900, 13, 50, 50, "Receiver"),
      objectives: [13, 12].map((zone, i) => ({ i, type: "talk", name: "Witness", target: i, amount: 1,
        text: null, locations: [{ zone, x: 50, y: 50 }] })),
    });
    data.quests = [q];
    data.questById = new Map([[q.id, q]]);
    data.inns = [{ id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map([[13, data.inns]]);
    const guide = await planRoute(data, {
      character: { ...character, updatedAt: new Date().toISOString(), questLog: [{ questId: q.id, title: q.name, timeLeftSeconds: 3600 }] }, preferences,
    });
    expect(guide.steps.at(-1)?.kind).toBe("turnin");
    expect(guide.steps.some(s => s.kind === "hearth")).toBe(false);
  });

  it("waits for a full cooldown after a cast even when the next objective takes over an hour", async () => {
    const data = dataset();
    const roundTrip = quest({ id: 321, name: "Shuttle", level: 1, zone: 12, objectives: [
      ...[13, 12, 13, 12].map((zone, i) => ({
        i, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone, x: 50, y: 50 }],
      })),
      { i: 4, type: "creature", name: "Wolf", target: 2, amount: 500, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
      { i: 5, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone: 13, x: 50, y: 50 }] },
    ] });
    data.quests = [roundTrip];
    data.questById = new Map([[roundTrip.id, roundTrip]]);
    data.inns = [{ id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map([[13, data.inns]]);
    const guide = await planRoute(data, { character: { ...character, hearth: "Sentinel Hill" }, preferences });
    const casts = guide.steps.filter((s) => s.kind === "hearth");
    expect(casts).toHaveLength(2);
    expect(casts[1].time! - casts[0].time!).toBeGreaterThanOrEqual(60);
    const kill = guide.steps.findIndex((s) => s.kind === "kill");
    expect(guide.steps[kill].time! - guide.steps[kill - 1].time!).toBeCloseTo(500 * 8 / 60);
    expect(guide.steps.indexOf(casts[1])).toBeGreaterThan(kill);
  });

  it("retains actual walking and work at every local quest after polishing", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    data.quests = [94, 6, 86, 14, 78, 22, 70, 30].map((x, i) => {
      const giver = npc(4000 + i, 12, x, 50, "Giver");
      return quest({ id: 340 + i, name: `Errand ${i}`, level: 1, zone: 12, start: giver, end: giver,
        xp: 10 ** ((8 - i) / 2), objectives: [{ i: 1, type: "talk", name: "Neighbor", target: i, amount: 1,
          text: null, locations: [{ zone: 12, x, y: 70 }] }] });
    });
    data.questById = new Map(data.quests.map((q) => [q.id, q]));
    const guide = await planRoute(data, { character, preferences });
    let previous = { x: 50, y: 50 };
    let elapsed = 0;
    expect(guide.steps).toHaveLength(24);
    for (const step of guide.steps) {
      if (!located(step)) throw new Error(`Missing coordinates for ${step.title}`);
      const yards = Math.hypot(step.x - previous.x, step.y - previous.y) * 20;
      const walk = yards < 45 ? 0 : 0.3 + yards / 420;
      elapsed += walk + ({ accept: 0.2, talk: 0.35, turnin: 0.25 }[step.kind as "accept" | "talk" | "turnin"]);
      expect(step.time).toBeCloseTo(elapsed, 7);
      previous = step;
    }
    expect(guide.summary.estimatedMinutes).toBeCloseTo(elapsed, 7);
  });

  it("emits and accounts for a faster same-zone flight introduced by the final quest reordering", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    const errands = [[85, 65, 10000], [45, 85, 3200], [85, 25, 1000], [25, 45, 320]];
    data.quests = errands.map(([x, y, xp], i) => {
      const giver = npc(6000 + i, 12, x, y, "Giver");
      return quest({ id: 12000 + i, name: `Errand ${i}`, level: 1, zone: 12, start: giver, end: giver, xp });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const departure = { id: 1, name: "North station", zone: 12, x: 85, y: 25 };
    const landing = { id: 2, name: "South station", zone: 12, x: 45, y: 85 };
    data.flightPoints = [departure, landing];
    data.flightById = new Map(data.flightPoints.map(station => [station.id, station]));
    data.flightByZone = new Map([[12, data.flightPoints]]);
    data.flightEdges = new Map([[departure.id, [{ to: landing.id, rideMinutes: 0.45, cost: 600 }]]]);

    let initialPickups: (number | undefined)[] = [];
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, x: 85, y: 65, flightPoints: { known: [1, 2], unavailable: [] } },
      preferences,
    }, { onLevelingComplete(state) {
      initialPickups = state.steps.filter(s => s.kind === "accept").map(s => s.questId);
      expect(state.steps.some(s => s.kind === "fly")).toBe(false);
    } });
    expect(initialPickups).toEqual([12000, 12001, 12002, 12003]);
    expect(guide.steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([12000, 12002, 12001, 12003]);
    const index = guide.steps.findIndex(s => s.kind === "accept" && s.questId === 12001);
    const previous = guide.steps[index - 2], flight = guide.steps[index - 1], pickup = guide.steps[index];
    expect(previous).toMatchObject({ kind: "turnin", questId: 12002 });
    expect(flight).toMatchObject({ kind: "fly", flightTo: landing.id, x: departure.x, y: departure.y,
      arrival: { zone: 12, x: landing.x, y: landing.y } });
    expect(flight.time! - previous.time!).toBeCloseTo(0.3 + 1 + 0.45 + 0.3);
    expect(pickup.time! - flight.time!).toBeCloseTo(0.2);
    expect(pickup.travelMinutes ?? 0).toBe(0);
    expect(guide.summary.estimatedMinutes).toBeCloseTo(guide.steps.at(-1)!.time!);
  });

  function ferryTrip() {
    const data = dataset();
    const remote = quest({ id: 311, name: "Ferry errand", level: 1, zone: 13, xp: 200,
      start: npc(3001, 13, 90, 50, "Harbormaster"), end: npc(3001, 13, 90, 50, "Harbormaster") });
    data.quests = [remote];
    data.questById = new Map([[remote.id, remote]]);
    const points = [
      { id: 1, name: "Goldshire", zone: 12, x: 50, y: 50 },
      { id: 2, name: "Dock", zone: 14, x: 50, y: 50 },
      { id: 3, name: "Sentinel Hill", zone: 13, x: 50, y: 50 },
    ];
    data.flightById = new Map(points.map((point) => [point.id, point]));
    data.flightByZone = new Map(points.map((point) => [point.zone, [point]]));
    data.flightEdges = new Map([[1, [{ to: 2, cost: 240, rideMinutes: 2.4 }]]]);
    data.flightTransports = new Map([[2, [{ from: 2, to: 3, kind: "boat", minutes: 3.7 }]]]);
    data.inns = [{ id: 295, name: "Farley", zone: 12, x: 50, y: 50 },
      { id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map(data.inns.map((inn) => [inn.zone, [inn]]));
    return data;
  }

  it("keeps each leg's elapsed time and never hearths to the departure inn", async () => {
    const guide = await planRoute(ferryTrip(), { character: { ...character, hearth: "Goldshire" }, preferences });
    expect(guide.steps.map((s) => s.kind)).toEqual(["fly", "transport", "accept", "turnin"]);
    const [fly, boat, accept, turnin] = guide.steps;
    expect(fly.time).toBeGreaterThanOrEqual(2.4);
    expect(boat.time! - fly.time!).toBeGreaterThanOrEqual(3.7 - 1e-8);
    // 0.3 min to board, 1 min overhead, 2.4 flight, 3.7 boat, 800 yards to giver.
    expect(accept.time).toBeCloseTo(0.3 + 1 + 2.4 + 3.7 + 800 / 420 + 0.2);
    expect(turnin.time! - accept.time!).toBeCloseTo(0.25);
    expect(guide.summary.levelCurve.at(-1)?.minutes).toBeCloseTo(turnin.time!);
    expect(guide.summary.estimatedMinutes).toBeCloseTo(turnin.time!);
  });

  it("replaces a whole flight and boat trip with one cast and the walk to the actual giver", async () => {
    const guide = await planRoute(ferryTrip(), { character: { ...character, hearth: "Sentinel Hill" }, preferences });
    expect(guide.steps.map((s) => s.kind)).toEqual(["hearth", "accept", "turnin"]);
    expect(guide.steps[0].title).toContain("Hearth to Sentinel Hill");
    expect(guide.steps[1].time).toBeCloseTo(0.5 + 800 / 420 + 0.2);
    expect(guide.summary.levelCurve.at(-1)?.minutes).toBeCloseTo(guide.steps[2].time!);
    expect(guide.summary.estimatedMinutes).toBeCloseTo(0.5 + 800 / 420 + 0.2 + 0.25);
  });
});

describe("post-60 one-time quest ordering", () => {
  const reputationQuest = (id: number, zone: number, amount: number, fields: Partial<Quest> = {}) =>
    quest({ id, name: `Quest ${id}`, zone, minLevel: 60, level: 60, reputationRewards: [{ faction: 72, amount }], ...fields });

  async function run(quests: Quest[], questLog: CharacterProfile["questLog"] = [],
    goals: PlanPreferences["reputationGoals"] = [{ factionId: 72, target: "friendly" }]) {
    const data = dataset();
    const levelUp = quest({ id: 81000, name: "Reach level 60", level: 59, zone: 12, xp: 100 });
    data.meta.xpTable[59] = levelUp.xp;
    data.quests = [levelUp, ...quests];
    data.questById = new Map(data.quests.map((q) => [q.id, q]));
    data.children = new Map();
    return planRoute(data, {
      character: { ...character, level: 59, zone: 12, x: 50, y: 50, questLog },
      preferences: { ...preferences, targetLevel: 60, reputationGoals: goals },
    });
  }

  it("visits the nearby giver first and completes the same reward-selected work", async () => {
    const quests = [reputationQuest(81101, 13, 1300), reputationQuest(81102, 12, 950), reputationQuest(81103, 13, 750)];
    const guide = await run(quests);
    const turnIns = guide.steps.filter((s) => s.kind === "turnin" && s.questId !== 81000).map((s) => s.questId);
    expect(turnIns).toEqual([81102, 81101, 81103]);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  });

  it("relocates a whole quest when the nearest-giver tour leaves a long final trip", async () => {
    // After quests 4 and 2 finish, quest 3's giver is closest. It would
    // leave the player at x=90 with a long trip back to quest 1 at x=30.
    const legs = [[30, 10], [80, 10], [20, 90], [50, 80]];
    const guide = await run(legs.map(([giver, receiver], i) => reputationQuest(81501 + i, 12, 900 - i * 100, {
      start: npc(81501 + i, 12, giver, 50, "Giver"), end: npc(81511 + i, 12, receiver, 50, "Receiver"),
    })));
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([81000, 81504, 81502, 81501, 81503]);
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });

  it("rechecks competing alternatives before completing the next quest in a snapshot", async () => {
    const guide = await run([
      reputationQuest(81201, 13, 1000, { exclusive: [81202] }),
      reputationQuest(81202, 12, 900, { exclusive: [81201] }),
      reputationQuest(81203, 12, 800, { preAny: [81201, 81202] }),
    ]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81201, 81203]);
    expect(guide.summary.reputations[0].earned).toBe(1800);
  });

  it("returns to an earlier goal when a later standing unlocks its quest", async () => {
    const guide = await run([
      reputationQuest(81601, 12, 3000, { minRepGate: [1000, 9000] }),
      reputationQuest(81602, 12, 0, { reputationRewards: [{ faction: 1000, amount: 9000 }] }),
    ], [], [{ factionId: 72, target: "friendly" }, { factionId: 1000, target: "honored" }]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([81000, 81602, 81601]);
    expect(guide.summary.reputations.every(goal => goal.reached)).toBe(true);
    const phases = guide.steps.filter(s => s.title.startsWith("Level 60 reputation"));
    expect(phases).toHaveLength(2);
    expect(guide.steps.indexOf(phases[1])).toBeGreaterThan(guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 81602));
  });

  it("finishes a carried quest with no giver and skips missing turn-ins and infeasible timers", async () => {
    const guide = await run([
      reputationQuest(81301, 13, 1000, { end: null }),
      reputationQuest(81302, 13, 900, { timeLimit: 60, end: npc(81302, 12, 50, 50, "Receiver") }),
      reputationQuest(81303, 12, 800, { start: null }),
    ], [{ questId: 81303, title: "Quest 81303" }]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81303]);
    expect(guide.steps.some((s) => s.kind === "accept" && s.questId === 81303)).toBe(false);
    expect(guide.steps.some((s) => s.title === "No reliable Stormwind source left")).toBe(true);
    expect(guide.summary.reputations[0].earned).toBe(800);
  });

  it("keeps the incumbent when a shorter quest wave leaves a longer trip to the next goal", async () => {
    const east = npc(81401, 12, 88, 50, "East giver");
    const west = npc(81402, 12, 20, 50, "West giver");
    const guide = await run([
      reputationQuest(81401, 12, 2000, { start: east, end: east }),
      reputationQuest(81402, 12, 1000, { start: west, end: west }),
      reputationQuest(81403, 12, 0, { start: west, end: west, reputationRewards: [{ faction: 1000, amount: 3000 }] }),
    ], [], [{ factionId: 72, target: "friendly" }, { factionId: 1000, target: "friendly" }]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81401, 81402, 81403]);
    expect(guide.summary.reputations.every(goal => goal.reached)).toBe(true);
  });
});

describe("crafted quest items", () => {
  it("counts multi-item drops as yield per kill and still needs at least one kill", async () => {
    const origin = { zone: 12, x: 50, y: 50 };
    const guide = async (amount: number, yieldPerKill: number) => {
      const data = dataset();
      const giver = npc(517, 12, 50, 50, "Local scout");
      const hunt = quest({ id: 63901, name: "Tusk hunt", level: 1, zone: 12, start: giver, end: giver, xp: 100,
        objectives: [{ i: 1, type: "item", target: 64101, name: "Tusk", amount, text: null,
          locations: [{ ...origin, source: "npc", sourceId: 800, chance: yieldPerKill }] }] });
      data.quests = [hunt];
      data.questById = new Map([[hunt.id, hunt]]);
      const route = await planRoute(data, { character, preferences });
      return route.steps.find(s => s.kind === "collect")!;
    };
    const twoPerKill = await guide(10, 2);
    expect(twoPerKill.time).toBeCloseTo((await guide(5, 1)).time!);
    expect((await guide(1, 2)).time).toBeCloseTo((await guide(1, 1)).time!);
  });

  it("prices the full farm and selects ground spawns over an exceptionally rare nearby drop", async () => {
    const data = dataset();
    const mob = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 6501, chance: 0.0038 };
    const crystal = { zone: 12, x: 82, y: 84, source: "object", sourceId: 164660, chance: 1 };
    const delivery = quest({ id: 4383, name: "Crystal Ward", level: 1, zone: 12, objectives: [
      { i: 1, type: "item", target: 11186, name: "Red Power Crystal", amount: 10, text: null, locations: [mob] },
    ] });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    data.items[11186] = { id: 11186, name: "Red Power Crystal", requiredLevel: null, itemLevel: 1,
      sources: [{ type: "object", id: crystal.sourceId, chance: 1, locations: [crystal] }] };
    const run = () => planRoute(data, { character, preferences });
    const gathered = (await run()).steps.find(s => s.kind === "collect");
    expect(gathered).toMatchObject({ x: crystal.x, y: crystal.y });
    expect(gathered?.xp ?? 0).toBe(0);
    data.items[11186].sources = [];
    const farm = await run();
    const collect = farm.steps.find(s => s.kind === "collect")!;
    const accept = farm.steps.find(s => s.kind === "accept")!;
    expect(collect.time! - accept.time!).toBeGreaterThanOrEqual((10 / mob.chance) * 8 / 60);
  });

  it("prices repeat loot from the local population and keeps a guaranteed one-kill pickup", async () => {
    const data = dataset();
    const solo = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 101, chance: 1, count: 25 };
    const camp = { ...solo, sourceId: 102, x: 60 };
    const delivery = quest({ id: 606, name: "Crystal samples", level: 1, zone: 12, objectives: [
      { i: 1, type: "item", target: 3917, name: "Crystal", amount: 10, text: null, locations: [solo, camp] },
    ] });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    for (const [point, rank, lootSpawns] of [[solo, 4, 25], [camp, 0, 12]] as const) {
      data.npcs[point.sourceId] = { id: point.sourceId, name: "Mob", level: 1, rank, zone: 12,
        subname: null, friendly: null, locations: [{ ...point, lootSpawns }], respawnSeconds: 390 };
    }
    const run = async () => (await planRoute(data, { character, preferences })).steps.find(s => s.kind === "collect");
    expect(await run()).toMatchObject({ x: camp.x });
    // An ordinary named NPC can also have one slot despite many sightings.
    data.npcs[solo.sourceId].rank = 0;
    data.npcs[solo.sourceId].locations[0].lootSpawns = 1;
    expect(await run()).toMatchObject({ x: camp.x });
    // An unmapped outdoor population cannot supply an unlimited number of instant kills.
    delete data.npcs[solo.sourceId].locations[0].lootSpawns;
    delete data.npcs[solo.sourceId].respawnSeconds;
    expect(await run()).toMatchObject({ x: camp.x });
    data.npcs[solo.sourceId].respawnSeconds = 390;
    delivery.objectives[0].amount = 1;
    expect(await run()).toMatchObject({ x: solo.x });
    // A unique source still works. Three kills require two respawns after the first kill.
    delivery.objectives[0].locations = [solo];
    delivery.objectives[0].amount = 3;
    expect((await run())!.time).toBeGreaterThanOrEqual(13);
  });

  it("passes up a summoned reaper and reports a supplier's limited stock for Gyro... What?", async () => {
    const data = dataset();
    const camp = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 2676, chance: 1 };
    const shop = { zone: 12, x: 75, y: 75, source: "vendor", sourceId: 2685 };
    const city = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zoneById.set(city.id, city);
    data.npcs[2685] = { id: 2685, name: "Mazk Snipeshot", subname: null, level: 40, rank: 0,
      zone: shop.zone, friendly: "AH", locations: [shop] };
    data.items[4389] = { id: 4389, name: "Gyrochronatom", itemLevel: 34, requiredLevel: 0, crafted: true,
      sources: [{ type: "npc", id: 2676, chance: 1, locations: [camp] },
        { type: "vendor", id: 2685, chance: 0, locations: [shop], maxCount: 1 }] };
    const delivery = quest({ id: 714, name: "Gyro... What?", level: 1, zone: 12, xp: 600,
      objectives: [{ i: 1, type: "item", target: 4389, name: "Gyrochronatom", amount: 1, text: null, locations: [camp, shop] }] });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    const run = () => planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    const purchase = (await run()).steps.find(s => s.kind === "collect" && s.questId === 714);
    expect(purchase).toMatchObject({ title: "Buy Gyrochronatom from Mazk Snipeshot", x: shop.x, y: shop.y });
    expect(purchase?.detail).toContain("Limited stock");
    delivery.objectives[0].amount = 2;
    const largerPurchase = (await run()).steps.find(s => s.kind === "collect" && s.questId === 714);
    expect(largerPurchase).toMatchObject({ title: "Buy Gyrochronatom ×2 at the auction house", zone: city.id });
  });

  it.each([
    { chance: 0.0002, expected: "Buy Frost Oil at the auction house", zone: 1519 },
    { chance: 1, expected: "Collect Frost Oil", zone: 12 },
  ])("compares an actual drop chance of $chance against buying Frost Oil", async ({ chance, expected, zone }) => {
    const data = dataset();
    const stormwind = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zones.push(stormwind);
    data.zoneById.set(stormwind.id, stormwind);
    data.items["3829"] = { id: 3829, name: "Frost Oil", itemLevel: 40, requiredLevel: 30, crafted: true, sources: [] };
    const oil = quest({ id: 713, name: "Coolant Heads Prevail", level: 1, zone: 12, xp: 600,
      objectives: [{ i: 1, type: "item", target: 3829, name: "Frost Oil", amount: 1, text: null,
        locations: [{ zone: 12, x: 50, y: 50, source: "npc", sourceId: 2640, chance }] }] });
    data.quests = [oil];
    data.questById = new Map([[oil.id, oil]]);
    const guide = await planRoute(data, { character, preferences });
    const step = guide.steps.find(s => s.questId === oil.id && s.kind === "collect");
    expect(step).toMatchObject({ title: expected, zone, objectiveRefs: [{ questId: 713, index: 1, name: "Frost Oil" }] });
    if (chance < 1) {
      expect(step?.detail).toContain("Alchemy");
      expect(step?.xp ?? 0).toBe(0);
    }
  });

  it("sends a crafted item objective to an auction house", async () => {
    const data = dataset();
    const stormwind = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zoneById.set(stormwind.id, stormwind);
    data.items = {
      "2868": { id: 2868, name: "Patterned Bronze Bracers", itemLevel: 25, requiredLevel: 20, crafted: true, sources: [] },
    };
    const questWithCraft = quest({
      id: 300,
      name: "Stone Is Better than Cloth",
      level: 1,
      zone: 12,
      xp: 100,
      objectives: [{ i: 1, type: "item", target: 2868, name: "Patterned Bronze Bracers", amount: 1, text: null, locations: [] }],
    });
    data.quests = [questWithCraft];
    data.questById = new Map([[questWithCraft.id, questWithCraft]]);
    data.children = new Map();
    const guide = await planRoute(data, { character, preferences });
    const buy = guide.steps.find((step) => step.questId === questWithCraft.id && step.kind === "collect");
    expect(buy?.title).toBe("Buy Patterned Bronze Bracers at the auction house");
    expect(buy?.detail).toContain("auction house");
    expect(buy?.xp ?? 0).toBe(0);
    expect(guide.summary.xpBreakdown.mobs).toBe(0);
  });

  it("does not buy a bound quest item that shares its name with a spell", async () => {
    const data = dataset();
    data.zoneById.set(1519, { ...data.zones[0], id: 1519, name: "Stormwind" });
    const crystal = { id: 11562, name: "Crystal Restore", itemLevel: 55, requiredLevel: 0, sources: [],
      crafted: true, auctionRestricted: true };
    data.items[crystal.id] = crystal;
    const task = quest({ id: 300, name: "Deliver the crystal", level: 1, zone: 12, xp: 100,
      objectives: [{ i: 1, type: "item", target: crystal.id, name: crystal.name, amount: 1, text: null, locations: [] }] });
    data.quests = [task];
    data.questById = new Map([[task.id, task]]);
    for (const count of [0, 1]) {
      const guide = await planRoute(data, { character: { ...character, bagItems: { [crystal.id]: count } }, preferences });
      expect(guide.steps.some(step => step.questId === task.id && step.kind === "collect")).toBe(false);
      expect(guide.steps.some(step => step.questId === task.id && step.kind === "turnin")).toBe(count === 1);
    }
  });
});

describe("anytime optimizer", () => {
  it("tries alternative reputation orders and both deterministic lookahead routes on one search lane", () => {
    const search = new RouteSearch(17);
    expect(search.initial().batchLookahead).toBeUndefined();
    expect(search.next()).toMatchObject({ batchLookahead: "late", reputationSeed: 0 });
    expect(search.next()).toMatchObject({ batchLookahead: "full", exactDungeonStops: true });
    expect(search.next().variation?.jitter).toBe(0.35);
  });

  it("repairs a saved route from a bounded checkpoint, retaining its prefix and quest eligibility", async () => {
    const data = dataset();
    data.quests = Array.from({ length: 300 }, (_, i) => quest({ id: 500 + i, name: String(i), level: 1, zone: 12, xp: 1 }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const generate = createRoutePlanner(data, { character, preferences: { ...preferences, targetLevel: 60 } });
    const search = new RouteSearch(17);
    const initial = search.initial();
    const guide = await generate({ ...initial, background: true });
    search.observe(scoreRoute(guide));
    expect(initial.trace!.checkpoints.length).toBeLessThanOrEqual(32);
    expect(initial.trace!.checkpoints.at(-1)!.at).toBeGreaterThan(250);

    let incumbent = guide;
    for (let trial = 0; trial < 3; trial++) {
      const candidate = await generate({ ...search.next(), background: true });
      if ((search.observe(scoreRoute(candidate)) ?? 0) > 0) incumbent = candidate;
    }
    const branch = search.next();
    const cut = branch.repair!.at;
    expect(branch.repair!.checkpoint.at).toBeGreaterThan(0);
    const snapshot = structuredClone(incumbent);
    const before = incumbent.steps.filter(s => s.kind === "turnin").map(s => s.questId);
    const repaired = await generate({ ...branch, background: true });
    const after = repaired.steps.filter(s => s.kind === "turnin").map(s => s.questId);
    expect(after.slice(0, cut)).toEqual(before.slice(0, cut));
    expect(after[cut]).not.toBe(before[cut]);
    expect(new Set(after)).toEqual(new Set(before));
    expect(after).toHaveLength(300);
    expect(incumbent).toEqual(snapshot);
  });

  it("discards checkpoints past the first early farm in a winning replay", async () => {
    const data = dataset();
    data.quests = [
      quest({ id: 9800, name: "Close the rank window", level: 1, zone: 12, xp: 200,
        reputationRewards: [{ faction: 72, amount: 6000 }] }),
      ...Array.from({ length: 24 }, (_, i) => quest({ id: 9801 + i, name: String(i), level: 1, zone: 12, xp: 22 })),
    ];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [{ creatureId: 9900, name: "Rank-limited farm", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] }];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2995, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 3, reputationGoals: [{ factionId: 72, target: "honored" as const }] },
    };
    const search = new RouteSearch(1);
    const options = search.initial();
    const guide = await createRoutePlanner(data, request)({ ...options, background: true });
    expect(guide.summary.reputations[0].reached).toBe(true);
    expect(guide.summary.questCount).toBeGreaterThan(10);
    expect(options.trace!.checkpoints.map(point => point.at)).toEqual([0]);
    expect(options.trace!.branches).toEqual([0]);
    search.observe(scoreRoute(guide));
    // A single valid branch still gets a repair. The remaining search can
    // explore new routes even if the same rescued incumbent survives.
    search.next();
    search.next();
    expect(search.next().variation).toBeDefined();
    expect(search.next().repair?.at).toBe(0);
    expect(search.next().variation).toBeDefined();
  });

  it("protects progress on each requested standing and ignores rewards beyond the target", async () => {
    const base = await planRoute(dataset(), { character, preferences });
    function score(minutes: number, first: number, second: number) {
      const reputations = [first, second].map((earned, index) => ({
        factionId: index + 1, name: String(index), target: "friendly" as const, targetPoints: 3000,
        standing: "neutral" as const, earned, reached: earned >= 3000,
      }));
      return scoreRoute({ ...base, summary: { ...base.summary, estimatedMinutes: minutes, reputations } });
    }
    const incumbent = score(100, 3000, 2000);
    expect(betterRoute(score(80, 3500, 1900), incumbent)).toBe(false);
    expect(betterRoute(score(70, 2900, 2500), incumbent)).toBe(false);
    expect(betterRoute(score(120, 3000, 2200), incumbent)).toBe(true);
    expect(betterRoute(score(80, 3000, 2000), score(100, 3500, 2000))).toBe(true);
    expect(betterRoute({ ...incumbent, minutes: 99.9, quests: 1 }, incumbent)).toBe(true);
  });

  it("prefers a higher level among incomplete guides and can start a reputation guide at 60", async () => {
    const guide = await planRoute(dataset(), { character, preferences: { ...preferences, targetLevel: 60 } });
    const score = scoreRoute(guide);
    expect(betterRoute({ ...score, level: 12, minutes: 90 }, { ...score, level: 10, minutes: 45 })).toBe(true);
    const capped = await planRoute(dataset(), { character: { ...character, level: 60 }, preferences: { ...preferences, targetLevel: 60 } });
    expect(scoreRoute(capped).reached).toBe(true);
    expect(capped.preferences.targetLevel).toBe(60);
  });

  it("returns a usable best route and a score", async () => {
    const result = await optimizeRoute(dataset(), { character, preferences }, { maxRuns: 2, timeBudgetMs: 500 });
    expect(result.guide.steps.length).toBeGreaterThan(0);
    expect(result.runs).toBeGreaterThanOrEqual(1);
    expect(result.score.minutes).toBeGreaterThan(0);
    expect(result.score.steps).toBe(result.guide.steps.length);
  });

  it("scores a finished route above an unfinished one", async () => {
    const finished = await planRoute(dataset(), { character, preferences });
    const unfinished = await planRoute(dataset(), {
      character,
      preferences: { ...preferences, targetLevel: 60 },
    });
    expect(scoreRoute(finished).reached).toBe(true);
    expect(scoreRoute(unfinished).reached).toBe(false);
  });

  it("falls back to a single search when workers are unavailable", async () => {
    const result = await optimizeRouteParallel(dataset(), { character, preferences }, { maxRuns: 2, timeBudgetMs: 400 });
    expect(result.guide.steps.length).toBeGreaterThan(0);
    expect(result.runs).toBeGreaterThanOrEqual(1);
  });

  it("gives the local variation search its full budget after a slow first route", async () => {
    const realNow = Date.now.bind(Date);
    let delay = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() + delay);
    try {
      const result = await optimizeRoute(dataset(), { character, preferences }, {
        timeBudgetMs: 2_000, maxRuns: 2,
        onProgress: () => { delay = 30_000; },
      });
      expect(result.runs).toBe(2);
    } finally { clock.mockRestore(); }
  });

  it("pauses and resumes the variation search", async () => {
    let control: { pause: () => void; resume: () => void } | null = null;
    let runs = 0;
    const search = optimizeRoute(dataset(), { character, preferences }, {
      maxRuns: 100,
      timeBudgetMs: 800,
      onRuns: (count) => {
        runs = count;
      },
      onControl: (next) => {
        control = next;
      },
    });
    for (let index = 0; index < 100 && !control; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(control).not.toBeNull();
    control!.pause();
    const pausedRuns = runs;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(runs).toBe(pausedRuns);
    control!.resume();
    const result = await search;
    expect(result.runs).toBeGreaterThan(pausedRuns);
  });
});

describe("quest log", () => {
  it("keeps pickup limits across file and addon exports and rejects out-of-range settings", async () => {
    const limits = { questBatchSize: 4, advancePickupReserve: 0 };
    const guide = await planRoute(dataset(), { character, preferences: { ...preferences, ...limits, targetLevel: 2 } });
    for (const saved of [guideFromFile(guideToFile(guide)), readAddonRoute(encodeGuide(guide)).guide]) {
      expect(saved.preferences).toMatchObject(limits);
    }
    for (const invalid of [{ questBatchSize: 0 }, { questBatchSize: 2.5 }, { advancePickupReserve: -1 }, { advancePickupReserve: 41 }]) {
      const bad = { ...guide, preferences: { ...guide.preferences, ...invalid } };
      expect(() => guideFromFile(guideToFile(bad))).toThrow();
      expect(() => readAddonRoute(encodeGuide(bad))).toThrow();
    }
  });

  it("takes an independent quest before leaving a shared giver for a different camp", async () => {
    const data = dataset();
    const giver = npc(11548, 12, 50, 50, "Loh'atu");
    const fieldQuest = (id: number, name: string, x: number) => quest({ id, name, level: 1, zone: 12,
      start: giver, end: giver, objectives: [{ i: 1, type: "creature", target: id, name: "Target", amount: 2,
        text: null, locations: [{ zone: 12, x, y: 50 }] }] });
    const first = fieldQuest(5535, "Spiritual Unrest", 60);
    first.xp = 700;
    const second = fieldQuest(5536, "A Land Filled with Hatred", 78);
    data.quests = [first, second];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.meta.xpTable = Array(61).fill(10000);
    const route = (occupied: number) => planRoute(data, {
      character: { ...character, zone: 12, x: 50, y: 50,
        questLog: Array.from({ length: occupied }, (_, i) => ({ title: `Occupied ${i}` })) },
      preferences: { ...preferences, targetLevel: 2 },
    });
    const orders = (guide: Guide) => guide.steps.filter(s => s.questId).map(s => [s.kind, s.questId]);
    const together = await route(38);
    expect(orders(together).slice(0, 2)).toEqual([["accept", first.id], ["accept", second.id]]);
    expect(orders(together).filter(([kind]) => kind === "turnin")).toEqual([["turnin", first.id], ["turnin", second.id]]);
    const request = { character: together.character, preferences: together.preferences };
    expect((await planRoute(data, request, { replay: together.replayRecipe })).steps).toEqual(together.steps);
    const legacy = await planRoute(data, request, { replay: { ...together.replayRecipe!, earlyQuestPickups: undefined } });
    expect(orders(legacy).slice(0, 2)).toEqual([["accept", first.id], ["kill", first.id]]);
    expect(together.steps.at(-1)?.time).toBe(legacy.steps.at(-1)?.time);
    expect(orders(await route(39)).slice(0, 4)).toEqual([
      ["accept", first.id], ["kill", first.id], ["turnin", first.id], ["accept", second.id],
    ]);
    second.preAny = [first.id];
    expect(orders(await route(0)).slice(0, 4)).toEqual([
      ["accept", first.id], ["kill", first.id], ["turnin", first.id], ["accept", second.id],
    ]);
    second.preAny = [];
    second.timeLimit = 3600;
    expect(orders(await route(0)).slice(0, 4)).toEqual([
      ["accept", first.id], ["kill", first.id], ["turnin", first.id], ["accept", second.id],
    ]);
  });

  it.each([undefined, 1, 3, 11, 40])("limits overlapping outdoor quests to the selected batch size of %s", async questBatchSize => {
    const data = dataset();
    const hunt = data.quests[0];
    data.quests = Array.from({ length: 11 }, (_, i) => ({ ...hunt, id: 600 + i, name: `Wolf hunt ${i}` }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.children.clear();
    data.meta.xpTable = Array(61).fill(3000);
    const request = { character, preferences: { ...preferences, targetLevel: 2, questBatchSize, advancePickupReserve: 40 } };
    const guide = await planRoute(data, request);
    const firstTrip = (route: Guide) => route.steps.slice(0, route.steps.findIndex(s => s.kind === "kill"))
      .filter(s => s.kind === "accept").map(s => s.questId);
    const pickups = firstTrip(guide);
    expect(pickups).toHaveLength(Math.min(questBatchSize ?? 10, 11));
    const work = decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "kill");
    if (pickups.length > 1) expect(work?.objectiveRefs?.map(ref => ref.questId)).toEqual(pickups);
    expect(guide.replayRecipe?.questBatchSize).toBe(questBatchSize ?? 10);
    expect((await planRoute(data, request, { replay: guide.replayRecipe })).steps).toEqual(guide.steps);

    if (questBatchSize !== undefined) return;
    // Previously saved guides must still reproduce their five-quest trip when edited.
    const legacy = { ...guide.replayRecipe!, preferences, questBatchSize: undefined,
      actions: [{ ...guide.replayRecipe!.actions[0], last: 11, questIds: [600, 601, 602, 603, 604] }] };
    expect(firstTrip(await planRoute(data, request, { replay: legacy }))).toHaveLength(5);
  });

  it("uses the last quest-log slot for one overlapping pickup at a time", async () => {
    const data = dataset();
    const first = data.quests[0];
    const second = { ...first, id: 601, name: "More Wolves" };
    data.quests = [first, second];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.meta.xpTable = Array(61).fill(3000);
    const occupied = Array.from({ length: 39 }, (_, i) => ({ title: `Other quest ${i}` }));
    const route = (questLog: CharacterProfile["questLog"]) => planRoute(data, {
      character: { ...character, questLog }, preferences: { ...preferences, targetLevel: 2 },
    });
    const oneFree = await route(occupied);
    expect(oneFree.steps.filter(s => s.kind === "accept" || s.kind === "turnin").map(s => s.kind))
      .toEqual(["accept", "turnin", "accept", "turnin"]);
    expect((await route([...occupied, { title: "Another quest" }])).steps.some(s => s.questId)).toBe(false);
    const full = await route([...occupied, { questId: first.id, title: first.name }]);
    expect(full.steps.filter(s => s.kind === "accept" || s.kind === "turnin").map(s => [s.kind, s.questId]))
      .toEqual([["turnin", first.id], ["accept", second.id], ["turnin", second.id]]);
  });

  it("does not send the player back to accept a quest already in the log", async () => {
    const guide = await planRoute(dataset(), {
      character: { ...character, questLog: [{ title: "Wolves", questId: 1 }] },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "accept" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "kill" && step.questId === 1)).toBe(true);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === 1)).toBe(true);
  });

  it("leaves only the turn-in for a quest whose objectives are done", async () => {
    const guide = await planRoute(dataset(), {
      character: {
        ...character,
        questLog: [{ title: "Wolves", questId: 1, objectives: [{ text: "Wolf slain", done: true }] }],
      },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "accept" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "kill" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === 1)).toBe(true);
  });

  it("ticks the accept and objective steps when syncing a ready quest", async () => {
    const data = dataset();
    const guide = await planRoute(data, { character, preferences });
    const profile: CharacterProfile = {
      ...character,
      questLog: [{ title: "Wolves", questId: 1, objectives: [{ text: "Wolf slain", done: true }] }],
    };
    const applied = applyProfile(data, guide, createProgress(guide, profile), profile);
    const wolves = guide.steps.filter((step) => step.questId === 1);
    const accept = wolves.find((step) => step.kind === "accept");
    const kill = wolves.find((step) => step.kind === "kill");
    const turnin = wolves.find((step) => step.kind === "turnin");
    expect(accept && applied.completed).toContain(accept!.id);
    expect(kill && applied.completed).toContain(kill!.id);
    expect(applied.completed).not.toContain(turnin!.id);
  });

  it("syncs each participant's objective in a shared stop", async () => {
    const data = dataset();
    const guide = await planRoute(data, { character, preferences });
    const kill = guide.steps.find(s => s.kind === "kill")!;
    guide.steps = [{ ...kill, id: "camp", questId: 1, objectiveRefs: [
      { questId: 1, index: 1, name: "Wolf" }, { questId: 2, index: 1, name: "Fang" },
    ] }, { ...kill, id: "buy", kind: "collect", questId: 2,
      shoppingItem: { id: 127, bagTarget: 6 }, objectiveRefs: [{ questId: 2, index: 1, name: "Fang" }] }];
    const entry = { title: "Follow Up", questId: 2, readyForTurnIn: false,
      objectives: [{ text: "Other task", done: true }, { text: "Fang: 1/3", done: false }] };
    const profile: CharacterProfile = { ...character, source: "addon", questsDone: [1], questLog: [entry], bagItems: { 127: 3 } };
    const sync = () => applyProfile(data, guide, createProgress(guide), profile);
    expect(sync().completed).toEqual([]);
    entry.objectives[1] = { text: "3/3 Fang", done: true };
    expect(sync().completed).toEqual(["camp"]);
    entry.readyForTurnIn = true;
    expect(sync().completed).toEqual(["camp"]);
    profile.bagItems![127] = 6;
    expect(sync().completed).toEqual(["camp", "buy"]);
    profile.bagItems = {};
    profile.questLog = [];
    profile.questsDone = [1, 2];
    expect(sync().completed).toEqual(["camp", "buy"]);
  });

  it("syncs reached current reputation farms from known standings and stops at the next unfinished action", async () => {
    const data = dataset();
    const guide = await planRoute(data, { character, preferences });
    const step = { id: "past", kind: "travel" as const, title: "Travel", zone: 33, zoneName: "Stranglethorn Vale", x: 42, y: 45 };
    const farm = (id: string, points: number) => ({ ...step, id, kind: "reputation" as const,
      killTarget: 660, reputationTarget: { faction: 21, name: "Booty Bay", points } });
    guide.steps = [step, { ...step, id: "report", kind: "turnin", questId: 111 }, farm("a", -750), farm("b", 0),
      { ...step, id: "travel" }, farm("future", 0)];
    const profile: CharacterProfile = { ...character, source: "addon", questsDone: [111],
      reputations: [{ id: 21, name: "Booty Bay", standing: 4, value: 0, min: 0, max: 3000 }] };
    const progress = { ...createProgress(guide), currentStepId: "report", completed: ["past"] };
    const synced = applyProfile(data, guide, progress, profile);
    expect(synced.completed).toEqual(["past", "report", "a", "b"]);
    expect(synced.currentStepId).toBe("travel");
    expect(applyProfile(data, guide, synced, { ...profile, reputations: [] }).completed).toEqual(synced.completed);
    const missingValue = parseProfile(JSON.stringify({ ...profile, reputations: [{ id: 21, name: "Booty Bay" }] }), data);
    for (const snapshot of [missingValue, { ...profile, reputations: [] }, { ...profile, source: "manual" as const },
      { ...profile, reputations: [{ ...profile.reputations![0], value: -751 }] }]) {
      expect(applyProfile(data, guide, progress, snapshot).currentStepId).toBe("a");
    }
    const old = { ...guide, steps: [{ ...farm("legacy", 0), reputationTarget: undefined }, farm("future", 0)] };
    expect(applyProfile(data, old, createProgress(old), profile).completed).toEqual([]);
  });

  it("turns in a completed dungeon quest outside the dungeon when that dungeon is not selected", async () => {
    const base = dataset();
    const giver = npc(4242, 12, 50, 50, "Rigglefuzz");
    const powerStones = quest({
      id: 2418,
      name: "Power Stones",
      level: 36,
      minLevel: 30,
      zone: 12,
      area: 99,
      xp: 3500,
      objectives: [
        { i: 1, type: "item", target: 8009, name: "Dentrium Power Stone", amount: 8, text: null, locations: [] },
      ],
      start: giver,
      end: giver,
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [99],
      levelMin: 38,
      levelMax: 47,
      quests: [powerStones.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [powerStones],
      questById: new Map([[powerStones.id, powerStones]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: powerStones.name, questId: powerStones.id, objectives: [{ text: "Dentrium Power Stone", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46, dungeons: [] },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === powerStones.id)).toBe(true);
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("does not send the player inside an unselected dungeon for a ready turn-in", async () => {
    const base = dataset();
    const inside = {
      ...npc(4242, 12, 50, 50, "Dungeon Boss"),
      area: 99,
      locations: [{ zone: 12, x: 50, y: 50, area: 99 }],
    };
    const dungeonQuest = quest({
      id: 2419,
      name: "Dungeon Turn-In",
      level: 36,
      zone: 12,
      area: 99,
      objectives: [{ i: 1, type: "item", target: 1, name: "Stone", amount: 1, text: null, locations: [] }],
      start: inside,
      end: inside,
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [99],
      levelMin: 38,
      levelMax: 47,
      quests: [dungeonQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [dungeonQuest],
      questById: new Map([[dungeonQuest.id, dungeonQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: dungeonQuest.name, questId: dungeonQuest.id, objectives: [{ text: "Stone", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46, dungeons: [] },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === dungeonQuest.id)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("does not invent a location for a quest with no start or end data", async () => {
    const data = dataset();
    const unknown = quest({
      id: 610,
      name: "Unknown Start",
      level: 10,
      zone: 12,
      xp: 1000,
      start: null,
      end: null,
    });
    data.quests = [unknown];
    data.questById = new Map([[unknown.id, unknown]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    expect(guide.steps.some((step) => step.questId === unknown.id)).toBe(false);
  });

  it("starts an item-started quest at the item's drop source", async () => {
    const data = dataset();
    data.items["9001"] = {
      id: 9001,
      name: "Ancient Key",
      itemLevel: 1,
      requiredLevel: 1,
      sources: [{ type: "npc", id: 5000, chance: 1, locations: [{ zone: 12, x: 40, y: 40, count: 1 }] }],
    };
    const lootQuest = quest({
      id: 602,
      name: "Key Quest",
      level: 10,
      zone: 12,
      xp: 1000,
      sourceItem: 9001,
      start: null,
      end: npc(5001, 12, 50, 50, "Turn-in NPC"),
    });
    data.quests = [lootQuest];
    data.questById = new Map([[lootQuest.id, lootQuest]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    const loot = guide.steps.find((step) => step.kind === "accept" && step.questId === lootQuest.id);
    expect(loot?.title).toBe("Loot: Key Quest");
    expect(loot?.x).toBe(40);
    expect(loot?.y).toBe(40);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === lootQuest.id)).toBe(true);
  });

  it("turns in a carried quest with a known end but no start", async () => {
    const data = dataset();
    const end = npc(4243, 12, 50, 50, "Turn-in NPC");
    const carried = quest({
      id: 611,
      name: "Carried Quest",
      level: 10,
      zone: 12,
      xp: 1000,
      start: null,
      end,
    });
    data.quests = [carried];
    data.questById = new Map([[carried.id, carried]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 10,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: carried.name, questId: carried.id, objectives: [{ text: "Done", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 11 },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === carried.id)).toBe(true);
  });

  it("turns in a grey ready quest when the player is at the NPC", async () => {
    const base = dataset();
    const oldQuest = quest({
      id: 2420,
      name: "Old Quest",
      level: 1,
      zone: 12,
      objectives: [{ i: 1, type: "item", target: 1, name: "Old Token", amount: 1, text: null, locations: [] }],
    });
    const data: Dataset = {
      ...base,
      quests: [oldQuest],
      questById: new Map([[oldQuest.id, oldQuest]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: oldQuest.name, questId: oldQuest.id, objectives: [{ text: "Old Token", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46 },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === oldQuest.id)).toBe(true);
  });
});

describe("city flight routing", () => {
  it("boards a taxi from a city to the next region", async () => {
    const base = dataset();
    const city: Zone = { ...base.zones[0], id: 1638, name: "Thunder Bluff", continent: 1, centerX: 50, centerY: 50 };
    const mulgore: Zone = { ...base.zones[0], id: 215, name: "Mulgore", continent: 1, centerX: 50, centerY: 50 };
    const desolace: Zone = { ...base.zones[0], id: 405, name: "Desolace", continent: 1, centerX: 50, centerY: 50 };
    const desolaceQuest = quest({
      id: 99,
      name: "Desolace Quest",
      level: 10,
      zone: 405,
      xp: 5000,
      start: npc(990, 405, 50, 50, "Giver"),
      end: npc(990, 405, 50, 50, "Giver"),
    });
    const thunderBluff: FlightPoint = { id: 22, name: "Thunder Bluff, Mulgore", zone: 215, x: 39.8, y: 35.69 };
    const shadowprey: FlightPoint = { id: 38, name: "Shadowprey Village, Desolace", zone: 405, x: 21.56, y: 74.04 };
    const flightPoints = [thunderBluff, shadowprey];
    const flightLinks: FlightLink[] = [[22, 38, 530], [38, 22, 530]];
    const flightById = new Map(flightPoints.map((point) => [point.id, point]));
    const flightByZone = new Map<number, FlightPoint[]>();
    for (const point of flightPoints) {
      const list = flightByZone.get(point.zone) ?? [];
      list.push(point);
      flightByZone.set(point.zone, list);
    }
    const flightEdges = new Map<number, { to: number; cost: number }[]>();
    for (const [from, to, cost] of flightLinks) {
      const list = flightEdges.get(from) ?? [];
      list.push({ to, cost });
      flightEdges.set(from, list);
    }
    const zones = [...base.zones, city, mulgore, desolace];
    const data: Dataset = {
      ...base,
      zones,
      quests: [desolaceQuest],
      zoneById: new Map(zones.map((zone) => [zone.id, zone])),
      questById: new Map([[desolaceQuest.id, desolaceQuest]]),
      flightPoints,
      flightLinks,
      flightById,
      flightByZone,
      flightEdges,
      flightTransports: new Map(),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 1638, zoneName: "Thunder Bluff", x: 41.3, y: 60.11 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    const fly = guide.steps.find((step) => step.kind === "fly");
    expect(fly?.title).toContain("Shadowprey");
    expect(fly?.detail).toContain("Thunder Bluff");
  });
});

describe("dungeon level gating", () => {
  function dungeonDataset(giverZone = 12) {
    const base = dataset();
    const dungeonQuest = quest({
      id: 200,
      name: "Dungeon Quest",
      level: 13,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(2000, giverZone, 50, 50, "Giver"),
      end: npc(2000, giverZone, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [dungeonQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [dungeonQuest],
      questById: new Map([[dungeonQuest.id, dungeonQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    return { data, dungeon };
  }

  it("awards dungeon quest XP only when the turn-in can be located", async () => {
    const { data, dungeon } = dungeonDataset();
    const missing = data.questById.get(200)!;
    missing.end = null;
    const guide = await planRoute(data, { character: { ...character, level: 13 },
      preferences: { ...preferences, targetLevel: 14, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } });
    expect(guide.steps.flatMap(s => s.questRewards ?? []).some(q => q.id === missing.id)).toBe(false);
  });

  it("pays each dungeon quest at its actual hand-in level, including a second quest in the same clear", async () => {
    const { data, dungeon } = dungeonDataset(13);
    data.meta.xpTable = Array(61).fill(1000);
    const first = data.quests[0];
    const second = { ...first, id: 201, name: "Second field report" };
    data.quests.push(second);
    data.questById.set(second.id, second);
    dungeon.quests.push(second.id);
    const request = { character: { ...character, level: 17, xp: 700, zone: 12 }, preferences: {
      ...preferences, targetLevel: 19, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } };
    const guide = await planRoute(data, request);
    const run = guide.steps.find(s => s.kind === "dungeon")!;
    const deliveries = guide.steps.filter(s => s.kind === "turnin");
    expect(run.xp).toBe(240);
    expect(deliveries.map(s => [s.level, s.xp])).toEqual([[17, 1000], [18, 800]]);
    expect(run.questRewards?.map(r => [r.id, r.xp])).toEqual(deliveries.map(s => [s.questId, s.xp]));
    expect(guide.summary.xpBreakdown).toMatchObject({ dungeons: 240, quests: 1800 });
    expect(guide.summary.totalXp).toBe(2040);
    const encoded = decodeGuide(encodeGuide(guide)).steps;
    expect(encoded.find(s => s.kind === "dungeon")?.questRewards).toEqual(run.questRewards);
  });

  it("counts only new dungeon pickups against the remaining quest-log slots", async () => {
    const { data, dungeon } = dungeonDataset();
    const original = data.quests[0];
    const carried = { ...original, id: 610, name: "Carried dungeon quest" };
    const other = { ...original, id: 611, name: "Another dungeon quest" };
    data.quests.push(other, carried);
    data.questById.set(carried.id, carried);
    data.questById.set(other.id, other);
    dungeon.quests.push(other.id, carried.id);
    const questLog = [...Array.from({ length: 38 }, (_, i) => ({ title: `Occupied ${i}` })),
      { title: carried.name, questId: carried.id }];
    const guide = await planRoute(data, { character: { ...character, level: 13, questLog },
      preferences: { ...preferences, targetLevel: 14, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } });
    const run = guide.steps.find(s => s.kind === "dungeon");
    expect(run?.questRewards).toHaveLength(2);
    expect(run?.questRewards?.map(q => q.id)).toContain(carried.id);
    expect(guide.steps.filter(s => s.kind === "accept")).toHaveLength(1);
  });

  it.each([
    { unresolvedRequirements: ["Captives rescued x 5"] },
    { routeRestriction: "Requires winning a battleground" },
  ])("waits for live completion of blocked work %o", async blocker => {
    const data = dataset();
    const uncertain = quest({ id: 99103, name: "Rescue captives", level: 10, zone: 12,
      ...blocker, xp: 2000 });
    data.quests = [uncertain];
    data.questById = new Map([[uncertain.id, uncertain]]);
    const log = { questId: uncertain.id, title: uncertain.name, readyForTurnIn: true,
      objectives: [{ text: "5/5 captives", done: true }] };
    const plan = (ready: boolean) => planRoute(data, { character: { ...character, level: 10, zone: 12, questLog: ready ? [log] : [] },
      preferences: { ...preferences, targetLevel: 11 } });
    expect((await plan(false)).steps.some(s => s.questId === uncertain.id)).toBe(false);
    expect((await plan(true)).steps.some(s => s.questId === uncertain.id && s.kind === "turnin")).toBe(true);
  });

  it("waits for a required dungeon's boss to become feasible at the target level", async () => {
    const { data, dungeon } = dungeonDataset();
    const hunt = data.questById.get(200)!;
    const boss = hunt.objectives[0];
    hunt.timeLimit = 3600;
    data.npcs[boss.target!] = { id: boss.target!, name: "Boss", level: 15, rank: 3, friendly: null,
      subname: null, zone: 12, locations: boss.locations };
    const easy = { ...hunt, id: 70100, name: "Scout the foyer", timeLimit: null,
      objectives: [{ ...boss, type: "object", target: 1234, name: "Inscription" }] };
    const training = quest({ id: 70101, name: "Training dispatch", level: 10, xp: 2000, zone: 13 });
    data.meta.xpTable = Array(61).fill(1000);
    data.quests.push(easy, training);
    data.questById.set(easy.id, easy);
    data.questById.set(training.id, training);
    dungeon.quests.push(easy.id);
    const guide = await planRoute(data, { character: { ...character, level: 10, zone: 12 },
      preferences: { ...preferences, targetLevel: 12, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } });
    const runs = guide.steps.filter(s => s.kind === "dungeon");
    expect(runs).toHaveLength(1);
    expect(runs[0].level).toBe(12);
    expect(runs[0].minCombatLevel).toBe(12);
    expect(runs[0].questRewards?.map(q => q.id)).toEqual(expect.arrayContaining([hunt.id, easy.id]));
    expect(guide.steps.find(s => s.kind === "accept" && s.questId === hunt.id)?.level).toBe(12);
  });

  it.each(["item", "creature"])("uses the encounter's location to assess a dungeon quest's %s objective", async type => {
    const { data, dungeon } = dungeonDataset();
    dungeon.areas = [dungeon.id];
    const hunt = data.quests[0];
    hunt.area = dungeon.id;
    const targetId = 70102;
    const sourceId = 70103;
    const den = { zone: dungeon.id, area: dungeon.id, x: 40, y: 50, source: "npc", sourceId, chance: 1 };
    const target = type === "item" ? targetId : sourceId;
    hunt.objectives = [{ i: 1, type, target, name: "Boss trophy", amount: 1, text: null, locations: [den] }];
    data.npcs[sourceId] = { id: sourceId, rank: 1, name: "Elite guard", level: 12,
      friendly: null, subname: null, zone: dungeon.id, locations: [den] };
    const request = { character: { ...character, level: 12, zone: 12 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } };
    expect((await planRoute(data, request)).steps.some(s => s.kind === "dungeon")).toBe(true);
    den.zone = 12;
    den.area = 12;
    const outdoor = await planRoute(data, request);
    expect(outdoor.steps.some(s => s.kind === "dungeon" || s.questId === hunt.id)).toBe(false);
  });

  it("waits until the character is close to the dungeon quest level", async () => {
    const { data, dungeon } = dungeonDataset();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11, dungeons: [dungeon.id] },
    });
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("keeps an accepted dungeon quest on the visit when it has turned grey", async () => {
    const { data, dungeon } = dungeonDataset(13);
    const q = data.questById.get(200)!;
    q.level = 9;
    const guide = await planRoute(data, { character: { ...character, level: 19, zone: 13,
      questLog: [{ questId: q.id, title: q.name }] },
      preferences: { ...preferences, targetLevel: 19, dungeons: [dungeon.id] } });
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards?.map(r => r.id)).toContain(q.id);
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
  });

  it("credits only dungeon quests still eligible after the previous turn-in crosses a standing gate", async () => {
    const { data, dungeon } = dungeonDataset();
    const first = data.questById.get(200)!;
    first.maxRepGate = [72, 3000];
    first.reputationRewards = [{ faction: 72, amount: 25 }];
    const second = { ...first, id: 201, name: "Second delivery" };
    data.quests.push(second);
    data.questById.set(second.id, second);
    dungeon.quests.push(second.id);
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, reputations: [
        { id: 72, name: "Stormwind", standing: 4, value: 2999, min: 0, max: 3000 },
      ] },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id],
        reputationGoals: [{ factionId: 72, target: "honored" }] },
    });
    const run = guide.steps.find(step => step.kind === "dungeon")!;
    expect(run.questRewards).toHaveLength(1);
    expect(run.xp).toBe(120);
    expect(guide.steps.filter(step => step.kind === "turnin").map(step => step.xp)).toEqual([1000]);
    expect(guide.summary.reputations[0].earned).toBe(3024);
  });

  it("runs the dungeon once the quest is within one level", async () => {
    const { data, dungeon } = dungeonDataset();
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(true);
  });

  async function dungeonStopTour(timeLimit: number | null = null, withInn = false, exactDungeonStops?: boolean, secondTimer = false) {
    const { data, dungeon } = dungeonDataset();
    dungeon.entrance = { zone: 12, x: 10, y: 50 };
    const first = data.quests[0];
    data.quests = [[20, 20], [20, 40], [20, 70], [85, 30]].map(([x, y], i) => ({
      ...first, id: 240 + i, name: `Dungeon delivery ${i}`,
      start: npc(700 + i, 12, i ? 90 : 40, 50, "Giver"),
      end: npc(710 + i, 12, x, y, "Collector"),
      timeLimit: i === 0 || (i === 1 && secondTimer) ? timeLimit : null,
    }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    dungeon.quests = data.quests.map(q => q.id);
    if (withInn) {
      const inn = { id: 610, name: "Westfall", zone: 13, x: 50, y: 50 };
      data.inns.push(inn);
      data.innByZone.set(inn.zone, [inn]);
    }
    return planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] },
    }, { exactDungeonStops });
  }

  it("visits the far dungeon givers first when that shortens the trip to the entrance", async () => {
    const guide = await dungeonStopTour();
    expect(guide.steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([241, 242, 243, 240]);
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards).toHaveLength(4);
  });

  it("shortens independent dungeon turn-ins while finishing at the same last collector", async () => {
    const guide = await dungeonStopTour();
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([242, 241, 240, 243]);
  });

  it("keeps the original pickup order for a dungeon with a timed quest", async () => {
    const guide = await dungeonStopTour(7200);
    expect(guide.steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([240, 241, 242, 243]);
  });

  it("drops only the timed delivery that expires during a dungeon run", async () => {
    const guide = await dungeonStopTour(600);
    expect(guide.steps.some(s => s.questId === 240)).toBe(false);
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards?.map(r => r.id).sort()).toEqual([241, 242, 243]);
  });

  it("takes at most one timed pickup in a batched dungeon run", async () => {
    const guide = await dungeonStopTour(7200, false, false, true);
    const rewards = guide.steps.find(s => s.kind === "dungeon")!.questRewards!.map(r => r.id);
    expect(rewards.filter(id => id === 240 || id === 241)).toHaveLength(1);
    expect(rewards).toEqual(expect.arrayContaining([242, 243]));
  });

  it("retains the original tour as a search candidate when hearth scheduling can affect the result", async () => {
    const incumbent = await dungeonStopTour(null, true);
    const alternative = await dungeonStopTour(null, true, true);
    expect(incumbent.steps.find(s => s.kind === "accept")?.questId).toBe(240);
    expect(alternative.steps.find(s => s.kind === "accept")?.questId).toBe(241);
    expect(alternative.summary.estimatedMinutes).toBeLessThan(incumbent.summary.estimatedMinutes);
  });

  it("runs a selected dungeon once, even when a later quest becomes available", async () => {
    const base = dataset();
    const first = quest({
      id: 210,
      name: "First Dungeon Quest",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3010, 12, 50, 50, "Giver"),
      end: npc(3010, 12, 50, 50, "Giver"),
    });
    const second = quest({
      id: 211,
      name: "Second Dungeon Quest",
      level: 13,
      minLevel: 13,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2002, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3011, 12, 50, 50, "Giver"),
      end: npc(3011, 12, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [first.id, second.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [first, second],
      questById: new Map([[first.id, first], [second.id, second]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 14, dungeons: [dungeon.id] },
    });
    const runs = guide.steps.filter((step) => step.kind === "dungeon");
    expect(runs.length).toBe(1);
    expect(runs[0].detail).toContain("First Dungeon Quest");
    expect(runs[0].detail).not.toContain("Second Dungeon Quest");
  });

  it("runs a required dungeon ahead of a better-scoring quest", async () => {
    const { data, dungeon } = dungeonDataset();
    const dungeonQuest = data.questById.get(200)!;
    const easy = quest({
      id: 230,
      name: "Easy Quest",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 99,
      xp: 100_000,
      start: npc(4000, 12, 50, 50, "Easy Giver"),
      end: npc(4000, 12, 50, 50, "Easy Giver"),
      objectives: [
        { i: 1, type: "creature", target: 5001, name: "Easy Mob", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
      ],
    });
    data.quests = [dungeonQuest, easy];
    data.questById = new Map([[dungeonQuest.id, dungeonQuest], [easy.id, easy]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] },
    });
    const run = guide.steps.findIndex((step) => step.kind === "dungeon");
    const easyAccept = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === easy.id);
    expect(run).toBeGreaterThanOrEqual(0);
    expect(easyAccept === -1 || run < easyAccept).toBe(true);
    expect(scoreRoute(guide, [dungeon.id]).missingMandatory).toBe(0);
  });

  it("keeps a no-objective breadcrumb out of the dungeon card", async () => {
    const base = dataset();
    const breadcrumb = quest({
      id: 201,
      name: "Breadcrumb",
      level: 12,
      zone: 12,
      area: 12,
      xp: 100,
      start: npc(3000, 12, 50, 50, "Guide"),
      end: npc(3001, 12, 50, 50, "Guide"),
    });
    const real = quest({
      id: 202,
      name: "Real Dungeon Quest",
      level: 12,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3002, 12, 50, 50, "Giver"),
      end: npc(3002, 12, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [breadcrumb.id, real.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [breadcrumb, real],
      questById: new Map([[breadcrumb.id, breadcrumb], [real.id, real]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const run = guide.steps.find((step) => step.kind === "dungeon");
    expect(run?.detail).toContain("Real Dungeon Quest");
    expect(run?.detail).not.toContain("Breadcrumb");
  });

  it("runs a no-objective item-start dungeon quest as a loot pickup", async () => {
    const base = dataset();
    const lootQuest = quest({
      id: 203,
      name: "Boss Drop",
      level: 12,
      zone: 12,
      area: 12,
      xp: 800,
      sourceItem: 5000,
      start: {
        ...npc(3004, 12, 50, 50, "Boss"),
        area: 12,
        locations: [{ zone: 12, x: 50, y: 50, area: 12 }],
      },
      end: {
        ...npc(3005, 12, 50, 50, "Collector"),
        area: 12,
        locations: [{ zone: 12, x: 50, y: 50, area: 12 }],
      },
    });
    const dungeon: Dungeon = {
      id: 100,
      name: "Loot Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [lootQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [lootQuest],
      questById: new Map([[lootQuest.id, lootQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const accept = guide.steps.find((step) => step.kind === "accept" && step.questId === lootQuest.id);
    const run = guide.steps.find((step) => step.kind === "dungeon");
    expect(accept?.title).toBe("Loot: Boss Drop");
    expect(accept?.detail).toContain("Inside Loot Dungeon");
    expect(run?.detail).toContain("Boss Drop");
  });

  it("sends the player to the dungeon quest giver before the run", async () => {
    const { data, dungeon } = dungeonDataset(12);
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const accept = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === 200);
    const run = guide.steps.findIndex((step) => step.kind === "dungeon");
    const turnin = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === 200);
    expect(accept).toBeGreaterThanOrEqual(0);
    expect(run).toBeGreaterThan(accept);
    expect(turnin).toBeGreaterThan(run);
    expect(guide.steps[accept].zone).toBe(12);
    expect(guide.steps[turnin].zone).toBe(12);
  });
});

describe("quest batching", () => {
  it("does not count a single available drop twice for two quests that turn in the same item", async () => {
    const data = dataset();
    const singleton = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 851, chance: 1 };
    const camp = { ...singleton, x: 75, sourceId: 852 };
    for (const [point, slots] of [[singleton, 1], [camp, 5]] as const) {
      data.npcs[point.sourceId] = { id: point.sourceId, name: `Mob ${point.sourceId}`, level: 1, rank: 0, zone: 12,
        friendly: null, subname: null, locations: [{ ...point, lootSpawns: slots }], respawnSeconds: 1800 };
    }
    data.quests = [8501, 8502].map(id => quest({ id, name: `Delivery ${id}`, level: 1, zone: 12,
      objectives: [{ i: 1, type: "item", target: 800, name: "Parcel", amount: 1, text: null, locations: [singleton, camp] }] }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences: { ...preferences, targetLevel: 2 } });
    const collections = guide.steps.filter(s => s.kind === "collect");
    expect(collections.flatMap(s => s.objectiveRefs?.map(ref => ref.questId)).sort()).toEqual([8501, 8502]);
    expect(collections.every(s => s.group?.startsWith("batch:"))).toBe(true);
    expect(collections.some(s => s.x === camp.x)).toBe(true);
    expect(guide.steps.find(s => s.kind === "turnin")!.time).toBeLessThan(30);
  });

  const purchases = [[3829, "Frost Oil", false], [4389, "Gyrochronatom", true]] as const;
  it.each(purchases)("keeps the purchase of item %i (%s) out of a shared kill camp", async (itemId, itemName, hasVendor) => {
    const data = dataset();
    const camp = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 2640, chance: 0.0002 };
    const merchant = { zone: 12, x: 52, y: 51 };
    const city = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zones.push(city);
    data.zoneById.set(city.id, city);
    data.items[itemId] = { id: itemId, name: itemName, itemLevel: 40, requiredLevel: 30, crafted: true,
      sources: [{ type: "npc", id: camp.sourceId, chance: camp.chance, locations: [camp] }] };
    if (hasVendor) {
      data.items[itemId].sources.push({ type: "vendor", id: 9985, chance: 0, locations: [merchant] });
      data.npcs["9985"] = { id: 9985, name: "Supplier", subname: null, level: 12, rank: 0,
        zone: merchant.zone, friendly: "AH", locations: [merchant] };
    }
    const kill = quest({ id: 9321, name: "Clear the camp", level: 1, zone: 12, objectives: [
      { i: 1, type: "creature", target: camp.sourceId, name: "Witch Doctor", amount: 2, text: null, locations: [camp] },
    ] });
    const delivery = quest({ id: 9322, name: "Bring supplies", level: 1, zone: 12, objectives: [
      { i: 1, type: "item", target: itemId, name: itemName, amount: 1, text: null, locations: [camp] },
    ] });
    data.quests = [kill, delivery];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    const buy = guide.steps.find(s => s.kind === "collect" && s.questId === delivery.id);
    expect(buy?.title).toContain(`Buy ${itemName}`);
    expect(buy?.group).toBeUndefined();
    if (hasVendor) expect([buy?.zone, buy?.x, buy?.y]).toEqual([merchant.zone, merchant.x, merchant.y]);
    const fight = guide.steps.find(s => s.kind === "kill" && s.questId === kill.id);
    expect(fight?.title).toContain("Witch Doctor");
    expect(fight?.title).not.toContain(itemName);
    expect(buy?.xp ?? 0).toBe(0);
  });

  function killReputationFixture(amounts: number[]) {
    const data = dataset();
    data.quests = amounts.map((amount, i) => quest({ id: 9100 + i, name: `Pirates ${i}`, zone: 12, level: 1,
      xp: 300, objectives: [{ i: 1, type: "creature", target: 1563, name: "Pirate", amount, text: null,
        locations: [{ zone: 12, x: 50, y: 50 }] }] }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [{ creatureId: 1563, name: "Pirate", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [
        { faction: 72, amount: 5, maxRank: 3, side: "A" }, { faction: 21, amount: -10, maxRank: 7 },
        { faction: 21, amount: 100, maxRank: 7, side: "H" },
      ] }];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2980, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [
        { factionId: 72, target: "friendly" as const }, { factionId: 21, target: "neutral" as const },
      ] },
    };
    return { data, request };
  }

  it("credits only remaining confirmed solo kills and scales awards at the level of each kill", async () => {
    const { data, request } = killReputationFixture([3]);
    // The first remaining kill levels the character and turns the pirate gray.
    data.quests[0].level = data.mobReputation[0].minLevel = 38;
    data.meta.xpTable[47] = 1000;
    request.character.level = 47;
    request.preferences.targetLevel = 48;
    request.character.xp = 999;
    request.character.reputations[0].value = 2994;
    request.character.questLog = [{ questId: 9100, title: "Pirates 0", objectives: [{ text: "1/3 Pirates slain", done: false }] }];
    const guide = await planRoute(data, request);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -20]);
    expect(guide.summary.reputations.map(r => [r.startingPoints, r.sources])).toEqual([
      [2994, [{ key: "kill/1563", name: "Pirate", points: 6 }]],
      [0, [{ key: "kill/1563", name: "Pirate", points: -20 }]],
    ]);
    expect(guide.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
    expect(guide.steps.find(s => s.kind === "kill")?.title).toContain("×2");
    expect(guide.steps.find(s => s.kind === "kill")?.xp).toBe(100);
    expect(guide.summary.xpBreakdown.mobs).toBe(100);
  });

  it("uses the new level for other mobs in the same shared quest stop", async () => {
    const { data, request } = killReputationFixture([1, 1]);
    for (const quest of data.quests) quest.level = 38;
    data.mobReputation[0].minLevel = 38;
    data.quests[1].objectives.push({ ...data.quests[1].objectives[0], i: 2, target: 1564, name: "Raider" });
    data.meta.xpTable[47] = 1000;
    request.character.level = 47;
    request.character.xp = 999;
    request.character.reputations[0].value = 2995;
    request.preferences.targetLevel = 48;
    // Both quests need the same pirate. Either species turns gray after the first kill.
    request.character.questLog = data.quests.map(q => ({ questId: q.id, title: q.name, objectives: [] }));
    const guide = await planRoute(data, request);
    const kills = guide.steps.filter(s => s.kind === "kill");
    expect(kills).toHaveLength(1);
    expect(kills[0].objectiveRefs).toHaveLength(3);
    expect(kills[0].xp).toBe(100);
    expect(guide.summary.xpBreakdown.mobs).toBe(100);
  });

  it("credits overlapping creature kills only once and excludes speculative loot and spell credit", async () => {
    const { data, request } = killReputationFixture([2, 4]);
    data.quests[0].objectives.push(
      { i: 2, type: "item", target: 567, name: "Badge", amount: 6, text: null,
        locations: [{ zone: 12, x: 50, y: 50, source: "npc", sourceId: 1563, chance: 0.1 }] },
      { i: 3, type: "spell", target: 1563, name: "Pirate", amount: 7, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
    );
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.kind === "kill")).toHaveLength(1);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -40]);
    expect(guide.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
  });

  it("keeps a rank-limited kill in its scored position when polishing local quest order", async () => {
    const { data, request } = killReputationFixture([1]);
    data.meta.xpTable[1] = 1e9;
    data.quests = [94, 6, 86, 14, 78, 22, 70, 30].map((x, i) => {
      const giver = npc(9200 + i, 12, x, 50, "Giver");
      return quest({ id: 9200 + i, name: String(i), start: giver, end: giver, zone: 12, level: 1,
        xp: 10 ** ((8 - i) / 2), objectives: [{ i: 1, type: i === 1 ? "creature" : "talk",
          target: i === 1 ? 1563 : i, amount: 1, text: null, name: String(i), locations: [{ zone: 12, x, y: 70 }] }] });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const options = new RouteSearch(1).initial();
    const guide = await planRoute(data, request, options);
    const scored = options.trace!.actions.map(action => Number(action.split("/")[1]));
    const displayed = guide.steps.filter(s => s.kind === "accept").map(s => s.questId);
    expect(new Set(displayed.slice(0, displayed.indexOf(9201)))).toEqual(new Set(scored.slice(0, scored.indexOf(9201))));
  });

  it("counts a shared creature requirement once across different batch waypoints", async () => {
    const { data, request } = killReputationFixture([2, 4]);
    data.quests[1].objectives[0].locations = [{ zone: 12, x: 80, y: 50 }];
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.kind === "kill")).toHaveLength(2);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -40]);
  });
  it("looks ahead to a nearby batch that reaches the level target sooner", async () => {
    const data = dataset();
    const quests = [91, 92, 93].map(id => quest({ id, name: "Report " + id, level: 1, zone: 12,
      xp: id === 91 ? 15000 : 100, objectives: [
        { i: 1, type: "talk", name: "Scout", amount: 1, target: id, text: null,
          locations: [{ zone: 12, x: id === 91 ? 2 : 50, y: 50 }] },
      ],
    }));
    data.quests = quests;
    data.questById = new Map(quests.map(q => [q.id, q]));
    const request = { character: { ...character, zone: 12, x: 50, y: 50 }, preferences: { ...preferences, targetLevel: 2 } };
    const greedy = await planRoute(data, request);
    const preview = await planRoute(data, request, { batchLookahead: "late" });
    expect(greedy.steps.find(s => s.kind === "accept")?.questId).toBe(91);
    expect(preview.steps.filter(s => s.kind === "accept").map(s => s.questId).sort()).toEqual([92, 93]);
    expect(preview.summary.reachedLevel).toBe(2);
    expect(preview.summary.estimatedMinutes).toBeLessThan(greedy.summary.estimatedMinutes);
  });

  it("skins only the needed corpses once when a batch also needs kills and ordinary loot", async () => {
    const source = { zone: 12, x: 50, y: 50, source: "npc" as const, sourceId: 5001, chance: 1 };
    const hunt = quest({ id: 300, name: "Hunt the wolves", zone: 12, level: 1, objectives: [
      { i: 1, type: "creature", target: 5001, name: "Wolf", amount: 10, text: null, locations: [source] },
      { i: 2, type: "item", target: 6100, name: "Fang", amount: 11, text: null, locations: [source] },
    ] });
    const skin = { ...source, chance: 0.5, skinningSkill: 1 };
    const leather = quest({ id: 301, name: "Skin the wolves", zone: 12, level: 1, objectives: [
      { i: 1, type: "item", target: 6101, name: "Hide", amount: 3, text: null, locations: [skin] },
      { i: 2, type: "item", target: 6102, name: "Fur", amount: 2, text: null, locations: [skin] },
    ] });
    const quests = [hunt, leather];
    const data: Dataset = { ...dataset(), quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
      npcs: { 5001: { id: 5001, name: "Wolf", level: 1, rank: 0, subname: null, friendly: null, zone: 12,
        respawnSeconds: 60, locations: [{ ...source, lootSpawns: 20 }] } } };
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, x: 50, y: 50, questLog: quests.map(q => ({ questId: q.id, title: q.name })),
        professions: [{ id: 393, name: "Skinning", skill: 1, max: 75 }] },
      preferences: { ...preferences, targetLevel: 2 },
    });
    const step = guide.steps[0];
    expect(step).toMatchObject({ kind: "kill", group: expect.stringContaining("batch:") });
    expect(step.objectiveRefs).toHaveLength(4);
    // Eleven fights for the fangs cover the kill quest. Six expected skins
    // cover both the hides and the fur; five further corpses need no skinning.
    expect(step.time! * 60).toBeCloseTo(11 * 8 + 6 * 2, 6);
  });

  it("accepts overlapping quests first and merges their shared work", async () => {
    const base = dataset();
    const cleanup = quest({
      id: 300,
      name: "Camp Cleanup",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      start: npc(4000, 12, 50, 50, "Camp Giver"),
      end: npc(4000, 12, 50, 50, "Camp Giver"),
      objectives: [
        { i: 1, type: "creature", target: 5001, name: "Camp Bandit", amount: 10, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
        { i: 2, type: "creature", target: 5002, name: "Camp Thief", amount: 10, text: null, locations: [{ zone: 12, x: 50, y: 51 }] },
      ],
    });
    const water = quest({
      id: 301,
      name: "Water Run",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 800,
      start: npc(4000, 12, 50, 50, "Camp Giver"),
      end: npc(4000, 12, 50, 50, "Camp Giver"),
      objectives: [
        { i: 1, type: "item", target: 6001, name: "Water Pouch", amount: 5, text: null, locations: [{ zone: 12, x: 50, y: 51, source: "npc", sourceId: 5002, chance: 0.5 }] },
      ],
    });
    const data: Dataset = {
      ...base,
      quests: [cleanup, water],
      questById: new Map([[cleanup.id, cleanup], [water.id, water]]),
      npcs: {
        ...base.npcs,
        5001: { id: 5001, name: "Camp Bandit", level: 10, rank: 0, subname: null, friendly: null, zone: 12, locations: [] },
        5002: { id: 5002, name: "Camp Thief", level: 13, maxLevel: 14, rank: 0, subname: null, friendly: null, zone: 12, locations: [] },
      },
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13 },
    });
    const acceptCleanup = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === cleanup.id);
    const acceptWater = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === water.id);
    const merged = guide.steps.findIndex(
      (step) => step.questId === cleanup.id && step.kind === "kill" && Boolean(step.title.includes("Water Pouch")),
    );
    const turninCleanup = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === cleanup.id);
    const turninWater = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === water.id);
    expect(acceptCleanup).toBeGreaterThanOrEqual(0);
    expect(acceptWater).toBeGreaterThanOrEqual(0);
    expect(merged).toBeGreaterThan(acceptCleanup);
    expect(merged).toBeGreaterThan(acceptWater);
    expect(guide.steps[merged].title).toContain("Camp Bandit");
    expect(guide.steps[merged].title).toContain("Thief");
    expect(guide.steps[merged].title).toContain("Water Pouch");
    expect(guide.steps[merged].minCombatLevel).toBe(12);
    const refs = [
      { questId: 300, index: 1, name: "Camp Bandit" },
      { questId: 300, index: 2, name: "Camp Thief" },
      { questId: 301, index: 1, name: "Water Pouch" },
    ];
    expect(guide.steps[merged].objectiveRefs).toEqual(refs);
    expect(decodeGuide(encodeGuide(guide)).steps[merged].objectiveRefs).toEqual(refs);
    expect(guideToLua([guide], guide.id)).toContain('objectives={{quest=300,index=1,name="Camp Bandit"},{quest=300,index=2,name="Camp Thief"},{quest=301,index=1,name="Water Pouch"}}');
    expect(turninCleanup).toBeGreaterThan(merged);
    expect(turninWater).toBeGreaterThan(merged);
    expect(guide.steps.filter((step) => step.kind === "kill" && step.questId === cleanup.id).length).toBe(1);
  });

  it("marks a batched collect step at a source shared by every objective", async () => {
    const base = dataset();
    const wings = quest({
      id: 600,
      name: "Wings",
      level: 1,
      zone: 12,
      xp: 100,
      start: npc(4000, 12, 20, 20, "Giver"),
      end: npc(4000, 12, 20, 20, "Giver"),
      objectives: [
        {
          i: 1,
          type: "item",
          target: 1,
          name: "Buzzard Wing",
          amount: 4,
          text: null,
          locations: [
            { zone: 12, x: 20, y: 20, source: "npc", sourceId: 100, chance: 0.05 },
            { zone: 12, x: 50, y: 50, source: "npc", sourceId: 101, chance: 1 },
          ],
        },
      ],
    });
    const gizzards = quest({
      id: 601,
      name: "Gizzards",
      level: 1,
      zone: 12,
      xp: 100,
      start: npc(4000, 12, 20, 20, "Giver"),
      end: npc(4000, 12, 20, 20, "Giver"),
      objectives: [
        {
          i: 1,
          type: "item",
          target: 2,
          name: "Buzzard Gizzard",
          amount: 5,
          text: null,
          locations: [
            { zone: 12, x: 22, y: 20, source: "npc", sourceId: 102, chance: 0.05 },
            { zone: 12, x: 50, y: 50, source: "npc", sourceId: 101, chance: 1 },
          ],
        },
      ],
    });
    const data: Dataset = {
      ...base,
      quests: [wings, gizzards],
      questById: new Map([[wings.id, wings], [gizzards.id, gizzards]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, x: 20, y: 20 },
      preferences: { ...preferences, targetLevel: 2 },
    });
    const collect = guide.steps.find(
      (step) => step.kind === "collect" && step.title.includes("Buzzard") && (step.questId === wings.id || step.questId === gizzards.id),
    );
    expect(collect).toBeDefined();
    expect(collect!.x).toBe(50);
    expect(collect!.y).toBe(50);
  });

  it("sends two collections to separate camps when their only overlap is an unrated alternative", async () => {
    const data = dataset();
    const north = { zone: 12, x: 23, y: 26, source: "npc", sourceId: 10, chance: 0 };
    const south = { zone: 12, x: 26, y: 62, source: "npc", sourceId: 20, chance: 0.3 };
    const giver = npc(555, 12, 23, 26, "Coastal Scout");
    const collect = (id: number, name: string, locations: Location[]) => quest({
      id, name, level: 1, zone: 12, start: giver, end: giver, xp: 100,
      objectives: [{ i: 1, type: "item", target: id, name, amount: 10, text: null, locations }],
    });
    data.quests = [collect(111, "Reeds", [south, north]), collect(222, "Tridents", [{ ...north, documentedLoot: true }])];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 23, y: 26 },
      preferences: { ...preferences, targetLevel: 10 } });
    const stops = guide.steps.filter(step => step.kind === "collect");
    expect(stops).toHaveLength(2);
    expect(stops).toEqual(expect.arrayContaining([
      expect.objectContaining({ questId: 111, x: 26, y: 62 }),
      expect.objectContaining({ questId: 222, x: 23, y: 26 }),
    ]));
  });
});

describe("reputation goals", () => {
  it("drops a goal that conflicts with an earlier one", () => {
    const factions = new Map<number, FactionInfo>([
      [1, { id: 1, name: "Gelkis", races: 0xff, exclusiveWith: [2] }],
      [2, { id: 2, name: "Magram", races: 0xff, exclusiveWith: [1] }],
      [3, { id: 3, name: "Argent Dawn", races: 0xff, exclusiveWith: [] }],
    ]);
    const goals = [
      { factionId: 1, target: "honored" as const },
      { factionId: 2, target: "honored" as const },
      { factionId: 3, target: "honored" as const },
    ];
    expect(filterExclusiveGoals(goals, factions).map((goal) => goal.factionId)).toEqual([1, 3]);
  });
});

describe("guide strings", () => {
  it("preserves map edges and leaves unavailable waypoint coordinates empty in both addon exports", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = { ...guide.steps[0], x: 0, y: 100 };
    guide.steps[1] = { ...guide.steps[1], x: NaN, y: -1 };
    const [edge, missing] = decodeGuide(encodeGuide(guide)).steps;
    expect([edge.x, edge.y]).toEqual([0, 100]);
    expect([missing.x, missing.y]).toEqual([undefined, undefined]);
    expect(encodeGuideText(guide).split("\n")[2].split("~").slice(4, 6)).toEqual(["", ""]);
    expect(guideToLua([guide], guide.id)).toContain("x=nil, y=nil");
  });

  it("round-trips the compact addon format", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const encoded = encodeGuide(guide);
    const decoded = decodeGuide(encoded);
    expect(decoded.name).toBe(guide.name);
    expect(decoded.steps.length).toBe(guide.steps.length);
    expect(decoded.steps[0].questName).toBe(guide.steps[0].questName);
    expect(decoded.steps[0].title).toBe(guide.steps[0].title);
  });

  it("writes current guide headers and reads both earlier clipboard formats", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const plain = encodeGuideText(guide);
    const encoded = encodeGuide(guide);
    expect(plain.startsWith("QR1~")).toBe(true);
    expect(encoded.startsWith("QRZ2:")).toBe(true);
    expect(encoded.length).toBeLessThan(encodeGuideText(guide, true).length);
    expect(decodeGuide("QRZ1:" + encodeForPrint(deflateSync(strToU8(plain))))).toEqual(decodeGuide(plain));
    expect(decodeGuide(plain).steps.length).toBe(guide.steps.length);
    const earlier = plain.replace(/^QR1~/, "WAY1~");
    expect(decodeGuide(earlier)).toEqual(decodeGuide(plain));
    expect(decodeGuide("WAYZ1:" + encodeForPrint(deflateSync(strToU8(earlier))))).toEqual(decodeGuide(plain));
  });

  it("matches LibDeflate's printable form", () => {
    expect(encodeForPrint(Uint8Array.from([0, 0, 0]))).toBe("aaaa");
    expect(encodeForPrint(Uint8Array.from([255, 255, 255]))).toBe("))))");
    expect(encodeForPrint(Uint8Array.from([1]))).toBe("ba");
    expect(Array.from(decodeForPrint("ba"))).toEqual([1]);
  });

  it("writes the character into the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain('character = { name = "Tester", realm = "" }');
  });

  it("gives a replacement itinerary independent in-game progress while keeping the library entry", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const oldLua = guideToLua([guide], guide.id);
    const revised = { ...guide, routeRevision: "new-itinerary" };
    const newLua = guideToLua([revised], guide.id);
    expect(newLua.match(/^    id = .+$/m)?.[0]).not.toBe(oldLua.match(/^    id = .+$/m)?.[0]);
    expect(newLua).toContain(`QuestRelayActive = "${guide.name}"`);
  });

  it("writes NPC targets for nameplate markers", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const accept = guide.steps.find((step) => step.kind === "accept" && step.questId === 1);
    const kill = guide.steps.find((step) => step.kind === "kill" && step.questId === 1);
    const turnin = guide.steps.find((step) => step.kind === "turnin" && step.questId === 1);
    expect(accept).toMatchObject({ npcId: 121, npcName: "Giver" });
    expect(kill).toMatchObject({ npcId: 2, npcName: "Wolf" });
    expect(turnin).toMatchObject({ npcId: 121, npcName: "Giver" });
    expect(guideToLua([guide], guide.id)).toContain('npc=121, npcName="Giver"');
  });

  it("exports each camp kill quota in both addon formats", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const killTargets = [{ npcId: 4723, npcName: "Foreman Cozzle", count: 1 }, { npcId: 674, npcName: "Miner, 100%", count: 5 }];
    guide.steps = [{ ...guide.steps[0], kind: "reputation", killTargets }];
    expect(decodeGuide(encodeGuide(guide)).steps[0].killTargets).toEqual(killTargets);
    expect(guideToLua([guide], guide.id)).toContain('killTargets={{npc=4723,name="Foreman Cozzle",count=1},{npc=674,name="Miner, 100%",count=5}}');
  });

  it("preserves dungeon quest IDs, XP and signed copper in the optional clipboard field", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const questRewards = [
      { id: 2418, name: "Power Stones, 100%: Ready~set", xp: 2450, money: 550 },
      { id: 2278, name: "The Platinum Discs", xp: 0, money: -1000 },
    ];
    guide.steps = [{ ...guide.steps[0], kind: "dungeon", title: "Run Uldaman", questRewards }];
    const plain = encodeGuideText(guide);
    const field = "2418:2450:550:Power Stones%2c 100%25%3a Ready%7eset,2278:0:-1000:The Platinum Discs";
    expect(plain.split("\n")[1].split("~")[27]).toBe(field);
    expect(decodeGuide(encodeGuide(guide)).steps[0].questRewards).toEqual(questRewards);
    expect(guideToLua([guide], guide.id)).toContain('{id=2278,name="The Platinum Discs",xp=0,money=-1000}');
    for (const invalid of ["", "0:4:3:Title", "1:-2:0:Title", "1:0:garbage:Title", "1:0:0:",
      "1:0:0:Title,1:0:0:Other", "9007199254740992:0:0:Overflow", "1:0:0:One,broken"]) {
      const step = decodeGuide(plain.replace(field, invalid)).steps[0];
      expect(step.title).toBe("Run Uldaman");
      expect(step.questRewards).toBeUndefined();
    }
  });

  it("round-trips reputation kill groups and ignores a damaged extension on older-compatible farm rows", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const killTargets = [{ npcId: 2547, npcName: "Ironpatch", count: 3 }, { npcId: 4505, npcName: "Deckhand", count: 5 }];
    const killGroups = [{ repPerKill: 12, npcIds: [2547, 2551] }, { repPerKill: 2.5, npcIds: [4505, 1565] }];
    guide.steps = [{ ...guide.steps[0], kind: "reputation", killTargets, killGroups }];
    const fields = encodeGuideText(guide).split("\n")[1].split("~");
    expect(fields[23]).toBe("12:2547:2551,2.5:4505:1565");
    expect(decodeGuide(encodeGuide(guide)).steps[0].killGroups).toEqual(killGroups);
    expect(guideToLua([guide], guide.id)).toContain("killGroups={{repPerKill=12,npcs={2547,2551}},{repPerKill=2.5,npcs={4505,1565}}}");
    for (const invalid of ["", "0:1", "Infinity:1", "5:", "5:0", "5:1.5", "5:1:1", "1:1,2:1", "5:9007199254740992", "5:1,"]) {
      const row = decodeGuide("QR1~Test~47~60\n" + [...fields.slice(0, 23), invalid].join("~")).steps[0];
      expect(row.killGroups).toBeUndefined();
      expect(row.killTargets).toEqual(killTargets);
    }
  });

  it("transfers absolute reputation targets for mixed, single and quota-free farms", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const base = { ...guide.steps[0], kind: "reputation" as const };
    const name = "Booty Bay: 100%, A~B";
    const mixed = [{ npcId: 674, npcName: "Miner", count: 5 }];
    const targets = [7245, -750, 0].map(points => ({ faction: 21, name, points }));
    guide.steps = [
      { ...base, id: "mixed", reputationTarget: targets[0], killTargets: mixed },
      { ...base, id: "single", reputationTarget: targets[1], killTarget: 10 },
      { ...base, id: "quota-free", reputationTarget: targets[2] },
      { ...base, id: "no-standing", killTarget: 4 },
    ];
    const rows = decodeGuide(encodeGuide(guide)).steps;
    expect(rows.map(s => s.reputationTarget)).toEqual([...targets, undefined]);
    expect(rows[0].killTargets).toEqual(mixed);
    const lua = guideToLua([guide], guide.id);
    for (const { points } of targets) expect(lua).toContain(`reputationTarget={faction=21,name="${name}",points=${points}}`);
    expect(lua.match(/reputationTarget=/g)).toHaveLength(3);
    const fields = encodeGuideText(guide).split("\n")[1].split("~");
    for (const invalid of ["21::Booty Bay", "0:10:Booty Bay", "21:42000.5:Booty Bay", "21:43000:Booty Bay"]) {
      fields[22] = invalid;
      const step = decodeGuide("QR1~Test~47~60\n" + fields.join("~")).steps[0];
      expect(step.reputationTarget).toBeUndefined();
      expect(step.killTargets).toEqual(mixed);
    }
  });

  it("writes quest starter items for item-started quests", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = { ...guide.steps[0], kind: "accept", sourceItem: 278744 };
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain("item=278744");
    expect(decodeGuide(encodeGuideText(guide)).steps[0].sourceItem).toBe(278744);
  });

  it("exports a saved single-objective index and leaves older batches without precise links usable", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const single = { ...guide.steps[0], kind: "collect" as const, questId: 1420, objectiveIndex: 2 };
    guide.steps = [single, { ...single, id: "batch", group: "batch:1" }];
    const plain = encodeGuideText(guide);
    const decoded = decodeGuide(plain).steps;
    expect(decoded[0].objectiveRefs).toEqual([{ questId: 1420, index: 2 }]);
    expect(decoded[1].objectiveRefs).toBeUndefined();
    expect(guideToLua([guide], guide.id).match(/objectives=\{\{quest=1420,index=2\}\}/g)).toHaveLength(1);
    const legacy = plain.split("\n").map((line, i) => i ? line.split("~").slice(0, 16).join("~") : line).join("\n");
    expect(decodeGuide(legacy).steps[0].objectiveRefs).toBeUndefined();
  });

  it("preserves projected and minimum combat levels in both addon formats and reads earlier guides", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    guide.steps = [{ ...guide.steps[0], kind: "kill", level: 60, minCombatLevel: 57 }];
    const plain = encodeGuideText(guide);
    expect(decodeGuide(encodeGuide(guide)).steps[0]).toMatchObject({ level: 60, minCombatLevel: 57 });
    expect(guideToLua([guide], guide.id)).toContain("level=60, minCombatLevel=57");
    const legacy = plain.split("\n").map((line, i) => i ? line.split("~").slice(0, 17).join("~") : line).join("\n");
    expect(decodeGuide(legacy).steps[0].level).toBeUndefined();
    expect(decodeGuide(legacy).steps[0].minCombatLevel).toBeUndefined();
  });

  it("preserves total bag targets for shopping steps in both addon formats", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const shoppingItem = { id: 4389, bagTarget: 4, quantity: 3 };
    guide.steps = [{ ...guide.steps[0], kind: "collect", shoppingItem }];
    expect(decodeGuide(encodeGuide(guide)).steps[0].shoppingItem).toEqual(shoppingItem);
    expect(guideToLua([guide], guide.id)).toContain("shoppingItem={id=4389,bagTarget=4,quantity=3}");
  });

  it("writes off-route item requirements to the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const lua = guideToLua([guide], guide.id, undefined, { 716: [[2868, 1]] });
    expect(lua).toContain("QuestRelayQuestItems = {");
    expect(lua).toContain("[716] = {{2868,1}},");
  });

  it("treats an imported guide file as a new guide with fresh progress", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const imported = guideFromFile(guideToFile(guide));
    expect(imported.id).not.toBe(guide.id);
    expect(imported.name).toBe(guide.name);
    expect(imported.steps.map((step) => step.id)).toEqual(guide.steps.map((step) => step.id));
    expect(createProgress(imported).currentStepId).toBe(imported.steps[0].id);
  });

  it("writes per-quest dungeon rewards to the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = {
      ...guide.steps[0],
      kind: "dungeon",
      questRewards: [{ id: 7028, name: "Twisted Evils", xp: 10250, money: 12345 }],
    };
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain('rewards={{id=7028,name="Twisted Evils",xp=10250,money=12345}}');
  });
});

describe("route layout", () => {
  it("scales map coordinates using the same world axes as the extracted flight points", () => {
    const data = dataset();
    data.zones[0].map!.bounds = { map: 0, minX: -300, maxX: 300, minY: -450, maxY: 450 };
    expect(zoneDistance(data, 12, { x: 0, y: 0 }, { x: 100, y: 0 })).toBe(900);
    expect(zoneDistance(data, 12, { x: 0, y: 0 }, { x: 0, y: 100 })).toBe(600);
  });

  it("does not add travel cards for movement inside one zone", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const sameZoneTravel = guide.steps.filter(
      (step, index) => index > 0 && step.kind === "travel" && guide.steps[index - 1].zone === step.zone,
    );
    expect(sameZoneTravel).toEqual([]);
  });
});

describe("character profiles", () => {
  // Encoded with the addon's bundled LibDeflate, including both JSON-escaped and literal UTF-8.
  const luaProfile = "QRPZ1:RALYlXCtvjRukQ8JPudmi1KushLsoNelUyLSYqDuQOetovWmYj1YsnhLSYeJ0rPQYpVu9dIECnNYRmV8uWT8lk1IlbOglSuG0f7cqfOKvrBOogfluH8j)0bkaqEzKAIfvsga1PZjM2HxPs1c4d";
  it("imports a wrapped profile copied from the Lua addon", () => {
    const wrapped = luaProfile.match(/.{1,35}/g)!.join("\r\n\t");
    expect(parseProfileExport(wrapped, dataset())).toMatchObject({
      name: "Zoë", level: 42, zone: 12, hearth: "Café", questsDone: [1, 2], source: "addon",
    });
  });
  it("explains what to paste and rejects damaged profile exports", () => {
    expect(() => parseProfileExport("QRZ1:abcdef", dataset())).toThrow(/\/qr profile/);
    for (const invalid of ["QRPZ1:", luaProfile.slice(0, -8), luaProfile + "!"]) {
      expect(() => parseProfileExport(invalid, dataset())).toThrow(/damaged or incomplete/);
    }
  });
  it("reads the JSON assignment in an addon save", () => {
    const text = JSON.stringify(character);
    for (const input of ["QuestRelayProfileJSON = " + JSON.stringify(text), "PreviousProfileJSON = " + JSON.stringify(text)]) {
      expect(parseProfile(input, dataset())).toMatchObject({ name: character.name, level: character.level });
    }
  });
  it("reads a pasted addon profile and maps its zone name", () => {
    const profile = parseProfile(
      JSON.stringify({
        name: "Tester",
        race: 1,
        class: 1,
        level: 12,
        xp: 3456,
        zoneName: "Elwynn Forest",
        hearth: "Kargath",
        questsDone: [1],
        questLog: [{ title: "Wolves" }],
        professions: [{ id: 171, name: "Alchemy", skill: 75, max: 150 }],
        reputations: [{ id: 72, name: "Stormwind", standing: 6, value: 1200, min: 0, max: 6000, atWar: false }],
      }),
      dataset(),
    );
    expect(profile.name).toBe("Tester");
    expect(profile.level).toBe(12);
    expect(profile.zone).toBe(12);
    expect(profile.source).toBe("addon");
    expect(profile.hearth).toBe("Kargath");
    expect(profile.updatedAt).toBeUndefined();
    expect(profile.questsDone).toContain(1);
    expect(profile.reputations?.[0]).toMatchObject({ id: 72, standing: 6, value: 1200, max: 6000 });
  });
});

describe("xp rules", () => {
  it("counts XP from Cozzle until he turns gray so a reputation farm can level the character", () => {
    expect(mobXp(47, 38)).toBeGreaterThan(0);
    expect(mobXp(48, 38)).toBe(0);
  });
  it("penalises grey quests", () => {
    expect(questXpFactor(10, 10)).toBe(1);
    expect(questXpFactor(15, 10)).toBe(0.8);
    expect(questXpFactor(20, 10)).toBe(0.05);
  });
  it("awards XP for fights and hand-ins through level 59", () => {
    expect(mobXp(59, 60)).toBeGreaterThan(0);
    expect(questXpFactor(59, 60)).toBe(1);
    expect(mobXp(60, 62)).toBe(0);
    expect(questXpFactor(60, 60)).toBe(0);
  });
});

describe("faction availability", () => {
  // 77 = Human, Dwarf, Night Elf, Gnome: the Alliance capitals.
  const stormwind = { id: 72, name: "Stormwind", races: 77, exclusiveWith: [] };

  it("hides an enemy capital from the other side", () => {
    expect(factionAvailable(stormwind, 1)).toBe(true);
    expect(factionAvailable(stormwind, 3)).toBe(true);
    expect(factionAvailable(stormwind, 2)).toBe(false);
    expect(factionAvailable(stormwind, 8)).toBe(false);
  });

  it("keeps neutral factions open to everyone", () => {
    expect(factionAvailable({ id: 21, name: "Booty Bay", races: 0xff, exclusiveWith: [] }, 2)).toBe(true);
    expect(factionAvailable({ id: 21, name: "Booty Bay", races: 0, exclusiveWith: [] }, 2)).toBe(true);
  });
});

describe("default dungeons", () => {
  const dungeon = (id: number, name: string, levelMin: number, levelMax: number, quests: number[]): Dungeon => ({
    id,
    name,
    areas: [],
    levelMin,
    levelMax,
    quests,
    entrance: { zone: 12, x: 50, y: 50 },
    map: null,
  });

  const wc = dungeon(718, "Wailing Caverns", 16, 26, [1]);
  const sm = dungeon(796, "Scarlet Monastery", 33, 42, [2]);
  const zg = dungeon(1977, "Zul'Gurub", 60, 60, [3]);
  const withDungeons: Dataset = { ...dataset(), dungeons: [wc, sm, zg] };

  it("keeps dungeons the character has not outleveled", () => {
    expect(defaultDungeons(withDungeons, { ...character, level: 42 })).toEqual([796, 1977]);
  });

  it("keeps a dungeon on its top level and drops it one level later", () => {
    expect(defaultDungeons(withDungeons, { ...character, level: 26 })).toContain(718);
    expect(defaultDungeons(withDungeons, { ...character, level: 27 })).not.toContain(718);
  });

  it("drops dungeons whose quests are for another class", () => {
    const warriorOnly = quest({ id: 9, name: "Only Warriors", level: 10, zone: 12, classes: 1 });
    const base = dataset();
    const withQuest: Dataset = {
      ...base,
      quests: [...base.quests, warriorOnly],
      questById: new Map([...base.questById, [9, warriorOnly]]),
      dungeons: [dungeon(1, "Warrior Hall", 10, 20, [9])],
    };
    expect(defaultDungeons(withQuest, { ...character, level: 10 })).toEqual([1]);
    expect(defaultDungeons(withQuest, { ...character, level: 10, class: 8 })).toEqual([]);
  });
});

describe("generated quest data repairs", () => {
  function patchedQuest(partial: Partial<Quest> & Pick<Quest, "id" | "name" | "level" | "zone">): Quest {
    const base = dataset();
    const input = quest({ ...partial, start: null, end: null });
    return applyCommonQuestOverrides({
      ...base,
      quests: [input],
      questById: new Map([[input.id, input]]),
    }).questById.get(input.id)!;
  }

  it("fills a Duskwood mission start and turn-in", () => {
    const repaired = patchedQuest({ id: 81730, name: "Duskwood Mission I: Defeat Worgen", level: 20, zone: 10 });
    expect(repaired.start?.name).toBe("Field Captain Palandar");
    expect(repaired.end?.name).toBe("Field Captain Palandar");
    expect(repaired.start?.zone).toBe(10);
    expect(repaired.end?.x).toBeCloseTo(45.4, 1);
  });

  it("turns a WANTED poster into an object start", () => {
    const repaired = patchedQuest({ id: 92858, name: "WANTED: Ohk'zi", level: 43, zone: 357 });
    expect(repaired.start?.type).toBe("object");
    expect(repaired.start?.name).toBe("WANTED!");
    expect(repaired.end?.name).toBe("Latronicus Moonspear");
  });

  it("keeps the hand-written Mirage Mirror faction split", () => {
    const override = QUEST_OVERRIDES[97821];
    expect(override?.common?.sourceItem).toBe(278744);
    expect(override?.common?.start?.locations?.length).toBe(37);
    expect(override?.alliance?.end?.name).toBe("Dorgaron");
    expect(override?.horde?.end?.name).toBe("Mus'hale");
  });
});

describe("prerequisites for end-of-route reputation rewards", () => {
  const stage = (id: number, fields: Partial<Quest> = {}) =>
    quest({ id, name: `Stage ${id}`, zone: 12, level: 40, ...fields });
  const reward = (id: number, fields: Partial<Quest> = {}) =>
    stage(id, { reputationRewards: [{ faction: 72, amount: 3000 }], ...fields });

  async function plan(quests: Quest[], prefs: Partial<PlanPreferences> = {}, delivery?: Dataset["repeatables"][number]) {
    const data = dataset();
    data.quests = quests;
    data.questById = new Map(quests.map(q => [q.id, q]));
    data.children.clear();
    if (delivery) data.repeatables.push(delivery);
    return planRoute(data, { character: { ...character, level: 60, zone: 12 }, preferences: {
      ...preferences, targetLevel: 60, reputationGoals: [{ factionId: 72, target: "friendly" }], ...prefs,
    } });
  }

  it("completes both zero-reward precursors before their faction quest", async () => {
    const guide = await plan([reward(5049, { preAny: [5023] }), stage(5023, { preAny: [5021], zone: 13 }), stage(5021)]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([5021, 5023, 5049]);
    expect(guide.steps.some(s => s.kind === "travel" && s.zone === 13)).toBe(true);
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });

  it("tries another prerequisite when the first choice blocks another required quest", async () => {
    const guide = await plan([reward(904, { preAll: [902, 903] }), stage(902, { preAny: [900, 901] }),
      stage(900, { exclusive: [903] }), stage(901), stage(903)]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([901, 902, 903, 904]);
  });

  it("leaves no speculative steps for cyclic, excluded, timed-out, or unlocated prerequisites", async () => {
    const guide = await plan([reward(819, { preAll: [810], preAny: [811, 812, 813, 814, 815] }), stage(810),
      stage(811, { preAll: [819] }), stage(812, { zone: 13 }), stage(813, { timeLimit: 1 }), stage(814, { end: null }),
      stage(815, { objectives: [{ i: 1, type: "item", target: 7, name: "Missing item", amount: 1, text: null, locations: [] }] })],
      { excludedZones: [13] });
    expect(guide.steps.filter(s => s.questId != null)).toEqual([]);
    expect(guide.summary.reputations[0].earned).toBe(0);
  });

  it("satisfies the separate quest and delivery requirements before accepting the repeatable reward", async () => {
    const q = stage(924, { preAll: [920], preAny: [921] });
    const guide = await plan([q, stage(920), stage(921), stage(922), stage(923)], {}, {
      id: q.id, name: q.name, minLevel: 1, schedule: "once", maxTurnInsPerReset: 1, requiredItems: [],
      start: q.start, end: q.end, preAll: [922], preAny: [923], rewards: [{ faction: 72, amount: 3000 }],
    });
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId).sort()).toEqual([920, 921, 922, 923]);
    expect(guide.steps.at(-1)?.title).toBe("Turn in Stage 924");
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });
});

it("acquires only the remaining items on a partially completed carried quest", async () => {
  const data = dataset();
  const names = ["Frost Oil", "Crystal", "Shard", "Dust", "Cloth"];
  const carried = quest({ id: 9340, name: "Gather supplies", level: 1, zone: 12, xp: 500,
    objectives: names.map((name, index) => ({ i: index + 1, type: "item", target: 9341 + index,
      name, amount: index === 0 ? 1 : 5, text: null, locations: [{ zone: 12, x: 51 + index, y: 52 }] })) });
  data.quests = [carried];
  data.questById = new Map([[carried.id, carried]]);
  const guide = await planRoute(data, { character: { ...character, zone: 12, questLog: [{
    questId: carried.id, title: carried.name, objectives: [
      { text: "Frost Oil", done: true }, { text: "Crystal: 3 / 5", done: false },
      { text: "Shard: 5/5", done: false }, { text: "Dust: 2/8", done: false },
    ],
  }] }, preferences: { ...preferences, targetLevel: 2 } });
  expect(guide.steps.filter(s => s.kind === "collect").map(s => [s.objectiveIndex, s.title]))
    .toEqual([[2, "Collect Crystal ×2"], [4, "Collect Dust ×5"], [5, "Collect Cloth ×5"]]);
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === carried.id)).toBe(true);
});



it.each(["new", "ready"] as const)("can cross the zone border for a faster %s quest while retaining the regional alternative", async (status) => {
  const data = dataset();
  const far = npc(701, 12, 95, 95, "Western trainer");
  const near = npc(702, 13, 10, 10, "Border hermit");
  data.quests = [quest({id: 701, name: "Distant errands", level: 1, zone: 12, start: far, end: far, xp: 200}),
    quest({id: 702, name: "Across the border", level: 1, zone: 13, start: near, end: near, xp: 200})];
  data.questById = new Map(data.quests.map(q => [q.id, q]));
  for (const zone of data.zones) if (zone.map) {
    zone.map.bounds = { map: 0, minX: -10000, maxX: 10000, minY: -10000, maxY: 10000 };
  }
  const request = { character: { ...character, zone: 12, x: 10, y: 10,
    questLog: status === "ready" ? [{ questId: 702, title: "Across the border", readyForTurnIn: true }] : [] },
    preferences: { ...preferences, targetLevel: 2 } };
  const local = await planRoute(data, request);
  const cross = await planRoute(data, request, { compareZoneVisits: true });
  expect(local.steps.find(s => s.kind === "turnin")?.questId).toBe(701);
  expect(cross.steps.find(s => s.kind === "turnin")?.questId).toBe(702);
  expect(cross.summary.estimatedMinutes).toBeLessThan(local.summary.estimatedMinutes);
  expect(cross.summary.reachedLevel).toBe(local.summary.reachedLevel);
});
