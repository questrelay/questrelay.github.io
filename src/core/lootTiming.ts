import unitDrops from "./questUnitDrops.json";
import type { Dataset, Location, NpcRecord } from "./types";

const sharedLocations = new WeakMap<NpcRecord, Location[]>();
export function sharedCampAt(dataset: Dataset, point: Location) {
  const npc = point.sourceId != null ? dataset.npcs[point.sourceId] : undefined;
  if (!npc) return;
  let locations = sharedLocations.get(npc);
  if (!locations) {
    locations = (npc.locations ?? []).filter(p => p.sharedCamp);
    sharedLocations.set(npc, locations);
  }
  return locations.find(p => p.zone === point.zone && p.x === point.x && p.y === point.y)?.sharedCamp;
}

/** Median outdoor reference timers for measured rare elite, world boss and rare spawns, in seconds. */
export const medianRareRespawn: Readonly<Partial<Record<number, number>>> = { 2: 47_700, 3: 259_200, 4: 23_400 };

// The loot table gives a range but no frequencies within it. Model each
// stack size as equally likely. A last stack can overshoot the bag target.
const stackCounts = new Map<string, number[]>();
export function expectedStacks(amount: number, [low, high]: [number, number]): number {
  const key = low + "/" + high;
  let counts = stackCounts.get(key);
  if (!counts) stackCounts.set(key, counts = [0]);
  const needed = Math.ceil(amount);
  for (let n = counts.length; n <= needed; n++) {
    let remaining = 0;
    for (let size = low; size <= high && size < n; size++) remaining += counts[n - size];
    counts.push(1 + remaining / (high - low + 1));
  }
  return counts[needed];
}

/** Idle time after clearing the initial live spawns. Fractional kills express mean loot yield. */
export function respawnIdleMinutes(kills: number, slots: number, respawnSeconds: number, secondsPerPull: number): number {
  if (kills <= slots || slots < 1) return 0;
  const idleSeconds = Math.max(0, respawnSeconds - (slots - 1) * secondsPerPull);
  const fullKills = Math.floor(kills);
  const waits = Math.floor((fullKills - 1) / slots) + (fullKills % slots === 0 ? kills - fullKills : 0);
  return waits * idleSeconds / 60;
}

const knownSingles = new Map(Object.entries(unitDrops).map(([item, ids]) => [Number(item), new Set<number>(ids)]));
export function dropsOneAtATime(item: number | null | undefined, npc: number | undefined): boolean {
  return item != null && npc != null && (knownSingles.get(item)?.has(npc) ?? false);
}

/** Minimum personal kills when following one identified outdoor crystal loot step.
 * Geologist solo loot windows agree with the reference table's single drop per corpse.
 * Strip Miner crystal stack sizes have no Forever measurements, so claim only the first kill. */
export function minimumCrystalKills(item: number | null | undefined, point: Location, missing: number): number {
  if (missing <= 0 || point.zone !== 33 || point.source !== "npc" || point.instanceEntrance || point.skinningSkill ||
      point.sharedLootNpcs?.length || point.sharedCamp) return 0;
  if (point.sourceId === 1096 && item === 4106 && dropsOneAtATime(item, point.sourceId)) return missing;
  if (point.sourceId === 674 && item === 3917 && point.documentedLoot) return 1;
  return 0;
}

/** Probabilities of 0..limit successes from independent pulls. Log space handles
 * rates near 0 or 1, even when a full camp missing the item is vanishingly rare. */
function binomial(slots: number, chance: number, limit: number): number[] {
  let log = slots * Math.log1p(-chance);
  const odds = Math.log(chance) - Math.log1p(-chance);
  const probabilities = [Math.exp(log)];
  for (let k = 1; k <= Math.min(limit, slots); k++) {
    log += Math.log((slots - k + 1) / k) + odds;
    probabilities.push(Math.exp(log));
  }
  return probabilities;
}

interface DropWave { miss: number; nonempty: number; givenSuccess?: number[]; waits: number[] }
const waves = new Map<number, Map<number, DropWave>>();

