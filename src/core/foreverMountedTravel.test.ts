import { beforeAll, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, encodeGuideText, guideToLua, parseProfile } from "./addon";
import { loadDataset, travelEstimate } from "./data";
import { defaultPreferences, emptyCharacter, stepTravelDetail } from "./guide";
import { GroundMountTerrain } from "./groundMountTerrain";
import { TerrainRouter } from "./terrain";
import { planRoute } from "./planner";
import { FlightRoutes } from "./flightRoutes";
import { applyPlanningOverrides } from "./planningOverrides";
import { mapLegs } from "./mapWalks";
import { replayStep } from "./travelReplay";
import { terrainWorldPoint } from "./terrain";
import type { CharacterProfile, Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function imported(spells?: number[]): CharacterProfile {
  return parseProfile(JSON.stringify({ ...emptyCharacter(6, 1, 49), name: "Rider", usableMountSpells: spells, usableMountBuild: 71139 }), data);
}

it("uses the Forever speed of a mount confirmed usable on this character", () => {
  expect(applyPlanningOverrides(data, imported([18990])).groundMountBonus).toBe(60);
  expect(applyPlanningOverrides(data, imported([18990, 23249])).groundMountBonus).toBe(100);
  expect(applyPlanningOverrides(data, imported([458])).groundMountBonus).toBe(60);
  for (const char of [imported(), imported([]), imported([33388, 33391]), imported([25953]), { ...imported([18990]), usableMountBuild: 71140 },
    { ...imported([18990]), usableMountBuild: undefined },
    { ...imported([18990]), source: "manual" as const },
    { ...imported(), knownSpells: [33391], bagItems: { 15290: 1 } }]) {
    expect(applyPlanningOverrides(data, char).groundMountBonus ?? 0).toBe(0);
  }
});

it("prices a real Southsea Freebooters route from Camp Taurajo with the same quest work", async () => {
  const quest = data.questById.get(887)!;
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightPoints.find(p => p.id === 77)!;
  const brigand = quest.objectives.find(o => o.target === 3381)!.locations[0];
  const route = (character: CharacterProfile) => planRoute(scope, {
    character: { ...character, zone: station.zone, x: station.x, y: station.y, questLog: [{ questId: 887, title: quest.name }] },
    preferences: { ...defaultPreferences(49), reputationGoals: [{ factionId: 470, target: "exalted" }] },
  });
  const foot = await route(imported()), mount = await route(imported([18990]));
  expect(foot.steps[0]).toMatchObject({ kind: "fly", title: "Fly to Ratchet" });
  expect(mount.steps[0]).toMatchObject({ kind: "kill", x: brigand.x, y: brigand.y });
  const rideCue = "Ride the outdoor stretch on the way to this stop.";
  expect(mount.steps[0].rideApproach).toBe(true);
  expect(stepTravelDetail(mount.steps[0])).toContain(rideCue);
  expect(encodeGuideText(mount)).toContain(rideCue);
  expect(decodeGuide(encodeGuide(mount)).steps[0].detail).toContain(rideCue);
  expect(guideToLua([mount], mount.id)).toContain(rideCue);
  expect(foot.steps.some(step => stepTravelDetail(step).includes(rideCue))).toBe(false);
  expect(mount.steps.filter(s => s.kind === "kill" || s.kind === "turnin").map(s => s.title))
    .toEqual(foot.steps.filter(s => s.kind === "kill" || s.kind === "turnin").map(s => s.title));
  const ride = applyPlanningOverrides(data, imported([18990]));
  const walkEstimate = travelEstimate(data, station, brigand);
  const mountedEstimate = travelEstimate(ride, station, brigand);
  expect(mountedEstimate.terrainYards).toBe(walkEstimate.terrainYards);
  expect(walkEstimate.minutes).toBeCloseTo(5.7955, 3);
  expect(mountedEstimate.minutes).toBeCloseTo(4.3009, 3);
  expect(ride.terrain?.rideableYards?.(station, brigand)).toBe(1758);
});

it("preserves swimming, interior, lift and instance travel estimates", () => {
  const mount = applyPlanningOverrides(data, imported([18990]));
  const legs = [
    [{ zone: 33, x: 24, y: 84 }, { zone: 33, x: 25, y: 83 }],
    [{ zone: 17, x: 62.05, y: 39.41 }, { zone: 17, x: 62.55, y: 38.41 }],
    [{ zone: 1638, x: 31.75, y: 65.87, z: 69 }, { zone: 1638, x: 31.32, y: 62.69, z: 130 }],
    [{ zone: 1581, x: 30, y: 41 }, { zone: 1581, x: 32, y: 43 }],
  ];
  for (const [from, to] of legs) {
    expect(mount.terrain?.rideableYards?.(from, to)).toBe(0);
    expect(travelEstimate(mount, from, to)).toEqual(travelEstimate(data, from, to));
  }
  expect(data.terrain?.distance(legs[2][0], legs[2][1])).toBe(Infinity);
});

it("keeps the Grom'gol pickup reachable when the character cannot afford the Booty Bay flight", async () => {
  const q = data.questById.get(95773)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(18)!;
  const character = { ...emptyCharacter(6, 1, 48), zone: station.zone, x: station.x, y: station.y, questsDone: [95748],
    flightPoints: { known: [18, 20], unavailable: [] },
    reputations: [{ id: 530, name: "Darkspear Trolls", value: 2990, standing: 4, min: 0, max: 3000 }] };
  const preferences = { ...defaultPreferences(48), reputationGoals: [{ factionId: 530, target: "friendly" as const }] };
  const route = (moneyCopper?: number) => planRoute(scope, { character: { ...character, moneyCopper }, preferences }, { background: true });
  const normal = await route();
  expect(normal.steps[0].title).toBe("Fly to Grom'gol");
  const fare = normal.steps[0].fareCopper!;
  expect(fare).toBe(630);
  const paid = await route(fare), poor = await route(0);
  expect(paid.steps[0]).toMatchObject({ flightTo: 20, fareCopper: 630 });
  expect(decodeGuide(encodeGuide(paid)).steps[0].detail).toContain("Base fare");
  const pickup = poor.steps.findIndex(s => s.kind === "accept" && s.questId === q.id);
  expect(pickup).toBeGreaterThanOrEqual(0);
  expect(poor.steps.slice(0, pickup + 1).some(s => (s.fareCopper ?? 0) > 0)).toBe(false);
  expect(poor.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
  expect(paid.steps[1].time).toBeLessThan(poor.steps[pickup].time!);
});

it("uses the free Plaguewood flight only if this character saw Eastwall offered on the native taxi menu", async () => {
  const q = data.questById.get(5510)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], mobReputation: [],
    repeatables: data.repeatables.filter(r => r.id === q.id) };
  const character = { ...imported(), level: 55, zone: 139, x: 30.74, y: 23.66,
    questsDone: [5405], moneyCopper: 0, bagItems: { 12840: 20 } };
  const preferences = { ...defaultPreferences(55), reputationGoals: [{ factionId: 529, target: "honored" as const }] };
  for (const race of [1, 6]) {
    const unconfirmed = await planRoute(scope, { character: { ...character, race,
      flightPoints: { known: [84, 85, 86], unavailable: [], availableFrom: [[84, 85]] } }, preferences }, { background: true });
    expect(unconfirmed.steps.some(s => s.kind === "fly" && s.flightTo === 86)).toBe(false);
  }
  const synced = parseProfile(JSON.stringify({ ...character,
    flightPoints: { known: [84, 86], unavailable: [], availableFrom: [[84, 86], [84, 999999]] } }), data);
  expect(synced.flightPoints?.availableFrom).toEqual([[84, 86]]);
  const flights = new FlightRoutes(applyPlanningOverrides(data, synced), synced.flightPoints);
  expect(flights.path(84, 85)).toBeNull(); // Both 17-node copies lead to the same gated Northpass service.
  expect(flights.path(84, 87)).toBeNull();
  expect(flights.path(86, 84)).toBeNull();
  const guide = await planRoute(scope, { character: synced, preferences }, { background: true });
  expect(guide.steps[0]).toMatchObject({ kind: "fly", title: "Fly to Eastwall Tower", fareCopper: 0 });
  expect(decodeGuide(encodeGuide(guide)).steps[0].detail).toContain("Free flight");
});

