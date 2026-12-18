/** Core data types shared by the browser app, the desktop shell and the tests. */

export type Edition = "forever";



export interface RaceInfo {
  id: number;
  name: string;
  faction: "Alliance" | "Horde";
  startZone: number;
  classes: number[];
}

export interface ClassInfo {
  id: number;
  name: string;
  color: string;
}

export interface ProfessionInfo {
  id: number;
  name: string;
}

export interface Bounds {
  map: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MapInfo {
  id: number;
  name: string;
  file: string;
  kind: number;
  parent: number;
  area: number | null;
  width: number;
  height: number;
  bounds: Bounds;
  shape?: [number, number][][];
  highlight?: string | null;
}

export interface ZoneMap {
  file: string;
  width: number;
  height: number;
  bounds: Bounds;
  shape?: [number, number][][];
  parent: number;
  id: number;
}

export interface Zone {
  id: number;
  name: string;
  internal: string;
  continent: number;
  parent: number;
  levelMin: number;
  levelMax: number;
  quests: number;
  centerX: number;
  centerY: number;
  map: ZoneMap | null;
}

export interface Location {
  zone: number;
  /** An accompanying NPC must follow the player on foot to this objective. */
  walkOnly?: boolean;
  /** The source is inside this instance. The coordinates lead to its entrance. */
  instanceEntrance?: boolean;
  area?: number | null;
  x: number;
  y: number;
  /** Directions from an approach waypoint to this particular source inside. */
  instruction?: string;
  /** World elevation in yards when the source identifies the floor. */
  z?: number;
  count?: number;
  /** Attributable outdoor spawn slots near this NPC waypoint. Raw sighting counts can include patrol positions. */
  lootSpawns?: number;
  /** Ordinary physical slots in a matched Classic camp. One entry is rolled per slot, including repeated tickets. */
  sharedCamp?: { slots: number; seconds: number; entries: number[] };
  /** Other occupants at the same camp eligible for this particular item at an equal or better known yield. */
  sharedLootNpcs?: number[];
  /** Reachable single-use chests, capped by shared spawn pools, and their matched outdoor respawn timer. */
  chestRespawn?: { slots: number; seconds: number; pooled?: boolean };
  source?: string;
  sourceId?: number;
  /** Mean items per kill or gathering attempt when available. Stacks can exceed one. */
  chance?: number;
  /** Fraction of kills with a stack, and the range of pieces in a successful drop. */
  reportedChance?: number;
  dropQuantity?: [number, number];
  /** Direct loot observation without a measured yield. */
  observedLoot?: boolean;
  /** A reviewed quest, item tooltip, drop table or patch note identifies this source. */
  documentedLoot?: boolean;
  /** Unrated incidental object loot, unsuitable as a guaranteed quest pickup. */
  randomLoot?: boolean;
  /** Minimum fishing rank for this mapped water when verified. */
  fishingSkill?: number;
  /** Skinning rank required to harvest this camp's corpses. */
  skinningSkill?: number;
}

export interface EntityRef {
  type: "npc" | "object" | "item";
  id: number;
  name: string;
  zone: number | null;
  area?: number | null;
  x: number | null;
  y: number | null;
  locations: Location[];
  /** Directions from a mapped approach to the actual contact. */
  instruction?: string;
  /** Player-facing interaction for a direct hand-in at this object. */
  actionTitle?: string;
  /** Loot beside the dungeon giver that the next quest will require. */
  adjacentLoot?: { item: number; instruction: string };
  /** Encounter that creates an item starter's loot source inside its dungeon. */
  afterDungeonEncounter?: string;
  /** A documented interaction supplies the quest-starting item. */
  itemAction?: string;
  /** Show one of these carried items when asking the giver for the starter. */
  requiresAnyItem?: number[];
  /** The item is inside a locked chest. Its key holder is a separate encounter. */
  chestKey?: { item: number; pickRank: number; holder: number; locations: Location[] };
}

export type ObjectiveType =
  | "creature"
  | "item"
  | "object"
  | "trigger"
  | "talk"
  | "killcredit"
  | "spell"
  | "reputation";

export interface QuestObjective {
  /** Confirmed quest drops without a supported waypoint. */
  unmappedLootNpcs?: number[];
  i: number;
  type: ObjectiveType | string;
  target: number | null;
  name: string | null;
  amount: number;
  text: string | null;
  /** Instructions for objectives that transform a collected item. */
  instruction?: string;
  /** The quest text places this work inside this instance; there is no verified floor pin. */
  instanceArea?: number;
  /** The same item drops elsewhere for another version of this quest. */
  lootZone?: number;
  /** Exterior work required before the group's encounter inside the instance. */
  beforeDungeon?: boolean;
  /** Quest-specific action which produces the tracked item at these verified locations. */
  itemAction?: string;
  /** Drain Soul needs a target that is still non-trivial at the player's level. */
  requiresNonGrey?: boolean;
  /** Action wording for a specific conversation or object interaction. */
  actionTitle?: string;
  /** A documented Pick Lock alternative to collecting an exchange key. */
  pickLock?: { rank: number; action: string };
  /** The remaining source sequence cannot be simulated. Accept inventory or actual quest-log credit. */
  manualAction?: string;
  /** This action needs one of these tools in the bags. */
  actionItems?: number[];
  /** Personal loot becomes available after this quest is rewarded. Carried items can still be delivered. */
  lootAfterQuest?: number;
  consumesActionItem?: boolean;
  /** One of each item is consumed for every summoned opponent. */
  summonReagents?: number[];
  /** Rank needed to perform this objective in the quest's required profession. */
  requiredSkillValue?: number;
  /** Reusable quest item needed for this action. */
  requiredTool?: number;
  /** This objective's vendor serves the character under the quest's disguise. */
  disguisedVendor?: number;
  /** One of these items permits personal loot. Alternatives from trade can still pay the hand-in. */
  farmTool?: { items: number[]; equip?: boolean; providers?: [npc: number, ...qualifyingQuestIds: number[]][] };
  /** Verified place to collect a missing reusable tool before its first use. */
  toolPickup?: Location[];
  /** Lead one target here before fetching the next. */
  returnEachTo?: Location;
  /** A single supplied container can satisfy several item counters at once. */
  bagContainer?: number;
  /** Estimated minutes for the event, including following an escort to its destination. */
  eventMinutes?: number;
  /** Stay with the escort NPC until the quest log grants credit; there is no fixed map stop. */
  followNpc?: boolean;
  /** The NPC follows the player to this mapped finish while the quest is active. */
  leadFollower?: boolean;
  /** Highest verified level of a normal enemy in a required scripted encounter. */
  eventCombatLevel?: number;
  /** Players report group-level difficulty for the scripted encounter. */
  groupRecommended?: boolean;
  /** Quest that awards the required tool, exchange input, or objective item. */
  supplierQuest?: number;
  /** Repeatable offering that summons the target for this objective. */
  summonQuest?: number;
  /** Ingredient spent per unit received in a quest-specific exchange. */
  exchangeInput?: { id: number; perItem: number; action?: string; locations?: Location[]; instruction?: string; instanceArea?: number; resultBox?: number };
  /** Collect one of each before assembling the quest item or using its object. */
  assemblyParts?: number[];
  /** Verified quest-specific containers for the required items. */
  componentObjects?: number[];
  locations: Location[];
}

export type Standing = "neutral" | "friendly" | "honored" | "revered" | "exalted";
export type CurrentStanding = Standing | "hated" | "hostile" | "unfriendly";

export interface FactionInfo {
  id: number;
  name: string;
  /** Bitmask of playable races that can ever gain reputation with this faction. */
  races: number;
  /** Factions or specialisations that cannot be pursued together with this one. */
  exclusiveWith: number[];
}

export interface ReputationGoal {
  factionId: number;
  target: Standing;
}

export interface ReputationReward {
  faction: number;
  amount: number;
  /** Forever turn-ins confirm this positive award receives the Diplomat talent bonus. */
  diplomat?: true;
  /** Observed whole-point payout at rank five when fractional carry is unverified. */
  diplomatRank5Amount?: number;
  /** Absolute standing below which this recipient earns the hand-in award, checked before payment. */
  standingBelow?: number;
  /** Set when a shared quest's reward is explicitly restricted by character race. */
  races?: number;
}

/** Absolute points, measured from Neutral. Lower bounds are inclusive, upper bounds exclusive. */
export type ReputationGate = [faction: number, points: number | null];

export interface RepeatableQuest {
  id: number;
  name: string;
  minLevel: number;
  schedule: string;
  maxTurnInsPerReset: number | null;
  minRepGate?: ReputationGate;
  maxRepGate?: ReputationGate;
  preAll?: number[];
  preAny?: number[];
  /** Acquisition of at least one input is unverified; a ready log entry proves one delivery. */
  readyOnly?: boolean;
  /** Extra deliveries alongside the normal first quest. Require stock unless a farm is mapped. */
  carriedAlternative?: boolean;
  /** Repeat the full local pickup, outdoor work and hand-in after the initial quest. */
  questCircuit?: string;
  /** Previously handed-in Shen'dralar arcanum, repeatable with one newly carried unique book and its full kit. */
  libraryBook?: number;
  /** A repeatable with a mapped acquisition loop. Other materials must be on hand. */
  farm?: { item: number; ceiling: number; instruction: string; dungeonId?: number; cooldownSeconds?: number;
    pulls?: (Location & { sourceId: number; respawnSeconds?: number })[] };
  requiredItems: { id: number; name: string; amount: number }[];
  rewards: ReputationReward[];
  start: EntityRef | null;
  end: EntityRef | null;
}

export interface MobReputation {
  creatureId: number;
  name: string;
  minLevel: number | null;
  locations: Location[];
  /** Individual outdoor spawn positions. Older datasets have only zone summaries. */
  spawnPoints?: Location[];
  /** Estimated seconds between death and respawn. */
  respawnSeconds?: number;
  awards: (ReputationReward & {
    /** Classic rank, 0 Hated to 7 Exalted; tested before each award. */
    maxRank: number;
    /** Exact positive direct payout ceiling estimated from Classic evidence, in points from Neutral.
     * Dependent spillovers pay on each eligible kill, including the last partial direct payout. */
    classicStandingCap?: number;
    source?: "forever";
    side?: string;
    spillover?: { faction: number; rate: number; maxRank: number; fractional?: boolean; continuesAfterCap?: boolean }[];
    teamParent?: number;
  })[];
  outdoor: boolean;
}

export interface ReputationContribution {
  key: string;
  name: string;
  points: number;
}

export interface ReputationResult {
  factionId: number;
  name: string;
  earned: number;
  target: Standing;
  targetPoints: number;
  standing: CurrentStanding;
  reached: boolean;
  /** Opening standing and net payouts actually applied by this planner run. Older guides omit these fields. */
  startingPoints?: number;
  /** Opening standing plus proven pre-auction payouts, conservatively accounting for every loss. */
  auctionIndependentFloor?: number;
  sources?: ReputationContribution[];
}

export interface ClassRequirementLink {
  requirement: number;
  name?: string;
  classId?: number;
  minLevel?: number | null;
  spellId?: number | null;
}

export interface Quest {
  id: number;
  /** NPCs independently verified to offer this shared quest ID in different cities. */
  alternateOfferNpcs?: number[];
  name: string;
  level: number;
  minLevel: number;
  maxLevel: number | null;
  races: number;
  classes: number;
  zone: number;
  area: number | null;
  xp: number;
  flags: number;
  objectives: QuestObjective[];
  /** Upstream quest-log requirements without verified targets or standing thresholds. */
  unresolvedRequirements?: string[];
  /** Known content outside the leveling planner, e.g. a battleground win. */
  routeRestriction?: string;
  /** An interaction completed at its contact without entering the quest log. */
  instantTurnIn?: boolean;
  /** This hand-in releases the creature carrying the next quest's item. */
  summonsLootFor?: number;
  /** An observed exchange receipt cannot complete a later repeat. */
  repeatableExchange?: boolean;
  /** A recorded material exchange with a request-items page at this NPC. */
  requestItemsNpc?: number;
  /** The recipient leaves this instance after the hand-in. */
  dismissesDungeonContact?: boolean;
  /** Later objectives depend on earlier conversations or interactions in the log. */
  orderedObjectives?: boolean;
  /** Entrance to the wing containing this quest's encounter. */
  dungeonPortal?: Location;
  start: EntityRef | null;
  end: EntityRef | null;
  preAll: number[];
  preAny: number[];
  /** How many distinct preAny turn-ins unlock this quest. Defaults to one. */
  preCount?: number;
  exclusive: number[];
  /** Rewarding this later quest closes the offer. Some introductions also close on pickup via exclusive. */
  unavailableAfter?: number;
  /** This quest opens once the player starts the prerequisite and remains available after its turn-in. */
  availableAfterStarting?: number;
  /** This helper quest is available while its parent is in the quest log. */
  activeParent?: number;
  /** This quest must be in the log when accepting the child. */
  pickupWhileActive?: number;
  /** Pick one of these mutually exclusive paths while the parent is still active. */
  pickupChoice?: number[];
  /** Ordered interactions that make the turn-in contact appear, even when the log says ready. */
  turnInHelpers?: number[];
  /** This temporary contact offers the quest at the parent's turn-in. */
  offeredAtTurnIn?: number;
  inGroup: number[];
  breadcrumb: number[];
  classReqs: ClassRequirementLink[];
  /** Class-restricted journal category, even when no spell unlock was cataloged. */
  classQuest?: boolean;
  requiredSkill: number | null;
  requiredSkillValue: number | null;
  requiredSpell: number | null;
  /** Honored discount faction for racial riding trainers; Alliance then Horde for a shared trainer. */
  ridingTrainerFactions?: number[];
  unavailableSpells?: number[];
  excludedArtisanSkills?: number[];
  unavailableWhileActive?: number;
  /** Availability depends on a realm or encounter condition outside the character snapshot. */
  liveOffer?: string;
  /** Turn-in contact is only present under a world or instance condition outside the saved profile. */
  liveTurnIn?: string;
  timeLimit: number | null;
  rewardSpell: number | null;
  rewardMoney: number;
  rewardItems: { id: number; count: number; choice: boolean }[];
  rewardCurrencies?: { id: number; name: string; count: number }[];
  /** A verified single item placed in the bags when the giver offers this quest. */
  itemOnAccept?: number;
  /** A supplied courier item that the recipient takes on turn-in. */
  requiredParcel?: number;
  /** Guaranteed contents of a quest-given bundle needed by several hand-ins. */
  suppliedBundle?: { id: number; contents: { id: number; count: number }[] } | { id: number; item: number; count: number };
  /** This vendor unlocks after acceptance. The reusable tools are bought before entering the dungeon. */
  dungeonVendorKit?: { vendor: number; items: number[] };
  sourceItem: number | null;
  /** Consume the tool at this location to encounter the source of the quest starter. */
  starterEncounter?: {
    toolItem: number;
    npc: number;
    adds: { id: number; count: number }[];
    location: Location;
    instruction: string;
  };
  /** Additional items that start the same quest, including alternatives to a giver. */
  alternateStarterItems?: number[];
  /** Repeatable recovery quest that replaces the item used to start this other quest. */
  replacesStarterFor?: number;
  /** A specific Craftsman's Writ required with the merchandise at turn-in. */
  requiredWrit?: number;
  /** Carried or worn item needed to talk to the giver and recipient. */
  requiredContactItem?: number;
  /** Lord Banehollow's chain requires the timed Shadowy Potion in Shadow Hold. */
  jaedenarDisguise?: boolean;
  objectivesText: string | null;
  reputationRewards: ReputationReward[];
  minRepGate?: ReputationGate;
  maxRepGate?: ReputationGate;
  /** Reputation objectives that must be satisfied before turn-in. */
  repObjectives?: ReputationGate[];
  /** The log has separate boss counters for multiple selectable wings. */
  wingEncounters?: boolean;
}

export interface Dungeon {
  id: number;
  name: string;
  /** Client map type: 1 for a normal dungeon, 2 for a raid. Older data may omit it. */
  instanceType?: 1 | 2;
  /** A physical map retained for imported positions and older guide selections. */
  wingIds?: number[];
  /** A required visit can be routed even without eligible quests. */
  allowClear?: boolean;
  /** A profile inside this instance does not establish a single outdoor exit pin. */
  multipleExitPoints?: boolean;
  exitDoors?: { build: number; world: number; doors: {
    id: number; trigger: [number, number, number]; entry: [number, number, number]; landing: Pick<Location, "zone" | "x" | "y" | "z">;
  }[] };
  aliases?: string[];
  areas: number[];
  levelMin: number;
  levelMax: number;
  quests: number[];
  entrance: { zone: number | null; x: number | null; y: number | null };
  map: MapInfo | null;
}

export interface NpcRecord {
  id: number;
  name: string;
  subname: string | null;
  level: number | null;
  /** Upper end of the spawn range, when supplied by the NPC catalog. */
  maxLevel?: number | null;
  rank: number | null;
  /** Reference respawn interval in seconds, when known for a loot source. */
  respawnSeconds?: number;
  /** Its outdoor spawn is controlled by a world event. */
  eventControlledRespawn?: boolean;
  /** Seen during a scripted summon, with no independently placed ordinary spawn. */
  requiresSummon?: boolean;
  zone: number | null;
  friendly: string | null;
  /** Same-team city faction and playable race mask with forced peace. */
  forcedPeace?: [faction: number, races: number];
  /** Faction and playable races unable to attack this ordinary farm. Zero denotes a fixed reaction. */
  ambientPeace?: [faction: number, races: number];
  /** Tracked reputation that determines this NPC's reaction. Neutral intermediaries may have none. */
  reputationFaction?: number;
  locations: Location[];
}

export interface ObjectRecord {
  id: number;
  name: string;
  zone: number | null;
  /** This container is placed by a quest, an encounter, or a timed event. */
  requiresActivation?: boolean;
  gathering?: [profession: number, requiredSkill: number];
  locations: Location[];
}

export interface ItemSource {
  type: string;
  id: number;
  /** Expected pieces per attempt, including any estimated stack size. */
  chance: number;
  observedLoot?: boolean;
  documentedLoot?: boolean;
  /** Published drop fraction. For quest items it can include ineligible kills. */
  reportedChance?: number;
  /** Observed range per successful drop for unrestricted items. */
  dropQuantity?: [number, number];
  randomLoot?: boolean;
  skinningSkill?: number;
  /** Maximum vendor stock when the catalog records a limited supply. */
  maxCount?: number;
  locations?: Location[];
}

export interface ItemRecord {
  id: number;
  name: string;
  itemLevel: number | null;
  requiredLevel: number | null;
  /** The item is made by a profession, so it may need the auction house. */
  crafted?: boolean;
  /** The Forever tooltip marks this potential recipe output as pickup- or quest-bound. */
  auctionRestricted?: boolean;
  /** Units received for one vendor purchase, independent of bag stack size. */
  vendorPackSize?: number;
  /** Standard price in copper for one whole purchase lot, before personal discounts. */
  vendorLotCopper?: number;
  /** Merchant IDs whose ordinary payment method and full base price were corroborated. */
  vendorCopperSellers?: number[];
  /** Exact ordinary lot prices by merchant ID and client standing index. */
  vendorStandingLots?: Record<number, Record<number, number>>;
  vendorRequirements?: { faction: number; points: number; merchantsFavor?: number };
  /** This item is restricted to specific object templates or individual chest placements. */
  objectLootScope?: "source" | "spawn";
  sources: ItemSource[];
}

export interface ClassRequirement {
  id: number;
  classId: number;
  name: string;
  spellId: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  byDefault: boolean;
  quests: number[];
}

export interface DatasetMeta {
  /** Build 71139 stack limits for items that use ordinary bags exclusively. */
  generalBagStacks?: Record<number, number>;
  /** One-time quests whose turn-ins permanently close an introductory offer. */
  permanentBreadcrumbTargets?: number[];
  /** Direct Forever breadcrumb field, keyed by introduction. Inferred series links are omitted. */
  recordedBreadcrumbTargets?: Record<number, number>;
  /** Same-name quests confirmed one-time by the source offer and reset flags. */
  oneTimeSharedTitleIds?: number[];
  reputationBases?: Record<string, { races: number; classes: number; points: number }[]>;
  edition: Edition;
  editionName: string;
  builtAt: string;
  dataVersion: string;
  source: string;
  xpTable: number[];
  races: RaceInfo[];
  classes: ClassInfo[];
  professions: ProfessionInfo[];
  startZones: Record<string, number>;
  classRequirements: ClassRequirement[];
  continents: { id: number; name: string; file: string; width: number; height: number; bounds: Bounds }[];
  worldMap: { id: number; name: string; file: string; width: number; height: number; bounds: Bounds } | null;
  counts: Record<string, number>;
}

export interface Inn {
  id: number;
  name: string;
  zone: number;
  x: number;
  y: number;
  z?: number;
  /** Innkeeper friendliness from the NPC database: A, H, AH, or unknown. */
  friendly?: string | null;
}

export interface FlightPoint {
  id: number;
  name: string;
  /** Exclusively spell/gossip departures or their landing sites. */
  scriptedStop?: boolean;
  /** Client taxi flags: Alliance 1, Horde 2, shared 3. */
  factionMask?: number;
  /** Zone whose map the point stands on. */
  zone: number;
  x: number;
  y: number;
  z?: number;
}

export type FlightAccess = "native" | "druid";
export type FlightLink = [from: number, to: number, cost: number, rideMinutes?: number | null, access?: FlightAccess];

/** Only nodes actually observed at a flight master. Missing IDs are unobserved. */
export interface FlightKnowledge {
  known: number[];
  unavailable: number[];
  /** Known destinations the client did not offer from a particular master. */
  unavailableFrom?: [number, number][];
  /** Scripted routes actually offered on this character's native taxi menu. */
  availableFrom?: [number, number][];
}

/** A direct fare read from this character's native flight-master window. */
export interface TaxiMenu {
  build: number;
  playerGuid: string;
  from: number;
  master: number;
  standing: number;
  flierRank: number;
  fares: [destination: number, copper: number][];
}

export interface PassengerSnapshot {
  realm: string;
  playerGuid: string;
  build: number;
  /** Server epoch at the last world, group or shard transition. */
  since: number;
  routes: [service: number, phase: number, observedAt: number][];
}

export interface PassengerTimetable {
  route: number;
  cycleSeconds: number;
  arrivalOffsetSeconds: number;
  dwellSeconds: number;
}

/** Absolute server seconds. The caller matches the phase to the character's
 * current realm, build and layer before supplying it to the network. */
export interface PassengerPhase {
  cycleStartSeconds: number;
  validFromSeconds: number;
  validUntilSeconds: number;
}

export type FlightTransport = {
  from: number;
  to: number;
  minutes: number;
  kind: "boat" | "zeppelin" | "skycutter" | "tram" | "portal" | "lift";
  timetable?: PassengerTimetable;
} | { from: number; to: number; kind: "walk" };

export interface FlightData {
  points: FlightPoint[];
  links: FlightLink[];
  transports: FlightTransport[];
  /** Directed ticket edges keyed by departure/arrival station IDs. */
  tracks?: Record<string, [map: number, north: number, west: number, yards: number][]>;
}

export interface Dataset {
  /** Outdoor walking distances in yards. Infinity means no mapped walking connection. */
  terrain?: Pick<import("./terrain").TerrainRouter, "distance" | "path"> &
    Partial<Pick<import("./terrain").TerrainRouter, "groundMountBonus" | "rideableYards" | "departureTravelBuild" | "replayPath">>;
  groundMountBonus?: number;
  /** Request-specific combat rule. The shared catalog retains every loot source. */
  avoidRareSpawns?: boolean;
  meta: DatasetMeta;
  zones: Zone[];
  quests: Quest[];
  dungeons: Dungeon[];
  repeatables: RepeatableQuest[];
  mobReputation: MobReputation[];
  npcs: Record<string, NpcRecord>;
  objects: Record<string, ObjectRecord>;
  items: Record<string, ItemRecord>;
  factions: FactionInfo[];
  maps: MapInfo[];
  flightPoints: FlightPoint[];
  flightLinks: FlightLink[];
  transitTracks?: FlightData["tracks"];
  inns: Inn[];
  zoneById: Map<number, Zone>;
  factionById: Map<number, FactionInfo>;
  questById: Map<number, Quest>;
  dungeonById: Map<number, Dungeon>;
  flightById: Map<number, FlightPoint>;
  flightByZone: Map<number, FlightPoint[]>;
  druidFlights?: boolean;
  /** Native single-ticket itineraries grouped by departure, including both endpoints. */
  throughFlights?: Map<number, number[][]>;
  /** Normal-speed seconds for a complete ticket, keyed by its ordered station IDs. */
  taxiRideSeconds?: Readonly<Record<string, number>>;
  flightEdges: Map<number, { to: number; cost: number; rideMinutes?: number | null; access?: FlightAccess }[]>;
  flightTransports: Map<number, FlightTransport[]>;
  passengerPhases?: ReadonlyMap<number, PassengerPhase>;
  innByZone: Map<number, Inn[]>;
  children: Map<number, number[]>;
}

export interface QuestLogEntry {
  title: string;
  questId?: number;
  /** An early addon guessed this ID by title, and the native log slot describes a different stage. */
  reportedQuestId?: number;
  /** The client reports that this attempt failed and must be restarted. */
  failed?: boolean;
  /** Seconds remaining when the addon captured this timed quest. */
  timeLeftSeconds?: number;
  /** This capture matched the countdown to this quest ID or its native log slot. */
  timeLeftVerified?: boolean;
  /** The client reports that this carried quest can be handed in. */
  readyForTurnIn?: boolean;
  objectives?: { text: string; done: boolean }[];
}

export interface ProfessionState {
  id: number;
  name: string;
  skill: number;
  max: number;
  /** Active gear, aura and racial modifier reported at sync. Skill stays the trained rank. */
  bonus?: number;
}

export interface ReputationState {
  id: number;
  name: string;
  /** 1 Hated … 8 Exalted, as the client numbers it. */
  standing: number;
  /** Absolute reputation points, on the same scale as the client's min and max thresholds. */
  value: number;
  min: number;
  max: number;
  atWar?: boolean;
}

/** A current personal outdoor movement effect, or one cast the player can afford at capture. */
export interface ClassTravelSnapshot {
  build: number;
  spellId: 783 | 2645 | 5118;
  level: number;
  active: boolean;
  canActivate: boolean;
  mana: number;
  manaCost: number;
  castMs: number;
}

export interface EquippedItem {
  /** WoW inventory slot, 1 through 19. Two slots can hold the same item ID. */
  slot: number;
  id: number;
  name?: string;
  quality?: number;
  icon?: number;
  sellCopper?: number;
  lines?: { text: string; right?: string; tone?: "effect" }[];
}

export type CharacterAttributes = Partial<Record<"health" | "armor" | "strength" | "agility" | "stamina" | "intellect" | "spirit", number>>;

export interface CharacterProfile {
  /** Recent intervals between consecutive credited solo kills on the same outdoor step. */
  farmSamples?: { npcId: number; level: number; ms: number }[];
  name: string;
  /** Quantities in carried bags. Absent on older or unavailable snapshots. */
  bagItems?: Record<number, number>;
  /** The two worn trinket slots are independent of the consumable bag inventory. */
  equippedTrinkets?: number[];
  /** IDs in worn equipment slots, kept separate from carried stacks. */
  equippedGear?: number[];
  /** Presentation only. Missing on older snapshots, empty when no items were worn. */
  equipment?: EquippedItem[];
  attributes?: CharacterAttributes;
  /** Free general-purpose slots across the backpack and equipped bags. */
  bagFreeSlots?: number;
  /** Known stack limits by carried item ID. */
  bagStackSizes?: Record<number, number>;
  /** Occupied slots for carried items split across more stacks than their total requires. */
  bagSplitStacks?: Record<number, number>;
  realm?: string;
  /** Client player GUID, if available on the export. */
  playerGuid?: string;
  race: number;
  class: number;
  level: number;
  xp: number;
  xpMax?: number;
  rested?: number;
  /** The addon observed the player aboard a taxi when it captured this profile. */
  onTaxi?: true;
  zone?: number;
  zoneName?: string;
  x?: number;
  y?: number;
  /** City served by the platform observed inside the Deeprun Tram (area 2257). */
  tramPlatform?: 1537 | 1519;
  /** Native trigger observed on its own floor inside this dungeon on the matching client build. */
  instanceExit?: { trigger: number; build: number };
  /** The inn the player's hearthstone is currently bound to, as the client reports it. */
  hearth?: string;
  /** Seconds remaining on the carried hearthstone at the time of the addon snapshot. */
  hearthCooldownSeconds?: number;
  /** Carried money in copper when the profile was recorded. */
  moneyCopper?: number;
  merchantsFavor?: number;
  /** Effective rank observed in the committed Forever Legacy tree. */
  diplomatRank?: number;
  frequentFlierRank?: 0 | 1;
  flightPoints?: FlightKnowledge;
  taxiMenu?: TaxiMenu;
  passengerSnapshot?: PassengerSnapshot;
  /** Collected mount spells the game confirmed usable by this character at export. */
  usableMountSpells?: number[];
  /** Client build that confirmed mount eligibility. */
  usableMountBuild?: number;
  classTravel?: ClassTravelSnapshot;
  /** Confirmed learned spells used by quest eligibility checks. */
  knownSpells?: number[];
  /** Spell IDs queried successfully, including spells the character does not know. */
  checkedSpells?: number[];
  questsDone: number[];
  /** Legacy history names with several possible quest IDs. None proves a turn-in. */
  ambiguousCompletedQuestIds?: number[];
  questLog: QuestLogEntry[];
  professions: ProfessionState[];
  reputations?: ReputationState[];
  source: "manual" | "addon";
  updatedAt?: string;
}

export interface PlanPreferences {
  /** Maximum number of outdoor quests grouped by overlapping objectives. */
  questBatchSize?: number;
  /** Free quest-log slots to leave after accepting work for a later level. */
  advancePickupReserve?: number;
  routineClassTraining?: boolean;
  professionTargets?: { id: number; target: number }[];
  targetLevel: number;
  professions: number[];
  preferredZones: number[];
  excludedZones: number[];
  dungeons: number[];
  mandatoryDungeons: number[];
  reputationGoals: ReputationGoal[];
  includeClassQuests: boolean;
  /** Allow quests to rely on finding a rare or rare elite spawn. Older guides default to off. */
  includeRareQuests?: boolean;
  /** Assume a group is available for outdoor combat. Older guides default to solo. */
  allowGroupQuests?: boolean;
}

/** A chosen point on an outdoor or city map, independent of the addon snapshot. */
export type StartPosition = Pick<Location, "zone" | "x" | "y">;

export interface PlanRequest {
  name?: string;
  startPosition?: StartPosition;
  /** A destination explicitly selected for an in-flight snapshot. */
  startingFlightPoint?: number;
  character: CharacterProfile;
  preferences: PlanPreferences;
}

export const STEP_KINDS = [
  "travel", "fly", "transport", "hearth", "accept", "kill", "collect", "use",
  "explore", "talk", "turnin", "dungeon", "train", "profession", "reputation", "note",
] as const;
export type StepKind = typeof STEP_KINDS[number];

export interface JourneyOrigin {
  zone?: number | null;
  x?: number | null;
  y?: number | null;
  z?: number;
  estimated?: boolean;
  departureSpell?: CharacterProfile["classTravel"];
  openingTaxi?: true;
}

export interface BundleItem { id: number; count: number; result?: number }

export interface GuideStep {
  professionProgress?: { id: number; skill?: number; cap?: number };
  id: string;
  personalNote?: string;
  trainerLesson?: { trainerId: number; spellId: number };
  vendorPurchase?: { npcId: number; itemId: number; bagTarget: number };
  kind: StepKind;
  title: string;
  detail?: string;
  zone: number;
  zoneName: string;
  x?: number;
  y?: number;
  z?: number;
  questId?: number;
  questName?: string;
  /** NPC to interact with for this step, when the guide knows one. */
  npcId?: number;
  npcName?: string;
  /** Number of this NPC to kill for a reputation grind. */
  killTarget?: number;
  /** Individual kill quotas for a mixed reputation camp. */
  killTargets?: { npcId: number; npcName: string; count: number }[];
  /** Interchangeable local mobs for this farm's standing and level, with planned targets first. */
  killGroups?: { repPerKill: number; npcIds: number[] }[];
  /** Primary reputation and on-site time of this farm, for comparing leveling alternatives. */
  reputationFarm?: { faction: number; gain: number; seconds: number };
  /** Number of quest hand-ins represented by a single delivery card. */
  deliveryCount?: number;
  /** Copper awarded or charged per hand-in when the route was generated. */
  handInCopper?: number;
  /** Exported camp spawn positions, related factions and local alternative estimate. */
  farmInfo?: string;
  /** Absolute standing that completes this farm step in game. */
  reputationTarget?: { faction: number; name: string; points: number };
  /** For an item-started quest: the item that begins the quest. */
  sourceItem?: number;
  objectiveIndex?: number;
  /** Every quest-log objective worked at a shared stop, using one-based log indices. */
  objectiveRefs?: { questId: number; index: number; name?: string }[];
  /** For a dungeon card: which dungeon was run. */
  dungeonId?: number;
  /** Steps of one batched quest group stay together; the addon ignores this. */
  group?: string;
  /** Walking time included before this action when no travel card was needed. */
  travelMinutes?: number;
  /** This approach was priced with a confirmed outdoor riding stretch. */
  rideApproach?: boolean;
  /** Class movement spell used on the opening outdoor approach. */
  travelSpell?: ClassTravelSnapshot["spellId"];
  /** A quest follower must accompany the player for this walk. */
  walkOnly?: boolean;
  /** Starting position of the walk to this action or boarding point. */
  walkFrom?: Location;
  /** Original travel state when a map pin cannot capture the departure (e.g. zone only). */
  journeyOrigin?: JourneyOrigin;
  /** Verified approach and onward walks packed in outdoor map coordinates for the addon. */
  walkPath?: string;
  arrivalPath?: string;
  /** Where a flight/transport leg lands. Its map pin still marks the boarding point. */
  arrival?: Location & { mapID?: number };
  /** Final stop (including the walk from the last landing) on a journey's last card. */
  journeyDestination?: Location;
  /** Portion of this journey's elapsed time spent traveling onward from its final station. */
  landingWalkMinutes?: number;
  /** Inputs for recalculating departure when an earlier guide action moves the dock arrival. */
  passengerTiming?: { service: number; departureOffsetSeconds: number; cycleSeconds: number; approachMinutes: number; waitMinutes: number };
  /** Neither the outdoor terrain nor the available transit network connects this leg. */
  manualTransfer?: boolean;
  /** Base fare unless the player's native opening menu supplied the complete ticket price. */
  fareCopper?: number;
  /** Reserved for a through flight when the native itinerary and exact fare are unknown. */
  fareCeilingCopper?: number;
  observedFare?: true;
  /** Personal payment retained when an addon guide is imported without its full route data. */
  routePaymentCopper?: number;
  /** Destination of a flight, or the master to visit on a discovery step. */
  flightTo?: number;
  /** Per-quest rewards for a dungeon run, so the addon can list them. */
  questRewards?: { id: number; name: string; xp: number; money: number }[];
  xp?: number;
  /** Elapsed route minutes at completion. */
  time?: number;
  level?: number;
  /** Lowest player level at which the planned fight or set of fights is feasible. */
  minCombatLevel?: number;
  /** A purchase or component collection completes at this carried quantity. */
  shoppingItem?: { id: number; bagTarget: number; quantity?: number; perObjectiveCredit?: number; bundleItems?: BundleItem[] };
  /** Purchase depends on a live auction listing with an unknown price. */
  auctionPurchase?: true;
  /** Copper paid at the trainer for an Apprentice Riding objective. */
  ridingFee?: number;
  /** The observed ordinary rank used for this purchase, when discounted. */
  vendorStanding?: number;
  /** Copper reserved for the entire purchase at the selected merchant. */
  vendorCopper?: number;
  optional?: boolean;
  done?: boolean;
}

export interface ZoneSummary {
  id: number;
  name: string;
  levelMin: number;
  levelMax: number;
  steps: number;
  xp: number;
  firstStep: string;
}

export interface LevelPoint {
  level: number;
  minutes: number;
  xp: number;
}

export interface GuideSummary {
  startLevel: number;
  targetLevel: number;
  reachedLevel: number;
  totalXp: number;
  questCount: number;
  stepCount: number;
  estimatedMinutes: number;
  zones: ZoneSummary[];
  xpBreakdown: {
    quests: number;
    mobs: number;
    dungeons: number;
    exploration: number;
  };
  levelCurve: LevelPoint[];
  dungeons: number;
  professions: number[];
  classQuests: number;
  reputations: ReputationResult[];
}

/** One committed leveling decision. Step numbers locate its cards before travel finalization. */
export interface RouteReplayAction {
  key: string;
  first: number;
  last: number;
  questIds: number[];
}

export interface RouteReplayRecipe {
  version: 1;
  dataVersion: string;
  dataBuiltAt: string;
  terrain: boolean;
  evaluatedAt: number;
  startingFlightPoint?: number;
  preferences: PlanPreferences;
  exactDungeonStops: boolean;
  compareZoneVisits?: boolean;
  /** Reproduce earlier guides with their original pickup order when absent. */
  earlyQuestPickups?: true;
  /** Older guides used five quests per outdoor batch and reserved five log slots. */
  questBatchSize?: number;
  reputationSeed?: number;
  preserveDeficits?: [number, number][];
  lockQuestOrder?: true;
  actions: RouteReplayAction[];
}

export interface Guide {
  /** Seed this independent copy with its saved position on its first in-game import. */
  editedCopy?: true;
  editedFromId?: string;
  format: "questrelay";
  /** Older addon strings held playable steps but omitted the original planning options. */
  generationOptionsUnavailable?: true;
  version: 1;
  id: string;
  /** Regenerating an existing library entry starts a new in-game itinerary. */
  routeRevision?: string;
  /** Latest start in Unix milliseconds to make a carried quest deadline or an observed sailing. */
  timedStartBy?: number;
  timedStartReason?: "sailing";
  name: string;
  createdAt: string;
  edition: Edition;
  character: CharacterProfile;
  /** If present, the player is assumed to be here before the first step. */
  startPosition?: StartPosition;
  preferences: PlanPreferences;
  /** Search controls chosen when this revision was generated. */
  generationSettings?: { workers: number; budgetMs: number; startingFlightPoint?: number };
  replayRecipe?: RouteReplayRecipe;
  steps: GuideStep[];
  summary: GuideSummary;
}

export interface GuideProgress {
  guideId: string;
  /** Character who played these imported steps when different from the planned character. */
  playedBy?: { name: string; realm?: string; level?: number; xp?: number };
  completed: string[];
  currentStepId: string | null;
  level: number;
  xp: number;
  source: "manual" | "addon";
  updatedAt: string;
  /** Capture time of the last applied addon export. Older exports can omit it. */
  profileCapturedAt?: string | null;
}

export interface AppSettings {
  wowDir: string;
  addonInstalled: boolean;
  addonVersion: string | null;
  onboardingDone: boolean;
  setupTargetLevel?: number;
  theme: "midnight" | "slate" | "parchment";
  compactSidebar: boolean;
}

export interface AddonStatus {
  found: boolean;
  wowDir: string | null;
  client: string | null;
  addonInstalled: boolean;
  dataWrittenAt: string | null;
  profileFound: boolean;
  profilePath: string | null;
  message: string;
}

export interface PlanProgress {
  phase: "index" | "filter" | "route" | "finish" | "done";
  progress: number;
  message: string;
  questsScanned: number;
  candidates: number;
  steps: number;
  level: number;
  minutes: number;
  partialSteps?: GuideStep[];
}
