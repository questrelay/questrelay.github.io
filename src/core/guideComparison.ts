import { startingReputation } from "./reputationSources";
import { hasMapPosition } from "./mapWalks";
import { standingPoints } from "./guide";
import type { Dataset, Guide, GuideStep, RepeatableQuest, ReputationContribution, ReputationResult } from "./types";

interface Amount extends ReputationContribution { estimated?: boolean }
interface ComparisonStanding {
  goal: ReputationResult;
  sources: Map<string, Amount>;
  legacy: boolean;
  unknown: Set<string>;
}
export interface SourceChange extends Amount {
  delta: number;
}
export interface StandingChange {
  factionId: number;
  name: string;
  saved?: ReputationResult;
  next?: ReputationResult;
  delta: number | null;
  changes: SourceChange[];
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

function addAmount(row: ComparisonStanding, key: string, name: string, points: number, estimated = false) {
  const old = row.sources.get(key);
  row.sources.set(key, { key, name, points: points + (old?.points ?? 0), estimated: estimated || old?.estimated });
}

/** Older saves contain final standings and steps, but only some cards stored the actual payout. */
export function comparisonStandings(dataset: Dataset, guide: Guide): Map<number, ComparisonStanding> {
  const rows = new Map<number, ComparisonStanding>();
  const opening = startingReputation(dataset, guide.character);
  for (const goal of guide.summary.reputations ?? []) {
    const legacy = !Array.isArray(goal.sources);
    const row = { goal, sources: new Map<string, Amount>(), legacy, unknown: new Set<string>() };
    rows.set(goal.factionId, row);
    addAmount(row, "start", "Starting reputation", goal.startingPoints ?? opening.get(goal.factionId) ?? 0,
      legacy && !guide.character.reputations?.some(rep => rep.id === goal.factionId));
    for (const source of goal.sources ?? []) addAmount(row, source.key, source.name, source.points);
  }
  if (![...rows.values()].some(row => row.legacy)) return rows;
  const deliveries = new Map<string, RepeatableQuest[]>();
  for (const record of dataset.repeatables) {
    const list = deliveries.get(record.name);
    if (list) list.push(record);
    else deliveries.set(record.name, [record]);
  }
  const turnInSources = new Map(dataset.repeatables.filter(record => !record.carriedAlternative).map(record => [record.id, record]));
  for (const step of guide.steps) {
    const turnIn = step.kind === "turnin" && step.questId != null ? dataset.questById.get(step.questId) : undefined;
    const deliveryTitle = step.kind === "reputation" && step.title.startsWith("Turn in ") ? step.title.slice(8) : undefined;
    const repeated = deliveryTitle?.match(/ ×([\d,]+)$/);
    const named = deliveryTitle ? deliveries.get(deliveryTitle.slice(0, repeated?.index ?? deliveryTitle.length))
      ?.filter(r => !repeated || r.schedule === "repeatable") : undefined;
    if (named && named.length > 1) {
      // Older cards for e.g. Free Knot! shared a title across the one-time and repeatable quests.
      for (const r of named) {
        for (const reward of r.rewards) {
          const row = rows.get(reward.faction);
          if (row?.legacy) row.unknown.add(`${r.schedule === "once" ? "quest" : "delivery"}/${r.id}`);
        }
      }
      continue;
    }
    const record = turnIn ? turnInSources.get(turnIn.id) : named?.[0];
    const quest = turnIn ?? record;
    if (quest) {
      const key = `${record && record.schedule !== "once" ? "delivery" : "quest"}/${quest.id}`;
      const count = repeated ? Number(repeated[1].replaceAll(",", "")) : 1;
      for (const reward of record?.rewards ?? turnIn?.reputationRewards ?? []) {
        const row = rows.get(reward.faction);
        if (!row?.legacy) continue;
        const paid = step.reputationFarm?.faction === reward.faction ? step.reputationFarm.gain : undefined;
        addAmount(row, key, quest.name, paid ?? count * reward.amount, paid == null);
      }
    } else if (step.kind === "reputation" && step.reputationFarm && !deliveryTitle && hasMapPosition(step)) {
      const x = Math.round(step.x), y = Math.round(step.y);
      const key = `farm/${step.zone}/${x}/${y}`;
      for (const [id, row] of rows) {
        if (!row.legacy) continue;
        if (id === step.reputationFarm.faction) addAmount(row, key, `${step.zoneName} (${x}, ${y})`, step.reputationFarm.gain);
        else row.unknown.add(key); // Secondary farm payouts were only described in prose.
      }
    }
  }
  return rows;
}

function sourceChanges(saved: ComparisonStanding, next: ComparisonStanding, delta: number) {
  const changes: SourceChange[] = [];
  let accounted = 0;
  for (const key of new Set([...saved.sources.keys(), ...next.sources.keys()])) {
    if (saved.unknown.has(key) || next.unknown.has(key)) continue;
    // Older guides didn't separate mandatory-kill payouts from other sources.
    if ((saved.legacy || next.legacy) && key.startsWith("kill/")) continue;
    const a = saved.sources.get(key), b = next.sources.get(key);
    const difference = round((b?.points ?? 0) - (a?.points ?? 0));
    if (!difference) continue;
    changes.push({ ...(b ?? a!), delta: difference, estimated: a?.estimated || b?.estimated });
    accounted += difference;
  }
  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name));
  const remainder = round(delta - accounted);
  if (remainder) changes.push({ key: "unrecorded", name: "Unattributed reputation", points: remainder, delta: remainder });
  return changes;
}