it.each([[4, 62, 27, 6344, "Silva Fil'naveth"], [6, 63, 22, 6363, "Bunthen Plainswind"]] as const)(
  "routes race %i through its Nighthaven druid's gossip and keeps ordinary flight masters available", async (race, from, to, id, npc) => {
    const q = data.questById.get(id)!, station = data.flightById.get(from)!;
    const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
    for (const cls of [1, 11]) {
      const character = { ...emptyCharacter(race, cls, 35), zone: station.zone, x: station.x, y: station.y,
        moneyCopper: 0, questLog: [{ questId: id, title: q.name, readyForTurnIn: true }] };
      const flights = new FlightRoutes(applyPlanningOverrides(data, character));
      expect(flights.path(from, to)?.[0].kind).toBe(cls === 11 ? "druid flight" : undefined);
      expect(flights.path(to, from)).toBeNull();
      const ordinary = race === 4 ? [49, 26] : [69, 48];
      expect(flights.path(ordinary[0], ordinary[1])?.[0].kind).toBe("taxi");
      if (race === 4) expect(flights.path(26, 27)?.[0]).toMatchObject({ kind: "taxi", fareCopper: 0 });
      const guide = await planRoute(scope, { character, preferences: defaultPreferences(36) }, { background: true });
      const departure = guide.steps.find(step => step.x === station.x && step.y === station.y);
      if (cls === 11) {
        expect(departure).toMatchObject({ kind: "transport", arrival: { x: data.flightById.get(to)!.x } });
        expect(departure!.title).toContain(npc);
        expect(decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "transport")?.title).toContain(npc);
      } else {
        expect(departure).toBeUndefined();
      }
    }
  },
);

