import { located } from "./data";
import { sameMapPosition } from "./mapWalks";
import type { PlannerQuestIndex } from "./plannerIndex";
import { carriedQuestId } from "./questInventory";
import { prerequisiteTurnInsMet } from "./questOfferRelations";
import { QUEST_LOG_CAPACITY } from "./questPickupSettings";
import type { CharacterProfile, Dataset, GuideStep, Quest } from "./types";

function independentOffer(quest: Quest, zone: number, index: PlannerQuestIndex, deliveries: ReadonlySet<number>): boolean {
  // The index excludes timed quests, item starters and escorts that depart on acceptance.
  if (!index.pickupsInZone(zone).includes(quest) || index.dungeonFor(quest) || deliveries.has(quest.id) ||
      index.heldConflicts.has(quest.id) || quest.objectives.some(o => o.leadFollower || o.eventMinutes || o.eventCombatLevel)) return false;
  if (quest.itemOnAccept || quest.requiredContactItem || quest.requiredWrit || quest.alternateStarterItems?.length ||
      quest.requiredSpell || quest.minRepGate || quest.maxRepGate || quest.jaedenarDisguise) return false;
  return !quest.instantTurnIn && !quest.offeredAtTurnIn && !quest.activeParent && !quest.pickupWhileActive &&
    !quest.availableAfterStarting && !quest.pickupChoice && !quest.unavailableWhileActive && !quest.unavailableAfter;
}

/** Collect already-planned offers before leaving an NPC for an outdoor errand.
 * The return visit and every objective stay at their original locations. */
export function advanceLocalPickups(world: Dataset, character: CharacterProfile, index: PlannerQuestIndex, steps: GuideStep[], batchSize: number): GuideStep[] {
  const log = character.questLog ?? [];
  const held = new Set(log.filter(entry => !entry.failed).map(entry => carriedQuestId(world, entry, character)).filter(id => id != null));
  const reserved = log.length - held.size;
  const done = new Set(index.completedAtStart);
  const deliveries = new Set(world.repeatables.map(record => record.id));
  const moved = new Map<number, number>();
  const output: GuideStep[] = [];
  let offset = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const previousMove = moved.get(i);
    if (previousMove != null) {
      offset -= previousMove;
      continue;
    }
    output.push(offset ? { ...step, time: step.time! + offset } : step);
    const quest = step.questId != null ? world.questById.get(step.questId) : undefined;
    if (!quest) continue;
    const handIn = step.kind === "turnin" || (step.kind === "reputation" && deliveries.has(quest.id));
    if (handIn) {
      held.delete(quest.id);
      done.add(quest.id);
    } else if (step.kind === "accept") {
      held.add(quest.id);
    }
    const contact = step.kind === "accept" ? quest.start : step.kind === "turnin" ? quest.end : undefined;
    if (!located(step) || !step.npcId || contact?.type !== "npc" || contact.id !== step.npcId ||
        step.sourceItem || step.dungeonId || step.group || held.size + reserved >= QUEST_LOG_CAPACITY) continue;

    // Nothing between departure and return can open another quest, change zones,
    // start a timer, or require the player to stay with an escort.
    let at = i + 1;
    while (moved.has(at)) at++;
    const firstWork = at;
    while (at < steps.length) {
      const work = steps[at];
      if (!work.questId || work.zone !== step.zone || work.dungeonId || work.group || work.walkOnly ||
          !["kill", "collect", "explore", "use", "talk"].includes(work.kind) || work.flightTo != null) break;
      const fieldQuest = world.questById.get(work.questId);
      if (!fieldQuest || fieldQuest.timeLimit || fieldQuest.objectives.some(o => o.followNpc || o.leadFollower)) break;
      at++;
    }
    if (at === firstWork) continue;
    const sameContact = (s: GuideStep | undefined) => s?.npcId === step.npcId && located(s) && sameMapPosition(step, s);
    if (steps[at]?.kind !== "turnin" || !sameContact(steps[at])) continue;
    while (steps[at]?.kind === "turnin" && sameContact(steps[at])) at++;

    // A second visit to the same giver must not enlarge an already full batch.
    let remaining = batchSize;
    for (let j = output.length - 1; j >= 0 && output[j].kind === "accept"; j--) remaining--;
    // Stop at the first pickup that must keep its place. Earlier pickups then
    // cannot take the last slot from a planned pickup on the return visit.
    for (; remaining > 0 && at < steps.length && held.size + reserved < QUEST_LOG_CAPACITY; at++, remaining--) {
      const pickup = steps[at];
      const q = pickup.questId != null ? world.questById.get(pickup.questId) : undefined;
      if (pickup.kind !== "accept" || !sameContact(pickup) || !q || q.start?.id !== step.npcId ||
          pickup.group || pickup.dungeonId || pickup.sourceItem || pickup.xp || pickup.travelMinutes || pickup.walkFrom ||
          !independentOffer(q, step.zone, index, deliveries) ||
          held.has(q.id) || done.has(q.id) || q.minLevel > step.level! || (q.maxLevel != null && q.maxLevel < step.level!) ||
          !prerequisiteTurnInsMet(q, done)) break;
      const duration = pickup.time! - steps[at - 1].time!;
      moved.set(at, duration);
      offset += duration;
      output.push({ ...pickup, time: step.time! + offset, level: step.level });
      held.add(q.id);
    }
  }
  return moved.size ? output : steps;
}
