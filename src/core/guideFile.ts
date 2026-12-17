import { validProfessionProgress, validTrainingPreferences } from "./trainingPreferences";
import { validQuestPickupSettings } from "./questPickupSettings";
import type { CharacterProfile, Guide, GuideStep } from "./types";
import { isCarriedQuestPickup } from "./questInventory";
import { validBundleItems } from "./questBundleItems";
import savedSites from "./savedLootWaypoints.json";
import savedInnkeepers from "./savedInnkeepers.json";
import { hearthBindDetail } from "./innPlaces";
import { repairSavedPassengerStops } from "./savedPassengerStops";
import { isStartPosition } from "./mapWalks";

/** Change only the generated prompts. Preserve personal notes, progress IDs and both walking legs. */
export function refreshActionPrompts(steps: GuideStep[]): GuideStep[] {
  let fixed: GuideStep[] | undefined;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (typeof step.detail !== "string") continue;
    let detail = step.detail;
    if (step.kind === "hearth" && !step.npcId && !step.npcName) {
      const place = /^Set hearthstone: (.+)$/.exec(step.title)?.[1];
      const prompt = /^Bind (?:at the inn|with [^·]+) in [^·]+, then return to the route(?= · |$)/.exec(detail);
      if (place && prompt) {
        const inn = savedInnkeepers.find(p => p.zone === step.zone && p.x === step.x && p.y === step.y);
        if (inn) (fixed ??= steps.slice())[i] = { ...step, npcId: inn.id, npcName: inn.name,
          detail: hearthBindDetail(inn.name, place) + detail.slice(prompt[0].length) };
      }
      continue;
    }
    if (step.kind === "transport" && step.zone === 1638 && step.arrival?.zone === 1638 &&
        /^Take the lift to (North|West) lift (upper|lower) landing$/.test(step.title)) {
      detail = detail.replace("Select Done after stepping off at the destination platform", "Walk off at the destination");
    } else if (step.kind === "train" && step.npcId && /^Review .+ training with .+$/.test(step.title)) {
      detail = detail.replace("Mark this visit done after choosing your lessons.", "Close the trainer window to continue.");
    }
    if (detail !== step.detail) (fixed ??= steps.slice())[i] = { ...step, detail };
  }
  return fixed ?? steps;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isStoredProfile(value: unknown): value is CharacterProfile {
  return isRecord(value) && typeof value.name === "string"
    && Number.isInteger(value.race) && Number.isInteger(value.class) && Number.isInteger(value.level)
    && Number.isFinite(value.xp) && Array.isArray(value.questsDone) && Array.isArray(value.questLog)
    && Array.isArray(value.professions) && (value.source === "addon" || value.source === "manual");
}

const savedLootSites = new Map(savedSites.flatMap(site => site.quests.map(id => [`${id}/${site.kind ?? "collect"}`, site] as const)));

