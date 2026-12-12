import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const shore = 148;
const ids = [938, 2845, 4491, 5321];
async function route(id: number, changes: Partial<CharacterProfile> = {}, full = false) {
  const q = world.questById.get(id)!;
  const data = full ? world : { ...world, quests: [q], questById: new Map([[id, q]]),
    children: new Map(), dungeons: [], dungeonById: new Map(), repeatables: [], mobReputation: [] };
  const start = q.start!;
  const character = { ...emptyCharacter(4, 1, q.level), zone: start.zone!, x: start.x!, y: start.y!,
    flightPoints: { known: world.flightPoints.map(p => p.id), unavailable: [] }, hearth: id === 5321 ? "Astranaar" : "Gadgetzan",
    questsDone: [...q.preAny, ...q.preAll], bagItems: {}, updatedAt: new Date().toISOString(), ...changes };
  return planRoute(data, { character, preferences: defaultPreferences(q.level + 1) }, { background: true });
}

it.each([...ids, 1560])("walks with the live follower on quest %i and exports its actual destination", async id => {
  const guide = await route(id);
  const own = guide.steps.filter(s => s.questId === id);
  expect(own[0].kind).toBe("accept");
  const follower = own.find(s => s.kind === "explore")!;
  expect(follower.walkOnly).toBe(true);
  expect(own.at(-1)?.kind).toBe("turnin");
  const end = guide.steps.findIndex(s => s.id === follower.id);
  expect(guide.steps.slice(guide.steps.indexOf(own[0]), end).some(s => ["hearth", "fly", "transport"].includes(s.kind))).toBe(false);
  const exported = decodeGuide(encodeGuide(guide)).steps.find(s => s.id === follower.id)!;
  expect(exported).toMatchObject({ zone: follower.zone, x: follower.x, y: follower.y, questId: id });
  expect(exported.objectiveRefs?.[0]?.questId).toBe(id);
  if (id === 2845) expect(own.map(s => s.kind)).toEqual(["accept", "collect", "explore", "turnin"]);
  if (id === 5321) {
    expect(follower).toMatchObject({ zone: shore, x: 41.7, y: 89.8 });
    expect(own.at(-1)).toMatchObject({ npcId: 11219, zone: 331 });
    expect(own.some(s => s.kind === "collect")).toBe(false);
  }
});

it("resumes a timed follower with its tool, keeps an expired or distant escort out, and honors attained credit", async () => {
  const logged = (id: number, seconds: number, ready = false) => [{ questId: id, title: world.questById.get(id)!.name,
    timeLeftSeconds: seconds, timeLeftVerified: true, readyForTurnIn: ready }];
  const active = { questLog: logged(4491, 1200), bagItems: { 11804: 1 } };
  const included = async (id: number, profile: Partial<CharacterProfile>) => (await route(id, profile)).steps.filter(s => s.questId === id);
  expect((await included(4491, active)).map(s => s.kind)).toEqual(["explore", "turnin"]);
  expect(await included(4491, { ...active, bagItems: {} })).toEqual([]);
  expect(await included(4491, { ...active, zone: 440 })).toEqual([]);
  expect(await included(4491, { ...active, questLog: logged(4491, 1) })).toEqual([]);
  const completedEscort = await included(5321, { zone: 331, x: 28, y: 36, bagItems: { 13536: 1 }, questLog: logged(5321, 240, true) });
  expect(completedEscort.map(s => s.kind)).toEqual(["turnin"]);
});

it("keeps the active Ringo escort together in a full-catalog route", async () => {
  const id = 4491;
  const guide = await route(id, {
    level: 55, hearth: "Marshal's Refuge", bagItems: { 11804: 1 },
    questLog: [{ questId: id, title: world.questById.get(id)!.name,
      timeLeftVerified: true, timeLeftSeconds: 1200, readyForTurnIn: false }],
  }, true);
  const own = guide.steps.filter(step => step.questId === id);
  expect(own.map(step => step.kind)).toEqual(["explore", "turnin"]);
  expect(guide.steps[0]).toMatchObject({ questId: id, walkOnly: true, zone: 490, x: 43.62, y: 8.5 });
}, 15000);

it("lets a timed parcel use normal transport and requires the egg at delivery", async () => {
  const guide = await route(3843);
  const quest = world.questById.get(3843)!;
  expect(quest.requiredParcel).toBe(11471);
  expect(guide.steps.some(s => s.kind === "fly" || s.kind === "transport")).toBe(true);
  expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: 3843 });
});
