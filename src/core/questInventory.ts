import type { CharacterProfile, Dataset, GuideStep, Quest, QuestLogEntry, QuestObjective, RepeatableQuest } from "./types";
import { hasClass, hasRace } from "./data";
import clientStarters from "./questStarterLevels.json";

const titlesByCatalog = new WeakMap<Quest[], Map<string, Quest[]>>();
function questTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

type QuestOwner = Partial<Pick<CharacterProfile, "race" | "class">>;

export function isCarriedQuestPickup(step: GuideStep): boolean {
  return step.kind === "accept" && !!step.sourceItem && typeof step.detail === "string" &&
    step.detail.includes(" in your bags to accept the quest");
}

export function questsNamed(dataset: Dataset, title: string, character: QuestOwner): Quest[] {
  let titles = titlesByCatalog.get(dataset.quests);
  if (!titles) {
    titles = new Map();
    for (const quest of dataset.quests) {
      const key = questTitle(quest.name);
      const matches = titles.get(key) ?? [];
      matches.push(quest);
      titles.set(key, matches);
    }
    titlesByCatalog.set(dataset.quests, titles);
  }
  return (titles.get(questTitle(title)) ?? []).filter(quest =>
    (!character.race || hasRace(quest, character.race)) && (!character.class || hasClass(quest, character.class)));
}

/** Older clients sometimes supply only a title. An instant hand-in cannot be
 * carried, and distinct objectives can identify the stage of a same-name chain. */
export function carriedQuestId(dataset: Dataset, entry: QuestLogEntry, character: QuestOwner & { questsDone?: readonly number[] }): number | undefined {
  if (entry.questId && Number.isSafeInteger(entry.questId) && entry.questId > 0) return entry.questId;
  if (entry.reportedQuestId) return; // Preserve conflicting legacy evidence across reloads.
  const variants = questsNamed(dataset, entry.title, character);
  const named = variants.filter(q => !q.instantTurnIn);
  if (!named.length || variants.length === 1) return named[0]?.id;
  const done = character.questsDone?.length ? mandatoryQuestHistory(dataset, character.questsDone) : null;
  const matches = done ? named.filter(q => !done.has(q.id) || !dataset.meta.oneTimeSharedTitleIds?.includes(q.id)) : named;
  if (entry.objectives?.length) {
    const matchingRows = matches.filter(quest => entry.objectives!.every(row => {
      const count = row.text.match(/\b(\d+)\s*\/\s*(\d+)\b/);
      return quest.objectives.some(o => (!count || Number(count[1]) <= Number(count[2]) && Number(count[2]) === o.amount)
        && (matchedLogObjective([row], o.name) || matchedLogObjective([row], o.text)));
    }));
    if (matchingRows.length === 1) return matchingRows[0].id;
    return;
  }
  if (matches.length === 1) return matches[0].id;
}

/** Reaching a later stage proves its mandatory hand-ins, even on clients
 * without a complete history. Alternative prerequisites do not identify a winner. */
export function mandatoryQuestHistory(dataset: Dataset, completed: Iterable<number>, held = new Set<number>()): Set<number> {
  const done = new Set(completed);
  const reached = new Set([...done, ...held]);
  for (const id of reached) {
    const quest = dataset.questById.get(id);
    if (!quest) continue;
    const alternatives = new Set(quest.preAny);
    const required = (quest.preCount ?? 1) >= alternatives.size ? [...quest.preAll, ...alternatives] : quest.preAll;
    for (const parent of required) {
      if (!held.has(parent)) done.add(parent);
      reached.add(parent);
    }
  }
  return done;
}

export function completedQuestHistory(dataset: Dataset, character: CharacterProfile): Set<number> {
  const held = new Set((character.questLog ?? []).map(entry => carriedQuestId(dataset, entry, character)).filter(id => id !== undefined));
  return mandatoryQuestHistory(dataset, character.questsDone, held);
}

interface StarterRequirements {
  classes?: number;
  races?: number[];
  skill?: [number, number];
  standing?: [number, number];
}
const starterRecords = clientStarters as unknown as Record<number, [number, number, StarterRequirements?]>;

