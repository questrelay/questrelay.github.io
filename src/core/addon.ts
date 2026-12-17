import { validProfessionProgress } from "./trainingPreferences";
import { version as appVersion } from "../../package.json";
import { deflateSync, Inflate, inflateSync, strToU8 } from "fflate";
import type { CharacterProfile, Dataset, Guide, GuideProgress, GuideStep, QuestLogEntry } from "./types";
import { STEP_KINDS } from "./types";
import { isPlayerGuid, makeId, sanitizeProfile, stepTravelDetail } from "./guide";
import { decodeBundleItems } from "./questBundleItems";
import { checkedWalkPath } from "./addonWalks";
import { checkedFarmInfo } from "./addonFarms";
import type { QuestItemRequirements } from "./questItems";
import { carriedQuestId, mandatoryQuestHistory, questObjectiveProgress, questsNamed } from "./questInventory";
import { readGuideFile, refreshActionPrompts } from "./guideFile";
import { restoreAddonRoute } from "./addonRoute";
import { packPlannerSnapshot, unpackPlannerSnapshot } from "./addonSnapshot";

/** LibDeflate's printable alphabet, used by the addon to decode the string. */
const PRINT_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
const PRINT_INDEX = new Map([...PRINT_ALPHABET].map((char, index) => [char, index]));
const COMPRESSED_PREFIX = "QRZ1:";
const SHARED_PREFIX = "QRZ2:";
const PROFILE_PREFIX = "QRPZ1:";
const MAX_PROFILE_BYTES = 4 * 1024 * 1024;
const MAX_ROUTE_BYTES = 32 * 1024 * 1024;

/** LibDeflate's EncodeForPrint: 3 bytes as 4 characters of 6 bits, low bits first. */
export function encodeForPrint(bytes: Uint8Array): string {
  const out: string[] = [];
  let index = 0;
  for (; index + 2 < bytes.length; index += 3) {
    const value = bytes[index] + bytes[index + 1] * 256 + bytes[index + 2] * 65536;
    out.push(
      PRINT_ALPHABET[value % 64],
      PRINT_ALPHABET[Math.floor(value / 64) % 64],
      PRINT_ALPHABET[Math.floor(value / 4096) % 64],
      PRINT_ALPHABET[Math.floor(value / 262144) % 64],
    );
  }
  let cache = 0;
  let bits = 0;
  for (; index < bytes.length; index += 1) {
    cache += bytes[index] * 2 ** bits;
    bits += 8;
  }
  while (bits > 0) {
    out.push(PRINT_ALPHABET[cache % 64]);
    cache = Math.floor(cache / 64);
    bits -= 6;
  }
  return out.join("");
}

/** LibDeflate's DecodeForPrint. Throws when the text holds a character outside the alphabet. */
export function decodeForPrint(text: string): Uint8Array {
  const value = text.replace(/^[\s\0-\x1f]+|[\s\0-\x1f]+$/g, "");
  const out: number[] = [];
  let index = 0;
  for (; index + 3 < value.length; index += 4) {
    const a = PRINT_INDEX.get(value[index]);
    const b = PRINT_INDEX.get(value[index + 1]);
    const c = PRINT_INDEX.get(value[index + 2]);
    const d = PRINT_INDEX.get(value[index + 3]);
    if (a === undefined || b === undefined || c === undefined || d === undefined) {
      throw new Error("This guide string contains characters that are not part of the format.");
    }
    const cache = a + b * 64 + c * 4096 + d * 262144;
    out.push(cache % 256, Math.floor(cache / 256) % 256, Math.floor(cache / 65536) % 256);
  }
  let cache = 0;
  let bits = 0;
  for (; index < value.length; index += 1) {
    const digit = PRINT_INDEX.get(value[index]);
    if (digit === undefined) {
      throw new Error("This guide string contains characters that are not part of the format.");
    }
    cache += digit * 2 ** bits;
    bits += 6;
  }
  while (bits >= 8) {
    out.push(cache % 256);
    cache = Math.floor(cache / 256);
    bits -= 8;
  }
  return Uint8Array.from(out);
}

function inflatePrintable(text: string, out?: Uint8Array): Uint8Array {
  return inflateSync(decodeForPrint(text.replace(/\s+/g, "")), { out });
}

function compressPrintable(text: string): string {
  return encodeForPrint(deflateSync(strToU8(text), { level: 9 }));
}

// LibDeflate's Adler32, over the printable body so WoW can check both parts
// while leaving the planner-only data compressed.
function guideChecksum(body: string): string {
  let a = 1, b = 0;
  for (let i = 0; i < body.length; i++) {
    a = (a + body.charCodeAt(i)) % 65521;
    b = (b + a) % 65521;
  }
  return (b * 65536 + a).toString(16).padStart(8, "0");
}

function packGuide(guide: Guide, withPlannerSnapshot: boolean, progress?: GuideProgress) {
  const rows = encodeGuideText(guide, false, progress);
  const packedRows = compressPrintable(rows);
  const game = wrap(COMPRESSED_PREFIX + packedRows);
  if (!withPlannerSnapshot) return { game };
  const residual = packPlannerSnapshot(guide, parseGuideRows(rows).steps);
  const body = packedRows + "." + compressPrintable(residual);
  return { game, full: wrap(SHARED_PREFIX + guideChecksum(body) + ":" + body) };
}

export function encodeGuide(guide: Guide, withPlannerSnapshot = true, progress?: GuideProgress): string {
  const { game, full } = packGuide(guide, withPlannerSnapshot, progress);
  return full ?? game;
}

// Leave room for the numbered header and line breaks in a 50k paste.
const PART_SIZE = 48_000;

