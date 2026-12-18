import { trainingCoverage } from "./trainingPreferences";
import { passengerPhaseMap, verifiedPassengerSnapshot } from "./passengerObservations";
import { passengerDepartureWaitMinutes } from "./flightRoutes";
import { bundleItem } from "./questBundleItems";
import { BagSpace } from "./bagSpace";
import {
  bestObjectiveLocation,
  bestLocation,
  characterDepartureSpell,
  classInfo,
  dungeonForArea,
  dungeonSelection,
  factionAvailable,
  grayMobLevel,
  hasClass,
  hasRace,
  isClassQuest,
  isProfessionQuest,
  mobXp,
  professionName,
  observedInstanceDoor,
  profileMapPosition,
  taxiLandingChoices,
  questXpFactor,
  remainingXpToCap,
  raceInfo,
  routeTargetLevel,
  terrainWalkDistance,
  terrainGroundTravel,
  terrainTravelMinutes,
  travelEstimate,
  located,
  sameZoneGroundMinutes,
  sameZoneWalk,
  sameQuestCamp,
  worldDistance,
  xpForLevel,
  zoneDistance,
  zoneName,
} from "./data";
import type {
  CharacterProfile,
  Dataset,
  Dungeon,
  EntityRef,
  FlightPoint,
  Guide,
  GuideStep,
  GuideSummary,
  Inn,
  JourneyOrigin as Point,
  Location,
  PlanPreferences,
  PlanProgress,
  PlanRequest,
  Quest,
  QuestObjective,
  RepeatableQuest,
  RouteReplayAction,
  RouteReplayRecipe,
  ReputationContribution,
  Standing,
  StepKind,
  ZoneSummary,
} from "./types";
import { filterExclusiveGoals, formatMoney, reputationStanding, standingFor, standingLabel, standingPoints, stepQuestIds } from "./guide";
import { applyPlanningOverrides } from "./planningOverrides";
import { limitProfessionPreferences, normalizeProfessions } from "./professions";
import { carriedQuestId, isCarriedQuestPickup, missingQuestItems, openingBagItems, missingTurnInMaterials, wornQuestMaterials, questLogReady, questStarterProblem, summonReagentCosts } from "./questInventory";
import { importedQuestTimer, routeTimerExpired, timedRouteStartBy } from "./questTimers";
import { INN_PLACES, hearthBindDetail, innForHearth } from "./innPlaces";
import { nearestAuctionHouse } from "./auctionHouses";
import { canShopForQuestItem, MARKET_CRAFTS } from "./foreverData";
import { CLASSIC_RANK_START, clampReputation, expiringKills, factionGain, killBatchLimit, killStandings, passesRepGate, questRewardAmount, questRewardApplies, startingReputation } from "./reputationSources";
import { dungeonReputation, type DungeonReputation } from "./dungeonReputation";
import { reputationAdvice } from "./reputationAdvice";
import { APPRENTICE_RIDING, apprenticeFee, openingSpells, ridingReward } from "./riding";
import { campNearPoint, campPullLocation, DEFAULT_RESPAWN_SECONDS, estimateCampSeconds, planCampFarm, type CampFarmPlan, type CampOffer, type CampStock, type ReputationCamp } from "./reputationCamps";
import { dropsOneAtATime, expectedStacks, lootIdleMinutes, medianRareRespawn, respawnIdleMinutes, sharedCampAt, sharedFarmDelay } from "./lootTiming";
import { farmRankMultiplier, farmSeconds, soloFarmPace } from "./farmPace";
import { PlannerQuestIndex, regionOf, type PlannedObjective } from "./plannerIndex";
import { FlightRoutes, LEARN_FLIGHT_MINUTES, rideMinutes, transitFare } from "./flightRoutes";
import { verifiedTaxiMenu } from "./taxiMenu";
import { trainingCatalog, type TrainingProfession } from "./trainingCatalog";
import { classTrainingVisit, professionTraining, type RecipeExchange, type TrainingRoute } from "./trainingPlan";
import { CLASS_TRAVEL_SPELLS } from "./classTravel";
import { isStartPosition, sameMapPosition } from "./mapWalks";
import { sourcesBeforeAuction, supportedAuctionPoints } from "./auctionStandings";
import { combineAuctionTrips, isAuctionPurchase } from "./shoppingTrips";
import { ownedFarmTool } from "./questFarmTools";
import { InvalidRouteError, validateRoute } from "./routeValidation";
import { QUEST_LOG_CAPACITY, questPickupSettings } from "./questPickupSettings";
import { canAcquireItem, canBuyQuestItem, vendorPurchaseCopper, vendorPurchaseStanding, vendorPurchaseUnits, canDoUnmappedInstanceObjective, canFightNpc, canLootNpc, canPickChestLock, canPickPocket, combatNpcLevel, dungeonContainsArea, eligibleItemLocations, hasLootEvidence, isKillObjective, minimumFightLevel, objectiveFightLevel, questStarterObjective, type CombatMode } from "./combat";
import { prerequisiteOrders } from "./reputationPrerequisites";
import { advanceLocalPickups } from "./questPickups";
import { prerequisiteTurnInsMet } from "./questOfferRelations";
import { orderReputationQuests, type ReputationQuestStop } from "./reputationOrder";

const MAX_STEPS = 6000;
const ESTIMATED_DELIVERY_LIMIT = 50;
const farmAlternatives = new Intl.ListFormat("en", { type: "disjunction" });

/** Using an owned quest starter is possible anywhere, even when the profile has no coordinates. */
type BagPickup = Omit<Location, "x" | "y"> & { inBags: true; x?: number; y?: number };
interface StarterEncounterPlan {
  tool?: Location;
  toolMinutes: number;
  toolXp: number;
  fightMinutes: number;
  fightXp: number;
  minLevel: number;
  tripMinutes: number;
}
type QuestStart = (Location | BagPickup) & { encounterPlan?: StarterEncounterPlan };

function isBagPickup(place: Point | null): place is BagPickup {
  return place != null && "inBags" in place;
}

interface PlannerState {
  farmPace?: ReturnType<typeof soloFarmPace>;
  evaluatedAt: number;
  passengerStartBy?: number;
  lastClassTrainingLevel?: number;
  reviewedClassLessons?: Set<number>;
  elapsedTimeUnknown?: boolean;
  replayTail?: { action: RouteReplayAction; previous?: PlannerState["replayTail"] };
  lockQuestOrder?: true;
  dataset: Dataset;
  index: PlannerQuestIndex;
  flights: FlightRoutes;
  /** Flight knowledge before the first guide step, for replay after reordering. */
  initialFlights: FlightRoutes;
  request: PlanRequest;
  prefs: PlanPreferences;
  character: CharacterProfile & Pick<Location, "z">;
  level: number;
  xp: number;
  minutes: number;
  position: Point;
  /** Walking already charged to the clock, to be attached to the next action. */
  pendingWalkMinutes?: number;
  pendingWalkFrom?: Location;
  pendingRide?: boolean;
  pendingTravelSpell?: GuideStep["travelSpell"];
  /** Quests whose optional introductions are being tried on this route. */
  pendingIntroductions?: ReadonlySet<number>;
  delayedQuestIds?: ReadonlySet<number>;
  done: Set<number>;
  /** Quests already in the player's log: no accept step, no travel to the giver. */
  inLog: Set<number>;
  /** Route minutes remaining at generation start for timers measured by the client. */
  importedDeadlines: ReadonlyMap<number, number>;
  unmeasuredTimers: ReadonlySet<number>;
  initialHearthReadyMinutes: number;
  /** Starting purse plus modeled quest payouts, less hand-in fees. */
  moneyCopper: number;
  jaedenarDisguiseUntil?: number;
  /** Paid bookings on the candidate route. Keep quest funds separate until
   * the final sequence can reserve all required purchases and hand-ins. */
  spentOnFlights: number;
  merchantsFavor: number;
  bagSpace: BagSpace;
  bagItems: Map<number, number>;
  wornExchangeItems: ReadonlySet<number>;
  unidentifiedLogEntries: number;
  questBatchSize: number;
  advancePickupReserve: number;
  /** Quests in the log whose objectives are all done: only the turn-in is left. */
  ready: Set<number>;
  /** Quests completed but not turned in yet; the route can turn them in later. */
  pendingTurnIns: Set<number>;
  /** Outdoor quests carried until their remaining combat becomes feasible. */
  deferredQuests: Set<number>;
  /** Previously rewarded quests repeated to supply a required item. */
  xpCounted: Set<number>;
  /** Dungeons already run: a selected dungeon is run once, not once per new quest. */
  dungeonRunsDone: Set<number>;
  /** Wings where this route has already earned a multi-wing quest's boss counters. */
  questWings: Map<number, readonly number[]>;
  steps: GuideStep[];
  stepId: number;
  breakdown: GuideSummary["xpBreakdown"];
  levelCurve: { level: number; minutes: number; xp: number; stepId?: string }[];
  questCount: number;
  classQuests: number;
  dungeonRuns: number;
  xpTotal: number;
  maxEarnableXp: number;
  reputation: Map<number, number>;
  /** Those hand-ins changed access to quest givers and merchants in this itinerary. */
  contactStandingChanges?: ReadonlySet<number>;
  /** Confirmed imported quest-gate spells plus spells taught by earlier turn-ins. */
  knownSpells: ReadonlySet<number>;
  // Append-only so speculative routes can share a prefix without copying or changing it.
  reputationHistory?: ReputationPayment;
  repFactions: Set<number>;
  repTargets: Map<number, Standing>;
  repSources: Map<number, RepeatableQuest>;
  repTurnIns: Map<number, number>;
  preservedReputation?: Map<number, number>;
  /** Physical spawns are shared by overlapping camps and different faction goals. */
  farmLastKill?: Map<Location, number>;
  postQuestDeficits?: ReadonlyMap<number, number>;
  compareZoneVisits?: boolean;
  lockedRegion: number | null;
  visitedRegions: Set<number>;
  cancelled: boolean;
  onProgress?: (p: PlanProgress) => void;
  signal?: AbortSignal;
  lastYield: number;
  /** Randomized search: seed stream, score jitter and how often to take a non-best pick. */
  rng?: () => number;
  jitter?: number;
  explore?: number;
}

// Deliveries sometimes simulate several hand-ins before emitting their shared card.
interface PayoutCard { id?: string }

interface ReputationPayment extends ReputationContribution {
  card?: PayoutCard;
  faction: number;
  previous?: ReputationPayment;
}

function recordPayout(state: PlannerState, faction: number, points: number, key: string, name: string, card?: PayoutCard): void {
  if (points && state.repFactions.has(faction)) {
    state.reputationHistory = { previous: state.reputationHistory, faction, key, name, points, card };
  }
}

function summarizePayouts(state: PlannerState, summary: GuideSummary): void {
  if (!summary.reputations.length) return;
  const firstPurchase = state.steps.findIndex(isAuctionPurchase);
  const beforeAuction = firstPurchase < 0 ? undefined : new Set(state.steps.slice(0, firstPurchase).map(step => step.id));
  const floorChanges = new Map<number, number>();
  const totals = new Map<number, Map<string, ReputationContribution>>();
  for (let item = state.reputationHistory; item; item = item.previous) {
    // Keep every loss. Count a gain only if its card precedes the first unpriced purchase.
    if (beforeAuction && (item.points < 0 || (item.card?.id != null && beforeAuction.has(item.card.id)))) {
      floorChanges.set(item.faction, (floorChanges.get(item.faction) ?? 0) + item.points);
    }
    let faction = totals.get(item.faction);
    if (!faction) totals.set(item.faction, faction = new Map());
    const source = faction.get(item.key);
    if (source) source.points += item.points;
    else faction.set(item.key, { key: item.key, name: item.name, points: item.points });
  }
  const starts = startingReputation(state.dataset, state.request.character);
  for (const row of summary.reputations) {
    row.startingPoints = starts.get(row.factionId) ?? 0;
    row.sources = [...totals.get(row.factionId)?.values() ?? []];
    if (beforeAuction && Math.abs(row.startingPoints + row.sources.reduce((sum, s) => sum + s.points, 0) - row.earned) < 0.00001)
      row.auctionIndependentFloor = row.startingPoints + (floorChanges.get(row.factionId) ?? 0);
  }
}

interface Candidate {
  kind: "quest" | "dungeon" | "pickup" | "turnin" | "prepare";
  quest?: Quest;
  dungeon?: Dungeon;
  dungeonQuests?: Quest[];
  score: number;
  xp: number;
  minutes: number;
  start: QuestStart | null;
  end: Location | null;
  crossRegion?: boolean;
}

// Route construction appends steps. The finishing passes replace steps when
// retiming them, so two alternatives can share the immutable leveling prefix.
function forkPlannerState(state: PlannerState): PlannerState {
  return {
    ...state,
    position: { ...state.position },
    done: new Set(state.done),
    inLog: new Set(state.inLog),
    bagItems: new Map(state.bagItems),
    ready: new Set(state.ready),
    pendingTurnIns: new Set(state.pendingTurnIns),
    deferredQuests: new Set(state.deferredQuests),
    xpCounted: new Set(state.xpCounted),
    dungeonRunsDone: new Set(state.dungeonRunsDone),
    questWings: new Map(state.questWings),
    visitedRegions: new Set(state.visitedRegions),
    reviewedClassLessons: state.reviewedClassLessons && new Set(state.reviewedClassLessons),
    reputation: new Map(state.reputation),
    repTurnIns: new Map(state.repTurnIns),
    preservedReputation: state.preservedReputation && new Map(state.preservedReputation),
    farmLastKill: state.farmLastKill && new Map(state.farmLastKill),
    steps: state.steps.slice(),
    levelCurve: state.levelCurve.slice(),
    breakdown: { ...state.breakdown },
  };
}

export interface RouteVariation {
  seed: number;
  jitter?: number;
  explore?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PlanOptions {
  evaluatedAt?: number;
  /** Strict playback bypasses optimizer substitutions and stops after the last recorded decision. */
  replay?: RouteReplayRecipe;
  onProgress?: (p: PlanProgress) => void;
  signal?: AbortSignal;
  variation?: RouteVariation;
  background?: boolean;
  exactDungeonStops?: boolean;
  compareZoneVisits?: boolean;
  batchLookahead?: "late" | "full";
  reputationSeed?: number;
  preserveDeficits?: ReadonlyMap<number, number>;
  levelingDeficits?: ReadonlyMap<number, number>;
  delayedQuestIds?: ReadonlySet<number>;
  nearbyFarm?: { budgets: FarmBudget[]; fraction: number; onUsed: () => void };
  onLevelingGrind?: (decision: number) => void;
  onLevelingComplete?: (state: PlannerState) => void;
  trace?: RouteTrace;
  repair?: RouteRepair;
}

interface Checkpoint {
  at: number;
  state: PlannerState;
}

interface RouteTrace {
  actions: string[];
  branches: number[];
  checkpoints: Checkpoint[];
  stride: number;
  reputationSeed?: number;
  exactDungeonStops?: boolean;
  compareZoneVisits?: boolean;
}

interface RouteRepair {
  parent: RouteTrace;
  checkpoint: Checkpoint;
  at: number;
  rank: number;
}

function executeCandidate(state: PlannerState, best: Candidate, exactDungeonStops: boolean): void {
  // A lead can consume time, a log slot, or materials. Reevaluate the leveling
  // candidates from the new state before committing the original pickup.
  if (best.quest && preserveQuestIntroductions(state, best.quest)) return;
  if (best.dungeonQuests?.some(q => preserveQuestIntroductions(state, q))) return;
  if (best.kind === "prepare" && best.quest && best.dungeon) {
    const prepared = planDungeonPreparation(state, best.quest, best.dungeon);
    if (prepared) Object.assign(state, prepared);
  } else if (best.kind === "dungeon" && best.dungeon) {
    // An earlier arrival can change a later hearth cooldown. Search scores
    // exact tours against the incumbent when inns are available.
    runLevelingDungeon(state, best.dungeon, best.dungeonQuests ?? [], exactDungeonStops);
    // Stay where the run and its turn-ins left us, not where we entered.
    const region = regionOf(state.position.zone);
    if (region != null) state.lockedRegion = region;
  } else if (best.kind === "pickup" && best.quest) {
    const region = regionOf(best.start?.zone);
    if (region != null) state.lockedRegion = region;
    addPickup(state, best.quest, best.dungeon);
    if (!best.dungeon) state.deferredQuests.add(best.quest.id);
  } else if (best.kind === "turnin" && best.quest) {
    const region = regionOf(best.start?.zone);
    if (region != null) state.lockedRegion = region;
    addTurnIn(state, best.quest);
  } else if (best.quest) {
    const region = regionOf(best.quest.zone);
    if (state.lockedRegion && region != null && region !== state.lockedRegion) {
      state.visitedRegions.add(state.lockedRegion);
    }
    if (region != null) state.lockedRegion = region;
    addQuestBatch(state, best.quest);
    // A batch may end at a turn-in outside the seed's region.
    const after = regionOf(state.position.zone);
    if (after != null) state.lockedRegion = after;
  }
}

function actionKey(candidate: Candidate): string {
  return `${candidate.kind}/${candidate.quest?.id ?? 0}/${candidate.dungeon?.id ?? 0}`;
}

function requireReplayCandidate(state: PlannerState, action: RouteReplayAction, choices: Candidate[], urgent: Candidate[]): Candidate {
  const available = choices.find(c => actionKey(c) === action.key);
  if (available && (!urgent.length || urgent.includes(available))) return available;
  const id = Number(action.key.split("/")[1]);
  const quest = state.dataset.questById.get(id);
  const label = quest?.name ?? action.key;
  if (urgent.length && available) {
    const next = urgent[0];
    throw new Error(`${label} must follow ${next.quest?.name ?? next.dungeon?.name ?? "the urgent action"}.`);
  }
  const needed = quest?.preAll.find(parent => !state.done.has(parent));
  if (needed) throw new Error(`${label} requires the hand-in for ${state.dataset.questById.get(needed)?.name ?? "quest " + needed}.`);
  const reason = quest ? inspectQuestCandidate(state, id)[0] : "The dungeon is unavailable at this point";
  throw new Error(`${label}: ${reason ?? "This action is unavailable here"}.`);
}

function checkpointRoute(trace: RouteTrace, at: number, state: PlannerState): void {
  if (at % trace.stride) return;
  if (trace.checkpoints.length >= 32) {
    trace.stride *= 2;
    trace.checkpoints = trace.checkpoints.filter(point => point.at % trace.stride === 0);
    if (at % trace.stride) return;
  }
  trace.checkpoints.push({ at, state: forkPlannerState(state) });
}

/** If a finishing replay inserted an earlier farm, only the prefix preceding
 * that insertion is a valid starting state for repairing the winning guide. */
function retainSharedPrefix(trace: RouteTrace | undefined, firstChangedDecision: number): void {
  if (!trace) return;
  trace.actions.length = Math.min(trace.actions.length, firstChangedDecision + 1);
  trace.branches = trace.branches.filter(at => at <= firstChangedDecision);
  trace.checkpoints = trace.checkpoints.filter(point => point.at <= firstChangedDecision);
}

/** An optimizer's variations all use the same character, data corrections and indexes. */
export function createRoutePlanner(dataset: Dataset, request: PlanRequest) {
  const position = profileMapPosition(dataset, request.character);
  if (request.character.zone !== position.zone || request.character.x !== position.x || request.character.y !== position.y ||
      request.character.instanceExit !== position.instanceExit) {
    request = { ...request, character: { ...request.character, ...position } };
  }
  if (request.character.professions?.length) {
    request = { ...request, character: { ...request.character,
      professions: normalizeProfessions(request.character.professions, dataset.meta.professions) } };
  }
  const preferences = limitProfessionPreferences(request.character.professions ?? [], request.preferences);
  request = { ...request, preferences: { ...preferences, dungeons: dungeonSelection(dataset, preferences.dungeons ?? []),
    mandatoryDungeons: dungeonSelection(dataset, preferences.mandatoryDungeons ?? []) } };
  let character = characterAtOutdoorStart(dataset, request.character);
  if (request.startPosition !== undefined) {
    if (!isStartPosition(request.startPosition) || !dataset.zoneById.has(request.startPosition.zone)) {
      throw new Error("Choose a valid starting zone and coordinates between 0 and 100.");
    }
    // Preserve the actual snapshot for syncing. Observations at the old departure
    // point cannot authorize a taxi, a timed sailing or a spell at the new one.
    const { zone, x, y } = request.startPosition;
    request = { ...request, startPosition: { zone, x, y }, startingFlightPoint: undefined };
    character = { ...request.character, zone, zoneName: zoneName(dataset, zone), x, y, z: undefined,
      onTaxi: undefined, taxiMenu: undefined, passengerSnapshot: undefined, classTravel: undefined,
      tramPlatform: undefined, instanceExit: undefined };
  } else if (request.character.source === "addon" && request.character.onTaxi === true) {
    const landing = taxiLandingChoices(dataset, request.character.race).find(p => p.id === request.startingFlightPoint);
    if (!landing) throw new Error("Choose your flight destination or sync a new profile after landing.");
    character = { ...request.character, zone: landing.zone, x: landing.x, y: landing.y, z: landing.z,
      zoneName: zoneName(dataset, landing.zone), onTaxi: undefined, classTravel: undefined };
  }
  // Fill known gaps for item-started quests and faction-specific turn-ins before
  // anything reads the quest table.
  dataset = applyPlanningOverrides(dataset, character, request.preferences.excludedZones, request.preferences.includeRareQuests);
  const index = new PlannerQuestIndex(dataset, request);
  const menu = character === request.character ? verifiedTaxiMenu(dataset, character) : undefined;
  // Only the original departure point supplies an arrival on the observed clock.
  const phases = character === request.character ? passengerPhaseMap(verifiedPassengerSnapshot(character)) : undefined;
  if (phases) {
    const valid = new Map<number, import("./types").PassengerPhase>();
    for (const edges of dataset.flightTransports.values()) for (const edge of edges) {
      if (edge.kind === "walk" || !edge.timetable) continue;
      const phase = phases.get(edge.timetable.route);
      if (phase && phase.cycleStartSeconds < edge.timetable.cycleSeconds) valid.set(edge.timetable.route, phase);
    }
    if (valid.size) dataset = { ...dataset, passengerPhases: valid };
  }
  const flights = new FlightRoutes(dataset, character.flightPoints, menu,
    character.source === "addon" ? character.frequentFlierRank : undefined);
  let lastValid: Guide | undefined;
  const run = async (options: PlanOptions) => {
    const guide = await generateRoute(dataset, index, flights, request, character, options);
    lastValid = guide;
    return guide;
  };
  const expiringGoals = expiringKillGoals(dataset, request);
  const gatedGoals = new Set<number>();
  if (request.preferences.reputationGoals?.length && dataset.mobReputation.length) {
    for (const quest of dataset.quests) {
      if (!quest.minRepGate && !quest.repObjectives?.length) continue;
      for (const gain of quest.reputationRewards) if (gain.amount > 0) gatedGoals.add(gain.faction);
    }
    for (const delivery of dataset.repeatables) {
      const quest = dataset.questById.get(delivery.id);
      if (!delivery.minRepGate && !quest?.minRepGate && !quest?.repObjectives?.length) continue;
      for (const gain of delivery.rewards) if (gain.amount > 0) gatedGoals.add(gain.faction);
    }
  }
  async function evaluate(options: PlanOptions): Promise<Guide> {
    if (!request.preferences.reputationGoals?.some(goal => expiringGoals.has(goal.factionId) || gatedGoals.has(goal.factionId))) return run(options);
    let levelingEnd: PlannerState | undefined;
    let finish: PlanProgress | undefined;
    let done: PlanProgress | undefined;
    const onProgress = options.onProgress;
    const late = await run({ ...options, onLevelingComplete: state => { levelingEnd = forkPlannerState(state); },
      onProgress: onProgress && (progress => {
      if (progress.phase === "finish") finish = progress;
      else if (progress.phase === "done") done = progress;
      else onProgress(progress);
    }) });
    const lateScore = scoreRoute(late);
    const deficits = new Map<number, number>();
    for (const goal of late.summary.reputations) {
      if (!goal.reached && (expiringGoals.has(goal.factionId) || gatedGoals.has(goal.factionId))) {
        deficits.set(goal.factionId, goal.targetPoints - goal.earned);
      }
    }
    let guide = late;
    if (levelingEnd && lateScore.reached && deficits.size) {
      // First try preserving points entirely after leveling. Earlier farms
      // can change XP and make a different set of leveling quests available.
      levelingEnd.onProgress = undefined;
      const afterLevel = finishGuide(levelingEnd, { ...options, preserveDeficits: deficits });
      if (preferFarmRoute(afterLevel, guide)) guide = afterLevel;
    }
    const levelingDeficits = new Map(guide.summary.reputations
      .filter(goal => !goal.reached && expiringGoals.has(goal.factionId))
      .map(goal => [goal.factionId, goal.targetPoints - goal.earned]));
    if (lateScore.reached && request.character.level < late.summary.targetLevel && levelingDeficits.size) {
      let firstChange = Infinity;
      const repair = options.repair;
      const early = await run({
        ...options, onProgress: undefined, trace: undefined, preserveDeficits: deficits, levelingDeficits,
        // An expiring source may occur even before a repaired suffix.
        repair: repair && { ...repair, checkpoint: repair.parent.checkpoints[0] },
        onLevelingGrind: decision => { firstChange = Math.min(firstChange, decision); },
      });
      if (preferFarmRoute(early, guide)) {
        guide = early;
        if (Number.isFinite(firstChange)) retainSharedPrefix(options.trace, firstChange);
      }
    }
    if (!options.nearbyFarm && lateScore.reached && character.level < guide.summary.targetLevel) {
      const budgets = lateFarmBudgets(guide, expiringGoals, index, character);
      let winningNearbyFarm: PlanOptions["nearbyFarm"];
      // Try both the full useful window and a shorter stop. A search lane
      // already tries many routes, so alternate the two sizes across its trials.
      const fractions = options.variation ? [options.variation.seed % 2 ? 0.5 : 1] : [1, 0.5];
      for (const fraction of budgets.length ? fractions : []) {
        let used = false;
        const nearbyFarm = { budgets, fraction, onUsed: () => { used = true; } };
        const candidate = await evaluate({ ...options, trace: undefined, onProgress: undefined,
          repair: options.repair && { ...options.repair, checkpoint: options.repair.parent.checkpoints[0] },
          nearbyFarm });
        if (used && preferFarmRoute(candidate, guide, true)) {
          guide = candidate;
          winningNearbyFarm = nearbyFarm;
          retainSharedPrefix(options.trace, 0);
        }
      }
      // Limit delayed quest trials to the initial deterministic guide. The search
      // keeps that guide and can continue exploring its own alternatives.
      if (levelingDeficits.size && !options.variation && !options.repair && (options.reputationSeed ?? 0) === 0) {
        const delayedQuestIds = earlyRewardsBeforeCappedFarm(guide, dataset, index, character);
        if (delayedQuestIds.size) {
          // Keep the incumbent's proven farming stop as an alternative. Moving
          // quest XP can also make the route without that stop preferable.
          const original = guide;
          for (const nearbyFarm of winningNearbyFarm ? [undefined, winningNearbyFarm] : [undefined]) {
            const candidate = await run({ ...options, onProgress: undefined, trace: undefined, delayedQuestIds,
              nearbyFarm, preserveDeficits: deficits, levelingDeficits });
            if (preferFarmRoute(candidate, guide, true) &&
                preservesEarlyRewards(candidate, original, dataset, character, delayedQuestIds)) {
              guide = candidate;
              retainSharedPrefix(options.trace, 0);
            }
          }
        }
      }
    }
    for (const progress of [finish, done]) {
      if (progress) onProgress?.({ ...progress, level: guide.summary.reachedLevel, minutes: guide.summary.estimatedMinutes,
        steps: guide.steps.length, partialSteps: guide.steps });
    }
    return guide;
  }
  return async (options: PlanOptions = {}): Promise<Guide> => {
    if (options.replay) return run(options);
    // Variations compared within this evaluation share a departure time. A
    // later optimizer trial or a retry after a missed departure starts anew.
    options = { ...options, evaluatedAt: Date.now() };
    let guide: Guide;
    try {
      guide = await evaluate(options);
    } catch (error) {
      if (!(error instanceof InvalidRouteError)) throw error;
      // A rejected mutation cannot supply checkpoints for a later repair.
      if (options.trace) {
        options.trace.checkpoints.length = 0;
        options.trace.branches.length = 0;
      }
      if (lastValid && !routeTimerExpired(lastValid)) return lastValid;
      // The first greedy path may be the faulty one. Try a fresh search before
      // failing the request when this lane has no validated incumbent yet.
      guide = await run({ ...options, trace: undefined, repair: undefined, variation: { seed: 7159 } });
    }
    // Planning itself takes real time. Discard a stale result together with
    // any saved early decisions that assumed its timed hand-in was feasible.
    while (routeTimerExpired(guide)) {
      if (options.trace) {
        options.trace.actions.length = 0;
        options.trace.branches.length = 0;
        options.trace.checkpoints.length = 0;
      }
      guide = await run({ ...options, evaluatedAt: Date.now(), repair: undefined, trace: options.trace });
    }
    lastValid = guide;
    return guide;
  };
}

interface FarmBudget {
  faction: number;
  gain: number;
  seconds: number;
  level: number;
  camps: ReputationCamp[];
}

/** Only replace grinding that remains in a completed quests-first route.
 * Price camps in zones already visited while leveling, including the starting zone. */
function lateFarmBudgets(guide: Guide, declining: Set<number>, index: PlannerQuestIndex,
  start: CharacterProfile): FarmBudget[] {
  const budgets = new Map<number, FarmBudget>();
  for (const step of guide.steps) {
    const farm = step.reputationFarm;
    if (!farm || !declining.has(farm.faction) || (step.level ?? 0) < guide.summary.targetLevel) continue;
    const budget = budgets.get(farm.faction) ?? { faction: farm.faction, gain: 0, seconds: 0,
      level: step.level!, camps: [] };
    budget.gain += farm.gain;
    budget.seconds += farm.seconds;
    budget.level = Math.min(budget.level, step.level!);
    budgets.set(farm.faction, budget);
  }
  const zones = new Set([start.zone, ...guide.steps.filter(s => (s.level ?? 60) < guide.summary.targetLevel).map(s => s.zone)]);
  for (const budget of budgets.values()) {
    budget.camps = index.reputationCamps(budget.faction).filter(camp => camp.members.some(({ mob }) =>
      mob.minLevel != null && mob.minLevel > grayMobLevel(start.level) && mob.minLevel <= grayMobLevel(budget.level)) &&
      zones.has(camp.location.zone));
  }
  return [...budgets.values()].filter(budget => budget.camps.length > 0);
}

/** Find early quest rewards that used headroom at a documented outdoor kill cap.
 * Only defer whole, optional chains that the final reputation phase can deliver. */
function earlyRewardsBeforeCappedFarm(guide: Guide, dataset: Dataset, index: PlannerQuestIndex,
  character: CharacterProfile): Set<number> {
  const unmet = new Set(guide.summary.reputations.filter(goal => !goal.reached).map(goal => goal.factionId));
  const campLevels = new Map<number, number>();
  const side = raceInfo(dataset, character.race)?.faction;
  for (const step of guide.steps) {
    const target = step.reputationTarget;
    if (!target || !step.reputationFarm || !step.minCombatLevel || !unmet.has(target.faction)) continue;
    const kills = step.killTargets?.map(kill => kill.npcId) ?? (step.killTarget && step.npcId ? [step.npcId] : []);
    if (kills.length && kills.every(id => index.killAwards.get(id)?.awards.some(award => award.faction === target.faction &&
      award.amount > 0 && (!award.side || award.side === side || award.side === side?.[0]) &&
      (award.classicStandingCap ?? CLASSIC_RANK_START[award.maxRank + 1]) === target.points))) {
      campLevels.set(target.faction, Math.min(campLevels.get(target.faction) ?? Infinity, step.minCombatLevel));
    }
  }
  const delayed = new Set<number>();
  if (!campLevels.size) return delayed;
  const carried = new Set(character.questLog?.map(entry => carriedQuestId(dataset, entry, character)));
  const deliveries = new Set(dataset.repeatables.map(record => record.id));
  for (const step of guide.steps) {
    if (step.kind !== "turnin" || step.questId == null || step.level == null) continue;
    const quest = dataset.questById.get(step.questId);
    const level = step.level;
    if (!quest?.reputationRewards.length || !quest.reputationRewards.every(reward =>
      reward.amount > 0 && level < (campLevels.get(reward.faction) ?? 0))) continue;
    if (carried.has(quest.id) || deliveries.has(quest.id) || index.dungeonFor(quest) || quest.timeLimit ||
      quest.maxLevel != null || quest.minRepGate || quest.maxRepGate || quest.repObjectives?.length ||
      quest.activeParent || quest.pickupWhileActive || quest.availableAfterStarting || quest.sourceItem || quest.itemOnAccept || quest.alternateStarterItems?.length || quest.requiredWrit || quest.requiredContactItem ||
      quest.replacesStarterFor || quest.unavailableAfter || index.heldConflicts.has(quest.id) ||
      isClassQuest(quest) || isProfessionQuest(quest) || quest.requiredSpell || quest.rewardSpell ||
      index.hasQuestKillAwards(quest) || quest.rewardItems.some(item => index.questMaterials.has(item.id))) continue;
    delayed.add(quest.id);
  }
  const done = new Set(character.questsDone);
  let previousSize;
  do {
    previousSize = delayed.size;
    for (const id of delayed) {
      const quest = dataset.questById.get(id)!;
      const linked = [...quest.preAll, ...quest.preAny, ...quest.inGroup, ...(dataset.children.get(id) ?? [])];
      if (linked.some(other => !done.has(other) && !delayed.has(other))) delayed.delete(id);
    }
  } while (delayed.size !== previousSize);
  return delayed;
}

function preservesEarlyRewards(candidate: Guide, incumbent: Guide, dataset: Dataset, character: CharacterProfile,
  delayedQuestIds: ReadonlySet<number>): boolean {
  const turnIns = new Set(candidate.steps.filter(step => step.kind === "turnin").map(step => step.questId));
  if (![...delayedQuestIds].every(id => turnIns.has(id))) return false;
  const unfinished = new Set(candidate.summary.reputations.filter(goal => !goal.reached).map(goal => goal.factionId));
  const mandatoryQuests = new Set((incumbent.preferences.mandatoryDungeons ?? []).flatMap(id => dataset.dungeonById.get(id)?.quests ?? []));
  const carried = new Set(character.questLog?.map(entry => carriedQuestId(dataset, entry, character)));
  return incumbent.steps.every(step => {
    if (step.kind !== "turnin" || step.questId == null || turnIns.has(step.questId)) return true;
    const quest = dataset.questById.get(step.questId);
    return !carried.has(step.questId) && !mandatoryQuests.has(step.questId) && !quest?.timeLimit && quest?.maxLevel == null &&
      !quest?.maxRepGate && !(quest && incumbent.preferences.includeClassQuests && isClassQuest(quest)) &&
      !quest?.reputationRewards.some(reward => reward.amount > 0 && unfinished.has(reward.faction));
  });
}

function preferFarmRoute(candidate: Guide, incumbent: Guide, acceptTimeSaving = false): boolean {
  const next = scoreRoute(candidate);
  const current = scoreRoute(incumbent);
  const progress = compareGoalProgress(next, current);
  const required = incumbent.preferences.mandatoryDungeons ?? [];
  if (required.length) {
    const covered = new Set(candidate.steps.filter(step => step.kind === "dungeon").map(step => step.dungeonId));
    if (incumbent.steps.some(step => step.kind === "dungeon" && step.dungeonId &&
      required.includes(step.dungeonId) && !covered.has(step.dungeonId))) return false;
  }
  return next.reached && next.missingMandatory <= current.missingMandatory &&
    (progress === 1 || (progress === 0 && acceptTimeSaving && next.minutes < current.minutes - 1e-8));
}

/** A second replay is useful only for selected rewards that can expire or
 * round down to zero as an outdoor mob turns gray. */
function expiringKillGoals(dataset: Dataset, request: PlanRequest): Set<number> {
  const selected = new Set((request.preferences.reputationGoals ?? []).map(goal => goal.factionId));
  const possible = new Set<number>();
  if (!selected.size) return possible;
  const side = raceInfo(dataset, request.character.race)?.faction;
  const level = request.character.level;
  const target = routeTargetLevel(level, request.preferences.targetLevel);
  for (const mob of dataset.mobReputation) {
    if (!mob.outdoor || mob.minLevel == null || mob.minLevel > target ||
        !(mob.spawnPoints ?? mob.locations).some(loc => loc.zone && !request.preferences.excludedZones.includes(loc.zone))) continue;
    const turnsGray = mob.minLevel > grayMobLevel(level) && mob.minLevel <= grayMobLevel(target);
    for (const award of mob.awards) {
      if (award.amount <= 0 || (award.side && award.side !== side && award.side !== side?.[0])) continue;
      if (selected.has(award.faction) && (award.maxRank < 7 || turnsGray)) possible.add(award.faction);
      for (const effect of award.spillover ?? []) {
        if (effect.rate > 0 && selected.has(effect.faction) &&
            (effect.maxRank < 7 || (!effect.continuesAfterCap && award.maxRank < 7) || turnsGray)) possible.add(effect.faction);
      }
      if (award.teamParent && turnsGray && selected.has(award.teamParent)) possible.add(award.teamParent);
    }
  }
  return possible;
}

export function planRoute(dataset: Dataset, request: PlanRequest, options: PlanOptions = {}): Promise<Guide> {
  return createRoutePlanner(dataset, request)(options);
}

async function generateRoute(dataset: Dataset, index: PlannerQuestIndex, flights: FlightRoutes, request: PlanRequest, character: CharacterProfile & Pick<Location, "z">, options: PlanOptions): Promise<Guide> {
  // A goal the character's race can never make progress on would only produce a dead
  // end in the reputation phase, so drop it before planning.
  const reputationGoals = filterExclusiveGoals(
    (request.preferences.reputationGoals ?? []).filter((goal) => {
      const faction = dataset.factionById.get(goal.factionId);
      return !faction || factionAvailable(faction, request.character.race);
    }),
    dataset.factionById,
  );
  // Quests the player is already carrying. The route should not send them back to the
  // giver, and a quest whose objectives are all ticked only needs the turn-in.
  const inLog = new Set<number>();
  const ready = new Set<number>();
  const openingStock = openingBagItems(character, dataset);
  const importedDeadlines = new Map<number, number>();
  const unmeasuredTimers = new Set<number>();
  const captured = Date.parse(character.updatedAt ?? "");
  const now = options.replay?.evaluatedAt ?? options.evaluatedAt ?? Date.now();
  const snapshotAge = Number.isFinite(captured) ? Math.max(0, (now - captured) / 1000) : 0;
  for (const entry of request.character.questLog ?? []) {
    if (entry.failed) continue;
    const id = carriedQuestId(dataset, entry, character);
    const timer = importedQuestTimer(entry, id ? dataset.questById.get(id) : undefined, captured, now);
    if (timer) {
      // An unidentified quest still occupies the timed slot.
      importedDeadlines.set(id ?? 0, Math.max(timer.remaining, importedDeadlines.get(id ?? 0) ?? 0));
      if (!timer.measured && id) unmeasuredTimers.add(id);
    }
    if (!id) continue;
    inLog.add(id);
    const quest = dataset.questById.get(id);
    if (quest?.starterEncounter && quest.sourceItem && character.bagItems == null &&
        !entry.objectives?.length && entry.readyForTurnIn !== false) {
      // The wristguards start the quest and stay in the bag for delivery.
      // A legacy log-only profile can establish possession on acceptance.
      openingStock.set(quest.sourceItem, Math.max(1, openingStock.get(quest.sourceItem) ?? 0));
    }
    // Older exports may lack a readiness flag. A complete bag snapshot can
    // still establish an item-only hand-in, including its separate parcel.
    const paid = entry.readyForTurnIn == null && character.bagItems != null && quest &&
      !quest.routeRestriction && !quest.unresolvedRequirements?.length && !quest.liveTurnIn &&
      quest.objectives.length > 0 && quest.objectives.every(o => o.type === "item" && o.target != null) &&
      (!quest.requiredParcel || openingStock.has(quest.requiredParcel)) && !missingQuestItems(quest.objectives, openingStock).length;
    const missingStarter = quest?.starterEncounter && quest.sourceItem && character.bagItems != null && !openingStock.has(quest.sourceItem);
    if (!missingStarter && !quest?.turnInHelpers?.length && (questLogReady(entry, quest) || paid)) {
      ready.add(id);
    }
  }
  const pickups = questPickupSettings(request.preferences, options.replay);
  if (!options.replay) request = { ...request, preferences: { ...request.preferences, ...pickups } };
  let state: PlannerState = {
    farmPace: request.preferences.allowGroupQuests ? undefined : soloFarmPace(dataset, character),
    evaluatedAt: now,
    lockQuestOrder: options.replay?.lockQuestOrder,
    ...pickups,
    dataset,
    index,
    flights,
    initialFlights: flights,
    request,
    prefs: {
      ...request.preferences,
      dungeons: request.preferences.dungeons ?? [],
      mandatoryDungeons: request.preferences.mandatoryDungeons ?? [],
      reputationGoals,
    },
    character: { ...character },
    level: clampLevel(request.character.level),
    xp: Math.max(0, request.character.xp || 0),
    minutes: 0,
    position: {
      departureSpell: character === request.character ? characterDepartureSpell(dataset, character) : undefined,
      openingTaxi: flights.taxiMenu ? true : undefined,
      zone: character.zone ?? startZone(dataset, character),
      x: character.x ?? (dataset.terrain ? undefined : 50),
      y: character.y ?? (dataset.terrain ? undefined : 50),
      ...(character.z != null && { z: character.z }),
      estimated: !dataset.terrain && (character.x == null || character.y == null),
    },
    done: new Set(index.completedAtStart),
    inLog,
    importedDeadlines, unmeasuredTimers,
    initialHearthReadyMinutes: Math.max(0, (character.hearthCooldownSeconds ?? 0) - snapshotAge) / 60,
    bagSpace: new BagSpace(dataset, character),
    bagItems: openingStock,
    wornExchangeItems: new Set(character.equippedGear),
    merchantsFavor: character.merchantsFavor ?? 0,
    moneyCopper: character.moneyCopper ?? 0,
    spentOnFlights: 0,
    unidentifiedLogEntries: Math.max(0, (character.questLog?.length ?? 0) - inLog.size),
    ready,
    pendingTurnIns: new Set(),
    deferredQuests: new Set(),
    xpCounted: new Set(),
    dungeonRunsDone: new Set(),
    questWings: new Map(),
    steps: [],
    stepId: 0,
    breakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 },
    levelCurve: [],
    questCount: 0,
    classQuests: 0,
    dungeonRuns: 0,
    xpTotal: 0,
    maxEarnableXp: remainingXpToCap(dataset.meta, character.level, character.xp),
    reputation: startingReputation(dataset, request.character),
    knownSpells: openingSpells(dataset, character, index.completedAtStart),
    reputationHistory: undefined,
    repSources: new Map(dataset.repeatables.filter(r => !r.carriedAlternative && !r.questCircuit).map(r => [r.id, r])),
    repTurnIns: new Map(),
    repFactions: new Set(reputationGoals.map((goal) => goal.factionId)),
    repTargets: new Map(reputationGoals.map((goal) => [goal.factionId, goal.target])),
    compareZoneVisits: options.replay?.compareZoneVisits ?? options.compareZoneVisits,
    lockedRegion: regionOf(character.zone ?? startZone(dataset, character)),
    visitedRegions: new Set(),
    cancelled: false,
    onProgress: options.onProgress,
    signal: options.signal,
    lastYield: 0,
    rng: options.variation ? mulberry32(options.variation.seed) : undefined,
    jitter: options.variation?.jitter ?? 0.3,
    explore: options.variation?.explore ?? 0.08,
  };

  const target = routeTargetLevel(state.level, request.preferences.targetLevel);
  refreshMaterialReadiness(state);
  state.prefs.targetLevel = target;
  for (const id of inLog) {
    const quest = dataset.questById.get(id);
    if (quest && !index.dungeonFor(quest) && !canWorkQuest(state, quest) &&
      canWorkQuest(state, quest, target, outdoorCombat(state), undefined, true)) {
      state.deferredQuests.add(id);
    }
  }
  state.levelCurve.push({ level: state.level, minutes: 0, xp: state.xp });

  state.onProgress?.({
    phase: "filter",
    progress: 0.04,
    message: `Preparing ${dataset.meta.counts.quests.toLocaleString()} quests for ${raceInfo(dataset, state.character.race)?.name ?? "your"} ${classInfo(dataset, state.character.class)?.name ?? "character"}…`,
    questsScanned: 0,
    candidates: 0,
    steps: 0,
    level: state.level,
    minutes: 0,
  });

  const { trace, repair } = options;
  let iterations = 0;
  if (repair) {
    const hearthReady = state.initialHearthReadyMinutes;
    state = forkPlannerState(repair.checkpoint.state);
    state.evaluatedAt = now;
    state.initialHearthReadyMinutes = hearthReady;
    state.importedDeadlines = importedDeadlines;
    // The incumbent may have used a different RNG, callback or cancellation signal.
    state.rng = undefined;
    state.onProgress = options.onProgress;
    state.signal = options.signal;
    iterations = repair.checkpoint.at;
  }
  state.delayedQuestIds = options.delayedQuestIds;
  // A kill batch stops at a level-up. Reassess the same reward at the new
  // level while charging its available headroom only once at each level.
  const examinedBeforeAction = new Map<string, number>();
  // Each replay has its own budget of late farming that can be moved earlier.
  const nearby = options.nearbyFarm && { ...options.nearbyFarm, budgets: options.nearbyFarm.budgets.map(budget => ({ ...budget })) };
  while (state.level < target && state.steps.length < MAX_STEPS &&
    (!options.replay || iterations < options.replay.actions.length)) {
    throwIfAborted(state);
    if (state.prefs.routineClassTraining && !trainingInterruptsQuest(state)) addClassTraining(state, true);
    const at = iterations;
    if (trace) checkpointRoute(trace, at, state);
    if (nearby && tryNearbyFarm(state, nearby)) {
      nearby.onUsed();
      if (nearby.fraction < 1) nearby.budgets.length = 0;
      continue;
    }
    iterations += 1;
    const locked = state.lockedRegion ? state.dataset.zoneById.get(state.lockedRegion) : undefined;
    if (locked && state.level > locked.levelMax + 4) {
      state.visitedRegions.add(state.lockedRegion!);
      state.lockedRegion = null;
    }
    const allCandidates = buildCandidates(state);
    // Work through one region before jumping across the world. This is what
    // makes the route readable: a sequence of stays instead of a zig-zag.
    const inLockedRegion = state.lockedRegion
      ? allCandidates.filter((c) => {
          if (c.kind === "quest" && c.quest) return regionOf(c.quest.zone) === state.lockedRegion;
          if (c.kind === "pickup" || c.kind === "turnin") return regionOf(c.start?.zone) === state.lockedRegion;
          return false;
        })
      : [];
    const dungeonCandidates = allCandidates.filter((c) => c.kind === "dungeon");
    const expiring = allCandidates.filter(c => c.quest?.timeLimit && state.inLog.has(c.quest.id) &&
      (c.kind === "quest" || c.kind === "turnin"));
    const candidates = expiring.length ? expiring :
      inLockedRegion.length && !state.compareZoneVisits ? [...inLockedRegion, ...dungeonCandidates] : allCandidates;
    if (!inLockedRegion.length && state.lockedRegion) {
      state.visitedRegions.add(state.lockedRegion);
      state.lockedRegion = null;
    }
    candidates.sort((a, b) => b.score - a.score);
    let best = candidates[0];
    if (best?.score !== Infinity && state.rng && state.explore && candidates.length > 1 && state.rng() < state.explore) {
      // Take one of the near-best picks now and then, so a variation can explore a
      // different order instead of replaying the same greedy route.
      const window = Math.min(8, candidates.length);
      best = candidates[Math.floor(state.rng() * window)];
    }
    const forced = options.replay?.actions[at];
    if (forced) {
      best = requireReplayCandidate(state, forced, allCandidates, expiring.length ? expiring : candidates.filter(c => c.score === Infinity));
    }
    if (!best) break;
    if (options.batchLookahead) best = chooseQuestBatchCandidate(state, candidates, best, target, options.batchLookahead);
    const canChange = candidates.length > 1 && candidates[0].score !== Infinity;
    if (repair && at <= repair.at) {
      const original = repair.parent.actions[at];
      if (at < repair.at) {
        const replay = candidates.find(candidate => actionKey(candidate) === original);
        if (replay && (candidates[0].score !== Infinity || replay.score === Infinity)) best = replay;
      } else if (canChange) {
        const alternatives = candidates.slice(0, 6).filter(candidate => actionKey(candidate) !== original);
        if (alternatives.length) best = alternatives[repair.rank % alternatives.length];
      }
    }
    if (trace) {
      trace.actions.push(actionKey(best));
      if (canChange) trace.branches.push(at);
    }
    const exactStops = options.exactDungeonStops ?? !dataset.inns.length;
    const levelBeforeAction = state.level;
    const first = state.stepId + 1;
    const from = state.steps.length;
    if (options.levelingDeficits && examinedBeforeAction.get(actionKey(best)) !== levelBeforeAction) {
      const after = forkPlannerState(state);
      executeCandidate(after, best, exactStops);
      if (preserveExpiringReputation(state, after.reputation, options.levelingDeficits, after.level)) {
        // A farm may change level, location, standings or quest eligibility.
        // Rebuild the legal choices before committing the planned action.
        options.onLevelingGrind?.(at);
        examinedBeforeAction.set(actionKey(best), levelBeforeAction);
        iterations--;
        continue;
      }
      state = after;
    } else {
      executeCandidate(state, best, exactStops);
    }
    examinedBeforeAction.clear();
    const affected = new Set<number>();
    for (let i = from; i < state.steps.length; i++) for (const id of stepQuestIds(state.steps[i])) affected.add(id);
    const questIds = [...affected].sort((a, b) => a - b);
    if (forced && (forced.questIds.length !== questIds.length || forced.questIds.some((id, i) => id !== questIds[i]))) {
      throw new Error(`The linked quests for ${best.quest?.name ?? best.dungeon?.name ?? best.kind} changed.`);
    }
    state.replayTail = { previous: state.replayTail, action: { key: actionKey(best), first, last: state.stepId, questIds } };

    const progressEvery = options.background ? 400 : 6;
    if (iterations % progressEvery === 0) {
      const levelProgress = Math.max(0, Math.min(1, (state.level - request.character.level + state.xp / Math.max(1, xpForLevel(dataset.meta, state.level))) / Math.max(1, target - request.character.level)));
      state.onProgress?.({
        phase: "route",
        progress: 0.08 + levelProgress * 0.86,
        message: `Following the route · level ${state.level} · ${state.steps.length} steps`,
        questsScanned: dataset.meta.counts.quests,
        candidates: candidates.length,
        steps: state.steps.length,
        level: state.level,
        minutes: state.minutes,
        partialSteps: state.steps.slice(-40),
      });
      // A worker has no UI to keep responsive, so it should keep the core busy.
      if (!options.background) await yieldToBrowser();
    }
  }

  if (options.replay && iterations !== options.replay.actions.length) {
    throw new Error("The edited route would stop leveling before the remaining planned work.");
  }
  if (state.level >= target) {
    finishDeferredDungeons(state, options.exactDungeonStops ?? !dataset.inns.length, options.levelingDeficits);
    finishDeferredQuests(state, options.levelingDeficits);
  }
  flushPendingTurnIns(state, options.levelingDeficits);
  return finishGuide(state, options);
}

function finishGuide(state: PlannerState, options: PlanOptions): Guide {
  const { request, dataset } = state;
  const target = state.prefs.targetLevel;
  options.onLevelingComplete?.(state);
  const originalOrder = state.level >= target && state.repTargets.size ? forkPlannerState(state) : null;
  const exactDungeonStops = options.exactDungeonStops ?? !dataset.inns.length;
  const reordered = addReputationPhase(state, true, options.reputationSeed, options.preserveDeficits, exactDungeonStops);
  let failure = finishTravel(state);
  if (originalOrder && reordered) {
    const alternative = forkPlannerState(originalOrder);
    addReputationPhase(alternative, false, options.reputationSeed, options.preserveDeficits, exactDungeonStops);
    const rejected = finishTravel(alternative);
    const required = state.prefs.mandatoryDungeons;
    const compare = () => compareRouteScores(routeScore(summarize(alternative), alternative.steps, required, state.character, state.prefs),
      routeScore(summarize(state), state.steps, required, state.character, state.prefs));
    if (!rejected && (failure || (compare() ?? -1) >= 0)) {
      state = alternative;
      failure = undefined;
    }
  }
  if (failure && originalOrder) {
    state = originalOrder;
    failure = finishTravel(state);
  }
  if (failure) throw new InvalidRouteError(`Quest Relay rejected an invalid route. ${failure}`);
  const earlyQuestPickups = !options.replay || options.replay.earlyQuestPickups === true;
  if (earlyQuestPickups) {
    // Replaying older guides must retain their original same-giver pickup order.
    const localLimit = options.replay && options.replay.preferences.questBatchSize == null ? QUEST_LOG_CAPACITY : state.questBatchSize;
    const steps = advanceLocalPickups(dataset, state.character, state.index, state.steps, localLimit);
    if (steps !== state.steps && !validateRoute(dataset, state.character, state.index, steps, state.importedDeadlines, state.evaluatedAt)) {
      state.steps = steps;
    }
  }
  addHammerfallReminder(state.dataset, state.steps);
  addArrivalRidingDirections(state.dataset, state.steps);
  const summary = summarize(state);
  // Early inserted reputation farms are decisions outside the ordinary leveling
  // loop. Only offer editing for recipes whose full decision stream is available.
  let replayRecipe: RouteReplayRecipe | undefined;
  if (state.replayTail && !options.nearbyFarm && !options.levelingDeficits && !options.delayedQuestIds) {
    const actions: RouteReplayAction[] = [];
    for (let node: PlannerState["replayTail"] = state.replayTail; node; node = node.previous) actions.push(node.action);
    replayRecipe = { version: 1, dataVersion: dataset.meta.dataVersion, dataBuiltAt: dataset.meta.builtAt,
      terrain: Boolean(dataset.terrain), evaluatedAt: state.evaluatedAt, preferences: request.preferences,
      ...(state.compareZoneVisits && {compareZoneVisits: true}),
      ...(earlyQuestPickups && { earlyQuestPickups: true }),
      questBatchSize: state.questBatchSize,
      startingFlightPoint: request.startingFlightPoint, exactDungeonStops, reputationSeed: options.reputationSeed,
      preserveDeficits: options.preserveDeficits && [...options.preserveDeficits], actions: actions.reverse(), lockQuestOrder: state.lockQuestOrder };
  }
  throwIfAborted(state);
  state.onProgress?.({
    phase: "finish",
    progress: 0.96,
    message: "Writing the guide and its summary…",
    questsScanned: dataset.meta.counts.quests,
    candidates: 0,
    steps: state.steps.length,
    level: state.level,
    minutes: state.minutes,
    partialSteps: state.steps,
  });

  const questStartBy = timedRouteStartBy(dataset, request.character, state.steps, state.evaluatedAt);
  const sailingDeadline = state.passengerStartBy !== undefined && state.passengerStartBy < (questStartBy ?? Infinity);
  const guide: Guide = {
    format: "questrelay",
    version: 1,
    id: makeId(),
    name: request.name?.trim() || defaultName(dataset, request.character, target),
    createdAt: new Date().toISOString(),
    timedStartBy: sailingDeadline ? state.passengerStartBy : questStartBy,
    ...(sailingDeadline && { timedStartReason: "sailing" as const }),
    ...(replayRecipe && { replayRecipe }),
    edition: "forever",
    character: cloneCharacter(request.character),
    ...(request.startPosition && { startPosition: { ...request.startPosition } }),
    preferences: { ...state.prefs, targetLevel: target },
    steps: state.steps,
    summary,
  };

  state.onProgress?.({
    phase: "done",
    progress: 1,
    message: "Your guide is ready.",
    questsScanned: dataset.meta.counts.quests,
    candidates: 0,
    steps: state.steps.length,
    level: state.level,
    minutes: state.minutes,
    partialSteps: state.steps,
  });
  return guide;
}

export interface RouteScore {
  reached: boolean;
  minutes: number;
  level: number;
  quests: number;
  steps: number;
  totalXp: number;
  /** Mandatory dungeons the route did not run. */
  missingMandatory: number;
  /** Legs where the player has to arrange travel outside the mapped network. */
  manualTransfers?: number;
  /** Remaining points for each selected standing, capped at zero once reached. */
  reputationDeficits: Record<number, number>;
  trainingDeficits?: Record<number, number>;
  /** Shortfalls larger than the projected deficit if auction purchases are unavailable. */
  auctionDeficits?: Record<number, number>;
}

export function scoreRoute(guide: Guide, mandatoryDungeons = guide.preferences.mandatoryDungeons ?? []): RouteScore {
  return routeScore(guide.summary, guide.steps, mandatoryDungeons, guide.character, guide.preferences);
}

export function missingRequiredDungeons(steps: GuideStep[], required: number[]): number[] {
  if (!required.length) return [];
  const run = new Set(steps.filter(step => step.kind === "dungeon").map(step => step.dungeonId));
  return required.filter(id => !run.has(id));
}

function routeScore(summary: GuideSummary, steps: GuideStep[], mandatoryDungeons: number[], character: CharacterProfile, preferences: PlanPreferences): RouteScore {
  const training = trainingCoverage(preferences, character, steps);
  const deficits: Record<number, number> = {};
  let auctionDeficits: Record<number, number> | undefined;
  const goals = summary.reputations ?? [];
  const legacy = goals.some(g => g.auctionIndependentFloor == null) ? sourcesBeforeAuction(steps) : undefined;
  for (const goal of goals) {
    const id = goal.factionId;
    deficits[id] = Math.max(0, goal.targetPoints - goal.earned);
    const opening = character?.reputations?.find(r => r.id === id)?.value ?? goal.startingPoints;
    // A legacy mixed ledger can hide losses, even for a standing met at sync.
    const floor = supportedAuctionPoints(goal, opening, legacy) ?? (legacy ? CLASSIC_RANK_START[0] : undefined);
    if (floor == null) continue;
    const shortfall = Math.max(0, goal.targetPoints - floor);
    if (shortfall > deficits[id]) (auctionDeficits ??= {})[id] = shortfall;
  }
  return {
    reached: summary.reachedLevel >= summary.targetLevel,
    minutes: summary.estimatedMinutes,
    level: summary.reachedLevel,
    totalXp: summary.totalXp,
    quests: summary.questCount,
    steps: summary.stepCount,
    missingMandatory: missingRequiredDungeons(steps, mandatoryDungeons).length,
    manualTransfers: steps.filter(s => s.manualTransfer).length,
    reputationDeficits: deficits,
    ...(training.length && {trainingDeficits: Object.fromEntries(training.map(row => [row.id, row.target - row.planned]))}),
    ...(auctionDeficits && { auctionDeficits }),
  };
}

/** Positive means an improvement. A trade between two faction goals has no
 * ordering: a worker must let the main thread compare it to the user's best. */
export function compareRouteScores(candidate: RouteScore, best: RouteScore): number | null {
  if (candidate.reached !== best.reached) return candidate.reached ? 1 : -1;
  if (candidate.missingMandatory !== best.missingMandatory) return best.missingMandatory - candidate.missingMandatory;
  if (!candidate.reached && candidate.level !== best.level) return candidate.level - best.level;
  const goalProgress = compareGoalProgress(candidate, best);
  if (goalProgress === null) return null;
  if (goalProgress !== 0) return goalProgress;
  if (!candidate.reached && candidate.totalXp !== best.totalXp) return candidate.totalXp - best.totalXp;
  if ((candidate.manualTransfers ?? 0) !== (best.manualTransfers ?? 0)) return (best.manualTransfers ?? 0) - (candidate.manualTransfers ?? 0);
  if (Math.abs(candidate.minutes - best.minutes) > 1e-8) return best.minutes - candidate.minutes;
  return candidate.quests - best.quests;
}

function compareGoalProgress(candidate: RouteScore, best: RouteScore): number | null {
  const progress = compareReputationProgress(candidate, best);
  if (progress === null) return null;
  let goalProgress = progress;
  const training = candidate.trainingDeficits ?? {};
  const prior = best.trainingDeficits ?? {};
  for (const id of new Set([...Object.keys(training), ...Object.keys(prior)])) {
    if (!(Number(id) in training) || !(Number(id) in prior)) return null;
    const direction = Math.sign(prior[Number(id)] - training[Number(id)]);
    if (goalProgress && direction && direction !== goalProgress) return null;
    if (direction) goalProgress = direction;
  }
  return goalProgress;
}

/** Both projected and independently supported progress must be non-regressive for each goal. */
function compareReputationProgress(candidate: RouteScore, best: RouteScore): number | null {
  let progress = 0;
  const factions = Object.keys(best.reputationDeficits);
  if (factions.length !== Object.keys(candidate.reputationDeficits).length) return null;
  for (const key of factions) {
    const id = Number(key);
    if (!Object.hasOwn(candidate.reputationDeficits, id)) return null;
    const planned = Math.sign(best.reputationDeficits[id] - candidate.reputationDeficits[id]);
    const supported = Math.sign((best.auctionDeficits?.[id] ?? best.reputationDeficits[id]) -
      (candidate.auctionDeficits?.[id] ?? candidate.reputationDeficits[id]));
    for (const direction of [planned, supported]) {
      if (!direction) continue;
      if (progress && direction !== progress) return null;
      progress = direction;
    }
  }
  return progress;
}

export function betterRoute(candidate: RouteScore, best: RouteScore): boolean {
  return (compareRouteScores(candidate, best) ?? 0) > 0;
}

/** One search lane keeps its incumbent and one unfinished candidate. Checkpoints
 * stay local to the lane and never enter the guide or its worker messages. */
export class RouteSearch {
  private trial = 0;
  private readonly randomSplit: () => number;
  private current?: RouteTrace;
  private best?: { score: RouteScore; trace: RouteTrace; timedStartBy?: number };

  constructor(private seed: number, private readonly lane = 0) {
    this.randomSplit = mulberry32(seed ^ 0x51e75a1);
  }

  private record(options: PlanOptions): PlanOptions {
    const repair = options.repair;
    const at = repair?.checkpoint.at ?? 0;
    this.current = {
      actions: repair?.parent.actions.slice(0, at) ?? [],
      branches: repair?.parent.branches.filter(index => index < at) ?? [],
      checkpoints: repair?.parent.checkpoints.filter(point => point.at < at) ?? [],
      stride: repair?.parent.stride ?? 8,
      reputationSeed: options.reputationSeed,
      exactDungeonStops: options.exactDungeonStops,
      compareZoneVisits: options.compareZoneVisits,
    };
    return { ...options, trace: this.current };
  }

  initial(): PlanOptions {
    return this.record({});
  }

  next(): PlanOptions {
    const trial = this.trial++;
    // Only the first lane builds the deterministic alternatives. On a single
    // core it still tries both, immediately after reporting the greedy route.
    if (this.lane === 0 && trial === 0) return this.record({ batchLookahead: "late", reputationSeed: 0 });
    if (this.lane === 0 && trial === 1) return this.record({ batchLookahead: "full", reputationSeed: 1, exactDungeonStops: true, compareZoneVisits: true });

    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const seed = this.seed || 1;
    const cycle = this.lane === 0 ? trial - 2 : trial;
    const parent = this.best && !routeTimerExpired(this.best) ? this.best.trace : undefined;
    if (parent && !parent.actions.length) return this.record({ reputationSeed: seed });
    // An early farm can leave only one shared decision. Use more independent
    // restarts when there are too few distinct positions to repair.
    const slot = cycle % 4;
    const repairSlots = (parent?.branches.length ?? 0) < 4 ? 1 : 3;
    const opening = parent?.checkpoints[0]?.state;
    const phasedPrefix = opening?.flights.hasPassengerPhaseAt(opening.evaluatedAt / 1000);
    if (parent?.branches.length && !phasedPrefix && slot > 0 && slot <= repairSlots) {
      const at = parent.branches[Math.floor(this.randomSplit() * parent.branches.length)];
      const checkpoint = parent.checkpoints.filter(point => point.at <= at).at(-1)!;
      const rank = Math.floor(this.randomSplit() * 5);
      return this.record({
        repair: { parent, checkpoint, at, rank },
        reputationSeed: cycle % 4 === 3 ? seed : parent.reputationSeed,
        exactDungeonStops: parent.exactDungeonStops,
        compareZoneVisits: parent.compareZoneVisits,
      });
    }
    return this.record({
      variation: { seed, jitter: 0.35, explore: 0.1 },
      reputationSeed: cycle % 8 === 0 ? undefined : seed,
      exactDungeonStops: cycle % 8 === 0 ? undefined : true,
      compareZoneVisits: (cycle + this.lane) % 2 === 1,
    });
  }

  observe(score: RouteScore, timedStartBy?: number): number | null {
    const comparison = routeTimerExpired({ timedStartBy }) ? -1 :
      this.best && !routeTimerExpired(this.best) ? compareRouteScores(score, this.best.score) : 1;
    if (this.current && comparison !== null && comparison > 0) this.best = { score, trace: this.current, timedStartBy };
    this.current = undefined;
    return comparison;
  }
}

export interface OptimizeOptions {
  signal?: AbortSignal;
  onProgress?: (p: PlanProgress) => void;
  /** Called whenever a better route is found (and once with the first one). */
  onRoute?: (guide: Guide, score: RouteScore, runs: number) => void;
  /** Number of completed routes, including the first greedy route. */
  onRuns?: (runs: number) => void;
  /** Pause and resume the variation search without discarding the best route. */
  onControl?: (control: { pause: () => void; resume: () => void }) => void;
  /** Active search time for alternatives after the first route is available. */
  timeBudgetMs?: number;
  maxRuns?: number;
  startSeed?: number;
}

/**
 * Report the greedy guide first, then try batch lookahead, independent restarts
 * and repairs of the best guide until the caller stops the search.
 */
export async function optimizeRoute(
  dataset: Dataset,
  request: PlanRequest,
  options: OptimizeOptions = {},
): Promise<{ guide: Guide; score: RouteScore; runs: number }> {
  const budget = options.timeBudgetMs ?? 90_000;
  const maxRuns = options.maxRuns ?? 10_000;

  const generate = createRoutePlanner(dataset, request);
  const search = new RouteSearch(options.startSeed ?? 1);
  const base = await generate({ ...search.initial(), onProgress: options.onProgress, signal: options.signal });
  const started = Date.now();
  const mandatoryDungeons = base.preferences.mandatoryDungeons ?? [];
  let best = base;
  let bestScore = scoreRoute(base, mandatoryDungeons);
  search.observe(bestScore, base.timedStartBy);
  let runs = 1;
  options.onRoute?.(base, bestScore, runs);
  options.onRuns?.(runs);

  let paused = false;
  let pausedAt = 0;
  let pausedFor = 0;
  const pause = () => {
    if (paused) return;
    paused = true;
    pausedAt = Date.now();
  };
  const resume = () => {
    if (!paused) return;
    pausedFor += Date.now() - pausedAt;
    paused = false;
  };
  options.onControl?.({ pause, resume });
  const activeElapsed = () => Date.now() - started - pausedFor - (paused ? Date.now() - pausedAt : 0);

  while (runs < maxRuns) {
    while (paused && !options.signal?.aborted) await new Promise((resolve) => setTimeout(resolve, 100));
    if (options.signal?.aborted || activeElapsed() >= budget) break;
    let guide: Guide;
    try {
      guide = await generate({
        signal: options.signal,
        ...search.next(),
      });
    } catch (error) {
      if ((error as Error)?.name === "AbortError") break;
      throw error;
    }
    runs += 1;
    const score = scoreRoute(guide, mandatoryDungeons);
    if ((search.observe(score, guide.timedStartBy) ?? 0) > 0) {
      best = guide;
      bestScore = score;
      options.onRoute?.(guide, bestScore, runs);
    }
    options.onRuns?.(runs);
    await yieldToBrowser();
  }

  if (routeTimerExpired(best)) {
    best = await generate({ signal: options.signal });
    bestScore = scoreRoute(best, mandatoryDungeons);
    options.onRoute?.(best, bestScore, ++runs);
    options.onRuns?.(runs);
  }
  return { guide: best, score: bestScore, runs };
}

function clampLevel(level: number): number {
  return Math.max(1, Math.min(60, Math.round(level || 1)));
}

function startZone(dataset: Dataset, character: CharacterProfile): number {
  return dataset.meta.startZones[String(character.race)] ?? dataset.zones[0]?.id ?? 0;
}

/** Route from the outdoor entrance while retaining the reported instance in the saved guide. */
function characterAtOutdoorStart(dataset: Dataset, character: CharacterProfile): CharacterProfile & Pick<Location, "z"> {
  if (character.zone != null && dataset.zoneById.has(character.zone)) return character;
  const byArea = character.zone != null ? dungeonForArea(dataset, character.zone) : undefined;
  const name = typeof character.zoneName === "string" ? character.zoneName.trim().toLowerCase() : undefined;
  const dungeons = byArea
    ? dataset.dungeons.filter(dungeon => dungeon.id === byArea.id || dungeonContainsArea(byArea, dungeon.id))
    : dataset.dungeons.filter(dungeon => name && (dungeon.name.toLowerCase() === name ||
      dungeon.aliases?.some(alias => alias.toLowerCase() === name)));
  if (dungeons.some(dungeon => dungeon.id === 2257)) {
    // The tram has no single outdoor entrance. Resolve only the reported platform.
    const terminal = character.tramPlatform === 1537 ? dataset.flightById.get(-2175) :
      character.tramPlatform === 1519 ? dataset.flightById.get(-2173) : undefined;
    return terminal ? { ...character, zone: terminal.zone, zoneName: zoneName(dataset, terminal.zone), x: terminal.x, y: terminal.y } :
      { ...character, zone: 2257, x: undefined, y: undefined };
  }
  const observed = observedInstanceDoor(dataset, character);
  if (observed) return { ...character, ...observed.landing, zoneName: zoneName(dataset, observed.landing.zone) };
  const entrance = dungeons[0]?.entrance;
  if (entrance?.zone == null || !dataset.zoneById.has(entrance.zone)) return character;
  if (dungeons.some(dungeon => dungeon.entrance.zone !== entrance.zone)) return character;
  // Several wings can report the same name. Use their common zone when the exit is ambiguous.
  const exact = dungeons.every(dungeon => !dungeon.multipleExitPoints &&
    dungeon.entrance.x === entrance.x && dungeon.entrance.y === entrance.y);
  return {
    ...character,
    zone: entrance.zone,
    zoneName: zoneName(dataset, entrance.zone),
    x: exact ? entrance.x ?? undefined : undefined,
    y: exact ? entrance.y ?? undefined : undefined,
  };
}

function throwIfAborted(state: PlannerState): void {
  if (state.signal?.aborted) {
    const error = new Error("Guide generation cancelled");
    error.name = "AbortError";
    throw error;
  }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function addStep(state: PlannerState, step: Omit<GuideStep, "id" | "zoneName" | "level" | "time"> & { level?: number; time?: number }): GuideStep {
  if (step.manualTransfer) state.elapsedTimeUnknown = true;
  // Using an item from the bag can be the first action without moving at all.
  // Replace the point so other candidate routes retain their opening snapshot.
  if (state.position.departureSpell || state.position.openingTaxi)
    state.position = { ...state.position, departureSpell: undefined, openingTaxi: undefined };
  const interaction = step.questId && (step.kind === "turnin" || step.kind === "accept") ? state.dataset.questById.get(step.questId) : undefined;
  if (interaction && step.kind === "turnin" && interaction.end?.actionTitle)
    step = { ...step, title: interaction.end.actionTitle };
  if (interaction && step.kind === "accept" && step.sourceItem && carriedStarter(state, interaction) === step.sourceItem) {
    const at = walkOrigin(state.position);
    step = { ...step, zone: state.position.zone ?? step.zone, x: at?.x, y: at?.y, z: at?.z };
  }
  if (interaction && state.wornExchangeItems.size) {
    const starter = step.sourceItem;
    const pieces = step.kind === "turnin" ? wornTurnInItems(state, interaction) :
      starter && state.wornExchangeItems.has(starter) && !state.bagItems.has(starter) ? [starter] : [];
    if (pieces.length) {
      const remaining = new Set(state.wornExchangeItems);
      for (const id of pieces) {
        const bagTarget = (state.bagItems.get(id) ?? 0) + 1;
        addStep(state, { kind: "use", title: `Unequip ${state.dataset.items[id]?.name ?? interaction.name}`,
          detail: "Make room in your bags and move the equipped item there for this quest.",
          zone: step.zone, x: step.x, y: step.y, questId: interaction.id, questName: interaction.name, shoppingItem: { id, bagTarget } });
        remaining.delete(id);
        state.bagItems.set(id, bagTarget);
      }
      state.wornExchangeItems = remaining;
    }
  }
  const full: GuideStep = {
    id: `s${++state.stepId}`,
    zoneName: zoneName(state.dataset, step.zone),
    level: step.level ?? state.level,
    time: step.time ?? state.minutes,
    ...step,
  };
  if (full.xp) full.xp = Math.min(full.xp, state.maxEarnableXp - state.xpTotal) || undefined;
  const at = state.position;
  if ((full.kind === "transport" || full.kind === "fly") && full.arrival) {
    full.arrival = { ...full.arrival, mapID: state.dataset.zoneById.get(full.arrival.zone)?.map?.id };
  }
  if (step.questId && (step.kind === "turnin" || step.deliveryCount != null)) {
    full.handInCopper = state.dataset.questById.get(step.questId)?.rewardMoney;
    if (step.kind === "turnin" && full.handInCopper != null && full.handInCopper < 0)
      full.detail = [full.detail, `Pay ${formatMoney(-full.handInCopper)}`].filter(Boolean).join(" · ");
  }
  if (at.z != null && at.zone === step.zone && at.x === step.x && at.y === step.y) full.z = at.z;
  if (state.pendingWalkMinutes) {
    full.travelMinutes = state.pendingWalkMinutes;
    full.walkFrom = state.pendingWalkFrom;
    if (state.pendingRide) full.rideApproach = true;
    if (state.pendingTravelSpell) full.travelSpell = state.pendingTravelSpell;
    state.pendingTravelSpell = undefined;
    state.pendingRide = undefined;
    state.pendingWalkFrom = undefined;
    state.pendingWalkMinutes = 0;
  }
  if (full.auctionPurchase) {
    // Each requested auction purchase needs at least one copper. This is a
    // feasibility bound, not a listing price; keep the actual cost unknown.
    if (state.character.moneyCopper != null) state.moneyCopper -= 1;
    full.detail = [full.detail, "Check live listings and prices"].filter(Boolean).join(" · ");
  }
  if (full.vendorCopper != null) {
    state.moneyCopper = Math.max(0, state.moneyCopper - full.vendorCopper);
    const faction = full.npcId != null ? state.dataset.npcs[full.npcId]?.reputationFaction : undefined;
    const pricing = full.vendorStanding != null && faction != null
      ? `${reputationStanding(full.vendorStanding).label} with ${state.dataset.factionById.get(faction)?.name ?? `Faction ${faction}`}`
      : "base price before vendor discounts";
    full.detail = [full.detail, `Budget ${formatMoney(full.vendorCopper)} (${pricing})`].filter(Boolean).join(" · ");
  }
  state.steps.push(full);
  if (step.objectiveIndex != null && step.questId) {
    for (const ref of step.objectiveRefs ?? [{ questId: step.questId, index: step.objectiveIndex }]) {
      const objective = state.dataset.questById.get(ref.questId)?.objectives.find(o => o.i === ref.index);
      if (!objective?.consumesActionItem) continue;
      const item = objective.actionItems?.find(id => state.bagItems.has(id));
      if (item != null) spendBagItem(state, item, 1);
    }
  }
  const accepted = step.kind === "accept" && step.questId ? state.dataset.questById.get(step.questId) : undefined;
  if (accepted && (accepted.itemOnAccept || step.sourceItem)) {
    if (step.sourceItem && step.npcId && !carriedStarter(state, accepted)) {
      const item = state.dataset.items[step.sourceItem];
      if (item?.vendorRequirements?.merchantsFavor && item.sources.some(s => s.type === "vendor" && s.id === step.npcId))
        state.merchantsFavor -= item.vendorRequirements.merchantsFavor;
    }
    applyPickupItems(state.bagItems, accepted, step.sourceItem, state.index.itemCosts.get(accepted.id));
    refreshMaterialReadiness(state);
  }
  if (step.kind === "accept" && step.xp) addXp(state, step.xp, "mobs");
  return full;
}

function addXp(state: PlannerState, amount: number, source: "quests" | "mobs" | "dungeons" | "exploration"): void {
  amount = Math.min(amount, state.maxEarnableXp - state.xpTotal);
  if (amount <= 0 || state.level >= 60) return;
  state.xp += amount;
  state.xpTotal += amount;
  state.breakdown[source] += amount;
  let guard = 0;
  const levelCap = state.repFactions.size ? 60 : state.prefs.targetLevel;
  while (state.level < levelCap && guard++ < 61) {
    const need = xpForLevel(state.dataset.meta, state.level);
    if (need <= 0 || state.xp < need) break;
    state.xp -= need;
    state.level += 1;
    if (state.farmPace) state.farmPace = soloFarmPace(state.dataset, state.character, state.level);
    state.levelCurve.push({ level: state.level, minutes: state.minutes, xp: state.xp, stepId: state.steps.at(-1)?.id });
  }
  if (state.level >= state.prefs.targetLevel) state.xp = Math.max(0, state.xp);
}

const stationRegions = new WeakMap<Dataset, Map<number, FlightPoint[]>>();

function localStations(dataset: Dataset, zone: number | null | undefined): FlightPoint[] {
  if (!zone) return [];
  // Cities such as Thunder Bluff are their own map, while their flight master lives in
  // the surrounding region (Mulgore). Fall back to the region so a city start still
  // boards a taxi instead of walking across the continent.
  const region = regionOf(zone) ?? zone;
  let byZone = stationRegions.get(dataset);
  if (!byZone) stationRegions.set(dataset, byZone = new Map());
  const cached = byZone.get(zone);
  if (cached) return cached;
  const local = dataset.flightByZone.get(zone) ?? dataset.flightByZone.get(region) ?? [];
  const regional = dataset.flightPoints.filter(s => regionOf(s.zone) === region && !local.includes(s) &&
    (s.id < 0 || local.some(p => p.id < 0)));
  const stops = regional.length ? [...local, ...regional] : local;
  byZone.set(zone, stops);
  return stops;
}

function shortFlightName(name: string): string {
  return name.split(",")[0].trim();
}

const HEARTH_COOLDOWN = 60;
const MAX_HEARTH_WAIT_MINUTES = 2;
const HEARTH_BIND_MINUTES = 1;
const HEARTH_USE_MINUTES = 0.5;

function isTravelKind(kind: GuideStep["kind"]): boolean {
  return kind === "travel" || kind === "fly" || kind === "transport" || kind === "hearth";
}

/** The taxi or boat step finishes at the station. Its final approach belongs to the next objective. */
function addArrivalRidingDirections(dataset: Dataset, steps: GuideStep[]): void {
  if (!dataset.groundMountBonus) return;
  for (let i = 1; i < steps.length; i++) {
    const transit = steps[i - 1], next = steps[i];
    if ((transit.kind !== "fly" && transit.kind !== "transport") || !transit.arrival || next.walkOnly || isTravelKind(next.kind)) continue;
    const destination = transit.journeyDestination;
    if (!located(destination) || next.zone !== destination.zone || next.x !== destination.x || next.y !== destination.y ||
      (next.z != null && destination.z != null && next.z !== destination.z)) continue;
    if (stationTravelMode(dataset, transit.arrival, destination)?.usesGroundMount) {
      steps[i] = { ...next, rideApproach: true, walkFrom: next.walkFrom ?? transit.arrival };
    }
  }
}

interface LocalQuestBlock {
  first: number;
  last: number;
  start: Location;
  end: Location;
  quest: Quest;
}

/** Drum Fel can offer Call to Arms on a visit that precedes Tallow's optional introduction. */
function addHammerfallReminder(dataset: Dataset, steps: GuideStep[]): void {
  const pickup = steps.findIndex(step => step.questId === 676 && step.kind === "accept");
  if (pickup <= 0) return;
  const drumFel = dataset.questById.get(677)?.start;
  if (!located(drumFel)) return;
  let contactIndex = -1;
  for (let i = 0; i < pickup; i++) {
    const step = steps[i];
    if (!step.npcId || (step.kind !== "turnin" && step.kind !== "accept")) continue;
    if (step.npcId === drumFel.id) {
      contactIndex = i;
      break;
    }
    if (contactIndex < 0 && located(step) && sameQuestCamp(dataset, step, drumFel)) contactIndex = i;
  }
  if (contactIndex < 0) return;
  const step = steps[contactIndex];
  const hint = "Turn in The Hammer May Fall before accepting Drum Fel's Call to Arms.";
  // Keep the reminder with the contact line that the in-game compass displays.
  const [contact, ...details] = (step.detail ?? "").split(" · ");
  steps[contactIndex] = { ...step, detail: [contact ? `${contact}. ${hint}` : hint, ...details].join(" · ") };
}

function trainingInterruptsQuest(state: PlannerState): boolean {
  if ((state.importedDeadlines.get(0) ?? 0) > state.minutes) return true;
  for (const id of state.inLog) {
    const q = state.dataset.questById.get(id);
    if ((state.importedDeadlines.get(id) ?? 0) > state.minutes || q?.timeLimit ||
        q?.objectives.some(o => o.followNpc || o.leadFollower)) return true;
  }
  const last = state.steps.at(-1);
  return !!(last?.kind === "turnin" && last.questId && state.dataset.children.get(last.questId)?.some(id =>
    state.dataset.questById.get(id)?.offeredAtTurnIn === last.questId && !state.done.has(id) && !state.inLog.has(id)));
}

/** Reviewed recipe exchanges have a fixed reward and take place at one NPC.
 * Evaluate the offer at the projected training skill without changing the imported character. */
function trainingExchange(state: PlannerState, id: number, item: number, profession: TrainingProfession,
  skill: number): RecipeExchange | undefined {
  const quest = state.dataset.questById.get(id);
  if (!quest?.requestItemsNpc || quest.end?.id !== quest.requestItemsNpc || quest.start?.id !== quest.end.id ||
      state.done.has(id) || !quest.rewardItems.some(r => r.id === item && !r.choice && r.count > 0)) return;
  const point = deliveryLocation(state, quest.end);
  if (!point) return;
  const projected = { ...state, character: { ...state.character,
    professions: [...state.character.professions.filter(p => p.id !== profession.id),
      { id: profession.id, name: profession.name, skill, max: profession.tiers.find(t => t.cap >= skill)!.cap }] } };
  const allowed = (q: Quest) => q.minLevel <= state.level && (q.maxLevel == null || q.maxLevel >= state.level) &&
    !state.prefs.excludedZones.includes(q.zone) && hasRace(q, state.character.race) && hasClass(q, state.character.class) &&
    !conflictsWithLog(projected, q) && pickupPrerequisitesMet(projected, q) && reputationQuestAllowed(projected, q);
  const quests: number[] = [];
  const instructions: string[] = [];
  if (!pickupPrerequisitesMet(projected, quest)) {
    const parents = [...new Set([...quest.preAll, ...quest.preAny])];
    const intro = parents.length === 1 ? state.dataset.questById.get(parents[0]) : undefined;
    if (!intro || intro.start?.id !== quest.end.id || intro.end?.id !== quest.end.id || intro.objectives.length || !allowed(intro)) return;
    instructions.push(`Complete ${intro.name} with ${quest.end.name} first.`);
    quests.push(intro.id);
    projected.done = new Set(state.done).add(intro.id);
  }
  if (!allowed(quest) || !quest.objectives.length ||
      quest.objectives.some(o => o.type !== "item" || !o.target || !o.name || o.amount <= 0)) return;
  const materials = quest.objectives.map(o => `${o.amount} ${o.name}`).join(", ");
  instructions.push(`Bring ${materials} to ${quest.end.name} and turn in ${quest.name} for the plans.`);
  return { contact: { ...point, id: quest.end.id, name: quest.end.name }, instructions: instructions.join(" "), quests: [...quests, id] };
}

function trainingRoute(state: PlannerState, nearby = false): TrainingRoute {
  const side = raceInfo(state.dataset, state.character.race)?.faction;
  return {
    get level() { return state.level; }, factionMask: side === "Horde" ? 2 : side === "Alliance" ? 1 : 0,
    knownSpells: state.knownSpells, bags: state.bagItems,
    recipeExchange: (id, item, profession, skill) => trainingExchange(state, id, item, profession, skill),
    dungeonEntrance: id => {
      const dungeon = state.index.dungeons.find(d => d.id === id);
      if (!dungeon || state.level < dungeon.levelMin - 1 || !located(dungeon.entrance) ||
          state.prefs.excludedZones.includes(id) || state.prefs.excludedZones.includes(dungeon.entrance.zone) ||
          !state.dataset.zoneById.has(dungeon.entrance.zone) ||
          !Number.isFinite(journeyMinutes(state, state.position, dungeon.entrance))) return;
      return dungeon.entrance;
    },
    minutesTo: p => {
      const faction = p.reputationFaction ?? (p.id && state.dataset.npcs[p.id]?.reputationFaction);
      if (faction && ((state.reputation.get(faction) ?? 0) < 0 || state.character.reputations?.some(r => r.id === faction && r.atWar))) return Infinity;
      if (!state.dataset.zoneById.has(p.zone) || state.prefs.excludedZones.includes(p.zone) ||
          (nearby && p.zone !== state.position.zone)) return Infinity;
      return journeyMinutes(state, state.position, p);
    },
    itemName: id => state.dataset.items[id]?.name,
    questNames: (ids, trainer) => ids.flatMap(id => {
      const q = state.dataset.questById.get(id);
      return q && hasRace(q, state.character.race) && hasClass(q, state.character.class) &&
        (!trainer || !q.start || q.start.id === trainer.id) ? [q.name] : [];
    }),
    add: ({ location, questHandIns, ...card }) => {
      if (location) moveTo(state, location);
      const step = addStep(state, { ...card, zone: location?.zone ?? state.position.zone ?? 0,
        x: location?.x, y: location?.y, z: location?.z, npcName: card.npcId ? location?.name : undefined });
      for (const id of questHandIns ?? []) {
        const quest = state.dataset.questById.get(id)!;
        const xp = state.level < 60 && !state.xpCounted.has(id)
          ? Math.min(questTurnInXp(state.level, quest), state.maxEarnableXp - state.xpTotal) : 0;
        if (xp > 0) { step.xp = (step.xp ?? 0) + xp; addXp(state, xp, "quests"); }
        completeQuestRewards(state, quest, undefined, step);
        state.done.add(id);
        state.inLog.delete(id);
        state.pendingTurnIns.delete(id);
        state.ready.delete(id);
        state.questCount++;
      }
      if (card.kind !== "note") state.elapsedTimeUnknown = true;
    },
  };
}

function addClassTraining(state: PlannerState, nearby: boolean) {
  const cls = trainingCatalog.classes.find(c => c.id === state.character.class);
  if (!cls || !raceInfo(state.dataset, state.character.race)?.classes.includes(cls.id)) return;
  const reviewed = state.reviewedClassLessons ??= new Set();
  const run = trainingRoute(state, nearby);
  while (classTrainingVisit(cls, state.lastClassTrainingLevel ?? 0, run, nearby, reviewed)) {
    state.lastClassTrainingLevel = state.level;
    if (nearby) break;
  }
}

function finishTraining(state: PlannerState) {
  const targets = state.prefs.professionTargets ?? [];
  if (!targets.length && !state.prefs.routineClassTraining) return;
  const run = trainingRoute(state);
  if (trainingInterruptsQuest(state)) {
    run.add({ kind: "note", title: "Resume elective training after the quest",
      detail: "Finish the current timed quest, escort or temporary quest handoff, then regenerate to schedule the remaining training." });
    return;
  }
  if (state.prefs.routineClassTraining) addClassTraining(state, false);
  const planned = new Set<number>();
  for (const { id, target } of targets) {
    if (planned.has(id) || !Number.isInteger(target) || target < 1 || target > 300) continue;
    planned.add(id);
    const profession = trainingCatalog.professions.find(p => p.id === id);
    if (!profession) {
      run.add({ kind: "note", title: `Review profession ${id}`, detail: "The training catalog has no verified progression for this skill." });
      continue;
    }
    professionTraining(profession, target, state.character.professions.find(p => p.id === id), run);
  }
}

function finishTravel(state: PlannerState): string | undefined {
  finishTraining(state);
  const original = { steps: state.steps, minutes: state.minutes, stepId: state.stepId };
  const steps = combineAuctionTrips(state.dataset, state.character, state.steps, state.contactStandingChanges);
  if (steps !== state.steps) {
    state.steps = steps;
    state.minutes = steps.at(-1)?.time ?? 0;
  }
  if (!state.lockQuestOrder) polishRoute(state);
  applyHearthstone(state);
  const validate = () => {
    budgetRouteFlights(state);
    retimePassengerSteps(state);
    return validateRoute(state.dataset, state.character, state.index, state.steps, state.importedDeadlines, state.evaluatedAt);
  };
  const failure = validate();
  if (!failure || original.steps === state.steps) return failure;
  Object.assign(state, original);
  return validate();
}

/** An earlier hearth, route edit or fare adjustment can change which sailing is caught. */
function retimePassengerSteps(state: PlannerState): void {
  const phases = state.dataset.passengerPhases;
  if (!phases?.size) return;
  state.passengerStartBy = undefined;
  let offset = 0;
  let previousTime = 0;
  let elapsedTimeUnknown = false;
  state.steps = state.steps.map(step => {
    if (step.manualTransfer || (!step.questId && (step.kind === "train" || step.kind === "profession"))) elapsedTimeUnknown = true;
    const timing = step.passengerTiming;
    let result = step;
    if (timing) {
      const at = state.evaluatedAt / 1000 + (previousTime + timing.approachMinutes) * 60;
      const phase = elapsedTimeUnknown ? undefined : phases.get(timing.service);
      const wait = passengerDepartureWaitMinutes(timing.cycleSeconds, timing.departureOffsetSeconds, phase, at);
      if (state.passengerStartBy === undefined && phase && at >= phase.validFromSeconds && at < phase.validUntilSeconds) {
        // The first scheduled departure absorbs a later start while the
        // player can still catch it. Later connections keep their arrival times.
        const slackSeconds = Math.min(wait * 60, phase.validUntilSeconds - at);
        state.passengerStartBy = state.evaluatedAt + Math.max(1, Math.round(slackSeconds * 1000));
      }
      offset += wait - timing.waitMinutes;
      result = { ...step, passengerTiming: { ...timing, waitMinutes: wait } };
    }
    previousTime = (step.time ?? 0) + offset;
    return offset ? { ...result, time: previousTime } : result;
  });
  state.minutes += offset;
}

/** Reserve the minimum balance needed by later quest work, counting each
 * reward only after its hand-in. Reprice a booking if the rest of the purse
 * cannot cover it. This also accounts for journeys changed by the hearth pass. */
function budgetRouteFlights(state: PlannerState): void {
  let balance = state.character.moneyCopper;
  if (balance == null || !state.steps.some(s => s.kind === "fly" && (s.fareCeilingCopper ?? s.fareCopper))) return;
  const steps = state.steps;
  const net = steps.map(s => {
    const handIn = s.questId != null && (s.kind === "turnin" || (s.kind === "reputation" && (s.deliveryCount != null || state.repSources.has(s.questId))));
    const reward = handIn ? state.dataset.questById.get(s.questId!)?.rewardMoney ?? 0 : 0;
    return reward * (s.deliveryCount ?? 1) - (s.ridingFee ?? 0) - (s.vendorCopper ?? 0) - Number(!!s.auctionPurchase);
  });
  let required = 0;
  const reserve = new Array<number>(steps.length);
  for (let i = steps.length - 1; i >= 0; i--) {
    required = Math.max(0, required - net[i]);
    reserve[i] = required;
  }
  let output: GuideStep[] | undefined;
  let offset = 0;
  let knowledge: FlightRoutes[] | undefined;
  const scheduledTransit = (s: GuideStep) => s.kind === "fly" || s.kind === "transport" || s.kind === "travel";
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    let last = i, fare = step.fareCeilingCopper ?? step.fareCopper ?? 0;
    if (scheduledTransit(step)) {
      while (!steps[last].journeyDestination && last + 1 < steps.length && scheduledTransit(steps[last + 1])) {
        const next = steps[++last];
        fare += next.fareCeilingCopper ?? next.fareCopper ?? 0;
      }
    }
    const budget = Math.max(0, balance - reserve[i]);
    const end = steps[last];
    const destination = end.journeyDestination ?? end.arrival;
    if (fare <= budget || !destination) {
      balance += net[i] - fare;
      if (output) for (let j = i; j <= last; j++) output.push({ ...steps[j], time: steps[j].time! + offset });
      i = last;
      continue;
    }
    if (!output) {
      output = steps.slice(0, i);
      knowledge = flightKnowledgeAtSteps(state);
    }
    const prev = steps[i - 1];
    const origin = step.journeyOrigin ?? step.walkFrom ?? prev?.journeyDestination ?? prev?.arrival ?? prev ??
      { zone: state.character.zone, x: state.character.x, y: state.character.y };
    const trip = materializeJourney({ ...state, moneyCopper: budget, spentOnFlights: 0 }, knowledge?.[i] ?? state.flights,
      origin, destination, step.level!, state.stepId, (steps[i - 1]?.time ?? 0) + offset);
    if (trip.pendingWalkMinutes) {
      addStep(trip, { kind: "travel", title: `${trip.pendingRide ? "Ride" : "Walk"} to ${steps[last + 1]?.npcName ?? zoneName(state.dataset, destination.zone)}`,
        zone: destination.zone, x: destination.x, y: destination.y, z: destination.z, journeyDestination: destination });
    }
    state.stepId = trip.stepId;
    const before = steps[i - 1]?.time ?? 0;
    for (const leg of trip.steps) {
      output.push({ ...leg, time: before + offset + leg.time! });
      balance -= leg.fareCeilingCopper ?? leg.fareCopper ?? 0;
    }
    offset += trip.minutes - (end.time! - before);
    i = last;
  }
  if (output) {
    state.steps = output;
    state.minutes = output.at(-1)?.time ?? 0;
  }
}

/** Reorder only complete, independent same-level quests. Keep the first and last
 * stops fixed so surrounding trips, dungeon visits and level gates stay valid. */
function polishRoute(state: PlannerState): void {
  const steps = state.steps;
  if (steps.length < 8) return;
  const duration = steps.map((step, i) => step.time! - (steps[i - 1]?.time ?? 0));
  const order = steps.map((_, i) => i);
  const changes = new Map<number, Pick<PlannerState, "steps" | "minutes" | "pendingWalkMinutes" | "pendingWalkFrom" | "pendingRide">>();
  const knowledge = flightKnowledgeAtSteps(state);
  let segment: LocalQuestBlock[] = [];
  const optimize = () => {
    const blocks = segment;
    segment = [];
    if (blocks.length < 4) return;
    const ids = new Set(blocks.map((b) => b.quest.id));
    const items = new Set(blocks.flatMap(b => [...(state.index.requiredItemsByQuest.get(b.quest.id) ?? [])]));
    if (blocks.some(b => (b.quest.itemOnAccept && items.has(b.quest.itemOnAccept)) ||
      b.quest.rewardItems.some(r => !r.choice && items.has(r.id)))) return;
    if (blocks.some(({ quest }) =>
      [...quest.preAll, ...quest.preAny, ...quest.inGroup, ...quest.exclusive, ...quest.breadcrumb,
        quest.activeParent, quest.pickupWhileActive, quest.availableAfterStarting, quest.unavailableAfter]
        .some((id) => id != null && id !== quest.id && ids.has(id)))) return;

    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    const ordering = knowledge ? { ...state, flights: knowledge[first.first] } : state;
    const remaining = blocks.slice(1, -1);
    const proposed = [first];
    let from = first.end;
    while (remaining.length) {
      let best = 0;
      let bestMinutes = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const minutes = journeyMinutes(ordering, from, remaining[i].start);
        if (minutes < bestMinutes) { best = i; bestMinutes = minutes; }
      }
      const [next] = remaining.splice(best, 1);
      proposed.push(next);
      from = next.end;
    }
    proposed.push(last);
    if (proposed.every((block, i) => block === blocks[i])) return;
    // A quest can use up a stack that another quest was priced to purchase or
    // farm afterward. Keep their original order even if the waypoints are close.
    const lastConsumer = new Map<number, number>();
    for (const block of proposed) {
      for (const item of state.index.requiredItemsByQuest.get(block.quest.id) ?? []) {
        if ((lastConsumer.get(item) ?? -1) > block.first) return;
        lastConsumer.set(item, block.first);
      }
    }
    let flights = ordering.flights;
    let nextId = state.stepId;
    let minutes = 0;
    const journeys = proposed.slice(1).map((block, i) => {
      const trip = materializeJourney(state, flights, proposed[i].end, block.start, steps[block.first].level!, nextId);
      flights = trip.flights;
      nextId = trip.stepId;
      minutes += trip.minutes;
      return trip;
    });
    if (journeys.some(trip => trip.steps.some(step => step.manualTransfer))) return;
    const original = blocks.slice(1).reduce((sum, b) => sum + (steps[b.first].travelMinutes ?? 0), 0);
    if (original - minutes < 0.5) return;

    state.stepId = nextId;
    let output = first.first;
    for (const [i, block] of proposed.entries()) {
      if (i > 0) changes.set(block.first, journeys[i - 1]);
      for (let index = block.first; index <= block.last; index++) order[output++] = index;
    }
  };

  for (let first = 0; first < steps.length;) {
    const step = steps[first];
    let last = first;
    while (step.questId != null && steps[last + 1]?.questId === step.questId) last++;
    const quest = step.questId != null ? state.dataset.questById.get(step.questId) : undefined;
    const complete = quest && step.kind === "accept" && !isCarriedQuestPickup(step) && steps[last].kind === "turnin"
      && !quest.timeLimit && quest.rewardMoney >= 0 && !quest.minRepGate && !quest.maxRepGate && !quest.repObjectives?.length
      && !state.repSources.has(quest.id) && !state.contactStandingChanges?.has(quest.id) && !quest.reputationRewards.some((reward) => reward.amount < 0)
      && !state.index.hasQuestKillAwards(quest)
      && !quest.unavailableWhileActive && !quest.unavailableSpells && !quest.requiredSpell && !(quest.rewardSpell && state.index.gateSpells.has(quest.rewardSpell))
      && !state.index.dungeonFor(quest)
      && steps.slice(first, last + 1).every((s) => !s.group && s.zone === step.zone && s.level === step.level &&
        // Moving a purchase past another hand-in can change the buyer's standing.
        !(s.shoppingItem && s.npcId && state.dataset.items[s.shoppingItem.id]?.vendorStandingLots?.[s.npcId]));
    const end = steps[last];
    if (!complete || !located(step) || !located(end)) {
      optimize();
    } else {
      const previous = segment.at(-1);
      if (previous && (steps[previous.first].zone !== step.zone || steps[previous.first].level !== step.level)) optimize();
      segment.push({ first, last, start: step, end, quest });
    }
    first = last + 1;
  }
  optimize();
  if (!changes.size) return;
  let clock = 0;
  const polished: GuideStep[] = [];
  for (const index of order) {
    const step = steps[index];
    const trip = changes.get(index);
    if (trip) {
      for (const leg of trip.steps) polished.push({ ...leg, time: clock + leg.time! });
      clock += trip.minutes - (step.travelMinutes ?? 0);
    }
    clock += duration[index];
    polished.push(trip ? { ...step, time: clock, travelMinutes: trip.pendingWalkMinutes, walkFrom: trip.pendingWalkFrom, rideApproach: trip.pendingRide, travelSpell: undefined } :
      { ...step, time: clock });
  }
  state.steps = polished;
  state.minutes = clock;
}

interface InnVisit {
  inn: Inn;
  /** Insert the binding detour here, before the next instruction. */
  index: number;
  walk: number;
  returnWalk: number;
  origin: Location;
  level?: number;
}

/** Flight availability immediately before each input step. Without a discovery
 * along the route, state.flights applies to the entire sequence. */
function flightKnowledgeAtSteps(state: PlannerState): FlightRoutes[] | undefined {
  if (!state.character.flightPoints?.unavailable?.length ||
      !state.steps.some(step => step.kind === "talk" && step.flightTo != null)) return;
  let flights = state.initialFlights;
  return state.steps.map(step => {
    const before = flights;
    if (step.kind === "talk" && step.flightTo != null) flights = flights.discover(step.flightTo);
    return before;
  });
}

/** Replace complete journeys, including the walks to and from transit. Bind on an
 * earlier visit only when that cast pays for the entire round trip to the inn. */
function applyHearthstone(state: PlannerState): void {
  if (!state.dataset.inns.length || !state.steps.length) return;
  const availability = flightKnowledgeAtSteps(state);
  let best: ReturnType<typeof scheduleHearthstones>;
  // A small saving now may consume the cooldown for a much longer trip.
  // Compare whole schedules against the same unmodified route and clock.
  for (const maxWait of [MAX_HEARTH_WAIT_MINUTES, 0]) {
    let usedWait = false;
    for (const minimumSaving of [0, 1, 2, 4, 8, 12]) {
      const schedule = scheduleHearthstones(state, minimumSaving, maxWait, availability);
      if (!schedule) break;
      usedWait ||= schedule.usedWait;
      if (schedule.minutes < (best?.minutes ?? state.minutes)) best = schedule;
    }
    // Spending the cooldown slightly earlier can preclude a more valuable cast.
    // Retain the full ready-only schedules whenever we actually proposed waiting.
    if (!usedWait) break;
  }
  if (best) { state.steps = best.steps; state.minutes = best.minutes; state.stepId = best.stepId; }
}

function scheduleHearthstones(state: PlannerState, minimumSaving: number, maxWait: number, availability?: FlightRoutes[]) {
  const steps = state.steps;
  let stepId = state.stepId;
  const scheduled: { step: GuideStep; minutes: number; walkAfter: number }[] = [];
  const bindings = new Map<number, InnVisit>();
  const visits = new Map<number, InnVisit>();
  const timers = new Set<number>();
  const escorts = new Set<number>();
  const follows = (quest?: Quest) => quest?.objectives.some(o => o.followNpc || o.leadFollower);
  for (const entry of state.character.questLog ?? []) {
    const id = carriedQuestId(state.dataset, entry, state.character) ?? entry.questId;
    if (!id || entry.failed) continue;
    const quest = state.dataset.questById.get(id);
    if (quest?.timeLimit || (entry.timeLeftSeconds ?? 0) > 0) timers.add(id);
    if (follows(quest)) escorts.add(id);
  }
  const missingStone = state.character.bagItems != null && !(state.character.bagItems[6948] > 0);
  if (missingStone && state.character.bagFreeSlots === 0) return;
  // For a missing stone, visiting an innkeeper to bind supplies its replacement.
  let bound = missingStone ? undefined : innForHearth(state.dataset, state.character.hearth);
  let readyAt = state.initialHearthReadyMinutes;
  let clock = 0;
  let casts = 0;
  let usedWait = false;
  const travelState = { ...state, flights: availability?.[0] ?? state.flights };

  const recordVisit = (point: Location, level?: number) => {
    if (timers.size) return;
    for (const inn of state.dataset.innByZone.get(point.zone) ?? []) {
      const walk = sameZoneGroundMinutes(state.dataset, point, inn);
      const returnWalk = sameZoneGroundMinutes(state.dataset, inn, point);
      const previous = visits.get(inn.id);
      if (Number.isFinite(walk + returnWalk) && (!previous || walk + returnWalk <= previous.walk + previous.returnWalk)) {
        // A bind detour is emitted as two walks. Only record visits for which
        // walking really is appropriate in both directions.
        if (localStations(state.dataset, point.zone).length >= 2 &&
            ((walk > 0.6 && chooseJourney(travelState, point, inn).legs) ||
             (returnWalk > 0.6 && chooseJourney(travelState, inn, point).legs))) continue;
        visits.set(inn.id, { inn, walk, returnWalk, origin: walkOrigin(point)!, index: scheduled.length, level });
      }
    }
  };

  const hearthStep = (inn: Inn, set: boolean, level?: number): GuideStep => {
    const place = INN_PLACES[inn.id] ?? zoneName(state.dataset, inn.zone);
    const npcName = state.dataset.npcs[inn.id]?.name ?? inn.name;
    const region = zoneName(state.dataset, regionOf(inn.zone) ?? inn.zone);
    const where = place === region ? place : `${place} in ${region}`;
    return {
      id: `s${++stepId}`,
      kind: "hearth",
      title: set ? `Set hearthstone: ${place}` : `Hearth to ${where}`,
      detail: set ? hearthBindDetail(npcName, place) : `Inn: ${inn.name} · 60 min cooldown`,
      ...(set && { npcId: inn.id, npcName }),
      zone: inn.zone,
      zoneName: zoneName(state.dataset, inn.zone),
      x: inn.x,
      y: inn.y,
      z: inn.z,
      level,
    };
  };

  const append = (step: GuideStep, minutes: number, walkAfter = 0) => {
    const previous = scheduled.at(-1);
    const destination = previous?.step.journeyDestination;
    if (previous?.walkAfter && located(destination) && located(step) && sameMapPosition(destination, step) &&
        !step.travelMinutes && !isTravelKind(step.kind)) {
      // The hearth card ends at the inn. This action's clock includes the onward walk.
      step = { ...step, walkFrom: walkOrigin(previous.step), travelMinutes: previous.walkAfter };
    }
    scheduled.push({ step, minutes, walkAfter });
    clock += minutes + walkAfter;
  };

  const replaceTrip = (destination: Location, minutes: number, origin: Point, level?: number): boolean => {
    if (minutes <= HEARTH_USE_MINUTES) return false;
    let bestCost = minutes;
    let best: { inn: Inn; wait: number; walkAfter: number; transfers?: GuideStep[]; visit?: InnVisit } | undefined;
    const consider = (inn: Inn, visit?: InnVisit) => {
      const detour = visit ? HEARTH_BIND_MINUTES + visit.walk + visit.returnWalk : 0;
      const wait = Math.max(0, readyAt - clock - detour);
      const costToInn = detour + wait + HEARTH_USE_MINUTES;
      if (regionOf(inn.zone) !== regionOf(destination.zone) || costToInn >= bestCost || wait > maxWait ||
          (wait > 0 && (timers.size || escorts.size || !located(origin) || origin.zone == null || !state.dataset.zoneById.has(origin.zone)))) return;
      const sameMap = inn.zone === destination.zone;
      const walk = sameMap ? sameZoneGroundMinutes(state.dataset, inn, destination) : Infinity;
      let onward = walk;
      let transfers: GuideStep[] | undefined;
      if (!sameMap || (walk > 0.6 && localStations(state.dataset, inn.zone).length >= 2)) {
        const journey = chooseJourney({ ...travelState, minutes: clock + costToInn }, inn, destination);
        // A city's coordinates use a different map from the surrounding zone.
        // Require a known connection and replay any lift, portal or flight.
        if ((journey.legs || (!sameMap && journey.walk.terrainYards !== undefined)) &&
            journey.minutes < walk && costToInn + journey.minutes < bestCost) {
          const actual = materializeJourney(state, travelState.flights, inn, destination, level ?? state.level, 0, clock + costToInn);
          if (actual.minutes < walk && !actual.steps.some(s => s.manualTransfer)) {
            onward = actual.minutes;
            if (actual.steps.length && actual.pendingWalkMinutes) {
              // A discovery at the flight master can precede an ordinary walk.
              // Flush that walk so its coordinates and minutes survive the splice.
              addStep(actual, { kind: "travel", title: `${actual.pendingRide ? "Travel" : "Walk"} to ${zoneName(state.dataset, destination.zone)}`,
                zone: destination.zone, x: destination.x, y: destination.y, z: destination.z, journeyDestination: destination });
            }
            if (actual.steps.length) transfers = actual.steps;
          }
        }
      }
      const cost = costToInn + onward;
      if (cost + 1e-8 < bestCost && minutes - cost >= minimumSaving) {
        bestCost = cost;
        best = { inn, wait, walkAfter: transfers ? 0 : onward, transfers, visit };
      }
    };
    if (bound) consider(bound);
    for (const visit of visits.values()) {
      if (visit.inn.id !== bound?.id) consider(visit.inn, visit);
    }
    if (!best) return false;
    if (best.visit) {
      bindings.set(best.visit.index, best.visit);
      clock += HEARTH_BIND_MINUTES + best.visit.walk + best.visit.returnWalk;
      bound = best.inn;
    }
    const cast = hearthStep(best.inn, false, level);
    if (best.wait > 0 && located(origin) && origin.zone != null) {
      usedWait = true;
      append({ id: `s${++stepId}`, kind: "hearth", title: "Wait for your Hearthstone",
        detail: `About ${Math.ceil(best.wait * 60)} sec. Wait on the ground, out of combat. If the stone is unavailable, travel to ${cast.title.slice("Hearth to ".length)} and continue there.`,
        zone: origin.zone, zoneName: zoneName(state.dataset, origin.zone), x: origin.x, y: origin.y, z: origin.z, level }, best.wait);
    }
    readyAt = clock + HEARTH_USE_MINUTES + HEARTH_COOLDOWN;
    append({ ...cast, journeyDestination: walkOrigin(best.transfers ? best.inn : destination) },
      HEARTH_USE_MINUTES, best.walkAfter);
    let elapsed = 0;
    for (const transfer of best.transfers ?? []) {
      append({ ...transfer, id: `s${++stepId}` }, transfer.time! - elapsed);
      elapsed = transfer.time!;
    }
    casts++;
    // Earlier binds could invalidate the cast just emitted.
    visits.clear();
    return true;
  };

  if (!steps[0]?.travelSpell && (!state.dataset.terrain || located(state.character))) recordVisit({
    zone: state.character.zone ?? startZone(state.dataset, state.character),
    x: state.character.x ?? 50, y: state.character.y ?? 50, z: state.character.z,
  }, state.character.level);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    travelState.flights = availability?.[i] ?? state.flights;
    const before = steps[i - 1]?.time ?? 0;
    const previous = steps[i - 1];
    const origin = step.walkFrom ?? previous?.journeyDestination ?? previous?.arrival ?? previous ?? state.character;
    if (isTravelKind(step.kind)) {
      let last = i;
      while (!steps[last].journeyDestination && last + 1 < steps.length && isTravelKind(steps[last + 1].kind)) last++;
      const destination = steps[last].journeyDestination ?? steps[last].arrival ?? steps[last];
      if (!located(destination) || !replaceTrip(destination, steps[last].time! - before, origin, step.level)) {
        for (let j = i; j <= last; j++) append(steps[j], steps[j].time! - (steps[j - 1]?.time ?? 0));
      }
      i = last;
      continue;
    }
    const walk = step.travelMinutes ?? 0;
    const elapsed = step.time! - before;
    if (walk && !step.walkOnly && located(step) && replaceTrip(step, walk, origin, step.level)) {
      append({ ...step, travelMinutes: undefined, walkFrom: undefined, rideApproach: undefined, travelSpell: undefined }, elapsed - walk);
    } else {
      append(step, elapsed);
    }
    const quest = step.questId != null ? state.dataset.questById.get(step.questId) : undefined;
    if (quest?.timeLimit && step.kind === "accept") timers.add(quest.id);
    if (quest && step.kind === "accept" && follows(quest)) escorts.add(quest.id);
    if (quest && step.kind === "turnin") { timers.delete(quest.id); escorts.delete(quest.id); }
    const knownObjective = quest?.objectives.find((o) => o.i === step.objectiveIndex)?.locations.length;
    if (located(step) && !steps[i + 1]?.walkOnly && !step.detail?.startsWith("Inside ") && (step.kind === "accept" || step.kind === "turnin" || knownObjective)) {
      recordVisit(step, step.level);
    }
  }

  if (!casts) return;
  const out: GuideStep[] = [];
  clock = 0;
  for (const [i, entry] of scheduled.entries()) {
    const visit = bindings.get(i);
    if (visit) {
      clock += visit.walk + HEARTH_BIND_MINUTES;
      out.push({ ...hearthStep(visit.inn, true, visit.level), time: clock, walkFrom: visit.origin, journeyDestination: visit.origin });
      clock += visit.returnWalk;
    }
    clock += entry.minutes;
    out.push({ ...entry.step, time: clock });
    clock += entry.walkAfter;
  }
  return { steps: out, minutes: clock, stepId, usedWait };
}

/** Replay just the travel instructions and elapsed time between two existing stops. */
function materializeJourney(state: PlannerState, flights: FlightRoutes, from: Point, to: Location, level: number, stepId: number, departureMinutes = state.minutes): PlannerState {
  const trip: PlannerState = { ...state, evaluatedAt: state.evaluatedAt + departureMinutes * 60000, flights, position: from, level, stepId, steps: [], minutes: 0,
    pendingWalkMinutes: undefined, pendingWalkFrom: undefined, pendingRide: undefined, pendingTravelSpell: undefined };
  moveTo(trip, to);
  return trip;
}

function walkOrigin(point: Point): Location | undefined {
  if (point.estimated || !located(point)) return undefined;
  return { zone: point.zone, x: point.x, y: point.y, ...(point.z != null && { z: point.z }) };
}

/** Walking access is directional. A safe way down a ledge can be one-way. */
function stationWalk(dataset: Dataset, point: Point, station: Location): number {
  const measured = terrainWalkDistance(dataset, point, station);
  if (measured !== undefined) return Math.max(0.3, terrainTravelMinutes(dataset, point, station, measured));
  if (point.zone === station.zone && located(point)) {
    return Math.max(0.3, zoneDistance(dataset, station.zone, point, station) / 420);
  }
  const yards = located(point) ? worldDistance(dataset, point, station) : undefined;
  if (yards !== undefined) return Math.max(0.3, yards / 420);
  return regionOf(point.zone) === regionOf(station.zone) ? 1 : travelEstimate(dataset, point, station).minutes;
}

function stationTravelMode(dataset: Dataset, from: Point, to: Location) {
  if (!dataset.groundMountBonus && !from.departureSpell) return;
  const yards = terrainWalkDistance(dataset, from, to);
  if (yards === undefined) return;
  const mode = terrainGroundTravel(dataset, from, to, yards);
  if (Math.max(0.3, mode.minutes) < yards / 420) return mode;
}

type TransitLegs = NonNullable<ReturnType<FlightRoutes["path"]>>;
type TransitState = Pick<PlannerState, "dataset" | "flights" | "character" | "prefs" | "moneyCopper" | "spentOnFlights" | "evaluatedAt" | "minutes" | "elapsedTimeUnknown">;
const transitCosts = new WeakMap<TransitLegs, number>();

function transitMinutes(flights: FlightRoutes, legs: TransitLegs): number {
  const cached = transitCosts.get(legs);
  if (cached !== undefined) return cached;
  let minutes = rideMinutes(legs);
  for (const leg of legs) {
    minutes += leg.boardingMinutes ?? 0;
    if (leg.startsFlight && flights.unavailable.has(leg.from.id)) minutes += LEARN_FLIGHT_MINUTES;
  }
  if (legs.every(leg => leg.kind === "walk")) minutes = Infinity;
  transitCosts.set(legs, minutes);
  return minutes;
}

interface StationAccess { station: FlightPoint; walk: number }

function bestStationPair(state: TransitState, position: Point, entries: StationAccess[], exits: StationAccess[], budget: number, bestMinutes = Infinity) {
  if (!entries.length || !exits.length) return null;
  let best: ReturnType<FlightRoutes["path"]> = null;
  for (const entry of entries) {
    if (entry.walk >= bestMinutes) continue;
    const dockTime = !state.elapsedTimeUnknown && state.flights.hasPassengerPhases ? state.evaluatedAt / 1000 + (state.minutes + entry.walk) * 60 : undefined;
    for (const exit of exits) {
      const walking = entry.walk + exit.walk;
      if (walking >= bestMinutes) continue;
      const legs = state.flights.path(entry.station.id, exit.station.id, budget, state.character.moneyCopper != null, position.openingTaxi, dockTime);
      if (!legs) continue;
      const minutes = walking + transitMinutes(state.flights, legs);
      if (minutes < bestMinutes) { bestMinutes = minutes; best = legs; }
    }
  }
  return best;
}

// Cache physical access independently of the stops learned during each route variation.
// Boarding and landing use opposite walking directions, which can differ at cliffs.
const regionalTaxiWalks = new WeakMap<Dataset, Map<string, StationAccess[]>>();

function regionalTaxiAccess(state: TransitState, point: Location & Point, landing: boolean, limit: number): StationAccess[] {
  const { dataset, flights } = state;
  let cache = regionalTaxiWalks.get(dataset);
  if (!cache) regionalTaxiWalks.set(dataset, cache = new Map());
  const spell = point.departureSpell;
  const key = `${point.zone}/${point.x}/${point.y}/${point.z}/${landing}` + (spell ? `/${spell.spellId}/${spell.active}/${spell.castMs}` : "");
  let stops = cache.get(key);
  if (!stops) {
    stops = [];
    const region = regionOf(point.zone);
    const continent = dataset.zoneById.get(point.zone)?.continent;
    for (const station of dataset.flightPoints) {
      if (station.id <= 0 || station.scriptedStop || regionOf(station.zone) === region ||
          dataset.zoneById.get(station.zone)?.continent !== continent || (region === 141) !== (regionOf(station.zone) === 141)) continue;
      const from = landing ? station : point, to = landing ? point : station;
      const yards = terrainWalkDistance(dataset, from, to);
      // An off-zone master is an alternative only with evidence of a connecting ground route.
      if (yards !== undefined && Number.isFinite(yards))
        stops.push({ station, walk: Math.max(0.3, terrainTravelMinutes(dataset, from, to, yards)) });
    }
    if (cache.size >= 16000) cache.clear();
    cache.set(key, stops);
  }
  return stops.filter(({ station, walk }) => walk < limit && !state.prefs.excludedZones.includes(station.zone) &&
    !flights.unobserved(station.id) && !(landing && flights.unavailable.has(station.id)));
}

function stationJourney(state: TransitState, position: Point, destination: Location, budget: number, walkingMinutes: number) {
  const { dataset } = state;
  const board = (station: FlightPoint) => ({ station, walk: stationWalk(dataset, position, station) });
  const land = (station: FlightPoint) => ({ station, walk: stationWalk(dataset, station, destination) });
  const entries = localStations(dataset, position.zone).map(board);
  const arrivals = localStations(dataset, destination.zone).map(land);
  const originContinent = dataset.zoneById.get(position.zone ?? 0)?.continent;
  const targetContinent = dataset.zoneById.get(destination.zone)?.continent;
  const sameLand = originContinent != null && originContinent === targetContinent &&
    (regionOf(position.zone) === 141) === (regionOf(destination.zone) === 141);
  if (sameLand && regionOf(position.zone) !== regionOf(destination.zone) && dataset.terrain && !position.estimated && located(position)) {
    entries.push(...regionalTaxiAccess(state, position, false, walkingMinutes));
    arrivals.push(...regionalTaxiAccess(state, destination, true, walkingMinutes));
    return bestStationPair(state, position, entries, arrivals, budget, walkingMinutes);
  }
  const local = bestStationPair(state, position, entries, arrivals, budget);
  if (local || sameLand || originContinent == null || targetContinent == null) return local;

  // Across continents, walk to a reachable port when the local stations cannot connect.
  // Teldrassil and Darnassus need a boat to reach the Kalimdor mainland.
  const onLandmass = (continent: number, zone: number | null | undefined) =>
    dataset.flightPoints.filter(station => dataset.zoneById.get(station.zone)?.continent === continent
      && (regionOf(station.zone) === 141) === (regionOf(zone) === 141));
  return bestStationPair(state, position, onLandmass(originContinent, position.zone).map(board), onLandmass(targetContinent, destination.zone).map(land), budget);
}

interface FlightDiscovery {
  station: FlightPoint;
  approach: number;
}

interface Journey {
  minutes: number;
  walk: ReturnType<typeof travelEstimate>;
  legs?: TransitLegs;
  fare?: number;
  discovery?: FlightDiscovery;
  tramStart?: { station: FlightPoint; minutes: number };
}

// Flight knowledge is immutable, including in speculative route branches.
const journeyCaches = new WeakMap<FlightRoutes, Map<string, Journey>>();
// Cache physical approaches across candidate journeys; the player's knowledge changes independently.
const nearbyMasterCaches = new WeakMap<Dataset, Map<string, FlightDiscovery[]>>();

function atJourneyDestination(dataset: Dataset, from: Point, to: Location, walk: Journey["walk"]): boolean {
  return from.zone === to.zone && located(from) && (walk.terrainYards ?? zoneDistance(dataset, to.zone, from, to)) < 45;
}

function departureDiscovery(state: TransitState, from: Point) {
  let cache = nearbyMasterCaches.get(state.dataset);
  if (!cache) nearbyMasterCaches.set(state.dataset, cache = new Map());
  const spell = from.departureSpell;
  const key = `${from.zone}/${from.x}/${from.y}/${from.z}` + (spell ? `/${spell.spellId}/${spell.active}/${spell.castMs}` : "");
  let nearby = cache.get(key);
  if (!nearby) {
    nearby = localStations(state.dataset, from.zone)
      .map(station => ({ station, approach: stationWalk(state.dataset, from, station) }))
      .filter(stop => stop.approach <= 0.5)
      .sort((a, b) => a.approach - b.approach);
    if (cache.size >= 32000) cache.clear();
    cache.set(key, nearby);
  }
  return nearby.find(stop => !stop.station.scriptedStop && state.flights.unavailable.has(stop.station.id));
}

function chooseJourney(state: TransitState, from: Point, to: Location): Journey {
  if (from.zone === 2257 && to.zone !== 2257) {
    // Price each legal exit with one conservative ride when the platform is unknown.
    let best: Journey | undefined;
    for (const id of [-2175, -2173]) {
      const edge = state.dataset.flightTransports.get(id)?.find(leg => leg.kind === "tram");
      if (edge?.kind !== "tram") continue;
      const station = state.dataset.flightById.get(edge.to);
      if (!station) continue;
      const onward = chooseJourney({ ...state, minutes: state.minutes + edge.minutes + 1 }, station, to);
      const tramStart = { station, minutes: edge.minutes + 1 }; // includes waiting to board
      const minutes = onward.minutes + tramStart.minutes;
      if (!best || minutes < best.minutes) best = { ...onward, minutes, tramStart };
    }
    if (best) return best;
  }
  if (to.walkOnly || !state.flights.unavailable.size || from.estimated || !located(from) || from.zone === to.zone) return onwardJourney(state, from, to);
  // A confirmed missing stop is learned when physically passing the master.
  // Price the following journey from that floor with the new flight knowledge.
  const discovery = departureDiscovery(state, from);
  if (!discovery) return onwardJourney(state, from, to);
  const flights = state.flights.discover(discovery.station.id);
  const onward = onwardJourney({ ...state, flights, minutes: state.minutes + discovery.approach + LEARN_FLIGHT_MINUTES }, discovery.station, to);
  const remaining = atJourneyDestination(state.dataset, discovery.station, to, onward.walk) ? 0 : onward.minutes;
  return { ...onward, discovery, minutes: discovery.approach + LEARN_FLIGHT_MINUTES + remaining };
}

function onwardJourney(state: TransitState, from: Point, to: Location): Journey {
  let cache = journeyCaches.get(state.flights);
  if (!cache) journeyCaches.set(state.flights, cache = new Map());
  const spell = from.departureSpell;
  const departure = state.evaluatedAt / 1000 + state.minutes * 60;
  const phaseKey = !state.elapsedTimeUnknown && state.flights.hasPassengerPhaseAt(departure) ? "/" + departure : "";
  const key = `${from.zone}/${from.x}/${from.y}/${from.z}>${to.zone}/${to.x}/${to.y}/${to.z}` +
    phaseKey + (from.openingTaxi ? "/menu" : "") + (to.walkOnly ? "/walk" : "") + (spell ? `/${spell.spellId}/${spell.active}/${spell.castMs}` : "");
  let best = cache.get(key);
  if (!best) {
    const walk = travelEstimate(state.dataset, from, to);
    best = priceJourney(state, from, to, walk, Infinity);
    if (cache.size >= 32000) cache.clear();
    cache.set(key, best);
  }
  const available = state.character.moneyCopper == null ? Infinity : Math.max(0, state.moneyCopper - state.spentOnFlights);
  if ((best.fare ?? 0) <= available) return best;
  const pricedKey = key + `/${available}c`;
  let priced = cache.get(pricedKey);
  if (!priced) {
    priced = priceJourney(state, from, to, best.walk, available);
    if (cache.size >= 32000) cache.clear();
    cache.set(pricedKey, priced);
  }
  return priced;
}

function priceJourney(state: TransitState, from: Point, to: Location, walk: Journey["walk"], budget: number): Journey {
  const { dataset } = state;
  const direct = { minutes: walk.minutes, walk };
  if (to.walkOnly) return direct;
  // A missing terrain tile still leaves a usable zone-distance estimate.
  // Compare it with a flight whenever both endpoints are known and the zone
  // has two stops. Each station walk alone costs at least 0.3 minutes.
  if (!from.zone || (from.zone === to.zone && (!located(from) || walk.minutes <= 0.6 ||
    localStations(dataset, to.zone).length < 2))) return direct;
  if (!dataset.terrain && !dataset.flightById.size) return direct;
  const legs = stationJourney(state, from, to, budget, walk.minutes);
  const originContinent = dataset.zoneById.get(from.zone)?.continent;
  const destinationContinent = dataset.zoneById.get(to.zone)?.continent;
  const needsCrossing = originContinent != null && destinationContinent != null && (originContinent !== destinationContinent ||
    (regionOf(from.zone) === 141) !== (regionOf(to.zone) === 141));
  let journey: Journey = direct;
  if (dataset.terrain && needsCrossing && walk.terrainYards === undefined) {
    journey = { minutes: Infinity, walk: { ...walk, minutes: Infinity } };
  }
  if (legs) {
    const minutes = stationWalk(dataset, from, legs[0].from) + transitMinutes(state.flights, legs) +
      stationWalk(dataset, legs[legs.length - 1].to, to);
    if (Number.isFinite(minutes) && (minutes < walk.minutes || (needsCrossing && walk.terrainYards === undefined))) {
      journey = { walk, minutes, legs, fare: transitFare(legs) };
    }
  }
  return journey;
}

function journeyMinutes(state: PlannerState, from: Point, to: QuestStart, elapsed = 0): number {
  if (isBagPickup(to)) return 0;
  return chooseJourney(elapsed && state.flights.hasPassengerPhases ? { ...state, minutes: state.minutes + elapsed } : state, from, to).minutes;
}

function spawnTravel(state: PlannerState) {
  if (!state.dataset.terrain && !state.dataset.flightById.size) return undefined;
  return (from: Location, to: Location) => state.prefs.excludedZones.includes(to.zone) || !state.dataset.zoneById.has(to.zone) ?
    Infinity : journeyMinutes(state, from, to);
}

function learnFlightPoint(state: PlannerState, station: FlightPoint, origin?: Location): void {
  state.minutes += LEARN_FLIGHT_MINUTES;
  addStep(state, {
    kind: "talk", title: `Learn flight point: ${shortFlightName(station.name)}`,
    detail: `Speak to the flight master at ${station.name} to unlock this stop for later flights.`,
    zone: station.zone, x: station.x, y: station.y, z: station.z, flightTo: station.id, walkFrom: origin,
  });
  state.flights = state.flights.discover(station.id);
}

function moveTo(state: PlannerState, location: QuestStart, title?: string): void {
  if (isBagPickup(location)) return;
  if (!state.dataset.zoneById.has(location.zone)) {
    location = { ...location, zone: state.position.zone ?? 0 };
  }
  const journey = chooseJourney(state, state.position, location);
  if (journey.tramStart) {
    const { station, minutes } = journey.tramStart;
    state.minutes += minutes;
    state.position = station;
    const city = station.zone === 1537 ? "Ironforge" : "Stormwind";
    addStep(state, { kind: "travel", title: `Reach the ${city} platform in the Deeprun Tram`,
      detail: "If you are on the other platform, ride the tram across. Continue when you reach this platform.",
      zone: station.zone, x: station.x, y: station.y, z: station.z });
  }
  if (journey.discovery) {
    const { station, approach } = journey.discovery;
    state.minutes += approach;
    const spell = stationTravelMode(state.dataset, state.position, station)?.travelSpell;
    learnFlightPoint(state, station, walkOrigin(state.position));
    if (spell) state.steps[state.steps.length - 1].travelSpell = spell;
    state.position = station;
  }
  const origin = walkOrigin(state.position);
  const estimate = journey.walk;
  const currentZone = state.position.zone ?? 0;
  const sameRegion = regionOf(currentZone) != null && regionOf(currentZone) === regionOf(location.zone);
  const samePlace = atJourneyDestination(state.dataset, state.position, location, estimate);

  // A flight can also beat the walk between two hubs in a single zone.
  if (!samePlace) {
    const legs = journey.legs;
    if (legs) {
      const firstCard = state.steps.length;
      const departure = state.position;
      const board = legs[0].from;
      const leave = legs[legs.length - 1].to;
      const landingWalkMinutes = stationWalk(state.dataset, leave, location);
      const boardingMode = stationTravelMode(state.dataset, state.position, board);
      const approach = board.zone !== currentZone
        ? `${boardingMode ? "Travel" : "Walk"} to ${shortFlightName(board.name)} in ${zoneName(state.dataset, board.zone)} (${board.x.toFixed(1)}, ${board.y.toFixed(1)}) · ` : "";
      const walkOn = leave.zone !== location.zone
        ? ` · ${stationTravelMode(state.dataset, leave, location) ? "Travel" : "Walk"} from ${shortFlightName(leave.name)} to ${zoneName(state.dataset, location.zone)} (${location.x.toFixed(1)}, ${location.y.toFixed(1)})` : "";
      state.minutes += stationWalk(state.dataset, state.position, board);
      for (let index = 0; index < legs.length; ) {
        const leg = legs[index];
        const approachMinutes = leg.timetable ? state.minutes - (state.steps.at(-1)?.time ?? 0) : 0;
        state.minutes += leg.boardingMinutes ?? 0;
        if (leg.kind === "taxi") {
          let last = index;
          while (last + 1 < legs.length && legs[last + 1].kind === "taxi" &&
              !legs[last + 1].startsFlight) last += 1;
          const start = legs[index].from;
          const end = legs[last].to;
          if (state.flights.unavailable.has(start.id)) learnFlightPoint(state, start);
          const via = leg.fareAllowance == null ? legs.slice(index, last).map((item) => shortFlightName(item.to.name)) : [];
          const riding = rideMinutes(legs.slice(index, last + 1));
          const fare = transitFare(legs.slice(index, last + 1));
          if (state.character.moneyCopper != null && Number.isFinite(fare)) state.spentOnFlights += fare;
          const rideLabel = riding < 1 ? `${Math.round(riding * 60)} sec` : `${Math.round(riding)} min`;
          const unobserved = legs.slice(index, last + 1).some(item => state.flights.unobserved(item.to.id));
          state.minutes += riding;
          if (last === legs.length - 1) state.minutes += landingWalkMinutes;
          addStep(state, {
            kind: "fly",
            title: `Fly to ${shortFlightName(end.name)}`,
            detail: `${index === 0 ? approach : ""}From ${shortFlightName(start.name)}${via.length ? ` via ${via.join(", ")}` : ""} · about ${rideLabel}${last === legs.length - 1 ? walkOn : ""}${unobserved ? " · Flight availability unverified" : ""}`,
            zone: start.zone,
            x: start.x,
            y: start.y,
            z: start.z,
            walkFrom: index === 0 ? origin : undefined,
            ...(index === 0 && boardingMode && { rideApproach: boardingMode.usesGroundMount, travelSpell: boardingMode.travelSpell }),
            flightTo: end.id,
            ...(leg.observedFare && { observedFare: true }),
            ...(Number.isFinite(fare) && (leg.fareAllowance != null
              ? (state.character.moneyCopper != null && { fareCeilingCopper: fare })
              : (leg.recordedItinerary || state.flights.forcedItinerary(legs, index, last)) && { fareCopper: fare })),
            arrival: walkOrigin(end),
            journeyDestination: last === legs.length - 1 ? location : undefined,
          });
          index = last + 1;
        } else if (leg.kind === "walk") {
          state.minutes += leg.minutes;
          if (index === legs.length - 1) state.minutes += landingWalkMinutes;
          addStep(state, { kind: "travel", title: `${leg.usesGroundMount ? "Travel" : "Walk"} to ${shortFlightName(leg.to.name)}`,
            detail: `From ${shortFlightName(leg.from.name)}`, zone: leg.to.zone, x: leg.to.x, y: leg.to.y, z: leg.to.z,
            walkFrom: walkOrigin(leg.from), arrival: walkOrigin(leg.to), rideApproach: leg.usesGroundMount,
            journeyDestination: index === legs.length - 1 ? location : undefined });
          index++;
        } else {
          state.minutes += leg.minutes;
          if (index === legs.length - 1) state.minutes += landingWalkMinutes;
          const exit = leg.kind === "lift" ? " · Walk off at the destination" : "";
          const rideTime = leg.minutes < 1 ? Math.round(leg.minutes * 60) + " sec" : Number(leg.minutes.toFixed(1)) + " min";
          const through = leg.passengerStops?.length
            ? ` · Stay aboard at ${leg.passengerStops.map(stop => shortFlightName(stop.name)).join(", ")}` : "";
          addStep(state, {
            kind: "transport",
            title: leg.kind === "druid flight"
              ? `Ask ${leg.from.id === 62 ? "Silva Fil'naveth" : "Bunthen Plainswind"} for a free flight to ${shortFlightName(leg.to.name)}`
              : `Take the ${leg.kind} to ${shortFlightName(leg.to.name)}`,
            detail: `${index === 0 ? approach : ""}From ${shortFlightName(leg.from.name)} · about ${rideTime}${leg.timetable ? " after departure" : ""}${through}${exit}${index === legs.length - 1 ? walkOn : ""}`,
            ...(leg.timetable && { passengerTiming: { service: leg.timetable.route, cycleSeconds: leg.timetable.cycleSeconds,
              departureOffsetSeconds: leg.timetable.arrivalOffsetSeconds + leg.timetable.dwellSeconds,
              approachMinutes, waitMinutes: leg.boardingMinutes ?? 0 } }),
            zone: leg.from.zone,
            x: leg.from.x,
            y: leg.from.y,
            z: leg.from.z,
            walkFrom: index === 0 ? origin : undefined,
            ...(index === 0 && boardingMode && { rideApproach: boardingMode.usesGroundMount, travelSpell: boardingMode.travelSpell }),
            arrival: walkOrigin(leg.to),
            journeyDestination: index === legs.length - 1 ? location : undefined,
          });
          index += 1;
        }
      }
      if (!origin || departure.departureSpell || departure.openingTaxi) {
        const { zone, x, y, z, estimated, departureSpell, openingTaxi } = departure;
        state.steps[firstCard].journeyOrigin = { zone, x, y, z, estimated, departureSpell, openingTaxi };
      }
      if (!sameMapPosition(leave, location)) state.steps[state.steps.length - 1].landingWalkMinutes = landingWalkMinutes;
      state.position = location;
      return;
    }
  }

  state.position = location;
  if (samePlace) return;
  if (!Number.isFinite(estimate.minutes)) {
    // Required guide content can refer to an island/missing passage. Leave an
    // explicit transfer for the player without billing a fictional walk.
    addStep(state, { kind: "travel", manualTransfer: true, title: `Reach ${zoneName(state.dataset, location.zone)}`,
      detail: "No mapped walking or available transit connection. Arrange a transfer to this stop. Transfer time is unknown.",
      zone: location.zone, x: location.x, y: location.y, journeyDestination: location });
    return;
  }
  const minutes = Math.max(0.2, estimate.minutes);
  state.minutes += minutes;
  const destination = zoneName(state.dataset, location.zone);
  // Only real region changes get a travel card. Inside a region (a city and its
  // surrounding zone, for example) the next step's coordinates are enough.
  if (!estimate.zoneChanged || sameRegion) {
    state.pendingWalkFrom ??= origin;
    if (estimate.usesGroundMount) state.pendingRide = true;
    if (estimate.travelSpell) state.pendingTravelSpell = estimate.travelSpell;
    state.pendingWalkMinutes = (state.pendingWalkMinutes ?? 0) + minutes;
    return;
  }
  const groundAction = estimate.travelSpell ? `Use ${CLASS_TRAVEL_SPELLS[estimate.travelSpell].name} to reach`
    : estimate.usesGroundMount ? "Ride to" : "Walk to";
  addStep(state, {
    kind: "travel",
    title: estimate.zoneChanged ? `${groundAction} ${destination}` : title ?? `${groundAction} ${destination}`,
    ...(location.walkOnly && { walkOnly: true }),
    ...(estimate.usesGroundMount && { rideApproach: true }),
    ...(estimate.travelSpell && { travelSpell: estimate.travelSpell }),
    detail: estimate.zoneChanged
      ? `From ${zoneName(state.dataset, currentZone)} · about ${Math.max(1, Math.round(estimate.minutes))} min`
      : `${Math.max(1, Math.round(estimate.minutes))} min on foot`,
    zone: location.zone,
    x: location.x,
    y: location.y,
    z: location.z,
    journeyDestination: location,
    walkFrom: origin,
  });
}

/** A step must point at a zone we can draw; fall back to the quest's zone. */
function safeZone(dataset: Dataset, zoneId: number | null | undefined, fallback: number): number {
  return zoneId != null && dataset.zoneById.has(zoneId) ? zoneId : fallback;
}

const AUCTION_PURCHASE_MINUTES = 0.5;

interface ObjectiveDestination {
  location: Location | null;
  purchase?: { kind: "auction" | "vendor"; name: string; maxCount?: number; copper?: number; standing?: number; unverifiedPrice?: boolean };
  workMinutes?: number;
  xp?: number;
}

function outdoorCombat(state: PlannerState): CombatMode {
  return state.prefs.allowGroupQuests ? "group" : "solo";
}

function canSpeakToNpc(state: PlannerState, id?: number | null): boolean {
  const faction = id == null ? undefined : state.dataset.npcs[id]?.reputationFaction;
  return faction == null || (state.reputation.get(faction) ?? 0) >= 0;
}

function carriedStarter(state: PlannerState, quest: Quest, level = state.level): number | undefined {
  const usable = (id: number) => (state.bagItems.has(id) || state.wornExchangeItems.has(id)) &&
    !questStarterProblem(state.dataset, quest.id, id, state.character, level, state.reputation);
  if (quest.sourceItem && usable(quest.sourceItem)) return quest.sourceItem;
  return quest.alternateStarterItems?.find(usable);
}

function planStarterEncounter(state: PlannerState, quest: Quest, from: Point, level: number): QuestStart | null {
  const encounter = quest.starterEncounter!;
  const mode = outdoorCombat(state);
  const gong = encounter.location;
  if (state.prefs.excludedZones.includes(gong.zone) || !state.dataset.zoneById.has(gong.zone)) return null;
  const enemies = [{ id: encounter.npc, count: 1 }, ...encounter.adds];
  if (!enemies.every(e => state.dataset.npcs[e.id] &&
    canLootNpc(state.dataset, e.id, level, mode, quest.level, state.character.race, state.character.reputations, true))) return null;
  const minLevel = Math.max(...enemies.map(e => minimumFightLevel(state.dataset, e.id, mode, quest.level)));
  const item = state.dataset.items[encounter.toolItem];
  if (!item || !quest.sourceItem || !state.dataset.items[quest.sourceItem]) return null;
  const objective: QuestObjective = { i: 0, type: "item", target: encounter.toolItem, name: item.name,
    amount: 1, text: null, locations: [] };
  const held = state.bagItems.get(encounter.toolItem) ?? 0;
  const drops = eligibleItemLocations(state.dataset, objective, level, mode, quest.level, state.character.race,
    state.prefs.excludedZones, undefined, state.character.reputations, state.character.professions, state.character, state.reputation);
  let tool: Location | undefined;
  let toolMinutes = 0;
  let best = Infinity;
  for (const point of drops) {
    if (point.source !== "npc") continue;
    const work = sourceWorkMinutes(state, quest.level, 1, point, encounter.toolItem);
    const minutes = journeyMinutes(state, held ? gong : from, point) + work + journeyMinutes(state, point, gong);
    if (minutes < best) { tool = point; toolMinutes = work; best = minutes; }
  }
  if (!held && !tool) return null;
  const baseFight = enemies.reduce((sum, e) => sum + e.count *
    lootAttemptSeconds(state, quest.level, { ...gong, source: "npc", sourceId: e.id }) / 60, 0) + 0.25;
  const chance = state.dataset.items[quest.sourceItem].sources.find(s => s.type === "npc" && s.id === encounter.npc)?.chance;
  const dropChance = chance && chance > 0 && chance <= 1 ? chance : 1;
  // A missed drop costs a fresh summon. The guide only asks for one tool at
  // a time, and can use further copies already in the bags.
  const refill = tool ? journeyMinutes(state, gong, tool) + toolMinutes + journeyMinutes(state, tool, gong) : 0;
  const extraTools = (1 - dropChance) ** Math.max(1, held) / dropChance;
  const fightMinutes = baseFight / dropChance + extraTools * refill;
  const fightXp = enemies.reduce((sum, e) => sum + e.count *
    mobXp(level, combatNpcLevel(state.dataset, e.id, quest.level)), 0);
  const toolXp = !held && tool ? farmXp(state, combatNpcLevel(state.dataset, tool.sourceId, quest.level), expectedAttempts(1, tool)) : 0;
  return { ...gong, encounterPlan: { tool: held ? undefined : tool, toolMinutes, toolXp, minLevel,
    fightMinutes, fightXp, tripMinutes: (held ? journeyMinutes(state, from, gong) : best) + fightMinutes } };
}

function plannedQuestStart(state: PlannerState, quest: Quest, from: Point = state.position, level = state.level,
  mode = outdoorCombat(state), dungeon?: Dungeon): QuestStart | null {
  if (carriedStarter(state, quest, level) && (from.zone != null || quest.starterEncounter)) {
    return { inBags: true, zone: from.zone ?? quest.zone, ...walkOrigin(from) };
  }
  if (quest.sourceItem && questStarterProblem(state.dataset, quest.id, quest.sourceItem, state.character, level, state.reputation)) return null;
  if (quest.starterEncounter) return planStarterEncounter(state, quest, from, level);
  const starter = questStarterObjective(quest, state.bagItems, state.character);
  if (starter) {
    const scope = dungeon ? { dungeon, outdoor: outdoorCombat(state) } : undefined;
    const locations = eligibleItemLocations(state.dataset, starter, level, mode, quest.level,
      state.character.race, state.prefs.excludedZones, scope, state.character.reputations, state.character.professions, state.character, state.reputation, state.merchantsFavor);
    let best: Location | null = null;
    let bestMinutes = Infinity;
    for (const point of locations) {
      if ((point.source === "vendor" || point.source === "dialogue") && !canSpeakToNpc(state, point.sourceId)) continue;
      let minutes = journeyMinutes(state, from, point) + pickupMinutes(state, quest, point);
      if (minutes >= bestMinutes) continue;
      // For a direct item delivery, a cheap one-way drop into the pickup room
      // is useless if the player cannot leave it for the hand-in.
      if (!dungeon && !quest.objectives.length && quest.end?.zone === point.zone) {
        const end = deliveryLocation(state, quest.end, point);
        if (end) minutes += journeyMinutes(state, point, end);
      }
      if (minutes < bestMinutes) { best = point; bestMinutes = minutes; }
    }
    return best;
  }
  const location = deliveryLocation(state, quest.start, from);
  if (quest.sourceItem && quest.start?.type === "npc") {
    const localMode = dungeon && !isInsideDungeon(dungeon, location, quest.start) ? outdoorCombat(state) : mode;
    if (!canLootNpc(state.dataset, quest.start.id, level, localMode, quest.level, state.character.race, state.character.reputations)) return null;
  }
  return location;
}

/** The quest offer checks the supplied item before a starter can be consumed. */
function pickupBagStock(state: PlannerState, quest: Quest, level: number): Map<number, number> | null {
  const stock = new Map(state.bagItems);
  if (state.inLog.has(quest.id)) return stock;
  const held = quest.sourceItem || quest.alternateStarterItems ? carriedStarter(state, quest, level) : undefined;
  const starter = held ?? quest.sourceItem;
  const wornStarter = held != null && !stock.has(held) && state.wornExchangeItems.has(held);
  if (starter && !stock.has(starter) && !wornStarter) {
    if (!state.bagSpace.fitsAddition(stock, starter, 1)) return null;
    stock.set(starter, 1);
  }
  if (quest.itemOnAccept && !stock.has(quest.itemOnAccept) &&
      !state.bagSpace.fitsAddition(stock, quest.itemOnAccept, 1)) return null;
  applyPickupItems(stock, quest, starter, state.index.itemCosts.get(quest.id));
  if (wornStarter && held != null) stock.delete(held);
  return state.bagSpace.fits(stock) ? stock : null;
}

/** All pickups in a batch precede its deliveries. Reserve handouts and reusable
 * tools together without counting a later turn-in as room for an earlier pickup. */
function reserveBagPickups(state: PlannerState, stock: Map<number, number>, quest: Quest): Map<number, number> | null {
  const needsKit = quest.dungeonVendorKit && !state.ready.has(quest.id);
  const needsLoot = !state.ready.has(quest.id) && (quest.suppliedBundle || quest.objectives.some(o => o.bagContainer));
  if (!needsKit && !needsLoot && (state.inLog.has(quest.id) || !quest.itemOnAccept && !quest.sourceItem && !quest.alternateStarterItems?.length)) return stock;
  const preview = { ...state, bagItems: stock };
  const after = pickupBagStock(preview, quest, state.level);
  if (!after) return null;
  if (needsKit) for (const id of quest.dungeonVendorKit!.items) after.set(id, Math.max(1, after.get(id) ?? 0));
  if (needsLoot && quest.suppliedBundle) {
    for (const item of bundledTools(quest, after, state.index.objectivesFor(quest))) {
      after.set(item.id, (after.get(item.id) ?? 0) + item.count);
    }
  }
  if (!state.bagSpace.fits(after)) return null;
  return needsLoot ? reserveObjectiveLoot(state, after, quest) : after;
}

function hasContactItem(state: PlannerState, item: number): boolean {
  return state.bagItems.has(item) || !!state.character.equippedTrinkets?.includes(item) || state.wornExchangeItems.has(item);
}

const SHADOWY_POTION = 18802;
const SHADOW_HOLD = { zone: 361, x: 35.4, y: 58.9 };

function shadowHoldPotionPoint(state: PlannerState, from: Point): Location {
  return located(from) && from.zone === SHADOW_HOLD.zone && journeyMinutes(state, from, SHADOW_HOLD) < 3
    ? from : SHADOW_HOLD;
}

/** A resumed trip to the hold may need a refill. Delivering stardust already
 * in the bag to Gorzeeki takes place entirely outside the hold. */
function shadowHoldSupply(state: PlannerState, quest: Quest) {
  if (!quest.jaedenarDisguise || (quest.id === 7625 && state.inLog.has(quest.id) &&
      (state.ready.has(quest.id) || state.bagItems.has(18687)))) return;
  if (state.jaedenarDisguiseUntil && state.jaedenarDisguiseUntil >
      state.minutes + journeyMinutes(state, state.position, SHADOW_HOLD) + 5) return;
  const item = state.dataset.items[SHADOWY_POTION];
  const vendor = state.dataset.npcs[14437];
  const point = vendor?.locations.find(p => located(p) && !state.prefs.excludedZones.includes(p.zone));
  const held = state.bagItems.has(SHADOWY_POTION);
  const copper = held ? 0 : vendorPurchaseCopper(item, 1, 14437);
  const quantity = vendorPurchaseUnits(item, 1);
  if (state.prefs.excludedZones.includes(SHADOW_HOLD.zone) || copper == null ||
      (!held && (!point || state.moneyCopper < copper || !state.bagSpace.fitsAddition(state.bagItems, SHADOWY_POTION, quantity)))) return null;
  return { item, vendor, point, copper, quantity };
}

function prepareShadowHoldVisit(state: PlannerState, quest: Quest): boolean {
  const supply = shadowHoldSupply(state, quest);
  if (supply == null) return supply !== null;
  if (supply.copper && supply.point) {
    moveTo(state, supply.point, "Travel to Gorzeeki Wildeyes");
    state.minutes += AUCTION_PURCHASE_MINUTES;
    addStep(state, { kind: "collect", title: `Buy ${supply.item.name} ×${supply.quantity} from ${supply.vendor.name}`,
      zone: supply.point.zone, x: supply.point.x, y: supply.point.y, npcId: supply.vendor.id,
      questId: quest.id, questName: quest.name, vendorCopper: supply.copper,
      vendorPurchase: { npcId: supply.vendor.id, itemId: SHADOWY_POTION, bagTarget: supply.quantity },
      shoppingItem: { id: SHADOWY_POTION, quantity: supply.quantity, bagTarget: supply.quantity } });
    state.bagItems.set(SHADOWY_POTION, supply.quantity);
  }
  const at = shadowHoldPotionPoint(state, state.position);
  moveTo(state, at, "Travel to Shadow Hold");
  addStep(state, { kind: "use", title: "Drink a Shadowy Potion for the Jaedenar disguise",
    detail: "Keep Taint of Shadow active while speaking to the inhabitants of Shadow Hold.",
    zone: at.zone, x: at.x, y: at.y, sourceItem: SHADOWY_POTION, questId: quest.id, questName: quest.name });
  spendBagItem(state, SHADOWY_POTION, 1);
  state.jaedenarDisguiseUntil = state.minutes + 20;
  return true;
}

function canPickUpQuest(state: PlannerState, quest: Quest, level = state.level, mode = outdoorCombat(state), dungeon?: Dungeon): boolean {
  if (state.character.bagFreeSlots != null && !state.inLog.has(quest.id) &&
      (quest.itemOnAccept || quest.sourceItem || quest.alternateStarterItems?.length) && !pickupBagStock(state, quest, level)) return false;
  if (quest.requiredWrit && !state.bagItems.has(quest.requiredWrit)) return false;
  if (quest.requiredContactItem && !hasContactItem(state, quest.requiredContactItem)) return false;
  if (quest.starterEncounter && state.inLog.has(quest.id) && !state.ready.has(quest.id) && !state.bagItems.has(quest.sourceItem!))
    return planStarterEncounter(state, quest, state.position, level) != null;
  return state.inLog.has(quest.id) || !quest.sourceItem || plannedQuestStart(state, quest, state.position, level, mode, dungeon) != null;
}

function applyPickupItems(stock: Map<number, number>, quest: Quest, starter: number | null | undefined,
  handInItems: ReadonlyMap<number, number> | undefined): void {
  if (starter) {
    const held = stock.get(starter) ?? 0;
    // Using a starter retains that same copy when it must be returned or used as the supplied tool.
    if (starter === quest.itemOnAccept || handInItems?.has(starter)) stock.set(starter, Math.max(1, held));
    else if (held > 1) stock.set(starter, held - 1);
    else stock.delete(starter);
  }
  const supplied = quest.itemOnAccept;
  if (supplied && !stock.has(supplied)) stock.set(supplied, 1);
}

/** Complete the encounter before recording that the starter is in the bags. */
function performStarterEncounter(state: PlannerState, quest: Quest, plan: StarterEncounterPlan): void {
  const encounter = quest.starterEncounter!;
  const reward = quest.sourceItem!;
  const toolName = state.dataset.items[encounter.toolItem].name;
  const rewardName = state.dataset.items[reward].name;
  const boss = state.dataset.npcs[encounter.npc];
  const context = { questId: quest.id, questName: quest.name };
  if (plan.tool) {
    const tool = plan.tool;
    moveTo(state, tool, `Travel to ${zoneName(state.dataset, tool.zone)}`);
    state.minutes += plan.toolMinutes;
    addStep(state, { ...context, kind: "collect", title: `Collect ${toolName}`, detail: itemSourceHint(state.dataset, tool),
      zone: tool.zone, x: tool.x, y: tool.y, z: tool.z, npcId: tool.sourceId, npcName: state.dataset.npcs[tool.sourceId!]?.name,
      shoppingItem: { id: encounter.toolItem, bagTarget: 1 }, xp: plan.toolXp || undefined,
      minCombatLevel: minimumFightLevel(state.dataset, tool.sourceId, outdoorCombat(state), quest.level) });
    addXp(state, plan.toolXp, "mobs");
    state.bagItems.set(encounter.toolItem, 1);
  }
  const { zone, x, y, z } = encounter.location;
  moveTo(state, encounter.location, `Travel to ${zoneName(state.dataset, zone)}`);
  spendBagItem(state, encounter.toolItem, 1);
  state.minutes += plan.fightMinutes;
  const step = addStep(state, { ...context, zone, x, y, z, kind: "collect", title: `Ring the gong and loot ${rewardName}`,
    detail: `${encounter.instruction} If the wristguards do not drop, use another ${toolName} and repeat the fight.`,
    npcId: boss.id, npcName: boss.name, minCombatLevel: plan.minLevel, shoppingItem: { id: reward, bagTarget: 1 } });
  const beforeXp = state.xpTotal;
  for (const enemy of [{ id: boss.id, count: 1 }, ...encounter.adds])
    addQuestKills(state, enemy.id, combatNpcLevel(state.dataset, enemy.id, quest.level), enemy.count, step);
  step.xp = state.xpTotal - beforeXp || undefined;
  state.bagItems.set(reward, 1);
  refreshMaterialReadiness(state);
}

function bundleContents(bundle: NonNullable<Quest["suppliedBundle"]>) {
  return "contents" in bundle ? bundle.contents : [{ id: bundle.item, count: bundle.count }];
}

function bundledTools(quest: Quest, stock: ReadonlyMap<number, number>, objectives: QuestObjective[]) {
  const bundle = quest.suppliedBundle;
  if (!bundle || !stock.has(bundle.id)) return [];
  const remaining = missingQuestItems(objectives, stock);
  const reagents = summonReagentCosts(remaining);
  return bundleContents(bundle).filter(({ id }) => (reagents.get(id) ?? 0) > (stock.get(id) ?? 0) ||
    remaining.some(o => o.actionItems?.includes(id) && !o.actionItems.some(tool => stock.has(tool))));
}

/** Ordinary loot must fit before releasing the box. When taking only some of
 * its contents, leave the box in the projected inventory. */
function stockAfterOpening(space: BagSpace, stock: Map<number, number>, bundle: NonNullable<Quest["suppliedBundle"]>,
  contents: { id: number; count: number }[]): Map<number, number> | null {
  const held = stock.get(bundle.id) ?? 0;
  if (!held || !contents.length) return stock;
  const opened = new Map(stock);
  for (const { id, count } of contents) opened.set(id, (opened.get(id) ?? 0) + count);
  if (!space.fits(opened)) return null;
  if (contents.length === bundleContents(bundle).length) {
    if (held === 1) opened.delete(bundle.id);
    else opened.set(bundle.id, held - 1);
  }
  return opened;
}

function openQuestBundle(state: PlannerState, quest: Quest, contents: { id: number; count: number }[]): boolean {
  const bundle = quest.suppliedBundle;
  if (!bundle || !state.bagItems.has(bundle.id) || !contents.length) return true;
  const stock = stockAfterOpening(state.bagSpace, state.bagItems, bundle, contents);
  if (!stock) return false;
  state.bagItems = stock;
  state.minutes += 0.1;
  addStep(state, {
    kind: "use", title: `Open ${state.dataset.items[bundle.id].name}`,
    detail: contents.map(({ id, count }) => `${state.dataset.items[id].name}${count > 1 ? ` ×${count}` : ""}`).join(", "),
    zone: safeZone(state.dataset, state.position.zone, quest.zone), x: state.position.x ?? undefined, y: state.position.y ?? undefined,
    questId: quest.id, questName: quest.name, shoppingItem: { id: contents[0].id, bagTarget: stock.get(contents[0].id)!,
      ...(bundleContents(bundle).length > 1 && { bundleItems: contents.map(({ id }) => bundleItem(quest, id, stock.get(id)!)) }) },
  });
  return true;
}

/** A bagContainer can also be a spell transformation. Only actual item loot
 * has to fit alongside the source. Reserve the quest's needed contents only. */
function reserveObjectiveLoot(state: PlannerState, stock: Map<number, number>, quest: Quest): Map<number, number> | null {
  if (state.character.bagFreeSlots == null || !quest.objectives.some(o => o.bagContainer)) return stock;
  const remaining = missingQuestItems(state.index.objectivesFor(quest), stock);
  let packed = stock;
  for (const o of remaining) {
    const container = o.bagContainer;
    if (!container || !o.target || !stock.has(container)) continue;
    const fromBox = (id: number) => state.dataset.items[id]?.sources.some(s => s.type === "item" && s.id === container);
    if (!fromBox(o.target)) continue;
    if (packed === stock) packed = new Map(stock);
    packed.set(o.target, (packed.get(o.target) ?? 0) + o.amount);
    // The paladin's satchel supplies the barding and the scryer used in the
    // encounter. Its action accepts the box as a proxy for the unlooted tool.
    for (const action of remaining) {
      if (!action.actionItems?.includes(container) || action.actionItems.some(id => id !== container && stock.has(id))) continue;
      const tools = action.actionItems.filter(id => id !== container && fromBox(id));
      if (tools.length === 1) packed.set(tools[0], Math.max(1, packed.get(tools[0]) ?? 0));
    }
  }
  return packed === stock || state.bagSpace.fits(packed) ? packed : null;
}

function wornTurnInItems(state: PlannerState, quest: Quest): number[] {
  return wornQuestMaterials(quest, state.bagItems, state.wornExchangeItems);
}

function dungeonKitPurchase(state: PlannerState, quest: Quest) {
  const kit = quest.dungeonVendorKit;
  if (!kit || state.ready.has(quest.id) || !state.index.objectivesFor(quest).length) return;
  const missing = kit.items.filter(id => !state.bagItems.has(id));
  if (!missing.length) return;
  if (state.character.bagFreeSlots != null) {
    const stock = pickupBagStock(state, quest, state.level);
    if (!stock) return null;
    for (const id of missing) stock.set(id, 1);
    if (!state.bagSpace.fits(stock)) return null;
  }
  const tools = missing.map(id => ({ id, copper: vendorPurchaseCopper(state.dataset.items[id], 1) ?? Infinity }));
  const cost = tools.reduce((sum, tool) => sum + tool.copper, 0);
  const vendor = state.dataset.npcs[kit.vendor];
  const point = vendor?.locations.find(p => located(p) && !state.prefs.excludedZones.includes(p.zone));
  if (cost > state.moneyCopper || !point || !canSpeakToNpc(state, kit.vendor)) return null;
  return { tools, cost, vendor, point };
}

function questWork(state: PlannerState, quest: Quest, level = state.level, mode = outdoorCombat(state), dungeon?: Dungeon, partialWing = false) {
  if (quest.dungeonVendorKit && dungeonKitPurchase(state, quest) === null) return null;
  if (quest.ridingTrainerFactions && state.knownSpells.has(APPRENTICE_RIDING)) return [];
  // Price a fresh pickup with the tool its giver will hand out. A player who
  // has already accepted and lost the tool must still reacquire it.
  const provided = quest.itemOnAccept;
  const fresh = !state.inLog.has(quest.id);
  const recoverStarter = !fresh && quest.starterEncounter && quest.sourceItem && !state.bagItems.has(quest.sourceItem);
  const starter = fresh && (quest.sourceItem || quest.alternateStarterItems) ? carriedStarter(state, quest, level) ?? quest.sourceItem : undefined;
  const costs = state.index.itemCosts.get(quest.id);
  const keptStarter = starter && costs?.has(starter) && !state.bagItems.has(starter);
  const freshTool = provided && fresh && (quest.suppliedBundle ||
    quest.objectives.some(o => (o.type === "item" && o.target === provided) || o.exchangeInput?.id === provided ||
      o.requiredTool === provided || o.bagContainer === provided || o.actionItems?.includes(provided) || o.farmTool?.items.includes(provided)));
  let stock = state.bagItems;
  const worn = wornTurnInItems(state, quest);
  if (freshTool || keptStarter || recoverStarter || worn.length || (quest.suppliedBundle && state.bagItems.has(quest.suppliedBundle.id))) {
    stock = new Map(state.bagItems);
    if (recoverStarter) stock.set(quest.sourceItem!, 1);
    for (const id of worn) stock.set(id, (stock.get(id) ?? 0) + 1);
    if (freshTool || keptStarter) applyPickupItems(stock, quest, starter, costs);
    if (quest.suppliedBundle) {
      const opened = stockAfterOpening(state.bagSpace, stock, quest.suppliedBundle, bundledTools(quest, stock, state.index.objectivesFor(quest)));
      if (!opened) return null;
      stock = opened;
    }
  }
  let work = state.index.workObjectives(quest, level, mode, dungeon, stock, state.done, state.reputation, state.questWings.get(quest.id), partialWing);
  if (!work || !reserveObjectiveLoot(state, stock, quest)) return null;
  // A lost gathering tool is unnecessary when the route already prefers the
  // auction house. Keep that market choice after omitting the replacement trip.
  if (!quest.objectives.some(o => o.farmTool && o.target != null && canShopForQuestItem(state.dataset, o.target, true))) return work;
  for (const pickup of work.filter(o => o.picksUpReusableTool)) {
    const uses: PlannedObjective[] = work.filter(o => o.requiredTool === pickup.target);
    if (!uses.length || !uses.every(o => o.farmTool && objectiveDestination(state, o, state.position, quest).purchase)) continue;
    work = work.filter(o => o !== pickup).map(o => uses.includes(o) ? { ...o, locations: [], marketOnly: true } : o);
  }
  return work;
}

function canWorkQuest(state: PlannerState, quest: Quest, level = state.level, mode = outdoorCombat(state), dungeon?: Dungeon, withSummons = false, partialWing = false): boolean {
  const disguise = quest.jaedenarDisguise && shadowHoldSupply(state, quest);
  if (disguise === null) return false;
  if (quest.turnInHelpers?.length && !withSummons) return false;
  if (quest.activeParent && state.character.bagFreeSlots != null && state.dataset.questById.get(quest.activeParent)?.suppliedBundle) {
    // The Warsong couriers check room for their signed replies before taking
    // the report. Keep previous replies in the trial until the parent hand-in.
    const stock = new Map(state.bagItems);
    for (const reward of quest.rewardItems) {
      if (!reward.choice) stock.set(reward.id, (stock.get(reward.id) ?? 0) + reward.count);
    }
    if (!state.bagSpace.fits(stock)) return false;
  }
  if (state.ready.has(quest.id)) return true;
  if (quest.ridingTrainerFactions && !state.knownSpells.has(APPRENTICE_RIDING)) {
    // Paladins and warlocks can earn the skill with their class mount. Keep their gold.
    if ([2, 9].includes(state.character.class) && !canSummonForRiding(state)) return false;
    if (!canSummonForRiding(state) && state.moneyCopper < ridingPrice(state, quest.ridingTrainerFactions)) return false;
  }
  if (!canPickUpQuest(state, quest, level, mode, dungeon)) return false;
  const objectives = questWork(state, quest, level, mode, dungeon, partialWing);
  if (!objectives) return false;
  // The first quest's normal use objective already includes the potion lot.
  let remainingCopper = state.moneyCopper - (disguise && quest.id !== 7623 ? disguise.copper : 0);
  return objectives.every(o => {
    if (o.type === "talk" && !canSpeakToNpc(state, o.target)) return false;
    if (o.supplierQuest && o.exchangeInput && (state.bagItems.get(o.exchangeInput.id) ?? 0) < Math.ceil(o.amount * o.exchangeInput.perItem)) return false;
    if (o.supplierQuest && dungeon && !o.exchangeInput) return false; // An instance clear cannot supply an outdoor quest reward.
    if (o.summonQuest && !withSummons) return false;
    if (o.type === "reputation") return true;
    const market = o.type === "item" && o.target != null && canShopForQuestItem(state.dataset, o.target, !!o.locations.length);
    // Work inside a selected instance can be covered by its dungeon run.
    // Outdoor work requires a real destination, including any auction or assembly alternative.
    if (dungeon && !o.locations.length && canDoUnmappedInstanceObjective(state.dataset, dungeon, o, level,
      quest.level, state.character.race, state.character.reputations, state.character.professions, state.character)) return true;
    if (!market && o.locations.length && !o.locations.some(p => p.source === "vendor")) return true;
    const { location, purchase } = objectiveDestination(state, o, state.position, quest, remainingCopper);
    remainingCopper -= purchase?.copper ?? Number(purchase?.kind === "auction");
    return location != null;
  });
}

function expectedLootYield(location?: Location | null): number {
  const rate = location?.chance;
  if (rate != null && rate > 0) return rate;
  // A placed quest object can be collected in one interaction. Use the
  // unknown-yield estimate for an unrated random treasure chest or mob.
  return location?.source === "interact" || (location?.source === "object" && !location.randomLoot) ? 1 : 0.35;
}

function expectedAttempts(amount: number, location?: Location | null): number {
  if (location?.dropQuantity && location.reportedChance)
    return Math.max(1, expectedStacks(amount, location.dropQuantity) / location.reportedChance);
  return Math.max(1, amount / expectedLootYield(location));
}

function chestRespawnAt(dataset: Dataset, point: Location) {
  if (point.source !== "object" || point.sourceId == null || point.instanceEntrance) return;
  return dataset.objects?.[point.sourceId]?.locations.find(p =>
    p.zone === point.zone && p.x === point.x && p.y === point.y && (p.z == null || point.z == null || p.z === point.z))?.chestRespawn;
}

function lootRespawnWaitMinutes(state: PlannerState, point: Location, kills: number, secondsPerPull: number,
  item?: number | null, amount?: number, requiredKills = 0, postKillSeconds = 0): number {
  if (point.source === "object" && amount != null && !state.index.dungeonAt(point)) {
    const chest = chestRespawnAt(state.dataset, point);
    if (!chest) return 0;
    // A successful open can yield a stack; the catalog does not generally
    // establish its distribution. Keep the optimistic first-drop bound.
    return lootIdleMinutes(amount, expectedLootYield(point), false, chest.slots, chest.seconds, secondsPerPull);
  }
  const pocket = point.source === "pickpocket";
  if ((!pocket && point.source !== "npc") || point.sourceId == null ||
    point.instanceEntrance || (!pocket && state.index.dungeonAt(point))) return 0;
  const npc = state.dataset.npcs[point.sourceId];
  if (!npc) return 0;
  // Charge the same successful drops as the fight estimate. Even a single
  // missing piece requires one full drop.
  let drops = amount, rate = point.chance;
  if (point.dropQuantity && point.reportedChance && amount != null) {
    drops = expectedStacks(amount, point.dropQuantity);
    rate = point.reportedChance;
  }
  const shared = sharedCampAt(state.dataset, point);
  if (shared && !pocket) {
    const alternatives = point.sharedLootNpcs ?? [];
    const unitDrop = !point.skinningSkill && [point.sourceId, ...alternatives].every(id => dropsOneAtATime(item, id));
    return sharedFarmDelay(shared, point.sourceId, alternatives, kills, secondsPerPull, postKillSeconds,
      rate || expectedLootYield(point), drops, unitDrop, requiredKills);
  }
  if (Math.max(kills, requiredKills) <= 1) return 0;
  const waypoint = npc.locations.find(loc => loc.zone === point.zone && loc.x === point.x && loc.y === point.y);
  const rare = npc.rank != null && npc.rank >= 2 && npc.rank <= 4;
  // A mapped pull establishes one opportunity. Credit additional simultaneous spawns
  // only where we have a local count. Several sightings can belong to the same patrol.
  const slots = rare ? 1 : shared ?
    Math.max(1, Math.floor(shared.slots * shared.entries.filter(id => id === point.sourceId).length / shared.entries.length)) :
    waypoint?.lootSpawns ?? 1;
  // Typical outdoor reference timers in the shipped catalog when this NPC has none.
  // Classic pockets refill in about ten minutes while the creature stays alive.
  // The first mob in a cleared wave is already dead during its Skinning cast.
  const respawn = (pocket ? 600 : npc.respawnSeconds ?? medianRareRespawn[npc.rank ?? 0] ?? DEFAULT_RESPAWN_SECONDS) - postKillSeconds;
  if (respawn <= (slots - 1) * secondsPerPull) return 0;
  if (slots === 1 && requiredKills <= 1) return respawnIdleMinutes(kills, slots, respawn, secondsPerPull);
  if (drops != null && rate != null && rate > 0 && rate < 1) {
    return lootIdleMinutes(drops, rate, pocket || (drops > 1 && !point.skinningSkill && dropsOneAtATime(item, point.sourceId)),
      slots, respawn, secondsPerPull, requiredKills);
  }
  return respawnIdleMinutes(Math.max(kills, requiredKills), slots, respawn, secondsPerPull);
}

function skinningSeconds(state: PlannerState, location?: Location | null): number {
  if (!location?.skinningSkill || location.source !== "npc") return 0;
  // Classic spells 8613, 8617, 8618 and 10768 use the trained rank.
  // Older profiles missing the cap get the longer, three-second cast.
  const cap = state.character.professions.find(p => p.id === 393)?.max;
  return cap === 75 ? 2 : cap === 150 ? 2.5 : 3;
}

function personalPullSeconds(state: PlannerState, npcId: number | null | undefined, point?: Location | null) {
  if (!state.farmPace || point?.instanceEntrance || point?.skinningSkill || (point && state.index.dungeonAt(point))) return;
  return farmSeconds(state.farmPace, state.dataset, npcId, state.level);
}

function lootAttemptSeconds(state: PlannerState, questLevel: number, location?: Location | null): number {
  if (location?.source === "object" || location?.source === "fishing" || location?.source === "interact" || location?.source === "pickpocket") return 21;
  const mobLevel = combatNpcLevel(state.dataset, location?.sourceId, questLevel);
  const measured = location?.source === "npc" && personalPullSeconds(state, location.sourceId, location);
  return measured || 8 + Math.max(0, mobLevel - state.level);
}

function sourceWorkMinutes(state: PlannerState, questLevel: number, amount: number, location?: Location | null, item?: number | null): number {
  if (location?.source === "vendor") return AUCTION_PURCHASE_MINUTES;
  const attempts = expectedAttempts(amount, location);
  const cast = skinningSeconds(state, location);
  const seconds = lootAttemptSeconds(state, questLevel, location) + cast;
  return attempts * seconds / 60 + (location ? lootRespawnWaitMinutes(state, location, attempts, seconds, item, amount, 0, cast) : 0);
}

function pickupMinutes(state: PlannerState, quest: Quest, location: QuestStart): number {
  if (isBagPickup(location)) return 0.2;
  // A held starter is used at the player's location, which has no loot source.
  return 0.2 + (quest.sourceItem && location.source ? sourceWorkMinutes(state, quest.level, 1, location) : 0);
}

function pickupTripMinutes(state: PlannerState, quest: Quest, from: Point, start: QuestStart, elapsed = 0): number {
  return start.encounterPlan ? start.encounterPlan.tripMinutes + 0.2 :
    journeyMinutes(state, from, start, elapsed) + pickupMinutes(state, quest, start);
}

function starterMobXp(state: PlannerState, quest: Quest, location: QuestStart): number {
  if (location.encounterPlan) return location.encounterPlan.fightXp + location.encounterPlan.toolXp;
  if (isBagPickup(location)) return 0;
  return quest.sourceItem && location.source === "npc"
    ? farmXp(state, combatNpcLevel(state.dataset, location.sourceId, quest.level), expectedAttempts(1, location)) : 0;
}

function itemSourceHint(dataset: Dataset, point: Location | null): string | undefined {
  if (!point) return;
  if (point.source === "pickpocket" && point.sourceId != null) {
    return `Use Stealth and Pick Pocket on ${dataset.npcs[point.sourceId]?.name ?? "the marked target"}`;
  }
  if (point.source === "fishing") {
    const site = point.sourceId != null ? dataset.objects[point.sourceId]?.name : undefined;
    if (site && !site.endsWith(" Fishing Location")) return `Equip a fishing pole and cast into a ${site}`;
    return "Equip a fishing pole and cast in the marked waters";
  }
  if (point.source === "object") {
    const name = point.sourceId != null && dataset.objects[point.sourceId]?.name;
    const pool = chestRespawnAt(dataset, point)?.pooled ? " · Search the nearby spawn sites" : "";
    if (point.randomLoot) return `Possible loot from ${name || "a treasure chest"} (drop rate unknown)${pool}`;
    if (point.chance != null && point.chance > 0 && point.chance < 1) return `Possible loot from ${name || "a ground spawn"}${pool}`;
    return [(name ? `Gather from ${name}` : "Gather from ground spawns") + pool, point.instruction].filter(Boolean).join(" · ");
  }
  if (point.source === "npc" && point.sourceId != null) {
    const names = [point.sourceId, ...(point.sharedLootNpcs ?? [])].map(id => dataset.npcs[id]?.name).filter(Boolean);
    if (names.length) return (point.skinningSkill ? "Skin " : "Loot from ") + names.join(" or ");
  }
}

function usesEstimatedDropRate(point: Location, amount: number): boolean {
  return amount > 1 && (point.source === "npc" || point.source === "pickpocket") && !(point.chance && point.chance > 0);
}

const estimatedDropNote = "Farm time uses an estimated drop rate.";

/** Apply the XP curve as a long farm levels the character and its mobs turn grey. */
function farmXp(state: PlannerState, mobLevel: number, kills: number): number {
  let level = state.level;
  let xp = state.xp;
  let earned = 0;
  while (kills > 0 && level < 60) {
    const perKill = mobXp(level, mobLevel);
    if (perKill <= 0) break;
    const threshold = xpForLevel(state.dataset.meta, level);
    const count = threshold > 0 ? Math.min(kills, Math.max(1, Math.ceil((threshold - xp) / perKill))) : kills;
    earned += count * perKill;
    kills -= count;
    xp += count * perKill - threshold;
    level++;
  }
  return Math.round(earned);
}

/** An unmapped sighting can look artificially cheap when the planner has to price
 * its approach in a straight line. For one corpse, use a nearby witnessed site
 * for the same drop when the journey to it is mapped. Keep a mob already in reach. */
function hasMappedLootAlternative(state: PlannerState, objective: QuestObjective, from: Point, point: Location): boolean {
  if (!state.dataset.terrain || !located(from) || objective.amount !== 1 || objective.locations.length < 2 ||
      point.source !== "npc" || !point.sourceId || point.instanceEntrance || point.skinningSkill) return false;
  const nearby = objective.locations.filter(other => other !== point && other.source === "npc" && other.observedLoot &&
    other.sourceId === point.sourceId && other.zone === point.zone && other.area === point.area &&
    !other.instanceEntrance && !other.skinningSkill && (other.chance ?? 0) >= (point.chance ?? 0) &&
    zoneDistance(state.dataset, point.zone, point, other) <= 420);
  if (!nearby.length || terrainWalkDistance(state.dataset, point, point) !== undefined ||
      sameQuestCamp(state.dataset, from, point)) return false;
  return nearby.some(other => {
    const journey = chooseJourney(state, from, other);
    if (!Number.isFinite(journey.minutes)) return false;
    const legs = journey.legs;
    return legs ? Number.isFinite(terrainWalkDistance(state.dataset, from, legs[0].from)) &&
      Number.isFinite(terrainWalkDistance(state.dataset, legs[legs.length - 1].to, other))
      : Number.isFinite(journey.walk.terrainYards);
  });
}

function objectiveDestination(state: PlannerState, objective: QuestObjective, from: Point, quest: Quest, remainingCopper = state.moneyCopper): ObjectiveDestination {
  const questLevel = quest.level;
  // Choosing a new start cannot relocate an escort already in progress.
  if ((objective.followNpc || objective.leadFollower) && state.request.startPosition && state.inLog.has(quest.id) &&
      (!located(state.request.character) || !sameMapPosition(state.request.character, state.request.startPosition)) &&
      state.character.questLog.some(entry => carriedQuestId(state.dataset, entry, state.character) === quest.id)) {
    return { location: null };
  }
  if (objective.leadFollower && state.inLog.has(quest.id) &&
      (!located(state.character) || from.zone !== state.character.zone || !objective.locations.some(p => p.zone === from.zone))) {
    // A live companion cannot be resumed from another map. The hand-in after
    // the follower reaches its destination can still be in a different zone.
    return { location: null };
  }
  if (objective.followNpc) {
    // The escort sets the player's movement. This position only prices the onward trip.
    const start = deliveryLocation(state, quest.start, from);
    if (!start || state.prefs.excludedZones.includes(start.zone)) return { location: null };
    if (!state.inLog.has(quest.id)) return { location: start };
    // A running escort can only be resumed from the synced character's opening
    // position. An unrelated errand cannot be followed by a jump back to the NPC.
    const player = state.character;
    if (state.steps.length || !located(player) || player.zone !== start.zone || from.zone !== player.zone ||
        from.x !== player.x || from.y !== player.y) return { location: null };
    // Even running the entire timed event at normal speed cannot put the actor
    // farther from the cage than this. A distant player cannot still be following.
    if (objective.eventMinutes && zoneDistance(state.dataset, start.zone, start, player) > objective.eventMinutes * 420) {
      return { location: null };
    }
    return { location: player };
  }
  if (objective.type === "assemble" && !objective.locations.length) {
    // Bag assembly works anywhere, including at the recipient when a synced
    // character's position is unavailable.
    return { location: located(from) ? from : deliveryLocation(state, quest.end, from) };
  }
  if (objective.type !== "item" || objective.target == null) return { location: bestObjectiveLocation(objective, from, spawnTravel(state)) };
  const item = state.dataset.items[objective.target];
  // A paid hand-in still needs its fee after the materials are acquired.
  const suppliesBudget = remainingCopper + Math.min(0, quest.rewardMoney ?? 0);
  const canBuy = !objective.itemAction && canShopForQuestItem(state.dataset, objective.target, !!objective.locations.length);
  let best: ObjectiveDestination = { location: null };
  let bestMinutes = Infinity;
  let nearbyVendor: ObjectiveDestination | undefined;
  let vendorMinutes = Infinity;
  // For a single delivery, a fast drop on the wrong side of a one-way
  // barrier (e.g. the Kor Gem) must not crowd out a usable source.
  const returnTo = objective.locations.length > 1 && quest.objectives.length === 1 &&
    quest.objectives[0].target === objective.target && quest.end?.locations.length === 1
    ? quest.end.locations[0] : undefined;
  function consider(point: Location, workMinutes: number, purchase?: ObjectiveDestination["purchase"]) {
    // Even an instant journey could not improve on the current source.
    const compareFundedVendor = best.purchase?.kind === "auction" && purchase?.kind === "vendor" &&
      purchase.copper != null && state.character.moneyCopper != null;
    const cutoff = bestMinutes + (compareFundedVendor ? AUCTION_PURCHASE_MINUTES : 0);
    if (best.location && workMinutes > cutoff) return;
    let minutes = journeyMinutes(state, from, point) + workMinutes;
    if (returnTo && minutes <= cutoff && !Number.isFinite(journeyMinutes(state, point, returnTo, minutes))) {
      minutes = Infinity;
    }
    if (!best.location || minutes < bestMinutes) {
      best = { location: point, workMinutes, purchase };
      bestMinutes = minutes;
    } else if (compareFundedVendor && minutes <= cutoff && minutes < vendorMinutes) {
      // Allow up to the estimated 30-second shopping interaction to avoid an
      // unverified listing when a known, affordable vendor is nearly as close.
      nearbyVendor = { location: point, workMinutes, purchase };
      vendorMinutes = minutes;
    }
  }
  // A loose drop can fit when a full vendor pack cannot. Both still require
  // space for the actual deliverable before the quest can be handed in.
  if ((canBuy || objective.locations.some(p => p.source === "vendor")) &&
      !state.bagSpace.fitsAddition(state.bagItems, objective.target, objective.amount)) return best;
  if (canBuy && (state.character.moneyCopper == null || suppliesBudget > 0)) {
    const auction = nearestAuctionHouse(state.dataset, state.character, from, state.prefs.excludedZones,
      point => journeyMinutes(state, from, point), state.reputation);
    if (auction) consider(auction.location, AUCTION_PURCHASE_MINUTES, { kind: "auction", name: auction.house.name });
  }
  for (const point of objective.locations) {
    // workObjectives has already screened these sources for combat, access and stock.
    if (point.source === "vendor" && point.sourceId != null) {
      if (!state.bagSpace.fitsAddition(state.bagItems, objective.target, vendorPurchaseUnits(item, objective.amount))) continue;
      if (!canBuyQuestItem(item, objective.amount, state.character.reputations, state.reputation, state.merchantsFavor) || !canSpeakToNpc(state, point.sourceId)) continue;
      const standing = vendorPurchaseStanding(item, point.sourceId, state.dataset.npcs[point.sourceId]?.reputationFaction, state.character, state.reputation);
      const copper = vendorPurchaseCopper(item, objective.amount, point.sourceId, standing);
      const unverifiedPrice = !!item?.vendorCopperSellers && copper == null;
      if (state.character.moneyCopper != null && (unverifiedPrice || (copper != null && copper > suppliesBudget))) continue;
      const name = state.dataset.npcs[point.sourceId]?.name ?? "the vendor";
      const maxCount = item?.sources.find(source => source.type === "vendor" && source.id === point.sourceId)?.maxCount;
      consider(point, AUCTION_PURCHASE_MINUTES, { kind: "vendor", name, maxCount, copper, standing, unverifiedPrice });
    } else {
      if (MARKET_CRAFTS.has(objective.target) && !hasLootEvidence(point)) continue;
      if (hasMappedLootAlternative(state, objective, from, point)) continue;
      consider(point, sourceWorkMinutes(state, questLevel, objective.amount, point, objective.target));
    }
  }
  if (best.purchase?.kind === "auction" && nearbyVendor) best = nearbyVendor;
  if (best.location) {
    const point = best.location;
    best.xp = point.source === "fight" && objective.summonQuest
      ? farmXp(state, combatNpcLevel(state.dataset, point.sourceId, questLevel), 1) : point.source === "npc"
      ? farmXp(state, combatNpcLevel(state.dataset, point.sourceId, questLevel), expectedAttempts(objective.amount, point))
      : 0;
  }
  return best;
}

function targetLevelFor(state: PlannerState, quest: Quest, objective: QuestObjective, location?: Location | null): number {
  const npcId = objective.type === "creature" || objective.type === "killcredit" ? objective.target :
    location?.source === "npc" ? location.sourceId : null;
  return combatNpcLevel(state.dataset, npcId ?? null, quest.level);
}

function objectiveWorkMinutes(state: PlannerState, quest: Quest, objective: QuestObjective, location?: Location | null): number {
  if (objective.eventMinutes != null) return objective.eventMinutes;
  if (objective.returnEachTo && location) {
    const back = sameZoneWalk(state.dataset, location, objective.returnEachTo) / 420;
    const out = sameZoneWalk(state.dataset, objective.returnEachTo, location) / 420;
    return objective.amount * (back + 0.35) + (objective.amount - 1) * out;
  }
  const difference = Math.max(0, targetLevelFor(state, quest, objective, location) - state.level);
  if (isKillObjective(objective)) {
    const pull = personalPullSeconds(state, objective.target, location) ?? 8 + difference * 1.2;
    return ((objective.amount || 1) * pull) / 60;
  }
  if (objective.type === "item") {
    return sourceWorkMinutes(state, quest.level, objective.amount, location, objective.target);
  }
  if (objective.type === "object") return 1.1;
  if (objective.type === "talk") return 0.35;
  return 0.8;
}

function objectiveMobXp(state: PlannerState, quest: Quest, objective: PlannedObjective, location?: Location | null): number {
  if (!isKillObjective(objective) && objective.type !== "item") return 0;
  if (objective.type === "item") {
    return location?.source === "npc"
      ? farmXp(state, targetLevelFor(state, quest, objective, location), expectedAttempts(objective.amount, location))
      : 0;
  }
  const mobLevel = targetLevelFor(state, quest, objective, location);
  const count = objective.amount || 1;
  if (objective.type === "creature" && !objective.unverifiedKills) return farmXp(state, mobLevel, count);
  return Math.round(mobXp(state.level, mobLevel) * count);
}

/** Pay required kills. A loot step already includes its estimated combat XP. */
function addQuestKills(state: PlannerState, target: number | null, mobLevel: number, count: number, card: GuideStep, source: "slay" | "loot" = "slay"): void {
  const mob = target != null ? state.index.killAwards.get(target) : null;
  const side = mob ? raceInfo(state.dataset, state.character.race)?.faction : undefined;
  for (let i = 0; i < count; i++) {
    if (mob) {
      for (const [id, points] of killStandings(mob, state.reputation, state.level, side)) {
        const current = state.reputation.get(id) ?? 0;
        // A +5 cartel kill yields +2 or +3 to siblings. A minimum count
        // can only promise the smaller whole-number award for each corpse.
        const gain = source === "loot" ? Math.floor(points - current) : points - current;
        recordPayout(state, id, gain, `kill/${mob.creatureId}`, mob.name, card);
        state.reputation.set(id, current + gain);
      }
    }
    if (source === "slay" && state.level < 60) addXp(state, mobXp(state.level, mobLevel), "mobs");
  }
}

function reputationGainFor(state: PlannerState, quest: Quest): number {
  let gain = 0;
  for (const reward of quest.reputationRewards ?? []) {
    if (!questRewardApplies(reward, state)) continue;
    if (!state.repFactions.has(reward.faction)) continue;
    const target = state.repTargets.get(reward.faction);
    if (target && (state.reputation.get(reward.faction) ?? 0) >= standingPoints(target)) continue;
    if (reward.amount > 0) gain += questRewardAmount(reward, state.character.diplomatRank);
  }
  return gain;
}

function addReputationRewards(state: PlannerState, rewards: Quest["reputationRewards"], ceiling = Infinity,
  sourceKey?: string, name?: string, card?: PayoutCard, count = 1): void {
  for (const reward of rewards ?? []) {
    if (!questRewardApplies(reward, state)) continue;
    const current = state.reputation.get(reward.faction) ?? 0;
    const perTurnIn = questRewardAmount(reward, state.character.diplomatRank);
    const payable = reward.standingBelow != null && perTurnIn > 0
      ? Math.min(count, Math.ceil((reward.standingBelow - current) / perTurnIn)) : count;
    const amount = perTurnIn * payable;
    const gain = amount > 0 ? Math.min(amount, Math.max(0, ceiling - current)) : amount;
    const after = clampReputation(current + gain);
    if (sourceKey && name) recordPayout(state, reward.faction, after - current, sourceKey, name, card);
    state.reputation.set(reward.faction, after);
  }
}

function refreshMaterialReadiness(state: PlannerState): void {
  for (const id of state.ready) {
    const costs = state.index.itemCosts.get(id);
    if (!costs) continue;
    const quest = state.dataset.questById.get(id);
    if (quest && missingTurnInMaterials(quest, costs, state.bagItems, state.wornExchangeItems).size) state.ready.delete(id);
  }
}

function spendBagItem(state: PlannerState, item: number, needed: number): void {
  const left = (state.bagItems.get(item) ?? 0) - needed;
  if (left > 0) state.bagItems.set(item, left);
  else state.bagItems.delete(item);
}

function completeQuestRewards(state: PlannerState, quest: Quest, delivery?: RepeatableQuest, card?: PayoutCard): void {
  const skill = ridingReward(quest);
  if (skill) state.knownSpells = new Set(state.knownSpells).add(skill).add(APPRENTICE_RIDING);
  if (quest.rewardSpell && state.index.gateSpells.has(quest.rewardSpell))
    state.knownSpells = new Set(state.knownSpells).add(quest.rewardSpell);
  state.moneyCopper += quest.rewardMoney ?? 0;
  const opened = new Set<number>();
  const objectives = state.index.objectivesFor(quest);
  if (!state.ready.has(quest.id) && objectives.some(o => o.summonReagents)) {
    const remaining = missingQuestItems(objectives, state.bagItems);
    for (const [id, needed] of summonReagentCosts(remaining)) spendBagItem(state, id, needed);
  }
  for (const objective of objectives) {
    if (objective.bagContainer && objective.target != null && (state.bagItems.get(objective.target) ?? 0) < objective.amount)
      opened.add(objective.bagContainer);
    if (objective.exchangeInput && !(objective.pickLock && canPickChestLock(objective.pickLock.rank, state.bagItems, state.character))) {
      const held = objective.type === "item" && objective.target != null ? state.bagItems.get(objective.target) ?? 0 : 0;
      const missing = Math.max(0, objective.amount - held);
      spendBagItem(state, objective.exchangeInput.id, Math.ceil(objective.exchangeInput.perItem * missing));
    }
    if (objective.assemblyParts && (objective.type !== "item" || (objective.target != null && !state.bagItems.has(objective.target)))) {
      for (const id of objective.assemblyParts) spendBagItem(state, id, 1);
    }
  }
  for (const container of opened) spendBagItem(state, container, 1);
  const worn = wornTurnInItems(state, quest);
  if (worn.length) {
    const remaining = new Set(state.wornExchangeItems);
    for (const id of worn) remaining.delete(id);
    state.wornExchangeItems = remaining;
  }
  const costs = state.index.itemCosts.get(quest.id);
  if (costs && state.bagItems.size) for (const [item, needed] of costs) spendBagItem(state, item, needed);
  for (const reward of quest.rewardItems) {
    if (!reward.choice && reward.count > 0 && state.index.questMaterials.has(reward.id)) {
      state.bagItems.set(reward.id, (state.bagItems.get(reward.id) ?? 0) + reward.count);
    }
  }
  if (costs) refreshMaterialReadiness(state);
  const source = state.repSources.get(quest.id);
  const schedule = (delivery ?? source)?.schedule;
  const key = `${schedule && schedule !== "once" ? "delivery" : "quest"}/${quest.id}`;
  const rewards = source?.rewards ?? quest.reputationRewards;
  const accessibleBefore = rewards.map(r => (state.reputation.get(r.faction) ?? 0) >= 0);
  addReputationRewards(state, rewards, source?.farm?.ceiling, key, quest.name, card);
  if (rewards.some((r, i) => accessibleBefore[i] !== ((state.reputation.get(r.faction) ?? 0) >= 0))) {
    state.contactStandingChanges = new Set(state.contactStandingChanges).add(quest.id);
  }
  if (source) state.repTurnIns.set(quest.id, (state.repTurnIns.get(quest.id) ?? 0) + 1);
}

function deliveryLocation(state: PlannerState, ref: EntityRef | null, from: Point | null = state.position): Location | null {
  if (!ref) return null;
  if (!state.prefs.excludedZones.length) {
    const point = bestLocation(ref, from, spawnTravel(state));
    return point?.zone ? point : null;
  }
  const locations = ref.locations.filter(loc => loc.zone && !state.prefs.excludedZones.includes(loc.zone));
  if (ref.locations.length && !locations.length) return null;
  const end = bestLocation({ ...ref, locations }, from, spawnTravel(state));
  return end?.zone && !state.prefs.excludedZones.includes(end.zone) ? end : null;
}

function deliveryLimit(source: RepeatableQuest): number {
  if (source.schedule === "once" || source.schedule === "daily") return 1;
  return source.maxTurnInsPerReset ?? (source.farm || source.carriedAlternative ? Infinity : ESTIMATED_DELIVERY_LIMIT);
}

function deliveryDungeon(state: PlannerState, record: RepeatableQuest): Dungeon | undefined {
  if (record.libraryBook) {
    // The Gordok Commons are north; the Capital Gardens / Athenaeum share the
    // west approach. A selection of the entire dungeon covers either door.
    const all = state.index.dungeons.some(d => d.id === 2557);
    const allowed = all ? state.dataset.dungeons : state.index.dungeons;
    const entrances = allowed.flatMap(d => [10022, 10023, 10025].includes(d.id) && state.level >= d.levelMin - 1 &&
      located(d.entrance) && !state.prefs.excludedZones.includes(d.entrance.zone)
      ? [{ dungeon: d, minutes: journeyMinutes(state, state.position, d.entrance) }] : []);
    return entrances.sort((a, b) => a.minutes - b.minutes)[0]?.dungeon;
  }
  const id = record.farm?.dungeonId;
  if (!id) return;
  const wing = state.dataset.dungeonById.get(id);
  // A selection of the complete dungeon covers its wings. The other Dire
  // Maul wings do not contain Knot, even though the display names coincide.
  if (wing && state.index.dungeons.some(d => d.quests.includes(record.id) &&
      (d.id === id || d.id === state.dataset.questById.get(record.id)?.area))) return wing;
}

function farmEnd(state: PlannerState, record: RepeatableQuest, dungeon?: Dungeon): Location | null {
  if (!record.farm?.dungeonId) return deliveryLocation(state, record.end);
  if (!dungeon || state.level < dungeon.levelMin - 1 ||
    !record.end?.locations.some(p => dungeon.areas.includes(p.area ?? p.zone))) return null;
  const { zone, x, y } = dungeon.entrance;
  return zone && x != null && y != null && !state.prefs.excludedZones.includes(zone) ? { zone, x, y } : null;
}

type DeliveryPull = Location & { respawnSeconds?: number };

function farmInputLocations(state: PlannerState, quest: Quest, record: RepeatableQuest, dungeon?: Dungeon): DeliveryPull[] {
  const objective = quest.objectives.find(o => o.type === "item" && o.target === record.farm?.item);
  if (!objective) return [];
  if (objective.lootAfterQuest && !state.done.has(objective.lootAfterQuest)) return [];
  if (objective.farmTool && !ownedFarmTool(objective, state.bagItems, state.character)) return [];
  const outdoor = outdoorCombat(state);
  const points = eligibleItemLocations(state.dataset, objective, state.level, dungeon ? "dungeon" : outdoor,
    quest.level, state.character.race, state.prefs.excludedZones, dungeon ? { dungeon, outdoor } : undefined, state.character.reputations, state.character.professions, state.character, state.reputation);
  const eligible = points.filter(p => (p.source === "object" || p.source === "npc") && p.chance != null && p.chance > 0 &&
    (dungeon ? dungeon.areas.includes(p.area ?? p.zone) : p.zone === quest.zone));
  if (!record.farm?.pulls) return eligible;
  const bySource = new Map(eligible.map(p => [p.sourceId, p]));
  return record.farm.pulls.flatMap(p => {
    const loot = bySource.get(p.sourceId);
    return loot ? [{ ...p, source: loot.source, chance: loot.chance }] : [];
  });
}

function reputationQuestAllowed(state: PlannerState, quest: Quest, acquiringInputs = false, record = state.repSources.get(quest.id), summoning = false): boolean {
  if (quest.jaedenarDisguise && shadowHoldSupply(state, quest) === null) return false;
  if (state.inLog.has(quest.id) && (state.unmeasuredTimers.has(quest.id) ||
    (state.importedDeadlines.get(quest.id) ?? Infinity) <= state.minutes)) return false;
  if (quest.liveTurnIn) return false;
  if (quest.rewardMoney < -state.moneyCopper) return false;
  if (quest.requiredParcel && state.inLog.has(quest.id) && !state.bagItems.has(quest.requiredParcel) && !state.wornExchangeItems.has(quest.requiredParcel)) return false;
  // Offers and hand-ins require at least a Neutral reaction on both sides.
  // The actual contact can be neutral even when the faction paying the reward hates the player.
  if (quest.requiredContactItem) {
    if (!hasContactItem(state, quest.requiredContactItem)) return false;
  } else {
    if (quest.end?.type === "npc" && !canSpeakToNpc(state, quest.end.id)) return false;
    if (!state.inLog.has(quest.id) && !quest.sourceItem && !carriedStarter(state, quest) &&
      quest.start?.type === "npc" && !canSpeakToNpc(state, quest.start.id)) return false;
  }
  if (!state.inLog.has(quest.id) && (state.index.unusableLogQuests.has(quest.id) || state.index.uncertainHistory.has(quest.id))) return false;
  if (!state.inLog.has(quest.id) && quest.requiredSkill && !state.character.professions.some(p =>
    p.id === quest.requiredSkill && p.skill >= (quest.requiredSkillValue || 1))) return false;
  // The offering belongs to the encounter. Its materials must not be spent
  // by an independent XP or reputation candidate while its parent is open.
  if (!summoning && state.index.summonHelpers.has(quest.id)) return false;
  if (slotsForPickup(state, quest) > freeQuestSlots(state)) return false;
  if (quest.activeParent && !state.inLog.has(quest.activeParent)) return false;
  if (!state.inLog.has(quest.id)) {
    if (quest.timeLimit && ((state.importedDeadlines.get(0) ?? 0) > state.minutes ||
      [...state.inLog].some(id => (state.importedDeadlines.get(id) ??
        (state.dataset.questById.get(id)?.timeLimit ? Infinity : 0)) > state.minutes))) return false;
    if (quest.liveOffer) return false;
    if (quest.offeredAtTurnIn) {
      const last = state.steps.at(-1);
      if (last?.kind !== "turnin" || last.questId !== quest.offeredAtTurnIn) return false;
    }
    if (quest.requiredSpell && (quest.requiredSpell > 0 ? !state.knownSpells.has(quest.requiredSpell) : state.knownSpells.has(-quest.requiredSpell))) return false;
    if (quest.unavailableSpells?.some(id => state.knownSpells.has(id) || !state.character.checkedSpells?.includes(id))) return false;
    if (quest.excludedArtisanSkills?.some(id => state.character.professions.some(p => p.id === id && (!p.max || p.max >= 300)))) return false;
    if (quest.unavailableWhileActive && (state.inLog.has(quest.unavailableWhileActive) || state.index.unusableLogQuests.has(quest.unavailableWhileActive))) return false;
    if (quest.pickupWhileActive && !state.inLog.has(quest.pickupWhileActive)) return false;
    if (quest.availableAfterStarting && !state.inLog.has(quest.availableAfterStarting) && !state.done.has(quest.availableAfterStarting)) return false;
    if (quest.unavailableAfter && (state.done.has(quest.unavailableAfter) || state.index.uncertainHistory.has(quest.unavailableAfter))) return false;
  }
  // Missing objective IDs do not make a quest an instant delivery. The live
  // log can still confirm that this character has finished the outstanding work.
  if ((quest.unresolvedRequirements?.length || quest.routeRestriction) && !state.ready.has(quest.id)) return false;
  if (state.delayedQuestIds?.has(quest.id) && state.level < state.prefs.targetLevel) return false;
  if (quest.requiredWrit && !state.bagItems.has(quest.requiredWrit)) return false;
  if (!passesRepGate(state.reputation, quest.minRepGate) || !passesRepGate(state.reputation, quest.maxRepGate, true)) return false;
  if (quest.repObjectives?.some(gate => !passesRepGate(state.reputation, gate))) return false;
  if (!record) return true;
  if (record.schedule === "once" && state.done.has(quest.id)) return false;
  if ((state.repTurnIns.get(record.id) ?? 0) >= deliveryLimit(record)) return false;
  if (record.minLevel > state.level || quest.minLevel > state.level || (quest.maxLevel != null && state.level > quest.maxLevel)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  if (!passesRepGate(state.reputation, record.minRepGate) || !passesRepGate(state.reputation, record.maxRepGate, true)) return false;
  if (!pickupPrerequisitesMet(state, quest)) return false;
  if (!state.inLog.has(quest.id) && (record.preAll?.some(id => !state.done.has(id)) ||
    (record.preAny?.length && !record.preAny.some(id => state.done.has(id))))) return false;
  if (conflictsWithLog(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return false;
  if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill!)) return false;
  if (record.libraryBook) {
    // One book is unique. A previous turn-in remains completed in the profile,
    // and supplies in mail or the bank cannot fund a return to the library.
    const last = state.steps.at(-1);
    const atLibrarian = last?.npcId === record.end?.id && (last?.kind === "turnin" || last?.kind === "reputation");
    if (!state.character.questsDone.includes(quest.id) || state.bagItems.get(record.libraryBook) !== 1 ||
        !(atLibrarian || state.bagItems.has(18249) || canPickChestLock(300, state.bagItems, state.character)) ||
        !deliveryDungeon(state, record)) return false;
    return record.requiredItems.every(item => (state.bagItems.get(item.id) ?? 0) >= item.amount);
  }
  if (record.farm) {
    const dungeon = deliveryDungeon(state, record);
    if (!farmEnd(state, record, dungeon)) return false;
    if (state.ready.has(quest.id)) return true;
    if (!state.inLog.has(quest.id) && (dungeon
      ? !record.start?.locations.some(p => dungeon.areas.includes(p.area ?? p.zone))
      : !deliveryLocation(state, record.start))) return false;
    return record.requiredItems.every(item => (state.bagItems.get(item.id) ?? 0) >= item.amount ||
      (item.id === record.farm!.item && farmInputLocations(state, quest, record, dungeon).length > 0));
  }
  const dungeon = state.index.dungeonFor(quest);
  if (dungeon && !state.prefs.dungeons.includes(dungeon.id) && !state.prefs.mandatoryDungeons.includes(dungeon.id)) {
    if (!record.carriedAlternative || isInsideDungeon(dungeon, deliveryLocation(state, record.start), record.start) ||
        isInsideDungeon(dungeon, deliveryLocation(state, record.end), record.end)) return false;
  }
  if (!deliveryLocation(state, record.end)) return false;
  if (state.ready.has(quest.id)) return true;
  if (!state.inLog.has(quest.id) && !carriedStarter(state, quest) && !deliveryLocation(state, record.start)) return false;
  if (record.readyOnly && !record.requiredItems.length) return false;
  if (acquiringInputs && !canPickUpQuest(state, quest)) return false;
  return record.requiredItems.every(item => {
    const missing = item.amount - (state.bagItems.get(item.id) ?? 0);
    if (missing <= 0) return true;
    if (record.readyOnly) return false;
    const sources = state.dataset.items[item.id]?.sources;
    if ((state.character.moneyCopper == null || state.moneyCopper > 0) && canShopForQuestItem(state.dataset, item.id, !!sources?.length) &&
        nearestAuctionHouse(state.dataset, state.character, state.position, state.prefs.excludedZones, undefined, state.reputation)) return true;
    const objective = quest.objectives.find(o => o.type === "item" && o.target === item.id);
    if (objective?.lootAfterQuest && !state.done.has(objective.lootAfterQuest)) return false;
    if (objective?.farmTool && !ownedFarmTool(objective, state.bagItems, state.character)) return false;
    if (acquiringInputs) return canAcquireItem(state.dataset, item.id, missing, state.level, outdoorCombat(state),
      quest.level, state.character.race, state.prefs.excludedZones, undefined, state.character.reputations, state.character.professions, state.character, state.reputation);
    return sources?.some(source =>
      ((source.type === "vendor" && canBuyQuestItem(state.dataset.items[item.id], missing, state.character.reputations, state.reputation, state.merchantsFavor)) || ((["npc", "object"].includes(source.type) ||
        (source.type === "pickpocket" && canPickPocket(state.character))) && hasLootEvidence(source))) &&
      source.locations?.some(loc => loc.zone && !state.prefs.excludedZones.includes(loc.zone)));
  });
}

function availableReputationQuest(state: PlannerState, quest: Quest): boolean {
  if ((state.done.has(quest.id) && !quest.replacesStarterFor) || quest.minLevel > state.level || (quest.maxLevel != null && state.level > quest.maxLevel)) return false;
  if (!pickupPrerequisitesMet(state, quest)) return false;
  return !conflictsWithLog(state, quest) && reputationQuestAllowed(state, quest) &&
    (canWorkQuest(state, quest) || Boolean(planSuppliedQuest(state, quest)));
}

function isOutdoorReputationQuest(state: PlannerState, quest: Quest): boolean {
  const dungeon = state.index.dungeonFor(quest);
  if (!dungeon) return true;
  const end = deliveryLocation(state, quest.end);
  if (!end || state.index.dungeonAt(end) || isInsideDungeon(dungeon, end, quest.end)) return false;
  if (state.ready.has(quest.id)) return true;
  // A head already in the player's bags or quest log has already left the raid.
  if (carriedStarter(state, quest) || (quest.sourceItem && state.inLog.has(quest.id))) {
    const remaining = questWork(state, quest);
    if (remaining?.every(o => o.locations.length && o.locations.every(p => state.dataset.zoneById.has(p.zone) &&
      !state.prefs.excludedZones.includes(p.zone) && !state.index.dungeonAt(p)))) return true;
  }
  if (!state.index.dungeons.some(enabled => enabled.id === dungeon.id || enabled.quests.includes(quest.id))) return false;
  if (quest.objectives.length || quest.sourceItem) return false;
  const start = plannedQuestStart(state, quest);
  return state.inLog.has(quest.id) || (!state.index.dungeonAt(start) && !isInsideDungeon(dungeon, start, quest.start));
}

function playReputationQuest(state: PlannerState, quest: Quest): ReputationQuestStop | null {
  if (!availableReputationQuest(state, quest)) return null;
  if (preserveQuestIntroductions(state, quest) && !availableReputationQuest(state, quest)) return null;
  const inLog = state.inLog.has(quest.id);
  const current = { zone: state.position.zone ?? quest.zone, x: state.position.x ?? 50, y: state.position.y ?? 50 };
  const start = plannedQuestStart(state, quest) ?? (inLog ? current : null);
  const end = start && deliveryLocation(state, quest.end, start);
  if (!start || !end) return null;
  const timed = quest.timeLimit != null && quest.timeLimit > 0;
  let preserved = false;
  if (state.postQuestDeficits && !timed) {
    const hasKillAwards = state.index.hasQuestKillAwards(quest);
    const forecast = hasKillAwards ? forkPlannerState(state) : { ...state, reputation: new Map(state.reputation) };
    if (hasKillAwards) addQuest(forecast, quest);
    else addReputationRewards(forecast, quest.reputationRewards);
    const trial = forkPlannerState(state);
    if (preserveExpiringReputation(trial, forecast.reputation, state.postQuestDeficits) && availableReputationQuest(trial, quest)) {
      Object.assign(state, trial);
      preserved = true;
    }
  }
  const trial = timed ? forkPlannerState(state) : state;
  addQuest(trial, quest);
  if (!trial.done.has(quest.id)) return null;
  if (timed) {
    if (!completedQuestInTime(trial, quest)) return null;
    Object.assign(state, trial);
  }
  return {
    quest, start: inLog ? current : isBagPickup(start) ? walkOrigin(start) ?? end : start, end,
    fixed: preserved || inLog || isBagPickup(start) || timed || Boolean(quest.activeParent || quest.pickupWhileActive || quest.availableAfterStarting || quest.unavailableAfter ||
      quest.minRepGate || quest.maxRepGate || quest.repObjectives?.length ||
      quest.preAll.length || quest.preAny.length || quest.inGroup.length || quest.breadcrumb.length || state.index.exclusiveWith.has(quest.id)),
  };
}

function playLocatedReputationQuest(state: PlannerState, quest: Quest): boolean {
  const known = (point: Point | null) => point?.zone != null && state.dataset.zoneById.has(point.zone)
    && !state.prefs.excludedZones.includes(point.zone);
  const carried = state.inLog.has(quest.id);
  const start = plannedQuestStart(state, quest) ?? (carried ? state.position : null);
  if ((!carried && !isBagPickup(start) && !known(start)) || !known(deliveryLocation(state, quest.end, start))) return false;
  if (!state.ready.has(quest.id)) {
    let cursor = carried ? state.position : start!;
    const objectives = questWork(state, quest);
    if (!objectives) return Boolean(playReputationQuest(state, quest));
    for (const objective of objectives) {
      if (objective.type === "reputation") continue;
      const { location } = objectiveDestination(state, objective, cursor, quest);
      if (!location || !known(location)) return false;
      cursor = objective.returnEachTo ?? location;
    }
  }
  return Boolean(playReputationQuest(state, quest));
}

function playReputationPrerequisite(state: PlannerState, quest: Quest): boolean {
  if (isOutdoorReputationQuest(state, quest)) return playLocatedReputationQuest(state, quest);
  // A visit that already earns a selected standing belongs to the dungeon
  // scheduler. It can bundle other rewards before consuming a raid lockout
  // and stop after this visit when the prerequisite itself reaches the goal.
  if (reputationGainFor(state, quest) > 0) return false;
  for (const dungeon of state.index.dungeons) {
    if (!dungeon.quests.includes(quest.id) || !canVisitForReputation(state, dungeon, quest) ||
      !canPlanDungeonQuest(state, dungeon, quest, true) || !canWorkQuest(state, quest, state.level, "dungeon", dungeon)) continue;
    const trial = forkPlannerState(state);
    runDungeon(trial, dungeon, [quest], false);
    if (completedQuestInTime(trial, quest)) {
      Object.assign(state, trial);
      return true;
    }
  }
  return false;
}

function withReputationPrerequisites(state: PlannerState, quest: Quest, finish: (trial: PlannerState) => boolean,
  opening = new Set<number>()): PlannerState | null {
  if (quest.minLevel > state.level || (quest.maxLevel != null && quest.maxLevel < state.level) || conflictsWithLog(state, quest)) return null;
  const neededOpen = quest.activeParent ?? (!state.inLog.has(quest.id) ? quest.pickupWhileActive : undefined);
  if (neededOpen && !state.inLog.has(neededOpen)) {
    const parent = state.dataset.questById.get(neededOpen);
    if (!parent || state.done.has(neededOpen) || opening.has(neededOpen)) return null;
    const ancestors = new Set([...opening, quest.id]);
    const playWithParent = (trial: PlannerState) => {
      if (!openQuestForChild(trial, parent, quest)) return false;
      if (finish(trial)) return true;
      const prepared = withReputationPrerequisites(trial, quest, finish, ancestors);
      if (!prepared) return false;
      Object.assign(trial, prepared);
      return true;
    };
    const trial = forkPlannerState(state);
    if (playWithParent(trial)) return trial;
    return withReputationPrerequisites(state, parent, playWithParent, ancestors);
  }
  const replacements = state.index.starterReplacements.get(quest.id);
  if (replacements && !carriedStarter(state, quest) && !state.inLog.has(quest.id) && !state.done.has(quest.id)) {
    for (const replacement of replacements) {
      const trial = forkPlannerState(state);
      // A previously obtained quest-starting item may have expired or been discarded.
      if (playLocatedReputationQuest(trial, replacement) && finish(trial)) return trial;
    }
  }
  const orders = prerequisiteOrders(quest, state.repSources.get(quest.id), state.done, id => {
    if (!state.index.eligibleQuestIds.has(id) || state.repSources.has(id)) return undefined;
    const parent = state.dataset.questById.get(id);
    return parent && parent.minLevel <= state.level
      && (parent.maxLevel == null || parent.maxLevel >= state.level) && !conflictsWithLog(state, parent) ? parent : undefined;
  }, state.inLog);
  for (const order of orders) {
    throwIfAborted(state);
    // Only the first prerequisite sees the current purse, standing and inventory.
    // Later quests can become affordable or eligible as this order is played.
    const first = order[0];
    if (isOutdoorReputationQuest(state, first) && !availableReputationQuest(state, first)) continue;
    const trial = forkPlannerState(state);
    if (!order.every(parent => playReputationPrerequisite(trial, parent)) || !finish(trial)) continue;
    const steps = trial.steps.slice(state.steps.length);
    if (steps.some(step => !isTravelKind(step.kind) && state.prefs.excludedZones.includes(step.zone))) continue;
    return trial;
  }
  return null;
}

/** Finish an attainable paid introduction before accepting the quest that closes it. */
function preserveQuestIntroductions(state: PlannerState, quest: Quest): boolean {
  const leads = state.index.introductions.get(quest.id);
  if (!leads || !state.repFactions.size || state.done.has(quest.id) ||
      state.pendingIntroductions?.has(quest.id)) return false;
  let changed = false;
  for (const id of leads) {
    if (state.done.has(id) || state.pendingIntroductions?.has(id) || !state.index.eligibleQuestIds.has(id)) continue;
    const lead = state.dataset.questById.get(id)!;
    const during = lead.pickupWhileActive === quest.id || lead.activeParent === quest.id;
    if (state.inLog.has(quest.id) && !during && lead.unavailableAfter !== quest.id) continue;
    const needed = lead.reputationRewards.some(reward => {
      const target = state.repTargets.get(reward.faction);
      return reward.amount > 0 && target && questRewardApplies(reward, state) && (state.reputation.get(reward.faction) ?? 0) +
        factionGain(quest.reputationRewards, reward.faction, state) < standingPoints(target);
    });
    if (!needed || state.repSources.has(id) || !isOutdoorReputationQuest(state, lead)) continue;
    let trial = forkPlannerState(state);
    trial.pendingIntroductions = new Set([...(state.pendingIntroductions ?? []), quest.id]);
    if (during && !trial.inLog.has(quest.id) && !openQuestForChild(trial, quest, lead)) continue;
    if (!playLocatedReputationQuest(trial, lead)) {
      const prepared = withReputationPrerequisites(trial, lead, route => playLocatedReputationQuest(route, lead));
      if (!prepared) continue;
      trial = prepared;
    }
    if (trial.done.has(quest.id) || conflictsWithLog(trial, quest)) continue;
    trial.pendingIntroductions = state.pendingIntroductions;
    Object.assign(state, trial);
    changed = true;
  }
  return changed;
}

/** Open the prerequisite without rewarding it, so the child can be taken during its pickup window. */
function openQuestForChild(state: PlannerState, parent: Quest, child: Quest): boolean {
  if (state.done.has(parent.id) || parent.instantTurnIn || parent.timeLimit || !isQuestAvailable(state, parent, true) ||
    1 + slotsForPickup(state, child) > freeQuestSlots(state)) return false;
  const start = plannedQuestStart(state, parent);
  if (!start || state.index.dungeonAt(start) || state.prefs.excludedZones.includes(start.zone)) return false;
  addPickup(state, parent, undefined, `Keep this quest in your log for ${child.name}.`);
  return true;
}

function addReputationQuests(state: PlannerState, factionId: number, targetPoints: number, repeatableIds: Set<number>, optimizeQuestOrder: boolean): boolean {
  const quests = state.index.forReputation(factionId)
    .filter(quest => !repeatableIds.has(quest.id) && isOutdoorReputationQuest(state, quest));
  let reordered = false;
  while ((state.reputation.get(factionId) ?? 0) < targetPoints) {
    throwIfAborted(state);
    const wave = quests.filter(quest => availableReputationQuest(state, quest));
    const baseline = optimizeQuestOrder && wave.length > 1 ? forkPlannerState(state) : state;
    const selected: ReputationQuestStop[] = [];
    for (const quest of wave) {
      if ((baseline.reputation.get(factionId) ?? 0) >= targetPoints) break;
      if (factionGain(quest.reputationRewards, factionId, baseline) <= 0) continue;
      const stop = playReputationQuest(baseline, quest);
      if (stop) selected.push(stop);
    }
    // Missing endpoints, expired timers and newly blocked alternatives cannot
    // unlock another wave; only an actual turn-in counts as progress.
    if (!selected.length) {
      const before = state.reputation.get(factionId) ?? 0;
      let completed = false;
      for (const quest of quests) {
        if (state.done.has(quest.id) || factionGain(quest.reputationRewards, factionId, state) <= 0) continue;
        const trial = withReputationPrerequisites(state, quest, route =>
          playLocatedReputationQuest(route, quest) && (route.reputation.get(factionId) ?? 0) > before);
        if (!trial) continue;
        Object.assign(state, trial);
        completed = true;
        break;
      }
      if (completed) continue;
      break;
    }
    if (baseline === state) continue;

    const origin = { zone: state.position.zone ?? 0, x: state.position.x ?? 50, y: state.position.y ?? 50 };
    const scratch = { ...state, steps: [] as GuideStep[] };
    const order = orderReputationQuests(selected, origin, (from, to) => {
      scratch.position = from;
      scratch.flights = state.flights;
      scratch.spentOnFlights = state.spentOnFlights;
      scratch.minutes = 0;
      scratch.steps.length = 0;
      moveTo(scratch, to);
      return scratch.steps.some(s => s.manualTransfer) ? Infinity : scratch.minutes;
    });
    let winner = baseline;
    if (order.some((stop, i) => stop !== selected[i])) {
      const candidate = forkPlannerState(state);
      // Replay real objectives, alternate spawns, prerequisites and goal cutoffs.
      const completedAll = order.every(({ quest }) =>
        (candidate.reputation.get(factionId) ?? 0) < targetPoints && playReputationQuest(candidate, quest) !== null);
      const sameRewards = completedAll && candidate.xpTotal === baseline.xpTotal &&
        [...baseline.reputation].every(([id, points]) => candidate.reputation.get(id) === points);
      if (sameRewards && candidate.minutes < baseline.minutes) {
        winner = candidate;
        reordered = true;
      }
    }
    Object.assign(state, winner);
  }
  return reordered;
}

function addFarmDelivery(state: PlannerState, quest: Quest, record: RepeatableQuest, faction: number, name: string, target: number): boolean {
  const farm = record.farm!;
  const before = state.reputation.get(faction) ?? 0;
  const rewards = record.rewards.filter(r => r.faction === faction && questRewardApplies(r, state));
  const perTurnIn = factionGain(rewards, faction, state);
  const targetPoints = Math.min(target, farm.ceiling, ...rewards.map(r => r.standingBelow ?? Infinity));
  if (before >= targetPoints || perTurnIn <= 0) return false;
  const dungeon = deliveryDungeon(state, record);
  const end = farmEnd(state, record, dungeon);
  const input = record.requiredItems.find(item => item.id === farm.item);
  if (!end || !input) return false;
  const ready = state.ready.has(quest.id);
  let count = Math.min(deliveryLimit(record) - (state.repTurnIns.get(quest.id) ?? 0),
    Math.ceil((targetPoints - before) / perTurnIn));
  // Price the bagged batch separately so it can beat an otherwise faster camp.
  const batchesInBags = Math.min(...record.requiredItems.map(item => Math.floor((state.bagItems.get(item.id) ?? 0) / item.amount)));
  if (ready || batchesInBags > 0) count = Math.min(count, Math.max(1, batchesInBags));
  else for (const item of record.requiredItems) {
    if (item.id !== farm.item) count = Math.min(count, Math.floor((state.bagItems.get(item.id) ?? 0) / item.amount));
  }
  if (quest.rewardMoney < 0) count = Math.min(count, Math.floor(state.moneyCopper / -quest.rewardMoney));
  if (count <= 0) return false;
  const held = state.bagItems.get(input.id) ?? 0;
  const missing = ready ? 0 : Math.max(0, input.amount * count - held);
  // Direct exchanges can be stockpiled. Keep ordinary quest drops at one
  // turn-in per trip and assume just one stack when bag space is unknown.
  let batch = input.amount;
  if (missing && record.carriedAlternative && quest.instantTurnIn) {
    const capacity = state.bagSpace.quantityLimit(state.bagItems, input.id) ??
      state.character.bagStackSizes?.[input.id] ?? state.dataset.meta.generalBagStacks?.[input.id] ?? input.amount;
    batch = Math.floor(capacity / input.amount) * input.amount;
    if (batch < input.amount) return false;
  }
  const firstMissing = Math.min(missing, batch - held);
  let work = 0;
  let source: Location | undefined;
  let firstCollection = 0;
  const points = missing ? farmInputLocations(state, quest, record, dungeon) : [];
  if (missing && !points.length) return false;
  if (dungeon) {
    // Use the same 28-minute baseline as a one-quest grouped dungeon visit.
    // For random keys, allow one attempt per mapped encounter type each run.
    // The remaining runs account for unsuccessful drops instead of granting a free key.
    const drops = new Map(points.map(p => [p.sourceId, p.chance!]));
    const success = 1 - [...drops.values()].reduce((miss, chance) => miss * (1 - Math.min(1, chance)), 1);
    work = 28 * (count + (missing ? missing * (1 / success - 1) : 0));
  } else if (missing) {
    work = Infinity;
    for (const point of points) {
      const trips = Math.ceil((missing + held) / batch);
      const roundTrip = journeyMinutes(state, end, point) + journeyMinutes(state, point, end);
      // Include time finding/pulling mobs as well as the expected fights per drop.
      const pulls = expectedAttempts(missing, point);
      const cast = skinningSeconds(state, point);
      const measured = point.source === "npc" && personalPullSeconds(state, point.sourceId, point);
      const secondsPerPull = Math.max(measured || lootAttemptSeconds(state, quest.level, point) + cast + 6, farm.cooldownSeconds ?? 0);
      // Dedicated pulls count local slots, including the original giants before
      // transformation. Other sources use the normal NPC record's camp data.
      const idle = (amount: number, kills: number) => farm.pulls?.length
        ? lootIdleMinutes(amount, point.chance!, dropsOneAtATime(input.id, point.sourceId),
          Math.max(1, point.count ?? 1), (point.respawnSeconds ?? 390) - cast, secondsPerPull)
        : lootRespawnWaitMinutes(state, point, kills, secondsPerPull, input.id, amount, 0, cast);
      const firstPulls = expectedAttempts(firstMissing, point);
      const firstWait = idle(firstMissing, firstPulls);
      // Only trips between batches can overlap a respawn. Later trips cannot
      // erase a wait that already occurs before the first hand-in.
      const wait = Math.max(firstWait, idle(missing, pulls) - (trips - 1) * roundTrip);
      const minutes = trips * roundTrip + pulls * secondsPerPull / 60 + wait;
      if (minutes < work) {
        work = minutes;
        source = point;
        firstCollection = firstPulls * secondsPerPull / 60 + firstWait;
      }
    }
  }
  if (!Number.isFinite(work)) return false;
  const started = state.minutes;
  if (source) {
    if (!quest.instantTurnIn && !state.inLog.has(quest.id)) {
      moveTo(state, end);
      addStep(state, { kind: "accept", title: `Accept: ${quest.name}`, detail: `From ${record.start!.name}`,
        zone: end.zone, x: end.x, y: end.y, questId: quest.id, questName: quest.name, ...npcFields(record.start) });
    }
    const objective = quest.objectives.find(o => o.type === "item" && o.target === input.id)!;
    // Emit the first real trip; subsequent identical circuits stay on one card.
    work -= journeyMinutes(state, end, source) + journeyMinutes(state, source, end) + firstCollection;
    moveTo(state, source);
    state.minutes += firstCollection;
    addStep(state, { kind: "collect", title: `${farm.cooldownSeconds ? "Zap giants and collect" : "Collect"} ${input.name} ×${firstMissing}`,
      detail: farm.instruction, zone: source.zone, x: source.x, y: source.y, questId: quest.id, questName: quest.name,
      ...(quest.instantTurnIn && { shoppingItem: { id: input.id, bagTarget: held + firstMissing } }),
      objectiveIndex: objective.i, objectiveRefs: [{ questId: quest.id, index: objective.i, name: input.name }] });
  }
  moveTo(state, end, dungeon ? "Travel to Dire Maul North" : undefined);
  state.minutes += Math.max(0, work) + count * 0.5;
  const supplies = record.requiredItems.map(item => {
    const needed = count * item.amount;
    const inBags = Math.min(needed, state.bagItems.get(item.id) ?? 0);
    const batch = count > 1 ? ` per turn-in (${needed.toLocaleString()} total)` : "";
    return `${item.amount}× ${item.name}${batch}${inBags ? `, ${inBags.toLocaleString()} in bags` : ""}`;
  });
  const card: PayoutCard = {};
  completeQuestRewards(state, quest, record, card);
  if (count > 1) {
    state.moneyCopper += (count - 1) * quest.rewardMoney;
    for (const item of record.requiredItems) spendBagItem(state, item.id, (count - 1) * item.amount);
    refreshMaterialReadiness(state);
    addReputationRewards(state, record.rewards, farm.ceiling, `delivery/${record.id}`, record.name, card, count - 1);
    state.repTurnIns.set(quest.id, (state.repTurnIns.get(quest.id) ?? 0) + count - 1);
  }
  state.done.add(quest.id);
  state.ready.delete(quest.id);
  state.inLog.delete(quest.id);
  const after = state.reputation.get(faction)!;
  const earned = after - before;
  const destination = dungeon ? `${record.end!.name} in Dire Maul North with your group` : record.end!.name;
  const notes = [missing ? farm.instruction : `Deliver the materials to ${destination}.`, supplies.join(", ") + "."];
  if (source) {
    const trips = missing > firstMissing ? ` Return to ${destination} after each batch of up to ${batch}.` : "";
    notes.push(`${itemSourceHint(state.dataset, source) ?? "Collect"} near ${source.x.toFixed(0)}, ${source.y.toFixed(0)}.${trips}`);
  }
  if (record.rewards.some(r => r.faction === 2827 && r.standingBelow === 21000))
    notes.push(`Each eligible faction earns ${perTurnIn} reputation per turn-in. Forever records show Powderfuse gains at Honored. The guide counts its share until Revered. Higher-standing payouts to the other cartel factions are Classic estimates.`);
  else if (record.rewards.length > 1) notes.push(`Each turn-in awards ${perTurnIn} reputation with Booty Bay, Gadgetzan, Ratchet and Everlook. High-standing payouts are Classic estimates.`);
  else if (faction === 369) notes.push("Classic estimate for Gadgetzan through Honored. The reward at Revered is unverified.");
  else notes.push(`Each set earns ${perTurnIn} reputation with ${name}. Stop when you reach the target standing.`);
  const xp = record.schedule === "once" ? Math.round(quest.xp * questXpFactor(state.level, quest.level)) : 0;
  if (record.schedule === "once") state.questCount++;
  card.id = addStep(state, {
    kind: "reputation", deliveryCount: count, title: `Turn in ${record.name}${count > 1 ? ` ×${count}` : ""}`,
    questId: quest.id, questName: quest.name,
    detail: notes.join(" "), zone: end.zone, x: end.x, y: end.y, xp: xp || undefined,
    reputationFarm: { faction, gain: earned, seconds: (state.minutes - started) * 60 },
    reputationTarget: { faction, name, points: Math.floor(after) },
    ...npcFields(record.end),
  }).id;
  addXp(state, xp, "quests");
  return true;
}

const RUNECLOTH = 14047;

/** Quest drops can stop at the objective count; runecloth can be stockpiled. */
function deliveryBatchLimit(state: PlannerState, quest: Quest, record: RepeatableQuest): number {
  const carried = Math.min(...record.requiredItems.map(item => Math.floor((state.bagItems.get(item.id) ?? 0) / item.amount)));
  if (state.ready.has(quest.id) || record.requiredItems.length !== 1 || record.requiredItems[0].id !== RUNECLOTH)
    return Math.max(1, carried);
  if (state.character.bagFreeSlots == null) return Infinity;
  const limit = state.bagSpace.quantityLimit(state.bagItems, RUNECLOTH);
  if (limit != null) return Math.floor(limit / record.requiredItems[0].amount);
  // Older profiles and catalogs can supply a slot count without an inventory
  // or ordinary item sizes. Keep their snapshot-based cloth estimate.
  const stack = state.character.bagStackSizes?.[RUNECLOTH] || 20;
  const original = state.character.bagItems?.[RUNECLOTH] ?? 0;
  const slots = Math.ceil(original / stack) + state.character.bagFreeSlots;
  return Math.max(carried, Math.floor(slots * stack / record.requiredItems[0].amount));
}

function supplyReputationDelivery(state: PlannerState, quest: Quest, record: RepeatableQuest, count: number): boolean {
  const missingItems = record.requiredItems.filter(item => (state.bagItems.get(item.id) ?? 0) < item.amount * count);
  if (!missingItems.length) return true;
  if (record.readyOnly || record.carriedAlternative || quest.timeLimit) return false;
  const itemStarter = quest.sourceItem || carriedStarter(state, quest);
  if (!quest.instantTurnIn && !state.inLog.has(quest.id) && (itemStarter || missingItems.some(item => item.id !== RUNECLOTH))) {
    const start = itemStarter ? plannedQuestStart(state, quest) : deliveryLocation(state, record.start);
    if (!start) return false;
    moveTo(state, start);
    state.minutes += pickupMinutes(state, quest, start);
    addStep(state, { kind: "accept", ...pickupFields(state, quest, start), zone: start.zone,
      x: start.x, y: start.y, questId: quest.id, questName: quest.name });
    state.inLog.add(quest.id);
  }
  for (const item of missingItems) {
    const held = state.bagItems.get(item.id) ?? 0;
    const missing = item.amount * count - held;
    if (missing <= 0) continue;
    const known = quest.objectives.find(o => o.type === "item" && o.target === item.id);
    if (known?.lootAfterQuest && !state.done.has(known.lootAfterQuest)) return false;
    const objective: QuestObjective = { i: 0, type: "item", target: item.id, name: item.name, text: null,
      ...known, amount: missing, locations: known?.locations ?? [] };
    const tool = ownedFarmTool(objective, state.bagItems, state.character);
    objective.locations = objective.farmTool && !tool ? [] : eligibleItemLocations(state.dataset, objective, state.level, outdoorCombat(state), quest.level,
      state.character.race, state.prefs.excludedZones, undefined, state.character.reputations, state.character.professions, state.character, state.reputation).filter(point =>
      point.source === "vendor" || hasLootEvidence(point));
    const { location, purchase, workMinutes, xp } = objectiveDestination(state, objective, state.position, quest);
    if (!location || workMinutes == null) return false;
    moveTo(state, location);
    state.minutes += workMinutes;
    const quantity = purchase?.kind === "vendor" ? vendorPurchaseUnits(state.dataset.items[item.id], missing) : missing;
    const bagTarget = held + quantity;
    const quantityLabel = quantity > 1 ? ` ×${quantity}` : "";
    const action = purchase?.kind === "auction" ? `Buy ${item.name}${quantityLabel} at the auction house` :
      purchase ? `Buy ${item.name}${quantityLabel} from ${purchase.name}` :
        `${location.source === "pickpocket" ? "Pickpocket" : "Collect"} ${item.name}${quantityLabel}`;
    addStep(state, { kind: "collect",
      title: action,
      detail: [purchase?.name ?? itemSourceHint(state.dataset, location), purchase?.unverifiedPrice ? "Confirm the price at this vendor" : undefined,
        !purchase && tool && objective.farmTool?.equip ? `Wear ${state.dataset.items[tool].name} while looting.` : undefined,
        quest.name, !purchase && usesEstimatedDropRate(location, quantity) ? estimatedDropNote : undefined].filter(Boolean).join(" · "),
      zone: location.zone, x: location.x, y: location.y, questId: quest.id, questName: quest.name,
      shoppingItem: { id: item.id, quantity, bagTarget }, xp: xp || undefined,
      ...(purchase?.kind === "auction" && { auctionPurchase: true }),
      ...(purchase?.kind === "vendor" && location.sourceId != null ? { npcId: location.sourceId, npcName: purchase.name,
        vendorPurchase: { npcId: location.sourceId, itemId: item.id, bagTarget }, vendorCopper: purchase.copper, vendorStanding: purchase.standing } : {}),
      minCombatLevel: purchase ? undefined : objectiveFightLevel(state.dataset, objective, location, outdoorCombat(state), quest.level),
    });
    addXp(state, xp ?? 0, "mobs");
    state.bagItems.set(item.id, bagTarget);
    refreshMaterialReadiness(state);
  }
  return true;
}

function addReputationDelivery(state: PlannerState, faction: number, name: string, target: number, expiringOnly = false,
  onlyId?: number, filter?: (record: RepeatableQuest) => boolean): boolean {
  const candidates = state.dataset.repeatables
    .filter(record => !record.questCircuit && (!filter || filter(record)) && (onlyId === undefined || onlyId === record.id))
    .map(record => ({ record, gain: factionGain(record.rewards, faction, state) }))
    .filter(candidate => candidate.gain > 0)
    .sort((a, b) => b.gain - a.gain);
  for (const { record } of candidates) {
    if (record.farm && (state.reputation.get(faction) ?? 0) >= record.farm.ceiling) continue;
    const quest = state.dataset.questById.get(record.id);
    if (!quest) continue;
    if (expiringOnly && ![record.maxRepGate, quest.maxRepGate].some(gate =>
      gate && (gate[0] !== faction || (gate[1] != null && gate[1] < target)))) continue;
    if (record.carriedAlternative && !record.farm && !record.requiredItems.every(i => (state.bagItems.get(i.id) ?? 0) >= i.amount)) continue;
    if (!reputationQuestAllowed(state, quest, true, record)) {
      const before = state.reputation.get(faction) ?? 0;
      const trial = withReputationPrerequisites(state, quest, route => reputationQuestAllowed(route, quest, true, record)
        && addReputationDelivery(route, faction, name, target, expiringOnly, record.id, filter)
        && (route.reputation.get(faction) ?? 0) > before);
      if (!trial) continue;
      Object.assign(state, trial);
      return true;
    }
    if (record.farm) {
      if (addFarmDelivery(state, quest, record, faction, name, target)) return true;
      continue;
    }
    const turnIn = (route: PlannerState, limit: number, consumeSupplied = false, card?: PayoutCard) => {
      let count = 0;
      do {
        if (consumeSupplied && !route.ready.has(quest.id) &&
            record.requiredItems.some(item => (route.bagItems.get(item.id) ?? 0) < item.amount)) break;
        completeQuestRewards(route, quest, record, card);
        route.done.add(record.id);
        route.ready.delete(record.id);
        route.inLog.delete(record.id);
        count++;
      } while (count < limit && (route.reputation.get(faction) ?? 0) < target && reputationQuestAllowed(route, quest, true, record));
      return count;
    };
    const trial = forkPlannerState(state);
    const limit = deliveryBatchLimit(trial, quest, record);
    if (limit < 1) continue;
    const forecast = forkPlannerState(trial);
    const count = turnIn(forecast, limit);
    if (trial.postQuestDeficits && !quest.timeLimit) {
      const preserved = forkPlannerState(trial);
      if (preserveExpiringReputation(preserved, forecast.reputation, trial.postQuestDeficits) && reputationQuestAllowed(preserved, quest, true, record)
        && turnIn(forkPlannerState(preserved), limit) === count) Object.assign(trial, preserved);
    }
    const onHand = record.requiredItems.map(item => trial.bagItems.get(item.id) ?? 0);
    if (!trial.ready.has(quest.id) && !supplyReputationDelivery(trial, quest, record, count)) continue;
    if (!reputationQuestAllowed(trial, quest, true, record)) continue;
    const library = record.libraryBook ? deliveryDungeon(trial, record) : undefined;
    const end = library && located(library.entrance) ? library.entrance : deliveryLocation(trial, record.end)!;
    const before = trial.reputation.get(faction) ?? 0;
    if (!trial.inLog.has(quest.id) && !trial.ready.has(quest.id) && (quest.sourceItem || carriedStarter(trial, quest))) {
      const start = plannedQuestStart(trial, quest);
      if (!start) continue;
      moveTo(trial, start);
      trial.minutes += pickupMinutes(trial, quest, start);
      addStep(trial, { kind: "accept", ...pickupFields(trial, quest, start), zone: start.zone,
        x: start.x, y: start.y, questId: quest.id, questName: quest.name });
    }
    const card: PayoutCard = {};
    const times = turnIn(trial, count, true, card);
    if (!times) continue;
    if (onlyId == null && trial.steps.slice(state.steps.length).some(step => step.auctionPurchase)) {
      // Two writs can grant the same standing. Use the material already in
      // the bags if its actual delivery preserves every selected standing.
      let supplied: PlannerState | undefined;
      for (const { record: other } of candidates) {
        if (other === record || !other.requiredItems.length ||
            !other.requiredItems.every(item => (state.bagItems.get(item.id) ?? 0) >= item.amount)) continue;
        const option = forkPlannerState(state);
        if (!addReputationDelivery(option, faction, name, target, expiringOnly, other.id, r => r === other) ||
            option.steps.slice(state.steps.length).some(step => step.auctionPurchase)) continue;
        if ((option.reputation.get(faction) ?? 0) < Math.min(target, trial.reputation.get(faction) ?? 0)) continue;
        if ([...state.repTargets].some(([id, standing]) => (option.reputation.get(id) ?? 0) <
            Math.min(standingPoints(standing), trial.reputation.get(id) ?? 0))) continue;
        if (!supplied || option.minutes < supplied.minutes) supplied = option;
      }
      if (supplied) {
        Object.assign(state, supplied);
        return true;
      }
    }
    Object.assign(state, trial);

    const alreadyThere = library && state.steps.at(-1)?.dungeonId === library.id && state.steps.at(-1)?.npcId === record.end?.id;
    moveTo(state, end, library ? "Travel to the Dire Maul library" : `Travel to ${zoneName(state.dataset, end.zone)}`);
    if (library && !alreadyThere) state.minutes += DUNGEON_VISIT_MINUTES;
    const materials = record.requiredItems.map((item, index) => {
      const needed = item.amount * times;
      const held = Math.min(needed, onHand[index]);
      return `${needed}× ${item.name}${held ? (held === needed ? " (in bags)" : ` (${held} in bags, collect ${needed - held})`) : ""}`;
    });
    const earned = (state.reputation.get(faction) ?? 0) - before;
    const notes = [`${name} +${earned.toLocaleString()} rep`, ...materials];
    if (record.schedule === "daily") notes.push("one daily delivery");
    if (library) notes.unshift(`Inside the Athenaeum, accept and turn in ${record.name} with ${record.end!.name}. Use the Crescent Key or pick the locks.`);
    if (record.schedule === "repeatable" && !library) {
      notes.push("Estimated repeats. The live reward ceiling is unverified.");
      if (record.maxTurnInsPerReset == null && state.repTurnIns.get(record.id) === deliveryLimit(record)) {
        notes.push(`This guide models up to ${ESTIMATED_DELIVERY_LIMIT} deliveries from this source.`);
      }
    }
    state.minutes += times * 1.2 + 0.5;
    card.id = addStep(state, {
      kind: "reputation", deliveryCount: times, title: `Turn in ${record.name}${times > 1 ? ` ×${times}` : ""}`,
      questId: quest.id, questName: quest.name,
      detail: notes.join(" · "), zone: end.zone, x: end.x, y: end.y,
      ...(library ? { dungeonId: library.id, reputationTarget: { faction, name, points: before + earned } } : {}),
      ...npcFields(record.end),
    }).id;
    return true;
  }
  return false;
}

interface FarmOffer extends CampOffer {
  loss: number;
  later: number;
  spillover: Map<number, number>;
  xp: number;
  deltas: Map<number, number>;
}

function farmLoss(state: PlannerState, faction: number, protectedGoals: Set<number>, after: Map<number, number>): number {
  let loss = 0;
  for (const [id, points] of after) {
    const goal = state.repTargets.get(id);
    if (!goal || id === faction) continue;
    const ceiling = standingPoints(goal);
    const lost = Math.min(ceiling, state.reputation.get(id) ?? 0) - Math.min(ceiling, points);
    if (lost <= 0) continue;
    if (protectedGoals.has(id)) return Infinity;
    loss += lost;
  }
  return loss;
}

function farmCombatSeconds(state: PlannerState, mob: Dataset["mobReputation"][number]): number {
  const npc = state.dataset.npcs[mob.creatureId];
  const level = combatNpcLevel(state.dataset, mob.creatureId, mob.minLevel!);
  const ordinary = 8 + 1.5 * Math.max(0, 6 + level - state.level);
  return ordinary * farmRankMultiplier(npc?.rank);
}

interface FarmChoice {
  camp: ReputationCamp;
  plan: CampFarmPlan;
  offers: Map<number, FarmOffer>;
  loss: number;
  rate: number;
}

/** Require matching gains and losses to every faction throughout this farm.
 * The planner can reprice a partial payout on the last kill before a rank cap. */
function farmKillGroups(choice: FarmChoice, paid: Map<number, number>, checkpoints: Map<number, number>[],
  level: number, side?: string): NonNullable<GuideStep["killGroups"]> {
  const keys = new Map<number, string>();
  for (const { mob } of choice.camp.members) {
    const id = mob.creatureId;
    const offer = choice.offers.get(id);
    if (!offer || (offer.limit ?? Infinity) < 1) continue;
    const starting = Array.from(offer.deltas).filter(([, delta]) => delta !== 0).sort(([a], [b]) => a - b);
    const stable = checkpoints.every(before => {
      const after = killStandings(mob, before, level, side);
      const changed = [...after].filter(([faction, value]) => value !== (before.get(faction) ?? 0));
      return changed.length === starting.length && starting.every(([faction, delta]) =>
        Math.abs((after.get(faction) ?? before.get(faction) ?? 0) - (before.get(faction) ?? 0) - delta) < 1e-8);
    });
    if (stable) keys.set(id, JSON.stringify(starting));
  }
  const groups = new Map<string, NonNullable<GuideStep["killGroups"]>[number]>();
  for (const [id, repPerKill] of paid) {
    const key = keys.get(id) ?? String(id);
    const group = groups.get(key);
    if (group) group.npcIds.push(id);
    else groups.set(key, { repPerKill, npcIds: [id] });
  }
  for (const [id, key] of keys) {
    if (!paid.has(id)) groups.get(key)?.npcIds.push(id);
  }
  return [...groups.values()];
}

interface NearbyFarm {
  camps: ReputationCamp[];
  budget: FarmBudget;
  fraction: number;
}

function tryNearbyFarm(state: PlannerState, option: NonNullable<PlanOptions["nearbyFarm"]>): boolean {
  if (!option.budgets.length) return false;
  if ([...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit)) return false;
  for (const budget of option.budgets) {
    const current = state.reputation.get(budget.faction) ?? 0;
    const goal = state.repTargets.get(budget.faction);
    if (budget.gain < 1e-7 || !goal || current >= standingPoints(goal) || state.level >= budget.level) continue;
    const camps = budget.camps.filter(camp => camp.location.zone === state.position.zone &&
      (option.fraction === 1 || campNearPoint(state.dataset, camp, state.position)));
    if (!camps.length) continue;
    const name = state.dataset.factionById.get(budget.faction)?.name ?? `Faction ${budget.faction}`;
    const before = option.budgets.map(b => state.reputation.get(b.faction) ?? 0);
    if (addReputationGrind(state, budget.faction, name, standingPoints(goal), state.repFactions,
      undefined, undefined, { camps, budget, fraction: option.fraction })) {
      // One camp may displace farming for several towns through spillover.
      option.budgets.forEach((b, i) => {
        if (b.gain <= 0) return;
        const saved = Math.min(b.gain, Math.max(0, (state.reputation.get(b.faction) ?? 0) - before[i]));
        b.seconds *= (b.gain - saved) / b.gain;
        b.gain -= saved;
      });
      return true;
    }
  }
  return false;
}

/** All species share one character's XP bar and standings. Price just the
 * rotation that fits before the next reward change, then re-evaluate. */
function planUntilFarmBoundary(camp: ReputationCamp, offers: Map<number, FarmOffer>, target: number,
  stocked: CampStock, standings: Map<number, number>, levelUp: number): CampFarmPlan {
  let plan = planCampFarm(camp, offers, target, stocked);
  for (let attempt = 0; attempt < 5 && plan.kills.length > 1; attempt++) {
    const after = new Map(standings);
    let xp = 0;
    for (const { mob, count } of plan.kills) {
      const offer = offers.get(mob.creatureId)!;
      xp += offer.xp * count;
      for (const [id, delta] of offer.deltas) after.set(id, (after.get(id) ?? 0) + count * delta);
    }
    let fraction = xp > 0 ? levelUp / xp : Infinity;
    for (const { mob } of plan.kills) fraction = Math.min(fraction, killBatchLimit(mob, standings, after, false));
    const budget = Math.max(Math.min(...plan.kills.map(k => offers.get(k.mob.creatureId)!.gain)), plan.gain * fraction);
    if (budget >= Math.min(plan.gain, target) - 1e-7) break;
    target = budget;
    plan = planCampFarm(camp, offers, target, stocked);
  }
  return plan;
}

/** Use the mean remaining cooldown of the local slots to estimate partial
 * stock. For a single named spawn its remaining cooldown is exact. */
function campStockAt(state: PlannerState, camp: ReputationCamp, arrival: number): CampStock {
  if (!state.farmLastKill?.size) return true;
  const elapsed = new Map<number, number>();
  for (const { mob, spawns } of camp.members) {
    const timer = mob.respawnSeconds ?? 300;
    let waiting = 0;
    for (const spawn of spawns) {
      const killed = state.farmLastKill.get(spawn);
      if (killed != null) waiting += Math.max(0, timer - (arrival - killed) * 60);
    }
    if (waiting > 0) elapsed.set(mob.creatureId, timer - waiting / spawns.length);
  }
  return elapsed.size ? elapsed : true;
}

function chooseFarm(state: PlannerState, faction: number, remaining: number, offers: Map<number, FarmOffer>,
  levelUp: number, neededEarly?: number, nearby?: NearbyFarm): FarmChoice | undefined {
  let best: FarmChoice | undefined;
  const preview = { ...state, steps: [] as GuideStep[] };
  const travelMinutes = (location: Location) => {
    preview.position = state.position;
    preview.flights = state.flights;
    preview.spentOnFlights = state.spentOnFlights;
    preview.minutes = 0;
    preview.steps.length = 0;
    preview.pendingWalkMinutes = 0;
    preview.pendingRide = undefined;
    preview.pendingTravelSpell = undefined;
    moveTo(preview, location);
    return preview.steps.some(s => s.manualTransfer) ? Infinity : preview.minutes;
  };
  for (const camp of nearby?.camps ?? state.index.reputationCamps(faction)) {
    // A more profitable mob cannot justify undoing a selected faction goal.
    let loss = Infinity;
    for (const { mob } of camp.members) loss = Math.min(loss, offers.get(mob.creatureId)?.loss ?? Infinity);
    if (!Number.isFinite(loss) || (best && loss > best.loss)) continue;
    const eligible = new Map<number, FarmOffer>();
    let laterPoints = 0;
    for (const { mob } of camp.members) {
      const offer = offers.get(mob.creatureId);
      if (!offer || offer.loss !== loss) continue;
      eligible.set(mob.creatureId, offer);
      laterPoints = Math.max(laterPoints, offer.later * offer.gain);
    }
    let target = neededEarly === undefined ? remaining : Math.min(remaining, laterPoints + neededEarly);
    let plan = planUntilFarmBoundary(camp, eligible, target, true, state.reputation, levelUp);
    if (!plan.kills.length) continue;
    if (nearby) {
      const allowance = Math.min(nearby.budget.gain, plan.gain * nearby.fraction);
      if (allowance < target) {
        target = allowance;
        plan = planUntilFarmBoundary(camp, eligible, target, true, state.reputation, levelUp);
        if (!plan.kills.length) continue;
      }
    }
    let access = travelMinutes(plan.location);
    if (!Number.isFinite(access)) continue;
    let stocked = campStockAt(state, camp, state.minutes + access);
    if (stocked !== true) {
      const original = plan.location;
      plan = planUntilFarmBoundary(camp, eligible, target, stocked, state.reputation, levelUp);
      if (!plan.kills.length) continue;
      if (original !== plan.location) {
        access = travelMinutes(plan.location);
        if (!Number.isFinite(access)) continue;
        stocked = campStockAt(state, camp, state.minutes + access);
        const counts = new Map(plan.kills.map(({ mob, count }) => [mob.creatureId, count]));
        plan = { ...plan, seconds: estimateCampSeconds(camp, counts, eligible, stocked) };
      }
    }
    if (nearby) {
      const side = raceInfo(state.dataset, state.character.race)?.faction;
      const current = state.reputation.get(faction) ?? 0;
      const declines = plan.kills.some(({ mob }) => {
        const later = killStandings(mob, state.reputation, nearby.budget.level, side);
        return (later.get(faction) ?? current) - current < eligible.get(mob.creatureId)!.gain;
      });
      const replaced = Math.min(nearby.budget.gain, remaining, plan.gain);
      if (!declines || access * 60 + plan.seconds >= replaced * nearby.budget.seconds / nearby.budget.gain) continue;
    }
    const otherGains = new Map<number, number>();
    for (const { mob, count } of plan.kills) {
      for (const [id, gain] of eligible.get(mob.creatureId)!.spillover) {
        otherGains.set(id, (otherGains.get(id) ?? 0) + count * gain);
      }
    }
    let progress = Math.min(target, plan.gain);
    for (const [id, gain] of otherGains) {
      progress += Math.min(gain, standingPoints(state.repTargets.get(id)!) - (state.reputation.get(id) ?? 0));
    }
    const rate = progress / (access * 60 + plan.seconds);
    if (!best || loss < best.loss || rate > best.rate) best = { camp, offers: eligible, plan, loss, rate };
  }
  return best;
}

function addReputationGrind(state: PlannerState, faction: number, name: string, target: number, protectedGoals: Set<number>,
  upcoming?: { reputation: Map<number, number>; level: number; needed: number }, unlockQuest?: string, nearby?: NearbyFarm): boolean {
  const before = state.reputation.get(faction) ?? 0;
  const side = raceInfo(state.dataset, state.character.race)?.faction;
  const levelXp = xpForLevel(state.dataset.meta, state.level);
  const levelUp = state.level < 60 && levelXp > 0 ? levelXp - state.xp : Infinity;
  const offers = new Map<number, FarmOffer>();
  for (const mob of state.index.forKillReputation(faction)) {
    if (mob.minLevel == null || mob.minLevel > state.level) continue;
    if (!canFightNpc(state.dataset, mob.creatureId, state.level, outdoorCombat(state), mob.minLevel)) continue;
    // Reputation-controlled clans can be at peace with this character. A
    // synced peace setting or friendly standing rules out an automatic farm.
    const owner = state.dataset.npcs[mob.creatureId]?.reputationFaction;
    if (owner && mob.awards.some(a => a.faction === owner && a.amount < 0)) {
      const relation = state.character.reputations?.find(r => r.id === owner);
      const points = state.reputation.get(owner) ?? 0;
      if (points >= -3000 && !relation?.atWar && (relation || points >= 3000)) continue;
    }
    const after = killStandings(mob, state.reputation, state.level, side);
    const gain = (after.get(faction) ?? before) - before;
    if (gain <= 0) continue;
    const window = upcoming && expiringKills(mob, faction, state.reputation, upcoming.reputation, state.level, upcoming.level, side);
    if (upcoming && !window) continue;
    const loss = farmLoss(state, faction, protectedGoals, after) / gain;
    if (!Number.isFinite(loss)) continue;
    const spillover = new Map<number, number>();
    for (const [id, points] of after) {
      const goal = state.repTargets.get(id);
      const current = state.reputation.get(id) ?? 0;
      if (goal && id !== faction && current < standingPoints(goal) && points > current) spillover.set(id, points - current);
    }
    const xp = Number.isFinite(levelUp) ? mobXp(state.level, mob.minLevel) : 0;
    let limit = killBatchLimit(mob, state.reputation, after);
    if (xp > 0) limit = Math.min(limit, Math.max(1, Math.ceil(levelUp / xp)));
    if (upcoming && window) limit = Math.min(limit, window.now, window.later + Math.ceil(upcoming.needed / gain));
    const deltas = new Map([...after].map(([id, points]) => [id, points - (state.reputation.get(id) ?? 0)]));
    offers.set(mob.creatureId, { gain, loss, later: window?.later ?? 0, limit, spillover, xp, deltas,
      combatSeconds: farmCombatSeconds(state, mob), cycleSeconds: personalPullSeconds(state, mob.creatureId) });
  }

  if (!offers.size) return false;
  const best = chooseFarm(state, faction, target - before, offers, levelUp, upcoming?.needed, nearby);
  if (!best) return false;
  const starting = new Map(state.reputation);
  let xp = 0;
  let minCombatLevel = 1;
  const counts = new Map<number, number>();
  const paid = new Map<number, number>();
  const checkpoints: Map<number, number>[] = [];
  const killTargets: NonNullable<GuideStep["killTargets"]> = [];
  for (const { mob, count } of best.plan.kills) {
    const offer = best.offers.get(mob.creatureId)!;
    const current = state.reputation.get(faction) ?? 0;
    if (current >= target || (xp > 0 && xp >= levelUp)) break;
    const after = killStandings(mob, state.reputation, state.level, side);
    const gain = (after.get(faction) ?? current) - current;
    if (gain <= 0 || farmLoss(state, faction, protectedGoals, after) / gain > best.loss) continue;
    let kills = Math.min(count, killBatchLimit(mob, state.reputation, after), Math.ceil((target - current) / gain));
    if (offer.xp > 0) kills = Math.min(kills, Math.max(1, Math.ceil((levelUp - xp) / offer.xp)));
    // A bulk debit may use surplus above a protected target, but it must
    // still pass the same protection check as individually applied kills.
    for (const [id, points] of after) {
      const old = state.reputation.get(id) ?? 0;
      const goal = state.repTargets.get(id);
      if (old > points && goal && old >= standingPoints(goal) && protectedGoals.has(id)) {
        kills = Math.min(kills, Math.floor((old - standingPoints(goal)) / (old - points)));
      }
    }
    if (kills <= 0) continue;
    if (best.offers.size > 1) {
      if (paid.size) checkpoints.push(new Map(state.reputation));
      if (kills > 1) {
        const beforeLastKill = new Map(state.reputation);
        for (const [id, points] of after) {
          const old = state.reputation.get(id) ?? 0;
          beforeLastKill.set(id, clampReputation(old + (kills - 1) * (points - old)));
        }
        checkpoints.push(beforeLastKill);
      }
    }
    paid.set(mob.creatureId, gain);
    counts.set(mob.creatureId, kills);
    killTargets.push({ npcId: mob.creatureId, npcName: mob.name, count: kills });
    xp += kills * offer.xp;
    minCombatLevel = Math.max(minCombatLevel, mob.minLevel!, minimumFightLevel(state.dataset, mob.creatureId, outdoorCombat(state), mob.minLevel!));
    for (const [id, points] of after) {
      const old = state.reputation.get(id) ?? 0;
      const delta = Math.round((points - old) * kills * 1e6) / 1e6;
      state.reputation.set(id, clampReputation(old + delta));
      if (upcoming && delta > 0 && state.repFactions.has(id)) {
        const banked = delta * Math.max(0, kills - offer.later) / kills;
        state.preservedReputation ??= new Map();
        state.preservedReputation.set(id, (state.preservedReputation.get(id) ?? 0) + banked);
      }
    }
  }
  if (!killTargets.length) return false;
  const location = campPullLocation(best.camp, counts);
  moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
  const seconds = estimateCampSeconds(best.camp, counts, best.offers, campStockAt(state, best.camp, state.minutes));
  state.minutes += seconds / 60;
  state.farmLastKill ??= new Map();
  for (const { mob, spawns } of best.camp.members) {
    const count = counts.get(mob.creatureId);
    if (!count) continue;
    // Clear the longest-available positions first. Stagger their recent
    // deaths by at least a fight so the next batch can reuse the same slots.
    const visited = [...spawns].sort((a, b) => (state.farmLastKill!.get(a) ?? -1) - (state.farmLastKill!.get(b) ?? -1))
      .slice(0, count);
    const offer = best.offers.get(mob.creatureId)!;
    const combat = offer.cycleSeconds ?? offer.combatSeconds!;
    visited.forEach((spawn, i) => state.farmLastKill!.set(spawn, state.minutes - (visited.length - 1 - i) * combat / 60));
  }
  const projectedStanding = state.reputation.get(faction)!;
  const earned = projectedStanding - before;
  const effects = [`${name} +${earned.toLocaleString()} rep`];
  const campX = Math.round(location.x);
  const campY = Math.round(location.y);
  const campKey = `farm/${location.zone}/${campX}/${campY}`;
  const campName = `${zoneName(state.dataset, location.zone)} (${campX}, ${campY})`;
  const card: PayoutCard = {};
  for (const [id, points] of state.reputation) {
    const delta = points - (starting.get(id) ?? 0);
    recordPayout(state, id, delta, campKey, campName, card);
    if (id === faction) continue;
    if (delta < 0 || (delta > 0 && state.repFactions.has(id))) {
      effects.push(`${state.dataset.factionById.get(id)?.name ?? `Faction ${id}`} ${delta < 0 ? "−" : "+"}${Math.abs(delta).toLocaleString()} rep`);
    }
  }
  const reason = nearby ? ` These mobs give less ${name} reputation at level ${nearby.budget.level}.`
    : unlockQuest ? ` Reach ${target.toLocaleString()} with ${name} to unlock ${unlockQuest}.`
    : upcoming ? " Farm before the next reward or level change reduces this source." : "";
  const single = killTargets.length === 1 ? killTargets[0] : undefined;
  const killGroups = farmKillGroups(best, paid, checkpoints, state.level, side);
  const onlyMob = single && killGroups[0].npcIds.length === 1;
  const mobNames = new Map(best.camp.members.map(({ mob }) => [mob.creatureId, mob.name]));
  const minutes = Math.max(1, Math.round(seconds / 60));
  const mix = killGroups.map(group => {
    const rate = group.repPerKill.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (onlyMob) return `About ${rate} ${name} rep per kill`;
    const names = farmAlternatives.format(group.npcIds.map(id => mobNames.get(id)!));
    const count = group.npcIds.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0);
    return group.npcIds.length === 1 ? `${names} ×${count.toLocaleString()} (${rate} rep/kill)`
      : `${count.toLocaleString()} ${count === 1 ? "kill" : "kills"} total from ${names} (${rate} rep/kill)`;
  }).join(" · ");
  const used = best.plan.kills.filter(({ mob }) => counts.has(mob.creatureId));
  const direct = used.every(({ mob }) => mob.awards.some(a => a.faction === faction && a.source === "forever"));
  const southsea = used.flatMap(({ mob }) => mob.awards).find(a => a.classicStandingCap != null);
  let sourceNote = "Rank caps and spillover are estimates.";
  if (southsea) {
    const town = state.dataset.factionById.get(southsea.faction)?.name ?? "the local town";
    sourceNote = `Classic reports put the pirate reward ceiling for ${town} at 11,999/12,000 Honored. ` +
      (faction === 2827 ? `The guide counts Powderfuse while the pirates still pay ${town}. Later Powderfuse gains are unverified.` :
        "High-standing spillover to the other original cartel towns is a Classic estimate, unverified on live Forever.");
  }
  card.id = addStep(state, {
    kind: "reputation", title: onlyMob ? `Grind ${single.count.toLocaleString()} ${single.npcName}` : `Farm ${name} reputation in ${zoneName(state.dataset, location.zone)}`,
    reputationFarm: { faction, gain: earned, seconds },
    // Live standing is whole points. A final kill can overshoot a requested rank or quest gate.
    reputationTarget: { faction, name, points: Math.ceil(Math.min(projectedStanding, target) - 1e-8) },
    killTarget: single?.count, npcId: single?.npcId, npcName: single?.npcName, killTargets: single ? undefined : killTargets, killGroups,
    minCombatLevel, detail: `${mix}. Estimated ${effects.join(" · ")}. About ${minutes.toLocaleString()} min farming, including respawns.${reason} ${direct ? "Forever base rewards" : "Estimated kill rewards"}. ${sourceNote}`,
    zone: location.zone, x: location.x, y: location.y, xp: xp || undefined,
  }).id;
  addXp(state, xp, "mobs");
  return true;
}

/** The deficit comes from a completed quests-first route, including all
 * modeled late farms. Spend only the still-missing points threatened now. */
function preserveExpiringReputation(state: PlannerState, afterRewards: Map<number, number>,
  terminalDeficits: ReadonlyMap<number, number>, nextLevel = state.level): boolean {
  if (nextLevel === state.level && ![...afterRewards].some(([id, points]) => points > (state.reputation.get(id) ?? 0))) return false;
  if ([...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit)) return false;
  const initial = new Map(state.reputation);
  let projected = afterRewards;
  let preserved = false;
  for (const [id, deficit] of terminalDeficits) {
    const goal = state.repTargets.get(id);
    if (!goal) continue;
    const current = state.reputation.get(id) ?? 0;
    const remaining = deficit - (state.preservedReputation?.get(id) ?? 0);
    const target = standingPoints(goal);
    if (remaining <= 0 || target <= current) continue;
    const name = state.dataset.factionById.get(id)?.name ?? `Faction ${id}`;
    if (!addReputationGrind(state, id, name, target, state.repFactions, { reputation: projected, level: Math.max(state.level, nextLevel), needed: remaining })) continue;
    preserved = true;
    // Spillover may already have filled the next window. Apply the pending
    // action's standing changes to the position reached after this batch.
    projected = new Map(state.reputation);
    for (const [changed, after] of afterRewards) {
      const delta = after - (initial.get(changed) ?? 0);
      if (delta) projected.set(changed, clampReputation((state.reputation.get(changed) ?? 0) + delta));
    }
  }
  return preserved;
}

/** Only try a gate after freely available quests and deliveries are exhausted.
 * Commit the detour together with its actual reward, including prerequisite,
 * material, timing, standing and exclusive-quest checks on the trial route. */
function unlockReputationReward(state: PlannerState, deficits: ReadonlyMap<number, number>): boolean {
  if ([...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit)) return false;
  for (const [faction, deficit] of deficits) {
    const goal = state.repTargets.get(faction);
    if (!goal || deficit <= 0 || (state.reputation.get(faction) ?? 0) >= standingPoints(goal)) continue;
    const candidates = new Set(state.index.forReputation(faction));
    for (const record of state.dataset.repeatables) {
      const quest = state.dataset.questById.get(record.id);
      if (quest && factionGain(record.rewards, faction) > 0) candidates.add(quest);
    }
    for (const quest of candidates) {
      const record = state.repSources.get(quest.id);
      if (!record && state.index.dungeonFor(quest)) continue;
      const required = new Map<number, number>();
      for (const gate of [quest.minRepGate, record?.minRepGate, ...(quest.repObjectives ?? [])]) {
        if (gate?.[1] != null && !passesRepGate(state.reputation, gate)) {
          required.set(gate[0], Math.max(required.get(gate[0]) ?? -Infinity, gate[1]));
        }
      }
      if (!required.size) continue;
      const trial = forkPlannerState(state);
      for (const [id, points] of required) trial.reputation.set(id, points);
      if (!(record ? reputationQuestAllowed(trial, quest) : availableReputationQuest(trial, quest))) continue;
      trial.reputation = new Map(state.reputation);
      trial.postQuestDeficits = undefined;
      const protectedGoals = new Set([...state.repFactions, ...required.keys()]);
      for (const [id, threshold] of required) {
        const name = state.dataset.factionById.get(id)?.name ?? `Faction ${id}`;
        while ((trial.reputation.get(id) ?? 0) < threshold &&
          addReputationGrind(trial, id, name, threshold, protectedGoals, undefined, quest.name)) { /* continue through rank caps */ }
      }
      const name = state.dataset.factionById.get(faction)?.name ?? `Faction ${faction}`;
      const completed = record ? addReputationDelivery(trial, faction, name, standingPoints(goal), false, quest.id)
        : playReputationQuest(trial, quest);
      if (!completed || (trial.reputation.get(faction) ?? 0) <= (state.reputation.get(faction) ?? 0)) continue;
      Object.assign(state, trial, { postQuestDeficits: deficits });
      return true;
    }
  }
  return false;
}

/** Pause a normal end-of-route farm at a standing that can open a selected
 * reward, so the quest pass gets a chance to spend it before farming on. */
function nextStandingUnlock(state: PlannerState, faction: number, target: number): number {
  const current = state.reputation.get(faction) ?? 0;
  let next = target;
  for (const [beneficiary, goal] of state.repTargets) {
    if ((state.reputation.get(beneficiary) ?? 0) >= standingPoints(goal)) continue;
    for (const quest of state.index.forReputation(beneficiary)) {
      if (state.done.has(quest.id)) continue;
      for (const gate of [quest.minRepGate, ...(quest.repObjectives ?? [])]) {
        if (gate?.[0] === faction && gate[1] != null && current < gate[1] && gate[1] < next) next = gate[1];
      }
    }
    for (const source of state.dataset.repeatables) {
      if (factionGain(source.rewards, beneficiary) <= 0 || (state.repTurnIns.get(source.id) ?? 0) >= deliveryLimit(source)) continue;
      const quest = state.dataset.questById.get(source.id);
      for (const gate of [source.minRepGate, quest?.minRepGate, ...(quest?.repObjectives ?? [])]) {
        if (gate?.[0] === faction && gate[1] != null && current < gate[1] && gate[1] < next) next = gate[1];
      }
    }
  }
  return next;
}

/** A repeat starts with fresh counters. Price a complete loop from the giver,
 * even if the first quest used imported partial credit or carried materials. */
function addQuestCircuit(state: PlannerState, record: RepeatableQuest, faction: number, name: string, target: number): boolean {
  const quest = state.dataset.questById.get(record.id);
  if (!quest || !record.questCircuit || !state.done.has(quest.id) || state.inLog.has(quest.id) ||
      quest.minLevel > state.level || !hasRace(quest, state.character.race) || !hasClass(quest, state.character.class) ||
      state.prefs.excludedZones.includes(quest.zone) || !reputationQuestAllowed(state, quest)) return false;
  const giver = deliveryLocation(state, quest.start);
  if (!giver || quest.start?.id !== quest.end?.id) return false;
  const before = state.reputation.get(faction) ?? 0;
  const payout = factionGain(record.rewards, faction, state);
  if (payout <= 0 || before >= target) return false;
  const count = Math.ceil((target - before) / payout);
  const started = state.minutes;
  moveTo(state, giver);
  const loop = forkPlannerState(state);
  loop.done.delete(quest.id);
  for (const item of record.requiredItems) loop.bagItems.delete(item.id);
  // The index keeps any imported counters for the first trip only.
  const work = loop.index.objectivesFor(quest);
  if (work.length !== quest.objectives.length || work.some((o, i) => o.amount !== quest.objectives[i].amount) ||
      !canWorkQuest(loop, quest)) return false;
  const trip = questValue(loop, quest);
  if (!trip.end || !Number.isFinite(trip.minutes) || trip.minutes <= 0) return false;
  state.minutes += count * trip.minutes;
  for (const item of record.requiredItems) spendBagItem(state, item.id, count * item.amount);
  refreshMaterialReadiness(state);
  const card: PayoutCard = {};
  addReputationRewards(state, record.rewards, 42000, `delivery/${record.id}`, quest.name, card, count);
  const after = state.reputation.get(faction)!;
  card.id = addStep(state, {
    kind: "reputation", questId: quest.id, questName: quest.name, deliveryCount: count,
    title: `Repeat ${quest.name} ×${count}`,
    detail: `Accept from ${quest.start!.name}. ${record.questCircuit} Return for ${payout} reputation and take the quest again until you reach the target.`,
    ...npcFields(quest.start), zone: giver.zone, x: giver.x, y: giver.y,
    reputationTarget: { faction, name, points: Math.min(target, after) },
    reputationFarm: { faction, gain: after - before, seconds: (state.minutes - started) * 60 },
  }).id;
  return after > before;
}

/** Compare the time actually charged for travel, materials, dungeon runs and kills.
 * Shared rewards count only while they advance another selected goal. */
function addFastestReputationFarm(state: PlannerState, faction: number, name: string, target: number, protectedGoals: Set<number>): boolean {
  const deliveries = state.dataset.repeatables.filter(record => (record.farm || record.questCircuit) && factionGain(record.rewards, faction) > 0);
  const instances = state.index.dungeons.filter(d => dungeonReputation.get(d.id)?.faction === faction);
  if (!deliveries.length && !instances.length) return addReputationGrind(state, faction, name, target, protectedGoals);

  let best: PlannerState | undefined;
  let bestRate = 0;
  let lowestLoss = Infinity;
  function compare(candidate: PlannerState) {
    let gain = 0, loss = 0;
    for (const [id, rank] of state.repTargets) {
      const ceiling = id === faction ? target : standingPoints(rank);
      const delta = Math.min(ceiling, candidate.reputation.get(id) ?? 0) - Math.min(ceiling, state.reputation.get(id) ?? 0);
      if (delta < 0 && protectedGoals.has(id)) return;
      if (delta < 0) loss -= delta;
      else gain += delta;
    }
    if (gain <= 0) return;
    const lossPerPoint = loss / gain;
    const rate = gain / Math.max(0.001, candidate.minutes - state.minutes);
    if (lossPerPoint < lowestLoss || (lossPerPoint === lowestLoss && rate > bestRate)) {
      lowestLoss = lossPerPoint;
      bestRate = rate;
      best = candidate;
    }
  }
  const kills = forkPlannerState(state);
  if (addReputationGrind(kills, faction, name, target, protectedGoals)) compare(kills);
  for (const dungeon of instances) {
    const run = forkPlannerState(state);
    if (addDungeonFarm(run, dungeon, dungeonReputation.get(dungeon.id)!, name, target)) compare(run);
  }
  for (const record of deliveries) {
    const delivery = forkPlannerState(state);
    if (record.questCircuit) {
      if (addQuestCircuit(delivery, record, faction, name, target)) compare(delivery);
      continue;
    }
    if (!addReputationDelivery(delivery, faction, name, target, false, record.id)) continue;
    compare(delivery);
    if (record.schedule !== "once" || (delivery.reputation.get(faction) ?? 0) >= target) continue;
    // The trip to a new quest giver can pay for itself over many repeats.
    for (const repeat of deliveries) {
      if (repeat.schedule !== "repeatable" || !(repeat.preAll?.includes(record.id) || repeat.preAny?.includes(record.id))) continue;
      const chain = forkPlannerState(delivery);
      if (addReputationDelivery(chain, faction, name, target, false, repeat.id)) compare(chain);
    }
  }
  if (!best) return false;
  Object.assign(state, best);
  return true;
}

function addReputationPhase(state: PlannerState, optimizeQuestOrder: boolean, seed: number | undefined,
  preserveDeficits: ReadonlyMap<number, number> | undefined, exactDungeonStops: boolean): boolean {
  if (!state.prefs.reputationGoals?.length) return false;
  const targetLevel = state.prefs.targetLevel;
  if (state.level < targetLevel) {
    if (state.prefs.reputationGoals.some(g => (state.reputation.get(g.factionId) ?? 0) < standingPoints(g.target))) {
      addStep(state, { kind: "reputation", title: "Reputation farming deferred",
        detail: `The route reached level ${state.level}. End-of-route reputation farming starts at level ${targetLevel}.`,
        zone: state.position.zone ?? 0, x: state.position.x ?? 50, y: state.position.y ?? 50 });
    }
    return false;
  }
  let reordered = false;
  const repeatableIds = new Set(state.repSources.keys());
  const goals = [...state.prefs.reputationGoals];
  if (seed !== undefined && seed !== 0) {
    const random = mulberry32(seed);
    for (let i = goals.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [goals[i], goals[j]] = [goals[j], goals[i]];
    }
  }
  const introduced = new Set<number>();
  state.postQuestDeficits = preserveDeficits;
  let grinding = false;
  for (;;) {
    let madeProgress = false;
    const protectedGoals = new Set<number>();
    for (const goal of goals) {
      const earned = state.reputation.get(goal.factionId) ?? 0;
      const targetPoints = standingPoints(goal.target);
      if (earned >= targetPoints) {
        protectedGoals.add(goal.factionId);
        continue;
      }
      const factionName = state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`;
      const first = state.steps.length;
      const point = state.position;
      const time = state.minutes;
      while ((state.reputation.get(goal.factionId) ?? 0) < targetPoints) {
        if (grinding) {
          const threshold = nextStandingUnlock(state, goal.factionId, targetPoints);
          if (addFastestReputationFarm(state, goal.factionId, factionName, threshold, protectedGoals) &&
              (state.reputation.get(goal.factionId) ?? 0) < threshold) continue;
          break;
        }
        if (seed !== undefined && addReputationDelivery(state, goal.factionId, factionName, targetPoints, true, undefined, r => !r.farm)) continue;
        reordered = addReputationQuests(state, goal.factionId, targetPoints, repeatableIds, optimizeQuestOrder) || reordered;
        if ((state.reputation.get(goal.factionId) ?? 0) >= targetPoints) break;
        if (addReputationDelivery(state, goal.factionId, factionName, targetPoints, false, undefined, r => !r.farm)) continue;
        if (addReputationDungeon(state, goal.factionId, exactDungeonStops)) continue;
        break;
      }
      protectedGoals.add(goal.factionId);
      if (first === state.steps.length) continue;
      madeProgress = true;
      if (introduced.has(goal.factionId)) continue;
      introduced.add(goal.factionId);
      const advice = reputationAdvice(goal.factionId, earned);
      state.steps.splice(first, 0, {
        id: `s${++state.stepId}`, time, level: state.level, kind: "reputation",
        title: `Level ${targetLevel} reputation: ${factionName} to ${standingLabel(goal.target)}`,
        detail: `${earned.toLocaleString()} / ${targetPoints.toLocaleString()} reputation.` +
          (state.dataset.meta.reputationBases?.[goal.factionId] && !state.character.reputations?.some(r => r.id === goal.factionId)
            ? " Starting standing estimated from character race and class." : "") +
          (advice ? ` ${advice}` : ""),
        zone: point.zone ?? 0, zoneName: zoneName(state.dataset, point.zone), x: point.x ?? 50, y: point.y ?? 50,
      });
    }
    // A later faction can unlock an earlier source. During farming, each
    // batch improves its target while preserving higher-priority progress.
    if (!grinding && !madeProgress && preserveDeficits) madeProgress = unlockReputationReward(state, preserveDeficits);
    if (grinding && !madeProgress) break;
    // Farming can change eligibility for quests and deliveries in other factions.
    // Exhaust those newly opened rewards before scheduling another farming pass.
    grinding = !madeProgress;
  }

  // A later signed reward can change an earlier goal's final standing.
  for (const goal of goals) {
    const earned = state.reputation.get(goal.factionId) ?? 0;
    const targetPoints = standingPoints(goal.target);
    const factionName = state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`;
    if (earned < targetPoints) {
      const limited = state.dataset.repeatables.filter(source => !source.farm && source.schedule === "repeatable" &&
        source.maxTurnInsPerReset == null && state.repTurnIns.get(source.id) === ESTIMATED_DELIVERY_LIMIT &&
        factionGain(source.rewards, goal.factionId) > 0);
      const cappedPouches = goal.factionId === 369 && earned >= 20999 && state.repTurnIns.has(1878);
      const cappedCove = goal.factionId === 2827 && !state.prefs.excludedZones.includes(440) &&
        state.index.forKillReputation(2827).some(mob => mob.locations.some(p => p.zone === 440) &&
          mob.awards.some(a => a.faction === 369 && a.classicStandingCap != null &&
            (state.reputation.get(369) ?? -Infinity) >= a.classicStandingCap &&
            a.spillover?.some(s => s.faction === 2827 && !s.continuesAfterCap)));
      const reasons = [`${standingLabel(goal.target)} needs ${(targetPoints - earned).toLocaleString()} more ${factionName} reputation.`];
      const advice = reputationAdvice(goal.factionId, earned);
      if (!introduced.has(goal.factionId) && advice) reasons.push(advice);
      if (cappedPouches) reasons.push("Water Pouch Bounty rewards are estimated through Honored. Payouts at Revered are unverified.");
      if (cappedCove) reasons.push("The guide counts Powderfuse from Lost Rigger Cove pirates while they still pay Gadgetzan reputation. Whether they keep paying Powderfuse after the Gadgetzan cap is unverified on Forever.");
      if (goal.factionId === 2827 && earned >= standingPoints("revered") && state.repTurnIns.has(7726)) {
        reasons.push("Refuel for the Zapping has paid Powderfuse while Honored. Its payout at Revered is unverified.");
      }
      for (const source of limited) reasons.push(`The guide includes ${ESTIMATED_DELIVERY_LIMIT} turn-ins of ${source.name}. The live reward ceiling is unknown.`);
      addStep(state, {
        kind: "reputation",
        title: limited.length ? `${factionName} repeatable estimate reached` : `No reliable ${factionName} source left`,
        detail: reasons.join(" "),
        zone: state.position.zone ?? 0,
        x: state.position.x ?? 50,
        y: state.position.y ?? 50,
      });
    }
  }
  return reordered;
}

function questValue(state: PlannerState, quest: Quest): { xp: number; minutes: number; start: QuestStart | null; end: Location | null; crossRegion: boolean } {
  const alreadyAccepted = quest.instantTurnIn || state.inLog.has(quest.id);
  const recovery = alreadyAccepted && quest.starterEncounter && !state.ready.has(quest.id) && !state.bagItems.has(quest.sourceItem!);
  const current: Location = {
    zone: state.position.zone ?? quest.zone,
    x: state.position.x ?? 50,
    y: state.position.y ?? 50,
  };
  // Never invent a zone-center location for a quest with missing world data.
  // Item-started and rare-drop quests often have no start/end in the dataset, and
  // a made-up marker is worse than leaving the quest out of the route.
  const start: QuestStart | null = recovery ? planStarterEncounter(state, quest, current, state.level) :
    alreadyAccepted ? current : plannedQuestStart(state, quest);
  const end = start ? deliveryLocation(state, quest.end, start) : null;
  if (!start || !end) {
    return { xp: 0, minutes: 0, start: null, end: null, crossRegion: false };
  }
  const regions = new Set<number>();
  const baseRegion = regionOf(start?.zone ?? quest.zone);
  if (baseRegion != null) regions.add(baseRegion);
  let minutes = 0;
  let cursor: Point = state.position;
  if (quest.jaedenarDisguise && quest.id !== 7623) {
    const supply = shadowHoldSupply(state, quest);
    if (supply) {
      if (supply.copper && supply.point) {
        minutes += journeyMinutes(state, cursor, supply.point, minutes) + AUCTION_PURCHASE_MINUTES;
        cursor = supply.point;
      }
      const at = shadowHoldPotionPoint(state, cursor);
      minutes += journeyMinutes(state, cursor, at, minutes);
      cursor = at;
    }
  }
  if (!alreadyAccepted || recovery) {
    minutes += pickupTripMinutes(state, quest, cursor, start, minutes);
    cursor = start;
  }
  let xp = quest.xp * questXpFactor(state.level, quest.level) + (alreadyAccepted && !recovery ? 0 : starterMobXp(state, quest, start));
  for (const objective of questWork(state, quest) ?? []) {
    if (objective.type === "reputation") continue;
    const { location, workMinutes, xp: objectiveXp } = objectiveDestination(state, objective, cursor, quest);
    if (!location && objective.type === "item" && objective.target != null && MARKET_CRAFTS.has(objective.target)) {
      return { xp: 0, minutes: 0, start: null, end: null, crossRegion: false };
    }
    if (location) {
      const region = regionOf(location.zone);
      if (region != null) regions.add(region);
      if (!objective.followNpc && (location.source !== "escort" || alreadyAccepted)) minutes += journeyMinutes(state, cursor, location, minutes);
      cursor = objective.returnEachTo ?? location;
    }
    minutes += workMinutes ?? objectiveWorkMinutes(state, quest, objective, location);
    xp += objectiveXp ?? objectiveMobXp(state, quest, objective, location);
  }
  if (end) {
    const region = regionOf(end.zone);
    if (region != null) regions.add(region);
    minutes += journeyMinutes(state, cursor, end, minutes);
  }
  return { xp, minutes: minutes + 0.25, start, end, crossRegion: regions.size > 1 };
}

/** Best XP hiding behind this quest in its follow-ups, two links deep. */
function chainValue(dataset: Dataset, done: Set<number>, questId: number): number {
  let best = 0;
  for (const childId of dataset.children.get(questId) ?? []) {
    if (done.has(childId)) continue;
    const child = dataset.questById.get(childId);
    if (!child) continue;
    if (child.xp > best) best = child.xp;
    for (const grandId of dataset.children.get(childId) ?? []) {
      if (done.has(grandId)) continue;
      const grand = dataset.questById.get(grandId);
      if (grand && grand.xp * 0.6 > best) best = grand.xp * 0.6;
    }
  }
  return best;
}

/** Rank an unrewarded introduction by a paid quest it actually unlocks. */
function levelingLeadInRate(state: PlannerState, quest: Quest): number {
  const children = (state.dataset.children.get(quest.id) ?? []).map(id => state.dataset.questById.get(id))
    .filter((child): child is Quest => !!child && (child.xp > 0 || !!child.summonsLootFor) && !state.done.has(child.id) &&
      state.index.eligibleQuestIds.has(child.id) && !pickupPrerequisitesMet(state, child));
  if (!children.length) return 0;
  const trial = forkPlannerState(state);
  addQuest(trial, quest);
  if (!trial.done.has(quest.id)) return 0;
  let best = 0;
  for (const child of children) {
    if (trial.done.has(child.id)) {
      best = Math.max(best, (trial.xpTotal - state.xpTotal) / Math.max(0.6, trial.minutes - state.minutes));
      continue;
    }
    if (!isQuestAvailable(trial, child) || !canWorkQuest(trial, child) || !timedQuestFits(trial, child)) continue;
    const dungeon = trial.index.dungeonFor(child);
    if (dungeon && !trial.prefs.dungeons.includes(dungeon.id)) continue;
    const value = questValue(trial, child);
    if (value.start && value.end) best = Math.max(best, value.xp / Math.max(0.6, trial.minutes - state.minutes + value.minutes));
  }
  return best;
}

function conflictsWithLog(state: PlannerState, quest: Quest): boolean {
  if (quest.replacesStarterFor != null) {
    const target = quest.replacesStarterFor;
    const next = state.dataset.questById.get(target);
    if (!next?.sourceItem || !state.index.eligibleQuestIds.has(target) || state.done.has(target) || state.inLog.has(target) ||
        carriedStarter(state, next)) return true;
  }
  for (const other of state.index.exclusiveWith.get(quest.id) ?? []) {
    if (state.done.has(other) || state.index.uncertainHistory.has(other)) return true;
  }
  for (const other of state.index.heldConflicts.get(quest.id) ?? []) {
    if (state.inLog.has(other) || state.index.unusableLogQuests.has(other)) return true;
  }
  return false;
}

function pickupPrerequisitesMet(state: PlannerState, quest: Quest): boolean {
  // The active log is direct evidence of acceptance even if the profile
  // lacks completion history for an earlier quest or an old quest ID.
  return state.inLog.has(quest.id) || prerequisiteTurnInsMet(quest, state.done);
}

function isQuestAvailable(state: PlannerState, quest: Quest, deferred = false, summoning = false): boolean {
  const done = state.done;
  const level = state.level;
  const questZone = state.dataset.zoneById.get(quest.zone);
  if (!questZone) return false;
  if (done.has(quest.id) && !quest.replacesStarterFor && !summoning) return false;
  if (quest.summonsLootFor) {
    const next = state.dataset.questById.get(quest.summonsLootFor);
    if (done.has(quest.summonsLootFor) || (next && next.objectives.length && next.objectives.every(o =>
      o.type === "item" && o.target != null && (state.bagItems.get(o.target) ?? 0) >= o.amount))) return false;
  }
  if (!reputationQuestAllowed(state, quest, false, undefined, summoning)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  if (!deferred && quest.level > level + 5) return false;
  if (!deferred && quest.level < level - 11) {
    // A grey quest is still worth it when it opens something useful, or when it
    // advances a selected reputation goal that has not been reached yet.
    const children = state.dataset.children.get(quest.id) ?? [];
    if (!children.length && reputationGainFor(state, quest) <= 0) return false;
  }
  if (quest.minLevel > level) return false;
  if (quest.maxLevel != null && level > quest.maxLevel) return false;
  if (!pickupPrerequisitesMet(state, quest)) return false;
  if (conflictsWithLog(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone)) return false;
  if (isClassQuest(quest) && !state.prefs.includeClassQuests) return false;
  if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill ?? -1)) return false;
  if (!summoning && quest.xp <= 0 && !isClassQuest(quest) &&
      !quest.rewardItems.some(item => !item.choice && state.index.questMaterials.has(item.id))) {
    if (!quest.objectives.length && !reputationGainFor(state, quest) && !levelingLeadInRate(state, quest)) return false;
    // An immediate exchange such as 200 shells for 200 arrows cannot level the
    // character. Keep exchanges that unlock work or advance a chosen goal.
    if (quest.requestItemsNpc && quest.rewardMoney <= 0 && !state.inLog.has(quest.id) &&
        !state.dataset.children.get(quest.id)?.length && !isProfessionQuest(quest) &&
        !reputationGainFor(state, quest) && !state.index.hasQuestKillAwards(quest)) return false;
  }
  return true;
}

/** Read-only diagnostics for an isolated catalog replay which produced no hand-in. */
export function inspectQuestCandidate(state: PlannerState, id: number): string[] {
  const q = state.dataset.questById.get(id);
  if (!q) return ["Absent from the candidate catalog"];
  const reasons: string[] = [];
  const held = state.inLog.has(id);
  if (held && (state.importedDeadlines.get(id) ?? Infinity) <= state.minutes) reasons.push("The imported quest timer has expired");
  else if (held && state.unmeasuredTimers.has(id)) reasons.push("The imported quest has no verified remaining countdown");
  if (q.routeRestriction) reasons.push(q.routeRestriction);
  if (q.unresolvedRequirements?.length) reasons.push(`Unresolved quest work: ${q.unresolvedRequirements.join(", ")}`);
  if (q.liveOffer && !held) reasons.push(q.liveOffer);
  if (q.offeredAtTurnIn && !held && (state.steps.at(-1)?.kind !== "turnin" || state.steps.at(-1)?.questId !== q.offeredAtTurnIn)) {
    const parent = state.dataset.questById.get(q.offeredAtTurnIn);
    reasons.push(`The temporary giver offers this quest during the hand-in for ${parent?.name ?? q.offeredAtTurnIn}.`);
  }
  if (q.liveTurnIn) reasons.push(q.liveTurnIn);
  if (state.index.summonHelpers.has(id)) reasons.push("Only offered during its parent encounter");
  if (q.replacesStarterFor) reasons.push(`Replacement for missing starter of quest ${q.replacesStarterFor}`);
  if (!held && state.character.bagFreeSlots != null && (q.itemOnAccept || q.sourceItem || q.alternateStarterItems?.length) &&
      !pickupBagStock(state, q, state.level)) reasons.push("Make room in your bags for the item needed at quest pickup");
  if (!held && !plannedQuestStart(state, q)) {
    reasons.push(q.start?.instruction && !bestLocation(q.start) ? contactDirections("Unmapped pickup at", q.start)
      : "No usable pickup contact or starter in this snapshot");
  }
  if (!deliveryLocation(state, q.end)) {
    reasons.push(q.end?.instruction && !bestLocation(q.end) ? contactDirections("Unmapped hand-in at", q.end)
      : "No mapped hand-in contact");
  }
  if (q.rewardMoney < -state.moneyCopper) reasons.push("Insufficient money for the hand-in fee");
  if (q.dungeonVendorKit && dungeonKitPurchase(state, q) === null)
    reasons.push("The personal ritual kit is incomplete and its missing tools cannot be purchased with this character snapshot");
  if (q.jaedenarDisguise && shadowHoldSupply(state, q) === null)
    reasons.push("A Shadowy Potion is needed for Shadow Hold and this character cannot obtain the refill from Gorzeeki");
  if (q.requiredWrit && !state.bagItems.has(q.requiredWrit)) reasons.push("Required Craftsman's Writ is absent");
  if (q.requiredContactItem && !hasContactItem(state, q.requiredContactItem)) reasons.push(q.start?.instruction ?? "Missing the item required to speak to the quest contact");
  if (q.requiredParcel && held && !state.bagItems.has(q.requiredParcel) && !state.wornExchangeItems.has(q.requiredParcel)) reasons.push("Required courier item is absent from the bags and equipment");
  if (!pickupPrerequisitesMet(state, q)) reasons.push("Prerequisite turn-ins missing");
  if (conflictsWithLog(state, q)) reasons.push("Closed by quest history, an active alternative or an owned starter");
  const repAllowed = reputationQuestAllowed(state, q);
  if (!repAllowed && !reasons.length) reasons.push("Quest offer or delivery gate blocks this snapshot");
  if (state.level === 60 && state.index.dungeons.every(d => !d.quests.includes(id)) && reputationGainFor(state, q) <= 0)
    reasons.push("At level 60 this quest contributes to neither a selected dungeon nor an unfinished standing");
  const dungeon = state.index.dungeonFor(q);
  if (dungeon && state.level < dungeon.levelMin - 1) reasons.push(`Below the entry level for ${dungeon.name}`);
  if (!state.ready.has(id) && !canWorkQuest(state, q, state.level, dungeon ? "dungeon" : outdoorCombat(state), dungeon)) {
    const length = reasons.length;
    for (const objective of missingQuestItems(state.index.objectivesFor(q), state.bagItems)) {
      if (objective.manualAction) reasons.push(objective.manualAction);
      const points = objective.locations;
      const npc = points[0]?.sourceId;
      if (!objective.itemAction || !npc || !points.every(p => p.sourceId === npc && (p.source === "npc" || p.source === "fight"))) continue;
      const required = Math.min(...points.map(p => minimumFightLevel(state.dataset, npc,
        dungeon && dungeonContainsArea(dungeon, p.area ?? p.zone) ? "dungeon" : outdoorCombat(state), q.level)));
      if (Number.isFinite(required) && required > state.level) {
        reasons.push(`${state.dataset.npcs[npc]?.name ?? objective.name} requires player level ${required} under the selected combat settings`);
      }
    }
    if (reasons.length === length) reasons.push("Required work has no eligible source or encounter at this level");
  }
  if (!reasons.length && !timedQuestFits(state, q, state.ready.has(id))) reasons.push("Cannot reach the hand-in before the timer expires");
  if (!reasons.length && !isQuestAvailable(state, q)) {
    if (q.level < state.level - 11 && reputationGainFor(state, q) <= 0) reasons.push("Quest is grey and has no useful follow-up or selected standing");
    else if (q.xp <= 0 && !q.objectives.length) reasons.push("No independent leveling work or reward used on this route");
    else reasons.push("Outside the leveling candidate rules");
  }
  if (!reasons.length) {
    const candidates = buildCandidates(state);
    const candidate = candidates.find(c => c.quest?.id === id || c.dungeonQuests?.some(quest => quest.id === id));
    const chosen = candidates.sort((a, b) => b.score - a.score)[0];
    if (candidate && chosen && chosen !== candidate) {
      reasons.push(`Eligible but the isolated route prioritizes ${chosen.quest?.name ?? chosen.dungeon?.name ?? chosen.kind}`);
    } else if (q.instantTurnIn && q.activeParent) reasons.push(`Optional exchange while quest ${q.activeParent} is active`);
    else if (!candidate && !dungeon && !Number.isFinite(questValue(state, q).minutes)) {
      reasons.push("No finite route through the objectives and back to the hand-in");
    } else if (!candidate) reasons.push("No eligible leveling, dungeon or turn-in candidate in this snapshot");
  }
  return reasons;
}

/** A missing dungeon quest is worth a detour only if it gives gear or selected reputation. */
function dungeonQuestRequired(state: PlannerState, quest: Quest): boolean {
  if ((quest.rewardItems?.length ?? 0) > 0) return true;
  return quest.reputationRewards.some(
    (reward) => reward.amount > 0 && questRewardApplies(reward, state) && state.prefs.reputationGoals.some((goal) => goal.factionId === reward.faction),
  );
}

function buildCandidates(state: PlannerState): Candidate[] {
  const candidates: Candidate[] = [];
  const done = state.done;
  const level = state.level;
  const target = state.prefs.targetLevel;

  const currentZone = state.position.zone;
  const currentContinent = currentZone ? state.dataset.zoneById.get(currentZone)?.continent : undefined;
  const currentRegion = regionOf(currentZone);

  const selectedDungeons = state.index.dungeons;
  const breadcrumbFor = state.index.breadcrumbs;

  // Pick up unfinished work only when already passing its giver and a later level
  // on this route can make it safe. Keep the selected reserve for current work.
  const position = state.position;
  if (position.zone != null && position.x != null && position.y != null &&
    freeQuestSlots(state) > state.advancePickupReserve) {
    const here = { zone: position.zone, x: position.x, y: position.y };
    for (const quest of state.index.pickupsInZone(position.zone)) {
      if (quest.instantTurnIn || state.inLog.has(quest.id) || state.done.has(quest.id) || state.index.dungeonFor(quest) ||
        state.index.exclusiveWith.has(quest.id) || !isQuestAvailable(state, quest, true)) continue;
      const start = plannedQuestStart(state, quest, position);
      if (!start || start.zone !== position.zone || (!isBagPickup(start) && !withinBatchRadius(state.dataset, here, start))) continue;
      const futureLevel = Math.min(target, quest.maxLevel ?? target);
      if (canWorkQuest(state, quest) || !canWorkQuest(state, quest, futureLevel)) continue;
      // A reachable giver and safe fights do not guarantee a path back from
      // the final objective. Apply the same trip check as an immediate pickup.
      const future = questValue({ ...state, level: futureLevel }, quest);
      if (!future.start || !Number.isFinite(future.minutes)) continue;
      const minutes = pickupTripMinutes(state, quest, position, start);
      candidates.push({ kind: "pickup", quest, score: TURNIN_AT_FEET_BONUS / minutes, xp: 0, minutes, start, end: isBagPickup(start) ? walkOrigin(start) ?? null : start });
    }
  }

  for (const quest of state.index.atLevel(level)) {
    // Completed quests in the log are handled by the turn-in pass below. Treating
    // them as normal quests would either duplicate the step or run grey-quest
    // filters against work the player has already done.
    if (state.ready.has(quest.id)) continue;
    if (!isQuestAvailable(state, quest)) continue;
    if (!timedQuestFits(state, quest)) continue;
    const questZone = state.dataset.zoneById.get(quest.zone)!;

    const dungeon = state.index.dungeonFor(quest);
    // The item next to this giver belongs to the follow-up. An already
    // accepted introduction can be taken outside even if the item was missed.
    const carriedIntroduction = quest.start?.adjacentLoot && state.inLog.has(quest.id) && !quest.objectives.length &&
      !state.index.dungeonAt(deliveryLocation(state, quest.end));
    if (dungeon && !carriedIntroduction) {
      if (!state.prefs.dungeons.includes(dungeon.id)) continue;
      // A quest with no objectives is a breadcrumb or lead-in, not work inside the
      // instance: plan it like a normal quest so its giver and turn-in are in the route.
      if (quest.objectives.length > 0) continue;
      // A selected dungeon's breadcrumb is handled by the pickup/turn-in
      // candidates, so it can be carried until the route passes its NPCs.
      if (breadcrumbFor.has(quest.id)) continue;
      const start = plannedQuestStart(state, quest);
      const end = deliveryLocation(state, quest.end);
      if (state.index.dungeonAt(start) || state.index.dungeonAt(end) ||
        isInsideDungeon(dungeon, start, quest.start) || isInsideDungeon(dungeon, end, quest.end)) continue;
    }

    let value;
    if (canWorkQuest(state, quest)) value = questValue(state, quest);
    else {
      const supplied = planSuppliedQuest(state, quest);
      if (!supplied) continue;
      const start = state.inLog.has(quest.id) ? state.position : plannedQuestStart(state, quest);
      const end = supplied.position;
      if (!located(start) || !located(end)) continue;
      value = { start, end, xp: supplied.xpTotal - state.xpTotal, minutes: supplied.minutes - state.minutes,
        crossRegion: regionOf(start.zone) !== regionOf(end.zone) };
    }
    if (!value.start || !Number.isFinite(value.minutes)) continue;
    const chain = chainValue(state.dataset, state.done, quest.id);
    let score = !value.xp && (!quest.objectives.length || quest.summonsLootFor) ? levelingLeadInRate(state, quest) : value.xp / Math.max(0.6, value.minutes);
    score *= 1 + Math.min(0.45, chain / 6000);
    const reputationGain = reputationGainFor(state, quest);
    if (reputationGain > 0) {
      // A grey quest can have no XP but still be the best way to advance a
      // selected reputation goal, so give the reputation a small score floor.
      score = Math.max(score, (reputationGain * 3) / Math.max(0.6, value.minutes));
      score *= 1 + Math.min(0.9, reputationGain / 200);
    }
    if (quest.classReqs.length) score = Math.max(score, 70) * 1.45;
    if (isProfessionQuest(quest)) score *= 0.55;
    if (state.prefs.preferredZones.includes(quest.zone)) score *= 1.22;
    else if (state.prefs.preferredZones.length > 0) score *= 0.94;
    if (dungeon) score *= 1.08;
    // Stay in the region the character is already in. Without this, a global
    // greedy score produces a zig-zag across both continents.
    const questRegion = regionOf(quest.zone);
    if (!state.compareZoneVisits) {
      if (currentRegion && questRegion === currentRegion) score *= 1.7;
      else if (questRegion != null && state.visitedRegions.has(questRegion)) score *= 0.12;
      else {
        const questContinent = questZone.continent;
        score *= currentContinent != null && questContinent === currentContinent ? 0.78 : 0.42;
      }
    }
    if (value.minutes > 12) score *= 0.82;
    if (value.minutes > 22) score *= 0.7;
    // Prefer quests the character can handle now; a quest several levels above is
    // more dangerous and should wait until the route has caught up.
    if (quest.level > level + 2) score *= 0.75;
    else if (quest.level > level) score *= 0.9;
    else score *= 1.05;
    if (state.rng && state.jitter) score *= 1 + (state.rng() - 0.5) * state.jitter;
    if (level >= target) break;
    // An escort already moving beside the player takes precedence over a new errand.
    if (state.inLog.has(quest.id) && (quest.timeLimit || state.index.objectivesFor(quest).some(o => o.followNpc))) score = Infinity;
    candidates.push({ kind: "quest", quest, score, xp: value.xp, minutes: value.minutes, start: value.start, end: value.end, crossRegion: value.crossRegion });
  }

  // Pick up dungeon quests and their breadcrumbs when the route is already in
  // the giver's region. They can sit in the log until the dungeon is due.
  const pickups = new Map<number, { quest: Quest; dungeon: Dungeon; futureXp: number }>();
  const considerPickup = (quest: Quest, dungeon: Dungeon, futureXp: number) => {
    if (state.dungeonRunsDone.has(dungeon.id)) return;
    if (done.has(quest.id) || state.inLog.has(quest.id) || state.pendingTurnIns.has(quest.id)) return;
    if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return;
    if (!reputationQuestAllowed(state, quest)) return;
    if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return;
    if (quest.timeLimit || quest.minLevel > level || (quest.maxLevel != null && level > quest.maxLevel)) return;
    if (!pickupPrerequisitesMet(state, quest)) return;
    if (conflictsWithLog(state, quest)) return;
    if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill ?? -1)) return;
    const start = plannedQuestStart(state, quest);
    if (!start) return;
    if (state.index.dungeonAt(start) || isInsideDungeon(dungeon, start, quest.start)) return;
    if (regionOf(start.zone) !== currentRegion) return;
    const lastLevel = Math.min(target, dungeon.levelMax + 6, quest.maxLevel ?? target);
    // Use the same visit and quest windows as dungeonCandidates. The giver
    // may offer work several levels before a likely run can credit it.
    const needsRun = quest.objectives.length > 0 || isInsideDungeon(dungeon, deliveryLocation(state, quest.end, start), quest.end);
    if (needsRun && (lastLevel < Math.max(level, dungeon.levelMin - 1) || quest.level < level - 9 ||
      dungeon.entrance.zone == null || state.prefs.excludedZones.includes(dungeon.entrance.zone) ||
      (!state.prefs.mandatoryDungeons.includes(dungeon.id) && quest.level > lastLevel + 1))) return;
    if (!canWorkQuest(state, quest, lastLevel, "dungeon", dungeon)) return;
    const existing = pickups.get(quest.id);
    if (!existing || futureXp > existing.futureXp) pickups.set(quest.id, { quest, dungeon, futureXp });
  };
  for (const dungeon of selectedDungeons) {
    for (const id of dungeon.quests) {
      const quest = state.dataset.questById.get(id);
      if (!quest || quest.objectives.length === 0) continue;
      considerPickup(quest, dungeon, quest.xp * questXpFactor(level, quest.level));
    }
  }
  for (const [breadcrumbId, children] of breadcrumbFor) {
    const quest = state.dataset.questById.get(breadcrumbId);
    if (!quest) continue;
    // A breadcrumb is only useful while at least one child quest is still missing.
    const useful = children.some(
      (child) => !done.has(child.id) && !state.inLog.has(child.id) && !state.pendingTurnIns.has(child.id),
    );
    if (!useful) continue;
    const dungeon = state.index.dungeonFor(quest) ?? state.index.dungeonFor(children[0]);
    if (!dungeon) continue;
    const futureXp = Math.max(questTurnInXp(level, quest), ...children.map(child => questTurnInXp(level, child)));
    considerPickup(quest, dungeon, futureXp);
  }
  for (const { quest, dungeon, futureXp } of pickups.values()) {
    const start = plannedQuestStart(state, quest);
    if (!start) continue;
    const minutes = pickupTripMinutes(state, quest, state.position, start);
    const score = (futureXp * 0.25) / Math.max(1, minutes);
    candidates.push({ kind: "pickup", quest, dungeon, score, xp: 0, minutes, start, end: isBagPickup(start) ? walkOrigin(start) ?? null : start });
  }

  // Turn in completed quests and breadcrumbs when the route is in the turn-in
  // NPC's region, instead of forcing the trip right after the run. A ready quest
  // is already done: a dungeon tag must not hide an outside turn-in, and a grey
  // quest still deserves the trip when the route is already at the NPC.
  const turnInIds = new Set<number>(state.pendingTurnIns);
  const distantReady: Candidate[] = [];
  for (const id of state.ready) turnInIds.add(id);
  for (const questId of turnInIds) {
    if (done.has(questId)) continue;
    const quest = state.dataset.questById.get(questId);
    if (!quest || !reputationQuestAllowed(state, quest)) continue;
    const end = deliveryLocation(state, quest.end);
    if (!end) continue;
    const dungeon = state.index.dungeonFor(quest);
    // A turn-in inside an instance can only happen during that dungeon's run.
    // The dungeon card handles it when selected; otherwise the player cannot get in.
    if (state.index.dungeonAt(end) || (dungeon && isInsideDungeon(dungeon, end, quest.end))) continue;
    const distant = regionOf(end.zone) !== currentRegion && !quest.timeLimit;
    if (distant && !state.ready.has(questId)) continue;
    if (!timedQuestFits(state, quest, true)) continue;
    const minutes = journeyMinutes(state, state.position, end) + 0.25;
    const questXp = quest.xp * questXpFactor(level, quest.level);
    const base = state.ready.has(questId) ? READY_TURNIN_BASE : PENDING_TURNIN_BASE;
    let score = ((questXp + base) * 0.5) / Math.max(0.25, minutes);
    if (minutes <= 0.75) score += TURNIN_AT_FEET_BONUS;
    const reputationGain = reputationGainFor(state, quest);
    if (reputationGain > 0) score *= 1 + Math.min(0.9, reputationGain / 200);
    if (quest.timeLimit) score = Infinity;
    const turnins = distant && !state.compareZoneVisits ? distantReady : candidates;
    turnins.push({ kind: "turnin", quest, dungeon, score, xp: questXp, minutes, start: end, end });
  }

  const available = candidates.concat(dungeonCandidates(state, candidates.some(c => c.xp > 0)));
  // A completed quest in another region can still advance an otherwise exhausted route.
  return available.length ? available : distantReady;
}

function dungeonCandidates(state: PlannerState, canEarnXpElsewhere: boolean, ordinaryRun?: Dungeon): Candidate[] {
  const candidates: Candidate[] = [];
  const waiting: Candidate[] = [];
  const level = state.level;
  const currentZone = state.position.zone;
  const currentContinent = currentZone ? state.dataset.zoneById.get(currentZone)?.continent : undefined;
  // Dungeon runs are evaluated as one card rather than as dozens of quests inside.
  for (const dungeon of ordinaryRun ? [ordinaryRun] : state.index.dungeons) {
    const mandatory = (state.prefs.mandatoryDungeons ?? []).includes(dungeon.id);
    if (dungeon.entrance.zone != null && state.prefs.excludedZones.includes(dungeon.entrance.zone)) continue;
    if (state.dungeonRunsDone.has(dungeon.id)) continue;
    if (level < dungeon.levelMin - 1) continue;
    if (level > dungeon.levelMax + 6 && !(mandatory && dungeon.allowClear)) continue;
    const lastLevel = Math.min(state.prefs.targetLevel, dungeon.levelMax + 6);
    const acceptable: Quest[] = [];
    let waitForFight = false;
    for (const id of dungeon.quests) {
      const quest = state.dataset.questById.get(id);
      if (!quest || !canPlanBundledDungeonQuest(state, dungeon, quest)) continue;
      if (canWorkQuest(state, quest, level, "dungeon", dungeon, false, true)) {
        acceptable.push(quest);
      } else if (!ordinaryRun && (quest.objectives.some(o => o.supplierQuest) || otherDungeonObjective(quest, dungeon)) &&
        (mandatory || state.inLog.has(id) || dungeonQuestRequired(state, quest))) {
        const prepared = planDungeonPreparation(state, quest, dungeon);
        if (!prepared) continue;
        const minutes = prepared.minutes - state.minutes;
        const xp = prepared.xpTotal - state.xpTotal;
        candidates.push({ kind: "prepare", dungeon, quest, dungeonQuests: [quest], minutes, xp,
          score: mandatory ? Infinity : (xp + quest.xp) / Math.max(1, minutes),
          start: plannedQuestStart(state, quest), end: located(prepared.position) ? prepared.position : null });
      } else if (!waitForFight && level < lastLevel && (mandatory || state.inLog.has(id) || dungeonQuestRequired(state, quest))) {
        waitForFight = canWorkQuest(state, quest, Math.min(quest.maxLevel ?? lastLevel, lastLevel), "dungeon", dungeon);
      }
    }
    // Run the dungeon once, after the route has picked up every acceptable
    // quest. At the dungeon's level cap, the fallback decides what to skip.
    // A required dungeon runs as soon as it is eligible and takes every
    // acceptable quest. A likely one waits for its pickups until the level cap.
    const deadline = mandatory || level >= dungeon.levelMax;
    // A giver inside the instance cannot be visited by the advance pickup pass.
    const insidePickups = new Set<number>();
    if (!mandatory) {
      for (const quest of acceptable) {
        if (state.inLog.has(quest.id)) continue;
        const start = plannedQuestStart(state, quest, state.position, level, "dungeon", dungeon);
        if (isInsideDungeon(dungeon, start, quest.start)) insidePickups.add(quest.id);
      }
    }
    const missing = acceptable.filter(
      (q) =>
        !state.inLog.has(q.id) &&
        !insidePickups.has(q.id) &&
        !state.ready.has(q.id) &&
        !state.pendingTurnIns.has(q.id) &&
        !q.timeLimit &&
        // A no-objective loot quest has no separate pickup to wait for.
        !(q.sourceItem && q.objectives.length === 0),
    );
    // Once leveling ends there is no further chance to pass a missing
    // giver. Finish the jobs we took without adding optional detours.
    if (!deadline && missing.length && level < state.prefs.targetLevel) continue;
    // Don't spend the only visit while a quest picked up along the way
    // still needs another level to join this run.
    if (!mandatory && level < lastLevel && acceptable.some(q => state.inLog.has(q.id) && !state.ready.has(q.id) &&
      !state.index.wasInOpeningLog(q.id) && q.level > level + 1)) continue;
    const selected = mandatory
      ? acceptable
      : acceptable.filter((q) => {
          if (state.ready.has(q.id)) return true;
          // A carried quest still waits until it is close to the character's level.
          if (state.inLog.has(q.id) || q.timeLimit) return q.level <= level + 1;
          // A no-objective loot quest is completed by the run itself: there is no
          // separate giver step to pick up first, so it can go in immediately.
          if (q.sourceItem && q.objectives.length === 0) return true;
          if (insidePickups.has(q.id)) return q.level <= level + 1;
          // At the deadline, only a required missing quest is worth a detour.
          return deadline && dungeonQuestRequired(state, q);
        });
    let available = eligibleDungeonDeliveries(state, dungeon, selected);
    while (available.some(q => q.timeLimit)) {
      const trial = forkPlannerState(state);
      runDungeon(trial, dungeon, available, false);
      const feasible = available.filter(q => !q.timeLimit || completedQuestInTime(trial, q));
      if (feasible.length === available.length) break;
      available = feasible;
    }
    if (!available.length && !(mandatory && dungeon.allowClear && !waitForFight)) continue;
    const entrance = dungeon.entrance.zone && dungeon.entrance.x != null && dungeon.entrance.y != null
      ? { zone: dungeon.entrance.zone, x: dungeon.entrance.x, y: dungeon.entrance.y }
      : null;
    if (!entrance) continue;
    const estimate = estimateDungeonRoute(state, dungeon, available);
    const { xp, minutes } = estimate;
    // A selected dungeon is a deliberate player choice: make sure it is not
    // silently dropped just because nearby quests score slightly better.
    // A required dungeon goes ahead of every normal quest.
    let score = (xp / Math.max(5, minutes)) * 3.0;
    if (mandatory) score = Number.POSITIVE_INFINITY;
    const reputationGain = available.reduce((sum, quest) => sum + reputationGainFor(state, quest), 0);
    if (reputationGain > 0) score *= 1 + Math.min(0.9, reputationGain / 200);
    if (currentZone && entrance.zone === currentZone) score *= 1.35;
    else if (currentContinent != null && state.dataset.zoneById.get(entrance.zone)?.continent === currentContinent) score *= 0.85;
    else score *= 0.5;
    (waitForFight ? waiting : candidates).push({
      kind: "dungeon",
      dungeon,
      dungeonQuests: available,
      score,
      xp,
      minutes,
      start: estimate.start ?? entrance,
      end: estimate.end ?? entrance,
    });
  }

  // If this is the only way to earn XP, a safe partial run can still unlock progress.
  return canEarnXpElsewhere || candidates.some(c => c.xp > 0) ? candidates : candidates.concat(waiting);
}

function finishDeferredDungeons(state: PlannerState, exactStops: boolean, deficits?: ReadonlyMap<number, number>): void {
  if (state.level < state.prefs.targetLevel || !state.index.dungeons.length) return;
  const startedAtTarget = state.character.level >= state.prefs.targetLevel;
  const candidates = (route: PlannerState) => dungeonCandidates(route, false).filter(({ dungeon, dungeonQuests }) => dungeon &&
    (route.prefs.mandatoryDungeons.includes(dungeon.id) || dungeonQuests?.some(q => route.inLog.has(q.id) &&
      (startedAtTarget || !route.index.wasInOpeningLog(q.id) ||
        !canWorkQuest(route, q, route.character.level, "dungeon", dungeon)))));
  while (state.steps.length < MAX_STEPS) {
    throwIfAborted(state);
    const best = candidates(state).sort((a, b) => b.score - a.score)[0];
    if (!best) break;
    if (!deficits?.size) {
      executeCandidate(state, best, exactStops);
      continue;
    }
    const baseline = forkPlannerState(state);
    executeCandidate(baseline, best, exactStops);
    const early = forkPlannerState(state);
    let winner = baseline;
    if (preserveExpiringReputation(early, baseline.reputation, deficits, baseline.level)) {
      const replay = candidates(early).find(c => c.dungeon?.id === best.dungeon?.id);
      if (replay) {
        executeCandidate(early, replay, exactStops);
        // A farm can close a quest window or make an accepted timer expire.
        // Only keep it together with all the deliveries and standings of the original visit.
        const keptDeliveries = [...baseline.done].every(id => state.done.has(id) ||
          completedQuestInTime(early, state.dataset.questById.get(id)!));
        if (keptDeliveries && [...state.repTargets].every(([id, target]) =>
          (early.reputation.get(id) ?? 0) >= Math.min(standingPoints(target), baseline.reputation.get(id) ?? 0))) winner = early;
      }
    }
    Object.assign(state, winner);
  }
}

const BATCH_RADIUS = 120;
function withinBatchRadius(dataset: Dataset, from: Location, to: Location): boolean {
  if (zoneDistance(dataset, to.zone, from, to) > BATCH_RADIUS) return false;
  return (dataset.terrain?.distance(from, to) ?? 0) <= BATCH_RADIUS;
}
/** A completed quest is mostly a free turn-in; a small base keeps it on the route. */
const READY_TURNIN_BASE = 300;
const PENDING_TURNIN_BASE = 120;
/** A turn-in at the player's feet is free; do it before walking away. */
const TURNIN_AT_FEET_BONUS = 10_000;

function freeQuestSlots(state: PlannerState): number {
  return Math.max(0, QUEST_LOG_CAPACITY - state.inLog.size - state.unidentifiedLogEntries);
}

function slotsForPickup(state: PlannerState, quest: Quest): number {
  const needsChoice = quest.pickupChoice && !quest.pickupChoice.some(id => state.inLog.has(id) || state.done.has(id));
  return Number(!quest.instantTurnIn && !state.inLog.has(quest.id)) + Number(!!needsChoice);
}

interface BatchObjective {
  quest: Quest;
  objective: PlannedObjective;
  location: Location;
}

interface BatchStop {
  location: Location;
  objectives: BatchObjective[];
}

function objectiveStepKind(objective: QuestObjective): StepKind {
  if (isKillObjective(objective)) return "kill";
  if (objective.type === "item") return "collect";
  if (objective.type === "talk") return "talk";
  if (["object", "use", "assemble", "spell", "killcredit"].includes(objective.type)) return "use";
  return "explore";
}

function interactionVerb(type: string): string {
  if (type === "assemble") return "Assemble";
  if (type === "spell") return "Cast";
  if (type === "killcredit") return "Interact with";
  return "Use";
}

/** Share "Wastewander " once in a merged step instead of repeating it. */
function sharedPrefix(names: string[]): string {
  if (names.length < 2) return "";
  let prefix = names[0];
  for (const name of names.slice(1)) {
    while (prefix && !name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix.length >= 4 ? prefix : "";
}

function batchLabel(items: { name: string; amount: number }[], verb: string): string {
  if (!items.length) return "";
  const prefix = sharedPrefix(items.map((item) => item.name));
  const names = items.map((item) => item.name.slice(prefix.length));
  const sameAmount = items.every((item) => item.amount === items[0].amount);
  const body = sameAmount
    ? `${prefix}${names.join(" and ")} ×${items[0].amount}`
    : items.map((item, index) => `${index === 0 ? prefix : ""}${names[index]} ×${item.amount}`).join(" and ");
  return `${verb} ${body}`;
}

/** Whether two quests have objectives in the same camp, or share a kill/drop source. */
function questsOverlap(dataset: Dataset, a: PlannedObjective[], b: PlannedObjective[]): boolean {
  for (const oa of a) {
    if (oa.type === "reputation") continue;
    for (const ob of b) {
      if (ob.type === "reputation") continue;
      if (isKillObjective(oa) && isKillObjective(ob) && oa.target != null && oa.target === ob.target) return true;
      if (isKillObjective(oa) && ob.type === "item" && ob.locations.some((loc) => loc.sourceId === oa.target)) return true;
      if (isKillObjective(ob) && oa.type === "item" && oa.locations.some((loc) => loc.sourceId === ob.target)) return true;
      for (const la of oa.locations) {
        for (const lb of ob.locations) {
          if (la.zone && lb.zone && la.zone === lb.zone && withinBatchRadius(dataset, la, lb)) return true;
        }
      }
    }
  }
  return false;
}

function canBatchQuest(state: PlannerState, quest: Quest): boolean {
  if (quest.starterEncounter) return false;
  if (wornTurnInItems(state, quest).length) return false;
  if (quest.unavailableWhileActive || quest.unavailableSpells || quest.requiredSpell || (quest.rewardSpell && state.index.gateSpells.has(quest.rewardSpell))) return false;
  if (quest.rewardMoney < 0) return false;
  if (quest.orderedObjectives || (quest.instantTurnIn && !state.inLog.has(quest.id)) || quest.pickupChoice ||
      quest.turnInHelpers || quest.objectives.some(o => o.summonQuest || o.supplierQuest)) return false;
  if (state.repFactions.size && state.index.introductions.has(quest.id)) return false;
  // Price overlapping item requirements separately when a finite stack in
  // the bags could otherwise be allocated to two quests in this batch.
  if (carriedStarter(state, quest)) return false;
  if (state.bagItems.size && quest.objectives.some(o => o.type === "item" && o.target != null && state.bagItems.has(o.target))) return false;
  // Shared camps pick a common raw drop location. Keep trade crafts on the
  // single-quest path so moving between pickups cannot override procurement.
  const objectives = questWork(state, quest);
  return objectives != null && objectives.length > 0 && canPickUpQuest(state, quest) && quest.timeLimit == null &&
    !quest.minRepGate && !quest.maxRepGate && !quest.repObjectives?.length && !state.repSources.has(quest.id) &&
    objectives.every(o => o.type === "reputation" || (!o.itemAction && !o.picksUpReusableTool && o.locations.length > 0 &&
      (o.type !== "item" || (!o.locations.some(l => l.source === "vendor" || l.source === "object") &&
        (o.target == null || !MARKET_CRAFTS.has(o.target))))));
}

/** The other available quests that can be done in the same trip as the seed. */
function findQuestBatch(state: PlannerState, seed: Quest): Quest[] {
  if (state.questBatchSize === 1 || state.ready.has(seed.id) || !canBatchQuest(state, seed)) return [seed];
  if (!state.inLog.has(seed.id) && !plannedQuestStart(state, seed)) return [seed];
  const region = regionOf(seed.zone);
  if (region == null) return [seed];
  const candidates = state.index.inRegion(region).filter((quest) => {
    if (quest.id === seed.id) return false;
    if (state.index.dungeonFor(quest)) return false;
    if (state.done.has(quest.id) || state.pendingTurnIns.has(quest.id) || state.ready.has(quest.id)) return false;
    if (!canBatchQuest(state, quest)) return false;
    if (!deliveryLocation(state, quest.end)) return false;
    if (state.inLog.has(quest.id)) return reputationQuestAllowed(state, quest) && !conflictsWithLog(state, quest) &&
      !state.prefs.excludedZones.includes(quest.zone) && (state.prefs.includeClassQuests || !isClassQuest(quest)) &&
      (!isProfessionQuest(quest) || state.prefs.professions.includes(quest.requiredSkill!));
    if (!plannedQuestStart(state, quest)) return false;
    return isQuestAvailable(state, quest);
  });
  const batch: Quest[] = [seed];
  let reserved = state.character.bagFreeSlots != null ? reserveBagPickups(state, state.bagItems, seed) : undefined;
  let freeSlots = freeQuestSlots(state) - slotsForPickup(state, seed);
  let changed = true;
  while (changed && batch.length < state.questBatchSize) {
    changed = false;
    for (const candidate of candidates) {
      if (batch.length >= state.questBatchSize) break;
      if (batch.some((quest) => quest.id === candidate.id)) continue;
      if (batch.some(quest => state.index.heldConflicts.get(candidate.id)?.has(quest.id))) continue;
      const slots = slotsForPickup(state, candidate);
      if (slots > freeSlots) continue;
      const work = questWork(state, candidate)!;
      if (batch.some(quest => questsOverlap(state.dataset, questWork(state, quest)!, work))) {
        if (reserved) {
          const after = reserveBagPickups(state, reserved, candidate);
          if (!after) continue;
          reserved = after;
        }
        batch.push(candidate);
        freeSlots -= slots;
        changed = true;
      }
    }
  }
  return batch;
}

interface BatchDrop {
  itemId: number | null;
  source: Location;
  amount: number;
  pulls: number;
}

/** Different drops can share a corpse; skinning that corpse adds just one cast.
 * Kill-only and ordinary loot objectives can require more kills than skins. */
function batchFarmWork(state: PlannerState, point: Location, level: number, requiredKills: number, drops: BatchDrop[]) {
  const mobLevel = combatNpcLevel(state.dataset, point.sourceId, level);
  const fight = personalPullSeconds(state, point.sourceId, point) ?? 8 + Math.max(0, mobLevel - state.level);
  let pulls = requiredKills;
  let skinWork = 0;
  for (const drop of drops) {
    const attempts = Math.max(1, drop.pulls);
    pulls = Math.max(pulls, attempts);
    skinWork = Math.max(skinWork, attempts * skinningSeconds(state, drop.source));
  }
  // Spread the actual cast budget over the pull rotation to estimate how
  // much of each camp's respawn runs concurrently with harvesting.
  const castPerPull = pulls > 0 ? skinWork / pulls : 0;
  const cycle = fight + castPerPull;
  let wait = lootRespawnWaitMinutes(state, point, requiredKills, cycle, undefined, undefined, 0, castPerPull);
  for (const drop of drops) {
    wait = Math.max(wait, lootRespawnWaitMinutes(state, drop.source, drop.pulls, cycle, drop.itemId, drop.amount, requiredKills, castPerPull));
  }
  const extraKills = pulls - requiredKills;
  return { extraKills, mobLevel, minutes: (extraKills * fight + skinWork) / 60 + wait };
}

/** Price the extra pulls at each candidate using the other objectives' chosen camps. */
function batchObjectiveLocation(state: PlannerState, item: BatchObjective, batch: BatchObjective[]): Location {
  const { quest, objective } = item;
  let best = item.location;
  let bestCost = Infinity;
  for (const point of objective.locations) {
    const drops = new Map<number, BatchDrop>();
    let requiredKills = 0;
    if (point.source === "npc" && point.sourceId != null) {
      for (const other of batch) {
        if (other === item || other.location.zone !== point.zone) continue;
        const o = other.objective;
        const sourceId = isKillObjective(o) ? o.target : o.type === "item" && other.location.source === "npc" ? other.location.sourceId : null;
        if (sourceId !== point.sourceId || !sameQuestCamp(state.dataset, other.location, point)) continue;
        if (o.type === "item" && o.target != null) {
          // Each turn-in consumes its own items. Different items can drop on the same kill.
          const existing = drops.get(o.target);
          const amount = (existing?.amount ?? 0) + o.amount;
          drops.set(o.target, { itemId: o.target, source: other.location, amount, pulls: expectedAttempts(amount, other.location) });
        } else {
          requiredKills = Math.max(requiredKills, o.amount);
        }
      }
    }
    let cost: number;
    if (requiredKills || drops.size) {
      const before = batchFarmWork(state, point, quest.level, requiredKills, [...drops.values()]);
      const shared = drops.get(objective.target!);
      const amount = (shared?.amount ?? 0) + objective.amount;
      drops.set(objective.target!, { itemId: objective.target, source: point, amount, pulls: expectedAttempts(amount, point) });
      const after = batchFarmWork(state, point, quest.level, requiredKills, [...drops.values()]);
      cost = Math.max(0, after.minutes - before.minutes);
    } else {
      const work = sourceWorkMinutes(state, quest.level, objective.amount, point, objective.target);
      if (work > bestCost) continue;
      cost = journeyMinutes(state, state.position, point) + work;
    }
    if (cost < bestCost || (cost === bestCost && point === item.location)) {
      bestCost = cost;
      best = point;
    }
  }
  return best;
}

/** Compare the work the planner would actually do for each seed, including
 * shared objectives, pickups, travel and turn-ins. Only useful XP up to the
 * target counts. Retain the seed's existing quest and preference weights. */
function chooseQuestBatchCandidate(
  state: PlannerState, candidates: Candidate[], proposed: Candidate, target: number, mode: "late" | "full",
): Candidate {
  if (proposed.kind !== "quest" || (mode === "late" && state.level < target - 3)) return proposed;
  const shortlist = candidates.filter(candidate => candidate.kind === "quest").slice(0, mode === "late" ? 4 : 6);
  if (shortlist.length < 2) return proposed;
  let remainingXp = -state.xp;
  for (let level = state.level; level < target; level++) remainingXp += xpForLevel(state.dataset.meta, level);
  if (remainingXp <= 0) return proposed;
  let best = proposed;
  let bestRate = 0;
  for (const candidate of shortlist) {
    if (!candidate.quest) continue;
    const trial = forkPlannerState(state);
    addQuestBatch(trial, candidate.quest);
    const earned = Math.min(remainingXp, trial.xpTotal - state.xpTotal);
    const elapsed = Math.max(0.05, trial.minutes - state.minutes);
    const weight = candidate.score * Math.max(0.6, candidate.minutes) / Math.max(1, candidate.xp);
    const rate = earned * weight / elapsed;
    if (rate > bestRate) {
      best = candidate;
      bestRate = rate;
    }
  }
  return best;
}

function addQuestBatch(state: PlannerState, seed: Quest): void {
  const batch = findQuestBatch(state, seed);
  if (batch.length <= 1) {
    addQuest(state, seed);
    return;
  }
  const group = `batch:${seed.id}:${state.stepId}`;

  // Accept every quest the player is not already carrying, closest giver first.
  const acceptStops = batch
    .filter((quest) => !state.inLog.has(quest.id))
    .map((quest) => ({ quest, start: plannedQuestStart(state, quest) }))
    .filter((item): item is { quest: Quest; start: QuestStart } => item.start != null);
  while (acceptStops.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < acceptStops.length; index += 1) {
      const minutes = journeyMinutes(state, state.position, acceptStops[index].start);
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [item] = acceptStops.splice(bestIndex, 1);
    moveTo(state, item.start, `Travel to ${zoneName(state.dataset, item.start.zone)}`);
    state.minutes += pickupMinutes(state, item.quest, item.start);
    addStep(state, {
      kind: "accept",
      ...pickupFields(state, item.quest, item.start),
      zone: safeZone(state.dataset, item.start.zone, item.quest.zone),
      x: item.start.x,
      y: item.start.y,
      questId: item.quest.id,
      questName: item.quest.name,
      group,
    });
    state.inLog.add(item.quest.id);
  }

  const objectives: BatchObjective[] = [];
  for (const quest of batch) {
    for (const objective of questWork(state, quest)!) {
      if (objective.type === "reputation") continue;
      const location = objectiveDestination(state, objective, state.position, quest).location;
      if (location) objectives.push({ quest, objective, location });
    }
  }
  for (const item of objectives) {
    if (item.objective.type === "item" && item.objective.locations.length > 1) {
      item.location = batchObjectiveLocation(state, item, objectives);
    }
  }
  const stops: BatchStop[] = [];
  for (const item of objectives) {
    let stop = stops.find(
      (candidate) =>
        candidate.location.zone === item.location.zone &&
        // A collect-only step needs a marker for a source of every listed item.
        !candidate.objectives.some(other => other.objective.type === "item" && item.objective.type === "item" &&
          (other.location.source !== item.location.source || other.location.sourceId !== item.location.sourceId ||
            (item.location.sourceId == null && item.objective.target !== other.objective.target))) &&
        sameQuestCamp(state.dataset, candidate.location, item.location),
    );
    if (!stop) {
      stop = { location: item.location, objectives: [] };
      stops.push(stop);
    }
    stop.objectives.push(item);
  }

  const remainingStops = [...stops];
  const confirmedByTarget = new Map<number, number>();
  while (remainingStops.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remainingStops.length; index += 1) {
      const minutes = journeyMinutes(state, state.position, remainingStops[index].location);
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [stop] = remainingStops.splice(bestIndex, 1);

    const killGroups = new Map<number, { quest: Quest; objective: PlannedObjective; amount: number; confirmed: number; mobLevel: number }>();
    for (const item of stop.objectives) {
      if (!isKillObjective(item.objective) || item.objective.target == null) continue;
      const explicit = item.objective.type === "creature" && !item.objective.unverifiedKills;
      const remaining = (item.objective.amount || 1) - (explicit ? confirmedByTarget.get(item.objective.target) ?? 0 : 0);
      if (remaining <= 0) continue;
      const amount = remaining;
      const confirmed = explicit ? amount : 0;
      const existing = killGroups.get(item.objective.target);
      if (!existing || amount > existing.amount) {
        killGroups.set(item.objective.target, { quest: item.quest, objective: item.objective, amount,
          confirmed: Math.max(confirmed, existing?.confirmed ?? 0),
          mobLevel: existing && !explicit ? existing.mobLevel : targetLevelFor(state, item.quest, item.objective, item.location) });
      } else if (confirmed > existing.confirmed) {
        existing.confirmed = confirmed;
        existing.mobLevel = targetLevelFor(state, item.quest, item.objective, item.location);
      }
    }
    const killTargets = new Set(killGroups.keys());
    const mergedItems = new Map<
      string,
      { name: string; itemId: number | null; amount: number; source: Location }
    >();
    const separateItems = new Map<string, { item: BatchObjective; amount: number; quests: Set<string> }>();
    const others = new Map<string, BatchObjective>();
    for (const item of stop.objectives) {
      if (isKillObjective(item.objective)) continue;
      const key = `${item.objective.type}:${item.objective.target ?? item.objective.name ?? ""}`;
      if (item.objective.type === "item") {
        const source = item.location.source === "npc" && item.location.sourceId != null && killTargets.has(item.location.sourceId) ? item.location : null;
        if (source) {
          const existing = mergedItems.get(key);
          const amount = item.objective.amount || 1;
          if (existing) {
            existing.amount += amount;
            if (expectedLootYield(source) > expectedLootYield(existing.source)) existing.source = source;
          } else {
            mergedItems.set(key, {
              name: item.objective.name ?? "item",
              itemId: item.objective.target,
              amount,
              source,
            });
          }
          continue;
        }
        const existing = separateItems.get(key);
        if (existing) {
          existing.amount += item.objective.amount || 1;
          existing.quests.add(item.quest.name);
        } else {
          separateItems.set(key, { item, amount: item.objective.amount || 1, quests: new Set([item.quest.name]) });
        }
      } else if (!others.has(key)) {
        others.set(key, item);
      }
    }
    const killTitle = batchLabel(
      [...killGroups.values()].map((kill) => ({ name: kill.objective.name ?? "mob", amount: kill.amount })),
      "Kill",
    );
    const collected = [...separateItems.values()];
    const itemTitle = [false, true].map(pocket => batchLabel(
      collected.filter(i => (i.item.location.source === "pickpocket") === pocket)
        .map(i => ({ name: i.item.objective.name ?? "item", amount: i.amount })),
      pocket ? "Pickpocket" : "Collect",
    )).filter(Boolean).join(" · ");
    const otherParts = [...others.values()].map((item) => {
      if (item.objective.actionTitle) return item.objective.actionTitle + (item.objective.amount > 1 ? ` ×${item.objective.amount}` : "");
      const kind = objectiveStepKind(item.objective);
      const verb = kind === "talk" ? "Speak with" : kind === "use" ? interactionVerb(item.objective.type) : "Explore";
      return item.objective.type === "trigger" && item.objective.text ? item.objective.text :
        `${verb} ${item.objective.name ?? "target"}`;
    });
    const mergedTitle = batchLabel(
      [...mergedItems.values()].map((merged) => ({ name: merged.name, amount: merged.amount })),
      "collect",
    );
    const title = [killTitle, itemTitle, ...otherParts, mergedTitle].filter(Boolean).join(" · ");
    if (!title) continue;

    let work = 0;
    for (const kill of killGroups.values()) {
      work += objectiveWorkMinutes(state, kill.quest, { ...kill.objective, amount: kill.amount });
    }
    // Different drops can progress on the same kills. Identical requested items
    // were summed above, so each delivery still receives its full quantity.
    const claims = new Map<number, { level: number; drops: BatchDrop[] }>();
    const includeFarm = (source: Location, itemId: number | null, amount: number, fallback: number) => {
      const id = source.sourceId!;
      let claim = claims.get(id);
      if (!claim) claims.set(id, claim = { level: fallback, drops: [] });
      claim.drops.push({ source, itemId, amount, pulls: expectedAttempts(amount, source) });
    };
    for (const item of mergedItems.values()) {
      const kill = killGroups.get(item.source.sourceId!)!;
      includeFarm(item.source, item.itemId, item.amount, kill.quest.level);
    }
    for (const item of separateItems.values()) {
      const loc = item.item.location;
      if (loc.source === "npc" && loc.sourceId != null) {
        includeFarm(loc, item.item.objective.target, item.amount, item.item.quest.level);
      } else work += sourceWorkMinutes(state, item.item.quest.level, item.amount, loc, item.item.objective.target);
    }
    for (const item of others.values()) work += objectiveWorkMinutes(state, item.quest, item.objective);

    const farms = [...claims].map(([id, { level, drops }]) => {
      const kill = killGroups.get(id);
      const minimum = Math.max(...drops.map(d => state.index.minimumLootKills(d.itemId, d.source, d.amount)));
      // Different items can come from the same corpse. Slays at another stop
      // may already cover these kills; leave that credit at the slay step.
      const separateSlays = minimum > 0 && objectives.some(o => isKillObjective(o.objective) &&
        o.objective.target === id && !stop.objectives.includes(o));
      const extraConfirmed = separateSlays ? 0 : Math.max(0, minimum - (kill?.confirmed ?? 0));
      return { id, extraConfirmed, ...batchFarmWork(state, drops[0].source, level, kill?.amount ?? 0, drops) };
    });
    for (const farm of farms) work += farm.minutes;

    const primary =
      killGroups.values().next().value ??
      separateItems.values().next().value?.item ??
      others.values().next().value ??
      stop.objectives[0];
    const questNames = [...new Set(stop.objectives.map((item) => item.quest.name))];
    const detailParts = [`For ${questNames.join(" and ")}`];
    for (const instruction of new Set(stop.objectives.map(i => i.objective.instruction))) {
      if (instruction) detailParts.push(instruction);
    }
    const hintSources = [...separateItems.values()].map(i => i.item.location);
    for (const { source } of mergedItems.values()) {
      if (source.skinningSkill) hintSources.push(source);
    }
    for (const hint of new Set(hintSources.map(s => itemSourceHint(state.dataset, s)))) {
      if (hint) detailParts.push(hint);
    }
    if (mergedItems.size) detailParts.push(`${mergedTitle} while here`);
    if (otherParts.length) detailParts.push(otherParts.join(", "));
    if ([...separateItems.values()].some(i => usesEstimatedDropRate(i.item.location, i.amount)) ||
      [...mergedItems.values()].some(i => usesEstimatedDropRate(i.source, i.amount))) detailParts.push(estimatedDropNote);
    let minCombatLevel = 0;
    for (const { quest, objective, location } of stop.objectives) {
      if (isKillObjective(objective) && !killTargets.has(objective.target!)) continue;
      const required = objectiveFightLevel(state.dataset, objective, location, outdoorCombat(state), quest.level);
      minCombatLevel = Math.max(minCombatLevel, required ?? 0);
    }

    const kind: StepKind = killGroups.size
      ? "kill"
      : separateItems.size
        ? "collect"
        : objectiveStepKind(primary.objective);
    const firstSourceId = stop.objectives[0].location.sourceId;
    const lootTarget = kind === "collect" && stop.objectives.every(({ location }) =>
      location.source === "npc" && location.sourceId === firstSourceId && !location.sharedLootNpcs?.length)
      ? firstSourceId : undefined;
    moveTo(state, stop.location, `Travel to ${zoneName(state.dataset, stop.location.zone)}`);
    state.minutes += work;
    const step = addStep(state, {
      kind,
      title,
      detail: detailParts.join(" · "),
      ...(lootTarget != null && { npcId: lootTarget, npcName: state.dataset.npcs[lootTarget]?.name }),
      minCombatLevel: minCombatLevel || undefined,
      zone: safeZone(state.dataset, stop.location.zone, primary.quest.zone),
      x: stop.location.x ?? 50,
      y: stop.location.y ?? 50,
      questId: primary.quest.id,
      questName: primary.quest.name,
      objectiveIndex: primary.objective.i,
      objectiveRefs: stop.objectives.map(({ quest, objective }) => ({ questId: quest.id, index: objective.i, name: objective.name ?? objective.text ?? undefined }))
        .sort((a, b) => Number(b.questId === primary.quest.id) - Number(a.questId === primary.quest.id)),
      group,
    });
    const startingXp = state.xpTotal;
    for (const [target, kill] of killGroups) {
      if (kill.confirmed) {
        confirmedByTarget.set(target, (confirmedByTarget.get(target) ?? 0) + kill.confirmed);
        addQuestKills(state, target, kill.mobLevel, kill.confirmed, step);
      }
      const estimated = kill.amount - kill.confirmed;
      if (estimated > 0) addXp(state, objectiveMobXp(state, kill.quest, { ...kill.objective, amount: estimated }), "mobs");
    }
    for (const { id, extraKills, mobLevel, extraConfirmed } of farms) {
      addXp(state, farmXp(state, mobLevel, extraKills), "mobs");
      if (extraConfirmed) addQuestKills(state, id, mobLevel, extraConfirmed, step, "loot");
    }
    for (const item of others.values()) addXp(state, objectiveMobXp(state, item.quest, item.objective), "mobs");
    step.xp = state.xpTotal - startingXp || undefined;
  }

  // Turn in every quest in the batch, closest NPC first.
  const turnIns = batch
    .map((quest) => ({
      quest,
      end: deliveryLocation(state, quest.end),
    }))
    .filter((item): item is { quest: Quest; end: Location } => item.end != null);
  while (turnIns.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < turnIns.length; index += 1) {
      const minutes = journeyMinutes(state, state.position, turnIns[index].end);
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [item] = turnIns.splice(bestIndex, 1);
    moveTo(state, item.end, `Travel to ${zoneName(state.dataset, item.end.zone)}`);
    state.minutes += 0.25;
    const questXp = Math.round(item.quest.xp * questXpFactor(state.level, item.quest.level));
    const card = addStep(state, {
      kind: "turnin",
      title: `Turn in: ${item.quest.name}`,
      detail: item.quest.end?.name ? contactDirections("To", item.quest.end) : `Reward: ${questXp.toLocaleString()} XP`,
      zone: safeZone(state.dataset, item.end.zone, item.quest.zone),
      x: item.end.x ?? 50,
      y: item.end.y ?? 50,
      questId: item.quest.id,
      questName: item.quest.name,
      ...npcFields(item.quest.end),
      xp: questXp || undefined,
      group,
    });
    addXp(state, questXp, "quests");
    completeQuestRewards(state, item.quest, undefined, card);
    state.done.add(item.quest.id);
    state.inLog.delete(item.quest.id);
    state.questCount += 1;
    if (isClassQuest(item.quest)) state.classQuests += 1;
  }
}

/** Nameplate marker fields for an NPC giver or turn-in. */
function contactDirections(prefix: string, ref: EntityRef): string {
  return [`${prefix} ${ref.name}`, ref.instruction].filter(Boolean).join(" · ");
}

function npcFields(ref: EntityRef | null | undefined): Pick<GuideStep, "npcId" | "npcName"> {
  if (ref?.type !== "npc" || !ref.name) return {};
  return { npcId: ref.id, npcName: ref.name };
}

/** Nameplate marker fields for a creature or talk objective. */
function objectiveNpcFields(objective: QuestObjective): Pick<GuideStep, "npcId" | "npcName"> {
  if (objective.target == null || !objective.name) return {};
  if (objective.type === "creature" || objective.type === "killcredit" || objective.type === "talk") {
    return { npcId: objective.target, npcName: objective.name };
  }
  return {};
}

function pickupFields(state: PlannerState, quest: Quest, location: QuestStart, mode = outdoorCombat(state)) {
  const held = carriedStarter(state, quest);
  if (held) {
    const item = state.dataset.items[held]?.name ?? quest.name;
    return { title: `Accept: ${quest.name}`, detail: `Use ${item} in your bags to accept the quest`, sourceItem: held };
  }
  const ref = quest.start;
  const source = location.source ?? ref?.type;
  const id = location.sourceId ?? ref?.id;
  const npc = id != null && (source === "npc" || source === "vendor" || source === "dialogue") ? state.dataset.npcs[id] : undefined;
  const name = npc?.name ?? (source === "object" && id != null ? state.dataset.objects[id]?.name : null) ?? ref?.name;
  const marker = npc ? { npcId: npc.id, npcName: npc.name } : npcFields(ref);
  if (source === "dialogue" && quest.sourceItem) {
    return { title: `Accept: ${quest.name}`, detail: `Ask ${name} for the ${ref?.name}, then use it to accept the quest`,
      sourceItem: quest.sourceItem, ...marker };
  }
  if (quest.sourceItem) {
    const cost = source === "vendor" ? state.dataset.items[quest.sourceItem]?.vendorRequirements?.merchantsFavor : undefined;
    const price = cost ? ` for ${cost.toLocaleString("en-US")} Merchant's Favor` : "";
    const detail = ref?.chestKey ? (source === "npc" && id === ref.chestKey.holder ? `Defeat ${name} and loot the key` : undefined) :
      ref?.afterDungeonEncounter && ref.instruction ? undefined :
      source === "npc" ? `Kill ${name ?? "the mob"}, loot the quest starter, then use it to accept the quest` :
      `${source === "vendor" ? "Buy" : "Loot"} the quest starter from ${name ?? "the source"}${price}, then use it to accept the quest`;
    const minCombatLevel = source === "npc" ? minimumFightLevel(state.dataset, id, mode, quest.level) : undefined;
    return { title: `${source === "vendor" ? "Buy" : "Loot"}: ${quest.name}`, detail: [detail, ref?.instruction, location.instruction].filter(Boolean).join(" · "), sourceItem: quest.sourceItem, minCombatLevel,
      xp: starterMobXp(state, quest, location) || undefined, ...marker };
  }
  return { title: `Accept: ${quest.name}`, detail: ref?.name ? contactDirections("From", ref) : "Pick up the quest", ...npcFields(ref) };
}

function otherDungeonObjective(quest: Quest, dungeon: Dungeon): QuestObjective | undefined {
  if (!quest.objectives.some(o => dungeonContainsArea(dungeon, o.instanceArea))) return;
  return quest.objectives.find(o => o.type === "item" && o.instanceArea != null && !dungeonContainsArea(dungeon, o.instanceArea));
}

/** Some outdoor quests need bound drops from two separate instances. Collect
 * the other piece on an actual selected run before pricing the final hand-in. */
function planOtherDungeonItem(state: PlannerState, quest: Quest, finalDungeon: Dungeon, companions?: Quest[], exactStops = false): PlannerState | undefined {
  if (state.ready.has(quest.id) || quest.timeLimit) return;
  const needed = missingQuestItems(state.index.objectivesFor(quest), state.bagItems).filter(o =>
    o.instanceArea != null && !dungeonContainsArea(finalDungeon, o.instanceArea));
  if (needed.length !== 1) return;
  const objective = needed[0];
  const item = objective.target;
  const other = state.index.dungeons.find(d => dungeonContainsArea(d, objective.instanceArea));
  if (objective.type !== "item" || !item || !other || !canVisitForReputation(state, other, quest) ||
    !canPlanDungeonQuest(state, other, quest) || !dungeonRunEntrance(state, other, [quest])) return;
  const scope = { dungeon: other, outdoor: outdoorCombat(state) };
  const pointsAtLevel = (level: number) => eligibleItemLocations(state.dataset, objective, level, "dungeon", quest.level,
    state.character.race, state.prefs.excludedZones, scope, state.character.reputations, state.character.professions, state.character, state.reputation);
  if (!pointsAtLevel(state.level).length) return;
  const trial = forkPlannerState(state);
  if (!trial.inLog.has(quest.id)) {
    if (slotsForPickup(trial, quest) > freeQuestSlots(trial)) return;
    addPickup(trial, quest, other);
    if (!trial.inLog.has(quest.id)) return;
  }
  // This first run only carries one part of the quest, so it bypasses
  // runDungeon's full-quest preparation. Collect required supplies here
  // too, before leaving the giver (e.g. Trevan's notes for the lumber).
  const supplies = missingQuestItems(trial.index.objectivesFor(quest), trial.bagItems).filter(o => o.beforeDungeon);
  for (const supply of supplies) {
    if (supply.type !== "item" || supply.target == null) return;
    const locations = eligibleItemLocations(trial.dataset, supply, trial.level, outdoorCombat(trial), quest.level,
      trial.character.race, trial.prefs.excludedZones, undefined, trial.character.reputations, trial.character.professions,
      trial.character, trial.reputation);
    if (!addOutdoorObjectives(trial, quest, [{ ...supply, locations }], true)) return;
    trial.bagItems.set(supply.target, (trial.bagItems.get(supply.target) ?? 0) + supply.amount);
  }
  // Preserve the other eligible quests on this run, including their actual
  // pickup and delivery times. The partial quest earns its reward on the later run.
  if (companions && eligibleDungeonDeliveries(trial, other, companions).length !== companions.length) return;
  const grouped = companions ?? dungeonCandidates(trial, false, other).find(candidate => candidate.kind === "dungeon")?.dungeonQuests ?? [];
  let minimum = Math.max(1, other.levelMin - 1);
  while (minimum < state.level && !pointsAtLevel(minimum).length) minimum++;
  const target = (trial.bagItems.get(item) ?? 0) + objective.amount;
  runDungeon(trial, other, grouped, exactStops, undefined, {
    quest, item, target, minimum, index: objective.i, name: objective.name ?? undefined, instruction: objective.instruction ?? `Collect ${objective.name} inside ${other.name}.`,
  });
  if (grouped.some(q => q.timeLimit && !completedQuestInTime(trial, q)) ||
    (trial.bagItems.get(item) ?? 0) < target) return;
  if (canWorkQuest(trial, quest, trial.level, "dungeon", finalDungeon)) return trial;
  return planSuppliedQuest(trial, quest, finalDungeon);
}

function planDungeonPreparation(state: PlannerState, quest: Quest, dungeon: Dungeon): PlannerState | undefined {
  if (otherDungeonObjective(quest, dungeon)) {
    const trip = planOtherDungeonItem(state, quest, dungeon);
    if (trip) return trip;
  }
  return planSuppliedQuest(state, quest, dungeon);
}

/** Replay the supplier quests while their parent is in the log. Their actual
 * reward turn-ins fund the parent; reject the whole trip if an input, contact,
 * deadline or remaining parent objective cannot be satisfied. */
function planSuppliedQuest(state: PlannerState, quest: Quest, dungeon?: Dungeon): PlannerState | undefined {
  if (quest.turnInHelpers?.length) {
    const trial = forkPlannerState(state);
    if (!trial.inLog.has(quest.id)) {
      if (!canPickUpQuest(trial, quest) || slotsForPickup(trial, quest) > freeQuestSlots(trial)) return;
      addPickup(trial, quest);
    }
    const repeat = quest.turnInHelpers.at(-1)!;
    for (const id of quest.turnInHelpers) {
      if (id !== repeat && (trial.done.has(id) || trial.done.has(repeat))) continue;
      const helper = trial.dataset.questById.get(id);
      if (!helper?.instantTurnIn || helper.activeParent !== quest.id ||
          !isQuestAvailable(trial, helper, true, true) || !canWorkQuest(trial, helper)) return;
      if (trial.done.has(id)) trial.xpCounted.add(id);
      const before = trial.steps.length;
      addQuest(trial, helper);
      if (trial.steps.length === before || trial.steps.at(-1)?.questId !== id || trial.steps.at(-1)?.kind !== "turnin") return;
    }
    addQuest(trial, quest, true);
    if (!trial.done.has(quest.id)) return;
    for (const id of trial.dataset.children.get(quest.id) ?? []) {
      const child = trial.dataset.questById.get(id);
      if (child?.offeredAtTurnIn === quest.id && trial.index.eligibleQuestIds.has(id) && !trial.inLog.has(id) &&
          isQuestAvailable(trial, child, true) && canPickUpQuest(trial, child)) {
        addPickup(trial, child, undefined, child.objectivesText ?? "Accept while the quest giver is here.");
      }
    }
    return trial;
  }
  if (state.ready.has(quest.id) || !quest.objectives.some(o => o.supplierQuest || o.summonQuest)) return;
  const supplies = quest.objectives.flatMap(o => {
    const item = o.exchangeInput?.id ?? o.requiredTool ?? o.target;
    const count = o.requiredTool && !o.exchangeInput ? 1 : Math.ceil((o.exchangeInput?.perItem ?? 1) * o.amount);
    return o.supplierQuest && item != null && (state.bagItems.get(item) ?? 0) < count ? [{ objective: o, item, count }] : [];
  });
  const missing = supplies.map(s => s.objective);
  const suppliers = [...new Set(missing.map(o => o.supplierQuest!))].map(id => state.dataset.questById.get(id));
  if (suppliers.some(s => !s || (!state.index.summonHelpers.has(s.id) && !state.index.eligibleQuestIds.has(s.id)))) return;
  const funded = new Map(state.bagItems);
  for (const { item, count } of supplies) funded.set(item, count);
  if (!state.inLog.has(quest.id)) applyPickupItems(funded, quest, carriedStarter(state, quest) ?? quest.sourceItem,
    state.index.itemCosts.get(quest.id));
  const work = state.index.workObjectives(quest, state.level, dungeon ? "dungeon" : outdoorCombat(state), dungeon, funded, state.done, state.reputation);
  if (!work || (!missing.length && !work.some(o => o.summonQuest))) return;
  const trial = forkPlannerState(state);
  if (!trial.inLog.has(quest.id)) {
    const start = plannedQuestStart(trial, quest);
    if (!start || trial.index.dungeonAt(start) || trial.prefs.excludedZones.includes(start.zone) ||
      slotsForPickup(trial, quest) > freeQuestSlots(trial)) return;
    const instructions = [...new Set([...missing, ...work.filter(o => o.summonQuest)].map(o => o.instruction).filter(Boolean))];
    addPickup(trial, quest, dungeon, instructions.join(" ") || (missing.length ? "Collect the required quest rewards while this quest is in your log." : "Prepare for the encounter while the quest is in your log."));
  }
  if (quest.suppliedBundle) {
    const contents = bundleContents(quest.suppliedBundle).filter(({ id }) =>
      suppliers.reduce((sum, s) => sum + (trial.index.itemCosts.get(s!.id)?.get(id) ?? 0), 0) > (trial.bagItems.get(id) ?? 0));
    if (!openQuestBundle(trial, quest, contents)) return;
  }
  for (const supplier of suppliers) {
    if (!supplier || !isQuestAvailable(trial, supplier, true, state.index.summonHelpers.has(supplier.id)) || !canWorkQuest(trial, supplier)) return;
    if (trial.done.has(supplier.id)) trial.xpCounted.add(supplier.id);
    addQuest(trial, supplier);
    if (!completedQuestInTime(trial, supplier)) return;
  }
  // A selected dungeon will schedule its own encounter and hand-in after the supplies are ready.
  if (dungeon) return missing.length && canWorkQuest(trial, quest, trial.level, "dungeon", dungeon) ? trial : undefined;
  if (!canWorkQuest(trial, quest, trial.level, outdoorCombat(trial), undefined, true)) return;
  addQuest(trial, quest, true);
  if (completedQuestInTime(trial, quest)) return trial;
}

/** A choice made at a quest's giver may disappear after delivering its objective elsewhere. */
function acceptOfferedPath(state: PlannerState, quest: Quest): void {
  const choices = quest.pickupChoice;
  if (!choices || choices.some(id => state.done.has(id) || state.inLog.has(id))) return;
  const trial = forkPlannerState(state);
  if (!trial.inLog.has(quest.id)) addPickup(trial, quest, undefined, "Choose one of the available quest paths before leaving.");
  const options = choices.map(id => trial.dataset.questById.get(id)).filter((q): q is Quest =>
    !!q && trial.index.eligibleQuestIds.has(q.id) && isQuestAvailable(trial, q, true));
  const chosen = options.map(q => {
    // The pickup can be preserved now even when its encounter needs a later level.
    const workable = canWorkQuest(trial, q);
    const start = plannedQuestStart(trial, q);
    const minutes = workable ? questValue(trial, q).minutes : start ? journeyMinutes(trial, trial.position, start) : Infinity;
    return { q, minutes, workable };
  }).sort((a, b) => Number(b.workable) - Number(a.workable) || a.minutes - b.minutes)[0];
  if (!chosen || !Number.isFinite(chosen.minutes)) return;
  addPickup(trial, chosen.q, undefined, "Choose this path before turning in the parent quest.");
  // This pickup bypasses executeCandidate. Revisit it at the end of
  // leveling if no earlier stop completed the chosen path.
  trial.deferredQuests.add(chosen.q.id);
  Object.assign(state, trial);
}

function canSummonForRiding(state: PlannerState): boolean {
  return state.character.class === 9 && state.done.has(4490);
}

function ridingPrice(state: PlannerState, factions: number[]): number {
  const side = state.dataset.meta.races.find(r => r.id === state.character.race)?.faction;
  return apprenticeFee(factions, side, state.reputation);
}

function addOutdoorObjectives(state: PlannerState, quest: Quest, objectives: PlannedObjective[], alreadyAccepted: boolean): boolean {
  const summoned = new Set<number>();
  for (const objective of objectives) {
    if (objective.type === "reputation") continue;
    if (objective.summonQuest && !summoned.has(objective.summonQuest)) {
      const helper = state.dataset.questById.get(objective.summonQuest);
      if (!helper?.instantTurnIn || helper.activeParent !== quest.id || !state.inLog.has(quest.id) ||
        !isQuestAvailable(state, helper, true, true) || !canWorkQuest(state, helper)) return false;
      if (state.done.has(helper.id)) state.xpCounted.add(helper.id);
      const first = state.steps.length;
      addQuest(state, helper);
      if (state.steps.length === first || state.steps.at(-1)?.questId !== helper.id || state.steps.at(-1)?.kind !== "turnin") return false;
      summoned.add(helper.id);
    }
    const destination = objectiveDestination(state, objective, state.position, quest);
    const { purchase, workMinutes, xp: objectiveXp } = destination;
    const location = destination.location;
    if (!location) return false;
    let ridingFee: number | undefined;
    if (quest.ridingTrainerFactions) {
      ridingFee = canSummonForRiding(state) ? 0 : ridingPrice(state, quest.ridingTrainerFactions);
      if (state.moneyCopper < ridingFee) return false;
      state.moneyCopper -= ridingFee;
      state.knownSpells = new Set(state.knownSpells).add(APPRENTICE_RIDING);
    }
    // Following the actor starts at acceptance and already includes the
    // trip to this point. A separate journey here could even suggest a taxi.
    if (objective.followNpc) state.position = { ...location, estimated: true };
    else if (location.source === "escort" && !alreadyAccepted) state.position = location;
    else moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
    state.minutes += workMinutes ?? objectiveWorkMinutes(state, quest, objective, location);
    const kind = objectiveStepKind(objective);
    const name = objective.name ?? quest.name;
    const vendorItem = purchase?.kind === "vendor" && objective.target != null ? state.dataset.items[objective.target] : undefined;
    const units = vendorPurchaseUnits(vendorItem, objective.amount);
    const quantity = units > 1 ? ` ×${units}` : "";
    const profession = objective.target == null ? undefined : MARKET_CRAFTS.get(objective.target);
    const shop = purchase?.kind === "auction" ? `${purchase.name} auction house` : purchase?.name;
    let shoppingItem: GuideStep["shoppingItem"];
    if (quest.instantTurnIn && objective.type === "item" && objective.target != null) {
      shoppingItem = { id: objective.target, bagTarget: (state.bagItems.get(objective.target) ?? 0) + objective.amount };
    }
    if (objective.componentOf && objective.target != null) shoppingItem = { id: objective.target,
      bagTarget: objective.componentBagTarget ?? 1, perObjectiveCredit: objective.perObjectiveCredit };
    if (purchase && objective.target != null) {
      const id = objective.target;
      const quantity = Math.max(1, units);
      const bagTarget = (state.bagItems.get(id) ?? 0) + quantity;
      shoppingItem = { id, quantity, bagTarget };
      // Until hand-in, every purchase occupies space alongside the next one.
      state.bagItems.set(id, bagTarget);
    }
    const stock = purchase?.maxCount == null ? "" : ` · Limited stock (up to ${purchase.maxCount}). If sold out, check the auction house.`;
    const craftAlternative = profession ? ` · Can also be crafted with ${profession}` :
      objective.target != null && state.dataset.items[objective.target]?.crafted ? " · Can also be crafted" : "";
    const title =
      purchase
        ? `Buy ${name}${quantity} ${purchase.kind === "auction" ? "at the auction house" : `from ${purchase.name}`}`
        : ridingFee === 0 ? "Summon your Felsteed to learn Apprentice Riding"
        : objective.actionTitle ? `${objective.actionTitle}${quantity}`
        : objective.itemAction ? `${objective.itemAction}${quantity}`
        : kind === "kill"
          ? `Kill ${name}${quantity}`
          : kind === "collect"
            ? `${location.source === "pickpocket" ? "Pickpocket" : "Collect"} ${name}${quantity}`
            : kind === "use"
              ? `${interactionVerb(objective.type)} ${name}${quantity}`
              : kind === "talk"
                ? `Speak with ${name}`
                : objective.type === "trigger" && objective.text ? objective.text : `Explore ${name}`;
    const step = addStep(state, {
      kind,
      title,
      detail: shop
        ? [`${shop}${stock}${craftAlternative}${purchase?.unverifiedPrice ? " · Confirm the price at this vendor" : ""}`,
          objective.disguisedVendor && objective.instruction, `Quest: ${quest.name}`].filter(Boolean).join(" · ")
        : [objective.picksUpReusableTool && !objective.instruction && location.sourceId && state.dataset.npcs[location.sourceId]
          ? `Speak with ${state.dataset.npcs[location.sourceId].name}`
          : kind === "collect" && !objective.itemAction ? itemSourceHint(state.dataset, location) : null,
          ridingFee ? `Pay ${ridingFee / 10000} gold in the training window` : undefined,
          objective.instruction, `Quest: ${quest.name}`,
          kind === "collect" && !objective.itemAction && usesEstimatedDropRate(location, objective.amount) ? estimatedDropNote : undefined
        ].filter(Boolean).join(" · "),
      zone: safeZone(state.dataset, location.zone, quest.zone),
      ...(objective.followNpc ? {} : { x: location.x, y: location.y }),
      ...(location.walkOnly ? { walkOnly: true } : {}),
      questId: quest.id,
      questName: quest.name,
      ...(location.sourceId != null && (location.source === "vendor" || location.source === "pickpocket" ||
        (kind === "collect" && location.source === "npc" && !location.sharedLootNpcs?.length) ||
        ((objective.itemAction || kind === "use") && ["npc", "interact", "fight"].includes(location.source ?? "")))
        ? { npcId: location.sourceId, npcName: state.dataset.npcs[location.sourceId]?.name }
        : objectiveNpcFields(objective)),
      minCombatLevel: purchase ? undefined : objectiveFightLevel(state.dataset, objective, location, outdoorCombat(state), quest.level),
      objectiveIndex: objective.i,
      shoppingItem,
      ...(quest.jaedenarDisguise && objective.type === "use" && objective.target === SHADOWY_POTION ? { sourceItem: SHADOWY_POTION } : {}),
      ...(purchase?.kind === "auction" && { auctionPurchase: true }),
      ...(ridingFee != null ? { ridingFee } : {}),
      ...(ridingFee && objective.target != null ? { trainerLesson: { spellId: APPRENTICE_RIDING, trainerId: objective.target } } : {}),
      ...(purchase?.kind === "vendor" && location.sourceId != null && shoppingItem
        ? { vendorPurchase: { npcId: location.sourceId, itemId: shoppingItem.id, bagTarget: shoppingItem.bagTarget } } : {}),
      ...(purchase?.copper != null ? { vendorCopper: purchase.copper, vendorStanding: purchase.standing } : {}),
      objectiveRefs: (objective.containerContents ?? [objective]).map(o => ({ questId: quest.id, index: o.i, name: objective.componentOf ?? o.name ?? o.text ?? undefined })),
      optional: isProfessionQuest(quest),
    });
    if (quest.jaedenarDisguise && objective.type === "use" && objective.target === SHADOWY_POTION)
      state.jaedenarDisguiseUntil = state.minutes + 20;
    if (objective.picksUpReusableTool && objective.target != null) state.bagItems.set(objective.target, 1);
    const startingXp = state.xpTotal;
    if (objective.summonQuest && location.source === "fight" && location.sourceId != null) {
      addQuestKills(state, location.sourceId, combatNpcLevel(state.dataset, location.sourceId, quest.level), 1, step);
    } else if (objective.type === "creature" && !objective.unverifiedKills) {
      addQuestKills(state, objective.target, targetLevelFor(state, quest, objective, location), objective.amount || 1, step);
    } else {
      addXp(state, objectiveXp ?? objectiveMobXp(state, quest, objective, location), "mobs");
      if (!purchase && objective.type === "item" && location.sourceId != null) {
        const minimum = state.index.minimumLootKills(objective.target, location, objective.amount);
        // The estimated fights may level the character past a gray cutoff
        // before the final successful drops. Price these kills at the later level.
        if (minimum && !objectives.some(o => isKillObjective(o) && o.target === location.sourceId))
          addQuestKills(state, location.sourceId, targetLevelFor(state, quest, objective, location), minimum, step, "loot");
      }
    }
    step.xp = state.xpTotal - startingXp || undefined;
    if (objective.returnEachTo) state.position = objective.returnEachTo;
  }
  return true;
}

function addQuest(state: PlannerState, quest: Quest, withSummons = false): void {
  const readyToTurnIn = state.ready.has(quest.id);
  if (!canWorkQuest(state, quest, state.level, outdoorCombat(state), undefined, withSummons)) {
    const supplied = planSuppliedQuest(state, quest);
    if (supplied) Object.assign(state, supplied);
    return;
  }
  if (quest.pickupChoice) acceptOfferedPath(state, quest);
  if (quest.jaedenarDisguise && (quest.id !== 7623 || readyToTurnIn) && !prepareShadowHoldVisit(state, quest)) return;
  const alreadyAccepted = quest.instantTurnIn || state.inLog.has(quest.id);
  const objectives = readyToTurnIn ? [] : questWork(state, quest)!;
  const current: Location = {
    zone: state.position.zone ?? quest.zone,
    x: state.position.x ?? 50,
    y: state.position.y ?? 50,
  };
  const recovery = alreadyAccepted && quest.starterEncounter && !readyToTurnIn && !state.bagItems.has(quest.sourceItem!);
  const start: QuestStart | null = recovery ? planStarterEncounter(state, quest, state.position, state.level) :
    alreadyAccepted ? current : plannedQuestStart(state, quest);
  const end = start ? deliveryLocation(state, quest.end, start) : null;
  if (!start || !end) return;
  if (start.encounterPlan) performStarterEncounter(state, quest, start.encounterPlan);
  else if (!alreadyAccepted) moveTo(state, start, `Travel to ${zoneName(state.dataset, start.zone)}`);
  const startZone = safeZone(state.dataset, start?.zone, quest.zone);
  const endZone = safeZone(state.dataset, end?.zone, quest.zone);

  if (!alreadyAccepted) {
    state.minutes += start.encounterPlan ? 0.2 : pickupMinutes(state, quest, start);
    addStep(state, {
      kind: "accept",
      ...pickupFields(state, quest, start),
      zone: startZone,
      x: start.x,
      y: start.y,
      questId: quest.id,
      questName: quest.name,
      optional: isProfessionQuest(quest),
    });
  }
  state.questCount += 1;
  if (isClassQuest(quest)) state.classQuests += 1;

  openQuestBundle(state, quest, bundledTools(quest, state.bagItems, objectives));
  for (const objective of objectives) {
    const box = objective.exchangeInput?.resultBox;
    if (!box || !state.bagItems.has(box)) continue;
    addStep(state, { kind: "use", title: `Open ${state.dataset.items[box]?.name ?? "the tested sample"} in your bags`, sourceItem: box,
      detail: `If you have all ${objective.amount} good samples, return to ${quest.end?.name ?? "the quest giver"}. If you still need more, continue gathering and testing.`,
      zone: state.position.zone ?? startZone, questId: quest.id, questName: quest.name });
    spendBagItem(state, box, 1);
  }
  if (!addOutdoorObjectives(state, quest, objectives, alreadyAccepted)) return;

  if (end) moveTo(state, end, `Travel to ${zoneName(state.dataset, end.zone)}`);
  state.minutes += 0.25;
  const questXp = state.xpCounted.has(quest.id) || (quest.replacesStarterFor && state.done.has(quest.id)) ? 0 :
    Math.round(quest.xp * questXpFactor(state.level, quest.level));
  const card = addStep(state, {
    kind: "turnin",
    title: `Turn in: ${quest.name}`,
    detail: quest.end?.name ? contactDirections("To", quest.end) : `Reward: ${questXp.toLocaleString()} XP`,
    zone: endZone,
    x: end?.x ?? 50,
    y: end?.y ?? 50,
    questId: quest.id,
    questName: quest.name,
    ...npcFields(quest.end),
    xp: questXp || undefined,
    optional: isProfessionQuest(quest),
  });
  addXp(state, questXp, "quests");
  completeQuestRewards(state, quest, undefined, card);
  state.done.add(quest.id);
  state.inLog.delete(quest.id);
  state.ready.delete(quest.id);
  state.pendingTurnIns.delete(quest.id);
  // The creature is outside now. Price and perform the encounter before a
  // different stop can despawn it. A later visit uses the normal key cost.
  const next = quest.summonsLootFor && state.dataset.questById.get(quest.summonsLootFor);
  if (next && next.instantTurnIn && state.index.eligibleQuestIds.has(next.id) && isQuestAvailable(state, next)) {
    const paid = state.index.itemCosts.get(quest.id);
    const released = { ...next, objectives: next.objectives.map(o => o.exchangeInput && paid?.has(o.exchangeInput.id)
      ? { ...o, exchangeInput: undefined } : o) };
    if (canWorkQuest(state, released)) addQuest(state, released);
  }
}

interface DungeonStop {
  quest: Quest;
  location: QuestStart;
  inside: boolean;
  contact?: Dungeon;
}

const DUNGEON_VISIT_MINUTES = 24;

function creditDungeonBosses(state: PlannerState, dungeon: Dungeon, source: DungeonReputation, runs: number,
  card: PayoutCard, stop = source.ceiling) {
  const before = state.reputation.get(source.faction) ?? 0;
  // A standing card auto-completes mid-run. Never spend the remaining
  // bosses of that run on the next leg of the route.
  const gain = Math.max(0, Math.min(stop - before, source.ceiling - before, source.bosses * runs));
  if (gain > 0) {
    state.reputation.set(source.faction, before + gain);
    recordPayout(state, source.faction, gain, `dungeon/${dungeon.id}`, `${dungeon.name} bosses`, card);
  }
  return gain;
}

/** Only ordinary selected instances can be reset. Stop at the next gate so
 * newly available quests compete before another block of runs is scheduled. */
function addDungeonFarm(state: PlannerState, dungeon: Dungeon, source: DungeonReputation, name: string, target: number): boolean {
  const { faction, ceiling, bosses } = source;
  const { zone, x, y } = dungeon.entrance;
  const before = state.reputation.get(faction) ?? 0;
  const stop = Math.min(target, ceiling);
  if (before >= stop || dungeon.instanceType !== 1 || !zone || x == null || y == null ||
      state.level < dungeon.levelMin - 1 || state.prefs.excludedZones.includes(zone)) return false;
  const runs = Math.ceil((stop - before) / bosses);
  const started = state.minutes;
  moveTo(state, { zone, x, y }, `Travel to ${dungeon.name}`);
  state.minutes += runs * DUNGEON_VISIT_MINUTES;
  state.dungeonRuns += runs;
  state.dungeonRunsDone.add(dungeon.id);
  const card: PayoutCard = {};
  const gain = creditDungeonBosses(state, dungeon, source, runs, card, stop);
  card.id = addStep(state, {
    kind: "reputation", dungeonId: dungeon.id, zone, x, y, minCombatLevel: dungeon.levelMin - 1,
    title: `Run ${dungeon.name} for ${name}${runs > 1 ? ` (up to ${runs} clears)` : ""}`,
    detail: `${source.route} ${source.extra} The estimate counts only those bosses. Stop at the displayed reputation target.`,
    reputationTarget: { faction, name, points: stop },
    reputationFarm: { faction, gain, seconds: (state.minutes - started) * 60 },
  }).id;
  return true;
}
const DUNGEON_COMBAT_XP_SHARE = 0.12;

function questTurnInXp(level: number, quest: Quest): number {
  return Math.round(quest.xp * questXpFactor(level, quest.level));
}

function dungeonCombatXp(state: PlannerState, quests: Quest[]): number {
  const listed = quests.reduce((sum, q) => sum + questTurnInXp(state.level, q), 0);
  return Math.round(listed * DUNGEON_COMBAT_XP_SHARE);
}

/** A quick estimate or a shorter delivery order is safe if every reward keeps
 * its full current value even after the maximum XP from this visit. */
function dungeonRewardLevelsStable(state: PlannerState, quests: Quest[], combatXp = 0): boolean {
  let level = state.level;
  let xp = state.xp + combatXp + quests.reduce((sum, q) => sum + questTurnInXp(state.level, q), 0);
  const cap = state.repFactions.size ? 60 : state.prefs.targetLevel;
  while (level < cap) {
    const threshold = xpForLevel(state.dataset.meta, level);
    if (threshold <= 0 || xp < threshold) break;
    xp -= threshold;
    level++;
  }
  return level === state.level || quests.every(q => questTurnInXp(level, q) === questTurnInXp(state.level, q));
}

/** An instance can grant credit for its own encounters. Quest givers inside
 * also request things from other zones, including auction-house materials. */
function dungeonOutdoorWork(state: PlannerState, dungeon: Dungeon, quest: Quest): PlannedObjective[] {
  if (state.ready.has(quest.id)) return [];
  const work = questWork(state, quest, state.level, "dungeon", dungeon) ?? [];
  return work.filter(o => {
    if (o.type === "reputation") return false;
    if (o.locations.length) return o.locations.every(p => !dungeonContainsArea(dungeon, p.area ?? p.zone));
    return o.type === "assemble" || (o.type === "item" && o.target != null && canShopForQuestItem(state.dataset, o.target, false));
  });
}

function endedInsideDungeon(state: PlannerState, dungeon: Dungeon): boolean {
  const last = state.steps.at(-1);
  const previous = last?.kind === "turnin" && last.questId != null ? state.dataset.questById.get(last.questId) : undefined;
  return Boolean(previous?.end?.locations.length && previous.end.locations.every(p => isInsideDungeon(dungeon, p, previous.end)));
}

/** A follow-up offered at the last inside turn-in can be accepted as the player
 * leaves. It costs neither another clear nor another raid lockout. */
function canLeaveWithDungeonQuest(state: PlannerState, dungeon: Dungeon, quest: Quest): boolean {
  if (quest.objectives.length || quest.sourceItem || !isInsideDungeon(dungeon, plannedQuestStart(state, quest), quest.start)) return false;
  return endedInsideDungeon(state, dungeon);
}

function canVisitForReputation(state: PlannerState, dungeon: Dungeon, quest: Quest): boolean {
  const { zone, x, y } = dungeon.entrance;
  return !!zone && x != null && y != null && !state.prefs.excludedZones.includes(zone) && state.level >= dungeon.levelMin - 1 &&
    (!state.dungeonRunsDone.has(dungeon.id) || dungeon.instanceType === 1 || canLeaveWithDungeonQuest(state, dungeon, quest));
}

function canPlanDungeonQuest(state: PlannerState, dungeon: Dungeon, quest: Quest, forReputation = false): boolean {
  if (state.done.has(quest.id) || !reputationQuestAllowed(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  const objectiveDungeon = state.index.dungeonAt({ area: quest.area, zone: quest.zone });
  // An entry can belong to two catalogs because its giver lives in a different
  // instance from the encounter. Dire Maul also has separately catalogued wings.
  if (!state.ready.has(quest.id) && quest.objectives.length && objectiveDungeon && objectiveDungeon.id !== dungeon.id &&
      !(objectiveDungeon.wingIds?.includes(dungeon.id) && dungeon.quests.includes(quest.id)) &&
      !dungeonContainsArea(dungeon, objectiveDungeon.id)) return false;
  const end = deliveryLocation(state, quest.end);
  if (!end || state.prefs.excludedZones.includes(end.zone) || !canReachDungeonContact(state, dungeon, end)) return false;
  if (state.ready.has(quest.id) && state.index.dungeonAt(end) && !isInsideDungeon(dungeon, end, quest.end)) return false;
  // No-objective breadcrumbs outside the dungeon have their own quest actions.
  // A loot-start quest still requires the instance to obtain its starter.
  if (!quest.objectives.length && !quest.sourceItem &&
    !isInsideDungeon(dungeon, plannedQuestStart(state, quest), quest.start) &&
    !isInsideDungeon(dungeon, end, quest.end)) return false;
  if (state.ready.has(quest.id)) return true;
  if (!state.inLog.has(quest.id)) {
    const level = forReputation ? state.level : Math.min(state.prefs.targetLevel, quest.maxLevel ?? state.prefs.targetLevel);
    const start = plannedQuestStart(state, quest, state.position, level, "dungeon", dungeon);
    if (!start || state.prefs.excludedZones.includes(start.zone) || !canReachDungeonContact(state, dungeon, start)) return false;
  }
  return quest.minLevel <= state.level && (quest.maxLevel == null || state.level <= quest.maxLevel) &&
    (forReputation || state.inLog.has(quest.id) || quest.level >= state.level - 9) &&
    pickupPrerequisitesMet(state, quest) &&
    !conflictsWithLog(state, quest) && (!isProfessionQuest(quest) || state.prefs.professions.includes(quest.requiredSkill ?? -1));
}

function replayDungeonRewards(state: PlannerState, dungeon: Dungeon, candidates: Quest[], exactStops: boolean): PlannerState | null {
  const availableForRun = (route: PlannerState, quest: Quest) =>
    canVisitForReputation(route, dungeon, quest) && canPlanBundledDungeonQuest(route, dungeon, quest, true) &&
    canWorkQuest(route, quest, route.level, "dungeon", dungeon);
  let remaining = candidates;
  while (remaining.length) {
    let prepared = forkPlannerState(state);
    for (const quest of remaining) preserveQuestIntroductions(prepared, quest);
    const staged: Quest[] = [];
    for (const quest of remaining) {
      const trial = withReputationPrerequisites(prepared, quest, route => availableForRun(route, quest));
      if (trial) {
        prepared = trial;
        staged.push(quest);
      }
    }
    const available = eligibleDungeonDeliveries(prepared, dungeon, remaining.filter(q => availableForRun(prepared, q)));
    if (!available.length) return null;
    const trial = forkPlannerState(prepared);
    runDungeon(trial, dungeon, available, exactStops);
    // If the chosen quest expired, try its unchosen exclusive alternative before
    // dropping any prerequisites. Each retry removes at least one candidate.
    const rejected = available.filter(q => !completedQuestInTime(trial, q));
    if (!rejected.length) rejected.push(...staged.filter(q => !trial.done.has(q.id)));
    if (rejected.length) {
      remaining = remaining.filter(q => !rejected.includes(q));
      continue;
    }
    if (state.postQuestDeficits) {
      const early = forkPlannerState(prepared);
      if (preserveExpiringReputation(early, trial.reputation, state.postQuestDeficits, trial.level)) {
        const replay = eligibleDungeonDeliveries(early, dungeon, available.filter(q => availableForRun(early, q)));
        if (replay.length === available.length) {
          runDungeon(early, dungeon, replay, exactStops);
          if (available.every(q => completedQuestInTime(early, q)) &&
            [...state.repTargets].every(([id, goal]) => Math.min(standingPoints(goal), early.reputation.get(id) ?? 0) >=
              Math.min(standingPoints(goal), trial.reputation.get(id) ?? 0))) return early;
        }
      }
    }
    return trial;
  }
  return null;
}

/** Price completing an outdoor prerequisite on the way to an already selected
 * run. Preserve its original quests and the standings they would have earned. */
function runLevelingDungeon(state: PlannerState, dungeon: Dungeon, selected: Quest[], exactStops: boolean): void {
  // Arrange the pickup before an independently selected clear. Otherwise a
  // second visit would be needed for the same mobs after the other run starts.
  for (const id of dungeon.quests) {
    const q = state.dataset.questById.get(id);
    if (!q) continue;
    const remaining = otherDungeonObjective(q, dungeon);
    if (!remaining || !canPlanDungeonQuest(state, dungeon, q)) continue;
    const finalDungeon = state.index.dungeons.find(d => dungeonContainsArea(d, remaining.instanceArea));
    if (!finalDungeon || !canVisitForReputation(state, finalDungeon, q) || !canPlanDungeonQuest(state, finalDungeon, q)) continue;
    const trip = planOtherDungeonItem(state, q, finalDungeon, selected, exactStops);
    if (trip) { Object.assign(state, trip); return; }
  }
  const canDetour = state.repTargets.size && ![...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit);
  const locked = canDetour ? dungeon.quests.map(id => state.dataset.questById.get(id)).filter((q): q is Quest =>
    !!q && !state.done.has(q.id) && q.minLevel <= state.level && !state.repSources.has(q.id) &&
    (q.objectives.length > 0 || !!q.sourceItem) && reputationGainFor(state, q) > 0 &&
    !pickupPrerequisitesMet(state, q)) : [];
  const together = locked.length ? replayDungeonRewards(state, dungeon, [...selected, ...locked], exactStops) : null;
  const unlocked = together ? locked.filter(q => completedQuestInTime(together, q)) : [];
  if (!together || !unlocked.length || !selected.every(q => completedQuestInTime(together, q))) {
    runDungeon(state, dungeon, selected, exactStops);
    return;
  }
  const firstVisit = forkPlannerState(state);
  runDungeon(firstVisit, dungeon, selected, exactStops);
  const losesStanding = [...state.repTargets].some(([id, goal]) =>
    (together.reputation.get(id) ?? 0) < Math.min(standingPoints(goal), firstVisit.reputation.get(id) ?? 0));
  if (losesStanding) {
    Object.assign(state, firstVisit);
    return;
  }
  const separate = dungeon.instanceType === 1 ? replayDungeonRewards(firstVisit, dungeon, unlocked, exactStops) : null;
  const cheaperReturn = separate && unlocked.every(q => completedQuestInTime(separate, q)) && separate.minutes < together.minutes;
  Object.assign(state, cheaperReturn ? firstVisit : together);
}

function completedQuestInTime(state: PlannerState, quest: Quest): boolean {
  if (!state.done.has(quest.id)) return false;
  if (!quest.timeLimit) return true;
  const start = state.steps.findIndex(s => s.kind === "accept" && s.questId === quest.id);
  const returned = state.steps.findIndex(s => s.kind === "turnin" && s.questId === quest.id);
  const deadline = start >= 0 ? (state.steps[start].time ?? 0) + quest.timeLimit / 60 :
    Math.min(state.importedDeadlines.get(quest.id) ?? Infinity, quest.timeLimit / 60);
  return returned >= 0 && state.steps[returned].time! <= deadline &&
    !state.steps.slice(start + 1, returned + 1).some(s => s.manualTransfer);
}

/** Price the actual itinerary. Travel to a new giver happens before the clock starts. */
function timedQuestFits(state: PlannerState, quest: Quest, turnInOnly = false): boolean {
  if (!quest.timeLimit) return true;
  const trial = forkPlannerState(state);
  if (turnInOnly) addTurnIn(trial, quest);
  else addQuest(trial, quest);
  return completedQuestInTime(trial, quest);
}
function addReputationDungeon(state: PlannerState, faction: number, exactStops: boolean): boolean {
  let winner: PlannerState | undefined;
  let bestRate = 0;
  for (const dungeon of state.index.dungeons) {
    const entrance = dungeon.entrance;
    // Regular instances can be run again when another quest unlocks. Raids and
    // unclassified instances have no reliable reset schedule in the planner.
    if (state.level < dungeon.levelMin - 1 ||
      !entrance.zone || entrance.x == null || entrance.y == null || state.prefs.excludedZones.includes(entrance.zone)) continue;
    // A post-level run exists for selected standings. Include other useful
    // rewards from the same visit, including item-start quests inside.
    const quests = dungeon.quests.map(id => state.dataset.questById.get(id)).filter((q): q is Quest => {
      if (!q || state.done.has(q.id) || state.repSources.get(q.id)?.farm || !canVisitForReputation(state, dungeon, q)) return false;
      const rewards = state.repSources.get(q.id)?.rewards ?? q.reputationRewards;
      return rewards.some(r => r.amount > 0 && questRewardApplies(r, state) && state.repTargets.has(r.faction) &&
        (state.reputation.get(r.faction) ?? 0) < standingPoints(state.repTargets.get(r.faction)!)) &&
        !rewards.some(r => r.amount < 0 && state.repTargets.has(r.faction) &&
          (state.reputation.get(r.faction) ?? 0) + r.amount < standingPoints(state.repTargets.get(r.faction)!));
    });
    if (!quests.some(q => factionGain(state.repSources.get(q.id)?.rewards ?? q.reputationRewards, faction, state) > 0)) continue;
    const trial = replayDungeonRewards(state, dungeon, quests, exactStops);
    if (!trial) continue;
    if ((trial.reputation.get(faction) ?? 0) <= (state.reputation.get(faction) ?? 0)) continue;
    let gain = 0;
    for (const [id, goal] of state.repTargets) {
      const target = standingPoints(goal);
      const progress = Math.min(target, trial.reputation.get(id) ?? 0) - Math.min(target, state.reputation.get(id) ?? 0);
      if (progress < 0) { gain = 0; break; }
      gain += progress;
    }
    const rate = gain / Math.max(1, trial.minutes - state.minutes);
    if (rate > bestRate) { bestRate = rate; winner = trial; }
  }
  if (!winner) return false;
  Object.assign(state, winner);
  return true;
}

function isInsideDungeon(dungeon: Dungeon, location: QuestStart | null, ref: EntityRef | null): boolean {
  if (location && isBagPickup(location)) return false;
  if (location?.area != null) return dungeonContainsArea(dungeon, location.area);
  if (location && location.zone !== dungeon.entrance.zone && dungeonContainsArea(dungeon, location.zone)) return true;
  return dungeonContainsArea(dungeon, ref?.area);
}

function canReachDungeonContact(state: PlannerState, dungeon: Dungeon, location: QuestStart | null): boolean {
  if (!location) return false;
  if (isBagPickup(location)) return true;
  const contact = state.index.dungeonAt(location);
  if (!contact || isInsideDungeon(dungeon, location, null) || contact.id === dungeon.id) return true;
  const { zone, x, y } = contact.entrance;
  return contact.instanceType === 1 && state.index.dungeons.includes(contact) && state.level >= contact.levelMin - 1 &&
    !!zone && x != null && y != null && !state.prefs.excludedZones.includes(zone);
}

type PhysicalDungeonStop = DungeonStop & { location: Location };

function dungeonStop(state: PlannerState, dungeon: Dungeon, quest: Quest, location: Location, ref: EntityRef | null): PhysicalDungeonStop {
  const inside = isInsideDungeon(dungeon, location, ref);
  const contact = !inside ? state.index.dungeonAt(location) : undefined;
  if (contact) {
    const { zone, x, y } = contact.entrance;
    if (zone != null && x != null && y != null) return { quest, location: { zone, x, y }, inside, contact };
  }
  return { quest, location, inside };
}

function dungeonPickups(state: PlannerState, dungeon: Dungeon, quests: Quest[]) {
  const stops: DungeonStop[] = [];
  for (const quest of quests) {
    if (quest.instantTurnIn || state.inLog.has(quest.id) || state.ready.has(quest.id)) continue;
    const start = plannedQuestStart(state, quest, state.position, state.level, "dungeon", dungeon);
    if (!start) continue;
    stops.push(isBagPickup(start) ? { quest, location: start, inside: false }
      : dungeonStop(state, dungeon, quest, start, quest.start));
  }
  return { accepts: stops, outside: nearestStops(state, stops.filter(stop => !stop.inside), state.position) };
}

function dungeonTurnInStops(state: PlannerState, dungeon: Dungeon, quests: Quest[]): PhysicalDungeonStop[] {
  const stops: PhysicalDungeonStop[] = [];
  for (const quest of quests) {
    const end = deliveryLocation(state, quest.end);
    if (!end) continue;
    stops.push(dungeonStop(state, dungeon, quest, end, quest.end));
  }
  return stops;
}

function hasDungeonDeliveryConditions(state: PlannerState, quests: Quest[]): boolean {
  return quests.some(q => q.dungeonVendorKit || q.rewardMoney < 0 || q.minRepGate || q.maxRepGate || q.repObjectives?.length || state.repSources.has(q.id) || wornTurnInItems(state, q).length ||
    state.index.heldConflicts.has(q.id) || (state.bagItems.size > 0 && state.index.itemCosts.has(q.id)));
}

/** An outdoor introduction can be handed in on arrival, before the same NPC
 * offers the encounter quest. Replay that hand-in before pricing the rest. */
function dungeonIntroduction(state: PlannerState, dungeon: Dungeon, quests: Quest[]): Quest | undefined {
  for (const next of quests) {
    if (!next.breadcrumb.length || state.inLog.has(next.id) || !isInsideDungeon(dungeon, null, next.start)) continue;
    for (const id of next.breadcrumb) {
      const lead = quests.find(q => q.id === id);
      if (lead && !lead.objectives.length && !lead.sourceItem && !lead.timeLimit && !lead.pickupChoice && lead.end &&
        lead.end.type === next.start?.type && lead.end.id === next.start.id && isInsideDungeon(dungeon, null, lead.end) &&
        (state.inLog.has(lead.id) || !state.index.dungeonAt(plannedQuestStart(state, lead)))) return lead;
    }
  }
}

function deliverDungeonIntroduction(state: PlannerState, dungeon: Dungeon, lead: Quest): void {
  if (!state.inLog.has(lead.id)) addPickup(state, lead, dungeon);
  addTurnIn(state, lead, dungeon);
}

function canPlanBundledDungeonQuest(state: PlannerState, dungeon: Dungeon, quest: Quest, forReputation = false): boolean {
  if (canPlanDungeonQuest(state, dungeon, quest, forReputation)) return true;
  if (!quest.breadcrumb.length) return false;
  const carried = quest.breadcrumb.flatMap(id => {
    const lead = state.inLog.has(id) && dungeon.quests.includes(id) ? state.dataset.questById.get(id) : undefined;
    return lead && canPlanDungeonQuest(state, dungeon, lead, forReputation) ? [lead] : [];
  });
  if (!carried.length) return false;
  const lead = dungeonIntroduction(state, dungeon, [...carried, quest]);
  if (!lead) return false;
  const trial = forkPlannerState(state);
  deliverDungeonIntroduction(trial, dungeon, lead);
  return trial.done.has(lead.id) && canPlanDungeonQuest(trial, dungeon, quest, forReputation);
}

/** Quote XP and accept quests only for deliveries legal in the order the run will turn them in. */
function eligibleDungeonDeliveries(state: PlannerState, dungeon: Dungeon, quests: Quest[]): Quest[] {
  let slots = freeQuestSlots(state);
  const lead = dungeonIntroduction(state, dungeon, quests);
  if (lead) {
    const trial = forkPlannerState(state);
    deliverDungeonIntroduction(trial, dungeon, lead);
    if (trial.done.has(lead.id)) {
      const remaining = quests.filter(q => q.id !== lead.id && canPlanDungeonQuest(trial, dungeon, q, true) &&
        canWorkQuest(trial, q, trial.level, "dungeon", dungeon));
      const legal = eligibleDungeonDeliveries(trial, dungeon, remaining);
      if (legal.some(q => q.breadcrumb.includes(lead.id))) return [lead, ...legal];
    }
  }
  // All the pickups in this bundle precede its hand-ins. Prefer a timer already in the log.
  const timed = quests.filter(q => q.timeLimit);
  if (timed.length > 1) {
    const keep = timed.find(q => state.inLog.has(q.id)) ?? timed[0];
    quests = quests.filter(q => !q.timeLimit || q === keep);
  }
  if (state.character.bagFreeSlots != null && quests.length > 1) {
    let reserved = state.bagItems;
    quests = quests.filter(q => {
      const after = reserveBagPickups(state, reserved, q);
      if (!after) return false;
      reserved = after;
      return true;
    });
  }
  if (!hasDungeonDeliveryConditions(state, quests)) {
    if (quests.length <= slots && !quests.some(q => q.pickupChoice)) return quests;
    return quests.filter(quest => {
      const cost = slotsForPickup(state, quest);
      if (cost > slots) return false;
      slots -= cost;
      return true;
    });
  }
  const preview: PlannerState = {
    ...state, reputation: new Map(state.reputation), repTurnIns: new Map(state.repTurnIns), done: new Set(state.done),
    bagItems: new Map(state.bagItems), ready: new Set(state.ready),
  };
  const stops = dungeonTurnInStops(state, dungeon, quests);
  const inside = stops.filter(s => s.inside);
  const from = inside.length || quests.some(q => !state.ready.has(q.id)) ? dungeon.entrance : state.position;
  const outside = nearestStops(state, stops.filter(s => !s.inside), from);
  const eligible: Quest[] = [];
  for (const { quest } of [...inside, ...outside]) {
    const cost = slotsForPickup(state, quest);
    if (cost > slots || eligible.some(other => state.index.heldConflicts.get(quest.id)?.has(other.id))) continue;
    if (state.ready.has(quest.id) && !preview.ready.has(quest.id)) continue;
    if (!reputationQuestAllowed(preview, quest) || !canWorkQuest(preview, quest, preview.level, "dungeon", dungeon, false, true)) continue;
    if (conflictsWithLog(preview, quest)) continue;
    const purchase = quest.dungeonVendorKit && dungeonKitPurchase(preview, quest);
    if (purchase) {
      preview.moneyCopper -= purchase.cost;
      for (const tool of purchase.tools) preview.bagItems.set(tool.id, 1);
    }
    eligible.push(quest);
    slots -= cost;
    if (remainingInOtherWings(state, dungeon, quest)) continue;
    completeQuestRewards(preview, quest);
    preview.done.add(quest.id);
  }
  return eligible;
}

/** Visit the closest giver or turn-in next, so a dungeon card does not zig-zag. */
function nearestStops<T extends DungeonStop>(state: PlannerState, stops: T[], from: Point): T[] {
  const remaining = stops.filter(stop => !isBagPickup(stop.location));
  const ordered = stops.filter(stop => isBagPickup(stop.location));
  let cursor: Point = from;
  while (remaining.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const minutes = journeyMinutes(state, cursor, remaining[index].location);
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [stop] = remaining.splice(bestIndex, 1);
    ordered.push(stop);
    cursor = stop.location;
  }
  return ordered;
}

/** Solve only the chosen dungeon's small, independent tours. Use the emitted
 * movement costs, including directed transit, and a fixed destination. */
function shortestDungeonStops(state: PlannerState, original: DungeonStop[], destination: Location): DungeonStop[] {
  if (original.length < 2) return original;
  const carried = original.filter(stop => isBagPickup(stop.location));
  if (carried.length) {
    const contacts = original.filter(stop => !isBagPickup(stop.location));
    return [...carried, ...shortestDungeonStops(state, contacts, destination)];
  }
  const groups: DungeonStop[][] = [];
  const byPosition = new Map<string, number>();
  const originalOrder: number[] = [];
  for (const stop of original) {
    const { zone, x, y } = stop.location;
    const key = `${zone}/${x}/${y}`;
    let index = byPosition.get(key);
    if (index === undefined) {
      index = groups.length;
      if (index === 10) return original;
      byPosition.set(key, index);
      groups.push([]);
    }
    groups[index].push(stop);
    originalOrder.push(index);
  }
  const count = groups.length;
  if (count < 2) return original;
  // The extra row starts at the player. The extra column ends at the
  // entrance or at the original final collector, preserving the next trip.
  const points = groups.map(group => group[0].location);
  const preview = { ...state, steps: [] as GuideStep[] };
  const costs = [...points, state.position].map(from => [...points, destination].map(to => {
    preview.position = from;
    preview.flights = state.flights;
    preview.spentOnFlights = state.spentOnFlights;
    preview.minutes = state.minutes;
    preview.steps.length = 0;
    preview.pendingWalkMinutes = 0;
    preview.pendingRide = undefined;
    preview.pendingTravelSpell = undefined;
    moveTo(preview, to);
    return preview.steps.some(s => s.manualTransfer) ? Infinity : preview.minutes - state.minutes;
  }));
  const width = count + 1;
  const all = (1 << count) - 1;
  const minutes = new Float64Array((all + 1) * width);
  const next = new Uint8Array(minutes.length);
  for (let from = 0; from <= count; from++) minutes[from] = costs[from][count];
  for (let mask = 1; mask <= all; mask++) {
    for (let from = 0; from <= count; from++) {
      if (mask & (1 << from)) continue;
      const entry = mask * width + from;
      minutes[entry] = Infinity;
      for (let to = 0; to < count; to++) {
        const bit = 1 << to;
        if (!(mask & bit)) continue;
        const duration = costs[from][to] + minutes[(mask ^ bit) * width + to];
        if (duration < minutes[entry]) { minutes[entry] = duration; next[entry] = to; }
      }
    }
  }
  const incumbent = originalOrder.reduce((sum, to, i) => sum + costs[originalOrder[i - 1] ?? count][to],
    costs[originalOrder[originalOrder.length - 1]][count]);
  if (minutes[all * width + count] >= incumbent - 0.01) return original;
  const ordered: DungeonStop[] = [];
  let mask = all;
  let from = count;
  while (mask) {
    from = next[mask * width + from];
    ordered.push(...groups[from]);
    mask ^= 1 << from;
  }
  if (state.flights.hasPassengerPhaseAt(state.evaluatedAt / 1000 + state.minutes * 60)) {
    // A different visit order can miss a sailing. Compare both tours with a running clock.
    const elapsed = (stops: DungeonStop[]) => {
      const trial = forkPlannerState(state);
      trial.steps = [];
      for (const stop of stops) moveTo(trial, stop.location);
      moveTo(trial, destination);
      return trial.steps.some(step => step.manualTransfer) ? Infinity : trial.minutes;
    };
    if (elapsed(ordered) >= elapsed(original) - 0.01) return original;
  }
  return ordered;
}

function dungeonRunEntrance(state: PlannerState, dungeon: Dungeon, quests: Quest[]): Location | null {
  for (const quest of quests) {
    if (quest.dungeonPortal && !state.ready.has(quest.id) && dungeonContainsArea(dungeon, quest.area)) return quest.dungeonPortal;
  }
  const { zone, x, y } = dungeon.entrance;
  return zone && x != null && y != null ? { zone, x, y } : null;
}

/** The full loop: givers, entrance, run, turn-ins. Used to score the dungeon honestly. */
function estimateDungeonRoute(
  state: PlannerState,
  dungeon: Dungeon,
  quests: Quest[],
): { xp: number; minutes: number; start: QuestStart | null; end: Location | null } {
  const entrance = dungeonRunEntrance(state, dungeon, quests);
  const lead = dungeonIntroduction(state, dungeon, quests);
  if (lead) {
    const trial = forkPlannerState(state);
    deliverDungeonIntroduction(trial, dungeon, lead);
    const rest = estimateDungeonRoute(trial, dungeon, quests.filter(q => q.id !== lead.id));
    return { xp: trial.xpTotal - state.xpTotal + rest.xp, minutes: trial.minutes - state.minutes + rest.minutes,
      start: state.inLog.has(lead.id) ? entrance : plannedQuestStart(state, lead), end: rest.end ?? entrance };
  }
  const pickups = dungeonPickups(state, dungeon, quests);
  let start = pickups.outside[0]?.location ?? null;
  const runQuests = quests.filter((quest) => !state.ready.has(quest.id) && !canLeaveWithDungeonQuest(state, dungeon, quest));
  const combatXp = dungeonCombatXp(state, runQuests);
  // The cheap entrance-and-givers estimate misses trips such as Alterac for
  // Vorrel's ring. Price mixed runs in the same order the player will follow.
  if (!dungeonRewardLevelsStable(state, quests, combatXp) || pickups.accepts.some(stop => stop.quest.sourceItem && !isBagPickup(stop.location)) ||
      quests.some(quest => quest.wingEncounters || quest.start?.adjacentLoot || (quest.dungeonVendorKit && dungeonKitPurchase(state, quest))) ||
      (!quests.length && dungeon.allowClear) ||
      runQuests.some(quest => quest.start?.afterDungeonEncounter || dungeonOutdoorWork(state, dungeon, quest).length)) {
    const trial = forkPlannerState(state);
    runDungeon(trial, dungeon, quests, false, pickups);
    return { xp: trial.xpTotal - state.xpTotal, minutes: trial.minutes - state.minutes,
      start: start ?? entrance, end: located(trial.position) ? trial.position : entrance };
  }
  let cursor: Point = state.position;
  let minutes = 0;
  let end: Location | null = null;
  for (const stop of pickups.outside) {
    minutes += journeyMinutes(state, cursor, stop.location, minutes) + pickupMinutes(state, stop.quest, stop.location) +
      (stop.contact ? DUNGEON_VISIT_MINUTES : 0);
    cursor = stop.location;
  }
  for (const stop of pickups.accepts) if (stop.inside) minutes += pickupMinutes(state, stop.quest, stop.location);
  const turnIns = dungeonTurnInStops(state, dungeon, quests);
  const needsInstance = runQuests.length > 0 || turnIns.some((item) => item.inside);
  if (entrance && needsInstance) {
    minutes += journeyMinutes(state, cursor, entrance, minutes);
    cursor = entrance;
    if (!start) start = entrance;
    end = entrance;
  }

  if (runQuests.length) minutes += DUNGEON_VISIT_MINUTES + runQuests.length * 4;

  const outside = turnIns.filter(item => !item.inside);
  const orderedOutside = hasDungeonDeliveryConditions(state, quests) ? outside : nearestStops(state, outside, cursor);
  for (const stop of orderedOutside) {
    minutes += journeyMinutes(state, cursor, stop.location, minutes) + 0.25 + (stop.contact ? DUNGEON_VISIT_MINUTES : 0);
    cursor = stop.location;
    end = stop.location;
  }
  minutes += turnIns.filter((item) => item.inside).length * 0.25;

  const xp = quests.reduce((sum, quest) => sum + questTurnInXp(state.level, quest), combatXp);
  return { xp, minutes, start, end };
}

/** Accept work from a nearby giver without awarding its completion rewards. */
function addPickup(state: PlannerState, quest: Quest, dungeon?: Dungeon, work?: string): void {
  if (quest.jaedenarDisguise && quest.start?.zone === SHADOW_HOLD.zone && !prepareShadowHoldVisit(state, quest)) return;
  const start = plannedQuestStart(state, quest);
  if (!start) return;
  if (start.encounterPlan) performStarterEncounter(state, quest, start.encounterPlan);
  else moveTo(state, start, `Travel to ${zoneName(state.dataset, start.zone)}`);
  state.minutes += start.encounterPlan ? 0.2 : pickupMinutes(state, quest, start);
  const pickup = pickupFields(state, quest, start);
  let detail: string;
  if (dungeon) {
    detail = `For ${dungeon.name} · ${pickup.detail}`;
  } else if (work) {
    detail = `${pickup.detail} · ${work}`;
  } else {
    let readyLevel = state.level + 1;
    while (readyLevel < state.prefs.targetLevel && !canWorkQuest(state, quest, readyLevel)) readyLevel++;
    detail = `${pickup.detail} · Return for the objectives at level ${readyLevel} or later`;
  }
  addStep(state, {
    kind: "accept",
    ...pickup,
    detail,
    zone: safeZone(state.dataset, start.zone, quest.zone),
    x: start.x,
    y: start.y,
    questId: quest.id,
    questName: quest.name,
  });
  state.inLog.add(quest.id);
  // A breadcrumb has no objectives: it is ready to turn in as soon as accepted.
  if (quest.objectives.length === 0 && !quest.turnInHelpers) state.pendingTurnIns.add(quest.id);
}

/** The last level-up can unlock a fight after the normal leveling loop ends. */
function finishDeferredQuests(state: PlannerState, deficits?: ReadonlyMap<number, number>): void {
  // Finishing a parent can add another pickup (the warlock shard choice).
  // Consider new entries on the next pass, but try each selected quest once.
  const attempted = new Set<number>();
  while (state.steps.length < MAX_STEPS) {
    throwIfAborted(state);
    let best: Quest | undefined;
    let bestMinutes = Infinity;
    for (const id of state.deferredQuests) {
      if (!state.inLog.has(id) || attempted.has(id)) continue;
      const quest = state.dataset.questById.get(id);
      if (!quest || !isQuestAvailable(state, quest, true) || !timedQuestFits(state, quest)) continue;
      const value = canWorkQuest(state, quest) ? questValue(state, quest) : undefined;
      const supplied = value ? undefined : planSuppliedQuest(state, quest);
      const minutes = value?.start ? value.minutes : supplied ? supplied.minutes - state.minutes : Infinity;
      if (minutes < bestMinutes) {
        best = quest;
        bestMinutes = minutes;
      }
    }
    if (!best) break;
    attempted.add(best.id);
    if (deficits) {
      const forecast = forkPlannerState(state);
      addQuest(forecast, best);
      const trial = forkPlannerState(state);
      if (preserveExpiringReputation(trial, forecast.reputation, deficits, forecast.level) &&
        isQuestAvailable(trial, best, true) && (canWorkQuest(trial, best) || planSuppliedQuest(trial, best))) Object.assign(state, trial);
    }
    addQuest(state, best);
  }
}

/** Return the actual XP granted so the dungeon card can list its rewards. */
function addTurnIn(state: PlannerState, quest: Quest, run?: Dungeon): number | undefined {
  if (!reputationQuestAllowed(state, quest)) return;
  if (quest.jaedenarDisguise && quest.end?.zone === SHADOW_HOLD.zone && !prepareShadowHoldVisit(state, quest)) return;
  if (quest.pickupChoice) acceptOfferedPath(state, quest);
  const end = deliveryLocation(state, quest.end);
  if (!end) return;
  const dungeon = state.index.dungeonAt(end) ?? state.index.dungeonFor(quest);
  const inside = dungeon != null && isInsideDungeon(dungeon, end, quest.end);
  if (inside && !run) return;
  const location: Location =
    inside && dungeon
      ? {
          zone: dungeon.entrance.zone ?? end.zone,
          x: dungeon.entrance.x ?? end.x,
          y: dungeon.entrance.y ?? end.y,
        }
      : end;
  if (run && inside && dungeon && run.id !== dungeon.id && !endedInsideDungeon(state, dungeon)) state.minutes += DUNGEON_VISIT_MINUTES;
  moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
  state.minutes += 0.25;
  const questXp = Math.min(questTurnInXp(state.level, quest), state.maxEarnableXp - state.xpTotal);
  const alreadyCounted = state.xpCounted.has(quest.id);
  const card = addStep(state, {
    kind: "turnin",
    title: `Turn in: ${quest.name}`,
    detail: quest.end?.name
      ? `${inside && dungeon ? `Inside ${dungeon.name} · ` : ""}${contactDirections("To", quest.end)}`
      : `Reward: ${questXp.toLocaleString()} XP`,
    zone: safeZone(state.dataset, location.zone, quest.zone),
    x: location.x ?? 50,
    y: location.y ?? 50,
    questId: quest.id,
    questName: quest.name,
    ...npcFields(quest.end),
    xp: alreadyCounted ? undefined : questXp || undefined,
  });
  if (!alreadyCounted) addXp(state, questXp, "quests");
  state.done.add(quest.id);
  state.pendingTurnIns.delete(quest.id);
  state.ready.delete(quest.id);
  state.inLog.delete(quest.id);
  state.questCount += 1;
  completeQuestRewards(state, quest, undefined, card);
  if (isClassQuest(quest)) state.classQuests += 1;
  return alreadyCounted ? 0 : questXp;
}

/** Turn in anything still carried at the end of the route. */
function flushPendingTurnIns(state: PlannerState, deficits?: ReadonlyMap<number, number>): void {
  if (!state.pendingTurnIns.size) return;
  const remaining = [...state.pendingTurnIns]
    .map((id) => state.dataset.questById.get(id))
    .filter((quest): quest is Quest => Boolean(quest));
  while (remaining.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const end = deliveryLocation(state, remaining[index].end);
      if (!end) continue;
      const minutes = journeyMinutes(state, state.position, end);
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [quest] = remaining.splice(bestIndex, 1);
    if (!timedQuestFits(state, quest, true)) continue;
    if (!reputationQuestAllowed(state, quest)) continue;
    if (deficits) {
      const forecast = forkPlannerState(state);
      addTurnIn(forecast, quest);
      const trial = forkPlannerState(state);
      if (preserveExpiringReputation(trial, forecast.reputation, deficits, forecast.level) && reputationQuestAllowed(trial, quest)) {
        Object.assign(state, trial);
      }
    }
    addTurnIn(state, quest);
  }
}

function remainingInOtherWings(state: PlannerState, dungeon: Dungeon, quest: Quest): boolean {
  return !!quest.wingEncounters && !state.ready.has(quest.id) && state.index.objectivesFor(quest).some(o =>
    !dungeonContainsArea(dungeon, o.instanceArea) && !state.questWings.get(quest.id)?.includes(o.instanceArea!));
}

function runDungeon(state: PlannerState, dungeon: Dungeon, quests: Quest[], exactStops: boolean,
  preparedPickups?: ReturnType<typeof dungeonPickups>,
  partial?: { quest: Quest; item: number; target: number; minimum: number; index: number; name?: string; instruction: string }): void {
  const lead = dungeonIntroduction(state, dungeon, quests);
  if (lead) {
    deliverDungeonIntroduction(state, dungeon, lead);
    runDungeon(state, dungeon, quests.filter(q => q.id !== lead.id), exactStops, undefined, partial);
    return;
  }
  const entrance = dungeonRunEntrance(state, dungeon, quests);
  const runQuests = quests.filter((quest) => !state.ready.has(quest.id) && !canLeaveWithDungeonQuest(state, dungeon, quest));

  const questIds = new Set(quests.map(q => q.id));
  // Multiple possible collectors can resolve to a different spawn when the cursor moves.
  const independent = exactStops && !hasDungeonDeliveryConditions(state, quests) && !quests.some(q =>
    q.timeLimit || (q.end?.locations?.length ?? 0) > 1 || q.reputationRewards.some(r => r.amount < 0)
    || [...q.preAll, ...q.preAny, ...q.inGroup, ...q.exclusive, ...q.breadcrumb,
      q.activeParent, q.pickupWhileActive, q.availableAfterStarting, q.unavailableAfter]
      .some(id => id != null && id !== q.id && questIds.has(id)));
  const { accepts, outside: outsideAccepts } = preparedPickups ?? dungeonPickups(state, dungeon, quests);
  const pickups = independent && entrance && runQuests.length ? shortestDungeonStops(state, outsideAccepts, entrance) : outsideAccepts;
  for (const stop of pickups) {
    const visit = stop.contact && !endedInsideDungeon(state, stop.contact);
    moveTo(state, stop.location, `Travel to ${zoneName(state.dataset, stop.location.zone)}`);
    if (visit) state.minutes += DUNGEON_VISIT_MINUTES;
    state.minutes += pickupMinutes(state, stop.quest, stop.location);
    const fields = pickupFields(state, stop.quest, stop.location);
    addStep(state, {
      kind: "accept",
      ...fields,
      detail: stop.contact ? `Inside ${stop.contact.name} · For ${dungeon.name} · ${fields.detail}` : `For ${dungeon.name} · ${fields.detail}`,
      zone: safeZone(state.dataset, stop.location.zone, stop.quest.zone),
      x: stop.location.x,
      y: stop.location.y,
      questId: stop.quest.id,
      questName: stop.quest.name,
    });
    state.inLog.add(stop.quest.id);
  }
  const insideAccepts = accepts.filter((item) => item.inside);
  const beforeEncounter = insideAccepts.filter(stop => !stop.quest.start?.afterDungeonEncounter);
  const afterEncounter = insideAccepts.filter(stop => stop.quest.start?.afterDungeonEncounter);
  const activeRunQuests = runQuests.filter(quest => !quest.start?.afterDungeonEncounter ||
    (quest.objectives.length && state.inLog.has(quest.id)));
  const partialQuests = new Set(activeRunQuests.filter(q => remainingInOtherWings(state, dungeon, q)));
  const deliveries = quests.filter(q => !partialQuests.has(q));
  // A hunter arriving with the leaf can speak to Vartrus on the way out.
  // A separately requested Molten Core clear still appears as its own step.
  for (const quest of runQuests) {
    if (!quest.start?.afterDungeonEncounter || quest.objectives.length || !state.inLog.has(quest.id)) continue;
    const end = deliveryLocation(state, quest.end);
    if (end && located(state.position) && withinBatchRadius(state.dataset, state.position, end) &&
      !isInsideDungeon(dungeon, end, quest.end)) addTurnIn(state, quest);
  }
  const clear = partial || activeRunQuests.length || afterEncounter.length ||
    ((runQuests.length || (!quests.length && dungeon.allowClear)) && state.prefs.mandatoryDungeons.includes(dungeon.id));

  const turnIns = dungeonTurnInStops(state, dungeon, deliveries);
  const insideTurnIns = turnIns.filter((item) => item.inside);
  for (const quest of runQuests) {
    const purchase = quest.dungeonVendorKit && dungeonKitPurchase(state, quest);
    if (purchase === null) return;
    if (purchase) {
      // Gorzeeki opens this stock to a warlock carrying the final quest.
      if (!state.inLog.has(quest.id)) return;
      const { vendor, point } = purchase;
      moveTo(state, point);
      for (const tool of purchase.tools) {
        const name = state.dataset.items[tool.id].name;
        state.minutes += 0.15;
        state.bagItems.set(tool.id, 1);
        addStep(state, { kind: "collect", title: `Buy ${name} from ${vendor.name}`,
          detail: "Keep this reusable ritual tool.", vendorCopper: tool.copper,
          vendorPurchase: { npcId: vendor.id, itemId: tool.id, bagTarget: 1 },
          questId: quest.id, questName: quest.name, npcId: vendor.id, npcName: vendor.name,
          zone: point.zone, x: point.x, y: point.y, z: point.z, shoppingItem: { id: tool.id, quantity: 1, bagTarget: 1 } });
      }
    }
    if (!quest.objectives.some(o => o.beforeDungeon)) continue;
    const supplies = dungeonOutdoorWork(state, dungeon, quest).filter(o => o.beforeDungeon);
    if (!addOutdoorObjectives(state, quest, supplies, true)) return;
    for (const o of supplies) {
      if (o.type === "item" && o.target != null) state.bagItems.set(o.target, (state.bagItems.get(o.target) ?? 0) + o.amount);
    }
  }
  const needsInstance = clear || insideTurnIns.length > 0;
  if (entrance && needsInstance) moveTo(state, entrance, `Travel to ${dungeon.name}`);

  // Take a follow-up's material on this visit, even when the dungeon giver's
  // quest was accepted before the player synced their character.
  function collectBesideGiver(quest: Quest): void {
    const adjacent = quest.start?.adjacentLoot;
    if (adjacent && (state.bagItems.get(adjacent.item) ?? 0) < 1) {
      state.minutes += 0.25;
      addStep(state, { kind: "collect", title: `Pick up ${state.dataset.items[adjacent.item]?.name ?? "the nearby quest item"}`,
        detail: adjacent.instruction, questId: quest.id, questName: quest.name,
        dungeonId: dungeon.id, shoppingItem: { id: adjacent.item, bagTarget: 1 },
        zone: entrance?.zone ?? dungeon.entrance.zone ?? 0, x: entrance?.x, y: entrance?.y });
      state.bagItems.set(adjacent.item, 1);
    }
  }

  function acceptInside(stop: DungeonStop): void {
    state.minutes += pickupMinutes(state, stop.quest, stop.location);
    const fields = pickupFields(state, stop.quest, stop.location, "dungeon");
    addStep(state, {
      kind: "accept",
      ...fields,
      detail: `Inside ${dungeon.name} · ${fields.detail}`,
      zone: entrance?.zone ?? dungeon.entrance.zone ?? 0,
      x: entrance?.x ?? 50,
      y: entrance?.y ?? 50,
      questId: stop.quest.id,
      questName: stop.quest.name,
    });
    state.inLog.add(stop.quest.id);
    collectBesideGiver(stop.quest);
  }
  if (needsInstance) {
    for (const quest of quests) if (state.inLog.has(quest.id)) collectBesideGiver(quest);
  }
  for (const stop of beforeEncounter) acceptInside(stop);

  const outdoorWork = new Map(runQuests.map(quest => [quest.id, dungeonOutdoorWork(state, dungeon, quest)]));
  const rewardQuests = activeRunQuests.filter(q => !partialQuests.has(q));
  const questRewards = rewardQuests.map(quest => ({
    id: quest.id, name: quest.name, xp: 0, money: quest.rewardMoney ?? 0,
  }));
  if (clear) {
    state.minutes += DUNGEON_VISIT_MINUTES + (activeRunQuests.length + afterEncounter.length) * 4;
    const xp = dungeonCombatXp(state, rewardQuests);
    const insideNames = beforeEncounter.map((stop) => stop.quest.name);
    const fragmentRefs = partial ? [{ questId: partial.quest.id, index: partial.index, name: partial.name }] : [];
    const objectiveRefs = [...fragmentRefs];
    const instructions = activeRunQuests.flatMap(quest => {
      const work = questWork(state, quest, state.level, "dungeon", dungeon, true) ?? [];
      if (quest.wingEncounters) {
        objectiveRefs.push(...work.map(o => ({ questId: quest.id, index: o.i, name: o.name ?? undefined })));
        return work.map(o => `Defeat ${o.name} in ${dungeon.name}.`);
      }
      const outside = outdoorWork.get(quest.id) ?? [];
      const deferred = new Set(outside.filter(o => !o.beforeDungeon).map(o => o.i));
      // Keep the original log lines, including ones the opening snapshot already credited.
      // A component and its final action share one line, so neither can prove the other.
      if (deferred.size && work.every(o => !o.componentOf && !o.containerContents) &&
          work.some(o => !deferred.has(o.i) && !o.beforeDungeon && o.type !== "reputation")) {
        const required = quest.objectives.filter(o => !deferred.has(o.i));
        objectiveRefs.push(...required.map(o => ({ questId: quest.id, index: o.i, name: o.name ?? o.text ?? undefined })));
      }
      const details = new Set(work.map(o => o.instruction).filter(Boolean));
      return [...details].map(detail => `${quest.name}: ${detail}`);
    });
    const questSummary = activeRunQuests.length ? [`${activeRunQuests.length} quest${activeRunQuests.length === 1 ? "" : "s"}: ${activeRunQuests.map(quest => quest.name).join(", ")}${insideNames.length ? ` · pick up inside: ${insideNames.join(", ")}` : ""}`] : [];
    // A dungeon card represents a whole run with alternative spawns and drops.
    // Find the first level at which every remaining objective is feasible together.
    let minimum = Math.max(1, dungeon.levelMin - 1);
    let upper = state.level;
    while (minimum < upper) {
      const middle = Math.floor((minimum + upper) / 2);
      if (runQuests.every(quest => canWorkQuest(state, quest, middle, "dungeon", dungeon, false, true))) upper = middle;
      else minimum = middle + 1;
    }
    if (partial) instructions.push(partial.instruction);
    const trackedQuest = partial?.quest ?? [...partialQuests][0];
    const source = partial || partialQuests.size ? undefined : dungeonReputation.get(dungeon.id);
    const goal = source && state.repTargets.get(source.faction);
    const countBosses = source && goal && (state.reputation.get(source.faction) ?? 0) <
      Math.min(source.ceiling, standingPoints(goal));
    if (source && countBosses) instructions.push(source.route, source.extra);
    const step = addStep(state, {
      kind: "dungeon",
      minCombatLevel: Math.max(minimum, partial?.minimum ?? 0),
      dungeonId: dungeon.id,
      title: `Run ${dungeon.name}`,
      detail: [...questSummary, ...instructions, ...afterEncounter.map(stop => stop.quest.start!.afterDungeonEncounter!)].join(" · ") || "Complete the selected dungeon run.",
      zone: entrance?.zone ?? dungeon.entrance.zone ?? 0,
      x: entrance?.x ?? 50,
      y: entrance?.y ?? 50,
      xp: xp || undefined,
      questRewards,
      ...(objectiveRefs.length ? { objectiveRefs } : {}),
      ...(trackedQuest ? { questId: trackedQuest.id, questName: trackedQuest.name } : {}),
      ...(partial && !questRewards.length ? { shoppingItem: { id: partial.item, bagTarget: partial.target } } : {}),
    });
    if (source && countBosses) creditDungeonBosses(state, dungeon, source, 1, step);
    addXp(state, xp, "dungeons");
    state.dungeonRuns += 1;
    for (const q of partialQuests) state.questWings.set(q.id, [...(state.questWings.get(q.id) ?? []), dungeon.id]);
    if (partial) {
      if (questRewards.length) {
        addStep(state, { kind: "collect", objectiveRefs: fragmentRefs, questId: partial.quest.id, questName: partial.quest.name, dungeonId: dungeon.id,
          title: `Collect ${state.dataset.items[partial.item]?.name ?? partial.quest.name} inside ${dungeon.name}`,
          detail: partial.instruction, shoppingItem: { id: partial.item, bagTarget: partial.target },
          zone: entrance?.zone ?? dungeon.entrance.zone ?? 0, x: entrance?.x, y: entrance?.y });
      }
      state.bagItems.set(partial.item, partial.target);
    }
  }
  for (const stop of afterEncounter) acceptInside(stop);

  function deliver(quest: Quest): void {
    if (state.done.has(quest.id)) return;
    const outside = outdoorWork.get(quest.id);
    if (outside?.length) {
      if (!addOutdoorObjectives(state, quest, outside, true)) return;
      if (isInsideDungeon(dungeon, deliveryLocation(state, quest.end), quest.end)) state.minutes += DUNGEON_VISIT_MINUTES;
    }
    const awarded = addTurnIn(state, quest, dungeon);
    const reward = questRewards.find(r => r.id === quest.id);
    if (reward && awarded !== undefined) reward.xp = awarded;
  }
  // A released prisoner can no longer accept other hand-ins for this run.
  function deliverInOrder(group: Quest[]): void {
    let ordered = group;
    for (const quest of group) {
      const contact = quest.end;
      if (!quest.dismissesDungeonContact || contact?.type !== "npc") continue;
      const others = ordered.filter(q => !q.dismissesDungeonContact && q.end?.type === "npc" && q.end.id === contact.id);
      const lastOther = others.at(-1);
      if (!lastOther) continue;
      const last = ordered.indexOf(lastOther);
      const from = ordered.indexOf(quest);
      if (last > from) {
        ordered = [...ordered];
        ordered.splice(from, 1);
        ordered.splice(last, 0, quest);
      }
    }
    ordered.forEach(deliver);
  }
  if (hasDungeonDeliveryConditions(state, quests)) {
    deliverInOrder(deliveries);
  } else {
    deliverInOrder(insideTurnIns.map(stop => stop.quest));
    const outside = nearestStops(state, turnIns.filter(item => !item.inside), state.position);
    const last = outside.at(-1);
    const deliveries = independent && last && outside.length >= 3 && outside.every(stop => !outdoorWork.get(stop.quest.id)?.length) &&
      dungeonRewardLevelsStable(state, outside.map(stop => stop.quest))
      ? [...shortestDungeonStops(state, outside.slice(0, -1), last.location), last] : outside;
    for (const stop of deliveries) deliver(stop.quest);
  }
  if (clear || !dungeon.allowClear) state.dungeonRunsDone.add(dungeon.id);
}

function summarize(state: PlannerState): GuideSummary {
  const zoneMap = new Map<number, ZoneSummary>();
  const first = state.levelCurve[0];
  const levelCurve = [{ level: first.level, minutes: 0, xp: first.xp }];
  let milestone = 1;
  let level = first.level;
  for (let i = 0; i < state.steps.length; i++) {
    let step = state.steps[i];
    if (step.level !== level) state.steps[i] = step = { ...step, level };
    while (state.levelCurve[milestone]?.stepId === step.id) {
      const point = state.levelCurve[milestone++];
      level = point.level;
      levelCurve.push({ level, minutes: step.time!, xp: point.xp });
    }
    if (!step.zone) continue;
    let entry = zoneMap.get(step.zone);
    if (!entry) {
      const zone = state.dataset.zoneById.get(step.zone);
      entry = {
        id: step.zone,
        name: zone?.name ?? step.zoneName,
        levelMin: step.level ?? state.level,
        levelMax: step.level ?? state.level,
        steps: 0,
        xp: 0,
        firstStep: step.id,
      };
      zoneMap.set(step.zone, entry);
    }
    entry.steps += 1;
    entry.xp += step.xp ?? 0;
    entry.levelMin = Math.min(entry.levelMin, step.level ?? entry.levelMin);
    entry.levelMax = Math.max(entry.levelMax, step.level ?? entry.levelMax);
  }
  const summary: GuideSummary = {
    startLevel: state.character.level,
    targetLevel: state.prefs.targetLevel,
    reachedLevel: state.level,
    totalXp: state.xpTotal,
    questCount: state.questCount,
    stepCount: state.steps.length,
    estimatedMinutes: state.minutes,
    zones: [...zoneMap.values()],
    xpBreakdown: { ...state.breakdown },
    levelCurve,
    dungeons: state.dungeonRuns,
    professions: state.prefs.professions,
    classQuests: state.classQuests,
    reputations: (state.prefs.reputationGoals ?? []).map((goal) => {
      const earned = state.reputation.get(goal.factionId) ?? 0;
      const targetPoints = standingPoints(goal.target);
      return {
        factionId: goal.factionId,
        name: state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`,
        earned,
        target: goal.target,
        targetPoints,
        standing: standingFor(earned),
        reached: earned >= targetPoints,
      };
    }),
  };
  summarizePayouts(state, summary);
  return summary;
}

function defaultName(dataset: Dataset, character: CharacterProfile, target: number): string {
  const race = raceInfo(dataset, character.race)?.name ?? "Character";
  const cls = classInfo(dataset, character.class)?.name ?? "";
  return `${race} ${cls} ${character.level}-${target}`.replace(/\s+/g, " ").trim();
}

function cloneCharacter(character: CharacterProfile): CharacterProfile {
  return {
    ...character,
    questsDone: [...(character.questsDone ?? [])],
    questLog: (character.questLog ?? []).map((q) => ({ ...q, objectives: q.objectives?.map((o) => ({ ...o })) })),
    professions: (character.professions ?? []).map((p) => ({ ...p })),
  };
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `guide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A small helper for the UI: the level band a quest belongs to. */
export function questBand(quest: Quest): string {
  if (quest.level < 10) return "1-9";
  if (quest.level < 20) return "10-19";
  if (quest.level < 30) return "20-29";
  if (quest.level < 40) return "30-39";
  if (quest.level < 50) return "40-49";
  return "50-60";
}

/** A stable, readable label for a profession list. */
export function professionLabel(dataset: Dataset, ids: number[]): string {
  if (!ids.length) return "No professions";
  return ids.map((id) => professionName(dataset, id)).join(", ");
}

/** Exported for the guide viewer's map: the location of a quest giver. */
export function questGiverPoint(quest: Quest): Location | null {
  return bestLocation(quest.start, { zone: quest.zone });
}