export function questStarterProblem(world: Dataset, quest: number, item: number, player: CharacterProfile, level: number,
  standings?: ReadonlyMap<number, number>): string | undefined {
  const record = starterRecords[item];
  if (record && record[0] !== quest) return "quest starter opens a different quest";
  if (level < (record?.[1] ?? world.items[item]?.requiredLevel ?? 0)) return "quest starter requires a higher level";
  const gates = record?.[2];
  if (!gates) return;
  if ((gates.classes && !(gates.classes & (1 << (player.class - 1)))) ||
    (gates.races && !gates.races.includes(player.race))) return "character cannot use this quest starter";
  const skill = gates.skill;
  if (skill && !player.professions.some(p => p.id === skill[0] && p.skill >= skill[1])) return "quest starter requires a profession rank";
  if (gates.standing && standings && (standings.get(gates.standing[0]) ?? -Infinity) < gates.standing[1])
    return "quest starter requires a higher reputation";
}

/** One copy of the same material can appear in both structured catalogs. */
export function questMaterialCosts(quest: Quest, record?: RepeatableQuest): Map<number, number> {
  const inputs = new Map<number, number>();
  for (const o of quest.objectives) {
    if (o.type === "item" && o.target != null) inputs.set(o.target, (inputs.get(o.target) ?? 0) + Math.max(1, o.amount));
  }
  for (const item of record?.requiredItems ?? []) inputs.set(item.id, Math.max(item.amount, inputs.get(item.id) ?? 0));
  if (quest.requiredWrit) inputs.set(quest.requiredWrit, 1);
  if (quest.requiredParcel) inputs.set(quest.requiredParcel, Math.max(1, inputs.get(quest.requiredParcel) ?? 0));
  return inputs;
}

// Quest-issued equipment and the 64 Dungeon Set 2 exchanges explicitly ask
// for the item back. Ordinary worn gear is never a general-purpose material.
export function wornQuestMaterials(quest: Quest, bags: ReadonlyMap<number, number>, equipped: ReadonlySet<number>): number[] {
  if (!equipped.size) return [];
  const parcel = quest.requiredParcel;
  if (parcel && equipped.has(parcel) && !bags.has(parcel)) return [parcel];
  if (!(quest.id >= 8905 && quest.id <= 8920 || quest.id === 8926 || quest.id === 8927 ||
    quest.id >= 8931 && quest.id <= 8944 || quest.id >= 8951 && quest.id <= 8959 || quest.id >= 8999 && quest.id <= 9014 ||
    quest.id >= 9016 && quest.id <= 9022)) return [];
  return quest.objectives.flatMap(o => o.type === "item" && o.target != null && o.target >= 16666 && o.target <= 16740 &&
    equipped.has(o.target) && (bags.get(o.target) ?? 0) < o.amount ? [o.target] : []);
}

/** A client can still report ready after materials were deposited in the bank. */
export function missingTurnInMaterials(quest: Quest, costs: ReadonlyMap<number, number>, bags: ReadonlyMap<number, number>,
  equipped: ReadonlySet<number>): Set<number> {
  const worn = wornQuestMaterials(quest, bags, equipped);
  const missing = new Set<number>();
  for (const [item, needed] of costs) {
    if ((bags.get(item) ?? 0) + Number(worn.includes(item)) < needed) missing.add(item);
  }
  return missing;
}

export function isNamedEvent(objective: QuestObjective): boolean {
  return objective.type === "trigger" && objective.target == null && !!objective.name && !!objective.instruction;
}

/** Count consumables across every summon still needed on this quest. */
export function summonReagentCosts(remaining: readonly QuestObjective[]): Map<number, number> {
  const costs = new Map<number, number>();
  for (const objective of remaining) {
    for (const id of objective.summonReagents ?? []) costs.set(id, (costs.get(id) ?? 0) + objective.amount);
  }
  return costs;
}

/** Client rows may omit an objective or list kills and items in a different order. */
function objectiveLabel(text: string): string {
  return text.toLowerCase().replace(/\b\d+\s*\/\s*\d+\b/g, "")
    .replace(/^[\s:.]+|[\s:.]+$/g, "").replace(/ (?:slain|killed)$/, "").replace(/\s+/g, " ");
}

export function matchedLogObjective(rows: QuestLogEntry["objectives"], name?: string | null) {
  if (!rows || !name) return;
  const wanted = objectiveLabel(name);
  const matches = rows.filter(row => objectiveLabel(row.text) === wanted);
  if (wanted && matches.length === 1) return matches[0];
}

/** A visible row with a shared name cannot distinguish missing rows for a
 * different target. Some clients give each interaction its own progress text. */
