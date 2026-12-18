import { grayMobLevel, raceInfo, raceMaskIncludes, zoneDistance } from "./data";
import { canShopForQuestItem, ENGINEERING_SUMMONS } from "./foreverData";
import { CLASSIC_RANK_START } from "./reputationSources";
import { canGather } from "./professions";
import { sharedCampAt } from "./lootTiming";
import type { CharacterProfile, Dataset, Dungeon, ItemRecord, ItemSource, Location, NpcRecord, ProfessionState, Quest, QuestObjective, ReputationState } from "./types";

type LootCharacter = Pick<CharacterProfile, "class" | "knownSpells" | "checkedSpells" | "merchantsFavor">;

export function vendorPurchaseUnits(item: ItemRecord | undefined, needed: number): number {
  const pack = item?.vendorPackSize ?? 1;
  return Math.ceil(needed / pack) * pack;
}

/** Only a known character standing can be advanced to an observed merchant price. */
export function vendorPurchaseStanding(item: ItemRecord | undefined, npc: number, faction: number | undefined,
  profile: CharacterProfile, standings: ReadonlyMap<number, number>): number | undefined {
  const quotes = item?.vendorStandingLots?.[npc];
  if (!quotes || faction == null || !profile.reputations?.some(r => r.id === faction)) return;
  const points = standings.get(faction);
  if (points == null) return;
  const rank = CLASSIC_RANK_START.filter(start => points >= start).length;
  return quotes[rank] != null ? rank : undefined;
}

export function vendorPurchaseCopper(item: ItemRecord | undefined, needed: number, npc?: number, standing?: number): number | undefined {
  if (item?.vendorLotCopper == null || (item.vendorCopperSellers && (npc == null || !item.vendorCopperSellers.includes(npc)))) return undefined;
  const lotCopper = npc != null && standing != null ? item.vendorStandingLots?.[npc]?.[standing] : undefined;
  return Math.ceil(needed / (item.vendorPackSize ?? 1)) * (lotCopper ?? item.vendorLotCopper);
}

export function canBuyQuestItem(item: ItemRecord | undefined, count: number, reputations?: readonly ReputationState[],
  standings?: ReadonlyMap<number, number>, merchantsFavor = 0): boolean {
  const offer = item?.vendorRequirements;
  if (!offer) return true;
  const points = standings?.get(offer.faction) ?? reputations?.find(row => row.id === offer.faction)?.value ?? 0;
  return points >= offer.points && merchantsFavor >= (offer.merchantsFavor ?? 0) * count;
}

export function canPickPocket(character?: LootCharacter): boolean {
  return character?.class === 4 && (!character.checkedSpells?.includes(921) || !!character.knownSpells?.includes(921));
}

export function canPickChestLock(rank: number, stock?: ReadonlyMap<number, number>, character?: Pick<CharacterProfile, "class" | "professions">): boolean {
  // Forever's SpellTotems row for Pick Lock (1804) requires Thieves' Tools.
  return character?.class === 4 && !!stock?.has(5060) && canGather(character.professions, 633, rank);
}

export type CombatMode = "solo" | "group" | "dungeon";
export interface DungeonCombatScope { dungeon: Dungeon; outdoor: CombatMode }

export function dungeonContainsArea(dungeon: Dungeon, area?: number | null): boolean {
  if (area == null) return false;
  return dungeon.areas.includes(area) || !!dungeon.wingIds?.includes(area) ||
    (dungeon.id === 2557 && (area === 10025 || area === 10026));
}

