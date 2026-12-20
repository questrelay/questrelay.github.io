import { characterLocationKey } from "./characterLocations";
import { isPlayerGuid, legacyName } from "./characterName";
import { latestSnapshot } from "./guide";
import type { CharacterProfile, Guide, GuideProgress } from "./types";

export interface RosterEntry {
  key: string;
  profile?: CharacterProfile;
  /** The first guide is the one the character opens. */
  guides: Guide[];
}

export function snapshotKey(c: CharacterProfile): string {
  return JSON.stringify([characterLocationKey(legacyName(c), c.realm), c.race, c.class, c.playerGuid ?? ""]);
}

/** Fill in old labels without replacing the character's gear, level or quest history. */
export function resolveCharacterNames(guides: Guide[], profile: CharacterProfile | null, otherProfiles: CharacterProfile[]) {
  const names = new Map<string, string>();
  for (const c of [...guides.map(g => g.character), ...otherProfiles, profile]) {
    if (c && isPlayerGuid(c.playerGuid) && /\s/.test(c.name.trim())) names.set(snapshotKey(c), c.name.trim());
  }
  if (!names.size) return { guides, profile, otherProfiles };
  function resolve(c: CharacterProfile) {
    if (!isPlayerGuid(c.playerGuid) || /\s/.test(c.name.trim())) return c;
    const name = names.get(snapshotKey(c));
    return name ? { ...c, name } : c;
  }
  return {
    guides: guides.map(guide => {
      const character = resolve(guide.character);
      return character === guide.character ? guide : { ...guide, character };
    }),
    profile: profile && resolve(profile),
    otherProfiles: otherProfiles.map(resolve),
  };
}

/** Guide order reflects which route is being played. Equipment belongs to the latest matching sync. */
export function rosterSnapshot(entry: RosterEntry): CharacterProfile {
  let newest: CharacterProfile | undefined;
  for (const { character } of entry.guides) {
    if (character.source === "addon") newest = newest ? latestSnapshot(newest, character) : character;
  }
  if (newest && entry.profile?.source === "addon") return latestSnapshot(newest, entry.profile);
  return newest ?? entry.profile ?? entry.guides[0].character;
}

export type JourneySection = "journey" | "character" | "map" | "insights";

export function journeyPath(id: string, section: JourneySection = "journey"): string {
  return `guides/${encodeURIComponent(id)}${section === "journey" ? "" : "/" + section}`;
}

export function characterPath(entry: RosterEntry): string {
  return entry.guides.length ? journeyPath(entry.guides[0].id, "character")
    : `characters/${encodeURIComponent(snapshotKey(rosterSnapshot(entry)))}`;
}

/** Missing realms and game IDs in older guides can only be filled in when unambiguous. */
export function characterRoster(guides: Guide[], profiles: CharacterProfile[], activeId: string | null,
  progress: Record<string, GuideProgress>): RosterEntry[] {
  const people = [...profiles, ...guides.map(g => g.character)];
  function uniqueValues(key: (c: CharacterProfile) => string, value: (c: CharacterProfile) => string | undefined) {
    const values = new Map<string, string>();
    for (const person of people) {
      const v = value(person);
      if (!v) continue;
      const k = key(person);
      values.set(k, values.has(k) && values.get(k) !== v ? "" : v);
    }
    return values;
  }
  const byName = (c: CharacterProfile) => JSON.stringify([characterLocationKey(c.name), c.race, c.class]);
  const realm = (c: CharacterProfile) => typeof c.realm === "string" ? c.realm.trim().toLowerCase() : "";
  const realms = uniqueValues(byName, realm);
  const byRealm = (c: CharacterProfile) => JSON.stringify([byName(c), realm(c) || realms.get(byName(c)) || ""]);
  const ids = uniqueValues(byRealm, c => c.playerGuid);
  const entries = new Map<string, RosterEntry>();
  function row(c: CharacterProfile) {
    const identity = byRealm(c);
    const key = JSON.stringify([identity, c.playerGuid || ids.get(identity) || ""]);
    let entry = entries.get(key);
    if (!entry) {
      entry = { key, guides: [] };
      entries.set(key, entry);
    }
    return entry;
  }
  for (const profile of profiles) row(profile).profile ??= profile;
  for (const guide of guides) row(guide.character).guides.push(guide);

  const recent = (g: Guide) => Date.parse(progress[g.id]?.updatedAt ?? g.createdAt) || 0;
  for (const entry of entries.values()) {
    entry.guides.sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId) || recent(b) - recent(a));
  }
  const character = (e: RosterEntry) => e.profile ?? e.guides[0].character;
  return [...entries.values()].sort((a, b) =>
    Number(b.guides[0]?.id === activeId) - Number(a.guides[0]?.id === activeId) ||
    character(a).name.localeCompare(character(b).name) ||
    realm(character(a)).localeCompare(realm(character(b))));
}
