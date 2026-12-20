import { describe, expect, it } from "vitest";
import { guideForProfile } from "../state";
import { sameCharacterIdentity } from "./characterLocations";
import { createProgress, emptyCharacter } from "./guide";
import { characterRoster, rosterSnapshot } from "./characterRoster";
import type { Guide } from "./types";

function player(realm?: string, name = "Mara") {
  return { ...emptyCharacter(), name, realm };
}

function guide(id: string, realm?: string, name = "Mara"): Guide {
  return { id, character: player(realm, name) } as Guide;
}

describe("character roster", () => {
  const first = { ...guide("first", "Forever"), steps: [], createdAt: "2026-02-01T00:00:00Z" };
  const second = { ...first, id: "second", character: player(" forever ", "MARA"), createdAt: "2026-02-02T00:00:00Z" };
  const alt = { ...first, id: "alt", character: player("Classic") };
  const progress = { first: { ...createProgress(first), updatedAt: "2026-03-01T12:00:00Z", level: 17 } };
  it("groups guide versions by character, opening the active guide or the most recent progress", () => {
    const library = [second, alt, first];
    const roster = characterRoster(library, [], "alt", progress);
    expect(roster.map(row => row.guides.map(g => g.id))).toEqual([["alt"], ["first", "second"]]);
    expect(characterRoster(library, [], "second", progress)[0].guides[0].id).toBe("second");
    expect(characterRoster([first, second], [], null, {})[0].guides[0].id).toBe("second");
  });
  it("shows the latest character gear even when the active guide is older, without mixing realms", () => {
    const old = { ...first, character: { ...first.character, source: "addon" as const, equippedGear: [1], updatedAt: first.createdAt } };
    const newer = { ...second, character: { ...old.character, equippedGear: [2], updatedAt: second.createdAt } };
    const profile = { ...old.character, equippedGear: [3], updatedAt: "2026-02-03T00:00:00Z" };
    const other = { ...profile, realm: "Classic", equippedGear: [4], updatedAt: "2026-02-04T00:00:00Z" };
    const rows = characterRoster([old, newer], [other], old.id, progress);
    expect(rows[0].guides[0].id).toBe(old.id);
    expect(rosterSnapshot(rows[0]).equippedGear).toEqual([2]);
    expect(rosterSnapshot(rows[1]).equippedGear).toEqual([4]);
    expect(rosterSnapshot(characterRoster([old, newer], [profile, other], old.id, progress)[0]).equippedGear).toEqual([3]);
  });
  it("keeps a reused name, an unidentified guide and a different class separate", () => {
    const named = (id: string) => ({ ...first, id, character: { ...first.character, source: "addon" as const, playerGuid: id } });
    const one = named("Player-1-AA"), two = named("Player-1-AB");
    const mage = { ...first, id: "mage", character: { ...first.character, class: 8 } };
    const roster = characterRoster([first, one, two, mage], [two.character], null, {});
    expect(roster).toHaveLength(4);
    expect(roster.find(row => row.profile)?.guides.map(g => g.id)).toEqual(["Player-1-AB"]);
    expect(characterRoster([one, first], [one.character], null, {})).toHaveLength(1);
  });
  it("includes unguided profiles and associates a single legacy guide with its synced realm", () => {
    const legacy = { ...first, character: player() };
    const profile = { ...first.character, source: "addon" as const };
    const rows = characterRoster([legacy], [profile, player("Classic", "Oda")], null, {});
    expect(rows.map(row => [row.profile?.name, row.guides.length])).toEqual([["Mara", 1], ["Oda", 0]]);
    expect(characterRoster([legacy], [profile, alt.character], null, {})).toHaveLength(3);
  });
});