export function addonClipboard(guide: Guide, progress?: GuideProgress) {
  const { game, full } = packGuide(guide, true, progress);
  return full && full.length > PART_SIZE ? { text: game, full } : { text: full ?? game };
}

/** Part boundaries are independent of step boundaries. WoW verifies every
 * paste and the complete string before passing it to the regular importer. */
export function addonStringParts(text: string): string[] {
  const value = text.replace(/\s/g, "");
  const id = guideChecksum(value);
  const count = Math.ceil(value.length / PART_SIZE);
  return Array.from({ length: count }, (_, i) => {
    const part = value.slice(i * PART_SIZE, (i + 1) * PART_SIZE);
    return wrap(`QRC1:${id}:${i + 1}:${count}:${guideChecksum(part)}:${part}`);
  });
}

/** WoW's EditBox wraps a very long single line slowly; the importer ignores the breaks. */
function wrap(text: string, width = 200): string {
  const lines: string[] = [];
  for (let index = 0; index < text.length; index += width) lines.push(text.slice(index, index + width));
  return lines.join("\n");
}

function objectiveRefs(step: GuideStep): NonNullable<GuideStep["objectiveRefs"]> {
  // Older batches stored only their primary objective. Keep title matching for those.
  const refs = step.objectiveRefs ?? (!step.group && step.questId && step.objectiveIndex
    ? [{ questId: step.questId, index: step.objectiveIndex }] : []);
  return refs.filter(ref => Number.isSafeInteger(ref.questId) && ref.questId > 0 && Number.isSafeInteger(ref.index) && ref.index > 0);
}

function mapCoordinate(value: number | string | undefined): number | undefined {
  if (value == null || (typeof value === "string" && value.trim() === "")) return undefined;
  const n = Number(value);
  return n >= 0 && n <= 100 ? n : undefined;
}

function checkedLanding(point: GuideStep["arrival"]) {
  if (!point || !Number.isSafeInteger(point.zone) || point.zone <= 0 ||
    !point.mapID || !Number.isSafeInteger(point.mapID) || point.mapID < 1) return;
  const x = mapCoordinate(point.x), y = mapCoordinate(point.y);
  if (x != null && y != null) return { zone: point.zone, mapID: point.mapID, x, y };
}