it("keeps Nogg's 30 silver available when a flight precedes Return of the Ring", async () => {
  const quests = [2949, 2950].map(id => data.questById.get(id)!);
  const scope = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(77)!;
  const character = { ...imported(), level: 35, zone: station.zone, x: station.x, y: station.y,
    bagItems: { 9362: 1, 2842: 1, 1206: 1 }, questsDone: [2945], questLog: [{ questId: 2949, title: quests[0].name }] };
  const route = (moneyCopper: number) => planRoute(scope, { character: { ...character, moneyCopper },
    preferences: defaultPreferences(36) }, { background: true });
  const rich = await route(20000), exact = await route(3000);
  for (const guide of [rich, exact]) {
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([2949, 2950]);
  }
  const flightBudget = (guide: typeof rich) => guide.steps.reduce((total, s) => total + (s.fareCeilingCopper ?? s.fareCopper ?? 0), 0);
  expect(flightBudget(rich)).toBeGreaterThan(0);
  expect(flightBudget(rich)).toBeLessThanOrEqual(20000 - 3000);
  expect(flightBudget(exact)).toBe(0);
  expect(exact.summary.estimatedMinutes).toBeGreaterThan(rich.summary.estimatedMinutes);
});

it("books the two cheaper flights separately for Ironband's Progress Report", async () => {
  const q = data.questById.get(301)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const start = data.flightById.get(7)!;
  const character = { ...emptyCharacter(3, 1, 17), zone: start.zone, x: start.x, y: start.y,
    bagItems: { 2637: 1 }, questLog: [{ questId: q.id, title: q.name, readyForTurnIn: true }] };
  const route = async (moneyCopper: number) => (await planRoute(scope, { character: { ...character, moneyCopper },
    preferences: defaultPreferences(18) })).steps.filter(s => s.kind === "fly").map(s => [s.flightTo, s.fareCopper]);
  expect(await route(109)).toEqual([]);
  expect(await route(219)).toEqual([[8, 110]]); // Walk from Thelsamar when the second ticket is out of reach.
  expect(await route(220)).toEqual([[8, 110], [6, 110]]);
  expect(await route(329)).toEqual([[8, 110], [6, 110]]); // One copper short of the direct ticket.
  expect(await route(330)).toEqual([[6, 330]]);
});

