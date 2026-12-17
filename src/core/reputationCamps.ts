import { sameZoneWalk, zoneDistance } from "./data";
import type { Dataset, Location, MobReputation } from "./types";

// At ordinary running speed, the edge of a camp is about 25 seconds from its center.
const CAMP_RADIUS_YARDS = 175;
const RUN_YARDS_PER_SECOND = 7;
export const DEFAULT_RESPAWN_SECONDS = 300;

interface Spawn {
  mob: MobReputation;
  location: Location;
  east: number;
  north: number;
}

interface CampMember {
  mob: MobReputation;
  location: Location;
  anchorYards: number;
  spawns: Location[];
  spawnCount: number;
  walkSeconds: number;
  walkTo: Map<number, number>;
}

export interface ReputationCamp {
  location: Location;
  members: CampMember[];
}

/** Include the camp when the character is within one camp radius of an actual pull. */
export function campNearPoint(dataset: Dataset, camp: ReputationCamp,
  point: { zone?: number | null; x?: number | null; y?: number | null }): boolean {
  if (point.zone !== camp.location.zone || point.x == null || point.y == null) return false;
  const here = { zone: camp.location.zone, x: point.x, y: point.y };
  if (zoneDistance(dataset, camp.location.zone, here, camp.location) > 2 * CAMP_RADIUS_YARDS) return false;
  return camp.members.some(m => m.spawns.some(spawn => zoneDistance(dataset, here.zone, here, spawn) <= CAMP_RADIUS_YARDS &&
    sameZoneWalk(dataset, here, spawn) <= CAMP_RADIUS_YARDS));
}

export interface CampOffer {
  gain: number;
  limit?: number;
  combatSeconds?: number;
  /** Observed solo time between kills already includes ordinary within-camp movement. */
  cycleSeconds?: number;
}

export interface CampFarmPlan {
  kills: { mob: MobReputation; count: number }[];
  location: Location;
  gain: number;
  seconds: number;
}

function distance(a: Spawn, b: Spawn): number {
  return Math.hypot(a.east - b.east, a.north - b.north);
}

function makeCamp(dataset: Dataset, anchor: Spawn, spawns: Spawn[]): ReputationCamp {
  const walk = (a: Spawn, b: Spawn) => a === b ? 0 : dataset.terrain?.distance(a.location, b.location) ?? distance(a, b);
  const groups = new Map<number, Spawn[]>();
  for (const spawn of spawns) {
    const id = spawn.mob.creatureId;
    const points = groups.get(id);
    if (points) points.push(spawn);
    else groups.set(id, [spawn]);
  }
  const members = Array.from(groups, ([id, points]) => {
    // Typical walk within one population and the shortest walk to each other population.
    let walkSeconds = 0;
    const walkTo = new Map<number, number>();
    if (points.length > 1) {
      for (const point of points) {
        let nearest = Infinity;
        for (const other of points) if (point !== other && distance(point, other) < nearest) nearest = Math.min(nearest, walk(point, other));
        walkSeconds += nearest / (points.length * RUN_YARDS_PER_SECOND);
      }
    }
    for (const [otherId, others] of groups) {
      if (otherId === id) continue;
      let nearest = Infinity;
      for (const p of points) for (const q of others) if (distance(p, q) < nearest) nearest = Math.min(nearest, walk(p, q));
      walkTo.set(otherId, nearest / RUN_YARDS_PER_SECOND);
    }
    points.sort((a, b) => walk(anchor, a) - walk(anchor, b));
    const waypoint = points[0];
    return { mob: points[0].mob, location: waypoint.location, anchorYards: walk(anchor, waypoint),
      spawns: points.map(p => p.location), spawnCount: points.length, walkSeconds, walkTo };
  });
  return { location: anchor.location, members: members.sort((a, b) => a.anchorYards - b.anchorYards) };
}

/** Grow disjoint walking-radius camps around the densest real spawn first.
 * The grid only accelerates neighbor lookup; nearby points across a grid
 * boundary still belong to the same camp. The waypoint is a real spawn. */
