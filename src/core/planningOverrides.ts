import { bestLocation, characterMountBonus, raceInfo, travelEstimate } from "./data";
import { applyCommonQuestOverrides, QUEST_OVERRIDES } from "./foreverData";
import type { CharacterProfile, Dataset, EntityRef, Quest } from "./types";

// Each book donation and library reward uses the same quest ID in both capitals.
const LIBRARIANS = { Horde: 211022, Alliance: 211033 } as const;

function chooseFactionOffer(dataset: Dataset, quest: Quest, character: CharacterProfile,
  side: string, excludedZones: readonly number[]): Quest {
  if (!quest.alternateOfferNpcs || !side) return quest;
  let start: EntityRef | null = null;
  let minutes = Infinity;
  for (const id of quest.alternateOfferNpcs) {
    const npc = dataset.npcs[id];
    if (!npc?.friendly?.includes(side)) continue;
    const locations = npc.locations.filter(p => !excludedZones.includes(p.zone));
    for (const point of locations) {
      const cost = travelEstimate(dataset, character, point).minutes;
      if (start && cost >= minutes) continue;
      minutes = cost;
      start = { type: "npc", id, name: npc.name, ...point, locations };
    }
  }
  // Class/sort quests without an activity area inherit the original giver's
  // city during extraction. Keep that fallback consistent after choosing the actual trainer.
  const zone = start && quest.area == null && quest.zone === quest.start?.zone ? start.zone ?? quest.zone : quest.zone;
  return { ...quest, start, zone };
}

function correctQuestStarter(dataset: Dataset, quest: Quest, character: CharacterProfile, side: string): Quest {
  const start = quest.start;
  // A quest can grant a supply or letter on acceptance. Only the item that
  // actually starts the quest should produce a loot-and-accept step.
  if (start?.type === "item") return quest.sourceItem === start.id ? quest : { ...quest, sourceItem: start.id };
  if (!quest.sourceItem) return quest;
  const item = dataset.items[quest.sourceItem];
  if (start?.type === "npc" && side && dataset.npcs[start.id]?.friendly?.includes(side) &&
      !item?.sources.some(s => s.type === "npc" && s.id === start.id)) return { ...quest, sourceItem: null };
  if (!item) return quest;
  if (start) {
    const drop = item.sources.find(source => source.type === start.type && source.id === start.id);
    if (!drop) return quest;
    const locations = start.locations.map(point => ({ ...point, source: drop.type, sourceId: drop.id, chance: drop.chance }));
    return { ...quest, start: { ...start, locations } };
  }
  const locations = item.sources.flatMap(source => (source.locations ?? []).map(point =>
    ({ ...point, source: source.type, sourceId: source.id, chance: source.chance })));
  if (!locations.length) return quest;
  const first = locations[0];
  const ref: EntityRef = { type: "item", id: quest.sourceItem, name: item.name, zone: first.zone,
    area: first.area, x: first.x, y: first.y, locations };
  const closest = bestLocation(ref, character) ?? first;
  return { ...quest, start: { ...ref, zone: closest.zone, area: closest.area, x: closest.x, y: closest.y } };
}

/**
 * Apply known data corrections and derive a start point for item-started quests.
 * The start is the nearest known spawn of the starter item's source, so a loot
 * quest becomes "go to the drop source, loot, then turn in" instead of a
 * fabricated zone-center marker.
 */
