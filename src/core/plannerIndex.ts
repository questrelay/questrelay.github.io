import { minimumCrystalKills, sharedCampAt } from "./lootTiming";
import { summonQuestParents } from "./guide";
import { questOfferRelations } from "./questOfferRelations";
import { trainingCatalog } from "./trainingCatalog";
import { hasClass, hasRace, isClassQuest, isProfessionQuest } from "./data";
import { canDoUnmappedInstanceObjective, canPickChestLock, dungeonContainsArea, eligibleCombatLocations, eligibleItemLocations, itemHasKnownSources, type CombatMode } from "./combat";
import { canShopForQuestItem } from "./foreverData";
import { buildReputationCamps, type ReputationCamp } from "./reputationCamps";
import { prepareFarmObjective } from "./questFarmTools";
import { questRewardAmount } from "./reputationSources";
import { carriedQuestId, completedQuestHistory, isNamedEvent, missingQuestItems, questMaterialCosts, questObjectiveProgress, questsNamed, summonReagentCosts } from "./questInventory";
import type { Dataset, Dungeon, Location, MobReputation, PlanRequest, Quest, QuestObjective } from "./types";

export type PlannedObjective = QuestObjective & {
  unverifiedKills?: boolean; componentOf?: string; componentBagTarget?: number; containerContents?: QuestObjective[];
  picksUpReusableTool?: boolean; marketOnly?: boolean; perObjectiveCredit?: number;
};

/** Cities and their surrounding leveling zones form a single planning region. */
const CITY_REGIONS: Record<number, number> = {
  1519: 12, 1537: 1, 1657: 141, 1637: 14, 1638: 215, 1497: 85,
};

export function regionOf(zone: number | null | undefined): number | null {
  return zone ? CITY_REGIONS[zone] ?? zone : null;
}

/** Index only conditions fixed by the request. Quest completions, prerequisites,
 * standing and the current log are checked on every planning decision. */
export class PlannerQuestIndex {
  readonly killAwards = new Map<number, MobReputation | null>();
  private readonly logObjectives = new Map<number, PlannedObjective[]>();
  private readonly standingPricedQuests = new Set<number>();
  private readonly combatPlans = new Map<string, Map<number, PlannedObjective[] | null>>();
  readonly itemCosts = new Map<number, Map<number, number>>();
  readonly requiredItemsByQuest = new Map<number, Set<number>>();
  readonly questMaterials = new Set<number>();
  readonly gateSpells = new Set<number>();
  readonly summonHelpers: Set<number>;

  wasInOpeningLog(id: number): boolean {
    return this.logObjectives.has(id);
  }

  objectivesFor(quest: Quest): PlannedObjective[] {
    return this.logObjectives.get(quest.id) ?? quest.objectives;
  }

