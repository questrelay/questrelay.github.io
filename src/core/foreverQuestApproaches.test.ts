import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset, travelEstimate, worldDistance } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { decodeGuide, encodeGuide } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { eligibleCombatLocations, eligibleItemLocations } from "./combat";
import { inspectQuestCandidate, planRoute } from "./planner";
import { catalogQuestMatches } from "./questLookup";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  data = await loadDataset();
});
afterAll(() => vi.unstubAllGlobals());

async function fromGround(id: number, level: number, zone: number, x: number, y: number) {
  const quest = data.questById.get(id)!;
  const quests = [quest];
  const world = { ...data, quests, questById: new Map([[id, quest]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, level), zone, x, y,
    questsDone: [...quest.preAll, ...quest.preAny], moneyCopper: 100_000 };
  return (await planRoute(world, { character, preferences: { ...defaultPreferences(Math.min(60, level + 1)), allowGroupQuests: true } })).steps;
}

it("prices the Hillsbrad trip from the synced position and points at the boarding master when flying wins", async () => {
  const original = data.questById.get(79677)!;
  const haunch = original.objectives.find(o => o.target === 213526)!;
  const west = haunch.locations.find(p => p.x === 78.7)!;
  const east = haunch.locations.find(p => p.x === 87.3);
  const skonk = { zone: 45, x: 57.4, y: 74.4 };
  const hammerfall = { zone: 45, x: 73.7, y: 30.2 };
  async function approach(start: typeof skonk, locations: typeof haunch.locations, known = [17, 13], copper = 423962) {
    const quest = { ...original, objectives: [{ ...haunch, locations }] };
    const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
      dungeons: [], repeatables: [], mobReputation: [], inns: [] };
    const guide = await planRoute(world, { character: { ...emptyCharacter(6, 1, 49), source: "addon", ...start,
      flightPoints: { known, unavailable: known.includes(13) ? [] : [13] }, moneyCopper: copper,
      questLog: [{ questId: quest.id, title: quest.name }] }, preferences: defaultPreferences(50) });
    const [exported] = await prepareAddonGuides([guide], world);
    const collect = exported.steps.findIndex(s => s.kind === "collect" && s.questId === quest.id);
    expect(collect).toBeGreaterThanOrEqual(0);
    return { travel: exported.steps.slice(0, collect), target: exported.steps[collect] };
  }
  const flight = (await approach(hammerfall, [west])).travel.find(s => s.kind === "fly");
  const board = data.flightById.get(17)!, land = data.flightById.get(13)!;
  expect(flight).toMatchObject({ flightTo: 13, x: board.x, y: board.y, walkFrom: hammerfall,
    arrival: { x: land.x, y: land.y }, journeyDestination: { x: west.x, y: west.y } });
  const ride = data.flightEdges.get(17)!.find(edge => edge.to === 13)!.rideMinutes!;
  const stationWalk = (a: typeof skonk, b: typeof skonk) =>
    Math.max(0.3, (data.terrain?.distance(a, b) ?? worldDistance(data, a, b)!) / 420);
  const byTaxi = (start: typeof skonk, target: typeof west) => stationWalk(start, board) + 1 + ride + stationWalk(land, target);
  expect(flight?.time).toBeCloseTo(byTaxi(hammerfall, west));
  expect(byTaxi(hammerfall, west)).toBeLessThan(travelEstimate(data, hammerfall, west).minutes);
  expect(byTaxi(skonk, west)).toBeGreaterThan(travelEstimate(data, skonk, west).minutes);
  for (const route of [await approach(skonk, [west]), await approach(hammerfall, [west], [17]),
    await approach(hammerfall, [west], [17, 13], 0)]) {
    expect(route.travel.some(s => s.kind === "fly")).toBe(false);
    expect(route.travel.find(s => s.kind === "travel")?.title).toBe("Walk to Hillsbrad Foothills");
  }
  const onFoot = await approach(hammerfall, [{ ...west, walkOnly: true }]);
  expect(onFoot.travel.find(s => s.kind === "travel")).toMatchObject({ walkOnly: true, title: "Walk to Hillsbrad Foothills" });
  expect(onFoot.travel.some(s => s.kind === "fly")).toBe(false);
  expect(east).toMatchObject({ y: 41.7, z: 81, sourceId: 2347, observedLoot: true });
  for (const start of [skonk, hammerfall]) {
    const route = await approach(start, haunch.locations);
    expect(route.target).toMatchObject({ x: east!.x, y: east!.y });
    expect(route.travel.some(s => s.kind === "fly")).toBe(false);
    expect(route.travel.find(s => s.kind === "travel")).toMatchObject({
      z: east!.z, walkPath: expect.stringMatching(/^1415:/),
    });
    expect(byTaxi(start, east!)).toBeGreaterThan(travelEstimate(data, start, east!).minutes);
  }
  const alreadyThere = await approach(west, haunch.locations);
  expect(alreadyThere.target).toMatchObject({ x: west.x, y: west.y });
});

