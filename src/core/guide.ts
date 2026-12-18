import { verifiedPassengerSnapshot } from "./passengerObservations";
import { validFarmSamples } from "./farmPace";
import { characterAttributes, equippedItems } from "./equipment";
import { CLASS_TRAVEL_SPELLS, sanitizeClassTravel } from "./classTravel";
import { savedBundleItems } from "./questBundleItems";
import { DEFAULT_QUEST_PICKUPS } from "./questPickupSettings";
import { verifiedTaxiMenu } from "./taxiMenu";
import type {
  AppSettings,
  CharacterProfile,
  Dataset,
  FactionInfo,
  Guide,
  GuideProgress,
  GuideStep,
  PlanPreferences,
  ProfessionState,
  Quest,
  QuestLogEntry,
  ReputationGoal,
  ReputationState,
  Standing,
  CurrentStanding,
  StepKind,
} from "./types";
import { availableDungeons, dungeonSelection, factionAvailable, characterDepartureSpell, characterMountBonus, profileMapPosition, profileZoneName, questXpFactor, xpForLevel } from "./data";
import { CLASSIC_RANK_START } from "./reputationSources";
import { importedQuestTimer } from "./questTimers";
import { sameCharacterIdentity } from "./characterLocations";
import { normalizeFlightKnowledge } from "./flightRoutes";
import { limitProfessionPreferences, normalizeProfessions } from "./professions";
import { carriedQuestId, completedQuestHistory, matchedLogObjective, missingTurnInMaterials, openingBagItems, questLogReady, questMaterialCosts, questObjectiveCount, questObjectiveProgress, questsNamed } from "./questInventory";

export const STANDINGS: { key: Standing; label: string; points: number }[] = [
  { key: "neutral", label: "Neutral", points: 0 },
  { key: "friendly", label: "Friendly", points: 3000 },
  { key: "honored", label: "Honored", points: 9000 },
  { key: "revered", label: "Revered", points: 21000 },
  { key: "exalted", label: "Exalted", points: 42000 },
];

export function standingPoints(standing: Standing): number {
  return STANDINGS.find((entry) => entry.key === standing)?.points ?? 0;
}

/** Keep the first goal in each mutually exclusive group; later conflicts are dropped. */
export function filterExclusiveGoals(
  goals: ReputationGoal[],
  factions: Map<number, FactionInfo>,
): ReputationGoal[] {
  const seen = new Set<number>();
  return goals.filter((goal) => {
    const faction = factions.get(goal.factionId);
    if (faction?.exclusiveWith?.some((id) => seen.has(id))) return false;
    seen.add(goal.factionId);
    return true;
  });
}

/** Apply the character's selection limits to the review and submitted request alike. */
export function journeyPreferences(dataset: Dataset, character: CharacterProfile, choices: PlanPreferences): PlanPreferences {
  choices = limitProfessionPreferences(normalizeProfessions(character.professions, dataset.meta.professions), choices);
  const allowed = new Set(availableDungeons(dataset, character).map(dungeon => dungeon.id));
  const dungeons = dungeonSelection(dataset, choices.dungeons).filter(id => allowed.has(id));
  const mandatoryDungeons = dungeonSelection(dataset, choices.mandatoryDungeons ?? []).filter(id => allowed.has(id));
  const reputationGoals = filterExclusiveGoals(choices.reputationGoals.filter(goal => {
    const faction = dataset.factionById.get(goal.factionId);
    return faction && factionAvailable(faction, character.race);
  }), dataset.factionById);
  if (dungeons.length === choices.dungeons.length && mandatoryDungeons.length === (choices.mandatoryDungeons?.length ?? 0) &&
      dungeons.every((id, i) => id === choices.dungeons[i]) && mandatoryDungeons.every((id, i) => id === choices.mandatoryDungeons?.[i]) &&
      reputationGoals.length === choices.reputationGoals.length) return choices;
  return { ...choices, dungeons, mandatoryDungeons, reputationGoals };
}

export function standingFor(points: number): CurrentStanding {
  if (points < -6000) return "hated";
  if (points < -3000) return "hostile";
  if (points < 0) return "unfriendly";
  let result: Standing = "neutral";
  for (const entry of STANDINGS) {
    if (points >= entry.points) result = entry.key;
  }
  return result;
}

export function standingLabel(standing: CurrentStanding): string {
  return REPUTATION_STANDINGS.find(entry => entry.key === standing)?.label ?? standing;
}

/** The client numbers standings 1 (Hated) to 8 (Exalted). */
export const REPUTATION_STANDINGS: { index: number; key: string; label: string; color: string }[] = [
  { index: 1, key: "hated", label: "Hated", color: "#c0392b" },
  { index: 2, key: "hostile", label: "Hostile", color: "#e06a5a" },
  { index: 3, key: "unfriendly", label: "Unfriendly", color: "#e0a05a" },
  { index: 4, key: "neutral", label: "Neutral", color: "#9aa4b2" },
  { index: 5, key: "friendly", label: "Friendly", color: "#5fd97a" },
  { index: 6, key: "honored", label: "Honored", color: "#4fc3f7" },
  { index: 7, key: "revered", label: "Revered", color: "#b48cff" },
  { index: 8, key: "exalted", label: "Exalted", color: "#f0cf7a" },
];

