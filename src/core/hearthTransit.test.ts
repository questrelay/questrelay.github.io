import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, Quest } from "./types";
import { decodeGuide, encodeGuide, guideToLua, parseProfile } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { mapLegs } from "./mapWalks";

let catalog: Dataset;
let commanderQuest: Quest;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    catalog = await loadDataset();
    commanderQuest = catalog.questById.get(95773)!;
  } finally {
    vi.unstubAllGlobals();
  }
});

function run(quest: Quest, unlocked: boolean, profile: Partial<CharacterProfile> = {}) {
  const dataset = { ...catalog, quests: [quest], questById: new Map([[quest.id, quest]]),
    repeatables: [], mobReputation: [], dungeons: [] };
  return planRoute(dataset, {
    character: { name: "Traveler", source: "addon", race: 6, class: 1, level: 48, xp: 0,
      zone: 405, x: 20, y: 50, hearth: "Booty Bay", professions: [], questsDone: quest.preAll, questLog: [],
      flightPoints: { known: unlocked ? [18, 20] : [18], unavailable: unlocked ? [] : [20] },
      reputations: [{ id: 530, name: "Darkspear Trolls", value: 2990, standing: 4, min: 0, max: 3000 }], ...profile },
    preferences: { ...defaultPreferences(48), targetLevel: 48, dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: 530, target: "friendly" }] },
  });
}

it("respects a synced hearthstone cooldown until it expires, including time since sync", async () => {
  const updatedAt = new Date().toISOString();
  const snapshot = parseProfile(JSON.stringify({ race: 6, class: 1, hearth: "Booty Bay", bagItems: { 6948: 1 },
    updatedAt, hearthCooldownSeconds: 1800 }), catalog);
  const profile = { updatedAt, hearthCooldownSeconds: snapshot.hearthCooldownSeconds, bagItems: snapshot.bagItems };
  const blocked = await run(commanderQuest, true, profile);
  expect(blocked.steps[0].kind).not.toBe("hearth");
  expect(blocked.steps.some(s => s.kind === "turnin" && s.questId === commanderQuest.id)).toBe(true);
  const old = new Date(Date.now() - 31 * 60_000).toISOString();
  expect((await run(commanderQuest, true, { ...profile, updatedAt: old })).steps[0].kind).toBe("hearth");
});

it("requires a carried hearthstone or an earlier visit to bind at an inn", async () => {
  const { steps } = await run(commanderQuest, true, { bagItems: {} });
  expect(steps[0].kind).not.toBe("hearth");
  const firstCast = steps.findIndex(s => s.title.startsWith("Hearth to"));
  if (firstCast >= 0) expect(steps.slice(0, firstCast).some(s => s.title.startsWith("Set hearthstone"))).toBe(true);
});

it("includes the faster onward flight when a long journey is replaced by a hearth", async () => {
  const { steps, summary } = await run(commanderQuest, true);
  expect(steps.slice(0, 3).map(s => s.kind)).toEqual(["hearth", "fly", "accept"]);
  expect(steps[1]).toMatchObject({ zone: 33, flightTo: 20, walkFrom: { zone: 33, x: 27.04, y: 77.31 } });
  expect(steps[2].time).toBeCloseTo(0.5 + 0.3 + 1 + 102 / 60 + 0.3 + 0.2);
  expect(summary.estimatedMinutes).toBeCloseTo(steps.at(-1)!.time!);
  expect(new Set(steps.map(s => s.id)).size).toBe(steps.length);
});

it("walks from Skindle's recorded floor to the Akiris hand-in after hearthing to Booty Bay", async () => {
  const quest = catalog.questById.get(617)!;
  const guide = await runRegionalQuest(quest, 21, { zone: 1497, x: 67.5, y: 52.4, hearth: "Booty Bay",
    bagItems: { 6948: 1, 4029: 10 } });
  const [cast, turn] = guide.steps;
  expect(cast).toMatchObject({ kind: "hearth", zone: 33, x: 27.04, y: 77.31, z: 15, time: 0.5 });
  expect(turn).toMatchObject({ kind: "turnin", questId: 617, x: 26.76, y: 76.38, z: 5,
    walkFrom: { zone: 33, x: cast.x, y: cast.y, z: 15 } });
  expect(turn.travelMinutes).toBeCloseTo(93.02 / 420, 4);
  expect(turn.time).toBeCloseTo(0.5 + turn.travelMinutes! + 0.25);
  expect(guide.summary.estimatedMinutes).toBeCloseTo(turn.time!);
  expect(mapLegs(guide.steps, guide.character)).toMatchObject([{ stepIndex: 0, followingStepIndex: 1, pathField: "arrivalPath" }]);
  const [prepared] = await prepareAddonGuides([guide], catalog);
  const saved = decodeGuide(encodeGuide(prepared));
  const trail = saved.steps[0].arrivalPath;
  expect(trail?.split(";")).toHaveLength(6);
  expect(saved.steps[0].walkPath).toBeUndefined();
  expect(guideToLua([prepared], guide.id)).toContain(`arrivalPath="${trail}"`);
});

