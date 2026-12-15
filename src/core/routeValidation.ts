import { hasClass, hasRace, sameQuestCamp } from "./data";
import { importedQuestTimer } from "./questTimers";
import { verifiedTaxiMenu } from "./taxiMenu";
import { dungeonContainsArea, eligibleItemLocations, vendorPurchaseCopper } from "./combat";
import { carriedQuestId, missingTurnInMaterials, openingBagItems, questLogReady, questStarterProblem } from "./questInventory";
import type { PlannerQuestIndex } from "./plannerIndex";
import type { CharacterProfile, Dataset, GuideStep, Quest } from "./types";
import { APPRENTICE_RIDING, openingSpells, ridingReward } from "./riding";
import { QUEST_LOG_CAPACITY } from "./questPickupSettings";

export { QUEST_LOG_CAPACITY };
export class InvalidRouteError extends Error {}

/** Recheck the final marker against each row, including the loot source shared by item objectives. */
function sharedStopProblem(world: Dataset, player: CharacterProfile, index: PlannerQuestIndex, step: GuideStep, level: number): string | undefined {
  if (!step.group?.startsWith("batch:") || !step.objectiveRefs || step.objectiveRefs.length < 2) return;
  if (step.x == null || step.y == null) return "shared stop has no map position";
  const pin = { zone: step.zone, x: step.x, y: step.y, z: step.z };
  let sharedSources: Set<string> | undefined;
  for (const ref of step.objectiveRefs) {
    const quest = world.questById.get(ref.questId);
    const objective = quest && index.objectivesFor(quest).find(o => o.i === ref.index);
    if (!quest || !objective) return `shared stop has no objective ${ref.questId}/${ref.index}`;
    const item = objective.type === "item";
    const locations = item ? eligibleItemLocations(world, objective, level, "group", quest.level, player.race,
      [], undefined, player.reputations, player.professions, player) : objective.locations;
    const atPin = locations.filter(p => sameQuestCamp(world, pin, p));
    if (!atPin.length) return `shared stop is outside the camp for quest ${quest.id}, objective ${ref.index}`;
    if (item) {
      const sources = new Set(atPin.map(p => p.sourceId == null ? `item/${objective.target}` : `${p.source}/${p.sourceId}`));
      if (!sharedSources) sharedSources = sources;
      else for (const source of sharedSources) if (!sources.has(source)) sharedSources.delete(source);
      if (!sharedSources.size) return "shared stop lists items from different sources";
    }
  }
}

