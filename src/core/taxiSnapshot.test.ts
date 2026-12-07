import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuideText, parseProfile } from "./addon";
import { lastCharacterLocation } from "./characterLocations";
import { loadDataset, taxiLandingChoices } from "./data";
import { FlightRoutes, rideMinutes } from "./flightRoutes";
import { defaultPreferences, emptyCharacter } from "./guide";
import { createRoutePlanner, planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("loads the two 74-second Hillsbrad tickets and uses only a committed rank from an imported profile", () => {
  const raw = { ...emptyCharacter(6, 1, 44), name: "Rider", frequentFlierRank: 1 };
  const boosted = parseProfile(JSON.stringify(raw), world);
  const unknown = parseProfile(JSON.stringify({ ...raw, frequentFlierRank: 2 }), world);
  expect(boosted.frequentFlierRank).toBe(1);
  expect(unknown.frequentFlierRank).toBeUndefined();
  for (const [from, to] of [[10, 13], [13, 10]]) {
    expect(rideMinutes(new FlightRoutes(world).path(from, to)!)).toBeCloseTo(74 / 60);
    expect(rideMinutes(new FlightRoutes(world, undefined, undefined, boosted.frequentFlierRank).path(from, to)!))
      .toBeCloseTo(74 / 72);
  }
  expect(world.taxiRideSeconds?.["6/2/4"]).toBe(274);
  expect(world.taxiRideSeconds?.["3203/56/20"]).toBeUndefined();
});

it.each([{ race: 6, from: 42, landing: 40, otherFaction: 39 },
  { race: 1, from: 37, landing: 39, otherFaction: 40 }])(
  "routes an in-flight level 44 character of race $race from their confirmed Gadgetzan terminal", async ({ race, from, landing, otherFaction }) => {
    const quest = world.questById.get(3520)!;
    const d = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [],
      repeatables: [], mobReputation: [] };
    const origin = world.flightById.get(from)!;
    const destination = world.flightById.get(landing)!;
    const prefs = defaultPreferences(45);
    const base = { ...emptyCharacter(race, 1, 44), moneyCopper: 1000000, source: "addon", name: "Rider",
      questLog: [], questsDone: [638], flightPoints: { known: world.flightPoints.map(p => p.id), unavailable: [] } };
    const profileAt = (loc: Partial<typeof origin> & { onTaxi?: true; zoneName?: string }) =>
      parseProfile(JSON.stringify({ ...base, ...loc }), world);
    const ground = profileAt({zone: origin.zone, x: origin.x, y: origin.y});
    const prep = await planRoute(d, { character: ground, preferences: prefs });
    const steps = decodeGuide(encodeGuideText(prep)).steps;
    const pickup = steps.findIndex(s => s.kind === "accept" && s.questId === quest.id);
    expect(pickup).toBeGreaterThan(0);
    const outbound = steps.slice(0, pickup).filter(s => s.kind === "fly");
    expect(outbound.map(s => s.flightTo)).toEqual([landing]);
    expect(outbound[0]).toMatchObject({ zone: origin.zone, x: origin.x, y: origin.y });
    expect(outbound.at(-1)?.arrival).toMatchObject({ zone: 440, mapID: 1446, x: destination.x, y: destination.y });

    const flying = profileAt({ zone: 400, zoneName: "Thousand Needles", x: 63, y: 40, onTaxi: true });
    expect([flying.x,flying.y]).toEqual([undefined,undefined]);
    expect(lastCharacterLocation({}, flying, world)).toBe("In flight over Thousand Needles");
    expect(flying.questsDone).toContain(638);
    const allowed = taxiLandingChoices(d, race).map(p => p.id);
    expect(allowed).toContain(landing);
    expect(allowed).not.toContain(otherFaction);
    for (const startingFlightPoint of [undefined, otherFaction, -1, 999999]) {
      expect(() => createRoutePlanner(d, { character: flying, preferences: prefs, startingFlightPoint })).toThrow(/flight destination/);
    }
    const picked = await planRoute(d, { character: flying, preferences: prefs, startingFlightPoint: landing });
    expect(picked.character.onTaxi).toBe(true);
    expect(picked.character.x).toBeUndefined();
    expect(picked.steps[0].walkFrom).toMatchObject({ zone: 440, x: destination.x, y: destination.y });
    expect(picked.steps.find(s => s.kind === "accept")).toMatchObject({ questId: 3520, zone: 440 });
    const landed = profileAt({zone:destination.zone, x:destination.x, y:destination.y, zoneName:"Tanaris"});
    expect(lastCharacterLocation({}, landed, d)).toBe("Tanaris");
    const actual = await planRoute(d, { character: landed, preferences: prefs, startingFlightPoint: otherFaction });
    expect(actual.character.onTaxi).toBeUndefined();
    expect(actual.steps[0].walkFrom).toMatchObject({ zone:440, x:destination.x, y:destination.y });
    expect(actual.steps.map(s => [s.title,s.time])).toEqual(picked.steps.map(s => [s.title,s.time]));
  },
);