  /** Position-independent work and source choices, shared by every search variation. */
  workObjectives(quest: Quest, level: number, mode: CombatMode, dungeon?: Dungeon, stock?: ReadonlyMap<number, number>,
    done = this.completedAtStart, reputation?: ReadonlyMap<number, number>, clearedWings?: readonly number[], partialWing = false): PlannedObjective[] | null {
    const raw = this.objectivesFor(quest);
    let remaining = stock ? missingQuestItems(raw, stock) : raw;
    if (quest.wingEncounters && dungeon) {
      const pending = remaining.filter(o => !clearedWings?.includes(o.instanceArea!));
      const local = pending.filter(o => dungeonContainsArea(dungeon, o.instanceArea));
      if (pending.length && (!local.length || (!partialWing && pending.length !== local.length))) return null;
      remaining = local;
    }
    if (remaining.some(o => o.lootAfterQuest && !done.has(o.lootAfterQuest))) return null;
    if (remaining.some(o => o.farmTool)) {
      const prepared: PlannedObjective[] = [];
      for (const o of remaining) {
        const work = prepareFarmObjective(o, this.dataset, this.request, stock, done, reputation);
        if (!work) return null;
        prepared.push(work);
      }
      remaining = prepared;
    }
    if (remaining.some(o => o.manualAction)) return null;
    if (remaining.some(o => o.summonReagents)) {
      for (const [id, needed] of summonReagentCosts(remaining)) if ((stock?.get(id) ?? 0) < needed) return null;
    }
    // Inventory changes between candidates. Check these before reusing a combat plan.
    if (remaining.some(o => (o.requiredTool != null && !stock?.has(o.requiredTool) && !o.toolPickup?.length) ||
      (o.actionItems?.length && !o.actionItems.some(id => stock?.has(id))))) return null;
    if (remaining.some(o => o.toolPickup?.length && o.requiredTool && !stock?.has(o.requiredTool))) {
      const prepared = new Set<number>();
      remaining = remaining.flatMap((o): PlannedObjective[] => {
        const tool = o.requiredTool;
        if (!tool || !o.toolPickup?.length || stock?.has(tool) || prepared.has(tool)) return [o];
        prepared.add(tool);
        const npc = o.toolPickup[0].sourceId;
        const contact = npc && o.toolPickup.every(p => p.source === "interact" && p.sourceId === npc)
          ? this.dataset.npcs[npc]?.name : undefined;
        return [{ i: o.i, type: "item", target: tool, amount: 1, name: this.dataset.items[tool]?.name ?? null,
          text: null, locations: o.toolPickup, instruction: [
            contact ? `Speak with ${contact}` : undefined,
            o.farmTool && !o.farmTool.equip ? "If your copy is in the bank, withdraw it." : undefined,
          ].filter(Boolean).join(" · ") || undefined,
          componentOf: o.name ?? quest.name, componentBagTarget: 1, picksUpReusableTool: true }, o];
      });
    }
    // A supplied pack is available at a fresh pickup. For a carried quest,
    // a complete bag snapshot can establish that the pack and contents are gone.
    if (this.wasInOpeningLog(quest.id) && this.request.character.bagItems != null &&
      remaining.some(o => o.bagContainer && !stock?.has(o.bagContainer))) return null;
    if (remaining.some(o => o.bagContainer || o.exchangeInput)) {
      const opened = new Set<number>();
      const reserved = new Map<number, number>();
      remaining = remaining.flatMap((objective): PlannedObjective[] => {
        const container = objective.bagContainer;
        if (container) {
          if (opened.has(container)) return [];
          opened.add(container);
          const containerContents = remaining.filter(o => o.bagContainer === container);
          return [{ ...objective, type: "assemble", containerContents }];
        }
        const input = objective.exchangeInput;
        if (!input) return [objective];
        if (objective.pickLock && canPickChestLock(objective.pickLock.rank, stock, this.request.character)) {
          const action = objective.pickLock.action;
          return [{ ...objective, exchangeInput: undefined, itemAction: action, actionTitle: action, instruction: action }];
        }
        const needed = Math.ceil(input.perItem * objective.amount);
        const held = Math.max(0, (stock?.get(input.id) ?? 0) - (reserved.get(input.id) ?? 0));
        const missing = needed - held;
        reserved.set(input.id, (reserved.get(input.id) ?? 0) + Math.min(needed, held));
        return missing <= 0 ? [objective] : [{
          i: objective.i, type: "item", target: input.id, name: this.dataset.items[input.id]?.name ?? null,
          amount: missing, text: null, itemAction: input.action, locations: input.locations ?? [],
          instruction: input.instruction, instanceArea: input.instanceArea,
          componentOf: objective.name ?? quest.name, componentBagTarget: needed,
          perObjectiveCredit: objective.type === "use" || input.resultBox ? input.perItem : undefined,
        }, objective];
      });
    }
    if (remaining.some(o => o.assemblyParts?.length)) {
      remaining = remaining.flatMap(objective => {
        if (!objective.assemblyParts?.length) return [objective];
        const counts = new Map<number, number>();
        for (const id of objective.assemblyParts) counts.set(id, (counts.get(id) ?? 0) + 1);
        const parts = [...counts].flatMap(([id, needed]) => {
          const missing = needed - (stock?.get(id) ?? 0);
          return missing <= 0 ? [] : [{
            i: objective.i, type: "item", target: id, name: this.dataset.items[id]?.name ?? null,
            amount: missing, componentBagTarget: needed, text: null, locations: [],
            componentOf: objective.name ?? quest.name, componentObjects: objective.componentObjects,
          }];
        });
        return [...parts, objective.type === "item" ? { ...objective, type: "assemble" } : objective];
      });
    }
    const key = `${mode}/${level}/${dungeon?.id ?? ""}`;
    let plans = this.combatPlans.get(key);
    if (!plans) this.combatPlans.set(key, plans = new Map());
    // Item-specific vendor access can change as earlier quests award reputation.
    const cacheable = remaining === raw && quest === this.dataset.questById.get(quest.id) && !this.standingPricedQuests.has(quest.id);
    const cached = plans.get(quest.id);
    if (cacheable && cached !== undefined) return cached;
    const scope = dungeon ? { dungeon, outdoor: this.request.preferences.allowGroupQuests ? "group" : "solo" } as const : undefined;
    let result: PlannedObjective[] | null = remaining;
    for (const [i, objective] of remaining.entries()) {
      if (objective.instanceArea != null && (!dungeon || !dungeonContainsArea(dungeon, objective.instanceArea))) return null;
      if (objective.requiredSkillValue && (this.request.character.professions.find(p => p.id === quest.requiredSkill)?.skill ?? 0) < objective.requiredSkillValue) {
        result = null;
        break;
      }
      let locations;
      if (objective.type === "item") {
        if (objective.marketOnly) continue;
        locations = eligibleItemLocations(this.dataset, objective, level, mode, quest.level,
          this.request.character.race, this.request.preferences.excludedZones, scope, this.request.character.reputations, this.request.character.professions, this.request.character, reputation);
        const containers = objective.componentObjects;
        if (containers?.length) locations = locations.filter(p => p.source === "object" && p.sourceId != null && containers.includes(p.sourceId));
        if (!this.request.preferences.professions.includes(356) && locations.some(p => p.source === "fishing")) {
          locations = locations.filter(p => p.source !== "fishing");
        }
        if (!locations.length && (objective.itemAction || (itemHasKnownSources(this.dataset, objective) &&
          !(objective.target != null && canShopForQuestItem(this.dataset, objective.target, false)))) &&
          !(dungeon && canDoUnmappedInstanceObjective(this.dataset, dungeon, objective, level, quest.level, this.request.character.race,
            this.request.character.reputations, this.request.character.professions, this.request.character))) {
          result = null;
          break;
        }
      } else {
        locations = eligibleCombatLocations(this.dataset, objective, level, mode, quest.level, scope, this.request.preferences.excludedZones);
        if (!locations) {
          result = null;
          break;
        }
      }
      if (locations !== objective.locations) {
        if (result === remaining) result = remaining.slice();
        result[i] = { ...objective, locations };
      }
    }
    if (cacheable) plans.set(quest.id, result);
    return result;
  }

