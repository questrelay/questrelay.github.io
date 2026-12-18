import type { AppSettings, CharacterProfile, Guide, GuideProgress } from "./types";
import { makeId } from "./guide";
import { characterLocationKey, type CharacterLocation, type CharacterLocations } from "./characterLocations";
import { snapshotKey } from "./characterRoster";
import { isRecord, isStoredProfile, readGuideFile } from "./guideFile";
import { clearPlannerValues, isStoredProgress, isStoredSettings, readPlannerValue, writePlannerValue, writePlannerValues, STORAGE_PREFIX } from "./storageMigration";

const KEYS = {
  settings: `${STORAGE_PREFIX}settings`,
  guides: `${STORAGE_PREFIX}guides`,
  active: `${STORAGE_PREFIX}active`,
  progress: `${STORAGE_PREFIX}progress`,
  libraryEpoch: `${STORAGE_PREFIX}libraryEpoch`,
  profile: `${STORAGE_PREFIX}profile`,
  otherProfiles: `${STORAGE_PREFIX}otherProfiles`,
  characterLocations: `${STORAGE_PREFIX}characterLocations`,
  onboarding: `${STORAGE_PREFIX}onboarding`,
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = readPlannerValue(localStorage, key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    writePlannerValue(localStorage, key, value);
  } catch (error) {
    console.error(`Could not save ${key}`, error);
  }
}

export function loadSettings(fallback: AppSettings): AppSettings {
  return { ...fallback, ...read<Partial<AppSettings>>(KEYS.settings, {}) };
}

export function saveSettings(settings: AppSettings): void {
  writePlannerValue(localStorage, KEYS.settings, settings);
}

export function loadGuides(): Guide[] {
  const guides = read<Guide[]>(KEYS.guides, []);
  if (!Array.isArray(guides)) return [];
  return guides.flatMap(guide => readGuideFile(guide) ?? []);
}

export function saveGuides(guides: Guide[]): void {
  writePlannerValue(localStorage, KEYS.guides, guides);
}

export function loadActiveGuideId(): string | null {
  return read<string | null>(KEYS.active, null);
}

export function saveActiveGuideId(id: string | null): void {
  writePlannerValue(localStorage, KEYS.active, id);
}

export function loadProgressMap(): Record<string, GuideProgress> {
  return read<Record<string, GuideProgress>>(KEYS.progress, {});
}

export function saveProgressMap(progress: Record<string, GuideProgress>): void {
  writePlannerValue(localStorage, KEYS.progress, progress);
}

export function loadProfile(): CharacterProfile | null {
  return read<CharacterProfile | null>(KEYS.profile, null);
}

function addonProfiles(value: unknown): CharacterProfile[] {
  return Array.isArray(value) ? value.filter((c): c is CharacterProfile =>
    isStoredProfile(c) && c.source === "addon" && !!characterLocationKey(c.name, c.realm)) : [];
}

export function loadOtherProfiles(): CharacterProfile[] {
  return addonProfiles(read(KEYS.otherProfiles, []));
}

/** Keep one snapshot per synced character. Repeated syncs of the same player only write the current profile. */
export function saveProfile(profile: CharacterProfile | null | undefined, progress?: Record<string, GuideProgress>): CharacterProfile[] | undefined {
  const previous = profile && loadProfile();
  let otherProfiles: CharacterProfile[] | undefined;
  if (profile && previous && snapshotKey(previous) !== snapshotKey(profile)) {
    const keep = addonProfiles([previous, ...loadOtherProfiles()]);
    otherProfiles = keep.filter(c => snapshotKey(c) !== snapshotKey(profile));
  }
  writePlannerValues(localStorage, {
    ...(profile !== undefined && { profile }), ...(progress && { progress }), ...(otherProfiles && { otherProfiles }),
  });
  return otherProfiles;
}

function isCharacterLocationKey(key: string): boolean {
  try {
    const identity: unknown = JSON.parse(key);
    return Array.isArray(identity) && identity.length === 2
      && typeof identity[0] === "string" && identity[0].trim() !== ""
      && typeof identity[1] === "string" && key === characterLocationKey(identity[0], identity[1]);
  } catch {
    return false;
  }
}

