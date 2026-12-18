import { hasClass, hasRace, isClassQuest, zoneName } from "./data";
import { formatStandingPoints } from "./guide";
import { carriedQuestId, completedQuestHistory, missingQuestItems, openingBagItems, questsNamed } from "./questInventory";
import { questStarterObjective, requiredRareSpawn } from "./combat";
import { questOfferRelations } from "./questOfferRelations";
import { passesRepGate, startingReputation } from "./reputationSources";
import type { Dataset, EntityRef, Guide, Quest } from "./types";

function contactLocation(data: Dataset, contact: EntityRef | null): string | undefined {
  if (!contact?.name || contact.type === "item") return;
  const place = contact.zone != null ? zoneName(data, contact.zone) : undefined;
  const coords = contact.x != null && contact.y != null && [contact.x, contact.y].every(n => n >= 0 && n <= 100)
    ? ` (${contact.x.toFixed(1)}, ${contact.y.toFixed(1)})` : "";
  const label = place ? `${contact.name} · ${place}${coords}` : contact.name;
  return !coords && contact.instruction ? `${label} · ${contact.instruction}` : label;
}

function questContacts(data: Dataset, quest: Quest) {
  const start = contactLocation(data, quest.start), end = contactLocation(data, quest.end);
  let turnIn = end && `Turn-in · ${end}`;
  if (!end && quest.requiredParcel && quest.objectivesText && !quest.objectivesText.includes("$"))
    turnIn = `Quest instructions · ${quest.objectivesText}`;
  if (quest.sourceItem || quest.start?.type === "item") {
    const item = (quest.sourceItem ? data.items[quest.sourceItem]?.name : undefined) ??
      (quest.start?.type === "item" ? quest.start.name : undefined);
    return { pickup: item && `Starts from ${item}`, turnIn };
  }
  if (start && start === end && quest.start?.id === quest.end?.id && quest.start?.type === quest.end?.type)
    return { pickup: `Pickup and turn-in · ${start}`, turnIn: undefined };
  const label = quest.start?.type === "npc" ? "Quest giver" : "Quest object";
  return { pickup: start && `${label} · ${start}`, turnIn };
}