export function reputationStanding(index: number) {
  return REPUTATION_STANDINGS.find((entry) => entry.index === index) ?? REPUTATION_STANDINGS[3];
}

export function formatStandingPoints(points: number): string {
  const rank = Math.max(1, CLASSIC_RANK_START.filter(start => points >= start).length);
  const { label } = reputationStanding(rank);
  const earned = points - CLASSIC_RANK_START[rank - 1];
  return earned > 0 ? `${label} ${earned.toLocaleString()}` : label;
}

export function standingIndex(standing: Standing): number {
  return { neutral: 4, friendly: 5, honored: 6, revered: 7, exalted: 8 }[standing] ?? 4;
}

/** How far the bar has filled inside the current standing. */
export function reputationProgress(reputation: ReputationState): number {
  if (reputation.standing >= 8) return 1;
  const span = reputation.max - reputation.min;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(1, (reputation.value - reputation.min) / span));
}

export function reputationPointsLabel(reputation: ReputationState): string {
  if (reputation.standing >= 8) return "Maximum standing";
  const span = Math.max(0, reputation.max - reputation.min);
  const earned = Math.max(0, reputation.value - reputation.min);
  return `${earned.toLocaleString()} / ${span.toLocaleString()} rep`;
}

export function defaultSettings(): AppSettings {
  return {
    wowDir: "",
    addonInstalled: false,
    addonVersion: null,
    onboardingDone: false,
    theme: "midnight",
    compactSidebar: false,
  };
}

export function defaultPreferences(targetLevel = 60): PlanPreferences {
  return {
    targetLevel,
    ...DEFAULT_QUEST_PICKUPS,
    professions: [],
    preferredZones: [],
    excludedZones: [],
    dungeons: [],
    mandatoryDungeons: [],
    reputationGoals: [],
    includeClassQuests: true,
    includeRareQuests: false,
    allowGroupQuests: false,
  };
}

export function groundTravelPace(dataset: Dataset, character: CharacterProfile): string {
  const bonus = characterMountBonus(dataset, character);
  const mount = bonus ? `+${bonus}% mount speed outdoors` : "";
  const spell = characterDepartureSpell(dataset, character);
  if (!spell) return mount || "Walking pace";
  return [mount, `${CLASS_TRAVEL_SPELLS[spell.spellId].name} available at departure`].filter(Boolean).join(" · ");
}

/** Keep route timing guidance out of the objective text used for quest matching. */
export function stepTravelDetail(step: GuideStep): string {
  const fare = step.kind === "fly" && step.fareCopper != null ?
    (step.fareCopper === 0 ? "Free flight" : `${step.observedFare ? "Quoted fare" : "Base fare"} ${formatMoney(step.fareCopper)}`) : undefined;
  const base = fare && !step.detail?.split(" · ").includes(fare) ? [step.detail, fare].filter(Boolean).join(" · ") : step.detail;
  const spell = step.travelSpell && CLASS_TRAVEL_SPELLS[step.travelSpell];
  if (spell) return [base, `Use ${spell.name} on the outdoor approach.`].filter(Boolean).join(" · ");
  if (step.rideApproach !== true) return base ?? "";
  return [base, "Ride the outdoor stretch on the way to this stop."].filter(Boolean).join(" · ");
}

export function emptyCharacter(race = 1, classId = 1, level = 1): CharacterProfile {
  return {
    name: "New character",
    race,
    class: classId,
    level,
    xp: 0,
    questsDone: [],
    questLog: [],
    professions: [],
    source: "manual",
  };
}

export function cloneGuide(guide: Guide): Guide {
  return {
    ...guide,
    id: makeId(),
    name: `${guide.name} (copy)`,
    createdAt: new Date().toISOString(),
    character: { ...guide.character, questsDone: [...guide.character.questsDone], questLog: [...guide.character.questLog] },
    preferences: {
      ...guide.preferences,
      professions: [...guide.preferences.professions],
      ...(guide.preferences.professionTargets && { professionTargets: guide.preferences.professionTargets.map(row => ({ ...row })) }),
      preferredZones: [...guide.preferences.preferredZones],
      excludedZones: [...guide.preferences.excludedZones],
      dungeons: [...(guide.preferences.dungeons ?? [])],
      mandatoryDungeons: [...(guide.preferences.mandatoryDungeons ?? [])],
      reputationGoals: [...(guide.preferences.reputationGoals ?? [])],
    },
    steps: guide.steps.map((s) => ({ ...s })),
    summary: { ...guide.summary, zones: guide.summary.zones.map((z) => ({ ...z })), xpBreakdown: { ...guide.summary.xpBreakdown }, levelCurve: guide.summary.levelCurve.map((p) => ({ ...p })), professions: [...guide.summary.professions] },
  };
}

