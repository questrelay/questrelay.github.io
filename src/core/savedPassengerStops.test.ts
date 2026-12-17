import { expect, it } from "vitest";
import { readGuideFile, refreshActionPrompts } from "./guideFile";
import { emptyCharacter, defaultPreferences } from "./guide";
import historical from "./savedPassengerStops.json";
import currentFlight from "../../public/data/forever/flight.json?raw";
import currentZones from "../../public/data/forever/zones.json?raw";
import { repairSavedPassengerStops } from "./savedPassengerStops";
import type { FlightData, GuideStep, Location, Zone } from "./types";

const catalog: FlightData = JSON.parse(currentFlight);
const zones = new Map((JSON.parse(currentZones) as Zone[]).map(z => [z.id, z]));
const oldIronforge = { zone: 1, x: 60.05, y: 28.77, z: 502.21 };
const oldStormwind = { zone: 12, x: 30.45, y: 38.59, z: 109.62 };
const newIronforge = { zone: 1537, x: 76.41, y: 51.23, z: 501.87 };
const newStormwind = { zone: 1519, x: 69, y: 30.94, z: 91.8 };
const taxi = { id: "s1", kind: "fly", zoneName: "Wetlands", title: "Fly to Ironforge", zone: 11, x: 9.52, y: 59.66,
  arrival: oldIronforge, flightTo: 6 } satisfies GuideStep;
const tram = { id: "s2", kind: "transport", title: "Take the tram to Stormwind", zoneName: "Dun Morogh",
  ...oldIronforge, arrival: oldStormwind, detail: "Walk to Ironforge in Dun Morogh (60.0, 28.8) · From Ironforge · about 2 min · Walk from Stormwind to Stormwind City (69.0, 30.9)",
  walkPath: "old boarding walk", arrivalPath: "old arrival walk", time: 42 } satisfies GuideStep;

it("restores full innkeeper names only on matching saved bind steps", () => {
  const bind: GuideStep = { id: "s2239", kind: "hearth", zoneName: "Undercity", zone: 1497, x: 67.74, y: 37.89,
    title: "Set hearthstone: Undercity", detail: "Bind at the inn in Tirisfal Glades, then return to the route",
    walkPath: "out", arrivalPath: "back", personalNote: "Visit the bank." };
  const ride = " · Ride the outdoor stretch on the way to this stop.";
  const [fixed, named] = refreshActionPrompts([bind, { ...bind, detail: "Bind with Norman in Undercity, then return to the route" + ride }]);
  expect(fixed).toEqual({ ...bind, npcId: 6741, npcName: "Innkeeper Norman",
    detail: "Speak to Innkeeper Norman in Undercity, then return to the route" });
  expect(named).toEqual({ ...fixed, detail: fixed.detail + ride });
  const other = [fixed, { ...bind, x: 65 }, { ...bind, zone: 85 }, { ...bind, title: "Hearth to Undercity" },
    { ...bind, npcId: 123 }, { ...bind, detail: "My own instructions" }];
  expect(refreshActionPrompts(other)).toBe(other);
});

it("keeps both walks and progress keys when updating the old lift prompt", () => {
  const lift: GuideStep = { id: "s24", kind: "transport", zoneName: "Thunder Bluff", zone: 1638, x: 52.22, y: 25.59,
    title: "Take the lift to North lift upper landing", arrival: { zone: 1638, mapID: 1456, x: 54.22, y: 26.91 },
    detail: "From North lift lower landing · about 30 sec · Select Done after stepping off at the destination platform · Walk from North lift upper landing",
    walkPath: "out", arrivalPath: "back" };
  const review: GuideStep = { ...lift, kind: "train", title: "Review Warrior training with Teacher", npcId: 12,
    detail: "Mark this visit done after choosing your lessons.", personalNote: "Remember to ask about axes." };
  const [fixed, trainer] = refreshActionPrompts([lift, review]);
  expect(fixed).toEqual({ ...lift, detail: "From North lift lower landing · about 30 sec · Walk off at the destination · Walk from North lift upper landing" });
  expect(trainer).toEqual({ ...review, detail: "Close the trainer window to continue." });
});