export function applyPlanningOverrides(dataset: Dataset, character: CharacterProfile, excludedZones: readonly number[] = [],
  includeRareQuests = false): Dataset {
  dataset = applyCommonQuestOverrides(dataset);
  const avoidRareSpawns = !includeRareQuests;
  if (dataset.avoidRareSpawns !== avoidRareSpawns) dataset = { ...dataset, avoidRareSpawns };
  const druidFlights = character.class === 11 || undefined;
  if (druidFlights !== dataset.druidFlights) dataset = { ...dataset, druidFlights };
  const groundMountBonus = characterMountBonus(dataset, character) || undefined;
  if (groundMountBonus !== dataset.groundMountBonus) dataset = { ...dataset, groundMountBonus };
  const faction = raceInfo(dataset, character.race)?.faction;
  const side = faction === "Horde" ? 2 : faction === "Alliance" ? 1 : 3;
  const innSide = faction === "Horde" ? "H" : faction === "Alliance" ? "A" : "";
  const inns = dataset.inns.filter((inn) => {
    const friendly = inn.friendly === undefined ? dataset.npcs[inn.id]?.friendly : inn.friendly;
    return friendly === undefined || Boolean(friendly?.includes(innSide));
  });
  if (inns.length !== dataset.inns.length) {
    const allowed = new Set(inns.map(inn => inn.id));
    const innByZone = new Map([...dataset.innByZone].map(([zone, list]) =>
      [zone, list.filter(inn => allowed.has(inn.id))] as const));
    dataset = { ...dataset, inns, innByZone };
  }
  const flights = dataset.flightPoints.filter(p => ((p.factionMask ?? 3) & side) !== 0);
  if (flights.length !== dataset.flightPoints.length) {
    const flightByZone: Dataset["flightByZone"] = new Map();
    for (const point of flights) {
      const list = flightByZone.get(point.zone);
      if (list) list.push(point);
      else flightByZone.set(point.zone, [point]);
    }
    dataset = { ...dataset, flightByZone, flightPoints: flights, flightById: new Map(flights.map(p => [p.id, p])) };
  }
  let changed = false;

  const quests = dataset.quests.map((quest) => {
    let next = quest;
    // The diary enables the outhouse key drop. A key already in the bag
    // also survives a relog that loses the repeatable outhouse quest flag.
    if ((quest.id === 5059 && character.bagItems?.[12738]) || (quest.id === 5060 && character.bagItems?.[12739])) {
      next = { ...next, preAll: next.preAll.filter(id => id !== (quest.id === 5059 ? 5058 : 5059)) };
      changed = true;
    }
    const override = QUEST_OVERRIDES[quest.id];
    if (override) {
      const factionPatch = faction === "Alliance" ? override.alliance : override.horde;
      if (factionPatch) {
        next = { ...next, ...factionPatch };
        changed = true;
      }
    }
    // A carried, assembled pike already contains all twenty skulls. Its only
    // remaining action is planting it at the documented Witherbark village.
    if (next.id === 2932 && (character.bagItems?.[9319] ?? 0) > 0) {
      next = { ...next, objectives: next.objectives.map(o => o.exchangeInput?.id === 9320 ? {
        ...o, actionItems: [9319], consumesActionItem: true, exchangeInput: undefined,
        actionTitle: "Plant Nimboya's Laden Pike", instruction: "Use the assembled pike at a Witherbark village.",
      } : o) };
      changed = true;
    }

    if (faction && next.start?.type === "npc" && next.start.id === next.end?.id &&
      (next.start.id === LIBRARIANS.Horde || next.start.id === LIBRARIANS.Alliance)) {
      const npc = dataset.npcs[LIBRARIANS[faction]];
      const point = npc?.locations.find(p => p.zone === npc.zone);
      if (point && (npc.id !== next.start.id || next.zone !== point.zone)) {
        const contact: EntityRef = { ...point, type: "npc", id: npc.id, name: npc.name, locations: npc.locations };
        next = { ...next, start: contact, end: contact, zone: point.zone, area: point.area ?? point.zone };
        changed = true;
      }
    }
    // Horde rogues can reach Lomar in a Syndicate Uniform, even after a quest
    // share. The uniform is surrendered at the end of The Syndicate Sting.
    if (next.id === 92867 && faction === "Horde") {
      if (character.class === 4) {
        const instruction = "Use your Syndicate Uniform before speaking to Groundskeeper Lomar.";
        next = { ...next, races: 0, requiredContactItem: 275706,
          start: next.start && { ...next.start, instruction }, end: next.end && { ...next.end, instruction } };
      } else {
        next = { ...next, liveTurnIn: "Horde characters need a rogue's Syndicate Uniform to speak to Groundskeeper Lomar." };
      }
      changed = true;
    }
    const offered = chooseFactionOffer(dataset, next, character, innSide, excludedZones);
    if (offered !== next) changed = true;
    const corrected = correctQuestStarter(dataset, offered, character, innSide);
    if (corrected !== next) changed = true;
    return corrected;
  });

  if (!changed) return dataset;
  return {
    ...dataset,
    quests,
    questById: new Map(quests.map((quest) => [quest.id, quest])),
  };
}