export function createProgress(guide: Guide, profile?: CharacterProfile | null): GuideProgress {
  const matched = profile && sameCharacterIdentity(guide.character, profile) ? latestSnapshot(guide.character, profile) : guide.character;
  const character = behindInLevelOrXp(matched, guide.character) ? guide.character : matched;
  return {
    guideId: guide.id,
    completed: [],
    currentStepId: guide.steps[0]?.id ?? null,
    level: character.level,
    xp: character.xp,
    source: "manual",
    updatedAt: new Date().toISOString(),
  };
}

function behindInLevelOrXp(sample: { level: number; xp: number }, reference: { level: number; xp: number }): boolean {
  return sample.level < reference.level || (sample.level === reference.level && sample.xp < reference.xp);
}

/** A newer character snapshot can update the level display without advancing this route's steps. */
export function displayedProgress(guide: Guide, saved: GuideProgress | undefined, profile?: CharacterProfile | null): GuideProgress {
  if (!saved) return createProgress(guide, profile);
  if (profile?.source !== "addon" || !behindInLevelOrXp(saved, profile) || olderThanGuideProgress(guide, saved, profile)) return saved;
  return { ...saved, level: profile.level, xp: profile.xp };
}

/** Choose a snapshot, retaining verifiable one-time breadcrumb closures when the catalog is available. */
export function latestSnapshot(previous: CharacterProfile, report: CharacterProfile, dataset?: Dataset | null): CharacterProfile {
  if (previous.source !== "addon" || report.source !== "addon") return report;
  const previousTime = Date.parse(previous.updatedAt ?? "");
  const reportTime = Date.parse(report.updatedAt ?? "");
  if (Number.isFinite(previousTime) && Number.isFinite(reportTime) && previousTime !== reportTime) {
    return previousTime > reportTime ? retainBreadcrumbHistory(dataset, previous, report) : retainBreadcrumbHistory(dataset, report, previous);
  }
  if (previous.level === report.level && previous.xp === report.xp && Number.isFinite(previousTime) && !Number.isFinite(reportTime)) {
    return retainBreadcrumbHistory(dataset, previous, report);
  }
  return behindInLevelOrXp(report, previous) ? retainBreadcrumbHistory(dataset, previous, report) : retainBreadcrumbHistory(dataset, report, previous);
}

/** A partial completion export may omit earlier one-time turn-ins. Everything else belongs to this capture. */
export function retainBreadcrumbHistory(dataset: Dataset | null | undefined, newer: CharacterProfile, earlier: CharacterProfile): CharacterProfile {
  if (newer === earlier || !dataset?.meta.permanentBreadcrumbTargets?.length || !newer.realm?.trim() || !sameCharacterIdentity(earlier, newer) ||
      earlier.source !== "addon" || newer.source !== "addon" || newer.level < earlier.level) return newer;
  const previousDone = completedQuestHistory(dataset, earlier);
  const reportIds = new Set(newer.questsDone);
  const candidates = dataset.meta.permanentBreadcrumbTargets.filter(id => previousDone.has(id) && !reportIds.has(id));
  if (!candidates.length) return newer;
  // Re-importing an unchanged log already proves its own mandatory prerequisites.
  const reportedBefore = new Set(earlier.questsDone);
  const currentProof = completedQuestHistory(dataset, newer);
  const missing = candidates.filter(id => reportedBefore.has(id) || !currentProof.has(id));
  if (!missing.length) return newer;
  const carried = new Set<number>();
  for (const entry of newer.questLog) {
    const id = carriedQuestId(dataset, entry, newer);
    if (id) carried.add(id);
    else for (const match of questsNamed(dataset, entry.title, newer)) {
      if (!match.instantTurnIn && match.minLevel <= newer.level) carried.add(match.id);
    }
  }
  // An earlier one-time turn-in now active is positive evidence these histories do not belong together.
  if (missing.some(id => carried.has(id) || dataset.questById.get(id)?.breadcrumb.some(intro => carried.has(intro)))) return newer;
  return { ...newer, questsDone: [...newer.questsDone, ...missing] };
}

export function olderThanGuideProgress(guide: Guide, progress: GuideProgress, profile: CharacterProfile): boolean {
  if (profile.source !== "addon") return false;
  const observed = progress.profileCapturedAt !== undefined || progress.source === "addon" || guide.character.source === "addon";
  if (!observed) return false;
  const guideCapture = guide.character.source === "addon" ? guide.character.updatedAt : undefined;
  const previousTime = Date.parse(progress.profileCapturedAt ?? guideCapture ?? "");
  const reportTime = Date.parse(profile.updatedAt ?? "");
  if (Number.isFinite(reportTime) && Number.isFinite(previousTime) && reportTime !== previousTime) {
    return reportTime < previousTime;
  }
  return behindInLevelOrXp(profile, progress);
}

