import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { FlightRoutes, normalizeFlightKnowledge, transitFare } from "./flightRoutes";
import type { Dataset, FlightData, FlightTransport, Zone } from "./types";
import { TerrainRouter } from "./terrain";
import flightData from "../../public/data/forever/flight.json?raw";
import zoneData from "../../public/data/forever/zones.json?raw";

it("retains an arrival on the same boat when a quicker arrival at the pier needs another boarding", () => {
  const flightById = new Map([1, 2, 3].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }]));
  const routes = new FlightRoutes({ flightById, flightEdges: new Map(), flightTransports:
    new Map<number, FlightTransport[]>([[1, [{ from: 1, to: 2, kind: "portal", minutes: 1.3 },
      { from: 1, to: 2, kind: "boat", minutes: 0.6 }]], [2, [{ from: 2, to: 3, kind: "boat", minutes: 0.5 }]]]) });
  expect(routes.path(1, 2, 0)?.map(leg => leg.kind)).toEqual(["portal"]);
  expect(routes.path(1, 3, 0)?.map(leg => [leg.kind, leg.boardingMinutes])).toEqual([["boat", 1], ["boat", 0]]);
});

it("keeps a slower affordable connection to the same station and budgets the whole journey", () => {
  const flightById = new Map([1, 2, 3, 4].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }]));
  const network = { flightById,
    flightEdges: new Map([[1, [{ to: 2, cost: 80, rideMinutes: 1 }, { to: 3, cost: 10, rideMinutes: 2 }]],
      [3, [{ to: 2, cost: 20, rideMinutes: 1 }]], [2, [{ to: 4, cost: 40, rideMinutes: 1 }]]]),
    flightTransports: new Map([[1, [{ from: 1, to: 4, kind: "boat" as const, minutes: 6 }]]]) };
  const flights = new FlightRoutes(network);
  expect(flights.path(1, 4)?.map(l => l.to.id)).toEqual([2, 4]);
  expect(flights.path(1, 4, 120)?.map(l => l.to.id)).toEqual([2, 4]);
  const combined = flights.path(1, 4, 130)!;
  expect(combined.filter(leg => leg.startsFlight)).toHaveLength(1);
  expect(transitFare(combined)).toBe(130); // Covers either native itinerary.
  const limited = flights.path(1, 4, 120)!;
  expect(limited.filter(leg => leg.startsFlight)).toHaveLength(2);
  expect(transitFare(limited)).toBe(120);
  expect(flights.path(1, 4, 80)?.map(l => l.to.id)).toEqual([3, 2, 4]);
  expect(flights.path(1, 4, 70)?.map(l => l.to.id)).toEqual([3, 2, 4]);
  expect(flights.path(1, 4, 69)?.map(l => l.kind)).toEqual(["boat"]);
  expect(flights.path(1, 4, 0)?.map(l => l.kind)).toEqual(["boat"]);
  expect(flights.path(2, 4, 39)).toBeNull();
});

it("preserves unobserved stations and resolves legacy taxi names only within the character's faction", () => {
  const points = [
    { id: 11, name: "Crossroads, Barrens", factionMask: 2, zone: 1, x: 50, y: 50 },
    { id: 18, name: "Booty Bay, Stranglethorn", factionMask: 2, zone: 2, x: 50, y: 50 },
    { id: 19, name: "Booty Bay, Stranglethorn", factionMask: 1, zone: 2, x: 50, y: 60 },
  ];
  expect(normalizeFlightKnowledge(undefined, points, 2)).toBeUndefined();
  expect(normalizeFlightKnowledge({ known: ["unknown translation"], unavailable: [] }, points, 2)).toBeUndefined();
  expect(normalizeFlightKnowledge({ known: ["Booty Bay, Stranglethorn", 999], unavailable: [18, "Crossroads, Barrens"] }, points, 2))
    .toEqual({ known: [18], unavailable: [11] });
});

