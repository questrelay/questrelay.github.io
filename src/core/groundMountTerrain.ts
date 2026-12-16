import { unzlibSync } from "fflate";
import { BLOCKED, SURFACE, SWIM } from "./terrainGraph";
import type { Floor } from "./terrainSearch";

/** Share the exact directed run between the offline distance index and map playback.
 * A diagonal needs permission on both corners as well as the two endpoints. */
export function mountRuns(floors: Floor[], mask: GroundMountTerrain) {
  const dry = (floor: Floor) => (floor.flags & (SURFACE | SWIM | BLOCKED)) === SURFACE;
  let run = 0, start = 0;
  let longest = { start: 0, end: 0, cost: 0 };
  let prefix = longest;
  for (let i = 1; i < floors.length; i++) {
    const a = floors[i - 1], b = floors[i], map = a.tile.map;
    const dr = Math.abs(a.row - b.row), dc = Math.abs(a.col - b.col);
    if ((dr || dc) && dr <= 1 && dc <= 1 && dry(a) && dry(b) &&
        mask.permits(map, a.row, a.col) && mask.permits(map, b.row, b.col) &&
        mask.permits(map, a.row, b.col) && mask.permits(map, b.row, a.col)) {
      run += dr && dc ? 14 : 10;
      if (run > longest.cost) longest = { start, end: i, cost: run };
      if (start === 0) prefix = longest;
    } else {
      start = i;
      run = 0;
    }
  }
  return { longest, prefix };
}

/** Nonempty 64x64 tiles of dry ADT ground outside every map-object footprint.
 * A ground flag on the walk graph alone does not establish permission to ride. */
export class GroundMountTerrain {
  private tiles = new Map<number, Uint8Array>();
  private bonuses = new Map<number, number>();

  private groups = new Map<number, { start: number; count: number }>();
  private index?: DataView;
  private expectedTerrain?: Uint8Array;
  private verified = false;
  private readonly clientBuild: number;
  private readonly stride: number;

  constructor(data: ArrayBuffer) {
    const magic = new DataView(data).getUint32(0);
    if (![0x51524d33, 0x51524d34, 0x51524d35].includes(magic)) throw new Error("Unsupported ground mount mask");
    this.stride = magic === 0x51524d35 ? 12 : 8;
    const raw = unzlibSync(new Uint8Array(data, 4)), view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    this.clientBuild = view.getUint32(0, true);
    const spells = view.getUint16(4, true), tiles = view.getUint16(6, true);
    if (raw.length < 8 + spells * 5 + tiles * 514) throw new Error("Truncated ground mount mask");
    let at = 8;
    for (let i = 0; i < spells; i++, at += 5) this.bonuses.set(view.getUint32(at, true), raw[at + 4]);
    for (let i = 0; i < tiles; i++, at += 514) this.tiles.set(view.getUint16(at, true), raw.subarray(at + 2, at + 514));
    if (magic !== 0x51524d33) {
      this.expectedTerrain = raw.slice(at, at + 32);
      at += 32;
      const countGroups = view.getUint16(at, true);
      at += 2;
      for (let i = 0; i < countGroups; i++) {
        const floor = view.getUint32(at, true), count = view.getUint16(at + 4, true);
        at += 6;
        this.groups.set(floor, { start: at, count });
        at += count * this.stride;
      }
      this.index = view;
    }
    if (at !== raw.length) throw new Error("Invalid ground mount index");
  }

  async verifyWalkGraph(buffer: ArrayBuffer) {
    if (!this.expectedTerrain) return;
    try {
      const digest = globalThis.crypto?.subtle && new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      this.verified = !!digest?.every((byte, i) => this.expectedTerrain![i] === byte);
    } catch { this.verified = false; }
  }

  get matchesWalkGraph() { return this.verified; }
  get departureTravelBuild() { return this.verified && this.stride === 12 ? this.clientBuild : undefined; }

  indexedRun(from: number, to: number, fromStart: boolean) {
    if (!this.verified || (fromStart && this.stride < 12)) return 0;
    const column = fromStart ? 8 : 4;
    return this.lookup(from, to, column) ?? this.lookup(to, from, column + 2) ?? 0;
  }

  private lookup(floor: number, point: number, column: number) {
    const group = this.groups.get(floor), view = this.index;
    if (!group || !view) return;
    let low = 0, high = group.count - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1, at = group.start + mid * this.stride, id = view.getUint32(at, true);
      if (point === id) return view.getUint16(at + column, true);
      if (point < id) high = mid - 1;
      else low = mid + 1;
    }
  }

  speedBonus(spells: readonly number[], clientBuild?: number) {
    if (!this.verified || clientBuild !== this.clientBuild) return 0;
    let bonus = 0;
    for (const spell of spells) bonus = Math.max(bonus, this.bonuses.get(spell) ?? 0);
    return bonus;
  }

  permits(map: number, row: number, col: number) {
    if (map < 0 || map > 1 || row < 0 || row >= 4096 || col < 0 || col >= 4096) return false;
    const tile = this.tiles.get(map * 4096 + (row >> 6) * 64 + (col >> 6));
    return !!(tile && tile[(row & 63) * 8 + ((col & 63) >> 3)] & (1 << (col & 7)));
  }
}