/** Both optional snapshots have been matched to this character in the saved library. */
export function progressAfterRegeneration(dataset: Dataset, guide: Guide, atStart: CharacterProfile | null,
  latest: CharacterProfile | null): GuideProgress {
  const progress = createProgress(guide);
  if (latest?.source !== "addon") return progress;
  const captured = Date.parse(latest.updatedAt ?? "");
  if (!Number.isFinite(captured)) return progress;
  for (const snapshot of [guide.character, atStart]) {
    if (snapshot && captured <= Date.parse(snapshot.updatedAt ?? "")) return progress;
  }
  return applyProfile(dataset, guide, progress, latest);
}

export function markStep(progress: GuideProgress, guide: Guide, stepId: string, done: boolean): GuideProgress {
  const set = new Set(progress.completed);
  if (done) set.add(stepId);
  else set.delete(stepId);
  const current = guide.steps.find((s) => !set.has(s.id));
  return {
    ...progress,
    completed: [...set],
    currentStepId: current?.id ?? null,
    updatedAt: new Date().toISOString(),
    source: "manual",
  };
}

export function advanceStep(progress: GuideProgress, guide: Guide, direction: 1 | -1 = 1): GuideProgress {
  const completed = new Set(progress.completed);
  const currentIndex = currentStepIndex(guide, progress, completed);
  if (direction > 0) {
    const step = guide.steps[currentIndex];
    if (step) completed.add(step.id);
    const next = guide.steps.find((s) => !completed.has(s.id));
    return { ...progress, completed: [...completed], currentStepId: next?.id ?? null, updatedAt: new Date().toISOString(), source: "manual" };
  }
  const previous = guide.steps[Math.max(0, (currentIndex < 0 ? guide.steps.length : currentIndex) - 1)];
  if (previous) completed.delete(previous.id);
  return { ...progress, completed: [...completed], currentStepId: previous?.id ?? guide.steps[0]?.id ?? null, updatedAt: new Date().toISOString(), source: "manual" };
}

export function progressFraction(guide: Guide, progress: GuideProgress): number {
  if (!guide.steps.length) return 0;
  const completed = new Set(progress.completed);
  const done = guide.steps.reduce((count, step) => count + Number(completed.has(step.id)), 0);
  return done / guide.steps.length;
}

export function currentStepIndex(guide: Guide, progress: GuideProgress, completed?: Set<string>): number {
  const selected = guide.steps.findIndex(s => s.id === progress.currentStepId);
  if (selected >= 0) return selected;
  const done = completed ?? new Set(progress.completed);
  return guide.steps.findIndex(s => !done.has(s.id));
}

export function stepQuestIds(step: GuideStep): Set<number> {
  const ids = new Set<number>();
  if (step.questId) ids.add(step.questId);
  for (const ref of step.objectiveRefs ?? []) ids.add(ref.questId);
  for (const reward of step.questRewards ?? []) ids.add(reward.id);
  return ids;
}

export function currentStep(guide: Guide, progress: GuideProgress): GuideStep | null {
  return guide.steps[currentStepIndex(guide, progress)] ?? null;
}

export function nextSteps(guide: Guide, progress: GuideProgress, count = 4): GuideStep[] {
  const done = new Set(progress.completed);
  const currentIndex = currentStepIndex(guide, progress, done);
  const result: GuideStep[] = [];
  if (currentIndex >= 0) {
    for (let i = currentIndex + 1; i < guide.steps.length && result.length < count; i++) {
      if (!done.has(guide.steps[i].id)) result.push(guide.steps[i]);
    }
  }
  return result;
}

export function completedCount(progress: GuideProgress): number {
  return progress.completed.length;
}

/** Merge an addon profile into a guide's progress. */
const OBJECTIVE_KINDS = new Set<StepKind>(["kill", "collect", "use", "talk", "explore"]);

/** A completed summon can be repeated while its parent quest still needs the encounter. */
export function summonQuestParents(quests: readonly Quest[]): Map<number, number> {
  const parents = new Map<number, number>();
  const suppliers = new Map<number, number>();
  for (const quest of quests) {
    const repeat = quest.turnInHelpers?.at(-1);
    if (repeat) parents.set(repeat, quest.id);
    for (const objective of quest.objectives) {
      if (objective.summonQuest) {
        parents.set(objective.summonQuest, quest.id);
        if (objective.supplierQuest) suppliers.set(objective.supplierQuest, quest.id);
      }
    }
  }
  for (const quest of quests) {
    if (quest.repeatableExchange && quest.activeParent && suppliers.get(quest.id) === quest.activeParent)
      parents.set(quest.id, quest.activeParent);
  }
  return parents;
}

