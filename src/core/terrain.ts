import { mountRuns, type GroundMountTerrain } from "./groundMountTerrain";
import type { Location, Zone } from "./types";
import { BLOCKED, BoundedCache, CELL_YARDS, LARGE, ORIGIN, SURFACE, SWIM, TerrainIndex } from "./terrainGraph";
import type { TileInfo } from "./terrainGraph";
import { floorKey, TerrainSearch } from "./terrainSearch";
import type { Floor } from "./terrainSearch";

interface WorldPoint { map: number; north: number; west: number }
/** Movement on the edge ending at this point. */
export interface GroundWaypoint { point: Location; swimming?: boolean; boosted?: boolean }
interface TerrainEndpoint {
  zone: number;
  x: number;
  y: number;
  z?: number;
  world: WorldPoint;
  floor?: Floor;
}
interface Barriers {
  islands: Map<number, Set<number>>;
  mesa?: { map: number; ground: number; top: number };
}

export function terrainWorldPoint(zone: Zone | undefined, point: Pick<Location, "x" | "y">): WorldPoint | undefined {
  const b = zone?.map?.bounds;
  if (!b || !(b.maxX > b.minX && b.maxY > b.minY) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  return { map: b.map, north: b.maxX - point.y / 100 * (b.maxX - b.minX), west: b.maxY - point.x / 100 * (b.maxY - b.minY) };
}

export function terrainMapPoint(zone: Zone | undefined, world: WorldPoint): Location | undefined {
  const b = zone?.map?.bounds;
  if (!zone || !b || b.map !== world.map || !(b.maxX > b.minX && b.maxY > b.minY)) return;
  return { zone: zone.id, x: (b.maxY - world.west) / (b.maxY - b.minY) * 100, y: (b.maxX - world.north) / (b.maxX - b.minX) * 100 };
}

const center = (cell: number) => ORIGIN - (cell + 0.5) * CELL_YARDS;
const planar = (a: WorldPoint, b: WorldPoint) => Math.hypot(a.north - b.north, a.west - b.west);
const offset = (p: WorldPoint, floor: Floor) => Math.hypot(center(floor.row) - p.north, center(floor.col) - p.west);
const direct = -1;
// Auberdine Sentinel 38996 walks this doorway from town onto the raised pier
// (creature_movement points 31→32). The sampled floors omit that one crossing.
const pierDoor = [
  { zone: 148, x: 37.21405, y: 44.54778, z: 7.74576 },
  { zone: 148, x: 37.26776, y: 44.44221, z: 7.47583 },
] as const;

// The four XY-only spawns in Camp Grev'rek's large tent sit over buried
// terrain and under a roof. The floor continuous with the entrance is at 187.
// Only infer it for these pins so nearby points still require a known floor.
export const campTentPins = [
  { zone: 215, x: 33.41, y: 22.58 }, // Muln Earthfury
  { zone: 215, x: 33.50, y: 22.61 }, // Nuara Tremorhoof
  { zone: 215, x: 33.39, y: 22.51 }, // Alaana Stormwalker
  { zone: 215, x: 33.42, y: 22.13 }, // Hana Lighthoof
] as const;

/** Travel costs in equivalent walking yards, including slower swimming. A
 * measured component disconnection is Infinity. Missing coverage, an ambiguous
 * floor or an unmapped connection leaves the caller to estimate the journey. */
export class TerrainRouter {
  protected readonly index: TerrainIndex;
  protected readonly search: TerrainSearch;
  private readonly endpoints = new WeakMap<Location, TerrainEndpoint>();
  private snaps = new BoundedCache<string | number, Floor | null>(32768);
  private nearAreas = new BoundedCache<number, number[]>(4096);
  private barriers?: Barriers;
  private auberdineDoor?: ReturnType<TerrainRouter["ends"]> | null;
  private distances = new Map<number | string, number | null>();
  private paths = new BoundedCache<string, Location[] | null>(96);
  private straightRides = new BoundedCache<string | number, boolean>(32768);
  constructor(buffer: ArrayBuffer, private zones: ReadonlyMap<number, Zone>, private mounts?: GroundMountTerrain) {
    this.index = new TerrainIndex(buffer);
    this.search = new TerrainSearch(this.index);
  }

  private snap(p: WorldPoint, z?: number) {
    const r = Math.floor((ORIGIN - p.north) / CELL_YARDS), c = Math.floor((ORIGIN - p.west) / CELL_YARDS);
    const tile = this.index.at(p.map, r, c);
    if (!tile) return;
    const cell = (r & 63) * 64 + (c & 63);
    const key = z == null ? tile.index * 4096 + cell : tile.index + "/" + cell + "/" + z;
    const cached = this.snaps.get(key);
    if (cached !== undefined) return cached ?? undefined;
    const floor = this.pickFloor(tile, cell, r, c, z);
    this.snaps.set(key, floor ?? null);
    return floor;
  }

  private pickFloor(tile: TileInfo, cell: number, r: number, c: number, z?: number) {
    const data = this.index.floors(tile);
    const here: number[] = [];
    for (let f = data.offsets[cell]; f < data.offsets[cell + 1]; f++) {
      if (!(data.flags[f] & BLOCKED)) here.push(f);
    }
    if (!here.length) return;
    if (here.length === 1) return this.search.floor(tile, here[0]);
    if (z != null) {
      const best = here.reduce((a, b) => Math.abs(data.heights[a] - z) <= Math.abs(data.heights[b] - z) ? a : b);
      if (Math.abs(data.heights[best] - z) <= 8) return this.search.floor(tile, best);
      return;
    }
    const large = here.filter(f => data.flags[f] & LARGE);
    if (large.length === 1) return this.search.floor(tile, large[0]);
    const surface = large.find(f => data.flags[f] & SURFACE);
    if (surface !== undefined && large.every(f => data.areas[f] === data.areas[surface] &&
        (Math.abs(data.heights[f] - data.heights[surface]) <= 6 || this.search.closeFloors(tile, f, surface)))) {
      return this.search.floor(tile, surface);
    }
    const votes = new Map<number, number>();
    for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
      const row = r + dr, col = c + dc, t = this.index.at(tile.map, row, col);
      if (!t) continue;
      const floors = t === tile ? data : this.index.floors(t), i = (row & 63) * 64 + (col & 63);
      for (let f = floors.offsets[i]; f < floors.offsets[i + 1]; f++) {
        if ((floors.flags[f] & (LARGE | BLOCKED)) !== LARGE) continue;
        const area = floors.areas[f];
        votes.set(area, (votes.get(area) ?? 0) + 1);
      }
    }
    // XY alone cannot tell which deck of a bridge or level of a city a spawn
    // occupies. Accept the dominant surface only when the neighborhood and
    // the cell independently identify it.
    const ranked = here.slice().sort((a, b) => (votes.get(data.areas[b]) ?? 0) - (votes.get(data.areas[a]) ?? 0));
    const best = ranked[0], second = ranked[1];
    if (data.flags[best] & SURFACE && (votes.get(data.areas[best]) ?? 0) > 3 * (votes.get(data.areas[second]) ?? 0)) {
      return this.search.floor(tile, best);
    }
  }

  /** Check the directed floor links on a short, dry line. The shortcut also
   * crosses tile boundaries where the two endpoints straddle the same road. */
  protected straight(a: Floor, b: Floor, riding = false) {
    if (riding && (!(a.flags & SURFACE) || (a.flags & (SWIM | BLOCKED)) || !this.clearStraightCell(a.tile.map, a.row, a.col))) return false;
    const height = Math.abs(b.row - a.row), width = Math.abs(b.col - a.col), span = Math.max(width, height);
    if (span === 0) return floorKey(a) === floorKey(b);
    if (span > 96) return false;
    let t = a.tile, data = this.index.floors(t), floor = a.floor, row = a.row, col = a.col;
    if (data.flags[floor] & SWIM) return false;
    const rSign = Math.sign(b.row - a.row), cSign = Math.sign(b.col - a.col);
    for (let k = 1; k <= span; k++) {
      const nr = a.row + rSign * Math.round(height * k / span), nc = a.col + cSign * Math.round(width * k / span);
      const dr = nr - row, dc = nc - col;
      const dir = dr === 0 ? (dc < 0 ? 2 : 3) : dc === 0 ? (dr < 0 ? 0 : 1) : (dr < 0 ? 4 : 6) + Number(dc > 0);
      const next = (nr >>> 6) === t.y && (nc >>> 6) === t.x ? t : this.index.at(t.map, nr, nc);
      if (!next) return false;
      const nextData = next === t ? data : this.index.floors(next);
      const cell = (nr & 63) * 64 + (nc & 63), base = nextData.offsets[cell];
      const ordinal = k === span ? b.floor - base : 0;
      if (!(ordinal === 0 && (data.masks[floor] & (1 << dir))) && !data.extras.get(floor)?.includes(dir * 8 + ordinal)) return false;
      floor = base + ordinal;
      if (floor >= nextData.offsets[cell + 1] || nextData.flags[floor] & (BLOCKED | SWIM)) return false;
      if (riding && (!(nextData.flags[floor] & SURFACE) || !this.clearStraightCell(t.map, nr, nc))) return false;
      row = nr; col = nc; t = next; data = nextData;
    }
    return true;
  }

  private endpoint(point: Location) {
    const { zone, x, y, z } = point;
    const cached = this.endpoints.get(point);
    // Route candidates reuse their waypoints. A moving character can also
    // reuse a location object, so its position and floor must still match.
    if (cached && cached.zone === zone && cached.x === x && cached.y === y && cached.z === z) return cached;
    const world = terrainWorldPoint(this.zones.get(zone), point);
    if (!world) return;
    let floor = this.snap(world, z);
    if (!floor && z == null && zone === 215 && campTentPins.some(p => p.x === x && p.y === y)) {
      floor = this.snap(world, 187);
    }
    const endpoint = { zone, x, y, z, world, floor };
    this.endpoints.set(point, endpoint);
    return endpoint;
  }

  protected ends(from: Location, to: Location) {
    const start = this.endpoint(from), end = this.endpoint(to);
    if (start?.floor && end?.floor && start.world.map === end.world.map) {
      return { a: start.floor, b: end.floor, p: start.world, q: end.world };
    }
  }

  /** Look for the surrounding land or swimmable surface. A missing interior
   * connection is common even when the spawn's XYZ are known. */
  private largeAreasNear(origin: TileInfo, r: number, c: number) {
    const key = origin.index * 4096 + (r & 63) * 64 + (c & 63), cached = this.nearAreas.get(key);
    if (cached) return cached;
    const votes = new Map<number, number>();
    let tile = origin, data = this.index.floors(tile);
    for (let dr = -12; dr <= 12; dr++) for (let dc = -12; dc <= 12; dc++) {
      const row = r + dr, col = c + dc;
      if ((row >> 6) !== tile.y || (col >> 6) !== tile.x) {
        const next = this.index.at(origin.map, row, col);
        if (!next) continue;
        tile = next;
        data = this.index.floors(tile);
      }
      const cell = (row & 63) * 64 + (col & 63);
      for (let n = data.offsets[cell]; n < data.offsets[cell + 1]; n++) {
        if ((data.flags[n] & (BLOCKED | LARGE)) === LARGE) {
          const area = data.areas[n];
          votes.set(area, (votes.get(area) ?? 0) + 1);
        }
      }
    }
    const areas = [...votes.keys()].sort((a, b) => votes.get(b)! - votes.get(a)!);
    this.nearAreas.set(key, areas);
    return areas;
  }

  private knownBarriers() {
    if (this.barriers) return this.barriers;
    const barriers: Barriers = { islands: new Map() };
    // Factoruide overrides/passes.toml declares the tree and the village at
    // its base separate transport-only areas. Resolve their map anchors
    // against this asset because component IDs can change on regeneration.
    for (const at of [{ zone: 141, x: 56, y: 60 }, { zone: 141, x: 55.5, y: 90 }]) {
      const p = terrainWorldPoint(this.zones.get(at.zone), at);
      if (!p) continue;
      const row = Math.floor((ORIGIN - p.north) / CELL_YARDS), col = Math.floor((ORIGIN - p.west) / CELL_YARDS);
      const tile = this.index.at(p.map, row, col);
      if (!tile) continue;
      const [area] = this.largeAreasNear(tile, row, col);
      if (area === undefined) continue;
      const areas = barriers.islands.get(p.map) ?? new Set<number>();
      areas.add(area);
      barriers.islands.set(p.map, areas);
    }
    // The two Thunder Bluff lifts join the same mesa and plain. At the
    // towers these areas overlap in XY, so resolve the actual landing
    // heights from the west lift's recorded transport endpoints.
    const lift = this.ends({ zone: 1638, x: 31.75, y: 65.87, z: 69 }, { zone: 1638, x: 31.32, y: 62.69, z: 130 });
    if (lift && lift.a.area !== lift.b.area) barriers.mesa = { map: lift.p.map, ground: lift.a.area, top: lift.b.area };
    this.barriers = barriers;
    return barriers;
  }

  private confirmedBarrier(a: Floor, b: Floor, from: Location, to: Location) {
    const map = a.tile.map;
    // Evidence for a directional barrier, such as a safe drop off a ledge.
    // For small ledges, an XY-only spawn sample may refer to nearby ground.
    if (((a.flags & LARGE) || from.z != null) && ((b.flags & LARGE) || to.z != null) &&
        this.index.canReach(map, b.area, a.area)) return true;
    const { islands, mesa } = this.knownBarriers();
    if (mesa?.map === map && ((a.area === mesa.ground && b.area === mesa.top) ||
        (a.area === mesa.top && b.area === mesa.ground))) return true;
    const enclosed = islands.get(map);
    if (!enclosed) return false;
    const starts = this.largeAreasNear(a.tile, a.row, a.col), ends = this.largeAreasNear(b.tile, b.row, b.col);
    if (!starts.length || !ends.length) return false;
    if (!starts.every(area => enclosed.has(area)) && !ends.every(area => enclosed.has(area))) return false;
    return !starts.some(start => ends.some(end => this.index.canReach(map, start, end)));
  }

  private crossesPierDoor(a: Floor, b: Floor) {
    if (a.tile.map !== 1) return;
    if (this.auberdineDoor === undefined) this.auberdineDoor = this.ends(...pierDoor) ?? null;
    const door = this.auberdineDoor;
    if (door && this.index.canReach(1, a.area, door.a.area) && this.index.canReach(1, door.b.area, b.area)) return door;
  }

  distance(from: Location, to: Location): number | undefined {
    const ends = this.ends(from, to);
    if (!ends) return;
    const { a, b, p, q } = ends;
    const key = this.distanceKey(a, b);
    let distance = this.distances.get(key);
    if (distance === undefined) {
      if (!this.index.canReach(p.map, a.area, b.area)) distance = Infinity;
      else if (this.straight(a, b)) distance = direct;
      else distance = this.search.walk(a, b, false)?.cost ?? null;
      if (this.distances.size >= 131072) this.distances.clear();
      this.distances.set(key, distance);
    }
    if (distance === null) return;
    if (distance === Infinity) {
      const door = this.crossesPierDoor(a, b);
      if (door) {
        const approach = this.distance(from, pierDoor[0]), onward = this.distance(pierDoor[1], to);
        if (approach !== undefined && onward !== undefined) return approach + planar(door.p, door.q) + onward;
      }
      return this.confirmedBarrier(a, b, from, to) ? Infinity : undefined;
    }
    if (distance === direct) return planar(p, q) * ((a.flags & SWIM) ? 1.5 : 1);
    return distance * CELL_YARDS / 10 + offset(p, a) * ((a.flags & SWIM) ? 1.5 : 1) + offset(q, b) * ((b.flags & SWIM) ? 1.5 : 1);
  }

  groundMountBonus(spells: readonly number[], clientBuild?: number) { return this.mounts?.speedBonus(spells, clientBuild) ?? 0; }
  get departureTravelBuild() { return this.mounts?.departureTravelBuild; }

  private clearStraightCell(map: number, row: number, col: number) {
    // The player's exact endpoints may be off the sampled cell centers.
    for (let r = row - 1; r <= row + 1; r++) for (let c = col - 1; c <= col + 1; c++) {
      if (!this.mounts?.permits(map, r, c)) return false;
    }
    return true;
  }

  private distanceKey(a: Floor, b: Floor) {
    const packed = floorKey(a) * (32768 * this.index.tiles.length) + floorKey(b);
    return Number.isSafeInteger(packed) ? packed : floorKey(a) + "/" + floorKey(b);
  }

  rideableYards(from: Location, to: Location, fromStart = false): number {
    if (!this.mounts?.matchesWalkGraph) return 0;
    const ends = this.ends(from, to);
    if (!ends) return 0;
    const { a, b, p, q } = ends, key = this.distanceKey(a, b);
    if (!this.distances.has(key)) this.distance(from, to);
    const distance = this.distances.get(key);
    if (distance === undefined || distance === null || !Number.isFinite(distance)) return 0;
    if (distance !== direct) {
      if (fromStart && !this.clearStraightCell(p.map, a.row, a.col)) return 0;
      return this.mounts.indexedRun(floorKey(a), floorKey(b), fromStart);
    }
    let allowed = this.straightRides.get(key);
    if (allowed === undefined) {
      allowed = this.straight(a, b, true);
      this.straightRides.set(key, allowed);
    }
    return allowed ? planar(p, q) : 0;
  }

  path(from: Location, to: Location): Location[] | undefined {
    const key = [from.zone, from.x, from.y, from.z, to.zone, to.x, to.y, to.z].join("/");
    const cached = this.paths.get(key);
    if (cached !== undefined) return cached ? [from, ...cached, to] : undefined;
    const result = this.buildPath(from, to)?.map(p => p.point);
    this.paths.set(key, result?.slice(1, -1) ?? null);
    return result;
  }

  /** Expand the current leg only. Map drawing and addon export still use the compact path. */
  replayPath(from: Location, to: Location, mode: "foot" | "mount" | "spell"): GroundWaypoint[] | undefined {
    return this.buildPath(from, to, mode);
  }

  private buildPath(from: Location, to: Location, mode?: "foot" | "mount" | "spell"): GroundWaypoint[] | undefined {
    const ends = this.ends(from, to);
    if (!ends) return;
    const { a, b, p } = ends;
    if (!this.index.canReach(p.map, a.area, b.area)) {
      if (!this.crossesPierDoor(a, b)) return;
      const approach = this.buildPath(from, pierDoor[0], mode), onward = this.buildPath(pierDoor[1], to, mode);
      return approach && onward ? [...approach, ...onward] : undefined;
    }
    const boost = mode === "mount" || mode === "spell";
    if (this.straight(a, b)) return [{ point: from }, { point: to, swimming: Boolean(a.flags & SWIM),
      boosted: boost && this.rideableYards(from, to, mode === "spell") > 0 }];
    const walk = this.search.walk(a, b, true);
    const floors = walk && this.search.path(a, b, walk);
    if (!floors) return;
    const startZone = this.zones.get(from.zone), endZone = this.zones.get(to.zone);
    const run = boost && this.mounts?.matchesWalkGraph && this.rideableYards(from, to, mode === "spell") > 0
      ? mountRuns(floors, this.mounts)[mode === "spell" ? "prefix" : "longest"] : undefined;
    const path: GroundWaypoint[] = [{ point: from }];
    for (let i = 0; i < floors.length; i++) {
      const f = floors[i], before = floors[i - 1], after = floors[i + 1];
      if (!mode && before && after && f.row - before.row === after.row - f.row && f.col - before.col === after.col - f.col) continue;
      const point = { map: p.map, north: center(f.row), west: center(f.col) };
      let location = terrainMapPoint(startZone, point)!;
      if (from.zone !== to.zone && (location.x < 0 || location.x > 100 || location.y < 0 || location.y > 100)) {
        location = terrainMapPoint(endZone, point)!;
      }
      path.push({ point: location, swimming: Boolean(f.flags & SWIM), boosted: run && i > run.start && i <= run.end });
    }
    path.push({ point: to, swimming: Boolean(b.flags & SWIM) });
    return path;
  }
}
