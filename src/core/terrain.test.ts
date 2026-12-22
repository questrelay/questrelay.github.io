/// <reference types="node" />
import { readFileSync } from "node:fs";
import { zlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { TerrainRouter, terrainMapPoint, terrainWorldPoint } from "./terrain";
import type { Location, Zone } from "./types";
import zoneData from "../../public/data/forever/zones.json?raw";

const zones = new Map<number, Zone>((JSON.parse(zoneData) as Zone[]).map(z => [z.id, z]));
const point = (zone: number, x: number, y: number): Location => ({ zone, x, y });
let terrain: TerrainRouter;
function terrainBytes() {
  const bytes = readFileSync("public/data/forever/terrain.bin");
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
}
function router() {
  if (!terrain) terrain = new TerrainRouter(terrainBytes(), zones);
  return terrain;
}

function yards(a: Location, b: Location) {
  const p = terrainWorldPoint(zones.get(a.zone), a)!;
  const q = terrainWorldPoint(zones.get(b.zone), b)!;
  return Math.hypot(p.north - q.north, p.west - q.west);
}

describe("Forever walking terrain", () => {
  // Factoruide's Valley of Trials regression: the points are on opposite sides
  // of the north ridge. Both directions have to go south through the valley exit.
  const inside = point(14, 44.5, 56.5);
  const behind = point(14, 42, 50.5);
  it.each([[inside, behind], [behind, inside]])("leaves the valley by its eastern road", (a, b) => {
    const distance = router().distance(a, b)!;
    expect(distance).toBeGreaterThan(4 * yards(a, b));
    expect(distance).toBeLessThan(2500);
    const path = router().path(a, b)!;
    expect(path[0]).toEqual(a);
    expect(path.at(-1)).toEqual(b);
    expect(Math.min(...path.map(p => yards(p, point(14, 47.4, 67.7))))).toBeLessThan(120);
    const drawn = path.slice(1).reduce((d, p, i) => d + yards(p, path[i]), 0);
    expect(Math.abs(distance - drawn)).toBeLessThan(0.2 * drawn);
  });

  it("follows the Searing Gorge canyon and the Coldridge tunnel", () => {
    const canyon = router().distance(point(51, 62.1, 59.7), point(51, 38, 27))!;
    expect(canyon).toBeGreaterThan(1000);
    expect(canyon).toBeLessThan(1550);
    const path = router().path(point(1, 29, 66), point(1, 46, 52))!;
    expect(Math.min(...path.map(p => yards(p, point(1, 33, 69.3))))).toBeLessThan(120);
  });

  it("routes equivalent coordinates on overlapping zone maps to the same place", () => {
    const durotar = point(14, 46, 7);
    const city = terrainMapPoint(zones.get(1637), terrainWorldPoint(zones.get(14), durotar)!)!;
    expect(router().distance(durotar, city)).toBeCloseTo(0);
    const start = point(14, 51.9, 43.5);
    expect(router().distance(start, city)).toBeCloseTo(router().distance(start, durotar)!);
    expect(router().path(start, city)?.at(-1)).toEqual(city);
  });

  it("distinguishes a disconnected island from points outside the dataset", () => {
    expect(router().distance(point(141, 56, 59), point(148, 37, 44))).toBe(Infinity);
    expect(router().path(point(141, 56, 59), point(148, 37, 44))).toBeUndefined();
    expect(router().distance(inside, point(999999, 50, 50))).toBeUndefined();
    expect(router().distance(inside, point(1, 29, 66))).toBeUndefined();
  });

  it.each([
    [31.75, 65.87, 31.32, 62.69, 130],
    [52.22, 25.59, 54.22, 26.91, 140],
  ])("requires the Thunder Bluff lift between its lower and upper floors", (ax, ay, bx, by, height) => {
    const lower = { ...point(1638, ax, ay), z: 69 }, upper = { ...point(1638, bx, by), z: height };
    for (const [from, to] of [[lower, upper], [upper, lower]]) {
      expect(router().distance(from, to)).toBe(Infinity);
      expect(router().path(from, to)).toBeUndefined();
    }
  });

  it.each([
    [33.41, 22.58], [33.50, 22.61], [33.39, 22.51], [33.42, 22.13],
  ])("reaches the Camp Grev'rek tent at %s, %s from the plain via the northern trail", (x, y) => {
    const tent = point(215, x, y);
    const elderRise = { ...point(1638, 75.65, 31.61), z: 159 };
    const flightMaster = { ...point(215, 39.8, 35.69), z: 176.95 };
    const base = { ...point(1638, 52.22, 25.59), z: 69 };
    expect(router().distance(elderRise, tent)).toBe(Infinity);
    expect(router().distance(tent, flightMaster)).toBe(Infinity);
    for (const [from, to] of [[base, tent], [tent, base]]) {
      const path = router().path(from, to)!;
      expect(path).toBeDefined();
      expect(Math.min(...path.map(p => yards(p, point(215, 39.7, 16.9))))).toBeLessThan(30);
    }
  });

  it("does not snap a known lower floor or an unrelated ambiguous point into the tent", () => {
    const base = { ...point(1638, 52.22, 25.59), z: 69 };
    expect(router().path(base, { ...point(215, 33.41, 22.58), z: 180 })).toBeUndefined();
    expect(router().path(base, point(215, 33.40, 22.58))).toBeUndefined();
  });

  it("leaves the isolated representative of 148 Un'Goro crystal spawns unverified", () => {
    const start = point(490, 33.1, 60.8);
    const crystal = { ...point(490, 58.9, 50.7), source: "object", count: 148 };
    expect(router().distance(start, crystal)).toBeUndefined();
    expect(router().path(start, crystal)).toBeUndefined();
  });

  it.each([
    [85, 60.74, 51.50, 35, 58.66, 30.77, 32], // Wanted! / Maggot Eye
    [148, 38.11, 41.17, 7, 38.24, 28.80, -21], // Silver Dawning's Lockbox
    [148, 38.11, 41.17, 7, 39.63, 27.46, -42], // Mist Veil's Lockbox
    [141, 57.81, 41.65, 1319, 56.58, 28.28, undefined], // Webwood Venom
  ] as const)("leaves incomplete interior geometry in zone %i available for estimation", (zone, ax, ay, az, bx, by, bz) => {
    const a = { ...point(zone, ax, ay), z: az }, b = { ...point(zone, bx, by), z: bz };
    for (const [from, to] of [[a, b], [b, a]]) {
      expect(router().distance(from, to)).toBeUndefined();
      expect(router().path(from, to)).toBeUndefined();
    }
  });

  it("returns the reference gate search costs across repeated multi-goal queries", () => {
    const plain = terrainBytes();
    // The v1 header reads the original directed gate matrix without the
    // v2 contraction index. The tile payloads and walk costs are identical.
    new Uint8Array(plain)[3] = 49;
    const reference = new TerrainRouter(plain, zones);
    const candidates = [inside, behind, point(14, 47.4, 67.7), point(17, 52, 30),
      point(1, 29, 66), point(1, 46, 52), point(51, 62.1, 59.7), point(51, 38, 27),
      point(490, 33.1, 60.8), point(141, 56, 59), point(148, 37, 44)];
    const expected = candidates.map(a => candidates.map(b => reference.distance(a, b)));
    for (let repeat = 0; repeat < 10; repeat++) {
      for (let i = 0; i < candidates.length; i++) {
        expect(candidates.map(b => router().distance(candidates[i], b))).toEqual(expected[i]);
      }
    }
  });
});

// A twelve-yard ledge over a road; a swimmer can continue east from the
// road, and the next cell contains only lava. No other tile covers the area.
function ledge(eastwardOnly = false) {
  const bytes = (n: number, width: number) => Array.from({ length: width }, (_, i) => (n >>> (8 * i)) & 255);
  const tile = (data: number[]) => Array.from(zlibSync(Uint8Array.from(data)));
  const counts = new Array(4096).fill(0);
  counts.splice(32 * 64 + 31, 4, 1, 2, 1, 1);
  const floors = tile([
    ...bytes(5, 2), ...counts, eastwardOnly ? 8 : 12, 12, 4, 6, 1,
    ...[eastwardOnly ? 3 : 1, 1, 2, 1, 0].flatMap(n => bytes(n, 4)), ...[0, 0, 12, 0, 0].flatMap(n => bytes(n, 2)),
    8, eastwardOnly ? 8 : 12, 0, 4, 0, ...bytes(1, 2), ...bytes(2, 2), 8, 0,
  ]);
  const graph = tile([
    1, 0, 0, 0, 32, 32, ...bytes(floors.length, 4), 0, 0, 0, 0,
    ...bytes(eastwardOnly ? 2 : 1, 4), 0, 0, ...bytes(2, 4), ...bytes(1, 4),
    ...(eastwardOnly ? [0, 0, ...bytes(3, 4), ...bytes(1, 4)] : []),
  ]);
  const binary = Uint8Array.from([87, 70, 84, 49, ...bytes(graph.length, 4), ...graph, ...floors]);
  const original = zones.get(14)!;
  const zone = { ...original, map: { ...original.map!, bounds: { map: 0, minX: -1600 / 3, minY: -1600 / 3, maxX: 0, maxY: 0 } } };
  const at = (col: number, z?: number) => ({ zone: zone.id, x: (col + 0.5) / 64 * 100, y: 32.5 / 64 * 100, z });
  return { at, terrain: new TerrainRouter(binary.buffer, new Map([[zone.id, zone]])) };
}

it("honors the one-way drop and charges the swimming rate on the road", () => {
  const { terrain, at } = ledge();
  expect(terrain.distance(at(32, 12), at(32, 0))).toBeCloseTo(25 / 6);
  expect(terrain.distance(at(32, 0), at(32, 12))).toBe(Infinity);
  expect(terrain.distance(at(32, 0), at(33))).toBeCloseTo(12.5);
  expect(terrain.distance(at(33), at(33.25))).toBeCloseTo(3.125);
  expect(terrain.path(at(31), at(32))).toBeUndefined(); // height needed at this overlap
  terrain.path(at(32, 0), at(33));
  const selected = { ...at(33), source: "object", sourceId: 77 };
  expect(terrain.path(at(32, 0), selected)?.at(-1)).toEqual(selected);
});

it("leaves an endpoint on lava or on a tile without a recorded floor unverified", () => {
  const { terrain, at } = ledge();
  expect(terrain.path(at(31), at(34))).toBeUndefined();
  expect(terrain.path(at(31), at(30))).toBeUndefined();
});

it("preserves a one-way exit from a small recorded ledge beside a large walkable area", () => {
  const { terrain, at } = ledge(true);
  expect(terrain.distance(at(31), at(32, 0))).toBeCloseTo(25 / 3);
  expect(terrain.distance(at(32, 0), at(31, 0))).toBe(Infinity);
  expect(terrain.distance(at(32, 0), at(31))).toBeUndefined();
});

it("recomputes the floor and projection when a reused location moves", () => {
  const { terrain, at } = ledge();
  const road = at(32, 0), moving = { ...road };
  expect(terrain.distance(road, moving)).toBe(0);
  moving.z = 12;
  expect(terrain.distance(road, moving)).toBe(Infinity);
  Object.assign(moving, at(33));
  expect(terrain.distance(road, moving)).toBeCloseTo(12.5);
  moving.y = 0;
  expect(terrain.distance(road, moving)).toBeUndefined();
  Object.assign(moving, road, { zone: -1 });
  expect(terrain.distance(road, moving)).toBeUndefined();
  Object.assign(moving, road);
  expect(terrain.distance(road, moving)).toBe(0);
});
