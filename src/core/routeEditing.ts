import { stepQuestIds } from "./guide";
import { prepareAddonGuides } from "./addonWalks";
import { missingRequiredDungeons, planRoute, scoreRoute } from "./planner";
import type { Dataset, Guide, GuideProgress, GuideStep, RouteReplayRecipe } from "./types";

export type StructuralOperation = "earlier" | "later" | "exclude";
export interface StructuralBlock {
  questId: number;
  name: string;
  firstStepId: string;
  earlier: boolean;
  later: boolean;
  exclude: boolean;
  reason?: string;
}

const transit = (step: GuideStep) => ["travel", "fly", "transport", "hearth"].includes(step.kind) ||
  (step.kind === "talk" && step.flightTo != null && step.questId == null);
function playbackJson(value: unknown): string {
  return JSON.stringify(value, (key, v) => {
    if (key === "personalNote") return undefined;
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
  });
}

function workKey(s: GuideStep): string {
  return JSON.stringify([s.kind, s.questId, s.objectiveIndex, s.objectiveRefs?.map(r => [r.questId, r.index]),
    s.dungeonId, s.questRewards?.map(q => q.id), s.npcId, s.sourceItem, s.shoppingItem?.id, s.deliveryCount,
    s.killTarget, s.killTargets?.map(t => [t.npcId, t.count]), s.title]);
}

function replay(data: Dataset, source: Guide, recipe: RouteReplayRecipe) {
  return planRoute(data, { character: source.character, name: source.name, preferences: recipe.preferences,
    startPosition: source.startPosition,
    startingFlightPoint: recipe.startingFlightPoint }, { replay: recipe, exactDungeonStops: recipe.exactDungeonStops,
    reputationSeed: recipe.reputationSeed, preserveDeficits: recipe.preserveDeficits && new Map(recipe.preserveDeficits) });
}

interface RecordingCheck { issue?: string; prepared?: boolean }
const checks = new WeakMap<Dataset, WeakMap<Guide, Promise<RecordingCheck>>>();
async function checkRecording(data: Dataset, guide: Guide): Promise<RecordingCheck> {
  const recipe = guide.replayRecipe;
  if (guide.generationOptionsUnavailable || recipe?.version !== 1 || !Array.isArray(recipe.actions) ||
      !recipe.actions.length || recipe.actions.length > 6000 || !Number.isFinite(recipe.evaluatedAt)) {
    return { issue: "This guide has no recorded sequence of editable leveling quests. Regenerating an older guide can record one. Reputation-only routes and routes with extra reputation farms may have no editable blocks." };
  }
  if (recipe.dataVersion !== data.meta.dataVersion || recipe.dataBuiltAt !== data.meta.builtAt || recipe.terrain !== Boolean(data.terrain)) {
    return { issue: "The planner data or walking terrain has changed. Regenerate this guide to edit quest blocks." };
  }
  try {
    const original = await replay(data, guide, recipe);
    if (playbackJson(original.summary) === playbackJson(guide.summary) && playbackJson(original.preferences) === playbackJson(guide.preferences) &&
        original.timedStartBy === guide.timedStartBy && playbackJson(original.replayRecipe?.actions) === playbackJson(recipe.actions)) {
      const recorded = playbackJson(guide.steps);
      if (recorded === playbackJson(original.steps)) return {};
      const [prepared] = await prepareAddonGuides([original], data);
      if (recorded === playbackJson(prepared.steps)) return { prepared: true };
    }
    return { issue: "The planner could not reproduce this guide's original stops and estimates." };
  } catch (error) { return { issue: error instanceof Error ? error.message : "The original route could not be replayed." }; }
}

function verifyRecording(data: Dataset, guide: Guide) {
  let cache = checks.get(data);
  if (!cache) { cache = new WeakMap(); checks.set(data, cache); }
  let result = cache.get(guide);
  if (!result) { result = checkRecording(data, guide); cache.set(guide, result); }
  return result;
}

/** A manually selected later cursor and out-of-order checkmarks both protect earlier work. */
function protectedThrough(guide: Guide, progress: GuideProgress): number {
  const completed = new Set(progress.completed);
  const firstUnplayed = guide.steps.find(s => !completed.has(s.id));
  const manualCursor = firstUnplayed?.id === progress.currentStepId ? null : progress.currentStepId;
  for (let i = guide.steps.length - 1; i >= 0; i--) {
    const id = guide.steps[i].id;
    if (completed.has(id) || id === manualCursor) return i;
  }
  return -1;
}