/** Only a documented encounter, source, or action can earn unpinned dungeon credit. */
export function canDoUnmappedInstanceObjective(dataset: Dataset, dungeon: Dungeon, objective: QuestObjective, level: number,
  questLevel: number, race: number, reputations?: readonly ReputationState[], professions?: readonly ProfessionState[], character?: LootCharacter): boolean {
  if (dataset.avoidRareSpawns && requiredRareSpawn(dataset, objective)) return false;
  if (objective.instanceArea != null) return dungeonContainsArea(dungeon, objective.instanceArea) &&
    level >= (objectiveFightLevel(dataset, objective, null, "dungeon", questLevel) ?? 0);
  const target = objective.target;
  if (target == null) return false;
  if (objective.type === "creature" || objective.type === "talk") {
    return dungeonContainsArea(dungeon, dataset.npcs[target]?.zone) && (objective.type !== "creature" ||
      canLootNpc(dataset, target, level, "dungeon", questLevel, race, reputations));
  }
  if (objective.type === "object") return dungeonContainsArea(dungeon, dataset.objects[target]?.zone);
  if (objective.type !== "item" || objective.itemAction) return false;
  return dataset.items[target]?.sources.some(s => (s.type === "npc" || s.type === "pickpocket") && canSkin(s.skinningSkill, professions) && hasLootEvidence(s) &&
    dungeonContainsArea(dungeon, dataset.npcs[s.id]?.zone) &&
    usableItemSource(dataset, s.type, s.id, undefined, objective.amount, level, "dungeon", questLevel, race, reputations, professions, false, 1, character)) ?? false;
}

const instanceAreas = new WeakMap<Dungeon[], Set<number>>();
function encounterMode(dataset: Dataset, point: Location, mode: CombatMode, scope?: DungeonCombatScope): CombatMode | null {
  if (scope && (dungeonContainsArea(scope.dungeon, point.zone) || dungeonContainsArea(scope.dungeon, point.area))) return "dungeon";
  if (point.instanceEntrance) return null;
  const dungeons = dataset.dungeons;
  if (dungeons?.length) {
    let areas = instanceAreas.get(dungeons);
    if (!areas) {
      areas = new Set(dungeons.flatMap(dungeon => dungeon.areas));
      instanceAreas.set(dungeons, areas);
    }
    if ((point.area != null && areas.has(point.area)) || (!dataset.zoneById.has(point.zone) && areas.has(point.zone))) return null;
  }
  return scope?.outdoor ?? mode;
}

/** Use the highest possible spawn level. Older datasets contain only the minimum. */
export function combatNpcLevel(dataset: Dataset, id: number | null | undefined, fallbackLevel: number): number {
  const npc = id == null ? undefined : dataset.npcs[id];
  const level = Math.max(npc?.maxLevel ?? 0, npc?.level ?? 0);
  return level > 0 ? level : fallbackLevel;
}

export function minimumFightLevel(dataset: Dataset, id: number | null | undefined, mode: CombatMode, fallbackLevel: number): number {
  const rank = id == null ? undefined : dataset.npcs[id]?.rank;
  const mobLevel = combatNpcLevel(dataset, id, fallbackLevel);
  if (rank === 3 && mode !== "dungeon") return Infinity;
  if (rank === 1 || rank === 2 || rank === 3) {
    return Math.max(1, mobLevel + (mode === "solo" ? 3 : mode === "group" ? 0 : -3));
  }
  return Math.max(1, mobLevel - 2);
}

export function canFightNpc(dataset: Dataset, id: number | null | undefined, playerLevel: number, mode: CombatMode, fallbackLevel: number): boolean {
  return playerLevel >= minimumFightLevel(dataset, id, mode, fallbackLevel);
}

// Most Forever kill credits are interactions such as healing or taming. These
// two credit NPCs are explicitly required kills in their quest descriptions.
const COMBAT_CREDITS: ReadonlySet<number> = new Set([2060, 505]);

export function isKillObjective(objective: QuestObjective): boolean {
  return objective.type === "creature" || (objective.type === "killcredit" && objective.target != null && COMBAT_CREDITS.has(objective.target));
}

/** Rare elite (2) and rare (4) are spawn classifications, independent of drop chance. */
function rareSpawn(npc: NpcRecord | undefined) {
  return npc?.rank === 2 || npc?.rank === 4 ? npc : undefined;
}