it.each([
  { blocked: false, tickets: [[3203, 1260]] },
  { blocked: true, tickets: [[21, 630], [3203, 630]] },
])("books Report to Rog'mar from Thorium Point with the captured Horde network (destination blocked: $blocked)", async ({ blocked, tickets }) => {
  const quest = data.questById.get(95141)!, start = data.flightById.get(75)!;
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character: CharacterProfile = { ...emptyCharacter(6, 1, 50), source: "addon", zone: start.zone, x: start.x, y: start.y,
    moneyCopper: 555938, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
    flightPoints: { known: [10, 11, 13, 17, 18, 20, 21, 22, 23, 25, 29, 30, 38, 40, 55, 58, 61, 70, 75, 76, 77, 80, 3203],
      unavailable: [42, 44, 48, 53, 56, 68, 69, 72, 79, 559, 3242], unavailableFrom: blocked ? [[75, 3203]] : [] } };
  const guide = await planRoute(scope, { character, preferences: defaultPreferences(51) });
  const flights = guide.steps.filter(s => s.kind === "fly");
  expect(flights.map(s => [s.flightTo, s.fareCopper])).toEqual(tickets);
  expect(flights[0]).toMatchObject({ zone: start.zone, x: start.x, y: start.y });
  expect(flights.at(-1)?.arrival).toMatchObject({ zone: 16591, x: 59.61, y: 45.06 });
  if (!blocked) {
    expect(flights[0].title).toBe("Fly to Rog'mar");
    expect(flights[0].detail).toContain("From Thorium Point via Kargath");
    expect(flights[0].observedFare).toBeUndefined();
    const exported = decodeGuide(encodeGuide(guide)).steps[0];
    expect(exported).toMatchObject({ flightTo: 3203, arrival: expect.objectContaining({ zone: 16591 }) });
    expect(exported.detail).toContain("Base fare 12s 60c");
  }
  expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: quest.id });
});

it("books Lakeshire to Booty Bay via Darkshire, or transfers at Sentinel Hill on a smaller budget", async () => {
  const quest = data.questById.get(210)!, start = data.flightById.get(5)!; // Krazek's Cookery
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, 45), zone: start.zone, x: start.x, y: start.y,
    bagItems: { 4085: 1 }, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] };
  async function flights(moneyCopper: number) {
    const guide = await planRoute(scope, { character: { ...character, moneyCopper }, preferences: defaultPreferences(46) });
    expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: quest.id });
    return guide.steps.filter(s => s.kind === "fly").map(s => [s.flightTo, s.fareCopper]);
  }
  expect(await flights(960)).toEqual([[19, 960]]);
  expect(await flights(959)).toEqual([[4, 110], [19, 630]]);
  expect(await flights(739)).toEqual([[19, 630]]); // Walk to the Darkshire master to afford one ticket.
  expect(await flights(629)).toEqual([[12, 330]]);
  expect(await flights(109)).toEqual([]);
});

it.each([[6, 23, 40, 2864, 730, 7.945], [1, 64, 32, 1132, 630, 5.023]] as const)(
  "uses a faster single booking for race %i from station %i to %i", async (race, from, to, id, fare, elapsed) => {
    const q = data.questById.get(id)!, start = data.flightById.get(from)!;
    const scope = { ...data, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
    const character = { ...emptyCharacter(race, 1, q.level), zone: start.zone, x: start.x, y: start.y, z: start.z,
      moneyCopper: 5000, questLog: [{ questId: id, title: q.name, readyForTurnIn: true }] };
    const guide = await planRoute(scope, { character, preferences: defaultPreferences(q.level + 1) });
    expect(guide.steps.filter(s => s.kind === "fly").map(s => [s.flightTo, s.fareCopper])).toEqual([[to, fare]]);
    const legs = new FlightRoutes(applyPlanningOverrides(data, character)).path(from, to, 5000)!;
    expect(legs.map(leg => leg.to.id)).toEqual([to]);
    expect(legs[0].minutes + 1).toBeCloseTo(elapsed, 4);
  },
);

it("replans the whole journey to Talvash when a quest fee leaves enough for the Stormwind flight and tram", async () => {
  const q = data.questById.get(2948)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), children: new Map(), inns: [],
    dungeons: [], repeatables: [], mobReputation: [] };
  const start = data.flightById.get(5)!;
  const character = { ...emptyCharacter(3, 1, 37), zone: start.zone, x: start.x, y: start.y,
    bagItems: { 9362: 1, 2842: 1, 1206: 1 }, questsDone: q.preAny, moneyCopper: 3210,
    questLog: [{ questId: q.id, title: q.name, readyForTurnIn: true }] };
  const guide = await planRoute(scope, { character, preferences: defaultPreferences(38) });
  expect(guide.steps.filter(s => s.kind === "fly").map(s => [s.flightTo, s.fareCopper])).toEqual([[2, 210]]);
  expect(guide.steps.some(s => s.kind === "transport" && s.title.includes("tram"))).toBe(true);
  expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: 2948 });
  expect(guide.summary.estimatedMinutes).toBeLessThan(10);
  const unknownOrigin = { ...character, zone: 38, x: undefined, y: undefined, moneyCopper: 3000 };
  const fromZone = await planRoute(scope, { character: unknownOrigin, preferences: defaultPreferences(38) });
  expect(fromZone.steps[0].walkFrom).toBeUndefined();
  const contact = q.end!.locations[0];
  expect(fromZone.summary.estimatedMinutes).toBeCloseTo(travelEstimate(scope, unknownOrigin, contact).minutes + 0.25, 0);
});