  minimumLootKills(item: number | null, point: Location, missing: number): number {
    if (this.request.character.bagItems == null || this.request.preferences.allowGroupQuests || point.sourceId == null) return 0;
    const count = minimumCrystalKills(item, point, missing);
    return count && this.killAwards.get(point.sourceId) && !sharedCampAt(this.dataset, point) ? count : 0;
  }

  hasQuestKillAwards(quest: Quest): boolean {
    return this.objectivesFor(quest).some(objective =>
      (objective.type === "creature" && !objective.unverifiedKills && objective.target != null && this.killAwards.get(objective.target) != null) ||
      (objective.type === "item" && (objective.target === 3917 || objective.target === 4106) &&
        objective.locations.some(p => this.minimumLootKills(objective.target, p, objective.amount) > 0)) ||
      (objective.summonQuest && objective.locations.some(p => p.source === "fight" && p.sourceId != null && this.killAwards.get(p.sourceId) != null)));
  }
  private readonly byArea = new Map<number, Dungeon>();
  private readonly byRegion = new Map<number, Quest[]>();
  private readonly pickupsByZone = new Map<number, Quest[]>();
  private readonly byLevel = new Map<number, Quest[]>();
  private readonly byFaction = new Map<number, Quest[]>();
  private readonly killSources = new Map<number, Dataset["mobReputation"]>();
  private readonly campsByFaction = new Map<number, ReputationCamp[]>();
  readonly exclusiveWith: Map<number, Set<number>>;
  readonly heldConflicts: Map<number, Set<number>>;
  readonly introductions: Map<number, Set<number>>;
  readonly starterReplacements = new Map<number, Quest[]>();
  private readonly eligible: Quest[];
  readonly eligibleQuestIds: ReadonlySet<number>;
  readonly completedAtStart: ReadonlySet<number>;
  readonly unusableLogQuests = new Set<number>();
  readonly uncertainHistory: ReadonlySet<number>;
  private readonly selectedFactions: Set<number>;
  readonly dungeons: Dungeon[];
  readonly breadcrumbs = new Map<number, Quest[]>();