/** Only report a required rare when there is no alternative source or scripted summon. */
export function requiredRareSpawn(dataset: Dataset, objective: QuestObjective) {
  const id = objective.target;
  if (id == null || objective.summonQuest || objective.summonReagents?.length) return;
  if (isKillObjective(objective)) {
    const rare = rareSpawn(dataset.npcs[id]);
    return rare && !objective.locations.some(p => p.source === "fight") ? rare : undefined;
  }
  if (objective.type !== "item" || objective.itemAction || objective.supplierQuest || canShopForQuestItem(dataset, id, false)) return;
  const sources = dataset.items[id]?.sources ?? [];
  const rareSource = (type?: string, id?: number) =>
    id != null && (type === "npc" || type === "pickpocket") ? rareSpawn(dataset.npcs[id]) : undefined;
  if (objective.locations.some(p => p.source && !rareSource(p.source, p.sourceId)) ||
      sources.some(s => !rareSource(s.type, s.id))) return;
  return rareSource(sources[0]?.type, sources[0]?.id) ??
    rareSource(objective.locations[0]?.source, objective.locations[0]?.sourceId);
}

export function objectiveFightLevel(dataset: Dataset, objective: QuestObjective, point: Location | null,
  mode: CombatMode, questLevel: number): number | undefined {
  // A reported group encounter uses the same solo buffer as an elite.
  // This is the planner's estimate of the wave difficulty.
  const eventLevel = objective.eventCombatLevel == null ? undefined :
    objective.groupRecommended ? objective.eventCombatLevel + (mode === "solo" ? 3 : 0) :
      minimumFightLevel(dataset, null, mode, objective.eventCombatLevel);
  if (isKillObjective(objective)) return Math.max(eventLevel ?? 0, minimumFightLevel(dataset, objective.target, mode, questLevel));
  if (objective.type === "item" && (point?.source === "npc" || point?.source === "fight"))
    return Math.max(eventLevel ?? 0, minimumFightLevel(dataset, point.sourceId, mode, questLevel));
  return eventLevel;
}

/** Null means known locations are ineligible. An empty array preserves an
 * otherwise feasible objective with no known coordinates. */
export function eligibleCombatLocations(dataset: Dataset, objective: QuestObjective, playerLevel: number, mode: CombatMode,
  questLevel: number, scope?: DungeonCombatScope, excludedZones: readonly number[] = []): Location[] | null {
  if (dataset.avoidRareSpawns && isKillObjective(objective) && requiredRareSpawn(dataset, objective)) return null;
  const fight = isKillObjective(objective) || objective.eventCombatLevel != null;
  if (!fight && !excludedZones.length && !dataset.dungeons?.length) return objective.locations;
  if (!objective.locations.length) return playerLevel >= (objectiveFightLevel(dataset, objective, null, mode, questLevel) ?? 0) ? objective.locations : null;
  const available = objective.locations.filter(point => {
    if (excludedZones.includes(point.zone)) return false;
    const at = encounterMode(dataset, point, mode, scope);
    if (!fight) return at != null;
    return at != null && playerLevel >= (objectiveFightLevel(dataset, objective, point, at, questLevel) ?? 0);
  });
  if (!available.length) return null;
  return available.length === objective.locations.length ? objective.locations : available;
}

export function questStarterObjective(quest: Quest, stock?: ReadonlyMap<number, number>, character?: Pick<CharacterProfile, "class" | "professions">): QuestObjective | null {
  const start = quest.start;
  if (!start) return null;
  const itemId = start.type === "item" ? start.id : quest.sourceItem;
  if (itemId == null || (start.type !== "item" && !start.locations.some(point => point.source))) return null;
  if (start.chestKey) {
    const lock = start.chestKey;
    const canOpen = stock?.has(lock.item) || canPickChestLock(lock.pickRank, stock, character);
    return { i: 0, type: "item", target: itemId, name: start.name, amount: 1, text: null,
      locations: canOpen ? start.locations : lock.locations, itemAction: start.instruction };
  }
  const locations = start.requiresAnyItem && !start.requiresAnyItem.some(id => stock?.has(id)) ? [] : start.locations;
  return { i: 0, type: "item", target: itemId, name: start.name, amount: 1, text: null, locations,
    itemAction: start.afterDungeonEncounter ?? start.itemAction };
}

export function itemHasKnownSources(dataset: Dataset, objective: QuestObjective): boolean {
  return objective.locations.length > 0 || (objective.target != null && Boolean(dataset.items[objective.target]?.sources.length));
}