function repairLootWaypoints(steps: GuideStep[]): GuideStep[] {
  let repaired: GuideStep[] | undefined;
  for (const [i, step] of steps.entries()) {
    if (!step.questId || (step.objectiveRefs?.length ?? 0) > 1) continue;
    if (step.questId === 2478 && step.kind === "collect" && step.title === "Collect Silixiz's Tower Key" &&
      step.detail === "Loot from Foreman Silixiz · Quest: Mission: Possible But Not Probable" &&
      step.zone === 17 && step.x === 54.8 && step.y === 5.97 && (!step.npcId || step.npcId === 7287) &&
      (!step.npcName || step.npcName === "Foreman Silixiz") && (step.objectiveIndex == null || step.objectiveIndex === 5) &&
      (!step.objectiveRefs?.length || step.objectiveRefs.every(r => r.questId === 2478 && r.index === 5))) {
      repaired ??= steps.slice();
      repaired[i] = { ...repaired[i], title: "Pickpocket Silixiz's Tower Key",
        detail: "Use Stealth and Pick Pocket on Foreman Silixiz · Quest: Mission: Possible But Not Probable",
        npcId: 7287, npcName: "Foreman Silixiz", minCombatLevel: undefined, xp: undefined };
      continue;
    }
    const site = savedLootSites.get(`${step.questId}/${step.kind}`);
    if (!site || step.kind !== (site.kind ?? "collect") || typeof step.detail !== "string") continue;
    // Earlier versions moved these pins without filling in the loot NPC.
    if (site.oldNpcId && (step.npcId !== site.npcId || step.npcName !== site.npc) &&
      step.zone === site.zone && step.x === site.x && step.y === site.y &&
      step.detail.startsWith(`Loot from ${site.npc} · Quest: `)) {
      if ((!step.npcId || step.npcId === site.oldNpcId || step.npcId === site.npcId) &&
        (!step.npcName || step.npcName === site.oldNpc || step.npcName === site.npc)) {
        repaired ??= steps.slice();
        repaired[i] = { ...repaired[i], npcId: site.npcId, npcName: site.npc };
      }
      continue;
    }
    if (site.oldNpcId && ((step.npcId && step.npcId !== site.oldNpcId) || (step.npcName && step.npcName !== site.oldNpc))) continue;
    let detail;
    if (site.oldDetail) {
      if (step.title !== site.title || step.detail !== site.oldDetail || (step.npcId && step.npcId !== site.npcId) ||
        (step.npcName && step.npcName !== site.npc) || (site.item && step.sourceItem !== site.item) ||
        (step.objectiveIndex != null && step.objectiveIndex !== site.objective) ||
        step.objectiveRefs?.some(ref => ref.questId !== step.questId || ref.index !== site.objective ||
          (ref.name && ref.name !== site.objectiveName))) continue;
      detail = site.instruction;
    } else if (site.kind === "accept") {
      const generated = `Kill ${site.oldNpc}, loot the quest starter, then use it to accept the quest`;
      if (step.title !== site.title || (step.detail !== generated && step.detail !== "For Blackrock Spire · " + generated) ||
        (step.npcId && step.npcId !== site.npcId) || (step.sourceItem && step.sourceItem !== site.item)) continue;
      detail = step.detail + " · " + site.instruction;
    } else {
      if (!step.detail.startsWith(`Loot from ${site.oldNpc} · Quest: `) ||
        (site.minItems && Number(step.title.match(/×(\d+)$/)?.[1] ?? 0) < site.minItems)) continue;
      detail = step.detail.replace(`Loot from ${site.oldNpc}`, `Loot from ${site.npc}`);
    }
    const atOldPin = (point: Pick<GuideStep, "zone" | "x" | "y"> | undefined) =>
      point?.zone === (site.oldZone ?? site.zone) && ((point.x === site.oldX && point.y === site.oldY) ||
        site.alternateOldPins?.some(([x, y]) => point.x === x && point.y === y));
    if (!atOldPin(step)) continue;
    const destination = { zone: site.zone, x: site.x, y: site.y, z: site.z };
    repaired ??= steps.slice();
    repaired[i] = { ...repaired[i], ...destination, ...(site.zoneName && { zoneName: site.zoneName }),
      ...((site.oldNpcId || site.oldDetail) && { npcId: site.npcId, npcName: site.npc }), ...(site.newTitle && { title: site.newTitle }),
      detail,
      ...(site.minCombatLevel && { minCombatLevel: Math.max(site.minCombatLevel, step.minCombatLevel ?? 0) }), walkPath: undefined };
    // A separate travel card can own the pin, or a flight can own just the walk after landing.
    const before = repaired[i - 1];
    if (before) {
      const movedPin = before.kind === "travel" && atOldPin(before) &&
        (!site.oldZoneName || before.title === `Travel to ${site.oldZoneName}`);
      const movedDestination = atOldPin(before.journeyDestination);
      if (movedPin || movedDestination || (!before.journeyDestination && before.arrivalPath)) {
        repaired[i - 1] = { ...before, arrivalPath: undefined,
          ...(movedPin && { ...destination, walkPath: undefined,
            ...(site.zoneName && { zoneName: site.zoneName, title: `Travel to ${site.originName}`,
              ...(typeof before.detail === "string" && { detail: before.detail.replace(/^(From .+?) · about [\d.]+ min$/, "$1") }) }) }),
          ...(movedDestination && { journeyDestination: destination }) };
        if ((movedPin || movedDestination) && atOldPin(step.walkFrom)) repaired[i].walkFrom = destination;
      }
    }
    const after = repaired[i + 1];
    if (after && (!after.walkFrom || atOldPin(after.walkFrom))) {
      const oldOrigin = site.oldZoneName && after.kind === "travel" && typeof after.detail === "string" &&
        after.detail.replace(/ · about [\d.]+ min$/, "") === `From ${site.oldZoneName}`;
      repaired[i + 1] = { ...after, walkPath: undefined, walkFrom: after.walkFrom && destination,
        ...(oldOrigin && { detail: `From ${site.originName}` }) };
    }
  }
  return repaired ?? steps;
}