/** A fifth good sample cancels the dedicated farm, but the player still needs a way back to the lab. */
function finishSampleTrip(steps: GuideStep[], open: number, playerZone: number | undefined, completed: Set<string>): void {
  const quest = steps[open].questId;
  let farm = -1;
  let skipThrough = open;
  for (let i = open + 1; i < steps.length; i++) {
    const card = steps[i];
    if (card.kind === "turnin" && card.questId === quest) {
      if (playerZone === card.zone) skipThrough = i - 1;
      for (let j = open + 1; j < i; j++) {
        if (j <= skipThrough || steps[j].kind === "collect") completed.add(steps[j].id);
      }
      return;
    }
    if (card.kind === "collect" && card.questId === quest) {
      if (card.objectiveRefs?.some(ref => ref.questId !== quest)) return;
      if (card.shoppingItem) {
        farm = i;
        if (playerZone === card.zone) skipThrough = i;
      }
      continue;
    }
    const hearth = card.kind === "hearth" && card.title.startsWith("Hearth to ");
    if (card.questId || !(hearth || card.kind === "fly" || card.kind === "transport" || card.kind === "travel")) return;
    if (farm >= 0 && (hearth || (playerZone === card.zone && (card.kind === "fly" || card.kind === "transport")))) {
      skipThrough = i - 1;
    }
  }
}