  constructor(private readonly dataset: Dataset, private readonly request: PlanRequest) {
    const { character, preferences } = request;
    this.summonHelpers = new Set(summonQuestParents(dataset.quests).keys());
    const relations = questOfferRelations(dataset);
    this.exclusiveWith = relations.exclusiveWith;
    this.heldConflicts = relations.heldConflicts;
    this.introductions = relations.introductions;
    this.uncertainHistory = new Set(character.ambiguousCompletedQuestIds);
    // Keep guaranteed plan rewards acquired during ordinary questing available
    // for the selected profession's training phase, just like other quest supplies.
    for (const target of preferences.professionTargets ?? []) {
      const profession = trainingCatalog.professions.find(p => p.id === target.id);
      for (const action of profession?.actions ?? []) {
        if (action.recipeItem?.questId) this.questMaterials.add(action.recipeItem.id);
      }
    }
    const records = new Map(dataset.repeatables.map(record => [record.id, record]));
    for (const quest of dataset.quests) {
      const costs = questMaterialCosts(quest, records.get(quest.id));
      if (costs.size) this.itemCosts.set(quest.id, costs);
      const required = new Set(costs.keys());
      for (const helper of quest.turnInHelpers ?? []) this.summonHelpers.add(helper);
      for (const objective of quest.objectives) {
        if (objective.type === "item" && objective.target && dataset.items[objective.target]?.vendorRequirements)
          this.standingPricedQuests.add(quest.id);
        for (const id of objective.assemblyParts ?? []) required.add(id);
        for (const id of objective.summonReagents ?? []) required.add(id);
        if (objective.exchangeInput) required.add(objective.exchangeInput.id);
        if (objective.exchangeInput?.resultBox) required.add(objective.exchangeInput.resultBox);
        if (objective.bagContainer) required.add(objective.bagContainer);
        if (objective.requiredTool) required.add(objective.requiredTool);
        for (const id of objective.farmTool?.items ?? []) required.add(id);
        for (const id of objective.actionItems ?? []) required.add(id);
      }
      for (const id of quest.dungeonVendorKit?.items ?? []) required.add(id);
      if (quest.sourceItem) required.add(quest.sourceItem);
      for (const id of quest.alternateStarterItems ?? []) required.add(id);
      if (required.size) this.requiredItemsByQuest.set(quest.id, required);
      for (const id of required) this.questMaterials.add(id);
    }
    for (const mob of dataset.mobReputation) {
      if (mob.outdoor) this.killAwards.set(mob.creatureId, this.killAwards.has(mob.creatureId) ? null : mob);
    }
    for (const entry of character.questLog ?? []) {
      const id = carriedQuestId(dataset, entry, character);
      if (!id) {
        for (const q of questsNamed(dataset, entry.title, character)) {
          if (!q.instantTurnIn) this.unusableLogQuests.add(q.id);
        }
        continue;
      }
      if (entry.failed) {
        this.unusableLogQuests.add(id);
        continue;
      }
      const quest = dataset.questById.get(id);
      if (!quest) continue;
      this.logObjectives.set(quest.id, quest.objectives.flatMap((objective): PlannedObjective[] => {
        // Item counters share a consumable bag ledger across all carried quests.
        if (objective.type === "item") return [objective];
        const progress = questObjectiveProgress(entry.objectives, quest, objective) ??
          (!isNamedEvent(objective) && quest.objectives.length === 1 && entry.objectives?.length === 1 ? entry.objectives[0] : undefined);
        if (progress?.done) return [];
        const count = progress?.text.match(/\b(\d+)\s*\/\s*(\d+)\b/);
        if (count && Number(count[2]) === objective.amount && Number(count[1]) <= objective.amount) {
          const amount = objective.amount - Number(count[1]);
          return amount ? [{ ...objective, amount }] : [];
        }
        if (objective.type !== "creature") return [objective];
        // A carried quest with no readable counter may already have paid these kills.
        return [{ ...objective, unverifiedKills: !progress || objective.amount !== 1 }];
      }));
    }
    this.completedAtStart = completedQuestHistory(dataset, character);
    const excluded = new Set(preferences.excludedZones);
    this.selectedFactions = new Set(preferences.reputationGoals?.map(goal => goal.factionId));
    this.eligible = dataset.quests.filter(quest =>
      (!this.completedAtStart.has(quest.id) || quest.replacesStarterFor != null) && !excluded.has(quest.zone) &&
      hasRace(quest, character.race) && hasClass(quest, character.class) &&
      (preferences.includeClassQuests || !isClassQuest(quest)) &&
      (!isProfessionQuest(quest) || preferences.professions.includes(quest.requiredSkill!)),
    );
    this.eligibleQuestIds = new Set(this.eligible.map(quest => quest.id));
    for (const quest of this.eligible) {
      if (quest.replacesStarterFor != null) {
        const list = this.starterReplacements.get(quest.replacesStarterFor) ?? [];
        list.push(quest);
        this.starterReplacements.set(quest.replacesStarterFor, list);
      }
      if (quest.start?.type !== "npc" || quest.sourceItem || !quest.objectives.length || quest.timeLimit) continue;
      // An escort starts moving on acceptance. Never pick it up to do later.
      if (quest.objectives.some(o => o.followNpc || o.locations.some(p => p.source === "escort"))) continue;
      const zones = new Set(quest.start.locations.map(location => location.zone));
      if (quest.start.zone != null) zones.add(quest.start.zone);
      for (const zone of zones) {
        const list = this.pickupsByZone.get(zone);
        if (list) list.push(quest);
        else this.pickupsByZone.set(zone, [quest]);
      }
    }
    for (const quest of dataset.quests) {
      if (quest.requiredSpell) this.gateSpells.add(Math.abs(quest.requiredSpell));
      for (const spell of quest.unavailableSpells ?? []) this.gateSpells.add(spell);
      const region = regionOf(quest.zone);
      if (region === null) continue;
      const list = this.byRegion.get(region);
      if (list) list.push(quest);
      else this.byRegion.set(region, [quest]);
    }
    for (const dungeon of dataset.dungeons) {
      for (const area of dungeon.areas) {
        if (!this.byArea.has(area)) this.byArea.set(area, dungeon);
      }
    }
    this.dungeons = dataset.dungeons.filter(d => preferences.dungeons?.includes(d.id) || preferences.mandatoryDungeons?.includes(d.id));
    for (const dungeon of this.dungeons) {
      for (const id of dungeon.quests) {
        const quest = dataset.questById.get(id);
        if (!quest) continue;
        for (const lead of quest.breadcrumb) {
          const list = this.breadcrumbs.get(lead);
          if (list) list.push(quest);
          else this.breadcrumbs.set(lead, [quest]);
        }
      }
    }
  }

