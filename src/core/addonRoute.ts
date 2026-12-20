import { createProgress, defaultPreferences, emptyCharacter, makeId, STANDINGS } from "./guide";
import { addsSurname, isPlayerGuid } from "./characterName";
import { isRecord, readGuideFile } from "./guideFile";
import type { Guide, GuideProgress, GuideStep, GuideSummary, ZoneSummary } from "./types";

interface AddonRoute {
  name: string;
  startLevel: number;
  targetLevel: number;
  steps: GuideStep[];
  plannerSnapshot?: string;
  progressJson?: string;
  editedCopy?: boolean;
  noteMetadata?: boolean;
}

function parseField(json: string): unknown {
  try { return JSON.parse(json); }
  catch { throw new Error("This guide export is incomplete or damaged. Copy the entire /qr export string again."); }
}

function whole(value: unknown, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function validPlannerOptions(guide: Guide): boolean {
  const { preferences, summary } = guide;
  const idLists = [preferences.preferredZones, preferences.excludedZones, preferences.professions,
    preferences.dungeons, preferences.mandatoryDungeons, summary.professions];
  const validIdLists = idLists.every(ids => ids === undefined || Array.isArray(ids) && ids.every(id => whole(id, 1)));
  const goals = preferences.reputationGoals;
  const validGoals = goals === undefined || Array.isArray(goals) && goals.every(goal =>
    isRecord(goal) && whole(goal.factionId, 1) && STANDINGS.some(({key}) => goal.target === key));
  const results = summary.reputations;
  const validResults = results === undefined || Array.isArray(results) && results.every(result =>
    isRecord(result) && whole(result.factionId, 1) && typeof result.name === "string" &&
    typeof result.reached === "boolean" && (result.sources === undefined || Array.isArray(result.sources) && result.sources.every(isRecord)));
  return validIdLists && validGoals && validResults && whole(preferences.targetLevel, 1, 60) &&
    (preferences.includeClassQuests === undefined || typeof preferences.includeClassQuests === "boolean") &&
    (preferences.includeRareQuests === undefined || typeof preferences.includeRareQuests === "boolean") &&
    (preferences.allowGroupQuests === undefined || typeof preferences.allowGroupQuests === "boolean") &&
    summary.zones.every(zone => whole(zone.id) && typeof zone.name === "string") &&
    summary.levelCurve.every(point => whole(point.level, 1, 60) && Number.isFinite(point.minutes) && Number.isFinite(point.xp));
}

function captureTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return;
  const epoch = Date.parse(value);
  if (Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 19) === value.slice(0, 19)) return value;
}

function recordPlayer(guide: Guide, progress: GuideProgress, player: unknown): void {
  if (!isRecord(player) || typeof player.name !== "string" || !player.name.trim()) return;
  const name = player.name.trim();
  const realm = typeof player.realm === "string" ? player.realm.trim() : undefined;
  const planned = guide.character;
  if (isPlayerGuid(player.playerGuid) && addsSurname(planned, { name, playerGuid: player.playerGuid })) {
    guide.character = { ...planned, name };
  }
  const different = isPlayerGuid(planned.playerGuid) && isPlayerGuid(player.playerGuid)
    ? planned.playerGuid.toLowerCase() !== player.playerGuid.toLowerCase()
    : name.toLowerCase() !== planned.name.trim().toLowerCase() ||
    (realm && planned.realm && realm.toLowerCase() !== planned.realm.trim().toLowerCase()) ||
    (whole(player.race, 1) && planned.race > 0 && player.race !== planned.race) ||
    (whole(player.class, 1) && planned.class > 0 && player.class !== planned.class);
  if (different) {
    progress.playedBy = { name, ...(realm && { realm }), ...(whole(player.level, 1, 60) && { level: player.level }),
      ...(whole(player.xp) && { xp: player.xp }) };
  } else if (whole(player.level, 1, 60)) {
    progress.level = player.level;
    progress.xp = whole(player.xp) ? player.xp : 0;
  }
}