export function structuralProgressIssue(source: Guide, candidate: Guide, progress: GuideProgress): string | undefined {
  const known = new Set(source.steps.map(s => s.id));
  if (progress.completed.some(id => !known.has(id)) || (progress.currentStepId && !known.has(progress.currentStepId))) {
    return "The saved progress or cursor refers to a step outside this guide.";
  }
  const end = protectedThrough(source, progress) + 1;
  if (playbackJson(source.steps.slice(0, end)) !== playbackJson(candidate.steps.slice(0, end))) {
    return "This change would alter played work or the selected cursor.";
  }
}

interface LocatedBlock extends StructuralBlock {
  action: number;
  start: number;
  end: number;
}

function locateBlocks(data: Dataset, guide: Guide, progress: GuideProgress): LocatedBlock[] {
  const actions = guide.replayRecipe!.actions;
  const boundary = protectedThrough(guide, progress);
  const rows = new Map<number, number[]>();
  for (const [i, s] of guide.steps.entries()) {
    for (const id of stepQuestIds(s)) {
      let indices = rows.get(id);
      if (!indices) { indices = []; rows.set(id, indices); }
      indices.push(i);
    }
  }
  const actionByQuest = new Map<number, number>();
  for (const [i, a] of actions.entries()) {
    if (a.questIds.length === 1 && a.key === `quest/${a.questIds[0]}/0`) actionByQuest.set(a.questIds[0], i);
  }
  const blocks = [...rows].map(([questId, indices]): LocatedBlock => {
    const start = indices[0], end = indices[indices.length - 1], first = guide.steps[start];
    const action = actionByQuest.get(questId) ?? -1;
    const a = actions[action];
    const quest = data.questById.get(questId);
    const local = a && guide.steps.slice(start, end + 1).every(s => {
      const nr = Number(s.id.slice(1));
      return transit(s) || (nr >= a.first && nr <= a.last && !s.group && s.questId === questId);
    });
    let reason: string | undefined;
    if (!local || first.kind !== "accept" || guide.steps[end].kind !== "turnin") reason = "Linked or carried work must stay with its planned steps.";
    else if (quest?.timeLimit) reason = "This quest has a timed hand-in.";
    else if (start <= boundary || guide.steps.slice(0, boundary + 1).some(s => {
      const id = Number(s.id.slice(1));
      return id >= a.first && id <= a.last;
    })) reason = "Part of this quest or its journey is already played.";
    return { questId, name: quest?.name ?? first.questName ?? `Quest ${questId}`, firstStepId: first.id,
      earlier: false, later: false, exclude: !reason, reason, action, start, end };
  });
  for (let i = 1; i < blocks.length; i++) {
    const prev = blocks[i - 1], next = blocks[i];
    if (prev.exclude && next.exclude && prev.action + 1 === next.action && prev.end < next.start &&
        guide.steps.slice(prev.end + 1, next.start).every(transit)) {
      prev.later = true; next.earlier = true;
    }
  }
  return blocks;
}

export async function prepareStructuralEdits(data: Dataset, guide: Guide, progress: GuideProgress):
Promise<{ blocks: StructuralBlock[]; issue?: string }> {
  const issue = (await verifyRecording(data, guide)).issue ?? structuralProgressIssue(guide, guide, progress);
  return issue ? { blocks: [], issue } : { blocks: locateBlocks(data, guide, progress) };
}

export function structuralGoalIssue(source: Guide, candidate: Guide): string | undefined {
  if (!candidate.steps.length) return "This change would leave the guide with no playable steps.";
  const belowTarget = candidate.summary.reachedLevel < source.summary.targetLevel;
  if (candidate.summary.targetLevel !== source.summary.targetLevel ||
      (belowTarget && (candidate.summary.reachedLevel < source.summary.reachedLevel ||
        (candidate.summary.reachedLevel === source.summary.reachedLevel && candidate.summary.totalXp < source.summary.totalXp)))) {
    return `This change would reduce progress toward level ${source.summary.targetLevel}.`;
  }
  const required = source.preferences.mandatoryDungeons ?? [];
  const missing = new Set(missingRequiredDungeons(source.steps, required));
  const lost = missingRequiredDungeons(candidate.steps, required).find(id => !missing.has(id));
  if (lost != null) return `This change would remove the required dungeon ${source.steps.find(s => s.kind === "dungeon" && s.dungeonId === lost)?.title ?? lost}.`;
  const before = scoreRoute(source), after = scoreRoute(candidate);
  for (const goal of source.preferences.professionTargets ?? []) {
    if ((after.trainingDeficits?.[goal.id] ?? Infinity) > (before.trainingDeficits?.[goal.id] ?? 0)) {
      return `This change would reduce planned progress toward skill ${goal.target} in ${source.character.professions.find(p => p.id === goal.id)?.name ?? "profession " + goal.id}.`;
    }
  }
  for (const goal of source.preferences.reputationGoals) {
    const id = goal.factionId;
    const target = source.summary.reputations.find(g => g.factionId === id);
    if (!target || !candidate.summary.reputations.some(g => g.factionId === id && g.target === target.target) ||
        after.reputationDeficits[id] > before.reputationDeficits[id] ||
        (after.auctionDeficits?.[id] ?? after.reputationDeficits[id]) > (before.auctionDeficits?.[id] ?? before.reputationDeficits[id])) {
      return `This change would reduce progress toward ${goal.target} with ${target?.name ?? "faction " + id}.`;
    }
  }
}