it("uses a known Felwood landing for the Moonglade hand-in when the Moonglade flight point is unlearned", async () => {
  const quest = data.questById.get(7066)!; // Seed of Life, ready after Maraudon
  const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [], inns: [], innByZone: new Map() };
  const willow = { zone: 405, x: 62.2, y: 39.63, z: 91 };
  const character = { ...emptyCharacter(6, 1, 51), source: "addon" as const, ...willow, moneyCopper: 175096,
    questLog: [{ title: quest.name, questId: quest.id, readyForTurnIn: true }],
    flightPoints: { known: [22, 23, 25, 29, 30, 38, 40, 48, 55, 58, 61, 77, 80], unavailable: [42, 44, 53, 68, 69, 79] } };
  const preferences = defaultPreferences(52);
  const [route] = await prepareAddonGuides([await planRoute(world, { character, preferences })], world);
  const handIn = route.steps.findIndex(s => s.kind === "turnin" && s.questId === quest.id);
  expect(handIn).toBeGreaterThan(0);
  const travel = route.steps.slice(0, handIn);
  const flights = travel.filter(s => s.kind === "fly");
  expect(flights.map(s => s.flightTo)).toEqual([48]);
  const master = data.flightById.get(29)!;
  expect(flights[0]).toMatchObject({ zone: master.zone, x: master.x, y: master.y, walkFrom: willow,
    title: "Fly to Bloodvenom Post", arrival: { zone: 361 }, journeyDestination: { zone: 493 },
    walkPath: expect.stringMatching(/^1414:/), arrivalPath: expect.stringMatching(/^1414:/) });
  expect(flights[0].fareCopper).toBeUndefined();
  expect(flights[0].fareCeilingCopper).toBeGreaterThan(0);
  expect(decodeGuide(encodeGuide(route)).steps.find(s => s.kind === "fly")).toMatchObject({ flightTo: 48, title: "Fly to Bloodvenom Post" });
  expect(flights.at(-1)?.detail).toContain("Walk from Bloodvenom Post to Moonglade");
  expect(travel.at(-1)!.time).toBeLessThan(travelEstimate(data, willow, quest.end!.locations[0]).minutes);

  const broke = await planRoute(world, { character: { ...character, moneyCopper: 0 }, preferences });
  expect(broke.steps.find(s => s.kind === "travel")?.title).toBe("Walk to Moonglade");
  expect(broke.steps.some(s => s.kind === "fly")).toBe(false);

  const avoidFelwood = await planRoute(world, { character, preferences: { ...preferences, excludedZones: [361] } });
  expect(avoidFelwood.steps.some(s => s.flightTo === 48 || s.flightTo === 69)).toBe(false);
});

it("can walk from Goldshire to Theocritus and from Auberdine's town path to the dock and wanted poster", async () => {
  for (const [id, level, zone, x, y] of [[94, 21, 12, 42.1, 65.9], [963, 16, 148, 37.32, 43.64], [4740, 18, 148, 37.32, 43.64]]) {
    const steps = await fromGround(id, level, zone, x, y);
    const giver = steps.find(s => s.questId === id && s.kind === "accept");
    expect(giver, "pickup for " + id).toBeDefined();
    expect(giver?.detail).toMatch(id === 94 ? /ramps.*top floor/i : id === 963 ? /dock/i : /poster.*inn/i);
    expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  }
  expect(data.npcs[313]?.locations[0].z).toBe(99);
});