/** Old planners filled a missing coordinate with 50 when using an item from bags. */
function repairInitialBagPickups(steps: GuideStep[], profile: Pick<CharacterProfile, "zone" | "x" | "y">): GuideStep[] {
  if (profile.zone == null || (profile.x != null && profile.y != null)) return steps;
  const atPlaceholder = (position?: { zone?: number; x?: number; y?: number }) =>
    position?.zone === profile.zone && position?.x === (profile.x ?? 50) && position?.y === (profile.y ?? 50);
  let count = 0;
  while (count < steps.length && isCarriedQuestPickup(steps[count]) && atPlaceholder(steps[count])) count++;
  if (!count) return steps;
  const repaired = steps.slice();
  for (let i = 0; i < count; i++) repaired[i] = { ...steps[i], x: undefined, y: undefined, z: undefined,
    travelMinutes: undefined, walkFrom: undefined, walkPath: undefined };
  const next = steps[count];
  if (next && atPlaceholder(next.walkFrom)) repaired[count] = { ...next, walkFrom: undefined, walkPath: undefined };
  return repaired;
}

/** Version-one exports used the product name as their format tag. Identify older files by
 * the Forever guide schema and, for a library or backup, its own matching namespace. */
export function readGuideFile(value: unknown, expectedFormat?: string): Guide | null {
  if (!isRecord(value) || typeof value.format !== "string" || !/^[a-z][a-z0-9-]*$/.test(value.format)
    || (expectedFormat !== undefined && value.format !== expectedFormat)
    || value.version !== 1 || value.edition !== "forever" || typeof value.id !== "string" || !value.id
    || typeof value.name !== "string" || typeof value.createdAt !== "string"
    || (value.startPosition !== undefined && !isStartPosition(value.startPosition))
    || !Number.isFinite(Date.parse(value.createdAt)) || !isStoredProfile(value.character)) return null;
  if ((value.editedCopy !== undefined && value.editedCopy !== true) ||
      (value.editedFromId !== undefined && (typeof value.editedFromId !== "string" || !value.editedCopy))) return null;
  const prefs = value.preferences, summary = value.summary;
  const search = value.generationSettings;
  if (search !== undefined && (!isRecord(search)
    || typeof search.workers !== "number" || !Number.isInteger(search.workers) || search.workers < 1 || search.workers > 12
    || typeof search.budgetMs !== "number" || search.budgetMs < 10000 || search.budgetMs > 1800000 || search.budgetMs % 10000 !== 0
    || (search.startingFlightPoint !== undefined && (typeof search.startingFlightPoint !== "number"
      || !Number.isSafeInteger(search.startingFlightPoint) || search.startingFlightPoint <= 0)))) return null;
  if (!isRecord(prefs) || !validTrainingPreferences(prefs) || !validQuestPickupSettings(prefs)
    || !Number.isInteger(prefs.targetLevel) || !Array.isArray(prefs.professions)
    || !Array.isArray(prefs.preferredZones) || !Array.isArray(prefs.excludedZones)
    || !isRecord(summary) || !Number.isInteger(summary.startLevel) || !Number.isInteger(summary.targetLevel)
    || !Number.isInteger(summary.questCount) || !Number.isFinite(summary.estimatedMinutes)
    || !Array.isArray(summary.zones) || !summary.zones.every(isRecord)
    || !Array.isArray(summary.professions) || !Array.isArray(summary.levelCurve) || !summary.levelCurve.every(isRecord)
    || !isRecord(summary.xpBreakdown) || !Number.isFinite(summary.xpBreakdown.quests)
    || !Array.isArray(value.steps) || !value.steps.every(step => isRecord(step)
      && typeof step.id === "string" && typeof step.kind === "string" && typeof step.title === "string"
      && (step.professionProgress === undefined || (step.kind === "profession" || step.kind === "train") && validProfessionProgress(step.professionProgress))
      && (step.personalNote === undefined || typeof step.personalNote === "string" && step.personalNote.length <= 2000)
      && (step.trainerLesson === undefined || isRecord(step.trainerLesson) &&
        [step.trainerLesson.trainerId, step.trainerLesson.spellId].every(n => typeof n === "number" && Number.isSafeInteger(n) && n > 0))
      && (step.vendorPurchase === undefined || isRecord(step.vendorPurchase) &&
        [step.vendorPurchase.npcId, step.vendorPurchase.itemId, step.vendorPurchase.bagTarget].every(n => typeof n === "number" && Number.isSafeInteger(n) && n > 0))
      && Number.isInteger(step.zone) && typeof step.zoneName === "string"
      && (!isRecord(step.shoppingItem) || step.shoppingItem.bundleItems === undefined ||
        validBundleItems(step.shoppingItem.bundleItems, step.shoppingItem.id, step.shoppingItem.bagTarget)))) return null;
  const guide = { ...value, format: "questrelay" } as Guide;
  guide.steps = repairInitialBagPickups(repairLootWaypoints(guide.steps), guide.startPosition ?? guide.character);
  guide.steps = refreshActionPrompts(repairSavedPassengerStops(guide.steps));
  return guide;
}
