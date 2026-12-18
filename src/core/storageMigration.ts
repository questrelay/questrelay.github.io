import { isRecord, isStoredProfile, readGuideFile } from "./guideFile";
import type { AppSettings, Guide } from "./types";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

export const STORAGE_PREFIX = "questrelay.v1.";
const fields = ["guides", "progress", "active", "profile", "otherProfiles", "characterLocations", "onboarding", "settings"] as const;
type Field = typeof fields[number];
type Entry = { field: Field; raw: string; value: unknown };
const compressedGuides = "deflate1:";

export function unpack(raw: string): string {
  return raw.startsWith(compressedGuides)
    ? strFromU8(inflateSync(strToU8(atob(raw.slice(compressedGuides.length)), true))) : raw;
}

function storeValue(store: Storage, key: string, json: string): string {
  // Keep small libraries readable by existing clients. Large libraries leave space for progress.
  if ((key === STORAGE_PREFIX + "guides" || key === STORAGE_PREFIX + "otherProfiles") && json.length >= 32_768) {
    const compressed = compressedGuides + btoa(strFromU8(deflateSync(strToU8(json), { level: 1 }), true));
    if (compressed.length < json.length) json = compressed;
  }
  store.setItem(key, json);
  return json;
}

export function isStoredSettings(value: unknown): value is AppSettings {
  return isRecord(value) && typeof value.wowDir === "string"
    && typeof value.addonInstalled === "boolean" && typeof value.onboardingDone === "boolean"
    && (value.setupTargetLevel === undefined || (typeof value.setupTargetLevel === "number"
      && Number.isInteger(value.setupTargetLevel) && value.setupTargetLevel >= 2 && value.setupTargetLevel <= 60))
    && typeof value.compactSidebar === "boolean" && (value.addonVersion === null || typeof value.addonVersion === "string")
    && ["midnight", "slate", "parchment"].includes(String(value.theme));
}

export function isStoredProgress(value: unknown): boolean {
  return isRecord(value) && Object.entries(value).every(([id, p]) => isRecord(p) && p.guideId === id
    && Array.isArray(p.completed) && p.completed.every(s => typeof s === "string")
    && (p.currentStepId === null || typeof p.currentStepId === "string")
    && Number.isInteger(p.level) && Number.isFinite(p.xp) && typeof p.updatedAt === "string"
    && (p.source === "manual" || p.source === "addon"));
}

function validValue(field: Field, value: unknown, tag: string): boolean {
  switch (field) {
    case "guides": return Array.isArray(value) && value.every(g => readGuideFile(g, tag));
    case "progress": return isStoredProgress(value);
    case "active": return value === null || typeof value === "string";
    case "profile": return value === null || isStoredProfile(value);
    case "otherProfiles": return Array.isArray(value) && value.every(isStoredProfile);
    case "characterLocations": return isRecord(value);
    case "onboarding": return typeof value === "boolean";
    case "settings": return isStoredSettings(value);
  }
}

function snapshot(store: Storage, prefix: string): Entry[] | null {
  const entries: Entry[] = [];
  try {
    for (const field of fields) {
      const raw = store.getItem(prefix + field);
      if (raw === null) continue;
      const value: unknown = JSON.parse(unpack(raw));
      if (!validValue(field, value, prefix.split(".")[0])) return null;
      entries.push({ field, raw, value });
    }
  } catch { return null; }
  // A shared key such as ".v1.progress" is insufficient to identify a planner.
  return entries.some(({ field, value }) => field === "settings"
    || (field === "guides" && Array.isArray(value) && value.length > 0)) ? entries : null;
}

const sources = new WeakMap<Storage, string | null>();

/** Copy a positively identified same-origin library. Keep one identifying record until
 * every field is verified so a quota error or interrupted migration can resume next launch. */