it("sends players through Shadow Hold for its quest contacts and offers an actual outer-tunnel Blood Red Key source", async () => {
  for (const id of [5202, 5385]) {
    const steps = await fromGround(id, 55, 361, 36.21, 55.47);
    const start = steps.find(s => s.questId === id && s.kind === "accept");
    expect(start?.detail).toMatch(/Shadow Hold/i);
    expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  }
  const key = data.questById.get(5202)!.start!;
  expect(key.locations).toContainEqual(expect.objectContaining({ sourceId: 7118, x: 36.07, y: 56.46, z: 325 }));
  expect(data.npcs[11020].locations[0].z).toBe(289);
});

it("compares the onward walk before choosing a source for a direct item delivery", async () => {
  const original = data.questById.get(5202)!;
  const near = { zone: 361, x: 38.5, y: 50.4, source: "npc", sourceId: 7118, chance: 1 };
  const accessible = { ...near, x: 35.4, y: 58.9 };
  const end = original.end!.locations[0];
  const quest = { ...original, start: { ...original.start!, locations: [near, accessible] } };
  const world: Dataset = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [], flightPoints: [], flightById: new Map(), flightByZone: new Map(),
    items: { ...data.items, 13140: { ...data.items[13140], sources: [] } },
    terrain: { distance: (from, to) => from.x === near.x && to.x === end.x ? Infinity : Math.abs(from.x - to.x) * 50, path: () => undefined } };
  const guide = await planRoute(world, { character: { ...emptyCharacter(6, 7, 57), zone: 361, x: 38.6, y: 50.4 },
    preferences: defaultPreferences(58) });
  expect(guide.steps.find(s => s.questId === 5202 && s.kind === "accept")).toMatchObject({ x: accessible.x, y: accessible.y });
  expect(guide.steps.some(s => s.questId === 5202 && s.kind === "turnin")).toBe(true);
});

it("boards the Mazthoril cave rune to reach Haleh's summit from Everlook", async () => {
  const steps = await fromGround(5161, 59, 618, 61.2, 38.4);
  const boarding = steps.findIndex(s => s.kind === "transport" && /Haleh/i.test(s.title));
  expect(boarding).toBeGreaterThan(-1);
  expect(steps[boarding]).toMatchObject({ x: 52.65, y: 55.78, arrival: { x: 54.44, y: 51.25 } });
  expect(steps.findIndex(s => s.questId === 5161 && s.kind === "turnin")).toBeGreaterThan(boarding);
  expect(data.terrain?.distance(data.flightById.get(-176164)!, data.flightById.get(-176165)!)).toBe(Infinity);
});

it("places the Scarshield Quartermaster outside the Spire portal in Blackrock Mountain", () => {
  const quest = data.questById.get(7761)!;
  expect(quest.start?.locations).toEqual([expect.objectContaining({ zone: 46, x: 34.94, y: 27.86, sourceId: 9046 })]);
  expect(quest.start?.instruction).toMatch(/hallway.*Blackrock Spire/i);
  expect(data.npcs[9046].locations.map(p => p.zone)).toEqual([46]);
});

it("maps Natalia's underground chamber to its approach and retains the level-62 outdoor elite limit", () => {
  const fight = data.questById.get(8306)!.objectives[0];
  const rubbing = data.questById.get(8309)!.objectives.find(o => o.target === 20456)!;
  expect(fight).toMatchObject({ type: "creature", target: 15215, instruction: expect.stringMatching(/tunnel.*glyphed crystal/i),
    locations: [{ zone: 1377, area: 1377, x: rubbing.locations[0].x, y: rubbing.locations[0].y, source: "approach" }] });
  expect(eligibleCombatLocations(data, fight, 60, "group", 60)).toBeNull();
});

it("starts in Deadwind Pass and collects a missing Buzzard Wing there", async () => {
  const q = data.questById.get(703)!;
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 3, 57), zone: 41, x: 43.24, y: 44.91, bagItems: { 3404: 3 },
    questLog: [{ questId: q.id, title: q.name }] };
  const guide = await planRoute(world, { character, preferences: { ...defaultPreferences(58),
    reputationGoals: [{ factionId: 21, target: "friendly" }] } });
  expect(guide.steps[0]).toMatchObject({ kind: "collect", zone: 41, zoneName: "Deadwind Pass", x: 43.24, y: 44.91,
    detail: expect.stringContaining("Loot from Sky Shadow") });
  expect(data.zoneById.get(41)).toMatchObject({ levelMin: 50, levelMax: 60, quests: 0, map: { file: "1430.webp" } });
  expect(guide.steps.some(s => s.questId === q.id && s.kind === "turnin")).toBe(true);
});