  dungeonFor(quest: Quest): Dungeon | undefined {
    // Some quests are filed under the outdoor collector's zone even though
    // their only giver, loot starter or hand-in is inside an instance.
    return this.byArea.get(quest.area ?? -1) ??
      this.byArea.get(quest.start?.area ?? -1) ?? this.byArea.get(quest.end?.area ?? -1);
  }

  dungeonAt(location: { area?: number | null; zone: number | null } | null): Dungeon | undefined {
    const dungeon = this.byArea.get(location?.area ?? location?.zone ?? -1);
    return location?.area == null && location?.zone === dungeon?.entrance.zone ? undefined : dungeon;
  }

  inRegion(region: number): readonly Quest[] {
    return this.byRegion.get(region) ?? [];
  }

  pickupsInZone(zone: number): readonly Quest[] {
    return this.pickupsByZone.get(zone) ?? [];
  }

  forReputation(faction: number): readonly Quest[] {
    let quests = this.byFaction.get(faction);
    if (!quests) {
      quests = this.eligible.map(quest => ({
        quest,
        reward: quest.reputationRewards.reduce((sum, r) => sum + (r.faction === faction && r.amount > 0
          ? questRewardAmount(r, this.request.character.diplomatRank) : 0), 0),
      })).filter(item => item.reward > 0).sort((a, b) => b.reward - a.reward).map(item => item.quest);
      this.byFaction.set(faction, quests);
    }
    return quests;
  }

  forKillReputation(faction: number): Dataset["mobReputation"] {
    let sources = this.killSources.get(faction);
    if (!sources) {
      sources = this.dataset.mobReputation.filter(mob => mob.outdoor && mob.awards.some(award =>
        (award.amount > 0 && (award.faction === faction || award.teamParent === faction)) ||
        award.spillover?.some(effect => effect.faction === faction && award.amount * effect.rate > 0)));
      this.killSources.set(faction, sources);
    }
    return sources;
  }

  reputationCamps(faction: number): ReputationCamp[] {
    let camps = this.campsByFaction.get(faction);
    if (!camps) {
      camps = buildReputationCamps(this.dataset, this.forKillReputation(faction))
        .filter(camp => !this.request.preferences.excludedZones.includes(camp.location.zone));
      this.campsByFaction.set(faction, camps);
    }
    return camps;
  }

  atLevel(level: number): readonly Quest[] {
    let quests = this.byLevel.get(level);
    if (!quests) {
      quests = this.eligible.filter(quest =>
        quest.minLevel <= level && (quest.maxLevel == null || quest.maxLevel >= level) &&
        quest.level <= level + 5 && (quest.level >= level - 11 ||
          this.dataset.children.has(quest.id) ||
          quest.reputationRewards.some(r => r.amount > 0 && this.selectedFactions.has(r.faction))),
      );
      this.byLevel.set(level, quests);
    }
    return quests;
  }
}