it("waits briefly for a carried Hearthstone when returning Akiris Reed, including the wait in the clock", async () => {
  const quest = catalog.questById.get(617)!;
  const profile = { zone: 1497, x: 67.5, y: 52.4, hearth: "Booty Bay", bagItems: { 6948: 1, 4029: 10 },
    updatedAt: new Date(Date.now() + 5000).toISOString() };
  const run = (seconds: number, extra: Partial<CharacterProfile> = {}) =>
    runRegionalQuest(quest, 21, { ...profile, hearthCooldownSeconds: seconds, ...extra });
  const ready = await run(0);
  const waiting = await run(45);
  expect(waiting.steps.map(step => step.kind)).toEqual(["hearth", "hearth", "turnin"]);
  expect(waiting.steps[0]).toMatchObject({ title: "Wait for your Hearthstone", zone: 1497, x: 67.5, y: 52.4, time: 0.75 });
  expect(waiting.steps[0].detail).toContain("45 sec");
  expect(waiting.steps[1]).toMatchObject({ title: ready.steps[0].title, time: 1.25 });
  expect(waiting.summary.estimatedMinutes).toBeCloseTo(ready.summary.estimatedMinutes + 0.75);
  expect(decodeGuide(encodeGuide(waiting)).steps[0].title).toBe("Wait for your Hearthstone");
  expect((await run(120)).steps[0].title).toBe("Wait for your Hearthstone");
  const original = await run(121);
  expect(original.steps.some(s => s.kind === "transport" || s.kind === "fly")).toBe(true);
  expect(original.summary.estimatedMinutes).toBeGreaterThan(waiting.summary.estimatedMinutes + 5);
  expect((await run(45, { bagItems: { 4029: 10 } })).steps.some(s => s.title === "Wait for your Hearthstone")).toBe(false);
  expect((await run(45, { zone: 33, x: 26.76, y: 76.38 })).steps.map(s => s.kind)).toEqual(["turnin"]);
});

it.each([212, 452, 999999])("keeps moving when quest %i has an active timer or escort", async id => {
  const quest = catalog.questById.get(617)!;
  const extra = catalog.questById.get(id);
  const guide = await runRegionalQuest(quest, 21, {
    zone: 1497, x: 67.5, y: 52.4, hearth: "Booty Bay", hearthCooldownSeconds: 45,
    bagItems: { 6948: 1, 4029: 10 }, updatedAt: new Date().toISOString(),
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true },
      { questId: id, title: extra?.name ?? "Uncatalogued timed delivery", timeLeftSeconds: extra ? undefined : 300 }],
  }, extra);
  expect(guide.steps[0].kind).toBe("transport");
  expect(guide.steps.some(s => s.questId === 617 && s.kind === "turnin")).toBe(true);
  expect(guide.steps.some(s => s.title === "Wait for your Hearthstone")).toBe(false);
});

it("does not use a landing until the later quest step that discovers it", async () => {
  const ratchet = catalog.flightById.get(80)!;
  const end = { ...commanderQuest.end!, zone: ratchet.zone, x: ratchet.x, y: ratchet.y, locations: [ratchet] };
  const { steps } = await run({ ...commanderQuest, id: 900001, objectives: [], end }, false);
  expect(steps.slice(0, 2).map(s => s.kind)).toEqual(["hearth", "accept"]);
  expect(steps.findIndex(s => s.kind === "talk" && s.flightTo === 20)).toBeGreaterThan(1);
});

function runRegionalQuest(quest: Quest, faction: number, character: Partial<CharacterProfile>, otherCarriedQuest?: Quest) {
  const dataset = { ...catalog, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [], dungeons: [] };
  if (otherCarriedQuest) dataset.questById.set(otherCarriedQuest.id, otherCarriedQuest);
  return planRoute(dataset, {
    character: { name: "Traveler", class: 1, race: 6, level: 48, xp: 0, source: "addon", professions: [], questsDone: [],
      bagItems: { 6948: 1 }, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
      reputations: [{ id: faction, name: "Faction", value: 2950, standing: 4, min: 0, max: 3000 }], ...character },
    preferences: { ...defaultPreferences(48), dungeons: [], mandatoryDungeons: [], reputationGoals: [{ factionId: faction, target: "friendly" }] },
  });
}

