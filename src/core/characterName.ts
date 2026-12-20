import type { CharacterProfile } from "./types";

type Identity = Pick<CharacterProfile, "name" | "playerGuid">;

export function isPlayerGuid(value: unknown): value is string {
  return typeof value === "string" && /^Player-\d+-[0-9a-f]+$/i.test(value);
}

/** Pre-surname profiles used the first name. Only a game ID can disambiguate that key. */
export function legacyName(character: Identity): string {
  return isPlayerGuid(character.playerGuid) ? character.name.trim().split(/\s+/, 1)[0] : character.name;
}

export function addsSurname(previous: Identity, next: Identity): boolean {
  return isPlayerGuid(previous.playerGuid) && isPlayerGuid(next.playerGuid) &&
    previous.playerGuid.toLowerCase() === next.playerGuid.toLowerCase() &&
    /\s/.test(next.name.trim()) && previous.name.trim().toLowerCase() === legacyName(next).toLowerCase();
}

export function sameCharacterName(a: Identity, b: Identity): boolean {
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase() || addsSurname(a, b) || addsSurname(b, a);
}