export function canLootNpc(dataset: Dataset, id: number | null | undefined, level: number, mode: CombatMode, questLevel: number,
  race: number, reputations?: readonly ReputationState[], scriptedEncounter = false): boolean {
  if (id != null && ENGINEERING_SUMMONS.has(id)) return false;
  const npc = id == null ? undefined : dataset.npcs[id];
  if (!scriptedEncounter && (npc?.requiresSummon || npc?.eventControlledRespawn ||
      (dataset.avoidRareSpawns && rareSpawn(npc)))) return false;
  const peace = npc?.forcedPeace ?? (!scriptedEncounter && npc?.ambientPeace);
  if (peace && raceMaskIncludes(peace[1], race)) {
    if (!peace[0]) return false;
    const standing = reputations?.find(rep => rep.id === peace[0]);
    // Forced peace blocks declaring war, except at Hated. Honor an explicit
    // At War state if the connected client reports a different server rule.
    if (!standing?.atWar && standing?.standing !== 1) return false;
  }
  return canFightNpc(dataset, id, level, mode, questLevel);
}

function usableItemSource(dataset: Dataset, source: string | undefined, id: number | undefined, stock: number | undefined,
  amount: number, level: number, mode: CombatMode, questLevel: number, race: number, reputations?: readonly ReputationState[],
  professions?: readonly ProfessionState[], scriptedEncounter = false, fishingSkill = 1, character?: LootCharacter,
  disguisedVendor?: number): boolean {
  if (source === "vendor" || source === "dialogue") {
    const faction = raceInfo(dataset, race)?.faction[0];
    const friendly = id != null && faction && (dataset.npcs[id]?.friendly?.includes(faction) ||
      (source === "vendor" && id === disguisedVendor));
    return Boolean(friendly) && (stock == null || stock >= amount);
  }
  if (source === "npc" || source === "fight") {
    return canLootNpc(dataset, id, level, mode, questLevel, race, reputations, scriptedEncounter);
  }
  if (source === "pickpocket") {
    if (!canPickPocket(character) || level < 4 || id == null) return false;
    const allied = dataset.npcs[id]?.friendly;
    const faction = allied && raceInfo(dataset, race)?.faction[0];
    return !(faction && allied.includes(faction)) && canLootNpc(dataset, id, level, mode, questLevel, race, reputations);
  }
  if (source === "object") {
    const object = id == null ? undefined : dataset.objects?.[id];
    if (object?.requiresActivation && !scriptedEncounter) return false;
    const lock = object?.gathering;
    return !lock || canGather(professions, lock[0], lock[1]);
  }
  if (source === "fishing") return canGather(professions, 356, fishingSkill);
  return source === "interact" || source === "search" || !source;
}

export function canAcquireItem(dataset: Dataset, itemId: number, amount: number, playerLevel: number, mode: CombatMode,
  questLevel: number, race: number, excludedZones: readonly number[], scope?: DungeonCombatScope, reputations?: readonly ReputationState[],
  professions?: readonly ProfessionState[], character?: LootCharacter,
  standings?: ReadonlyMap<number, number>): boolean {
  return dataset.items[itemId]?.sources.some(s => canSkin(s.skinningSkill, professions) && (s.type === "vendor" ? canBuyQuestItem(dataset.items[itemId], amount, reputations, standings, character?.merchantsFavor) : hasLootEvidence(s)) && s.locations?.some(point => {
    const at = encounterMode(dataset, point, mode, scope);
    return at != null && !excludedZones.includes(point.zone) && (at === "dungeon" || dataset.zoneById.has(point.zone)) &&
      usableItemSource(dataset, s.type, s.id, s.maxCount, s.type === "vendor" ? vendorPurchaseUnits(dataset.items[itemId], amount) : amount, playerLevel, at, questLevel, race, reputations, professions, false, point.fishingSkill, character);
  })) ?? false;
}

export function hasLootEvidence(source: Pick<Location, "chance" | "observedLoot" | "documentedLoot">): boolean {
  return (source.chance ?? 0) > 0 || !!(source.observedLoot || source.documentedLoot);
}