export function applyProfile(
  dataset: Dataset,
  guide: Guide,
  progress: GuideProgress,
  profile: CharacterProfile,
): GuideProgress {
  const captured = Date.parse(profile.updatedAt ?? "");
  const behind = behindInLevelOrXp(profile, progress);
  if (olderThanGuideProgress(guide, progress, profile)) return progress;
  const completed = new Set(progress.completed);
  const doneIds = completedQuestHistory(dataset, retainBreadcrumbHistory(dataset, profile, guide.character));

  // Quests the player is carrying. An accept step is done, and when every objective is
  // ticked the objective steps are done too, which leaves the turn-in as the next step.
  const logById = new Map<number, QuestLogEntry>();
  const failedFollowers = new Set<number>();
  for (const entry of profile.questLog ?? []) {
    const id = carriedQuestId(dataset, entry, profile);
    if (entry.failed) {
      if (id && !doneIds.has(id) && dataset.questById.get(id)?.objectives.some(o => o.leadFollower)) failedFollowers.add(id);
      continue;
    }
    if (id) {
      const timer = importedQuestTimer(entry, dataset.questById.get(id), captured, Date.now());
      if (!timer || (timer.measured && timer.remaining > 0)) logById.set(id, entry);
    }
  }
  for (const id of failedFollowers) {
    let trip: string[] | undefined;
    for (const step of guide.steps) {
      const own = step.questId === id && (step.objectiveRefs?.length
        ? step.objectiveRefs.every(ref => ref.questId === id)
        : !step.group && !/^For [^·]* and /.test(step.detail ?? ""));
      if (own && ["accept", "collect", "explore"].includes(step.kind)) {
        completed.delete(step.id);
        trip = step.kind === "explore" ? [] : undefined;
      } else if (trip && own && step.kind === "turnin") {
        for (const travelId of trip) completed.delete(travelId);
        break;
      } else if (trip && !step.questId && (["travel", "fly", "transport"].includes(step.kind) ||
          (step.kind === "hearth" && step.title.startsWith("Hearth to ")))) {
        trip.push(step.id);
      } else {
        trip = undefined;
      }
    }
  }
  const readyIds = new Set<number>();
  const missingByQuest = new Map<number, Set<number>>();
  const bags = profile.bagItems != null ? openingBagItems(profile, dataset) : undefined;
  const equipped = new Set(profile.equippedGear);
  const deliveries = new Map(dataset.repeatables.map(record => [record.id, record]));
  for (const [id, entry] of logById) {
    const quest = dataset.questById.get(id);
    const missing = quest && bags && missingTurnInMaterials(quest, questMaterialCosts(quest, deliveries.get(id)), bags, equipped);
    if (missing) missingByQuest.set(id, missing);
    if (questLogReady(entry, quest, missing)) readyIds.add(id);
  }

  const summonParents = summonQuestParents(dataset.quests);
  const repeatableIds = new Set(dataset.repeatables.filter(record => record.schedule !== "once").map(record => record.id));
  for (const q of dataset.quests) if (q.repeatableExchange) repeatableIds.add(q.id);
  const repeatSteps = new Set<string>();
  const objectiveDone = (ref: NonNullable<GuideStep["objectiveRefs"]>[number]) => {
    if ((!repeatableIds.has(ref.questId) && doneIds.has(ref.questId)) || readyIds.has(ref.questId)) return true;
    const log = logById.get(ref.questId);
    if (!log) return false;
    const quest = dataset.questById.get(ref.questId);
    const objective = quest?.objectives.find(o => o.i === ref.index && (!ref.name || ref.name === o.name || ref.name === o.text));
    if (quest && objective) {
      if (objective.type === "item" && objective.target != null) {
        const missing = missingByQuest.get(ref.questId);
        if (missing?.has(objective.target)) return false;
        if (quest.objectives.some(o => o.i !== objective.i && o.name === objective.name)) return !!missing;
      }
      return !!questObjectiveProgress(log.objectives, quest, objective)?.done;
    }
    if (quest && ref.name && quest.objectives.filter(o => o.name === ref.name).length > 1) return false;
    return !!matchedLogObjective(log.objectives, ref.name)?.done;
  };
  for (const [index, step] of guide.steps.entries()) {
    if (!step.questId) continue;
    if (step.kind === "use" && step.sourceItem === 18802 && dataset.questById.get(step.questId)?.jaedenarDisguise) {
      // A ready quest or spare potion says nothing about the disguise needed to reach the contact.
      if (doneIds.has(step.questId)) completed.add(step.id);
      continue;
    }
    if (step.kind === "use" && step.sourceItem && (logById.has(step.questId) || doneIds.has(step.questId))) {
      const sample = dataset.questById.get(step.questId)?.objectives.find(o => o.exchangeInput?.resultBox === step.sourceItem);
      if (sample?.target && (doneIds.has(step.questId) || (profile.bagItems?.[sample.target] ?? 0) >= sample.amount)) {
        completed.add(step.id);
        finishSampleTrip(guide.steps, index, profile.zone, completed);
      } else if (sample && profile.bagItems && !profile.bagItems[step.sourceItem]) {
        completed.add(step.id);
      }
      if (sample && profile.bagItems) continue;
    }
    const parent = summonParents.get(step.questId);
    if (parent) {
      const exclusivelyForSummon = !step.objectiveRefs?.some(ref => ref.questId !== step.questId);
      // A quest can already be marked ready while its turn-in contact is still hidden.
      const contactHelper = dataset.questById.get(parent)?.turnInHelpers?.includes(step.questId);
      if (exclusivelyForSummon && (doneIds.has(parent) || (readyIds.has(parent) && !contactHelper))) completed.add(step.id);
      continue;
    }
    if (step.shoppingItem) {
      // A one-time hand-in already consumed its own materials. Other
      // deliveries and purchases for future repeats still need bag evidence.
      if (doneIds.has(step.questId) && !repeatableIds.has(step.questId) &&
        !step.objectiveRefs?.some(ref => ref.questId !== step.questId)) completed.add(step.id);
      continue;
    }
    if (repeatableIds.has(step.questId) || step.objectiveRefs?.some(ref => repeatableIds.has(ref.questId))) {
      repeatSteps.add(step.id);
      continue;
    }
    if (OBJECTIVE_KINDS.has(step.kind) && step.objectiveRefs?.length) {
      if (step.objectiveRefs.every(objectiveDone)) completed.add(step.id);
      continue;
    }
    if (doneIds.has(step.questId)) {
      completed.add(step.id);
      continue;
    }
    if (!logById.has(step.questId)) continue;
    if (step.kind === "accept") completed.add(step.id);
    else if (readyIds.has(step.questId) && OBJECTIVE_KINDS.has(step.kind)) completed.add(step.id);
  }
  const standings = new Map((profile.source === "addon" ? profile.reputations ?? [] : []).map(r => [r.id, r.value]));
  let current: GuideStep | undefined;
  for (const step of guide.steps) {
    if (completed.has(step.id)) continue;
    const item = step.shoppingItem;
    if (item) {
      let required = item.bagTarget;
      const ref = step.objectiveRefs?.length === 1 ? step.objectiveRefs[0] : undefined;
      const quest = ref && dataset.questById.get(ref.questId);
      const log = ref && logById.get(ref.questId);
      if (ref && quest && log) {
        const objective = quest.objectives.find(o => o.i === ref.index && (!ref.name || o.name === ref.name || o.text === ref.name));
        if ((objective?.type === "use" || objective?.exchangeInput?.resultBox) && objective.exchangeInput?.id === item.id) {
          const perCredit = item.perObjectiveCredit ?? objective.exchangeInput.perItem;
          const remaining = objective.amount - questObjectiveCount(log.objectives, quest, objective);
          required = Math.min(required, remaining * perCredit);
        }
      }
      const contents = savedBundleItems(dataset, step);
      if (contents ? contents.every(row => (profile.bagItems?.[row.id] ?? 0) >= row.count ||
        (row.result && (profile.bagItems?.[row.result] ?? 0) > 0)) : (profile.bagItems?.[item.id] ?? 0) >= required) {
        completed.add(step.id);
        continue;
      }
    }
    const target = step.kind === "reputation" ? step.reputationTarget : undefined;
    const points = target && standings.get(target.faction);
    if (target && Number.isInteger(target.points) && points != null && Number.isFinite(points) && points >= target.points) {
      completed.add(step.id);
      continue;
    }
    if (step.questId && repeatSteps.has(step.id) &&
      ((step.kind === "accept" && logById.has(step.questId)) || (OBJECTIVE_KINDS.has(step.kind) &&
        (step.objectiveRefs?.length ? step.objectiveRefs.every(objectiveDone) : readyIds.has(step.questId))))) {
      completed.add(step.id);
      continue;
    }
    current = step;
    break;
  }
  return {
    ...progress,
    completed: [...completed],
    currentStepId: current?.id ?? null,
    level: behind ? progress.level : profile.level,
    xp: behind ? progress.xp : profile.xp,
    ...(profile.source === "addon" ? { profileCapturedAt: Number.isFinite(captured) ? profile.updatedAt : progress.profileCapturedAt ?? null } : {}),
    source: "addon",
    updatedAt: new Date().toISOString(),
  };
}