it.each([
  { race: 6, quest: 747, faction: 81, hearth: "Thunder Bluff", zone: 1497, x: 63.42, y: 48.6, onward: "lift" },
  { race: 4, quest: 486, faction: 69, hearth: "Darnassus", zone: 1519, x: 60.34, y: 75.08, onward: "walk" },
])("uses the inn in $hearth to reach its surrounding zone via the real $onward", async example => {
  const quest = catalog.questById.get(example.quest)!;
  const character = { race: example.race, zone: example.zone, x: example.x, y: example.y, hearth: example.hearth };
  for (const origin of [{ x: example.x, y: example.y }, { x: undefined, y: undefined }]) {
    const route = await runRegionalQuest(quest, example.faction, { ...character, ...origin });
    const baseline = await runRegionalQuest(quest, example.faction, { ...character, ...origin, hearth: "", bagItems: {} });
    const cast = route.steps[0];
    expect(cast).toMatchObject({ kind: "hearth", time: 0.5 });
    expect(route.steps.some(s => s.kind === "turnin" && s.questId === quest.id)).toBe(true);
    expect(route.steps.some(s => s.manualTransfer || /zeppelin|boat/i.test(s.title))).toBe(false);
    if (example.onward === "lift") expect(route.steps[1].title).toMatch(/lift/i);
    else expect(cast.journeyDestination).toMatchObject({ zone: quest.end!.zone, x: quest.end!.x, y: quest.end!.y });
    const fromInn = await runRegionalQuest(quest, example.faction, { ...character, hearth: "", bagItems: {}, zone: cast.zone, x: cast.x, y: cast.y });
    expect(route.summary.estimatedMinutes).toBeCloseTo(0.5 + fromInn.summary.estimatedMinutes);
    expect(route.summary.estimatedMinutes).toBeLessThan(baseline.summary.estimatedMinutes - 5);
  }
});

it("exports both walks around the north lift for Blackmaw Magic from Elder Rise", async () => {
  const quest = catalog.questById.get(97198)!;
  const route = await planRoute({ ...catalog, quests: [quest], questById: new Map([[quest.id, quest]]),
    repeatables: [], mobReputation: [] }, {
    character: { name: "Traveler", source: "addon", race: 6, class: 1, level: 60, xp: 0,
      zone: 1638, x: 75.65, y: 31.61, professions: [], questsDone: [], bagItems: { 276893: 1 },
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
      reputations: [{ id: 81, name: "Thunder Bluff", value: 2950, standing: 4, min: 0, max: 3000 }] },
    preferences: { ...defaultPreferences(60), dungeons: [16554], mandatoryDungeons: [],
      reputationGoals: [{ factionId: 81, target: "friendly" }] },
  });
  const [prepared] = await prepareAddonGuides([route], catalog);
  const [lift, turn] = prepared.steps;
  expect(lift).toMatchObject({ kind: "transport", zone: 1638, x: 54.22, y: 26.91,
    arrival: { zone: 1638, x: 52.22, y: 25.59 } });
  expect(turn).toMatchObject({ kind: "turnin", questId: 97198, npcId: 259118 });
  expect(lift.walkPath).toMatch(/^1414:/);
  expect(lift.arrivalPath ?? turn.walkPath).toMatch(/^1414:/);
});

it("counts the walk from a newly learned flight master after hearthing", async () => {
  const source = catalog.questById.get(772)!;
  // A hand-in beside the Thunder Bluff master, expressed in Mulgore coordinates.
  const point = { zone: 215, x: 39.5, y: 36 };
  const quest = { ...source, end: { ...source.end!, ...point, locations: [point] } };
  const flightPoints = { known: [], unavailable: [22] };
  const route = await runRegionalQuest(quest, 81, { zone: 1497, hearth: "Thunder Bluff", flightPoints });
  const [cast, discovery, walk] = route.steps;
  expect(route.steps.map(s => s.kind)).toEqual(["hearth", "talk", "travel", "turnin"]);
  expect(discovery.flightTo).toBe(22);
  expect(walk).toMatchObject({ ...point, walkFrom: { zone: 215 }, journeyDestination: point });
  expect(walk.time! - discovery.time!).toBeCloseTo(walk.travelMinutes!);
  const fromInn = await runRegionalQuest(quest, 81, { zone: cast.zone, x: cast.x, y: cast.y, flightPoints, bagItems: {} });
  expect(route.summary.estimatedMinutes).toBeCloseTo(0.5 + fromInn.summary.estimatedMinutes);
});