export function catalogQuestMatches(data: Dataset, guide: Pick<Guide, "character" | "preferences">, query: string) {
  const text = query.trim();
  if (!text) return [];
  const id = /^#?(\d+)$/.exec(text);
  const byId = id ? data.questById.get(Number(id[1])) : undefined;
  let matches = id ? (byId ? [byId] : []) : questsNamed(data, text, guide.character);
  if (!id && !matches.length) matches = questsNamed(data, text, {});
  if (!matches.length) return [];
  const player = guide.character, prefs = guide.preferences;
  const done = completedQuestHistory(data, player);
  const held = new Set((player.questLog ?? []).map(entry => carriedQuestId(data, entry, player)));
  const relations = questOfferRelations(data);
  const standings = startingReputation(data, player);
  const stock = openingBagItems(player, data);
  const name = (key: number) => `${data.questById.get(key)?.name ?? "Quest"} (#${key})`;
  function status(q: Quest): string {
    if (held.has(q.id)) return ["Already in the quest log at the start of this guide.", q.liveTurnIn,
      ...(q.unresolvedRequirements ?? [])].filter(Boolean).join(" ");
    const repeat = data.repeatables.find(r => r.id === q.id);
    const canRepeat = repeat ? repeat.schedule !== "once" : q.repeatableExchange;
    if (done.has(q.id) && !canRepeat) return "The starting quest history records a previous turn-in.";
    if (!hasRace(q, player.race)) return "This quest is unavailable to the selected race.";
    if (!hasClass(q, player.class)) return "This quest is unavailable to the selected class.";
    const closes = [q.unavailableAfter, ...(relations.exclusiveWith.get(q.id) ?? [])];
    const closed = closes.find(key => key != null && done.has(key));
    if (closed) return `Turning in ${name(closed)} closed this pickup before the guide started.`;
    const blocked = [q.unavailableWhileActive, ...(relations.heldConflicts.get(q.id) ?? [])]
      .find(key => key != null && held.has(key));
    if (blocked) return `${name(blocked)} was already in the quest log. Its presence blocks this pickup.`;
    if (player.ambiguousCompletedQuestIds?.some(key => key === q.id || closes.includes(key)))
      return "The starting profile contains an ambiguous quest completion. Pickup availability is uncertain.";
    if (q.maxLevel != null && player.level > q.maxLevel) return `The pickup ends at level ${q.maxLevel}. This guide starts at level ${player.level}.`;
    if (prefs.excludedZones?.includes(q.zone)) return `The guide excludes ${zoneName(data, q.zone)}.`;
    if (isClassQuest(q) && prefs.includeClassQuests === false) return "Class quests are turned off for this guide.";
    if (player.level < q.minLevel) return `Requires level ${q.minLevel}. This guide starts at level ${player.level}.`;
    const parent = q.pickupWhileActive ?? q.activeParent;
    if (parent && !held.has(parent)) return `${name(parent)} must be in your quest log for this pickup.` +
      (done.has(parent) ? " Your starting history shows you already turned it in." : "");
    if (q.offeredAtTurnIn) return `The quest is offered during the hand-in for ${name(q.offeredAtTurnIn)}.` +
      (done.has(q.offeredAtTurnIn) ? " Your starting history records that hand-in." : "");
    if (q.availableAfterStarting && !held.has(q.availableAfterStarting) && !done.has(q.availableAfterStarting))
      return `Start ${name(q.availableAfterStarting)} to unlock this pickup.`;
    const liveCondition = q.liveOffer || q.liveTurnIn;
    if (liveCondition) return liveCondition;
    for (const upper of [false, true]) {
      const gate = upper ? (q.maxRepGate ?? repeat?.maxRepGate) : (q.minRepGate ?? repeat?.minRepGate);
      if (!gate || passesRepGate(standings, gate, upper)) continue;
      const faction = data.factionById.get(gate[0])?.name ?? `Faction ${gate[0]}`;
      if (gate[1] == null) return `This pickup requires ${faction} reputation. The required standing is unverified.`;
      const current = standings.get(gate[0]);
      return `${faction} must be ${upper ? "below" : "at least"} ${formatStandingPoints(gate[1])}.` +
        (current == null ? " The starting standing is unknown." : ` The guide starts at ${formatStandingPoints(current)}.`);
    }
    const required = q.preAll.filter(key => !done.has(key));
    if (required.length) return `The starting quest history lacks ${required.map(name).join(", ")}.`;
    const alternatives = [...new Set(q.preAny)];
    const remaining = (q.preCount ?? 1) - alternatives.filter(key => done.has(key)).length;
    if (alternatives.length && remaining > 0) {
      const missing = alternatives.filter(key => !done.has(key)).map(name);
      return missing.length === 1 ? `The starting quest history has no turn-in for ${missing[0]}.` :
        `At guide start, ${remaining} more prerequisite ${remaining === 1 ? "turn-in was" : "turn-ins were"} needed from ${missing.join(", ")}.`;
    }
    if (q.routeRestriction) return q.routeRestriction;
    if (q.unresolvedRequirements?.length) return q.unresolvedRequirements.join(" ");
    if (!prefs.includeRareQuests) {
      const starter = !q.starterEncounter && questStarterObjective(q, stock, player);
      const rare = (starter && starter.target && !stock.has(starter.target) &&
        !q.alternateStarterItems?.some(id => stock.has(id)) && requiredRareSpawn(data, starter)) ||
        missingQuestItems(q.objectives, stock).map(o => requiredRareSpawn(data, o)).find(Boolean);
      if (rare) return `Rare mob quests are off. Enable them under Content to plan for ${rare.name}.`;
    }
    if (done.has(q.id)) return repeat?.schedule === "daily"
      ? "This exchange resets daily. The starting quest history records an earlier turn-in."
      : "This exchange is repeatable. The starting quest history records an earlier turn-in.";
    return "This guide has no step for this quest.";
  }
  return matches.map(quest => ({ quest, reason: status(quest), ...questContacts(data, quest) }));
}