it("keeps public transit while an unlearned taxi connection waits for a physical visit", () => {
  const network = {
    flightById: new Map([1, 2, 3, 4].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }])),
    flightEdges: new Map([[1, [{ to: 2, cost: 200 }]], [2, [{ to: 3, cost: 100 }]]]),
    flightTransports: new Map([[4, [{ from: 4, to: 2, kind: "boat" as const, minutes: 4 }]]]),
  };
  const flights = new FlightRoutes(network, { known: [1, 3], unavailable: [2] });
  expect(flights.path(1, 3)).toBeNull();
  expect(flights.path(4, 3)?.map(l => l.kind)).toEqual(["boat", "taxi"]);
  expect(flights.discover(2).path(1, 3)?.map(l => l.kind)).toEqual(["taxi", "taxi"]);
  expect(flights.path(1, 3)).toBeNull();
});

it("reuses a departure tree for new and unreachable destinations and keeps catalog order for ties", () => {
  const network: Pick<Dataset, "flightById" | "flightEdges" | "flightTransports"> = {
    flightById: new Map([1, 2, 3, 4, 5].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }])),
    flightEdges: new Map([[1, [{ to: 3, cost: 200 }, { to: 2, cost: 200 }]]]),
    flightTransports: new Map([
      [3, [{ from: 3, to: 4, kind: "boat", minutes: 3 }]],
      [2, [{ from: 2, to: 4, kind: "zeppelin", minutes: 3 }]],
    ]),
  };
  const reads = vi.spyOn(network.flightEdges, "get");
  const flights = new FlightRoutes(network);
  expect(flights.path(1, 4)?.map(leg => [leg.to.id, leg.kind])).toEqual([[3, "taxi"], [4, "boat"]]);
  expect(flights.path(1, 2)?.map(leg => leg.to.id)).toEqual([2]);
  expect(flights.path(1, 5)).toBeNull();
  expect(reads).toHaveBeenCalledTimes(4);
  expect(flights.path(4, 1)).toBeNull();
});

function foreverTransit() {
  const flight: FlightData = JSON.parse(flightData);
  const flightById = new Map(flight.points.map(p => [p.id, p]));
  const flightTransports = new Map<number, FlightTransport[]>();
  for (const edge of flight.transports) {
    flightTransports.set(edge.from, [...(flightTransports.get(edge.from) ?? []), edge]);
  }
  const zoneById = new Map((JSON.parse(zoneData) as Zone[]).map(z => [z.id, z]));
  const packed = readFileSync("public/data/forever/terrain.bin");
  const terrain = new TerrainRouter(Uint8Array.from(packed).buffer, zoneById);
  return { flightById, flightEdges: new Map(), flightTransports, terrain };
}

it("links the Darnassus portal, village path, and boat in both directions without a learned taxi", () => {
  const dataset = foreverTransit();
  const { flightById, terrain } = dataset;
  expect(flightById.get(-527)).toMatchObject({ zone: 1657, x: 29.13, y: 41.21, factionMask: 1 });
  expect(flightById.get(-542)).toMatchObject({ zone: 141, x: 55.87, y: 89.34, factionMask: 1 });
  const routes = new FlightRoutes(dataset, { known: [], unavailable: [26, 27] });
  for (const [from, to] of [[-527, 26], [26, -527]]) {
    const legs = routes.path(from, to)!;
    expect(legs.map(leg => leg.kind)).toEqual(from === -527 ? ["portal", "walk", "boat", "walk"] : ["walk", "boat", "walk", "portal"]);
    for (const walk of legs.filter(leg => leg.kind === "walk")) {
      expect(walk.minutes).toBeCloseTo(terrain.distance(walk.from, walk.to)! / 420);
      expect(walk.minutes).toBeGreaterThan(0.25);
      expect(walk.minutes).toBeLessThan(3);
    }
    expect(legs.find(leg => leg.kind === "portal")?.minutes).toBeCloseTo(5 / 60);
  }
  // Without a verified path on the island, retain the portal and boat but
  // never substitute a zero-cost transfer between their separate endpoints.
  const detached = new FlightRoutes({ ...dataset, terrain: undefined });
  expect(detached.path(-527, -542)?.[0].kind).toBe("portal");
  expect(detached.path(-527, 26)).toBeNull();
  expect(normalizeFlightKnowledge({ known: [-527, -542], unavailable: [] }, [...flightById.values()], 1)).toBeUndefined();
});