it("repairs the known departure and landing on all 16 original passenger connections", () => {
  let cases = 0;
  for (const service of historical) {
    for (const [start, end] of [[service.a, service.b], [service.b, service.a]]) {
      for (const oldFrom of start.oldPins) for (const oldTo of end.oldPins) {
        const old = { ...tram, ...oldFrom, arrival: oldTo, title: `Take the ${service.kind} to ${end.oldName}`,
          detail: `From ${start.oldName} · about 4 min` };
        const [fixed] = repairSavedPassengerStops([old]);
        const board = catalog.points.find(p => p.id === start.terminalId)!;
        const land = catalog.points.find(p => p.id === end.terminalId)!;
        expect(fixed).toMatchObject({ id: old.id, kind: old.kind, zone: board.zone, zoneName: zones.get(board.zone)!.name,
          x: board.x, y: board.y, z: board.z, arrival: { zone: land.zone, x: land.x, y: land.y, z: land.z,
            mapID: zones.get(land.zone)!.map!.id }, walkPath: undefined, arrivalPath: undefined });
        if (service.returnVia && start === service.b) {
          expect(fixed.title).toContain("via Southshore");
          expect(fixed.detail).toMatch(/stay aboard.*Southshore.*regenerate/i);
        }
        cases++;
      }
    }
  }
  expect(cases).toBe(16);
});

it("keeps real connecting taxis and quest destinations, clearing only the stale walks", () => {
  const connectingTaxi: GuideStep = { ...taxi, ...oldStormwind, id: "s3", walkFrom: oldStormwind,
    walkPath: "from the old landing", arrival: { zone: 40, x: 50, y: 50 }, flightTo: 4 };
  const original = [taxi, { ...tram, journeyDestination: oldStormwind }, connectingTaxi];
  const fixed = repairSavedPassengerStops(original);
  expect(fixed[0]).toEqual(taxi);
  expect(fixed[1]).toMatchObject({ ...newIronforge, walkFrom: oldIronforge, arrival: newStormwind, journeyDestination: oldStormwind,
    id: tram.id, time: tram.time });
  expect(fixed[1].detail).toContain("Ironforge tram station");
  expect(fixed[1].detail).not.toContain("60.0, 28.8");
  expect(fixed[2]).toMatchObject({ ...oldStormwind, arrival: connectingTaxi.arrival, flightTo: 4,
    walkFrom: newStormwind, walkPath: undefined });
  expect(repairSavedPassengerStops(fixed)).toBe(fixed);
  expect(original[1].x).toBe(oldIronforge.x);
});

it("keeps manually edited, ambiguous and unrelated transports intact", () => {
  const edits: GuideStep[] = [{ ...tram, arrival: undefined }, { ...tram, arrival: { ...oldStormwind, x: 30.46 } },
    { ...tram, x: 60.051 }, { ...tram, z: 10 }, { ...tram, detail: "Meet guild first" }, { ...tram, kind: "fly" },
    { ...tram, title: "Take the tram to my stop" }, { ...tram, arrival: {} as Location }];
  expect(repairSavedPassengerStops(edits)).toBe(edits);
});

it("retargets an explicit walk to the former boarding point and preserves the following bag action", () => {
  const approach: GuideStep = { id: "approach", kind: "travel", ...oldIronforge, title: "Walk to Ironforge",
    detail: "From the gates", zoneName: "Dun Morogh", walkPath: "old" };
  const bag: GuideStep = { id: "bag", kind: "accept", title: "Read the letter", zone: 0, zoneName: "Azeroth" };
  const fixed = repairSavedPassengerStops([approach, tram, bag]);
  expect(fixed[0]).toMatchObject({ id: approach.id, ...newIronforge, title: "Walk to Ironforge tram station", walkPath: undefined });
  expect(fixed[1].walkFrom).toMatchObject(newIronforge);
  expect(fixed[2]).toBe(bag);
});

it("repairs a stored or imported itinerary without changing its identity or progress markers", () => {
  const value = { id: "old-guide", routeRevision: "original", format: "questrelay", version: 1, edition: "forever",
    name: "Legacy", createdAt: "2026-11-12T12:00:00Z", character: emptyCharacter(), preferences: defaultPreferences(),
    summary: { startLevel: 1, targetLevel: 2, questCount: 0, estimatedMinutes: 42, zones: [], professions: [],
      levelCurve: [], xpBreakdown: { quests: 0 } }, steps: [{ ...tram, done: true }] };
  const repaired = readGuideFile(value)!;
  expect(repaired).toMatchObject({ id: value.id, routeRevision: value.routeRevision, summary: value.summary,
    steps: [expect.objectContaining({ id: tram.id, done: true, ...newIronforge })] });
});
