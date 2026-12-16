import { GroundMountTerrain } from "./groundMountTerrain";
import { CLASS_TRAVEL_SPELLS, sanitizeClassTravel } from "./classTravel";
import type {
  CharacterProfile,
  ClassTravelSnapshot,
  Dataset,
  DatasetMeta,
  Dungeon,
  EntityRef,
  FactionInfo,
  FlightLink,
  FlightPoint,
  FlightTransport,
  Inn,
  GuideStep,
  Location,
  Quest,
  QuestObjective,
  Zone,
} from "./types";
import { applyCommonQuestOverrides } from "./foreverData";
import { TerrainRouter, terrainWorldPoint } from "./terrain";
import recordedTaxiItineraries from "./recordedTaxiItineraries.json";
import recordedTaxiTimes from "./recordedTaxiTimes.json";

const DATA_ROOT = `${import.meta.env.BASE_URL}data/forever`;

let dataRootOverride: string | null = null;

/**
 * The data path is relative to the page. A worker script lives under /assets, so a
 * relative fetch there would look in /assets/data; give the worker the absolute root.
 */
export function setDataRoot(root: string): void {
  dataRootOverride = root;
}

function dataRoot(): string {
  return dataRootOverride ?? DATA_ROOT;
}

function flightZones(points: FlightPoint[]): Map<number, FlightPoint[]> {
  const byZone = new Map<number, FlightPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zone) ?? [];
    list.push(point);
    byZone.set(point.zone, list);
  }
  return byZone;
}

function flightEdges(links: FlightLink[]): Dataset["flightEdges"] {
  const edges: Dataset["flightEdges"] = new Map();
  for (const [from, to, cost, rideMinutes, access] of links) {
    const list = edges.get(from) ?? [];
    list.push({ to, cost, rideMinutes, access });
    edges.set(from, list);
  }
  return edges;
}

function transportsByFrom(transports: FlightTransport[]): Map<number, FlightTransport[]> {
  const byFrom = new Map<number, FlightTransport[]>();
  for (const transport of transports) {
    const list = byFrom.get(transport.from) ?? [];
    list.push(transport);
    byFrom.set(transport.from, list);
  }
  return byFrom;
}

function innZones(inns: Inn[]): Map<number, Inn[]> {
  const byZone = new Map<number, Inn[]>();
  for (const inn of inns) {
    const list = byZone.get(inn.zone) ?? [];
    list.push(inn);
    byZone.set(inn.zone, list);
  }
  return byZone;
}

type CatalogProgress = (fraction: number, file: string) => void;

interface CatalogLoad {
  result?: Promise<Dataset>;
  listeners: Set<CatalogProgress>;
  fraction: number;
  file: string;
}

let cached: CatalogLoad = { listeners: new Set(), fraction: 0, file: "" };

async function readJson<T>(name: string): Promise<T> {
  const res = await fetch(`${dataRoot()}/${name}`);
  if (!res.ok) throw new Error(`Could not load ${name} (${res.status})`);
  return res.json() as Promise<T>;
}

async function loadGroundMountTerrain() {
  try {
    const response = await fetch(`${dataRoot()}/ground-mounts.bin`);
    if (response.ok) return new GroundMountTerrain(await response.arrayBuffer());
  } catch { /* The walking graph remains usable without the optional mask. */ }
}

async function loadWalkingTerrain(zones: Promise<Zone[]>): Promise<TerrainRouter | undefined> {
  try {
    const [response, areas, mounts] = await Promise.all([fetch(`${dataRoot()}/terrain.bin`), zones, loadGroundMountTerrain()]);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    await mounts?.verifyWalkGraph(bytes);
    return new TerrainRouter(bytes, new Map(areas.map(z => [z.id, z])), mounts);
  } catch (error) {
    console.warn("Could not load outdoor walking terrain", error);
    return undefined;
  }
}