function readLocation(value: unknown): CharacterLocation | undefined {
  if (!isRecord(value) || typeof value.zoneName !== "string") return;
  const zoneName = value.zoneName.trim();
  if (!zoneName || zoneName.toLowerCase() === "unknown") return;
  const entry: CharacterLocation = { zoneName };
  if (typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt))) entry.updatedAt = value.updatedAt;
  if (value.race !== undefined || value.class !== undefined || value.playerGuid !== undefined) {
    if (typeof value.race !== "number" || !Number.isInteger(value.race) || value.race <= 0 ||
        typeof value.class !== "number" || !Number.isInteger(value.class) || value.class <= 0) return;
    entry.race = value.race;
    entry.class = value.class;
    if (value.playerGuid !== undefined) {
      if (typeof value.playerGuid !== "string" || !/^Player-\d+-[0-9a-f]+$/i.test(value.playerGuid)) return;
      entry.playerGuid = value.playerGuid;
    }
  }
  return entry;
}

function sanitizeCharacterLocations(value: unknown): CharacterLocations {
  const locations: CharacterLocations = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return locations;
  for (const [key, raw] of Object.entries(value)) {
    if (!isCharacterLocationKey(key)) continue;
    const entries = (Array.isArray(raw) ? raw : [raw]).map(readLocation).filter((e): e is CharacterLocation => !!e);
    if (entries.length) locations[key] = entries.length === 1 ? entries[0] : entries;
  }
  return locations;
}

export function loadCharacterLocations(): CharacterLocations {
  return sanitizeCharacterLocations(read<unknown>(KEYS.characterLocations, {}));
}

export function saveCharacterLocations(locations: CharacterLocations): void {
  writePlannerValue(localStorage, KEYS.characterLocations, locations);
}

export function hasSeenOnboarding(): boolean {
  return read<boolean>(KEYS.onboarding, false);
}

export function markOnboardingSeen(): void {
  write(KEYS.onboarding, true);
}

export function storageKeys() {
  return KEYS;
}

export interface Backup {
  format: "questrelay.backup";
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  guides: Guide[];
  active: string | null;
  progress: Record<string, GuideProgress>;
  profile: CharacterProfile | null;
  otherProfiles?: CharacterProfile[];
  characterLocations?: CharacterLocations;
}

export function persistGuideLibrary(guides: Guide[], active: string | null, progress: Record<string, GuideProgress>): void {
  writePlannerValues(localStorage, { guides, active, progress });
}

export function loadLibraryEpoch(): string | null {
  return read<string | null>(KEYS.libraryEpoch, null);
}

export function persistBackup(backup: Backup): void {
  const { guides, active, progress, settings, profile, characterLocations } = backup;
  writePlannerValues(localStorage, { guides, active, progress, settings, profile, otherProfiles: backup.otherProfiles ?? [],
    characterLocations: characterLocations ?? {}, libraryEpoch: makeId() });
}

export function exportBackup(
  settings: AppSettings, guides: Guide[], active: string | null, progress: Record<string, GuideProgress>,
  profile: CharacterProfile | null, characterLocations: CharacterLocations = {}, otherProfiles: CharacterProfile[] = [],
): string {
  const backup: Backup = {
    format: "questrelay.backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    guides,
    active,
    progress,
    profile,
    otherProfiles,
    characterLocations,
  };
  return JSON.stringify(backup, null, 2);
}

export function importBackup(text: string): Backup {
  const value: unknown = JSON.parse(text);
  const tag = isRecord(value) && typeof value.format === "string" && /^([a-z][a-z0-9-]*)\.backup$/.exec(value.format)?.[1];
  if (!isRecord(value) || !tag || value.version !== 1 || !isStoredSettings(value.settings)
    || !isStoredProgress(value.progress) || (value.active !== null && typeof value.active !== "string")
    || (value.profile !== null && !isStoredProfile(value.profile)) || typeof value.exportedAt !== "string"
    || !Number.isFinite(Date.parse(value.exportedAt)) || !Array.isArray(value.guides)) {
    throw new Error("Choose a backup file exported from Quest Relay.");
  }
  const guides = value.guides.map(guide => readGuideFile(guide, tag));
  if (guides.some(guide => guide === null)) throw new Error("The backup contains an invalid guide.");
  return {
    ...(value as unknown as Backup),
    format: "questrelay.backup",
    guides: guides as Guide[],
    otherProfiles: addonProfiles(value.otherProfiles),
    characterLocations: sanitizeCharacterLocations(value.characterLocations),
  };
}

export function resetAll(): void {
  clearPlannerValues(localStorage);
  // Invalidate pending edits even when this library has never restored a backup.
  localStorage.setItem(KEYS.libraryEpoch, JSON.stringify(makeId()));
}
