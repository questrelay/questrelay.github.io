import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset, worldDistance } from "./data";
import { emptyCharacter } from "./guide";
import { mapLegs } from "./mapWalks";
import { replayStep, sampleReplay } from "./travelReplay";
import { transitReplay } from "./transitReplay";
import type { Dataset, GuideStep, Location } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const origin = { zone: 17, x: 42, y: 79 };
const stop = { zone: 17, x: 44, y: 79 };
const step = (at: Location, fields?: Partial<GuideStep>): GuideStep =>
  ({ id: "a", kind: "talk", title: "Talk", zoneName: "", ...at, ...fields });
const rider = (spells: number[]) => ({ ...emptyCharacter(6, 1, 60), source: "addon" as const,
  usableMountBuild: 71139, usableMountSpells: spells, ...stop });
function replay(steps: GuideStep[], character = rider([]), index = 0, dataset = data) {
  const guide = { character, steps, startPosition: origin };
  return replayStep(dataset, guide, index, mapLegs(steps, origin));
}

it("runs from the chosen start at seven yards per second, excluding quest time", () => {
  const route = replay([step(stop, { travelMinutes: 0.78, time: 20 })]);
  expect(route.seconds).toBeCloseTo(28.952, 2);
  expect(sampleReplay(data, route, 0).position).toMatchObject(origin);
  expect(worldDistance(data, origin, sampleReplay(data, route, 10).position!)).toBeCloseTo(70);
  expect(sampleReplay(data, route, 99).position).toMatchObject(stop);
});

it.each([
  [[18990], 112, 22.595], [[18990, 23249], 140, 18.976],
] as const)("mounts once, rides at the saved character's speed and dismounts for %j", (spells, yards, seconds) => {
  const route = replay([step(stop, { walkFrom: origin, rideApproach: true })], rider([...spells]));
  expect(route.seconds).toBeCloseTo(seconds, 2);
  expect(sampleReplay(data, route, 2).position).toMatchObject(origin);
  expect(worldDistance(data, origin, sampleReplay(data, route, 13).position!)).toBeCloseTo(yards);
  expect(sampleReplay(data, route, seconds - 1).position).toMatchObject(stop);
});

it("keeps escorts, short hops and unverified mounts on foot", () => {
  const char = rider([23249]);
  expect(replay([step(stop, { walkOnly: true, walkFrom: origin })], char).seconds).toBeCloseTo(28.952, 2);
  expect(replay([step(stop, { walkFrom: origin, rideApproach: true })], { ...char, usableMountBuild: 0 }).seconds)
    .toBeCloseTo(28.952, 2);
  expect(replay([step({ ...stop, x: 42.1 })], char).seconds).toBeCloseTo(1.448, 2);
});

it("follows the actual turns and limits riding to the long dry section between Tirisfal and Silverpine", () => {
  const a = { zone: 85, x: 59.45, y: 52.4 }, b = { zone: 130, x: 42.8, y: 40.86 };
  const steps = [step(b, { walkFrom: a, rideApproach: true })];
  const foot = replay(steps), mounted = replay(steps, rider([23249]));
  const points = data.terrain!.path(a, b)!;
  expect(points.length).toBeGreaterThan(10);
  const atBend = mounted.segments.find(s => s.to?.zone === points[5].zone && s.to.x === points[5].x && s.to.y === points[5].y);
  expect(atBend).toBeDefined();
  expect(foot.seconds - mounted.seconds).toBeGreaterThan(20);
  expect(foot.seconds - mounted.seconds).toBeLessThan(21);
  const swim = mounted.segments.filter(s => s.label === "Swimming");
  expect(swim.reduce((sum, s) => sum + s.end - s.start, 0)).toBeCloseTo(50 * 1.5 / 7);
  expect(sampleReplay(data, mounted, mounted.seconds).position).toMatchObject(b);
});

it("plays approach, scheduled wait, ride and landing in order, without repeating the landing walk", () => {
  const arrival = { ...stop, x: 43 };
  const steps = [
    step(stop, { kind: "transport", walkFrom: origin, time: 3, arrival, journeyDestination: origin, landingWalkMinutes: 0.3,
      passengerTiming: { service: 1, departureOffsetSeconds: 0, cycleSeconds: 240, approachMinutes: 0.5, waitMinutes: 0.5 } }),
    step(origin, { id: "b", walkFrom: arrival }),
  ];
  const route = replay(steps);
  expect(sampleReplay(data, route, 45).position).toMatchObject(stop);
  expect(sampleReplay(data, route, 110).position?.x).toBeCloseTo(43.5, 1);
  expect(sampleReplay(data, route, route.seconds).position).toMatchObject(origin);
  expect(replay(steps, rider([]), 1).seconds).toBe(0);
});