/** Nontravel work maps by exact action and occurrence. A changed or ambiguous journey loses its note. */
function transferNotes(source: Guide, candidate: Guide, orderedWork: GuideStep[]): string[] {
  const lost: string[] = [];
  const candidateWork = candidate.steps.filter(s => !transit(s));
  const mapping = new Map<GuideStep, GuideStep>(orderedWork.map((s, i) => [s, candidateWork[i]]));
  function travelStops(steps: GuideStep[], original: boolean) {
    const byKey = new Map<string, GuideStep[]>();
    let before: GuideStep | undefined;
    let journey: GuideStep[] = [];
    function flush(after?: GuideStep) {
      for (const s of journey) {
        const key = JSON.stringify([before?.id, after?.id, s.kind, s.title, s.flightTo, s.zone, s.x, s.y, s.arrival, s.journeyDestination]);
        const group = byKey.get(key) ?? [];
        group.push(s); byKey.set(key, group);
      }
      journey = [];
    }
    for (const s of steps) {
      if (transit(s)) journey.push(s);
      else {
        const mapped = original ? mapping.get(s) : s;
        // A removed stop cannot anchor the surviving journey on either side.
        const anchor = mapped ?? { ...s, id: `removed:${s.id}` };
        flush(anchor); before = anchor;
      }
    }
    flush();
    return byKey;
  }
  if (source.steps.some(s => s.personalNote && transit(s))) {
    const next = travelStops(candidate.steps, false);
    for (const [key, rows] of travelStops(source.steps, true)) {
      const match = next.get(key);
      if (rows.length === 1 && match?.length === 1) mapping.set(rows[0], match[0]);
    }
  }
  for (const s of source.steps) if (s.personalNote) {
    const to = mapping.get(s);
    if (to) to.personalNote = s.personalNote;
    else lost.push(s.title);
  }
  return lost;
}

export async function editQuestBlock(data: Dataset, source: Guide, progress: GuideProgress, questId: number,
  operation: StructuralOperation): Promise<{ guide: Guide; lostNotes: string[] } | { issue: string }> {
  const recording = await verifyRecording(data, source);
  if (recording.issue) return { issue: recording.issue };
  const blocks = locateBlocks(data, source, progress);
  const i = blocks.findIndex(b => b.questId === questId);
  const block = blocks[i];
  if (!block?.[operation]) return { issue: block?.reason ?? "This quest cannot cross the adjacent linked or played work." };
  const recipe = source.replayRecipe!;
  const actions = recipe.actions.slice();
  const ordered = source.steps.slice();
  if (operation === "exclude") {
    actions.splice(block.action, 1);
    ordered.splice(block.start, block.end - block.start + 1);
  } else {
    const other = blocks[i + (operation === "earlier" ? -1 : 1)];
    [actions[block.action], actions[other.action]] = [actions[other.action], actions[block.action]];
    const [a, b] = operation === "earlier" ? [other, block] : [block, other];
    ordered.splice(a.start, b.end - a.start + 1, ...source.steps.slice(b.start, b.end + 1), ...source.steps.slice(a.start, a.end + 1));
  }
  const work = ordered.filter(s => !transit(s));
  try {
    const raw = await replay(data, source, { ...recipe, actions, lockQuestOrder: true });
    const guide = recording.prepared ? (await prepareAddonGuides([raw], data))[0] : raw;
    const problem = structuralProgressIssue(source, guide, progress) ?? structuralGoalIssue(source, guide);
    if (problem) return { issue: problem };
    if (operation === "exclude" && guide.steps.some(s => stepQuestIds(s).has(questId))) return { issue: `${block.name} is needed by another planned stop.` };
    const actual = guide.steps.filter(s => !transit(s));
    if (actual.length !== work.length || work.some((s, at) => workKey(s) !== workKey(actual[at]))) {
      return { issue: `Editing ${block.name} would change other planned work or its order.` };
    }
    const lostNotes = transferNotes(source, guide, work);
    return { guide: { ...source, steps: guide.steps, summary: guide.summary, replayRecipe: guide.replayRecipe,
      timedStartBy: guide.timedStartBy, timedStartReason: guide.timedStartReason }, lostNotes };
  } catch (error) { return { issue: error instanceof Error ? error.message : "The edited route could not be replayed." }; }
}