export async function loadDataset(onProgress?: CatalogProgress): Promise<Dataset> {
  const load = cached;
  if (onProgress) {
    load.listeners.add(onProgress);
    if (load.file) onProgress(load.fraction, load.file);
  }
  const pending = load.result ??= (async () => {
    const report = (fraction: number, file: string) => {
      load.fraction = fraction;
      load.file = file;
      for (const listener of load.listeners) listener(fraction, file);
    };
    let total = 0, completed = 0;
    const track = <T>(file: string, request: Promise<T>) => {
      total++;
      return request.then(value => {
        completed++;
        if (completed < total) report(completed / total, file);
        return value;
      });
    };
    const fetchJson = <T>(file: string) => track(file, readJson<T>(file));
    const questsPromise = fetchJson<Quest[]>("quests.json");
    const zoneData = fetchJson<Zone[]>("zones.json");
    const [meta, zones, quests, dungeons, factions, repeatables, mobReputation, npcs, objects, items, maps, flight, inns, terrain] = await Promise.all([
      fetchJson<DatasetMeta>("meta.json"),
      zoneData,
      questsPromise,
      fetchJson<Dungeon[]>("dungeons.json"),
      fetchJson<import("./types").FactionInfo[]>("factions.json"),
      fetchJson<import("./types").RepeatableQuest[]>("repeatables.json"),
      fetchJson<import("./types").MobReputation[]>("mobReputation.json"),
      fetchJson<Record<string, import("./types").NpcRecord>>("npcs.json"),
      fetchJson<Record<string, import("./types").ObjectRecord>>("objects.json"),
      fetchJson<Record<string, import("./types").ItemRecord>>("items.json"),
      fetchJson<import("./types").MapInfo[]>("maps.json"),
      fetchJson<import("./types").FlightData>("flight.json"),
      fetchJson<import("./types").Inn[]>("inns.json"),
      track("terrain.bin", loadWalkingTerrain(zoneData)),
    ]);
    const throughFlights = new Map<number, number[][]>();
    for (const itinerary of recordedTaxiItineraries) {
      const origin = itinerary[0];
      const tickets = throughFlights.get(origin) ?? [];
      tickets.push(itinerary);
      throughFlights.set(origin, tickets);
    }
    const dataset: Dataset = {
      terrain,
      meta,
      zones,
      quests,
      dungeons,
      factions,
      repeatables,
      mobReputation,
      npcs,
      objects,
      items,
      maps,
      flightPoints: flight.points,
      flightLinks: flight.links,
      transitTracks: flight.tracks,
      zoneById: new Map(zones.map((z) => [z.id, z])),
      questById: new Map(quests.map((q) => [q.id, q])),
      dungeonById: new Map(dungeons.map((d) => [d.id, d])),
      factionById: new Map(factions.map((f) => [f.id, f])),
      flightById: new Map(flight.points.map((p) => [p.id, p])),
      flightByZone: flightZones(flight.points),
      flightEdges: flightEdges(flight.links),
      throughFlights,
      taxiRideSeconds: recordedTaxiTimes,
      flightTransports: transportsByFrom(flight.transports),
      inns,
      innByZone: innZones(inns),
      children: new Map(),
    };
    for (const quest of quests) {
      const prereqs = [...quest.preAll, ...quest.preAny, ...quest.inGroup];
      if (quest.availableAfterStarting) prereqs.push(quest.availableAfterStarting);
      for (const prereq of new Set(prereqs)) {
        const list = dataset.children.get(prereq) ?? [];
        list.push(quest.id);
        dataset.children.set(prereq, list);
      }
    }
    const result = applyCommonQuestOverrides(dataset);
    report(1, "done");
    return result;
  })();
  try {
    return await pending;
  } catch (error) {
    if (load === cached) clearDatasetCache();
    throw error;
  } finally {
    if (onProgress) load.listeners.delete(onProgress);
  }
}

export function clearDatasetCache(): void {
  cached = { listeners: new Set(), fraction: 0, file: "" };
}

export function zoneOf(dataset: Dataset, id: number | null | undefined): Zone | undefined {
  return id == null ? undefined : dataset.zoneById.get(id);
}

