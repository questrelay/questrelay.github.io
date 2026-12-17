import type { CharacterProfile, Dataset } from "./types";

const MIN_SAMPLES = 5;
type Samples = NonNullable<CharacterProfile["farmSamples"]>;

/** Keep this window in sync with the per-character history in Farms.lua. */
export function validFarmSamples(dataset: Dataset, profile: Partial<CharacterProfile>, level: number): Samples | undefined {
  if (profile.source !== "addon" || !Array.isArray(profile.farmSamples) ||
      !Number.isSafeInteger(level) || level < 1 || level > 60) return;
  const samples: Samples = [];
  for (const row of profile.farmSamples.slice(-40)) {
    if (!row || !Number.isSafeInteger(row.npcId) || !Number.isSafeInteger(row.level) ||
        row.level < Math.max(1, level - 2) || row.level > level ||
        !Number.isSafeInteger(row.ms) || row.ms < 2000 || row.ms > 90000) continue;
    const npc = dataset.npcs[row.npcId];
    if (!npc || npc.rank !== 0 || !(npc.maxLevel || npc.level)) continue;
    samples.push({ npcId: row.npcId, level: row.level, ms: row.ms });
  }
  return samples.length ? samples : undefined;
}

// A quick run through much lower level enemies should not set the pace for
// enemies at the player's level. Keep a separate average for each difficulty.
function difficulty(mobLevel: number, level: number) {
  return mobLevel < level - 5 ? "lower" : "regular";
}

export function soloFarmPace(dataset: Dataset, character: CharacterProfile, level = character.level) {
  const samples = validFarmSamples(dataset, character, level);
  if (!samples) return;
  const groups = { lower: { count: 0, seconds: 0 }, regular: { count: 0, seconds: 0 } };
  for (const sample of samples) {
    const npc = dataset.npcs[sample.npcId];
    const group = groups[difficulty(npc.maxLevel || npc.level!, sample.level)];
    group.count++;
    group.seconds += sample.ms / 1000;
  }
  for (const group of Object.values(groups)) if (group.count) group.seconds /= group.count;
  return groups;
}

/** Keep the reputation planner's elite estimate when comparing timed outdoor farms. */
export function farmRankMultiplier(rank?: number | null) {
  return rank === 1 || rank === 2 ? 2 : 1;
}

export function farmSeconds(pace: ReturnType<typeof soloFarmPace>, dataset: Dataset, npcId: number | null | undefined,
  level: number): number | undefined {
  if (!pace || !npcId) return;
  const npc = dataset.npcs[npcId];
  if (!npc || (npc.rank !== 0 && npc.rank !== 1 && npc.rank !== 2) || !(npc.maxLevel || npc.level)) return;
  const group = pace[difficulty(npc.maxLevel || npc.level!, level)];
  return group.count >= MIN_SAMPLES ? group.seconds * farmRankMultiplier(npc.rank) : undefined;
}

export function farmPaceText(dataset: Dataset, character: CharacterProfile) {
  const pace = soloFarmPace(dataset, character);
  if (!pace) return;
  const describe = (group: typeof pace.regular, label: string) => group.count >= MIN_SAMPLES
    ? [`${label} ${+group.seconds.toFixed(1)} s/kill (${group.count} samples)`] : [];
  return [...describe(pace.regular, "Near level"), ...describe(pace.lower, "Lower level")].join(" · ") ||
    `Learning · ${Math.max(pace.regular.count, pace.lower.count)}/${MIN_SAMPLES} samples`;
}