it("connects the two Mesa Elevator towers to the mesa and to Mulgore on their recorded floors", () => {
  const dataset = foreverTransit();
  const routes = new FlightRoutes(dataset);
  const bloodhoof = { zone: 215, x: 46.9, y: 60.2 };
  for (const [lower, upper] of [[-4171, -4170], [-47296, -47297]]) {
    const foot = dataset.flightById.get(lower)!, top = dataset.flightById.get(upper)!;
    expect(foot).toMatchObject({ zone: 1638, z: 69 });
    const measured = dataset.terrain.distance(bloodhoof, foot)!;
    expect(measured).toBeGreaterThan(900);
    expect(measured).toBeLessThan(1800);
    expect(dataset.terrain.distance(foot, top)).toBe(Infinity);
    expect(dataset.terrain.distance(top, foot)).toBe(Infinity);
    const up = routes.path(lower, 22)!, down = routes.path(22, lower)!;
    expect(up.map(leg => leg.kind)).toEqual(["lift", "walk"]);
    expect(down.map(leg => leg.kind)).toEqual(["walk", "lift"]);
    expect(up[0].to.id).toBe(upper);
    expect(up[1].minutes).toBeCloseTo(dataset.terrain.distance(top, dataset.flightById.get(22)!)! / 420);
    expect(down[0].minutes).toBeCloseTo(dataset.terrain.distance(dataset.flightById.get(22)!, top)! / 420);
  }
});

it("uses directional ride time independently of the copper fare", () => {
  const flight: FlightData = JSON.parse(flightData);
  const outbound = flight.links.find(([from, to]) => from === 18 && to === 20)!;
  const inbound = flight.links.find(([from, to]) => from === 20 && to === 18)!;
  expect(outbound[2]).toBe(630);
  expect(inbound[2]).toBe(630);
  expect(outbound[3]! * 60).toBeCloseTo(101.6, 0);
  expect(inbound[3]! * 60).toBeCloseTo(80.7, 0);
  const graph = new FlightRoutes({
    flightById: new Map(flight.points.map(p => [p.id, p])),
    flightEdges: new Map([
      [18, [{ to: 20, cost: 1, rideMinutes: outbound[3] }]],
      [20, [{ to: 18, cost: 10000, rideMinutes: inbound[3] }]],
    ]),
    flightTransports: new Map(),
  });
  expect(graph.path(18, 20)?.[0].minutes).toBe(outbound[3]);
  expect(graph.path(20, 18)?.[0].minutes).toBe(inbound[3]);
});

it("reuses equivalent discoveries while isolating the original character and boarding restrictions", () => {
  const flightById = new Map([1, 2, 3, 4].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }]));
  const data = { flightById, flightEdges: new Map([[2, [{ to: 3, cost: 15, rideMinutes: 0.6 }]]]), flightTransports: new Map() };
  const capture = { known: [1], unavailable: [3, 2], unavailableFrom: [[1, 3] as [number, number]] };
  const opening = new FlightRoutes(data, capture);
  const first = opening.discover(2);
  const second = opening.discover(3);
  const complete = first.discover(3);
  expect(second.discover(2)).toBe(complete);
  expect(first.canBook(2, 3)).toBe(false);
  expect(second.canBook(2, 3)).toBe(true);
  expect(complete.canBook(2, 3)).toBe(true);
  expect(complete.canBook(1, 3)).toBe(false);
  expect(complete.path(2, 3, 15)?.[0].fareCopper).toBe(15);
  expect(complete.path(2, 3, 14)).toBeNull();
  expect(complete.unobserved(4)).toBe(true);
  expect(opening.canBook(2, 3)).toBe(false);
  const other = new FlightRoutes(data, { ...capture, unavailableFrom: [] }).discover(3).discover(2);
  expect(other).not.toBe(complete);
  expect(other.canBook(1, 3)).toBe(true);
});