export function questObjectiveProgress(rows: QuestLogEntry["objectives"], quest: Quest, objective: QuestObjective) {
  if (!rows?.length) return;
  for (const label of [objective.text, objective.name]) {
    if (!label) continue;
    const wanted = objectiveLabel(label);
    if (quest.objectives.some(other => other.i !== objective.i &&
      [other.text, other.name].some(value => value && objectiveLabel(value) === wanted))) continue;
    const row = matchedLogObjective(rows, label);
    if (row) return row;
  }
}

export function questLogReady(entry: QuestLogEntry, quest?: Quest, missingMaterials?: ReadonlySet<number>): boolean {
  if (entry.failed || missingMaterials?.size) return false;
  if (typeof entry.readyForTurnIn === "boolean") return entry.readyForTurnIn;
  if (quest?.requiredParcel) return false;
  if (quest?.routeRestriction || quest?.unresolvedRequirements?.length) return false;
  // Older clients can omit the escort line while showing a satisfied
  // reputation or kill requirement. Require evidence for the event itself.
  return !!entry.objectives?.length && entry.objectives.length >= (quest?.objectives.length ?? 0) && entry.objectives.every(row => row.done) &&
    (quest?.objectives ?? []).filter(isNamedEvent).every(event => matchedLogObjective(entry.objectives, event.name)?.done);
}

export function questObjectiveCount(progress: QuestLogEntry["objectives"], quest: Quest, objective: QuestObjective): number {
  const entry = questObjectiveProgress(progress, quest, objective);
  if (entry?.done) return objective.amount;
  const match = entry?.text.match(/\b(\d+)\s*\/\s*(\d+)\b/);
  return match && Number(match[2]) === objective.amount && Number(match[1]) <= objective.amount ? Number(match[1]) : 0;
}

export function openingBagItems(character: CharacterProfile, dataset: Dataset): Map<number, number> {
  const stock = new Map<number, number>();
  if (character.bagItems != null) {
    for (const [id, count] of Object.entries(character.bagItems)) {
      if (Number.isSafeInteger(count) && count > 0) stock.set(Number(id), count);
    }
    // A log completion flag can survive depositing a parcel in the bank.
    // The server rechecks carried inventory when awarding a delivery.
    return stock;
  }
  // Older profiles contain quest-log counters only. Several quests may show
  // the same stack, so take the highest observed count rather than summing it.
  const observe = (id: number, count: number) => {
    if (count > (stock.get(id) ?? 0)) stock.set(id, count);
  };
  for (const entry of character.questLog ?? []) {
    if (entry.failed) continue;
    const id = carriedQuestId(dataset, entry, character);
    const quest = id ? dataset.questById.get(id) : undefined;
    if (!quest) continue;
    const complete = questLogReady(entry, quest);
    if (complete) {
      const record = dataset.repeatables.find(r => r.id === quest.id);
      for (const [item, count] of questMaterialCosts(quest, record)) observe(item, count);
      continue;
    }
    if (quest.requiredParcel) {
      const parcel = matchedLogObjective(entry.objectives, dataset.items[quest.requiredParcel]?.name);
      if (parcel?.done || /\b1\s*\/\s*1\b/.test(parcel?.text ?? "")) observe(quest.requiredParcel, 1);
    }
    for (const objective of quest.objectives) {
      if (objective.type === "item" && objective.target != null) observe(objective.target, questObjectiveCount(entry.objectives, quest, objective));
    }
    const writ = quest.requiredWrit;
    if (writ && entry.objectives?.some(o => o.done && o.text.toLowerCase().includes(quest.name.toLowerCase()))) {
      observe(writ, 1);
    }
  }
  return stock;
}

/** Return original objectives when no bag contents change the required work. */
export function missingQuestItems<T extends QuestObjective>(objectives: T[], stock: ReadonlyMap<number, number>): T[] {
  if (!stock.size || !objectives.some(o => o.type === "item" && o.target != null && stock.has(o.target))) return objectives;
  const allocated = new Map<number, number>();
  return objectives.flatMap(o => {
    if (o.type !== "item" || o.target == null) return [o];
    const used = allocated.get(o.target) ?? 0;
    const held = Math.min(o.amount, (stock.get(o.target) ?? 0) - used);
    if (held <= 0) return [o];
    allocated.set(o.target, used + held);
    return o.amount > held ? [{ ...o, amount: o.amount - held }] : [];
  });
}