export function compareStandings(saved: Map<number, ComparisonStanding>, next: Map<number, ComparisonStanding>): StandingChange[] {
  const rows: StandingChange[] = [];
  for (const factionId of new Set([...next.keys(), ...saved.keys()])) {
    const a = saved.get(factionId), b = next.get(factionId);
    const delta = a && b ? round(b.goal.earned - a.goal.earned) : null;
    rows.push({ factionId, name: (b ?? a!).goal.name, saved: a?.goal, next: b?.goal, delta,
      changes: a && b && delta != null ? sourceChanges(a, b, delta) : [] });
  }
  return rows.sort((a, b) => Number(a.delta === null) - Number(b.delta === null)
    || (a.delta ?? 0) - (b.delta ?? 0) || a.name.localeCompare(b.name));
}

export function routeFigures(guide: Guide) {
  const { steps, preferences, summary } = guide;
  const legacy = guide.generationOptionsUnavailable;
  const runs = new Set(steps.flatMap(step => step.kind === "dungeon" && step.dungeonId ? [step.dungeonId] : []));
  const mandatory = new Set(preferences.mandatoryDungeons);
  const optional = new Set([...(preferences.dungeons ?? []), ...runs].filter(id => !mandatory.has(id)));
  const visits = (ids: Set<number>) => [...ids].map(id => ({ id, visited: runs.has(id) }));
  const results = new Map((summary.reputations ?? []).map(row => [row.factionId, row]));
  const goals = new Map([...results].map(([id, goal]) => [id, goal.target]));
  for (const goal of preferences.reputationGoals ?? []) goals.set(goal.factionId, goal.target);
  let turnIns = 0;
  for (const step of steps) {
    if (step.kind === "turnin") turnIns++;
    if (step.kind === "reputation") {
      if (step.deliveryCount) turnIns += step.deliveryCount;
      else if (step.title.startsWith("Turn in ")) {
        const count = step.title.match(/ ×([\d,]+)$/);
        turnIns += count ? Number(count[1].replaceAll(",", "")) : 1;
      }
    }
  }
  return {
    finishLevel: legacy ? null : summary.reachedLevel ?? null,
    minutes: legacy && !summary.estimatedMinutes ? null : summary.estimatedMinutes ?? null,
    xp: legacy ? null : summary.totalXp ?? null, turnIns,
    mandatory: legacy ? null : visits(mandatory),
    optional: legacy ? null : visits(optional),
    reputations: legacy ? null : [...goals].map(([factionId, target]) => {
      const result = results.get(factionId);
      const required = result?.target === target && Number.isFinite(result.targetPoints) ? result.targetPoints : standingPoints(target);
      return { factionId, target, result, shortfall: result && Number.isFinite(result.earned)
        ? Math.max(0, required - result.earned) : null };
    }),
  };
}

/** Stable across JSON import, which may serialize object fields in a different order. */
function recordKey(value: unknown) {
  return JSON.stringify(value, (_, field) => field && typeof field === "object" && !Array.isArray(field)
    ? Object.fromEntries(Object.keys(field).sort().map(key => [key, field[key]])) : field);
}

export function comparisonInputDifferences(saved: Guide, candidate: Guide): string[] {
  if (saved.generationOptionsUnavailable || candidate.generationOptionsUnavailable)
    return ["The original profile and planning settings are unavailable for an older addon import."];
  const differences = [];
  if (recordKey(saved.character) !== recordKey(candidate.character)) differences.push("Starting character profiles differ.");
  if (recordKey(saved.startPosition) !== recordKey(candidate.startPosition)) differences.push("Route starting positions differ.");
  if (recordKey(saved.preferences) !== recordKey(candidate.preferences)) differences.push("Selected goals or route preferences differ.");
  if (recordKey(saved.generationSettings) !== recordKey(candidate.generationSettings))
    differences.push(saved.generationSettings && candidate.generationSettings ? "Search settings differ." : "One guide omits its search settings.");
  const a = saved.replayRecipe, b = candidate.replayRecipe;
  if (a && b && (a.dataVersion !== b.dataVersion || a.dataBuiltAt !== b.dataBuiltAt)) {
    differences.push("The guides used different world data.");
  } else if (Boolean(a) !== Boolean(b)) {
    differences.push("The world data version is recorded for only one guide.");
  }
  return differences;
}