it("requires both flights to fit the purse before promising a timed Meal Served Cold", async () => {
  const q = data.questById.get(212)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), children: new Map(), inns: [],
    dungeons: [], repeatables: [], mobReputation: [] };
  const start = data.flightById.get(2)!;
  const character = { ...emptyCharacter(3, 1, q.level + 2), zone: start.zone, x: start.x, y: start.y, bagItems: {},
    updatedAt: new Date().toISOString(), questsDone: q.preAny, questLog: [{ questId: q.id, title: q.name,
      timeLeftSeconds: 1300, timeLeftVerified: true }] };
  const route = (moneyCopper: number) => planRoute(scope, { character: { ...character, moneyCopper }, preferences: defaultPreferences(q.level + 3) });
  expect((await route(1259)).steps.some(s => s.questId === q.id)).toBe(false);
  const guide = await route(1260);
  expect(guide.steps.filter(s => s.kind === "fly").map(s => s.fareCopper)).toEqual([630, 630]);
  expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: q.id });
});

it("uses riding time on the overland connection from Gadgetzan to the Steamwheedle Port boat", () => {
  const rider = applyPlanningOverrides(data, imported([18990]));
  const foot = applyPlanningOverrides(data, imported([]));
  const transfer = (world: Dataset) => new FlightRoutes(world).path(40, -1174070)?.find(leg => leg.kind === "walk");
  expect(transfer(foot)?.minutes).toBeCloseTo(2.9144, 3);
  expect(transfer(rider)?.minutes).toBeCloseTo(2.5118, 3);
  expect(transfer(rider)?.usesGroundMount).toBe(true);
  expect(transfer(foot)?.usesGroundMount).toBeFalsy();
});

it("keeps Tooga with the player on foot even when the road to Torta permits riding", async () => {
  const q = data.questById.get(1560)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(40)!;
  const destination = q.objectives[0].locations[0];
  const rider = imported([18990]);
  const costs = applyPlanningOverrides(scope, rider);
  const freeTravel = travelEstimate(costs, station, { ...destination, walkOnly: false });
  expect(freeTravel.usesGroundMount).toBe(true);
  expect(travelEstimate(costs, station, destination)).toEqual(travelEstimate(data, station, destination));
  const route = await planRoute(scope, { character: { ...rider, zone: station.zone, x: station.x, y: station.y,
    updatedAt: new Date().toISOString(), questLog: [{ questId: q.id, title: q.name, timeLeftSeconds: 3600, timeLeftVerified: true }] },
    preferences: defaultPreferences(50) });
  const escort = route.steps.find(s => s.kind === "explore" && s.questId === q.id);
  expect(escort?.title).toMatch(/Tooga/);
  expect(escort?.rideApproach).toBeFalsy();
  expect(route.steps.some(s => s.kind === "fly" || s.kind === "hearth")).toBe(false);
});