describe("matching a synced profile to a guide", () => {
  const legacy = guide("legacy");
  const classic = guide("classic", "Classic");
  const forever = guide("forever", "Forever");
  const other = guide("other", "Classic", "Oda");

  it("recognizes a surname upgrade only for the same player ID, even without a realm", () => {
    const old = { ...legacy, character: { ...legacy.character, playerGuid: "Player-1-AA", source: "addon" as const } };
    const alt = { ...old, id: "alt", character: { ...old.character, playerGuid: "Player-1-BB" } };
    const full = { ...old.character, name: "Mara Stonehoof" };
    expect(sameCharacterIdentity(old.character, full)).toBe(true);
    expect(guideForProfile([alt, old], full, alt.id)).toBe(old);
    expect(guideForProfile([old], { ...full, playerGuid: undefined }, old.id)).toBeUndefined();
    expect(guideForProfile([old], { ...full, playerGuid: alt.character.playerGuid }, old.id)).toBeUndefined();
    expect(guideForProfile([old], { ...full, name: "Mary Stonehoof" }, old.id)).toBeUndefined();
    expect(sameCharacterIdentity(old.character, { ...full, class: 8 })).toBe(false);
  });

  it("keeps an inactive character's original guide selected until the player activates its edited copy", () => {
    for (const original of [forever, legacy]) {
      const copy = {...original, id:"new", editedCopy:true as const, editedFromId:original.id};
      const library = [other, original, copy];
      expect(guideForProfile(library, original.character, other.id)).toBe(original);
      expect(guideForProfile(library, original.character, copy.id)).toBe(copy);
    }
  });

  it("prefers the named realm even when a legacy guide is active and comes first", () => {
    expect(guideForProfile([legacy, forever, classic], player(" CLASSIC ", "  mara "), legacy.id)).toBe(classic);
  });

  it("retains the active guide when multiple guides exactly match the synced character", () => {
    const later = guide("second", "Classic");
    expect(guideForProfile([classic, later, legacy], player("Classic"), later.id)).toBe(later);
    expect(guideForProfile([classic, later, legacy], player("Classic"), null)).toBe(classic);
  });

  it("uses a single legacy match even when other character names have guides", () => {
    expect(guideForProfile([other, legacy], player("Classic"), other.id)).toBe(legacy);
    expect(guideForProfile([other, classic], player(), other.id)).toBe(classic);
    expect(guideForProfile([other, legacy], player(), null)).toBe(legacy);
  });

  it("avoids assigning a realm-less guide or profile to an ambiguous namesake", () => {
    expect(guideForProfile([legacy, forever], player("Classic"), legacy.id)).toBeUndefined();
    expect(guideForProfile([legacy, classic], player(), legacy.id)).toBeUndefined();
    expect(guideForProfile([classic, forever], player(), classic.id)).toBeUndefined();
    expect(guideForProfile([legacy, guide("second legacy")], player("Classic"), null)).toBeUndefined();
  });

  it("leaves unrelated guides untouched when the character switches", () => {
    expect(guideForProfile([other, forever], player("Classic"), other.id)).toBeUndefined();
  });

  it("does not give a manual namesake the synced character's quest progress after changing class or race", () => {
    const addon = { ...forever.character, source: "addon" as const, questsDone: [677], playerGuid: "Player-1-AA" };
    for (const change of [{ race: 3 }, { class: 8 }]) {
      const manual = { ...forever, character: { ...forever.character, ...change } };
      expect(guideForProfile([manual], addon, manual.id)).toBeUndefined();
      expect(sameCharacterIdentity(manual.character, addon)).toBe(false);
    }
  });

  it("prioritizes a confirmed player ID and leaves an unidentified export unassigned after a name is reused", () => {
    const saved = { ...classic, character: { ...classic.character, source: "addon" as const } };
    const first = { ...saved, id: "old", character: { ...saved.character, playerGuid: "Player-1-AA" } };
    const second = { ...saved, id: "new", character: { ...saved.character, playerGuid: "Player-1-BB" } };
    const namesakes = [saved, first, second];
    expect(guideForProfile(namesakes, second.character, saved.id)).toBe(second);
    expect(guideForProfile(namesakes, saved.character, first.id)).toBeUndefined();
    expect(guideForProfile([saved, first], second.character, saved.id)).toBeUndefined();
    expect(guideForProfile([saved, first], saved.character, first.id)).toBe(first);
  });

  it("requires a valid normalized name and matching realm for exact identity", () => {
    expect(sameCharacterIdentity(player(" Classic ", "MARA"), player("classic", " Mara "))).toBe(true);
    expect(sameCharacterIdentity(player(), player("Classic"))).toBe(false);
    expect(sameCharacterIdentity(player("Classic"), player("Forever"))).toBe(false);
    expect(sameCharacterIdentity(player(), player(" "))).toBe(true);
    expect(sameCharacterIdentity(player("Classic", ""), player("Classic", " "))).toBe(false);
  });
});