export function guideLevelProgress(dataset: Dataset, guide: Guide, progress: GuideProgress): { level: number; xp: number; needed: number; fraction: number } {
  const level = progress.level ?? guide.summary.startLevel;
  const needed = xpForLevel(dataset.meta, level) || 1;
  const xp = Math.max(0, progress.xp ?? 0);
  return { level, xp, needed, fraction: Math.max(0, Math.min(1, xp / needed)) };
}

export function estimateQuestXp(dataset: Dataset, guide: Guide, level: number): number {
  return guide.steps
    .filter((s) => s.kind === "turnin" && s.questId)
    .reduce((sum, step) => {
      const quest = step.questId ? dataset.questById.get(step.questId) : undefined;
      return sum + (quest ? quest.xp * questXpFactor(level, quest.level) : 0);
    }, 0);
}

export function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0m";
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatXp(xp: number): string {
  if (xp >= 1_000_000) return `${(xp / 1_000_000).toFixed(1)}M`;
  if (xp >= 1_000) return `${(xp / 1_000).toFixed(1)}k`;
  return `${Math.round(xp)}`;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function moneyDenominations(copper: number) {
  const total = Math.round(copper || 0);
  const absolute = Math.abs(total);
  const gold = Math.floor(absolute / 10_000);
  const silver = Math.floor((absolute % 10_000) / 100);
  const rest = absolute % 100;
  const parts: { unit: "gold" | "silver" | "copper"; amount: number }[] = [];
  if (gold > 0) parts.push({ unit: "gold", amount: gold });
  if (silver > 0) parts.push({ unit: "silver", amount: silver });
  if (rest > 0 || parts.length === 0) parts.push({ unit: "copper", amount: rest });
  if (total < 0) parts[0].amount *= -1;
  return parts;
}

export function formatMoney(copper: number): string {
  return moneyDenominations(copper).map(({ amount, unit }) => `${amount.toLocaleString()}${unit[0]}`).join(" ");
}

export function formatDurationLong(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 minutes";
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours <= 0) return `${mins} min`;
  return `${hours}h ${mins}m`;
}

export function professionState(name: string, id: number, skill = 0, max = 75): ProfessionState {
  return { id, name, skill, max };
}

function sanitizeItemCounts(values?: Record<number, number>): Record<number, number> | undefined {
  if (!values || typeof values !== "object" || Array.isArray(values)) return undefined;
  return Object.fromEntries(Object.entries(values).filter(([id, count]) =>
    /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) && Number.isSafeInteger(count) && count > 0));
}

export function isPlayerGuid(value: unknown): value is string {
  return typeof value === "string" && /^Player-\d+-[0-9a-f]+$/i.test(value);
}