export function buildReputationCamps(dataset: Dataset, mobs: readonly MobReputation[]): ReputationCamp[] {
  const camps: ReputationCamp[] = [];
  const zones = new Map<number, Spawn[]>();
  const scale = new Map<number, { east: number; north: number }>();
  for (const mob of mobs) {
    if (!mob.outdoor) continue;
    // A normal outdoor timer would make unmeasured rare spawns and world bosses look farmable.
    const npc = dataset.npcs?.[mob.creatureId];
    if (npc?.requiresSummon || npc?.eventControlledRespawn) continue;
    const rank = npc?.rank ?? 0;
    if (rank >= 2 && rank <= 4 && !(mob.respawnSeconds != null && mob.respawnSeconds > 0)) continue;
    const seen = new Set<string>();
    for (const loc of mob.spawnPoints ?? mob.locations) {
      const key = `${loc.zone}:${loc.x}:${loc.y}`;
      if (!loc.zone || !Number.isFinite(loc.x) || !Number.isFinite(loc.y) || seen.has(key)) continue;
      seen.add(key);
      if (!mob.spawnPoints) {
        // Older data has one representative coordinate and a zone-wide count.
        const point = { mob, location: loc, east: 0, north: 0 };
        camps.push(makeCamp(dataset, point, [point]));
        continue;
      }
      let unit = scale.get(loc.zone);
      if (!unit) {
        const zero = { x: 0, y: 0 };
        unit = { east: zoneDistance(dataset, loc.zone, zero, { x: 1, y: 0 }), north: zoneDistance(dataset, loc.zone, zero, { x: 0, y: 1 }) };
        scale.set(loc.zone, unit);
      }
      const spawn = { mob, location: loc, east: loc.x * unit.east, north: loc.y * unit.north };
      const points = zones.get(loc.zone);
      if (points) points.push(spawn);
      else zones.set(loc.zone, [spawn]);
    }
  }
  for (const points of zones.values()) {
    const grid = new Map<string, Spawn[]>();
    const cell = (yards: number) => Math.floor(yards / CAMP_RADIUS_YARDS);
    for (const point of points) {
      const key = `${cell(point.east)}:${cell(point.north)}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(point);
      else grid.set(key, [point]);
    }
    const neighborhoods = points.map(point => {
      const neighbors: Spawn[] = [];
      const x = cell(point.east), y = cell(point.north);
      for (let i = x - 1; i <= x + 1; i++) {
        for (let j = y - 1; j <= y + 1; j++) {
          for (const p of grid.get(`${i}:${j}`) ?? []) {
            if (distance(point, p) <= CAMP_RADIUS_YARDS) neighbors.push(p);
          }
        }
      }
      return { point, neighbors };
    }).sort((a, b) => b.neighbors.length - a.neighbors.length);
    const assigned = new Set<Spawn>();
    for (const { point, neighbors } of neighborhoods) {
      if (assigned.has(point)) continue;
      const available = neighbors.filter(p => !assigned.has(p) && (p === point || !dataset.terrain ||
        (sameZoneWalk(dataset, point.location, p.location) <= CAMP_RADIUS_YARDS &&
         sameZoneWalk(dataset, p.location, point.location) <= CAMP_RADIUS_YARDS)));
      for (const p of available) assigned.add(p);
      camps.push(makeCamp(dataset, point, available));
    }
  }
  return camps;
}

type Offers = ReadonlyMap<number, CampOffer>;
/** Seconds since the last clear, optionally per species. True or a missing entry is fresh; false is just cleared. */
export type CampStock = boolean | number | ReadonlyMap<number, number>;

export function campPullLocation(camp: ReputationCamp, counts: ReadonlyMap<number, number>): Location {
  return camp.members.find(m => (counts.get(m.mob.creatureId) ?? 0) > 0)?.location ?? camp.location;
}

function rotation(member: CampMember, offer: CampOffer, active: ReadonlySet<number>, stocked: CampStock) {
  let crossing = 0;
  if (active.size > 1) {
    crossing = Infinity;
    for (const [id, seconds] of member.walkTo) if (active.has(id)) crossing = Math.min(crossing, seconds);
  }
  const count = member.spawnCount;
  const walk = member.walkSeconds + Math.max(0, crossing - member.walkSeconds) / count;
  const combat = Math.max(1, offer.cycleSeconds != null ? offer.cycleSeconds - member.walkSeconds : offer.combatSeconds ?? 8);
  const pull = combat + walk;
  const respawn = member.mob.respawnSeconds;
  const timer = respawn != null && respawn > 0 ? respawn : DEFAULT_RESPAWN_SECONDS;
  // The first NPC's respawn overlaps the remaining combat and walking on its lap.
  const cycle = Math.max(count * pull, timer + combat);
  const age = typeof stocked === "object" ? stocked.get(member.mob.creatureId) ?? Infinity : stocked;
  const elapsed = typeof age === "number" ? Math.max(0, age) : age ? Infinity : 0;
  const delay = Math.max(0, timer - (count - 1) * pull - elapsed);
  return { member, gain: offer.gain, limit: Math.floor(offer.limit ?? Infinity), count, pull, combat, walk, crossing, cycle, delay };
}

type Rotation = ReturnType<typeof rotation>;

function secondsFor(r: Rotation, kills: number): number {
  if (!kills) return 0;
  const laps = Math.floor((kills - 1) / r.count);
  return r.delay + laps * r.cycle + (kills - laps * r.count) * r.pull - r.walk;
}

/** Time for the requested mix: one player's total pulling work, bounded below
 * by how soon each population can actually supply its requested kills. */
export function estimateCampSeconds(camp: ReputationCamp, counts: ReadonlyMap<number, number>, offers: Offers, initiallyStocked: CampStock = true): number {
  const active = new Set([...counts].filter(([, count]) => count > 0).map(([id]) => id));
  const members = camp.members.filter(m => active.has(m.mob.creatureId));
  const totalLaps = members.reduce((sum, m) => sum + Math.ceil(counts.get(m.mob.creatureId)! / m.spawnCount), 0);
  const first = members[0]; // Camp members are ordered nearest to the waypoint.
  if (!members.length) return 0;
  let work = 0, firstRespawn = Infinity;
  const finalPulls = [];
  for (const member of members) {
    const id = member.mob.creatureId;
    const r = rotation(member, offers.get(id) ?? { gain: 0 }, active, initiallyStocked);
    const count = counts.get(id)!;
    const laps = Math.ceil(count / r.count);
    // Make one visit per lap, with surplus laps on the same population if its
    // neighbors are still dead. The first pull starts at the approach waypoint.
    const visits = Math.max(1, Math.min(laps, totalLaps - laps));
    work += count * r.combat + (count - visits) * member.walkSeconds + (visits - Number(member === first)) * r.crossing;
    firstRespawn = Math.min(firstRespawn, r.delay);
    finalPulls.push({ start: secondsFor(r, count) - r.combat, combat: r.combat });
  }
  // Even when several NPCs respawn together, their last fights cannot overlap.
  finalPulls.sort((a, b) => a.start - b.start);
  let finish = 0;
  for (const pull of finalPulls) finish = Math.max(finish, pull.start) + pull.combat;
  return Math.max(firstRespawn + work, finish);
}

/** Find the time to bank a finite amount, including the initial live spawns.
 * At a candidate time, each species has limited supply and all share a single
 * combat/walking budget. Use the most rep per second of active work first, and
 * fill its respawn downtime with other eligible mobs. Search is logarithmic
 * in elapsed time; a 40,000-rep forecast never simulates individual kills. */
export function planCampFarm(camp: ReputationCamp, offers: Offers, targetGain: number, initiallyStocked: CampStock = true): CampFarmPlan {
  const empty: CampFarmPlan = { kills: [], location: camp.location, gain: 0, seconds: 0 };
  if (!(targetGain > 0 && Number.isFinite(targetGain))) return empty;
  const eligible = camp.members.filter(m => {
    const offer = offers.get(m.mob.creatureId);
    return offer && offer.gain > 0 && (offer.limit ?? Infinity) >= 1;
  });
  if (!eligible.length) return empty;
  const active = new Set(eligible.map(m => m.mob.creatureId));
  const rotations = eligible.map(m => rotation(m, offers.get(m.mob.creatureId)!, active, initiallyStocked))
    .sort((a, b) => b.gain / b.pull - a.gain / a.pull);
  const target = Math.min(targetGain, rotations.reduce((sum, r) => sum + r.limit * r.gain, 0));
  const required = (points: number, gain: number) => Math.ceil((points - 1e-8) / gain);

  let best: CampFarmPlan | undefined;
  let high = 0;
  for (const r of rotations) {
    const count = Math.min(r.limit, required(target, r.gain));
    high += Math.max(count * r.pull, secondsFor(r, count));
    if (count * r.gain + 1e-8 < target) continue;
    const mob = r.member.mob;
    const single = rotation(r.member, offers.get(mob.creatureId)!, new Set([mob.creatureId]), initiallyStocked);
    const seconds = secondsFor(single, count);
    if (!best || seconds < best.seconds) best = { kills: [{ mob, count }], location: r.member.location, seconds, gain: count * r.gain };
  }
  if (rotations.length === 1) return best!;

  // How much this camp can pay within one wall-clock and one active-work budget.
  function allocate(seconds: number, counts?: Map<number, number>): number {
    let workLeft = seconds, gain = 0;
    for (const r of rotations) {
      const availableTime = Math.max(0, seconds - r.delay + r.walk);
      const laps = Math.floor(availableTime / r.cycle);
      const onLastLap = Math.min(r.count, Math.floor((availableTime - laps * r.cycle) / r.pull));
      const count = Math.min(r.limit, laps * r.count + onLastLap, Math.floor(workLeft / r.pull), required(target - gain, r.gain));
      if (count <= 0) continue;
      counts?.set(r.member.mob.creatureId, count);
      workLeft -= count * r.pull;
      gain += count * r.gain;
      if (gain + 1e-8 >= target) break;
    }
    return gain;
  }
  let low = 0;
  // One extra second keeps integer kills at a boundary safe from floating point rounding.
  high += 1;
  while (high - low > 0.25) {
    const mid = (low + high) / 2;
    if (allocate(mid) + 1e-8 >= target) high = mid;
    else low = mid;
  }
  const counts = new Map<number, number>();
  const gain = allocate(high, counts);
  const seconds = estimateCampSeconds(camp, counts, offers, initiallyStocked);
  if (best && (gain + 1e-8 < target || best.seconds <= seconds)) return best;
  const kills = rotations.flatMap(({ member }) => {
    const count = counts.get(member.mob.creatureId);
    return count ? [{ mob: member.mob, count }] : [];
  });
  return { kills, seconds, gain, location: campPullLocation(camp, counts) };
}