type StopStatus = "Added" | "Removed" | "Order changed" | "Changed" | "Compare manually";
export interface StopChange { step: GuideStep; position: number; status: StopStatus }

function objectiveIds(step: GuideStep) {
  const refs = step.objectiveRefs?.map(ref => [ref.questId, ref.index]) ??
    (step.questId && step.objectiveIndex ? [[step.questId, step.objectiveIndex]] : []);
  return refs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

function stopKey(step: GuideStep): string {
  if (step.kind === "dungeon" && step.dungeonId) return recordKey([step.kind, step.dungeonId]);
  const refs = objectiveIds(step);
  if (refs.length || step.questId) return recordKey([step.kind, refs.length ? refs : step.questId]);
  const point = (p?: { zone?: number | null; x?: number | null; y?: number | null }) =>
    p?.zone && p.x != null && p.y != null ? [p.zone, p.x, p.y] : undefined;
  const pin = point(step);
  if (pin && (step.kind === "fly" || step.kind === "transport") && (step.flightTo || point(step.arrival)))
    return recordKey([step.kind, pin, step.flightTo || point(step.arrival)]);
  const from = point(step.journeyOrigin) ?? point(step.walkFrom);
  if (pin && from && (step.kind === "travel" || step.kind === "hearth")) return recordKey([step.kind, from, pin]);
  // Text and a pin can establish equal recorded cards but cannot establish a move.
  return "text/" + recordKey([step.kind, step.title, step.zone, step.x, step.y]);
}

function cardContent(step: GuideStep, other: GuideStep) {
  const { id, time, group, objectiveRefs, ...card } = step;
  // Export fills these fields for the addon. Compare a recorded trail when both guides have one.
  for (const field of ["walkPath", "arrivalPath", "farmInfo"] as const) if (other[field] == null) delete card[field];
  if (card.arrival && other.arrival?.mapID == null) card.arrival = { ...card.arrival, mapID: undefined };
  return recordKey({ ...card, objectiveRefs: objectiveRefs?.slice().sort((a, b) => a.questId - b.questId || a.index - b.index) });
}

function indexStops(steps: GuideStep[]) {
  const groups = new Map<string, number[]>();
  steps.forEach((step, index) => {
    const key = stopKey(step), group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  return groups;
}

/** Only a reversal in relative order signals a move. Inserting a stop renumbers all later step IDs. */
export function compareStops(before: GuideStep[], after: GuideStep[]) {
  const left = indexStops(before), right = indexStops(after);
  const oldStatus = new Map<number, StopStatus>(), newStatus = new Map<number, StopStatus>();
  const pairs = new Map<number, { next: number; unique: boolean }>();
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(key) ?? [], b = right.get(key) ?? [];
    const identified = !key.startsWith("text/");
    if (a.length !== b.length) {
      for (const i of a) oldStatus.set(i, b.length || !identified ? "Compare manually" : "Removed");
      for (const j of b) newStatus.set(j, a.length || !identified ? "Compare manually" : "Added");
      continue;
    }
    a.forEach((i, occurrence) => {
      const j = b[occurrence], unique = identified && a.length === 1;
      pairs.set(i, { next: j, unique });
      if (cardContent(before[i], after[j]) !== cardContent(after[j], before[i])) {
        oldStatus.set(i, unique ? "Changed" : "Compare manually");
        newStatus.set(j, unique ? "Changed" : "Compare manually");
      }
    });
  }
  // Prefix maxima and suffix minima find inversions in two passes, even for long guides.
  let max = -1, min = after.length;
  const inspect = (i: number, backwards: boolean) => {
    const pair = pairs.get(i);
    if (!pair) return;
    const j = pair.next;
    if (backwards ? j > min : j < max) {
      const status = pair.unique ? "Order changed" : "Compare manually";
      oldStatus.set(i, status);
      newStatus.set(j, status);
    }
    if (backwards) min = Math.min(min, j);
    else max = Math.max(max, j);
  };
  for (let i = 0; i < before.length; i++) inspect(i, false);
  for (let i = before.length - 1; i >= 0; i--) inspect(i, true);
  const changes = (steps: GuideStep[], statuses: Map<number, StopStatus>): StopChange[] =>
    steps.flatMap((step, i) => {
      const status = statuses.get(i);
      return status ? [{ step, position: i + 1, status }] : [];
    });
  return { baseline: changes(before, oldStatus), candidate: changes(after, newStatus) };
}