export function sanitizeProfile(profile: Partial<CharacterProfile>, dataset: Dataset): CharacterProfile {
  const taxiMenu = verifiedTaxiMenu(dataset, profile);
  const flierRank = profile.frequentFlierRank ?? taxiMenu?.flierRank;
  const race = dataset.meta.races.some((r) => r.id === profile.race) ? profile.race! : 1;
  const cls = dataset.meta.classes.some((c) => c.id === profile.class) ? profile.class! : 1;
  const level = Math.max(1, Math.min(60, Math.round(profile.level ?? 1)));
  return {
    name: profile.name?.trim() || "Imported character",
    realm: profile.realm,
    playerGuid: isPlayerGuid(profile.playerGuid) ? profile.playerGuid : undefined,
    race,
    class: cls,
    level,
    xp: Math.max(0, Math.round(profile.xp ?? 0)),
    xpMax: profile.xpMax,
    rested: profile.rested,
    ...(profile.source === "addon" && profile.onTaxi === true && { onTaxi: true as const }),
    ...profileMapPosition(dataset, profile),
    tramPlatform: profile.zone === 2257 && (profile.tramPlatform === 1537 || profile.tramPlatform === 1519)
      ? profile.tramPlatform : undefined,
    zoneName: profileZoneName(dataset, profile),
    hearth: profile.hearth?.trim() || undefined,
    merchantsFavor: Number.isSafeInteger(profile.merchantsFavor) && profile.merchantsFavor! >= 0 ? profile.merchantsFavor : undefined,
    diplomatRank: profile.source === "addon" && Number.isInteger(profile.diplomatRank) && profile.diplomatRank! >= 0 && profile.diplomatRank! <= 5
      ? profile.diplomatRank : undefined,
    moneyCopper: Number.isSafeInteger(profile.moneyCopper) && profile.moneyCopper! >= 0 ? profile.moneyCopper : undefined,
    hearthCooldownSeconds: typeof profile.hearthCooldownSeconds === "number" && Number.isFinite(profile.hearthCooldownSeconds)
      && profile.hearthCooldownSeconds >= 0 ? Math.ceil(profile.hearthCooldownSeconds) : undefined,
    flightPoints: normalizeFlightKnowledge(profile.flightPoints, dataset.flightPoints,
      dataset.meta.races.find(r => r.id === race)?.faction === "Horde" ? 2 : 1),
    bagItems: sanitizeItemCounts(profile.bagItems),
    farmSamples: validFarmSamples(dataset, profile, level),
    equippedTrinkets: Array.isArray(profile.equippedTrinkets)
      ? profile.equippedTrinkets.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 2) : undefined,
    equippedGear: Array.isArray(profile.equippedGear)
      ? profile.equippedGear.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 19) : undefined,
    equipment: equippedItems(profile.equipment),
    attributes: characterAttributes(profile.attributes),
    bagFreeSlots: profile.bagFreeSlots != null && Number.isSafeInteger(profile.bagFreeSlots) && profile.bagFreeSlots >= 0
      ? profile.bagFreeSlots : undefined,
    bagStackSizes: sanitizeItemCounts(profile.bagStackSizes),
    bagSplitStacks: sanitizeItemCounts(profile.bagSplitStacks),
    classTravel: profile.source === "addon" ? sanitizeClassTravel(profile.classTravel, cls, level) : undefined,
    frequentFlierRank: profile.source === "addon" && (flierRank === 0 || flierRank === 1) ? flierRank : undefined,
    taxiMenu,
    passengerSnapshot: verifiedPassengerSnapshot(profile),
    usableMountBuild: Number.isSafeInteger(profile.usableMountBuild) && profile.usableMountBuild! > 0 ? profile.usableMountBuild : undefined,
    usableMountSpells: Array.isArray(profile.usableMountSpells)
      ? [...new Set(profile.usableMountSpells.filter(id => Number.isSafeInteger(id) && id > 0))] : undefined,
    knownSpells: Array.isArray(profile.knownSpells)
      ? [...new Set(profile.knownSpells.filter(id => Number.isSafeInteger(id) && id > 0))] : undefined,
    checkedSpells: Array.isArray(profile.checkedSpells)
      ? [...new Set(profile.checkedSpells.filter(id => Number.isSafeInteger(id) && id > 0))] : undefined,
    questsDone: (profile.questsDone ?? []).map((q) => (typeof q === "number" ? q : Number(q))).filter((n) => Number.isFinite(n)),
    ambiguousCompletedQuestIds: profile.ambiguousCompletedQuestIds?.length
      ? [...new Set(profile.ambiguousCompletedQuestIds.filter(id => Number.isSafeInteger(id) && id > 0))] : undefined,
    questLog: (profile.questLog ?? []).map((q) => ({ title: q.title, questId: q.questId,
      ...(!q.questId && q.reportedQuestId && Number.isSafeInteger(q.reportedQuestId) && q.reportedQuestId > 0
        ? { reportedQuestId: q.reportedQuestId } : {}),
      ...(q.failed === true ? { failed: true } : {}),
      ...(typeof q.timeLeftSeconds === "number" && Number.isFinite(q.timeLeftSeconds) && q.timeLeftSeconds >= 0
        ? { timeLeftSeconds: Math.floor(q.timeLeftSeconds), ...(q.timeLeftVerified === true ? { timeLeftVerified: true } : {}) } : {}),
      ...(typeof q.readyForTurnIn === "boolean" ? { readyForTurnIn: q.readyForTurnIn } : {}), objectives: q.objectives })),
    professions: normalizeProfessions(profile.professions, dataset.meta.professions),
    reputations: (profile.reputations ?? [])
      .filter((r) => r != null && (typeof r.value === "number" || (typeof r.value === "string" && /\S/.test(r.value))))
      .map((r) => ({
        id: Number(r.id),
        name: String(r.name ?? ""),
        standing: Math.max(1, Math.min(8, Math.round(Number(r.standing) || 4))),
        value: Number(r.value),
        min: Number(r.min || 0),
        max: Number(r.max || 0),
        atWar: Boolean(r.atWar),
      }))
      .filter((r) => r.id > 0 && Number.isFinite(r.value)),
    source: profile.source ?? "manual",
    updatedAt: profile.updatedAt,
  };
}