/** Replay the player-visible sequence after grouping, travel and dungeon optimization. */
export function validateRoute(world: Dataset, player: CharacterProfile, index: PlannerQuestIndex,
  steps: readonly GuideStep[], importedDeadlines: ReadonlyMap<number, number>, now = Date.now()): string | undefined {
  const done = new Set(index.completedAtStart);
  const held = new Set<number>();
  const importedReady = new Set<number>();
  const wingCounters = new Map<number, Set<number>>();
  const stock = openingBagItems(player, world);
  let shadowyPotions = stock.get(18802) ?? 0;
  let disguiseUntil = -1;
  const bags = player.bagItems != null ? stock : undefined;
  const equipped = new Set(player.equippedGear);
  const unknownCountdown = new Set<number>();
  const captured = Date.parse(player.updatedAt ?? "");
  for (const entry of player.questLog ?? []) {
    const id = carriedQuestId(world, entry, player);
    if (id && !entry.failed) {
      held.add(id);
      const quest = world.questById.get(id);
      const costs = index.itemCosts.get(id);
      const missing = quest && bags && costs && missingTurnInMaterials(quest, costs, bags, equipped);
      if (questLogReady(entry, quest, missing)) importedReady.add(id);
      const timer = importedQuestTimer(entry, quest, captured, now);
      if (timer && !timer.measured) unknownCountdown.add(id);
    }
  }
  const reserved = (player.questLog?.length ?? 0) - held.size;
  const deadlines = new Map(importedDeadlines);
  const unmappedTravel = new Set<number>();
  const deliveries = new Map(world.repeatables.map(r => [r.id, r]));
  const spells = openingSpells(world, player, done);
  const checkedSpells = new Set(player.checkedSpells);
  const stepIds = new Set<string>();
  let copper = player.moneyCopper ?? 0;
  let clock = 0;
  const pickup = (q: Quest, level: number, delivery: boolean) => {
    const record = deliveries.get(q.id);
    if (!hasRace(q, player.race) || !hasClass(q, player.class)) return "character cannot take this quest";
    if (level < q.minLevel || (q.maxLevel != null && level > q.maxLevel) ||
      (delivery && record && level < record.minLevel)) return "pickup outside the quest level range";
    if (q.requiredSkill && !player.professions.some(p => p.id === q.requiredSkill && p.skill >= (q.requiredSkillValue || 1)))
      return "missing required profession skill";
    if (q.liveOffer) return "live offer unavailable from the character snapshot";
    if (q.requiredSpell && (q.requiredSpell > 0 ? !spells.has(q.requiredSpell) : spells.has(-q.requiredSpell))) return "quest spell condition unmet";
    if (q.unavailableSpells?.some(id => spells.has(id) || !checkedSpells.has(id))) return "profession specialization conflict or unknown spellbook";
    if (q.excludedArtisanSkills?.some(id => player.professions.some(p => p.id === id && (!p.max || p.max >= 300)))) return "incompatible profession rank";
    if (q.unavailableWhileActive && (held.has(q.unavailableWhileActive) || index.unusableLogQuests.has(q.unavailableWhileActive)))
      return "conflicting active quest";
    if (index.unusableLogQuests.has(q.id) || index.uncertainHistory.has(q.id)) return "quest identity or active attempt is unresolved";
    if (done.has(q.id) && (!record || record.schedule === "once") && !q.replacesStarterFor && !index.summonHelpers.has(q.id))
      return "quest already turned in";
    if (!q.preAll.every(id => done.has(id)) ||
      (q.preAny.length && q.preAny.filter(id => done.has(id)).length < (q.preCount ?? 1)) ||
      (delivery && (record?.preAll?.some(id => !done.has(id)) || (record?.preAny?.length && !record.preAny.some(id => done.has(id))))))
      return "missing prerequisite turn-in";
    if ((q.activeParent && !held.has(q.activeParent)) || (q.pickupWhileActive && !held.has(q.pickupWhileActive)))
      return "required parent quest missing from log";
    if (q.availableAfterStarting && !done.has(q.availableAfterStarting) && !held.has(q.availableAfterStarting)) return "parent quest never started";
    if (q.unavailableAfter && (done.has(q.unavailableAfter) || index.uncertainHistory.has(q.unavailableAfter))) return "quest offer already closed";
    for (const id of index.exclusiveWith.get(q.id) ?? []) if (done.has(id) || index.uncertainHistory.has(id)) return "exclusive quest already completed";
    for (const id of index.heldConflicts.get(q.id) ?? []) if (held.has(id) || index.unusableLogQuests.has(id)) return "conflicting active quest";
    if (!q.instantTurnIn && held.size + reserved >= QUEST_LOG_CAPACITY) return "no available quest log slot";
    if (q.timeLimit && [...deadlines.values()].some(end => end > clock)) return "another timed quest is active";
  };
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const q = s.questId != null ? world.questById.get(s.questId) : undefined;
    const problem = (reason: string) => `Step ${i + 1} (${s.title || s.kind}${q ? ", quest " + q.id : ""}): ${reason}.`;
    if (!s.id || stepIds.has(s.id)) return problem("duplicate or missing step ID");
    stepIds.add(s.id);
    const flightBudget = s.fareCeilingCopper ?? s.fareCopper;
    if (flightBudget != null) {
      if (s.kind !== "fly" || !Number.isSafeInteger(flightBudget) || flightBudget < 0 ||
          (s.fareCopper != null && s.fareCeilingCopper != null)) return problem("invalid flight fare");
      if (s.observedFare) {
        const menu = i === 0 && verifiedTaxiMenu(world, player);
        const origin = menu ? world.flightById.get(menu.from) : undefined;
        if (!menu || !origin || origin.zone !== s.zone || origin.x !== s.x || origin.y !== s.y ||
            !menu.fares.some(([to, fare]) => to === s.flightTo && fare === s.fareCopper)) return problem("flight fare came from a different boarding");
      }
      if (player.moneyCopper != null) {
        if (flightBudget > copper) return problem("flight fare exceeds available money");
        copper -= flightBudget;
      }
    }
    if (s.time == null || !Number.isFinite(s.time) || s.time + 1e-6 < clock) return problem("invalid elapsed time");
    clock = s.time;
    if (s.manualTransfer) for (const id of deadlines.keys()) unmappedTravel.add(id);
    if (s.level == null || !Number.isInteger(s.level) || s.level < 1 || s.level > 60 ||
      (s.minCombatLevel != null && s.level < s.minCombatLevel))
      return problem("combat or step level is invalid");
    if (!q && (s.kind === "accept" || s.kind === "turnin")) return problem("pickup or hand-in lacks a known quest ID");
    if (s.questId != null && !q) return problem("unknown quest ID");
    if (s.kind === "dungeon") {
      for (const r of s.questRewards ?? []) {
        const quest = world.questById.get(r.id);
        if (!held.has(r.id) && !quest?.instantTurnIn) return problem(`dungeon quest ${r.id} missing from log`);
        if (quest?.dungeonVendorKit && !importedReady.has(r.id) && index.objectivesFor(quest).length &&
            quest.dungeonVendorKit.items.some(id => !stock.has(id))) return problem("dungeon ritual tools are missing");
      }
    }
    if (s.auctionPurchase && player.moneyCopper != null) {
      if (copper < 1) return problem("no copper available for an auction purchase");
      copper -= 1;
    }
    if (s.vendorCopper != null) {
      const purchase = s.shoppingItem;
      const item = purchase && world.items[purchase.id];
      if (s.vendorStanding != null && (!s.npcId || item?.vendorStandingLots?.[s.npcId]?.[s.vendorStanding] == null ||
          !player.reputations?.some(r => r.id === world.npcs[s.npcId!]?.reputationFaction)))
        return problem("vendor standing has no matching merchant quote or observed reputation");
      if (!purchase?.quantity || s.vendorCopper !== vendorPurchaseCopper(item, purchase.quantity, s.npcId, s.vendorStanding))
        return problem("invalid vendor purchase price");
      if (player.moneyCopper != null && s.vendorCopper > copper) return problem("vendor purchase exceeds available money");
      copper = Math.max(0, copper - s.vendorCopper);
    }
    if (s.objectiveRefs?.length || s.objectiveIndex != null) {
      const refs = s.objectiveRefs?.length ? s.objectiveRefs : q && [{ questId: q.id, index: s.objectiveIndex }];
      if (!refs || (!q && s.kind !== "dungeon")) return problem("quest objective lacks a known quest ID");
      for (const ref of refs) {
        const source = world.questById.get(ref.questId);
        if (!source) return problem(`unknown objective quest ${ref.questId}`);
        if (s.kind === "dungeon" && ((ref.questId !== s.questId && !s.questRewards?.some(r => r.id === ref.questId)) ||
            !source.objectives.some(o => o.i === ref.index))) return problem(`unknown dungeon objective ${ref.questId}/${ref.index}`);
        if (source.wingEncounters && s.kind === "dungeon") {
          const wing = world.dungeonById.get(s.dungeonId ?? -1);
          const objective = source.objectives.find(o => o.i === ref.index);
          if (!wing || !objective || !dungeonContainsArea(wing, objective.instanceArea)) return problem("boss counter belongs to another wing");
          const credited = wingCounters.get(source.id) ?? new Set<number>();
          credited.add(objective.i);
          wingCounters.set(source.id, credited);
        }
        if (source.ridingTrainerFactions) {
          const fee = s.ridingFee;
          if (spells.has(APPRENTICE_RIDING)) return problem("riding skill already learned");
          const summon = player.class === 9 && done.has(4490);
          if (fee == null || (summon ? fee !== 0 : fee !== 900000 && fee !== 1000000))
            return problem("invalid Apprentice Riding training fee");
          if (fee > copper) return problem("riding training exceeds available money");
          copper -= fee;
          spells.add(APPRENTICE_RIDING);
        }
        // Physical materials with a bag target can be bought before the errand.
        // All other tracker counters must belong to a quest in the log.
        if (!held.has(ref.questId) && !source.instantTurnIn && !(s.kind === "collect" && s.shoppingItem && ref.questId === s.questId))
          return problem(`objective quest ${ref.questId} missing from log`);
      }
      const misplaced = sharedStopProblem(world, player, index, s, s.level);
      if (misplaced) return problem(misplaced);
    }
    if (!q) continue;
    if (q.jaedenarDisguise) {
      if (s.shoppingItem?.id === 18802 && s.kind === "collect") {
        if (s.npcId !== 14437 || s.vendorCopper == null || !s.shoppingItem.quantity)
          return problem("Shadowy Potions require Gorzeeki's purchase lot");
        shadowyPotions += s.shoppingItem.quantity;
      }
      if (s.kind === "use" && s.sourceItem === 18802) {
        if (s.zone !== 361 || shadowyPotions < 1) return problem("a Shadowy Potion is required in Shadow Hold");
        shadowyPotions--;
        disguiseUntil = clock + 20;
      }
      if (s.zone === 361 && (s.kind === "accept" || s.kind === "turnin" || s.npcId === 14522 || s.npcId === 14523) &&
          clock >= disguiseUntil) return problem("the Jaedenar contact requires an active disguise");
    }
    if (q.dungeonVendorKit && s.kind === "collect" && s.shoppingItem && q.dungeonVendorKit.items.includes(s.shoppingItem.id)) {
      if (!held.has(q.id) || s.npcId !== q.dungeonVendorKit.vendor || s.vendorCopper == null)
        return problem("ritual vendor stock or price is unavailable");
      if (stock.has(s.shoppingItem.id)) return problem("ritual tool was already acquired");
      stock.set(s.shoppingItem.id, 1);
    }
    const inline = s.kind === "reputation" && deliveries.has(q.id);
    if (q.liveTurnIn && (s.kind === "accept" || s.kind === "turnin" || inline))
      return problem("the hand-in contact requires live confirmation");
    if ((s.kind === "accept" || inline || s.kind === "turnin") && (q.routeRestriction || q.unresolvedRequirements?.length) &&
      !(held.has(q.id) && importedReady.has(q.id))) return problem("quest work requires confirmation from the client");
    if (s.kind === "accept" || ((inline || (s.kind === "turnin" && q.instantTurnIn)) && !held.has(q.id))) {
      if (held.has(q.id)) return problem("duplicate pickup");
      if (s.sourceItem) {
        const itemProblem = questStarterProblem(world, q.id, s.sourceItem, player, s.level);
        if (itemProblem) return problem(itemProblem);
      }
      const reason = pickup(q, s.level, inline);
      if (reason) return problem(reason);
      if (s.kind === "accept") {
        held.add(q.id);
        if (q.timeLimit) deadlines.set(q.id, clock + q.timeLimit / 60);
      }
    }
    if (s.kind === "turnin" || inline) {
      if (q.wingEncounters && !importedReady.has(q.id) && index.objectivesFor(q).some(o => !wingCounters.get(q.id)?.has(o.i)))
        return problem("multi-wing quest has outstanding boss counters");
      if (q.ridingTrainerFactions && !spells.has(APPRENTICE_RIDING) && !importedReady.has(q.id))
        return problem("Apprentice Riding has not been learned");
      if (!inline && !q.instantTurnIn && !held.has(q.id)) return problem("hand-in of a quest missing from log");
      if (clock > (deadlines.get(q.id) ?? Infinity) + 1e-6) return problem("quest timer expired before hand-in");
      if (unmappedTravel.has(q.id)) return problem("timed hand-in requires travel of unknown duration");
      if (unknownCountdown.has(q.id)) return problem("the imported quest's remaining countdown is unknown");
      const deliveriesDone = inline ? s.deliveryCount ?? 1 : 1;
      if (!Number.isSafeInteger(deliveriesDone) || deliveriesDone < 1) return problem("invalid number of hand-ins");
      copper += (q.rewardMoney ?? 0) * deliveriesDone;
      if (copper < 0) return problem("quest fee exceeds available money");
      held.delete(q.id);
      deadlines.delete(q.id);
      unmappedTravel.delete(q.id);
      importedReady.delete(q.id);
      if (q.rewardSpell) spells.add(q.rewardSpell);
      const riding = ridingReward(q);
      if (riding) spells.add(riding).add(APPRENTICE_RIDING);
      done.add(q.id);
    }
  }
}
