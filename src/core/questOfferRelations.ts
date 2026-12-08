import type { Dataset, Quest } from "./types";

export function prerequisiteTurnInsMet(quest: Quest, done: ReadonlySet<number>): boolean {
  if (!quest.preAll.every(id => done.has(id))) return false;
  if (quest.preCount === undefined) return !quest.preAny.length || quest.preAny.some(id => done.has(id));
  let count = 0;
  for (const id of new Set(quest.preAny)) if (done.has(id)) count++;
  return count >= quest.preCount;
}

export function questOfferRelations(dataset: Dataset) {
  const exclusiveWith = new Map<number, Set<number>>();
  const heldConflicts = new Map<number, Set<number>>();
  const introductions = new Map<number, Set<number>>();
  const block = (index: Map<number, Set<number>>, id: number, other: number) => {
    const peers = index.get(id);
    if (peers) peers.add(other);
    else index.set(id, new Set([other]));
  };
  for (const quest of dataset.quests) {
    // A breadcrumb can be turned in before taking its destination. Taking
    // the destination first closes the breadcrumb, and both cannot be held.
    for (const lead of quest.breadcrumb) {
      block(introductions, quest.id, lead);
      block(exclusiveWith, lead, quest.id);
      block(heldConflicts, lead, quest.id);
      block(heldConflicts, quest.id, lead);
    }
    if (quest.unavailableAfter) block(introductions, quest.unavailableAfter, quest.id);
    const during = quest.pickupWhileActive ?? quest.activeParent;
    if (during && quest.reputationRewards.some(r => r.amount > 0)) block(introductions, during, quest.id);
    for (const other of quest.exclusive) {
      if (other === quest.id || other === quest.activeParent || dataset.questById.get(other)?.activeParent === quest.id ||
        other === quest.replacesStarterFor) continue;
      block(exclusiveWith, quest.id, other);
      block(heldConflicts, quest.id, other);
      block(heldConflicts, other, quest.id);
      if (other !== quest.unavailableAfter && !dataset.questById.get(other)?.breadcrumb.includes(quest.id))
        block(exclusiveWith, other, quest.id);
    }
  }
  return { exclusiveWith, heldConflicts, introductions };
}