function decodeLanding(field?: string) {
  const values = field?.match(/^(\d+):(\d+):(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  if (values) return checkedLanding({ zone: Number(values[1]), mapID: Number(values[2]), x: Number(values[3]), y: Number(values[4]) });
}

function guideLevel(value: number | string | undefined): number | undefined {
  const level = Number(value);
  return Number.isInteger(level) && level >= 1 && level <= 60 ? level : undefined;
}

function deliveryCount(kind: string, quest: number | undefined, count: number | undefined): number | undefined {
  return kind === "reputation" && quest != null && quest > 0 && count != null && Number.isSafeInteger(count) && count > 0
    ? count : undefined;
}

function routePayment(step: GuideStep): number | undefined {
  const handIn = (step.kind === "turnin" || step.kind === "reputation") && step.handInCopper != null && step.handInCopper < 0
    ? -step.handInCopper * (step.deliveryCount ?? 1) : undefined;
  const value = (step.kind === "fly" ? step.fareCopper : step.vendorCopper ?? step.ridingFee ?? handIn) ?? step.routePaymentCopper;
  return value != null && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function escapeFieldName(value: string): string {
  return value.replace(/[%,:~\r\n]/g, char => "%" + char.charCodeAt(0).toString(16).padStart(2, "0"));
}

function unescapeFieldName(value: string): string {
  return value.replace(/%([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function checkedDungeonRewards(rewards: GuideStep["questRewards"]): GuideStep["questRewards"] {
  if (!Array.isArray(rewards) || !rewards.length) return;
  const ids = new Set<number>();
  for (const reward of rewards) {
    if (!reward || !Number.isSafeInteger(reward.id) || reward.id <= 0 || ids.has(reward.id) ||
        !Number.isSafeInteger(reward.xp) || reward.xp < 0 || !Number.isSafeInteger(reward.money) ||
        typeof reward.name !== "string" || !reward.name.trim()) return;
    ids.add(reward.id);
  }
  return rewards;
}

function decodeDungeonRewards(field?: string): GuideStep["questRewards"] {
  if (!field) return;
  const rewards = [];
  for (const value of field.split(",")) {
    const match = /^(\d+):(\d+):(-?\d+):(.+)$/.exec(value);
    if (!match) return;
    rewards.push({ id: Number(match[1]), xp: Number(match[2]), money: Number(match[3]), name: unescapeFieldName(match[4]) });
  }
  return checkedDungeonRewards(rewards);
}

function checkedReputationTarget(target: GuideStep["reputationTarget"]): GuideStep["reputationTarget"] {
  if (target && Number.isSafeInteger(target.faction) && target.faction > 0 &&
      Number.isInteger(target.points) && target.points >= -42000 && target.points <= 42999 &&
      typeof target.name === "string" && target.name.trim()) return target;
}

function checkedKillGroups(groups: GuideStep["killGroups"]): GuideStep["killGroups"] {
  if (!Array.isArray(groups) || !groups.length) return;
  const seen = new Set<number>();
  for (const group of groups) {
    if (!group || !Number.isFinite(group.repPerKill) || group.repPerKill <= 0 ||
        !Array.isArray(group.npcIds) || !group.npcIds.length) return;
    for (const id of group.npcIds) {
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return;
      seen.add(id);
    }
  }
  return groups;
}

function decodeKillGroups(field: string | undefined): GuideStep["killGroups"] {
  if (!field) return;
  const groups = [];
  for (const row of field.split(",")) {
    if (!/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?::\d+)+$/.test(row)) return;
    const [repPerKill, ...npcIds] = row.split(":").map(Number);
    groups.push({ repPerKill, npcIds });
  }
  return checkedKillGroups(groups);
}

/** Compact, line-oriented text the addon can parse without a JSON library. */
export function encodeGuideText(guide: Guide, withPlannerSnapshot = false, progress?: GuideProgress): string {
  const header = ["QR1", clean(guide.name), guide.summary.startLevel, guide.summary.targetLevel, guide.steps.length];
  if (withPlannerSnapshot) header.push(plannerSnapshot(guide));
  if (guide.editedCopy && progress?.guideId === guide.id) {
    const completed = new Set(progress.completed);
    header[5] ??= "";
    header[6] = JSON.stringify({ completed: progress.completed, currentStepId: progress.currentStepId }).replace(/~/g, "\\u007e");
    // The game reads positional indices without needing a JSON parser.
    const cursor = guide.steps.findIndex(step => step.id === progress.currentStepId) + 1;
    header[7] = [cursor, ...guide.steps.flatMap((s, i) => completed.has(s.id) ? [i + 1] : [])].join(",");
  }
  if (guide.editedCopy || guide.steps.some(s => s.personalNote || s.professionProgress || s.trainerLesson || s.vendorPurchase || s.dungeonId)) {
    header[5] ??= "";
    header[6] ??= "";
    header[7] ??= "";
    header[8] = guide.editedCopy ? "copy1" : "notes1";
  }
  // Older addons ignore the optional field after the snapshot, progress and notes.
  header[9] = GUIDE_ADDON_VERSION;
  const lines = guide.steps.map((step) => {
    const rep = checkedReputationTarget(step.reputationTarget);
    const landing = (step.kind === "transport" || step.kind === "fly") && checkedLanding(step.arrival);
    const fields = [
      clean(step.id),
      clean(step.kind),
      String(step.zone),
      clean(step.zoneName),
      mapCoordinate(step.x) ?? "",
      mapCoordinate(step.y) ?? "",
      String(step.questId ?? 0),
      clean(step.questName ?? ""),
      clean(step.title),
      clean(stepTravelDetail(step)),
      String(step.xp ?? 0),
      step.optional ? "1" : "0",
      String(step.flightTo ?? 0),
      String(step.npcId ?? 0),
      clean(step.npcName ?? ""),
      String(step.sourceItem ?? 0),
      objectiveRefs(step).map(ref => {
        const name = ref.name && escapeFieldName(ref.name);
        return `${ref.questId}:${ref.index}${name ? ":" + name : ""}`;
      }).join(","),
      guideLevel(step.level) ?? "",
      guideLevel(step.minCombatLevel) ?? "",
      step.shoppingItem ? [step.shoppingItem.id, step.shoppingItem.bagTarget, step.shoppingItem.quantity].filter(n => n != null).join(":") : "",
      step.killTarget ?? "",
      step.killTargets?.map(mob => `${mob.npcId}:${mob.count}:${escapeFieldName(mob.npcName)}`).join(",") ?? "",
      rep ? `${rep.faction}:${rep.points}:${escapeFieldName(rep.name)}` : "",
      checkedKillGroups(step.killGroups)?.map(g => [g.repPerKill, ...g.npcIds].join(":")).join(",") ?? "",
      checkedWalkPath(step.walkPath) ?? "",
      checkedWalkPath(step.arrivalPath) ?? "",
      checkedFarmInfo(step.farmInfo) ?? "",
      step.kind === "dungeon" ? checkedDungeonRewards(step.questRewards)?.map(reward =>
        `${reward.id}:${reward.xp}:${reward.money}:${escapeFieldName(reward.name)}`).join(",") ?? "" : "",
      landing ? [landing.zone, landing.mapID, landing.x, landing.y].join(":") : "",
      step.shoppingItem?.perObjectiveCredit ?? "",
      step.kind === "fly" && step.observedFare ? step.fareCopper ?? "" : "",
      step.kind === "fly" && step.observedFare ? "" : routePayment(step) ?? "",
      deliveryCount(step.kind, step.questId, step.deliveryCount) ?? "",
      step.shoppingItem?.bundleItems?.map(row => [row.id, row.count, row.result].filter(n => n != null).join(":")).join(",") ?? "",
      step.kind === "travel" && step.walkOnly ? "1" : "",
      step.kind === "dungeon" ? step.dungeonId ?? "" : "",
      step.trainerLesson ? [step.trainerLesson.trainerId, step.trainerLesson.spellId].join(":") : "",
      step.vendorPurchase ? [step.vendorPurchase.npcId, step.vendorPurchase.itemId, step.vendorPurchase.bagTarget].join(":") : "",
      step.personalNote ? "!" + escapeFieldName(step.personalNote) + "!" : "",
      step.professionProgress ? [step.professionProgress.id, step.professionProgress.skill ? "skill" : "cap", step.professionProgress.skill ?? step.professionProgress.cap].join(":") : "",
    ];
    while (fields.length > 20 && fields.at(-1) === "") fields.pop();
    return fields.join("~");
  });
  return [header.join("~"), ...lines].join("\n");
}

function plannerSnapshot(guide: Guide): string {
  // JSON already escapes CR/LF. Escape the field separator so the addon can
  // retain this single opaque header field without parsing the planner schema.
  return JSON.stringify(guide).replace(/~/g, "\\u007e");
}

export function decodeGuide(text: string) {
  return parseAddonGuide(text);
}

/** The browser import is an explicit transfer of a playable guide, including
 * any planner settings and progress recorded by the exporting addon. */
export function readAddonRoute(text: string) {
  return restoreAddonRoute(parseAddonGuide(text, MAX_ROUTE_BYTES));
}

/** Recognize the envelope without unpacking a large route on each keystroke. */
export function isAddonGuideString(text: string): boolean {
  return /^\s*(?:QRZ[12]:|QR1~|WAYZ1:|WAY1~)/.test(text);
}

function parseAddonGuide(text: string, maxBytes?: number) {
  let value = text.trim();
  if (maxBytes && value.length > maxBytes * 2) throw new Error("The guide string is too large to import.");
  if (value.startsWith(SHARED_PREFIX)) return parseSharedGuide(value, maxBytes);
  const compressed = [COMPRESSED_PREFIX, "WAYZ1:"].find(prefix => value.startsWith(prefix));
  if (compressed) {
    try {
      const bytes = inflatePrintable(value.slice(compressed.length), maxBytes ? new Uint8Array(maxBytes + 1) : undefined);
      if (maxBytes && bytes.length > maxBytes) throw new Error();
      value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("This guide string is damaged or incomplete.");
    }
  }
  if (maxBytes && value.length > maxBytes) throw new Error("The guide string is too large to import.");
  const route = parseGuideRows(value, maxBytes);
  // /qr export wraps the original clipboard packet in the latest playable rows
  // and progress. Rebuild the snapshot against the original, immutable rows.
  if (route.plannerSnapshot?.startsWith(SHARED_PREFIX)) {
    route.plannerSnapshot = parseSharedGuide(route.plannerSnapshot, maxBytes).plannerSnapshot;
  }
  return route;
}

function inflateGuidePart(encoded: string, budget: number) {
  const packed = decodeForPrint(encoded);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  let size = 0;
  const inflater = new Inflate((bytes, final) => {
    size += bytes.length;
    if (size > budget) throw new Error();
    chunks.push(decoder.decode(bytes, { stream: !final }));
  });
  // Bound the output produced between size checks without reserving the
  // maximum route size for every import.
  for (let pos = 0; pos < packed.length; pos += 8192) {
    const end = Math.min(pos + 8192, packed.length);
    inflater.push(packed.subarray(pos, end), end === packed.length);
  }
  return { text: chunks.join(""), size };
}

function parseSharedGuide(text: string, maxBytes?: number) {
  const limit = maxBytes ?? MAX_ROUTE_BYTES;
  if (text.length > limit * 2) throw new Error("The guide string is too large to import.");
  const compact = text.slice(SHARED_PREFIX.length).replace(/\s+/g, "");
  const body = compact.slice(9);
  const dot = body.indexOf(".");
  if (compact[8] !== ":" || dot < 1 || dot === body.length - 1 || dot !== body.lastIndexOf(".") ||
      guideChecksum(body) !== compact.slice(0, 8)) throw new Error("This guide string is damaged or incomplete.");
  let rows: string, residual: string;
  try {
    const playable = inflateGuidePart(body.slice(0, dot), limit);
    rows = playable.text;
    residual = inflateGuidePart(body.slice(dot + 1), limit - playable.size).text;
  } catch {
    throw new Error("This guide string is damaged, incomplete or too large.");
  }
  const route = parseGuideRows(rows, maxBytes, true);
  route.plannerSnapshot = JSON.stringify(unpackPlannerSnapshot(residual, route.steps));
  return route;
}

function parseGuideRows(value: string, maxBytes?: number, shared = false) {
  const lines = value.trim().split(/\r?\n/).filter(Boolean);
  const header = lines.shift()?.split("~") ?? [];
  if (shared && (header[0] !== "QR1" || !header[4] || header[5])) throw new Error("This guide contains invalid playable rows.");
  if (header[0] !== "QR1" && header[0] !== "WAY1") throw new Error("Paste a guide string exported from Quest Relay.");
  if (maxBytes && (!guideLevel(header[2]) || !guideLevel(header[3]))) {
    throw new Error("The guide contains an invalid start or target level.");
  }
  if (header[4] != null && (!/^\d+$/.test(header[4]) || Number(header[4]) !== lines.length)) {
    throw new Error("The guide string is incomplete. Copy and paste the whole guide again.");
  }
  const seen = new Set<string>();
  const steps: GuideStep[] = lines
    .map((line, index) => {
      const fields = line.split("~");
      if (fields.length < 10 || (header[4] != null && (!fields[0] || !fields[1]))) {
        throw new Error("The guide contains an incomplete step.");
      }
      const stepId = fields[0] || `s${index + 1}`;
      if (seen.has(stepId)) throw new Error("The guide contains duplicate step IDs.");
      seen.add(stepId);
      const refs = (fields[16] ?? "").split(",").flatMap(pair => {
        const match = /^(\d+):(\d+)(?::(.*))?$/.exec(pair);
        if (!match) return [];
        const questId = Number(match[1]);
        const index = Number(match[2]);
        const name = match[3] && unescapeFieldName(match[3]);
        return questId > 0 && index > 0 && Number.isSafeInteger(questId) && Number.isSafeInteger(index) ? [{ questId, index, name }] : [];
      });
      const [, kind, zone, zoneName, x, y, questId, questName, title, detail, xp, optional, flightTo, npcId, npcName, sourceItem] = fields;
      if (maxBytes && (!STEP_KINDS.includes(kind as GuideStep["kind"]) || !/^\d+$/.test(zone) ||
          !Number.isSafeInteger(Number(zone)) || (xp && (!Number.isSafeInteger(Number(xp)) || Number(xp) < 0)) ||
          (fields[17] && !guideLevel(fields[17])) || (fields[18] && !guideLevel(fields[18])))) {
        throw new Error("The guide contains an invalid step type, zone, XP amount or level.");
      }
      const [item, bagTarget, quantity] = (fields[19] ?? "").split(":").map(Number);
      const perCredit = Number(fields[29]);
      const dungeonId = Number(fields[35]);
      const lesson = parsePositiveFields(fields[36], 2);
      const purchase = parsePositiveFields(fields[37], 3);
      const goal = /^(\d+):(skill|cap):(\d+)$/.exec(fields[39] ?? "");
      const professionProgress = goal && { id: Number(goal[1]), [goal[2]]: Number(goal[3]) };
      if (fields[39] && (!(kind === "profession" || kind === "train") || !validProfessionProgress(professionProgress))) {
        throw new Error("The guide contains an invalid profession target.");
      }
      const note = fields[38]?.startsWith("!") && fields[38].endsWith("!") && unescapeFieldName(fields[38].slice(1, -1));
      if (note && note.length > 2000) throw new Error("A step note exceeds 2,000 characters.");
      const bundleItems = decodeBundleItems(fields[33], item, bagTarget);
      const quote = kind === "fly" && /^\d+$/.test(fields[30] ?? "") ? Number(fields[30]) : undefined;
      const killTarget = Number(fields[20]);
      const killTargets = (fields[21] ?? "").split(",").flatMap(pair => {
        const match = /^(\d+):(\d+):(.+)$/.exec(pair);
        if (!match) return [];
        const npcId = Number(match[1]), count = Number(match[2]);
        return Number.isSafeInteger(npcId) && npcId > 0 && Number.isSafeInteger(count) && count > 0
          ? [{ npcId, count, npcName: unescapeFieldName(match[3]) }] : [];
      });
      const rep = /^(\d+):(-?\d+):(.+)$/.exec(fields[22] ?? "");
      return {
        id: stepId,
        kind: (kind || "note") as GuideStep["kind"],
        ...(kind === "dungeon" && Number.isSafeInteger(dungeonId) && dungeonId > 0 && { dungeonId }),
        ...(lesson && { trainerLesson: { trainerId: lesson[0], spellId: lesson[1] } }),
        ...(purchase && { vendorPurchase: { npcId: purchase[0], itemId: purchase[1], bagTarget: purchase[2] } }),
        ...(note && { personalNote: note }),
        ...(professionProgress && { professionProgress }),
        zone: Number(zone) || 0,
        zoneName: zoneName || "Azeroth",
        x: mapCoordinate(x),
        y: mapCoordinate(y),
        questId: Number(questId) || undefined,
        questName: questName || undefined,
        title: title || "Step",
        detail: detail || undefined,
        xp: Number(xp) || undefined,
        optional: optional === "1",
        deliveryCount: /^\d+$/.test(fields[32] ?? "") ? deliveryCount(kind, Number(questId), Number(fields[32])) : undefined,
        routePaymentCopper: quote != null && Number.isSafeInteger(quote) && quote < 2147483648 ? quote :
          /^\d+$/.test(fields[31] ?? "") && Number.isSafeInteger(Number(fields[31])) ? Number(fields[31]) : undefined,
        flightTo: Number(flightTo) || undefined,
        npcId: Number(npcId) || undefined,
        npcName: npcName || undefined,
        killTarget: Number.isSafeInteger(killTarget) && killTarget > 0 ? killTarget : undefined,
        killTargets: killTargets.length ? killTargets : undefined,
        killGroups: decodeKillGroups(fields[23]),
        walkPath: checkedWalkPath(fields[24]),
        ...(kind === "travel" && fields[34] === "1" && { walkOnly: true }),
        arrivalPath: checkedWalkPath(fields[25]),
        farmInfo: checkedFarmInfo(fields[26]),
        questRewards: kind === "dungeon" ? decodeDungeonRewards(fields[27]) : undefined,
        arrival: kind === "transport" || kind === "fly" ? decodeLanding(fields[28]) : undefined,
        ...(quote != null && Number.isSafeInteger(quote) && quote < 2147483648 && { observedFare: true as const, fareCopper: quote }),
        reputationTarget: rep ? checkedReputationTarget({
          faction: Number(rep[1]), points: Number(rep[2]), name: unescapeFieldName(rep[3]),
        }) : undefined,
        sourceItem: Number(sourceItem) || undefined,
        level: guideLevel(fields[17]),
        minCombatLevel: guideLevel(fields[18]),
        shoppingItem: Number.isSafeInteger(item) && item > 0 && Number.isSafeInteger(bagTarget) && bagTarget > 0
          ? { id: item, bagTarget, ...(bundleItems && { bundleItems }), quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : undefined,
            perObjectiveCredit: Number.isFinite(perCredit) && perCredit > 0 ? perCredit : undefined } : undefined,
        objectiveRefs: refs.length ? refs : undefined,
      };
    });
  return {
    name: header[1] || "Imported guide",
    startLevel: Number(header[2]) || 1,
    targetLevel: Number(header[3]) || 60,
    plannerSnapshot: header[5] || undefined,
    progressJson: header[6] || undefined,
    editedCopy: header[8] === "copy1" || /^\d+(?:,\d+)*$/.test(header[7] ?? ""),
    noteMetadata: header[8] === "copy1" || header[8] === "notes1",
    steps: refreshActionPrompts(steps),
  };
}

function parsePositiveFields(field: string | undefined, length: number) {
  if (!field || !/^\d+(?::\d+)*$/.test(field)) return;
  const values = field.split(":").map(Number);
  return values.length === length && values.every(n => Number.isSafeInteger(n) && n > 0) ? values : undefined;
}

function clean(value: string): string {
  return value.replace(/[~\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function luaString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, c => "\\" + String(c.charCodeAt(0)).padStart(3, "0"))}"`;
}

function luaNumber(value: number | undefined | null): string {
  return Number.isFinite(value ?? NaN) ? String(value) : "0";
}

/** The data addon the desktop app writes into the game's AddOns folder. */
export function guideToLua(guides: Guide[], activeId: string | null, progress?: Record<string, GuideProgress>, questItems?: QuestItemRequirements): string {
  const active = guides.find((g) => g.id === activeId) ?? guides[0] ?? null;
  const idsByName = new Map<string, string[]>();
  for (const guide of guides) {
    const ids = idsByName.get(guide.name);
    if (ids) ids.push(guide.id);
    else idsByName.set(guide.name, [guide.id]);
  }
  const reserved = new Set(idsByName.keys());
  const keys = new Map<string, string>();
  for (const g of guides) {
    let key = g.name;
    if (idsByName.get(key)!.length > 1) {
      key = "@route:" + g.id;
      while (reserved.has(key)) key = "@" + key;
      reserved.add(key);
    }
    keys.set(g.id, key);
  }
  const lines: string[] = [
    "-- Quest Relay generates this guide data. Manual edits will be overwritten.",
    "-- This addon is data only. The QuestRelay_Guide addon reads it.",
    `QuestRelayDataVersion = "${appVersion}"`,
    `QuestRelayGuideAddonVersion = "${GUIDE_ADDON_VERSION}"`,
    "QuestRelayActive = " + (active ? luaString(keys.get(active.id)!) : "nil"),
    "QuestRelayGuideOrder = {",
  ];
  for (const guide of guides) lines.push(`  ${luaString(keys.get(guide.id)!)},`);
  lines.push("}", "QuestRelayGuideAliases = {");
  for (const [name, ids] of idsByName) {
    if (ids.length < 2) continue;
    const aliases = ids.map(id => keys.get(id)!).sort();
    lines.push(`  [${luaString(name)}] = {${aliases.map(luaString).join(", ")}},`);
  }
  lines.push("}", "QuestRelayQuestItems = {");
  const requirements = questItems ?? {};
  for (const questId of Object.keys(requirements).map(Number).sort((a, b) => a - b)) {
    const items = requirements[questId].map(([id, count]) => `{${luaNumber(id)},${luaNumber(count)}}`).join(",");
    lines.push(`  [${questId}] = {${items}},`);
  }
  lines.push("}", "QuestRelayGuides = {");
  for (const guide of guides) {
    const done = new Set(progress?.[guide.id]?.completed ?? []);
    lines.push(`  [${luaString(keys.get(guide.id)!)}] = {`);
    lines.push(`    name = ${luaString(guide.name)},`);
    lines.push(`    libraryId = ${luaString(guide.id)},`);
    lines.push(`    id = ${luaString(guide.routeRevision ? guide.id + "/" + guide.routeRevision : guide.id)},`);
    lines.push("    stepDataVersion = 1,");
    const playerGuid = guide.character.playerGuid;
    const ownerId = isPlayerGuid(playerGuid) ? `, playerGuid = ${luaString(playerGuid)}` : "";
    lines.push(`    character = { name = ${luaString(guide.character.name)}, realm = ${luaString(guide.character.realm ?? "")}${ownerId} },`);
    lines.push(`    startLevel = ${luaNumber(guide.summary.startLevel)},`);
    lines.push(`    targetLevel = ${luaNumber(guide.summary.targetLevel)},`);
    const resume = guide.editedCopy && progress?.[guide.id]?.currentStepId;
    if (guide.editedCopy) lines.push("    editedCopy = true,");
    if (resume && guide.steps.some(s => s.id === resume)) lines.push(`    resumeStep = ${luaString(resume)},`);
    lines.push(`    plannerSnapshot = ${luaString(plannerSnapshot(guide))},`);
    lines.push(`    quests = ${luaNumber(guide.summary.questCount)},`);
    lines.push(`    minutes = ${luaNumber(guide.summary.estimatedMinutes)},`);
    lines.push("    steps = {");
    for (const step of guide.steps) {
      const refs = objectiveRefs(step);
      const shopping = step.shoppingItem;
      const rep = checkedReputationTarget(step.reputationTarget);
      const repField = rep ? `reputationTarget={faction=${rep.faction},name=${luaString(rep.name)},points=${rep.points}}, ` : "";
      const landing = (step.kind === "transport" || step.kind === "fly") && checkedLanding(step.arrival);
      const quoteField = step.kind === "fly" && step.observedFare && step.fareCopper != null ? `quotedFare=${luaNumber(step.fareCopper)}, ` : "";
      const landingField = quoteField + (landing ? `arrival={zone=${landing.zone},mapID=${landing.mapID},x=${landing.x},y=${landing.y}}, ` : "");
      const walkFields = landingField + (step.kind === "travel" && step.walkOnly ? "walkOnly=true, " : "") + (["walkPath", "arrivalPath"] as const).map(key => {
        const path = checkedWalkPath(step[key]);
        return path ? `${key}=${luaString(path)}, ` : "";
      }).join("") + (checkedFarmInfo(step.farmInfo) ? `farmInfo=${luaString(step.farmInfo!)}, ` : "");
      const killField = step.killTargets?.length
        ? `killTargets={${step.killTargets.map(mob => `{npc=${luaNumber(mob.npcId)},name=${luaString(mob.npcName)},count=${luaNumber(mob.count)}}`).join(",")}}, `
        : step.killTarget ? `killTarget=${luaNumber(step.killTarget)}, ` : "";
      const killGroups = checkedKillGroups(step.killGroups);
      const groupField = killGroups ? `killGroups={${killGroups.map(g =>
        `{repPerKill=${g.repPerKill},npcs={${g.npcIds.join(",")}}}`).join(",")}}, ` : "";
      const payment = step.kind === "fly" && step.observedFare ? undefined : routePayment(step);
      const deliveries = deliveryCount(step.kind, step.questId, step.deliveryCount);
      const deliveryField = deliveries ? `deliveryCount=${deliveries}, ` : "";
      const extras = [
        step.kind === "dungeon" && step.dungeonId && `dungeonId=${luaNumber(step.dungeonId)}`,
        step.trainerLesson && `trainerLesson={trainerId=${luaNumber(step.trainerLesson.trainerId)},spellId=${luaNumber(step.trainerLesson.spellId)}}`,
        step.vendorPurchase && `vendorPurchase={npcId=${luaNumber(step.vendorPurchase.npcId)},itemId=${luaNumber(step.vendorPurchase.itemId)},bagTarget=${luaNumber(step.vendorPurchase.bagTarget)}}`,
        step.professionProgress && `professionProgress={id=${luaNumber(step.professionProgress.id)},${step.professionProgress.skill ? "skill" : "cap"}=${luaNumber(step.professionProgress.skill ?? step.professionProgress.cap)}}`,
        step.personalNote && `personalNote=${luaString(step.personalNote)}`,
      ].filter(Boolean).join(", ");
      const paymentField = (extras ? extras + ", " : "") + (payment != null ? `routePaymentCopper=${payment}, ` : "");
      const bundle = shopping?.bundleItems?.map(r => `{id=${luaNumber(r.id)},count=${luaNumber(r.count)}${r.result ? ",result=" + luaNumber(r.result) : ""}}`).join(",");
      const shoppingField = shopping ? `shoppingItem={id=${luaNumber(shopping.id)},bagTarget=${luaNumber(shopping.bagTarget)}${shopping.quantity ? ",quantity=" + luaNumber(shopping.quantity) : ""}${shopping.perObjectiveCredit ? ",perObjectiveCredit=" + luaNumber(shopping.perObjectiveCredit) : ""}${bundle ? ",bundleItems={" + bundle + "}" : ""}}, ` : "";
      const objectives = refs.length ? `objectives={${refs.map(ref =>
        `{quest=${ref.questId},index=${ref.index}${ref.name ? ",name=" + luaString(ref.name) : ""}}`).join(",")}}, ` : "";
      const dungeonRewards = step.kind === "dungeon" && checkedDungeonRewards(step.questRewards);
      const rewards = dungeonRewards
        ? `rewards={${dungeonRewards.map((reward) => `{id=${luaNumber(reward.id)},name=${luaString(reward.name)},xp=${luaNumber(reward.xp)},money=${luaNumber(reward.money)}}`).join(",")}}, `
        : "";
      lines.push(
        `      { id=${luaString(step.id)}, kind=${luaString(step.kind)}, zone=${luaNumber(step.zone)}, zoneName=${luaString(step.zoneName)}, x=${mapCoordinate(step.x) ?? "nil"}, y=${mapCoordinate(step.y) ?? "nil"}, quest=${luaNumber(step.questId)}, questName=${luaString(step.questName ?? "")}, npc=${luaNumber(step.npcId)}, npcName=${luaString(step.npcName ?? "")}, item=${luaNumber(step.sourceItem ?? 0)}, title=${luaString(step.title)}, detail=${luaString(stepTravelDetail(step))}, flightTo=${luaNumber(step.flightTo ?? 0)}, level=${guideLevel(step.level) ?? "nil"}, minCombatLevel=${guideLevel(step.minCombatLevel) ?? "nil"}, ${walkFields}${shoppingField}${deliveryField}${paymentField}${killField}${groupField}${repField}${objectives}${rewards}xp=${luaNumber(step.xp)}, optional=${step.optional ? "true" : "false"}, done=${done.has(step.id) ? "true" : "false"} },`,
      );
    }
    lines.push("    },");
    lines.push("  },");
  }
  lines.push("}");
  return lines.join("\n") + "\n";
}

export const DATA_ADDON_TOC = `## Interface: 11508, 11509, 16001, 20505, 20506
## Title: Quest Relay Data
## Notes: Guide data written by the Quest Relay app.
## Author: Quest Relay
## Category: Quests
## Version: ${appVersion}
## X-Category: Quests
## LoadOnDemand: 0

Guides.lua
`;

export const GUIDE_ADDON_VERSION = "0.0.101";

/** TOC files are safer with the Windows line endings the game writes itself. */
export function crlf(text: string): string {
  return text.replace(/\r?\n/g, "\r\n");
}

// The original export had no version field. Later exporters added fields and removed
// the title-based ID guess. Only examine the exact original layout for a contradiction.
const firstProfileFields = new Set("name realm race class level xp xpMax rested zone zoneName x y hearth questsDone questLog professions reputations source updatedAt".split(" "));

function conflictingLegacyQuestId(dataset: Dataset, entry: QuestLogEntry, owner: Partial<CharacterProfile>): number | undefined {
  if (!entry.questId || !Number.isSafeInteger(entry.questId) || entry.questId < 1 || !entry.objectives?.length ||
      Object.keys(entry).length !== 3 || !Object.hasOwn(entry, "title")) return;
  const matches = questsNamed(dataset, entry.title, owner);
  if (matches.length < 2 || !matches.some(q => q.id === entry.questId)) return;
  // The old client could return objectives by guessed ID or by native log slot.
  // Require every counted slot row to identify one different stage without using quest history.
  const fromRows = carriedQuestId(dataset, { title: entry.title, objectives: entry.objectives }, { race: owner.race, class: owner.class });
  if (!fromRows || fromRows === entry.questId) return;
  const stage = dataset.questById.get(fromRows);
  if (stage?.objectives.length !== entry.objectives.length) return;
  for (const objective of stage.objectives) {
    const row = questObjectiveProgress(entry.objectives, stage, objective);
    const count = row?.text.match(/\b(\d+)\s*\/\s*(\d+)\b/);
    if (!count || Number(count[2]) !== objective.amount || Number(count[1]) > objective.amount) return;
  }
  return entry.questId;
}

/** Read the compressed, printable character snapshot from the in-game copy window. */
export function parseProfileExport(text: string, dataset: Dataset): CharacterProfile {
  const value = text.trim();
  if (!value.startsWith(PROFILE_PREFIX)) throw new Error("Paste the character profile copied from /qr profile.");
  try {
    const payload = value.slice(PROFILE_PREFIX.length);
    if (!payload || payload.length > MAX_PROFILE_BYTES * 2) throw new Error();
    // A manual paste must not expand into an unbounded allocation on the UI thread.
    const bytes = inflatePrintable(payload, new Uint8Array(MAX_PROFILE_BYTES + 1));
    if (bytes.length > MAX_PROFILE_BYTES) throw new Error();
    return profileFromJson(new TextDecoder("utf-8", { fatal: true }).decode(bytes), dataset);
  } catch {
    throw new Error("This profile string is damaged or incomplete. Copy the whole /qr profile export again.");
  }
}

/** Read raw profile JSON or the Lua assignment returned by desktop SavedVariables sync. */
export function parseProfile(text: string, dataset: Dataset): CharacterProfile {
  const value = text.trim();
  const match = value.match(/^\s*[A-Za-z_]\w*ProfileJSON\s*=\s*"((?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*)"\s*$/m);
  return profileFromJson(match ? unescapeLua(match[1]) : value, dataset);
}

function profileFromJson(value: string, dataset: Dataset): CharacterProfile {
  const parsed = JSON.parse(value) as Omit<Partial<CharacterProfile>, "questsDone"> & { questsDone?: (number | string)[] };
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a character profile.");
  const questsDone = new Set<number>();
  const uncertain = new Set(parsed.ambiguousCompletedQuestIds ?? []);
  const sharedCompletions: number[][] = [];
  for (const entry of parsed.questsDone ?? []) {
    const id = typeof entry === "number" || /^\d+$/.test(entry) ? Number(entry) : undefined;
    if (id !== undefined) {
      if (Number.isSafeInteger(id) && id > 0) questsDone.add(id);
    } else if (typeof entry === "string") {
      const matches = questsNamed(dataset, entry, parsed);
      if (matches.length === 1) questsDone.add(matches[0].id);
      else if (matches.length) {
        sharedCompletions.push(matches.map(q => q.id));
        for (const q of matches) uncertain.add(q.id);
      }
    }
  }
  const owner = { race: parsed.race, class: parsed.class, questsDone: [...questsDone] };
  const fields = Object.keys(parsed);
  const legacyLayout = parsed.source === "addon" && parsed.zone === null && fields.length === firstProfileFields.size &&
    fields.every(field => firstProfileFields.has(field));
  const questLog = (parsed.questLog ?? []).map((q) => {
    const title = String(q.title ?? "Unknown quest");
    const reportedQuestId = legacyLayout ? conflictingLegacyQuestId(dataset, q, owner) : undefined;
    if (reportedQuestId) return { ...q, title, questId: undefined, reportedQuestId };
    return { ...q, title, questId: carriedQuestId(dataset, { ...q, title }, owner) };
  });
  if (sharedCompletions.length && dataset.meta.permanentBreadcrumbTargets?.length) {
    const carried = questLog.map(q => q.questId ? [q.questId] :
      questsNamed(dataset, q.title, owner).filter(match => !match.instantTurnIn).map(match => match.id));
    // An unreadable legacy quest could still be the introduction or its first stage.
    if (carried.every(ids => ids.length)) {
      const possibleHeld = new Set(carried.flat());
      for (const ids of sharedCompletions) {
        const histories = ids.map(id => mandatoryQuestHistory(dataset, [id]));
        for (const target of dataset.meta.permanentBreadcrumbTargets) {
          if (!histories.every(history => history.has(target)) || possibleHeld.has(target) ||
              dataset.questById.get(target)?.breadcrumb.some(intro => possibleHeld.has(intro))) continue;
          questsDone.add(target);
          uncertain.delete(target);
        }
      }
    }
  }
  const zone = parsed.zone ?? dataset.zones.find((z) => z.name.toLowerCase() === String(parsed.zoneName ?? "").toLowerCase())?.id;
  return sanitizeProfile({ ...parsed, zone, questsDone: [...questsDone], ambiguousCompletedQuestIds: [...uncertain], questLog, source: "addon" }, dataset);
}

function unescapeLua(text: string): string {
  const escapes: Record<string, string> = {
    a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\r": "\n", "\r\n": "\n",
  };
  // WoW serializes Lua strings as bytes. Consecutive decimal escapes can encode one UTF-8 character.
  return text.replace(/\\(?:\d{1,3}(?:\\\d{1,3})*|\r\n|[\s\S])/g, token => {
    const escaped = token.slice(1);
    if (!/^\d/.test(escaped)) return escapes[escaped] ?? escaped;
    const bytes = escaped.split("\\").map(Number);
    if (bytes.some(byte => byte > 255)) throw new Error("Invalid byte in the saved addon profile.");
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
  });
}

export const GUIDE_FILE_SUFFIX = ".questrelay.json";

/** A guide file is a JSON document; this keeps import validation in one place. */
export function guideToFile(guide: Guide): string {
  return JSON.stringify(guide, null, 2);
}

export function guideFromFile(text: string): Guide {
  const value = readGuideFile(JSON.parse(text));
  if (!value) {
    throw new Error("Choose a guide file exported from Quest Relay.");
  }
  // An imported file is a new library entry. A fresh id also gives it fresh
  // progress in the addon, so it starts at step 1 instead of inheriting the
  // current step of a guide with the same id.
  return { ...value, id: makeId(), createdAt: new Date().toISOString(), format: "questrelay" };
}