function expectedWaits(amount: number, chance: number, slots: number, forced: number): number {
  let byChance = waves.get(slots);
  if (!byChance) waves.set(slots, byChance = new Map());
  let wave = byChance.get(chance);
  if (!wave) {
    const logMiss = slots * Math.log1p(-chance);
    const nonempty = -Math.expm1(logMiss), miss = Math.exp(logMiss);
    wave = { miss, nonempty, waits: [0, miss / nonempty] };
    byChance.set(chance, wave);
  }
  const { waits, miss, nonempty } = wave;
  if (amount === 1) return forced ? forced + miss ** forced * waits[1] : waits[1];
  // Skip empty waves geometrically. A nonempty wave with j < n items costs
  // one more respawn plus the remaining waits for n - j. Extend once per demand.
  const givenSuccess = wave.givenSuccess ??= binomial(slots, chance, slots).map(p => p / nonempty);
  for (let n = waits.length; n <= amount; n++) {
    let wait = waits[1];
    for (let j = 1; j <= Math.min(slots, n - 1); j++) wait += givenSuccess[j] * (1 + waits[n - j]);
    waits.push(wait);
  }
  if (!forced) return waits[amount];
  // Mandatory kills already require this many respawns. Credit items picked up
  // in those full waves before pricing the remaining, possibly empty waves.
  return binomial(forced * slots, chance, amount - 1)
    .reduce((total, probability, j) => total + probability * waits[amount - j], forced);
}

export function lootIdleMinutes(amount: number, yieldPerKill: number, unitDrop: boolean, slots: number,
  respawnSeconds: number, secondsPerPull: number, requiredKills = 0): number {
  const idle = (respawnSeconds - (slots - 1) * secondsPerPull) / 60;
  if (idle <= 0 || slots < 1 || amount <= 0 || !(yieldPerKill > 0)) return 0;
  const kills = Math.max(1, amount / yieldPerKill, requiredKills);
  const fixed = respawnIdleMinutes(kills, slots, respawnSeconds, secondsPerPull);
  if (yieldPerKill >= 1) return fixed;
  const forced = Math.max(0, Math.floor((requiredKills - 1) / slots));
  if (slots === 1 && !forced) return fixed;
  if (amount === 1 || (unitDrop && Number.isInteger(amount))) return expectedWaits(amount, yieldPerKill, slots, forced) * idle;
  // For integer loot quantities, the chance of any drop cannot exceed the
  // mean yield. The time until the first drop is therefore an optimistic bound,
  // even when successful rolls award stacks. Further rolls have unknown sizes.
  return Math.max(fixed, expectedWaits(1, yieldPerKill, slots, forced) * idle);
}

/** At a shared spawn only one species appears. Eligible alternate droppers
 * increase the chance of a useful roll without multiplying physical capacity. */
export function sharedFarmDelay(camp: NonNullable<Location["sharedCamp"]>, target: number,
  alternatives: readonly number[], kills: number, secondsPerPull: number, castSeconds: number,
  yieldPerKill: number, amount: number | undefined, unitDrop: boolean, requiredKills: number): number {
  const targetShare = camp.entries.filter(id => id === target).length / camp.entries.length;
  const lootShare = camp.entries.filter(id => id === target || alternatives.includes(id)).length / camp.entries.length;
  if (!targetShare || kills <= 0) return 0;
  // A kill requirement still needs this exact species when its neighbours also carry the item.
  const mandatory = amount == null ? kills : requiredKills;
  const misses = (demand: number, share: number) => {
    if (demand <= 0 || share === 1) return 0;
    const empty = (1 - share) ** camp.slots;
    return Math.max(camp.slots * empty / (1 - empty), Math.max(0, demand - camp.slots * share) * (1 / share - 1));
  };
  const extraClears = Math.max(misses(mandatory, targetShare), misses(kills, lootShare));
  // Clear useful initial spawns first. Additional rolls require clearing
  // off-target occupants; skinning work applies only to harvested targets.
  const fight = Math.max(0, secondsPerPull - castSeconds);
  const cycle = fight + castSeconds * lootShare;
  const respawn = Math.max(0, camp.seconds - castSeconds * lootShare);
  const killWait = mandatory ? lootIdleMinutes(mandatory, targetShare, true, camp.slots, respawn, cycle) : 0;
  const lootWait = amount != null && yieldPerKill > 0 ?
    lootIdleMinutes(amount, yieldPerKill * lootShare, unitDrop, camp.slots, respawn, cycle) : 0;
  // Even an entire stack per corpse cannot appear in a wave with no eligible species.
  const firstTargetWait = amount != null && lootShare < 1 ?
    lootIdleMinutes(1, lootShare, true, camp.slots, respawn, cycle) : 0;
  return Math.max(killWait, lootWait, firstTargetWait) + extraClears * fight / 60;
}
