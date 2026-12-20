import { describe, expect, it } from "vitest";
import { lastCharacterLocation, recordCharacterLocation } from "./characterLocations";
import { emptyCharacter } from "./guide";
import type { CharacterProfile, Dataset } from "./types";

const dungeon = { id: 2437, name: "Ragefire Chasm", areas: [2437, 2438] };
const dataset = {
  zoneById: new Map([[12, { name: "Elwynn Forest" }]]),
  dungeonById: new Map([[dungeon.id, dungeon]]),
  dungeons: [dungeon],
} as unknown as Dataset;

function character(fields: Partial<CharacterProfile> = {}): CharacterProfile {
  return { ...emptyCharacter(), name: "Mara", realm: "Forever", source: "addon", ...fields };
}

describe("last reported character locations", () => {
  it("uses the reported place even when the location is absent from the map catalog", () => {
    const player = character({ zone: 12, zoneName: "  The Stockade  " });
    expect(lastCharacterLocation({}, player, dataset)).toBe("The Stockade");
  });

  it.each([
    { zoneName: " UNKNOWN ", zone: 12, expected: "Elwynn Forest" },
    { zoneName: " ", zone: 2438, expected: "Ragefire Chasm" },
    { zoneName: "Unknown", zone: 999999, expected: undefined },
  ])("resolves reported area $zone when the name is unavailable", ({ zoneName, zone, expected }) => {
    expect(lastCharacterLocation({}, character({ zoneName, zone }), dataset)).toBe(expected);
  });

  it("does not present planning defaults or a hearthstone bind as a sighting", () => {
    const locations = {};
    const manual = character({ source: "manual", zone: 12, zoneName: "Elwynn Forest" });
    const bound = character({ hearth: "Goldshire" });
    for (const player of [manual, bound]) {
      expect(recordCharacterLocation(locations, player, dataset)).toBe(locations);
      expect(lastCharacterLocation(locations, player, dataset)).toBeUndefined();
    }
  });

  it("skips imported guides with missing or malformed character identity", () => {
    const locations = recordCharacterLocation({}, character({ zoneName: "Durotar" }), dataset);
    for (const value of [undefined, { source: "addon" }, character({ name: " " }), { name: "Mara", realm: 7 }]) {
      const imported = value as CharacterProfile;
      expect(recordCharacterLocation(locations, imported, dataset)).toBe(locations);
      expect(lastCharacterLocation(locations, imported, dataset)).toBeUndefined();
    }
  });

  it("uses an observed zone ID when an imported zone name is malformed", () => {
    const imported = character({ zone: 12, zoneName: 99 as unknown as string });
    expect(lastCharacterLocation({}, imported, dataset)).toBe("Elwynn Forest");
  });

  it("retains independent observations for namesakes on different or unspecified realms", () => {
    const first = recordCharacterLocation({}, character({ zoneName: "Durotar" }), dataset);
    const second = recordCharacterLocation(first, character({ realm: "Classic", zoneName: "Westfall" }), dataset);
    const third = recordCharacterLocation(second, character({ realm: undefined, zoneName: "Duskwood" }), dataset);

    expect(lastCharacterLocation(second, character({ realm: undefined }), dataset)).toBeUndefined();
    expect(lastCharacterLocation(third, character({ name: " mara ", realm: " FOREVER ", source: "manual" }), dataset)).toBe("Durotar");
    expect(lastCharacterLocation(third, character({ realm: "Classic" }), dataset)).toBe("Westfall");
    expect(lastCharacterLocation(third, character({ realm: "" }), dataset)).toBe("Duskwood");
    expect(lastCharacterLocation(third, character({ name: "Tara" }), dataset)).toBeUndefined();
  });

  it("uses capture order for both recording and display, including time zone offsets", () => {
    const older = character({ zoneName: "Durotar", updatedAt: "2026-01-12T18:00:00+09:00" });
    const newer = character({ zoneName: "Orgrimmar", updatedAt: "2026-01-12T10:00:00Z" });
    const original = {};
    const earlierLocations = recordCharacterLocation(original, older, dataset);
    const locations = recordCharacterLocation(earlierLocations, newer, dataset);

    expect(original).toEqual({});
    expect(lastCharacterLocation(earlierLocations, character(), dataset)).toBe("Durotar");
    expect(lastCharacterLocation(earlierLocations, newer, dataset)).toBe("Orgrimmar");
    expect(lastCharacterLocation(locations, older, dataset)).toBe("Orgrimmar");
    expect(recordCharacterLocation(locations, older, dataset)).toBe(locations);
    expect(recordCharacterLocation(locations, newer, dataset)).toBe(locations);
    expect(recordCharacterLocation(locations, character({ ...newer, zoneName: "Unknown" }), dataset)).toBe(locations);
  });

  it("keeps separate sightings when a name and realm are reused, even for the same race and class", () => {
    const first = character({ playerGuid: "Player-1-AAA", zoneName: "Durotar", updatedAt: "2026-01-01T00:00:00Z" });
    const moved = { ...first, zoneName: "Tanaris", updatedAt: "2026-01-02T00:00:00Z" };
    const replacement = { ...first, playerGuid: "Player-1-BBB", zoneName: "Moonglade", updatedAt: "2026-01-03T00:00:00Z" };
    const sightings = [replacement, first, moved].reduce((known, profile) => recordCharacterLocation(known, profile, dataset), {});
    expect(lastCharacterLocation(sightings, first, dataset)).toBe("Tanaris");
    expect(lastCharacterLocation(sightings, replacement, dataset)).toBe("Moonglade");
    expect(lastCharacterLocation(sightings, { ...first, name: "Mara Stonehoof" }, dataset)).toBe("Tanaris");
    expect(lastCharacterLocation(sightings, character({ name: "Mara Stonehoof" }), dataset)).toBeUndefined();
    expect(lastCharacterLocation(sightings, character(), dataset)).toBeUndefined();
    expect(lastCharacterLocation(sightings, character({ zoneName: "The Barrens" }), dataset)).toBe("The Barrens");
  });

  it("uses legacy locations while the available character identities agree", () => {
    const unidentified = { '["mara","forever"]': { zoneName: "Westfall", updatedAt: "2026-02-01T00:00:00Z" } };
    const first = character({ zoneName: "Durotar" });
    const tauren = character({ race: 6, zoneName: "Mulgore" });
    const old = recordCharacterLocation(unidentified, first, dataset);
    expect(lastCharacterLocation(old, first, dataset)).toBe("Westfall");
    expect(lastCharacterLocation(old, tauren, dataset)).toBe("Mulgore");
    const both = recordCharacterLocation(old, tauren, dataset);
    expect(lastCharacterLocation(both, first, dataset)).toBe("Durotar");
    expect(lastCharacterLocation(both, tauren, dataset)).toBe("Mulgore");
  });

  it("uses undated observations until a dated observation is available", () => {
    const legacy = character({ zoneName: "Dun Morogh" });
    const dated = character({ zoneName: "Ironforge", updatedAt: "2025-05-08T09:30:00Z" });
    const initial = recordCharacterLocation({}, legacy, dataset);
    const locations = recordCharacterLocation(initial, dated, dataset);

    expect(lastCharacterLocation(initial, character(), dataset)).toBe("Dun Morogh");
    expect(lastCharacterLocation(locations, legacy, dataset)).toBe("Ironforge");
    expect(recordCharacterLocation(locations, legacy, dataset)).toBe(locations);
  });
});