it("uses the synced departure spell on the Raptor Mastery hand-in and compares it with the character's mount", async () => {
  const quest = data.questById.get(194)!;
  const from = quest.objectives[0].locations[0];
  const scope = { ...data, quests: [quest], questById: new Map([[194, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...imported(), race: 6, class: 7, zone: from.zone, x: from.x, y: from.y,
    questLog: [{ questId: 194, title: quest.name, readyForTurnIn: true }] };
  const spell = { spellId: 2645, build: 71139, level: character.level, active: false, canActivate: true,
    mana: 200, manaCost: 100, castMs: 3000 } as const;
  const route = (patch: Partial<CharacterProfile>) => planRoute(scope,
    { character: { ...character, ...patch }, preferences: defaultPreferences(50) }, { background: true });
  const walking = await route({}), cast = await route({ classTravel: spell });
  const active = await route({ classTravel: { ...spell, active: true, canActivate: false, mana: 0 } });
  expect(cast.steps[0]).toMatchObject({ kind: "turnin", questId: 194, travelSpell: 2645 });
  expect(active.steps[0].travelSpell).toBe(2645);
  const saving = (740 / 7) * (1 - 1 / 1.4);
  expect((walking.steps[0].time! - cast.steps[0].time!) * 60).toBeCloseTo(saving - 3, 4);
  expect((walking.steps[0].time! - active.steps[0].time!) * 60).toBeCloseTo(saving, 4);
  for (const text of [stepTravelDetail(cast.steps[0]), decodeGuide(encodeGuide(cast)).steps[0].detail,
    guideToLua([cast], cast.id)]) expect(text).toContain("Ghost Wolf");
  const mount = await route({ classTravel: spell, usableMountSpells: [18990] });
  expect(mount.steps[0].rideApproach).toBe(true);
  expect(mount.steps[0].travelSpell).toBeUndefined();
  for (const patch of [{ classTravel: spell, source: "manual" as const }, { classTravel: spell, class: 1 },
    { knownSpells: [2645] }, { classTravel: { ...spell, mana: 99 } }]) {
    const unconfirmed = await route(patch);
    expect(unconfirmed.steps[0].time).toBe(walking.steps[0].time);
    expect(unconfirmed.steps[0].travelSpell).toBeUndefined();
  }
});

it("disables baked station keys for a different walking graph", async () => {
  const file = await readFile("public/data/forever/ground-mounts.bin");
  const actual = await readFile("public/data/forever/terrain.bin");
  const mask = new GroundMountTerrain(Uint8Array.from(file).buffer);
  const contents = Uint8Array.from(actual);
  await mask.verifyWalkGraph(contents.buffer);
  const terrain = new TerrainRouter(contents.buffer, data.zoneById, mask);
  const station = data.flightPoints.find(p => p.id === 77)!;
  const brigand = data.questById.get(887)!.objectives.find(o => o.target === 3381)!.locations[0];
  expect(terrain.rideableYards(station, brigand)).toBe(1758);
  // An already-active form cannot be carried across the station's buildings,
  // but the outdoor return starts with 403 continuous yards before the break.
  expect(terrain.rideableYards(station, brigand, true)).toBe(0);
  expect(terrain.rideableYards(brigand, station, true)).toBe(403);
  const different = contents.slice();
  different[0] ^= 1;
  await mask.verifyWalkGraph(different.buffer);
  expect(terrain.rideableYards(station, brigand)).toBe(0);
  expect(terrain.rideableYards(brigand, station, true)).toBe(0);
  expect(terrain.groundMountBonus([18990], 71139)).toBe(0);
  expect(terrain.rideableYards({ zone: 17, x: 42, y: 70 }, { zone: 17, x: 42.2, y: 70.3 })).toBe(0);
});

it("prices real quest legs across zones, preserving their separate directional paths", () => {
  const mount = applyPlanningOverrides(data, imported([18990]));
  const from = { zone: 85, x: 59.45, y: 52.4 };
  const to = { zone: 130, x: 42.8, y: 40.86 };
  // The full floor traces for Delivery to Silverpine Forest contain 7 and 9
  // swim edges respectively. Only each direction's longest dry run qualifies.
  expect(mount.terrain?.rideableYards?.(from, to)).toBe(345);
  expect(mount.terrain?.rideableYards?.(to, from)).toBe(396);
  expect(travelEstimate(mount, from, to).terrainYards).toBe(travelEstimate(data, from, to).terrainYards);
});

it("uses the overland Blackrock route when returning The Good Stuff with a mount", async () => {
  const quest = data.questById.get(4286)!;
  const point = quest.objectives[0].locations.find(p => p.zone === 51 && p.x === 29.36)!;
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const route = (spells: number[]) => planRoute(scope, {
    character: { ...imported(spells), race: 1, level: quest.level, zone: point.zone, x: point.x, y: point.y,
      bagItems: { [quest.objectives[0].target!]: quest.objectives[0].amount },
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] },
    preferences: defaultPreferences(quest.level + 1),
  }, { background: true });
  const walking = await route([]), riding = await route([458]);
  expect(walking.steps[0]).toMatchObject({ kind: "fly", title: "Fly to Morgan's Vigil" });
  expect(riding.steps[0]).toMatchObject({ kind: "travel", zone: 46, rideApproach: true });
  expect(decodeGuide(encodeGuide(riding)).steps[0].detail).toContain("Ride the outdoor stretch");
  expect(riding.steps[1]).toMatchObject({ kind: "turnin", questId: 4286, npcId: 9177 });
  const end = { zone: 46, x: 84.56, y: 68.68 };
  expect(data.terrain?.rideableYards?.(point, end)).toBe(1138);
  expect(data.terrain?.rideableYards?.(end, point)).toBe(483);
  // A nearby unindexed floor has the same longest dry run when traced. Its
  // winding approach gets no credit without a stored proof for this pair.
  expect(data.terrain?.rideableYards?.({ zone: 51, x: 29.7, y: 84.1 }, end)).toBe(0);
});

it.each([
  { id: 351, start: { zone: 17, x: 44.46, y: 59.1 }, active: false, destination: "Gadgetzan", boarding: false, arrival: true },
  // Start at the Forever Sin'dorei Tome.
  { id: 5156, start: { zone: 16, x: 59.52, y: 31.31 }, active: true, destination: "Bloodvenom Post", boarding: true, arrival: false },
])("shows the riding instruction on the correct side of the flight to $destination", async ({ id, start, active, destination, boarding, arrival }) => {
  const q = data.questById.get(id)!;
  const scope = { ...data, quests: [q], questById: new Map([[id, q]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  for (const mounted of [true, false]) {
    const character = { ...imported(mounted ? [18990] : []), ...start, level: Math.max(49, q.level),
      questsDone: [...q.preAll, ...q.preAny], questLog: active ? [{ questId: id, title: q.name }] : [] };
    const guide = await planRoute(scope, { character, preferences: defaultPreferences(character.level + 1) }, { background: true });
    const [fly, quest] = guide.steps;
    expect(fly).toMatchObject({ kind: "fly", title: `Fly to ${destination}` });
    expect(quest.questId).toBe(id);
    expect(Boolean(fly.rideApproach)).toBe(mounted && boarding);
    expect(Boolean(quest.rideApproach)).toBe(mounted && arrival);
    if (mounted && arrival) expect(quest.walkFrom).toMatchObject({ zone: fly.arrival?.zone, x: fly.arrival?.x, y: fly.arrival?.y });
    const addon = decodeGuide(encodeGuide(guide)).steps;
    expect(addon.slice(0, 2).map(s => Boolean(s.detail?.includes("Ride the outdoor stretch"))))
      .toEqual([mounted && boarding, mounted && arrival]);
  }
});

it("finishes the Gadgetzan taxi at the same time for riders and walkers, before traveling to the distress beacon", async () => {
  const quest = data.questById.get(351)!;
  const scope = { ...data, quests: [quest], questById: new Map([[351, quest]]),
    children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(77)!;
  for (const mounted of [false, true]) {
    const character = { ...imported(mounted ? [18990] : []), zone: station.zone, x: station.x, y: station.y };
    const result = await planRoute(scope, { character, preferences: defaultPreferences(50) }, { background: true });
    const [taxi, beacon, delivery] = result.steps;
    expect(taxi.title).toBe("Fly to Gadgetzan");
    // 18 seconds to interact, one minute to board and 3.628 minutes in flight.
    expect(taxi.time! - taxi.landingWalkMinutes!).toBeCloseTo(4.928, 6);
    const legs = mapLegs(result.steps, character);
    const replay = replayStep(data, result, 0, legs);
    const flight = replay.segments.filter(s => s.label.startsWith("Flight"));
    // This ticket runs via Freewind Post. Boarding is separate from the flight.
    expect(flight.at(-1)!.end - flight[0].start).toBeCloseTo(217.68, 2);
    const trace = flight.map(s => terrainWorldPoint(data.zoneById.get(s.to!.zone), s.to!)!);
    expect(trace.some(p => Math.hypot(p.north + 2303.2, p.west + 1829.6) < 1)).toBe(true);
    expect(trace.some(p => Math.hypot(p.north + 5455.3, p.west + 2401.9) < 1)).toBe(true);
    expect(replay.segments.some(s => s.label.includes("Riding"))).toBe(mounted);
    expect(replayStep(data, result, 1, legs).seconds).toBe(0);
    expect(taxi.landingWalkMinutes).toBeCloseTo(mounted ? 3.543021 : 4.375164, 5);
    expect(taxi.journeyDestination).toMatchObject({ zone: beacon.zone, x: beacon.x, y: beacon.y, z: beacon.z });
    expect(beacon.time).toBeCloseTo(mounted ? 51.565638 : 52.397781, 5);
    expect(delivery.time).toBeCloseTo(mounted ? 56.135873 : 56.968016, 5);
    expect(result.summary.estimatedMinutes).toBe(delivery.time);
  }
});