export function zoneName(dataset: Dataset, id: number | null | undefined): string {
  if (id == null || id === 0) return "Azeroth";
  return dataset.zoneById.get(id)?.name ?? "Unknown zone";
}

export function classInfo(dataset: Dataset, classId: number) {
  return dataset.meta.classes.find((c) => c.id === classId);
}

export function raceInfo(dataset: Dataset, raceId: number) {
  return dataset.meta.races.find((r) => r.id === raceId);
}

export function professionName(dataset: Dataset, id: number): string {
  return dataset.meta.professions.find((p) => p.id === id)?.name ?? `Profession ${id}`;
}

export function raceClassAllowed(dataset: Dataset, raceId: number, classId: number): boolean {
  return raceInfo(dataset, raceId)?.classes.includes(classId) ?? false;
}

/** The starting city/zone for a race, as a useful default. */
export function startZoneFor(dataset: Dataset, raceId: number): number | undefined {
  return dataset.meta.startZones[String(raceId)];
}

/** Native taxi stations the player can confirm as the endpoint of this flight. */
export function taxiLandingChoices(dataset: Dataset, race: number): FlightPoint[] {
  const faction = raceInfo(dataset, race)?.faction;
  if (faction !== "Horde" && faction !== "Alliance") return [];
  const mask = faction === "Horde" ? 2 : 1;
  const arrivals = new Set(dataset.flightLinks.filter(([from, to]) => from > 0 && to > 0).map(([, to]) => to));
  return dataset.flightPoints.filter(p => arrivals.has(p.id) && ((p.factionMask ?? 3) & mask) !== 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Outdoor percentages are meaningful only on the map with which they were reported. */
export function profileMapPosition(dataset: Dataset, profile: Partial<CharacterProfile>) {
  const name = typeof profile.zoneName === "string" ? profile.zoneName.trim().toLowerCase() : "";
  let zone = profile.zone;
  if (zone == null || !(dataset.zoneById.has(zone) || dungeonForArea(dataset, zone))) {
    zone = name ? dataset.zones.find(z => z.name.toLowerCase() === name)?.id : undefined;
  }
  const { x, y } = profile;
  const valid = !(profile.source === "addon" && profile.onTaxi === true) && typeof x === "number" && x >= 0 && x <= 100 && typeof y === "number" && y >= 0 && y <= 100 &&
    !(profile.source === "addon" && x === 0 && y === 0);
  if (valid && zone == null && profile.source === "manual" && profile.zone == null && !name && profile.race != null) {
    zone = startZoneFor(dataset, profile.race);
  }
  const door = profile.instanceExit == null ? {} : {
    instanceExit: observedInstanceDoor(dataset, profile) ? profile.instanceExit : undefined,
  };
  return valid && zone != null && dataset.zoneById.has(zone) ? { zone, x, y, ...door } :
    { zone, x: undefined, y: undefined, ...door };
}

/** A localized name can identify a wing. A recognized different place cannot name the recorded instance. */
export function profileZoneName(dataset: Dataset, profile: Partial<CharacterProfile>): string | undefined {
  const name = typeof profile.zoneName === "string" ? profile.zoneName : undefined;
  const instance = profile.zone != null && dataset.dungeonById.get(profile.zone);
  if (!name || !instance || !instance.exitDoors) return name;
  const normalized = name.trim().toLowerCase();
  const matches = (dungeon: Dungeon) => dungeon.name.toLowerCase() === normalized ||
    dungeon.aliases?.some(alias => alias.toLowerCase() === normalized);
  if (matches(instance)) return name;
  const elsewhere = dataset.dungeons.some(matches) || dataset.zones.some(z => z.name.toLowerCase() === normalized);
  return elsewhere ? instance.name : name;
}

/** A door observed in an older profile is useful only with its matching build, area and trigger. */
export function observedInstanceDoor(dataset: Dataset, profile: Partial<CharacterProfile>) {
  if (profile.source !== "addon" || profile.zone == null || !profile.instanceExit ||
      profile.x != null || profile.y != null || profileZoneName(dataset, profile) !== profile.zoneName) return undefined;
  const group = dataset.dungeonById.get(profile.zone)?.exitDoors;
  const { build, trigger } = profile.instanceExit;
  return group && group.build === build ? group.doors.find(door => door.id === trigger) : undefined;
}

/** Profile zone IDs and dungeon areas refer to the same area catalog. */
export function dungeonForArea(dataset: Dataset, area: number): Dungeon | undefined {
  return dataset.dungeonById.get(area) ?? dataset.dungeons.find(dungeon => dungeon.areas.includes(area));
}

type PartialPoint = { zone?: number | null; x?: number | null; y?: number | null; walkOnly?: boolean; departureSpell?: ClassTravelSnapshot };

export function located(point?: PartialPoint | null): point is Location {
  return point?.zone != null && point.x != null && point.y != null;
}

type SpawnTravel = (from: Location, to: Location) => number;
export function questStartLocation(quest: Quest, near?: PartialPoint | null, travel?: SpawnTravel): Location | null {
  return bestLocation(quest.start, near, travel);
}

export function questEndLocation(quest: Quest, near?: PartialPoint | null, travel?: SpawnTravel): Location | null {
  return bestLocation(quest.end, near, travel);
}

export function bestLocation(ref: EntityRef | null | undefined, near?: PartialPoint | null, travel?: SpawnTravel): Location | null {
  if (!ref) return null;
  if (ref.locations?.length) return chooseSpawn(ref.locations, near, travel);
  return located(ref) ? { zone: ref.zone, x: ref.x, y: ref.y } : null;
}

export function bestObjectiveLocation(objective: QuestObjective, near?: PartialPoint | null, travel?: SpawnTravel): Location | null {
  return chooseSpawn(objective.locations ?? [], near, travel);
}

function chooseSpawn(locations: Location[], near?: PartialPoint | null, travel?: SpawnTravel): Location | null {
  if (locations.length < 2 || near?.zone == null) return locations[0] ?? null;
  if (travel && located(near)) {
    let best = locations[0], minutes = Infinity;
    for (const point of locations) {
      const cost = travel(near, point);
      if (cost < minutes) { best = point; minutes = cost; }
    }
    return best;
  }
  const same = locations.filter(loc => loc.zone === near.zone);
  return same.length ? nearest(same, near) : locations[0];
}

export function nearest(locations: Location[], point: PartialPoint): Location {
  if (point.x == null || point.y == null) return locations[0];
  let best = locations[0], distance = Infinity;
  for (const loc of locations) {
    const d = (loc.x - point.x) ** 2 + (loc.y - point.y) ** 2;
    if (d < distance) { best = loc; distance = d; }
  }
  return best;
}

/** Distance in yards between two zone-relative points. Falls back to a rough scale. */
export function zoneDistance(dataset: Dataset, zoneId: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const zone = dataset.zoneById.get(zoneId);
  // Map x runs east/west (world Y); map y runs north/south (world X).
  const width = zone?.map ? Math.abs(zone.map.bounds.maxY - zone.map.bounds.minY) : 3000;
  const height = zone?.map ? Math.abs(zone.map.bounds.maxX - zone.map.bounds.minX) : 3000;
  const dx = ((a.x - b.x) / 100) * width;
  const dy = ((a.y - b.y) / 100) * height;
  return Math.sqrt(dx * dx + dy * dy);
}

export interface TravelEstimate {
  minutes: number;
  sameZone: boolean;
  zoneChanged: boolean;
  terrainYards?: number;
  usesGroundMount?: boolean;
  travelSpell?: ClassTravelSnapshot["spellId"];
}

/** A city-only snapshot can still rule out walking across a known terrain barrier. */
export function terrainWalkDistance(dataset: Dataset, from: PartialPoint | null, to: PartialPoint | null) {
  if (!dataset.terrain || !located(to)) return undefined;
  if (located(from)) return dataset.terrain.distance(from, to);
  if (from?.zone === 1657 && to.zone === 141) {
    // Darnassus is on the tree. Rut'theran is below it, but both appear in
    // the same planning region. The city center tests connectivity only.
    if (dataset.terrain.distance({ zone: 1657, x: 50, y: 50 }, to) === Infinity) return Infinity;
  }
  return undefined;
}

/** Apply the mount only to one continuous, certified stretch of the walking route.
 * One three-second mounting cast and a conservative 1.5 s dismount/interaction
 * allowance are paid per leg. Physical distances and reachability stay separate. */
export function terrainGroundTravel(dataset: Pick<Dataset, "groundMountBonus" | "terrain">, from: PartialPoint | null, to: PartialPoint | null,
  yards: number): Pick<TravelEstimate, "minutes" | "usesGroundMount" | "travelSpell"> {
  const bonus = dataset.groundMountBonus;
  const spell = from?.departureSpell;
  const foot = { minutes: yards / 420 };
  if ((!bonus && !spell) || to?.walkOnly || !Number.isFinite(yards) || !located(from) || !located(to)) return foot;
  const mountCost = 4.5 * 7;
  let mountSaving = 0;
  if (bonus && yards * bonus / (100 + bonus) > mountCost) {
    const stretch = Math.min(yards, dataset.terrain?.rideableYards?.(from, to) ?? 0);
    mountSaving = Math.max(0, stretch * bonus / (100 + bonus) - mountCost);
  }
  if (spell) {
    const { speedBonus, gcdMs } = CLASS_TRAVEL_SPELLS[spell.spellId];
    // This snapshot establishes one departure, before a fight, a swim or a
    // transfer can remove the aura or spend the mana needed to cast it.
    const stretch = Math.min(yards, dataset.terrain?.rideableYards?.(from, to, true) ?? 0);
    const travel = stretch / (7 * (1 + speedBonus / 100));
    const seconds = spell.active ? travel : Math.max(gcdMs / 1000, spell.castMs / 1000 + travel);
    const saved = stretch - seconds * 7;
    if (saved > mountSaving) return { minutes: (yards - saved) / 420, travelSpell: spell.spellId };
  }
  return mountSaving ? { minutes: (yards - mountSaving) / 420, usesGroundMount: true } : foot;
}

export function terrainTravelMinutes(dataset: Pick<Dataset, "groundMountBonus" | "terrain">, from: PartialPoint | null, to: PartialPoint | null, yards: number) {
  return terrainGroundTravel(dataset, from, to, yards).minutes;
}

export function characterDepartureSpell(dataset: Dataset, character: CharacterProfile): ClassTravelSnapshot | undefined {
  if (character.source !== "addon" || !character.classTravel || !located(character) || !dataset.zoneById.has(character.zone) ||
      dataset.terrain?.departureTravelBuild !== character.classTravel.build) return;
  return sanitizeClassTravel(character.classTravel, character.class, character.level);
}

export function characterMountBonus(dataset: Dataset, character: CharacterProfile): number {
  if (character.source !== "addon" || !character.usableMountSpells?.length) return 0;
  return dataset.terrain?.groundMountBonus?.(character.usableMountSpells, character.usableMountBuild) ?? 0;
}

/** Distance for two known positions in the same zone, including the fallback for missing terrain. */
export function sameZoneWalk(dataset: Dataset, from: Location, to: Location): number {
  return dataset.terrain?.distance(from, to) ?? zoneDistance(dataset, to.zone, from, to);
}

export function sameZoneGroundMinutes(dataset: Dataset, from: Location, to: Location): number {
  return terrainTravelMinutes(dataset, from, to, sameZoneWalk(dataset, from, to));
}

/** Either objective at a shared marker must be reachable when the player does it first. */
export function sameQuestCamp(dataset: Dataset, a: Location, b: Location): boolean {
  if (a.zone !== b.zone) return false;
  const yards = zoneDistance(dataset, a.zone, a, b);
  const height = a.z != null && b.z != null ? a.z - b.z : 0;
  if (Math.hypot(yards, height) > 120) return false;
  if (!dataset.terrain || (yards === 0 && a.z === b.z)) return true;
  return (dataset.terrain.distance(a, b) ?? yards) <= 120 && (dataset.terrain.distance(b, a) ?? yards) <= 120;
}

/** Straight-line fallback in a shared world coordinate system when the terrain is incomplete. */
export function worldDistance(dataset: Pick<Dataset, "zoneById">, from: Location, to: Location): number | undefined {
  const a = terrainWorldPoint(dataset.zoneById.get(from.zone), from);
  const b = terrainWorldPoint(dataset.zoneById.get(to.zone), to);
  return a && b && a.map === b.map ? Math.hypot(a.north - b.north, a.west - b.west) : undefined;
}

/** The fallback is used when an endpoint lacks coordinates or terrain coverage. */
export function travelEstimate(
  dataset: Dataset,
  from: PartialPoint | null,
  to: PartialPoint | null,
): TravelEstimate {
  if (!to?.zone) return { minutes: 5, sameZone: false, zoneChanged: false };
  if (!from?.zone) return { minutes: 6, sameZone: false, zoneChanged: true };
  const terrainYards = terrainWalkDistance(dataset, from, to);
  if (terrainYards !== undefined) {
    const sameZone = from.zone === to.zone;
    const ground = terrainGroundTravel(dataset, from, to, terrainYards);
    return { ...ground, minutes: ground.minutes + 0.3, sameZone, zoneChanged: !sameZone, terrainYards };
  }
  if (from.zone === to.zone && from.x != null && from.y != null && to.x != null && to.y != null) {
    const yards = zoneDistance(dataset, to.zone, { x: from.x, y: from.y }, { x: to.x, y: to.y });
    return { minutes: Math.max(0.3, yards / 7 / 60 + 0.3), sameZone: true, zoneChanged: false };
  }
  if (dataset.terrain && located(from) && located(to)) {
    const yards = worldDistance(dataset, from, to);
    if (yards !== undefined) return { minutes: yards / 420 + 0.3, sameZone: false, zoneChanged: true };
  }
  const a = dataset.zoneById.get(from.zone);
  const b = dataset.zoneById.get(to.zone);
  if (!a || !b) return { minutes: 8, sameZone: false, zoneChanged: true };
  const sameContinent = a.continent === b.continent;
  const distance = Math.hypot(a.centerX - b.centerX, a.centerY - b.centerY);
  const minutes = (sameContinent ? 8 : 22) + distance * 0.18 + 2;
  return { minutes, sameZone: false, zoneChanged: true };
}

/** Position of a step, for maps and travel estimates. */
export function stepPoint(step: GuideStep) {
  return { zone: step.zone, x: step.x, y: step.y };
}

export function characterPoint(character: CharacterProfile) {
  return { zone: character.zone, x: character.x, y: character.y };
}

export function clampLevel(level: number): number {
  return Math.max(1, Math.min(60, Math.round(level)));
}

export function routeTargetLevel(startLevel: number, requested = 60): number {
  return Math.min(60, Math.max(startLevel + 1, Number.isFinite(requested) ? requested : 60));
}

export function xpForLevel(meta: DatasetMeta, level: number): number {
  return meta.xpTable[clampLevel(level)] ?? 0;
}

export function remainingXpToCap(meta: DatasetMeta, level: number, xp: number): number {
  let remaining = -Math.max(0, xp || 0);
  for (let next = clampLevel(level); next < 60; next++) {
    const required = xpForLevel(meta, next);
    if (!(required > 0)) return Infinity;
    remaining += required;
  }
  return Math.max(0, remaining);
}

/** Classic quest-XP colour penalty, as a fraction of the listed reward. */
export function questXpFactor(characterLevel: number, questLevel: number): number {
  if (characterLevel >= 60) return 0;
  const diff = characterLevel - questLevel;
  if (diff <= 4) return 1;
  if (diff === 5) return 0.8;
  if (diff === 6) return 0.6;
  if (diff === 7) return 0.4;
  if (diff === 8) return 0.2;
  if (diff === 9) return 0.1;
  return 0.05;
}

export function grayMobLevel(level: number): number {
  if (level <= 5) return 0;
  if (level <= 39) return level - 5 - Math.floor(level / 10);
  return level - 1 - Math.floor(level / 5);
}

// VMaNGOS Formulas.h, GetZeroDifference and BaseGainLevelFactor.
const XP_LEVEL_BANDS = [[8, 5], [10, 6], [12, 7], [16, 8], [20, 9], [30, 11],
  [40, 12], [45, 13], [50, 14], [55, 15], [60, 16]];

export function mobXp(characterLevel: number, mobLevel: number): number {
  if (characterLevel >= 60 || mobLevel <= grayMobLevel(characterLevel)) return 0;
  const base = 5 * Math.max(1, characterLevel) + 45;
  const diff = mobLevel - characterLevel;
  if (diff >= 0) return Math.round(base * (1 + 0.05 * Math.min(diff, 4)));
  const band = XP_LEVEL_BANDS.find(([upTo]) => characterLevel < upTo)?.[1] ?? 17;
  return Math.round(base * (band + diff) / band);
}

export function isQuestInDungeon(dataset: Dataset, quest: Quest): Dungeon | undefined {
  for (const dungeon of dataset.dungeons) {
    if (dungeon.areas.includes(quest.area ?? -1)) return dungeon;
  }
  return undefined;
}

export function dungeonQuests(dataset: Dataset, dungeon: Dungeon): Quest[] {
  return dungeon.quests.map((id) => dataset.questById.get(id)).filter((q): q is Quest => Boolean(q));
}

/** Forever's PlayableRaceBit differs from the character race ID for the two Skyborne factions. */
export function raceMaskIncludes(mask: number, raceId: number): boolean {
  const bit = raceId === 95 ? 32 : raceId === 96 ? 33 : raceId - 1;
  return bit >= 0 && Math.floor(mask / 2 ** bit) % 2 === 1;
}

export function hasRace(quest: Quest, raceId: number): boolean {
  if (!quest.races) return true;
  return raceMaskIncludes(quest.races, raceId);
}

export function hasClass(quest: Quest, classId: number): boolean {
  if (!quest.classes) return true;
  return (quest.classes & (1 << (classId - 1))) !== 0;
}

/**
 * Whether this race can ever gain reputation with the faction. Enemy capitals sit at a
 * fixed Hated standing for the other side, so a Horde character can never work on
 * Stormwind or Ironforge and those are not worth offering.
 */
export function factionAvailable(faction: FactionInfo, raceId: number): boolean {
  if (!faction.races) return true;
  return raceMaskIncludes(faction.races, raceId);
}

export function isClassQuest(quest: Quest): boolean {
  return quest.classQuest === true || quest.classReqs.length > 0;
}

export function isProfessionQuest(quest: Quest): boolean {
  return quest.requiredSkill != null;
}

export function characterDungeonQuests(dataset: Dataset, dungeon: Dungeon, character: CharacterProfile): Quest[] {
  return dungeonQuests(dataset, dungeon).filter(q => hasRace(q, character.race) && hasClass(q, character.class));
}

/** Resolve old whole-instance selections and internal-area IDs against this catalog. */
export function dungeonSelection(dataset: Dataset, ids: number[]): number[] {
  return [...new Set(ids.flatMap(id => {
    const dungeon = dungeonForArea(dataset, id);
    if (dungeon?.wingIds?.some(wing => dataset.dungeonById.has(wing))) {
      return dungeon.wingIds.filter(wing => dataset.dungeonById.has(wing));
    }
    return dungeon?.id ?? id;
  }))];
}

export function availableDungeons(dataset: Dataset, character: CharacterProfile): Dungeon[] {
  return dataset.dungeons.filter(d => !d.wingIds && d.levelMin <= 60 &&
    (d.allowClear || characterDungeonQuests(dataset, d, character).length > 0));
}

/** Default to likely runs that still have level-appropriate content. */
export function defaultDungeons(dataset: Dataset, character: CharacterProfile): number[] {
  return availableDungeons(dataset, character)
    .filter(dungeon => character.level <= dungeon.levelMax)
    .map((dungeon) => dungeon.id);
}