function legacyGuide(route: AddonRoute, metadata: Record<string, unknown> | undefined): Guide {
  const identity = isRecord(metadata?.identity) ? metadata.identity : {};
  const character = emptyCharacter(whole(identity.race, 1) ? identity.race : 0, whole(identity.class, 1) ? identity.class : 0, route.startLevel);
  character.name = typeof identity.name === "string" && identity.name.trim() ? identity.name : "Unknown character";
  if (typeof identity.realm === "string" && identity.realm.trim()) character.realm = identity.realm;
  if (isPlayerGuid(identity.playerGuid)) character.playerGuid = identity.playerGuid;
  const zones = new Map<number, ZoneSummary>(), quests = new Set<number>();
  const xpBreakdown: GuideSummary["xpBreakdown"] = {quests: 0, mobs: 0, exploration: 0, dungeons: 0};
  let reachedLevel = route.startLevel, totalXp = 0, dungeons = 0;
  for (const step of route.steps) {
    const level = step.level ?? reachedLevel, xp = step.xp ?? 0;
    reachedLevel = Math.max(reachedLevel, level);
    totalXp += xp;
    if (step.kind === "dungeon") { dungeons++; xpBreakdown.dungeons += xp; }
    else if (step.kind === "turnin") xpBreakdown.quests += xp;
    else if (step.kind === "explore") xpBreakdown.exploration += xp;
    else xpBreakdown.mobs += xp;
    if (step.questId && step.kind === "turnin") quests.add(step.questId);
    for (const reward of step.questRewards ?? []) quests.add(reward.id);
    if (step.zone) {
      const zone = zones.get(step.zone) ?? {id:step.zone, name:step.zoneName, firstStep:step.id, levelMin:level, levelMax:level, steps:0, xp:0};
      zone.steps++;
      zone.xp += xp;
      zone.levelMin = Math.min(zone.levelMin, level);
      zone.levelMax = Math.max(zone.levelMax, level);
      zones.set(step.zone, zone);
    }
  }
  const recorded = isRecord(metadata?.summary) ? metadata.summary : {};
  return {
    id: makeId(), format: "questrelay", version: 1, edition: "forever", createdAt: new Date().toISOString(),
    name: route.name, character, generationOptionsUnavailable: true, preferences: defaultPreferences(route.targetLevel), steps: route.steps,
    summary: { startLevel: route.startLevel, targetLevel: route.targetLevel, reachedLevel, stepCount: route.steps.length,
      totalXp, questCount: whole(recorded.questCount) ? recorded.questCount : quests.size, zones: [...zones.values()], xpBreakdown,
      estimatedMinutes: typeof recorded.estimatedMinutes === "number" && Number.isFinite(recorded.estimatedMinutes) &&
        recorded.estimatedMinutes >= 0 ? recorded.estimatedMinutes : 0,
      levelCurve: [], classQuests: 0, professions: [], reputations: [], dungeons },
  };
}

export function restoreAddonRoute(route: AddonRoute): { guide: Guide; progress?: GuideProgress; hasGenerationOptions: boolean } {
  if (!route.steps.length || !whole(route.startLevel, 1, 60) || !whole(route.targetLevel, 1, 60)) {
    throw new Error("The addon export must contain route steps and valid start and target levels.");
  }
  const metadata = route.progressJson ? parseField(route.progressJson) : undefined;
  if (metadata !== undefined && !isRecord(metadata)) throw new Error("The guide contains invalid addon progress.");

  let guide: Guide;
  if (route.plannerSnapshot) {
    const snapshot = readGuideFile(parseField(route.plannerSnapshot));
    if (!snapshot || !validPlannerOptions(snapshot) || snapshot.steps.length !== route.steps.length || snapshot.summary.startLevel !== route.startLevel ||
        snapshot.summary.targetLevel !== route.targetLevel || snapshot.steps.some((step, i) =>
          step.id !== route.steps[i].id || step.kind !== route.steps[i].kind || (step.questId || undefined) !== route.steps[i].questId)) {
      throw new Error("The saved planner options and playable route do not match. Copy the complete guide again.");
    }
    const steps = snapshot.steps.map((step, i) => {
      const row = route.steps[i];
      if (!route.noteMetadata && !row.personalNote && !row.professionProgress && !row.trainerLesson && !row.vendorPurchase && !row.dungeonId) return step;
      return { ...step, personalNote: row.personalNote, dungeonId: step.kind === "dungeon"
        ? row.dungeonId ?? (route.noteMetadata ? undefined : step.dungeonId) : step.dungeonId,
        professionProgress: row.professionProgress, trainerLesson: row.trainerLesson, vendorPurchase: row.vendorPurchase,
        ...(route.noteMetadata && (row.trainerLesson || step.trainerLesson) && {
          routePaymentCopper: step.routePaymentCopper != null ? row.routePaymentCopper : undefined,
          ridingFee: row.trainerLesson ? row.routePaymentCopper : undefined }),
        ...(row.vendorPurchase && row.shoppingItem && { shoppingItem: { ...step.shoppingItem, ...row.shoppingItem } }) };
    });
    guide = { ...snapshot, steps, id: makeId() };
  } else {
    guide = legacyGuide(route, metadata);
  }
  if (route.editedCopy) guide.editedCopy = true;
  const hasGenerationOptions = guide.generationOptionsUnavailable !== true;
  if (!metadata) return { guide, hasGenerationOptions };

  const ids = new Set(route.steps.map(step => step.id));
  const marks = metadata.completed, current = metadata.currentStepId;
  if (!Array.isArray(marks) || !marks.every((id): id is string => typeof id === "string" && ids.has(id)) ||
      (current != null && (typeof current !== "string" || !ids.has(current)))) {
    throw new Error("The saved progress refers to steps outside this route.");
  }
  const completed = new Set(marks);
  const progress = createProgress(guide);
  progress.completed = [...completed];
  progress.currentStepId = current ?? route.steps.find(step => !completed.has(step.id))?.id ?? null;
  progress.source = "addon";
  const capturedAt = captureTime(metadata.capturedAt);
  if (capturedAt) progress.profileCapturedAt = capturedAt;
  recordPlayer(guide, progress, metadata.identity);
  return { guide, progress, hasGenerationOptions };
}