function migrate(store: Storage): string | null {
  if (sources.has(store)) return sources.get(store) ?? null;
  const candidates = new Set<string>();
  for (let i = 0; i < store.length; i++) {
    const match = store.key(i)?.match(/^([a-z][a-z0-9-]*\.v1\.)(?:settings|guides)$/);
    if (match && match[1] !== STORAGE_PREFIX) candidates.add(match[1]);
  }
  const libraries = [...candidates].flatMap(prefix => {
    const entries = snapshot(store, prefix);
    return entries ? [{ prefix, entries }] : [];
  });
  if (libraries.length !== 1) {
    sources.set(store, null);
    return null;
  }
  const { prefix, entries } = libraries[0];
  const anchor = entries.find(e => e.field === "settings") ?? entries.find(e => e.field === "guides")!;
  sources.set(store, prefix);
  let pending = false;
  for (const entry of [...entries.filter(e => e !== anchor), anchor]) {
    const key = STORAGE_PREFIX + entry.field;
    const oldKey = prefix + entry.field;
    try {
      const target = store.getItem(key);
      let value = entry.value;
      if (entry.field === "guides") value = (value as Guide[]).map(guide => ({ ...guide, format: "questrelay" }));
      if (target !== null) {
        const current: unknown = JSON.parse(unpack(target));
        if (!validValue(entry.field, current, "questrelay")) { pending = true; continue; }
        if (entry.field === "guides") {
          const guides = current as Guide[], existing = new Set(guides.map(g => g.id));
          value = [...guides, ...(value as Guide[]).filter(g => !existing.has(g.id))];
        } else if (entry.field === "progress" || entry.field === "characterLocations") {
          value = { ...(value as object), ...(current as object) };
        } else value = current;
      }
      const json = JSON.stringify(value);
      let encoded = target;
      if (target === null || unpack(target) !== json) {
        if (store.getItem(key) !== target) { pending = true; continue; }
        encoded = storeValue(store, key, json);
      }
      if (store.getItem(key) !== encoded || store.getItem(oldKey) !== entry.raw) { pending = true; continue; }
      if (entry !== anchor || !pending) store.removeItem(oldKey);
    } catch { pending = true; }
  }
  if (!pending) sources.set(store, null);
  return pending ? prefix : null;
}

export function readPlannerRaw(store: Storage, key: string): string | null {
  const prefix = migrate(store);
  return store.getItem(key) ?? (prefix ? store.getItem(prefix + key.slice(STORAGE_PREFIX.length)) : null);
}

export function readPlannerValue(store: Storage, key: string): string | null {
  const raw = readPlannerRaw(store, key);
  return raw === null ? null : unpack(raw);
}

export function writePlannerValue(store: Storage, key: string, value: unknown): void {
  const prefix = migrate(store);
  try {
    storeValue(store, key, JSON.stringify(value));
  } catch (error) {
    // When the complete library fits only once, keep it editable in its original slot.
    if (!prefix || store.getItem(key) !== null) throw error;
    const field = key.slice(STORAGE_PREFIX.length), oldKey = prefix + field;
    if (store.getItem(oldKey) === null) throw error;
    const original = field === "guides" ? (value as Guide[]).map(g => ({ ...g, format: prefix.split(".")[0] })) : value;
    store.setItem(oldKey, JSON.stringify(original));
  }
}

/** A guide, its active selection and progress must survive the same write.
 * Restore previous raw entries if a later write exceeds the browser quota. */
export function writePlannerValues(store: Storage, values: Record<string, unknown>): void {
  const prefix = migrate(store);
  const changes: { key: string; previous: string | null; written: string | null }[] = [];
  try {
    for (const [field, value] of Object.entries(values)) {
      const key = STORAGE_PREFIX + field;
      const oldKey = prefix ? prefix + field : null;
      const previous = store.getItem(key), legacy = oldKey && store.getItem(oldKey);
      writePlannerValue(store, key, value);
      const written = store.getItem(key);
      if (written !== previous) changes.push({ key, previous, written });
      if (oldKey) {
        const oldWritten = store.getItem(oldKey);
        if (oldWritten !== legacy) changes.push({ key: oldKey, previous: legacy, written: oldWritten });
      }
    }
  } catch (error) {
    for (const { key, previous, written } of changes.reverse()) {
      if (store.getItem(key) !== written) continue;
      if (previous === null) store.removeItem(key);
      else store.setItem(key, previous);
    }
    throw error;
  }
}

export function clearPlannerValues(store: Storage): void {
  const prefix = migrate(store);
  for (const field of fields) {
    store.removeItem(STORAGE_PREFIX + field);
    if (prefix) store.removeItem(prefix + field);
  }
  sources.delete(store);
}