function canSkin(rank: number | undefined, professions?: readonly ProfessionState[]): boolean {
  return !rank || canGather(professions, 393, rank);
}

/** Compare the quest's waypoints and all recorded sources, including alternatives
 * that are farther away but have a much better yield. */
export function eligibleItemLocations(dataset: Dataset, objective: QuestObjective, playerLevel: number, mode: CombatMode, questLevel: number, race: number,
  excludedZones: readonly number[], scope?: DungeonCombatScope, reputations?: readonly ReputationState[], professions?: readonly ProfessionState[], character?: LootCharacter,
  standings?: ReadonlyMap<number, number>, merchantsFavor = character?.merchantsFavor): Location[] {
  // Some item and creature IDs are reused outside the instance named in the
  // quest. Their catalog records are still valid for other objectives.
  const requiredDungeon = objective.instanceArea != null ? scope?.dungeon : undefined;
  if (objective.instanceArea != null && (!requiredDungeon || !dungeonContainsArea(requiredDungeon, objective.instanceArea))) return [];
  const item = objective.itemAction || objective.target == null ? undefined : dataset.items[objective.target];
  const sources = item?.sources ?? [];
  function eligible(point: Location, source?: ItemSource): boolean {
    if (objective.lootZone != null && point.zone !== objective.lootZone) return false;
    if (requiredDungeon && !dungeonContainsArea(requiredDungeon, point.area ?? point.zone)) return false;
    if (!source && item?.objectLootScope && point.source === "object") {
      const current = sources.find(s => s.type === "object" && s.id === point.sourceId);
      if (!current?.locations?.some(p => p.zone === point.zone &&
        (item.objectLootScope === "source" || (p.x === point.x && p.y === point.y)))) return false;
    }
    if (point.source === "vendor" && !canBuyQuestItem(item, objective.amount, reputations, standings, merchantsFavor)) return false;
    if (!canSkin(point.skinningSkill ?? source?.skinningSkill, professions)) return false;
    if (objective.requiresNonGrey && (dataset.npcs[point.sourceId ?? 0]?.level ?? 0) <= grayMobLevel(playerLevel)) return false;
    const at = encounterMode(dataset, point, mode, scope);
    if (at == null || excludedZones.includes(point.zone) || (at !== "dungeon" && !dataset.zoneById.has(point.zone))) return false;
    if (objective.eventCombatLevel != null && point.source !== "vendor" &&
      playerLevel < (objectiveFightLevel(dataset, objective, point, at, questLevel) ?? 0)) return false;
    // Some older objectives have only coordinates. Once the catalog knows
    // their sources, use those records to identify the actual encounter.
    if (!point.source && sources.length) return false;
    const stock = point.source === "vendor" ? (source ?? sources.find(s => s.type === "vendor" && s.id === point.sourceId))?.maxCount : undefined;
    const scriptedEncounter = point.source === "fight" || ((point.source === "npc" || point.source === "object") &&
      !!(objective.summonQuest || objective.itemAction) &&
      objective.locations.some(p => p.sourceId === point.sourceId && p.zone === point.zone && p.x === point.x && p.y === point.y));
    if (point.source === "npc" && !scriptedEncounter) {
      const camp = sharedCampAt(dataset, point);
      if (camp) {
        const share = camp.entries.filter(id => id === point.sourceId).length / camp.entries.length;
        const yieldPerKill = point.chance || source?.chance || 0.35;
        if (objective.amount > Math.max(1, camp.slots * share) * yieldPerKill &&
          camp.entries.some(id => !canLootNpc(dataset, id, playerLevel, at, questLevel, race, reputations))) return false;
      }
    }
    return usableItemSource(dataset, point.source, point.sourceId, stock, point.source === "vendor" ? vendorPurchaseUnits(item, objective.amount) : objective.amount, playerLevel, at, questLevel, race, reputations, professions, scriptedEncounter, point.fishingSkill, character, objective.disguisedVendor);
  }
  // An older objective pin can omit a profession restriction carried by its
  // catalog source. Apply that restriction before admitting the pin.
  const hasSkins = sources.some(source => source.skinningSkill);
  const shortlist = objective.locations.flatMap(point => {
    const catalogSkin = hasSkins && point.source === "npc" && !point.skinningSkill
      ? sources.find(s => s.type === "npc" && s.id === point.sourceId)?.skinningSkill : undefined;
    const pin = catalogSkin ? { ...point, skinningSkill: catalogSkin } : point;
    return eligible(pin) ? [pin] : [];
  }).map(point => {
    if ((point.source !== "npc" && point.source !== "object") || (point.chance ?? 0) > 0) return point;
    const catalog = sources.find(s => s.type === point.source && s.id === point.sourceId);
    if (!catalog) return point;
    if (catalog.chance > 0) return { ...point, chance: catalog.chance,
      ...(catalog.dropQuantity && { dropQuantity: catalog.dropQuantity, reportedChance: catalog.reportedChance }) };
    if (catalog.observedLoot) return { ...point, observedLoot: true };
    if (catalog.documentedLoot) return { ...point, documentedLoot: true };
    if (catalog.randomLoot) return { ...point, randomLoot: true };
    return point;
  });
  // Cloth and other trade goods have thousands of possible stops. Compare
  // a catalog pin only with pins already recorded for that same source.
  const seen = new Set(shortlist.map(p => `${p.source}/${p.sourceId}/${p.zone}/${p.area ?? ""}/${p.x}/${p.y}/${p.z ?? ""}`));
  for (const source of sources) {
    for (const point of source.locations ?? []) {
      const key = `${source.type}/${source.id}/${point.zone}/${point.area ?? ""}/${point.x}/${point.y}/${point.z ?? ""}`;
      if (seen.has(key)) continue;
      const location = { ...point, source: source.type, sourceId: source.id, chance: source.chance };
      if (source.dropQuantity) {
        location.dropQuantity = source.dropQuantity;
        location.reportedChance = source.reportedChance;
      }
      if (source.skinningSkill) location.skinningSkill = source.skinningSkill;
      if (source.observedLoot) location.observedLoot = true;
      if (source.documentedLoot) location.documentedLoot = true;
      if (source.randomLoot) location.randomLoot = true;
      if (!eligible(location, source)) continue;
      seen.add(key);
      shortlist.push(location);
    }
  }
  // An unavailable verified source does not corroborate an unrated NPC or
  // random chest. A quest-specific interaction can use an NPC without a drop.
  const uncertain = (p: Location) => !objective.itemAction && (p.source === "npc" || p.randomLoot) && !hasLootEvidence(p);
  const candidates = shortlist.some(uncertain) ? shortlist.filter(p => !uncertain(p)) :
    !sources.length && shortlist.length === objective.locations.length ? objective.locations : shortlist;
  if (!item || objective.itemAction || !candidates.some(p => p.source === "npc" && sharedCampAt(dataset, p))) return candidates;
  const candidatesByNpc = new Map<number, Location[]>();
  for (const point of candidates) {
    if (point.source !== "npc" || point.sourceId == null || (point.chance ?? 0) <= 0) continue;
    const other = candidatesByNpc.get(point.sourceId);
    if (other) other.push(point);
    else candidatesByNpc.set(point.sourceId, [point]);
  }
  return candidates.map(point => {
    const camp = point.source === "npc" && sharedCampAt(dataset, point);
    const yieldPerKill = point.chance ?? 0;
    if (!camp || yieldPerKill <= 0) return point;
    // The mixture proves these creatures occur at this camp. Only credit
    // candidates that passed this objective's class, skill and combat checks.
    const alternatives = [...new Set(camp.entries)].filter(id => id !== point.sourceId &&
      candidatesByNpc.get(id)?.some(p => p.zone === point.zone && (p.area ?? p.zone) === (point.area ?? point.zone) &&
        p.skinningSkill === point.skinningSkill && (p.chance ?? 0) >= yieldPerKill &&
        zoneDistance(dataset, p.zone, point, p) <= 175));
    return alternatives.length ? { ...point, sharedLootNpcs: alternatives } : point;
  });
}