it("shows the offshore directions for both island quests without pinning the dirt on the Tanaris map", async () => {
  const handin = data.questById.get(8597)!.end!;
  expect(handin).toMatchObject({ id: 180652, zone: null, x: null, y: null, locations: [],
    instruction: expect.stringMatching(/southernmost island.*fatigue crossing.*Meridith/i) });
  const quests = [8597, 8598].map(id => data.questById.get(id)!);
  expect(quests[1].start).toEqual(handin);
  const scope = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const config = { character: { ...emptyCharacter(6, 1, 60), zone: 440, questsDone: [8576],
    reputations: [{ id: 910, name: "Brood of Nozdormu", value: 0, min: 0, max: 3000, standing: 4 }] },
    preferences: defaultPreferences(60) };
  const directions = /Freshly Dug Dirt.*southernmost island.*Meridith/i;
  expect(catalogQuestMatches(scope, config, "#8597")[0].turnIn).toMatch(directions);
  expect(catalogQuestMatches(scope, config, "#8598")[0].pickup).toMatch(directions);
  const song = data.questById.get(8599)!;
  expect(song.pickupWhileActive).toBe(8597);
  expect(handin.instruction).toContain("second island");
  expect(handin.instruction).toContain("Azeroth world map (29.99, 89.15)");
  expect(handin.instruction).toContain("rAnS0m");
  expect(handin.instruction).toContain(`${song.start!.x}, ${song.start!.y}`);
  expect(handin.instruction).toMatch(/optional.*Love Song for Narain.*return/i);
  expect(quests[1].preAny).toContain(8597);
  const checks = new Map<number, string[]>();
  const guide = await planRoute(scope, config, { onLevelingComplete: state => {
    for (const q of quests) checks.set(q.id, inspectQuestCandidate(state, q.id));
  } });
  for (const q of quests) expect(checks.get(q.id)).toEqual(expect.arrayContaining([expect.stringMatching(directions)]));
  expect(guide.steps.some(s => quests.some(q => q.id === s.questId))).toBe(false);
});

it("farms the Ashenvale Nightmare fragment at Bough Shadow when the rogue starts at the old Orgrimmar sighting", async () => {
  const q = data.questById.get(8735)!;
  const obj = q.objectives.find(o => o.target === 21147)!;
  expect(eligibleItemLocations(data, obj, 60, "group", q.level, 2, []).map(p => p.zone)).toEqual(
    expect.not.arrayContaining([1637]));
  expect(data.npcs[12474].zone).toBe(331);
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(2, 4, 60), zone: 1637, x: 51, y: 70.2, questLog: [{ title: q.name, questId: q.id }],
    questsDone: [8734], reputations: [{ id: 910, name: "Brood of Nozdormu", standing: 4, value: 0, min: 0, max: 3000 }],
    bagItems: { 21146: 1, 21148: 1, 21149: 1 } };
  const guide = await planRoute(world, { character, preferences: { ...defaultPreferences(60), allowGroupQuests: true,
    reputationGoals: [{ factionId: 609, target: "friendly" }] } });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const farm = steps.find(s => s.objectiveRefs?.some(ref => ref.questId === q.id && ref.index === obj.i));
  expect(farm, JSON.stringify(steps.map(s => s.title))).toMatchObject({ zone: 331 });
  expect(steps.some(s => s.questId === q.id && s.kind === "turnin")).toBe(true);
});

it("directs a level 38 Horde character to the submerged footlocker at Theramore", async () => {
  const q = data.questById.get(1202)!;
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(6, 1, 38), zone: 15, x: 71.5, y: 51.2,
    questLog: [{ title: q.name, questId: q.id }] };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(39) });
  expect(decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "collect")).toMatchObject({
    zone: 15, x: 71.53, y: 51.19, detail: expect.stringMatching(/underwater.*dock/i),
  });
  expect(data.items[5882].sources.some(s => s.type === "npc" && s.id === 5434 && s.chance > 0)).toBe(true);
});