it("never draws a ground shortcut through a manual transfer, missing path or hearthstone", () => {
  expect(replay([step(stop, { kind: "travel", manualTransfer: true })]).seconds).toBe(0);
  expect(replay([step(stop, { walkFrom: origin })], rider([]), 0, { ...data, terrain: undefined }).seconds).toBe(0);
  const hearth = replay([step(stop, { kind: "hearth", time: 0.5 })]);
  expect(sampleReplay(data, hearth, 12).position).toMatchObject(origin);
  expect(sampleReplay(data, hearth, 30).position).toMatchObject(stop);
});

it("follows both sides of the Ratchet boat crossing, with no line between continents", () => {
  const start = data.flightById.get(-1005047)!, end = data.flightById.get(-1005065)!;
  const route = replay([step(start, { kind: "transport", arrival: end, walkFrom: start,
    time: (20 + 106.808) / 60, passengerTiming: { service: 4, departureOffsetSeconds: 60,
      cycleSeconds: 350.823, approachMinutes: 0, waitMinutes: 20 / 60 } })]);
  expect(route.seconds).toBeCloseTo(126.808);
  expect(sampleReplay(data, route, 10).position).toMatchObject({ x: 63.54, y: 38.61 });
  const departing = sampleReplay(data, route, 29).position!;
  expect(departing.zone).toBe(17);
  expect(worldDistance(data, start, departing)).toBeGreaterThan(50);
  expect(sampleReplay(data, route, 120).position?.zone).toBe(33);
  expect(route.segments.some(s => s.from?.zone === 17 && s.to?.zone === 33)).toBe(false);
});

it("waits at the portal instead of moving over outdoor terrain during a teleport", () => {
  const start = data.flightById.get(-527)!, end = data.flightById.get(-542)!;
  const trip = replay([step(start, { kind: "transport", arrival: end, walkFrom: start, time: 1.4 })]);
  expect(trip.seconds).toBe(5);
  expect(sampleReplay(data, trip, 3).position).toMatchObject({ x: start.x, y: start.y });
  expect(sampleReplay(data, trip, 5).position).toMatchObject(end);
  expect(trip.tracks).toHaveLength(0);
});

it("keeps the ship at Southshore for the scheduled intermediate stop before landing at Auberdine", () => {
  const start = data.flightById.get(-1170116)!, end = data.flightById.get(-1170133)!;
  const trip = replay([step(start, { kind: "transport", arrival: end, walkFrom: start,
    passengerTiming: { service: 5, departureOffsetSeconds: 60, cycleSeconds: 486.226, approachMinutes: 0, waitMinutes: 0 } })]);
  expect(trip.seconds).toBeCloseTo(285.796, 2);
  expect(sampleReplay(data, trip, 170).position).toMatchObject({ zone: 267, x: 50.59, y: 70.07 });
  expect(sampleReplay(data, trip, 286).position?.zone).toBe(148);
});

it("resolves the client path of each ordinary flight and scheduled vessel, including shared station pins", () => {
  const missing: string[] = [];
  const check = (from: number, to: number, taxi: boolean) => {
    const a = data.flightById.get(from)!, b = data.flightById.get(to)!;
    const trip = step(a, { kind: taxi ? "fly" : "transport", arrival: b, flightTo: taxi ? to : undefined });
    const trace = transitReplay(data, rider([]), trip);
    if (!trace?.length || trace.some(segment => !(segment.seconds > 0) || worldDistance(data, segment.from, segment.to) == null)) {
      missing.push(a.name + " → " + b.name);
    }
  };
  for (const [from, to, , , access] of data.flightLinks) {
    if (access !== "native" && from !== to && data.flightById.get(from)?.factionMask && data.flightById.get(to)?.factionMask)
      check(from, to, true);
  }
  for (const [from, edges] of data.flightTransports) {
    for (const edge of edges) if (["boat", "zeppelin", "skycutter"].includes(edge.kind)) check(from, edge.to, false);
  }
  expect(missing).toEqual([]);
});
