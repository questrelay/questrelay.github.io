import { mapLegs } from "./mapWalks";
import { addonFarmInfo } from "./addonFarms";
import { terrainWorldPoint } from "./terrain";
import type { Dataset, Guide, GuideStep, Location } from "./types";

const MAX_WALK_POINTS = 2048;
const COORDINATE_SCALE = 100_000;
const MAX_GUIDE_PATH_BYTES = 8 * 1024 * 1024;

/** Reject a damaged leg as a unit. Skipping individual points could cut across a gap. */
export function checkedWalkPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 5 + 14 * MAX_WALK_POINTS ||
      !/^(1414|1415|2521):/.test(value)) return;
  const points = value.slice(5).split(";");
  if (points.length < 2 || points.length > MAX_WALK_POINTS) return;
  for (const point of points) {
    const pair = /^(\d{1,6}),(\d{1,6})$/.exec(point);
    if (!pair || Number(pair[1]) > COORDINATE_SCALE || Number(pair[2]) > COORDINATE_SCALE) return;
  }
  return value;
}

/** Continents cover walks across zone edges. Zephras Isle has its own outdoor map. */
export function packWalk(path: Location[] | undefined, dataset: Pick<Dataset, "zoneById" | "meta">): string | undefined {
  if (!path || path.length < 2) return;
  const startMap = dataset.zoneById.get(path[0].zone)?.map;
  if (!startMap) return;
  const map = startMap.bounds.map;
  const frame = map === 2991 && startMap.id === 2521 ? startMap :
    dataset.meta.continents.find(c => (c.id === 1414 || c.id === 1415) && c.bounds.map === map);
  if (!frame) return;
  const b = frame.bounds;
  const points: [number, number][] = [];
  for (const point of path) {
    const world = terrainWorldPoint(dataset.zoneById.get(point.zone), point);
    if (!world || world.map !== map) return;
    const east = (b.maxY - world.west) / (b.maxY - b.minY);
    const south = (b.maxX - world.north) / (b.maxX - b.minX);
    if (!(east >= 0 && east <= 1 && south >= 0 && south <= 1)) return;
    const x = Math.round(east * COORDINATE_SCALE), y = Math.round(south * COORDINATE_SCALE);
    const prev = points.at(-1), before = points.at(-2);
    if (prev && x === prev[0] && y === prev[1]) continue;
    if (before && prev) {
      // The terrain router already retains bends. Remove duplicates and forward
      // collinear points after quantization, including long straight tile runs.
      const dx = prev[0] - before[0], dy = prev[1] - before[1];
      const ex = x - prev[0], ey = y - prev[1];
      if (dx * ey === dy * ex && dx * ex + dy * ey > 0) points.pop();
    }
    points.push([x, y]);
    if (points.length > MAX_WALK_POINTS) return;
  }
  if (points.length >= 2) return `${frame.id}:${points.map(([x, y]) => `${x},${y}`).join(";")}`;
}

function transportLanding(dataset: Dataset, landing: NonNullable<GuideStep["arrival"]>) {
  const mapID = dataset.zoneById.get(landing.zone)?.map?.id;
  // A legacy terrain-only map can still provide the onward walk without an in-game arrival pin.
  if (landing.mapID == null || landing.mapID === mapID) return { ...landing, mapID };
}

async function prepareGuide(guide: Guide, dataset: Dataset): Promise<Guide> {
  const terrain = dataset.terrain;
  if (!terrain && !guide.steps.some(step => (step.kind === "transport" && step.arrival) ||
    (step.reputationTarget && (step.killTarget || step.killTargets || step.killGroups)))) return guide;
  // Only keep geometry that belongs to this itinerary and terrain revision.
  const steps: Guide["steps"] = guide.steps.map(step => ({ ...step, farmInfo: addonFarmInfo(step, guide, dataset) ?? step.farmInfo,
    ...(step.kind === "transport" && step.arrival && { arrival: transportLanding(dataset, step.arrival) }),
    ...(terrain ? { walkPath: undefined, arrivalPath: undefined } : {}) }));
  if (!terrain) return { ...guide, steps };
  let remaining = MAX_GUIDE_PATH_BYTES;
  let sliceStart = performance.now();
  for (const leg of mapLegs(steps, guide.startPosition ?? guide.character)) {
    if (!leg.walking) continue;
    const packed = packWalk(terrain.path(leg.from, leg.to), dataset);
    if (packed && packed.length <= remaining) {
      steps[leg.stepIndex][leg.pathField] = packed;
      remaining -= packed.length;
      if (remaining < 12) break;
    }
    if (performance.now() - sliceStart >= 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      sliceStart = performance.now();
    }
  }
  return { ...guide, steps };
}

const prepared = new WeakMap<Dataset, WeakMap<Guide, Promise<Guide>>>();

/** Use on export, so old guides acquire trails and ordinary progress syncs reuse them. */
export async function prepareAddonGuides(guides: Guide[], dataset: Dataset): Promise<Guide[]> {
  let cache = prepared.get(dataset);
  if (!cache) prepared.set(dataset, cache = new WeakMap());
  const results: Guide[] = [];
  for (const guide of guides) {
    let result = cache.get(guide);
    if (!result) {
      result = prepareGuide(guide, dataset);
      cache.set(guide, result);
    }
    try {
      results.push(await result);
    } catch (error) {
      cache.delete(guide);
      throw error;
    }
  }
  return results;
}
