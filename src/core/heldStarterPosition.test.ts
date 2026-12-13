import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuideText } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter, sanitizeProfile } from "./guide";
import { readGuideFile } from "./guideFile";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, PlanPreferences, StartPosition } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function exportScoped(ids: number[], character: CharacterProfile, preferences: PlanPreferences, startPosition?: StartPosition) {
  const quests = ids.map(id => world.questById.get(id)!);
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => ids.includes(id)) }));
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])),
    repeatables: world.repeatables.filter(r => ids.includes(r.id)), mobReputation: [] };
  const guide = await planRoute(data, { character, preferences, startPosition });
  const [prepared] = await prepareAddonGuides([guide], data);
  return { guide, steps: decodeGuide(encodeGuideText(prepared)).steps };
}

function exportClaw(position: Partial<CharacterProfile>) {
  return exportScoped([2], { ...emptyCharacter(2, 1, 30), questsDone: [6383], bagItems: { 16305: 1 }, ...position },
    defaultPreferences(31));
}

it("uses only coordinate pairs belonging to an identified map, through sync and direct planning", async () => {
  for (const position of [
    { zoneName: "Vallée de Strangleronce", x: 42, y: 63 },
    { zone: 331, x: "42" as unknown as number, y: 999 },
    { zone: 331, x: -1, y: 52 }, { zone: 331, x: 30, y: NaN }, { zone: 331, x: 0, y: 0 },
  ]) {
    const profile = { ...emptyCharacter(2, 1, 30), ...position, source: "addon" as const, questsDone: [6383], bagItems: { 16305: 1 } };
    const snapshot = sanitizeProfile(profile, world);
    expect([snapshot.x, snapshot.y]).toEqual([undefined, undefined]);
    for (const input of [snapshot, profile]) {
      const { guide, steps } = await exportClaw(input);
      const use = steps.find(s => s.sourceItem === 16305);
      expect(use?.kind).toBe("accept");
      expect([use?.x, use?.y, guide.character.x, guide.character.y]).toEqual([undefined, undefined, undefined, undefined]);
    }
  }
  const position = sanitizeProfile({ ...emptyCharacter(), source: "addon", zoneName: "Ashenvale", x: 0, y: 64 }, world);
  expect(position).toMatchObject({ zone: 331, x: 0, y: 64 });
});

it.each([{ zone: 331 }, { zone: 331, x: 12 }, { zoneName: "Dire Maul" }, { zone: 2557, zoneName: "Hache-tripes" }])(
  "uses a carried claw without fabricating a pin or departing path for %o", async position => {
    const { guide, steps } = await exportClaw(position);
    const take = steps.find(s => s.kind === "accept" && s.questId === 2)!;
    expect(take.detail).toMatch(/in your bags/);
    expect([take.x, take.y, take.walkPath]).toEqual([undefined, undefined, undefined]);
    expect(guide.steps.find(s => s.id === take.id)?.travelMinutes).toBeUndefined();
    const next = steps[steps.findIndex(s => s.id === take.id) + 1];
    expect(next.walkPath).toBeUndefined();
    expect(guide.steps.find(s => s.id === next.id)?.walkFrom).toBeUndefined();
    expect(steps.find(s => s.kind === "turnin")).toMatchObject({ x: 73.78, y: 61.46 });
  });

it("preserves an actual player position, even when those coordinates happen to be 50/50", async () => {
  for (const [x, y] of [[72.1, 60.9], [50, 50]]) {
    const { guide, steps } = await exportClaw({ zone: 331, x, y });
    expect(steps[0]).toMatchObject({ kind: "accept", x, y, sourceItem: 16305 });
    expect(guide.steps[0].travelMinutes).toBeUndefined();
    expect(guide.steps[1].walkFrom).toMatchObject({ zone: 331, x, y });
  }
});

it("uses a specific dungeon wing's entrance when its area is known", async () => {
  const { steps } = await exportClaw({ zone: 10022, zoneName: "Hache-tripes" });
  expect(steps[0]).toMatchObject({ kind: "accept", zone: 357, x: 62.92, y: 24.91 });
});

it("uses a chosen start for carried items and addon walks even if the profile was flying or in an instance", async () => {
  const startPosition = { zone: 331, x: 50, y: 50 };
  for (const capture of [{ zone: 10022 }, { zone: 331, onTaxi: true as const }]) {
    const character = { ...emptyCharacter(2, 1, 30), source: "addon" as const, ...capture,
      questsDone: [6383], bagItems: { 16305: 1 } };
    const { guide, steps } = await exportScoped([2], character, defaultPreferences(31), startPosition);
    expect(guide.character).toMatchObject(capture);
    expect(steps[0]).toMatchObject({ kind: "accept", sourceItem: 16305, ...startPosition });
    expect(guide.steps[0].travelMinutes).toBeUndefined();
    expect(guide.steps[1].walkFrom).toMatchObject(startPosition);
    expect(readGuideFile(guide)?.steps[0]).toMatchObject(startPosition);
  }
});

it("repairs an old initial bag waypoint and its outgoing leg only when the saved profile proves the placeholder", async () => {
  const { guide } = await exportClaw({ zone: 331, x: 12 });
  const legacy = structuredClone(guide);
  legacy.character.x = 12; // Older guides kept a partial coordinate pair on the profile.
  const fake = { zone: 331, x: 12, y: 50 };
  Object.assign(legacy.steps[0], fake, { travelMinutes: 10 });
  const oldPath = "1414:50000,50000;51121,50200";
  Object.assign(legacy.steps[1], { walkFrom: fake, walkPath: oldPath });
  const repaired = readGuideFile(legacy)!;
  expect([repaired.steps[0].x, repaired.steps[0].y, repaired.steps[0].travelMinutes,
    repaired.steps[1].walkFrom, repaired.steps[1].walkPath]).toEqual(Array(5).fill(undefined));
  expect(repaired.steps.map(s => s.id)).toEqual(legacy.steps.map(s => s.id));
  expect(repaired.steps[1]).toMatchObject({ x: 73.78, y: 61.46 });
  legacy.character.y = 50;
  expect(readGuideFile(legacy)!.steps[0]).toMatchObject(fake);
  expect(readGuideFile(legacy)!.steps[1].walkPath).toBe(oldPath);
});

it("keeps both batched Light's Hope writ pickups independent of a physical meeting point", async () => {
  const { steps } = await exportScoped([9179, 9181], { ...emptyCharacter(6, 1, 60), zone: 139,
    bagItems: { 22601: 1, 22602: 1 } }, { ...defaultPreferences(60), reputationGoals: [{ factionId: 529, target: "exalted" }] });
  const pickups = steps.filter(s => s.kind === "accept");
  expect(pickups.map(s => s.sourceItem).sort()).toEqual([22601, 22602]);
  expect(pickups.every(s => s.x === undefined && s.y === undefined && !s.walkPath)).toBe(true);
  expect(steps.filter(s => s.kind === "turnin")).toHaveLength(2);
});

it("starts the Ancient Leaf from inventory before the separately requested Molten Core run", async () => {
  const { steps } = await exportScoped([7632], { ...emptyCharacter(2, 3, 60), zone: 361, bagItems: { 18703: 1 } },
    { ...defaultPreferences(60), dungeons: [2717], mandatoryDungeons: [2717] });
  expect(steps[0]).toMatchObject({ kind: "accept", questId: 7632, sourceItem: 18703 });
  expect([steps[0].x, steps[0].y, steps[1].walkPath]).toEqual([undefined, undefined, undefined]);
  expect(steps.findIndex(s => s.kind === "dungeon")).toBeGreaterThan(0);
  expect(steps.find(s => s.kind === "turnin" && s.questId === 7632)?.x).toBeGreaterThan(0);
});

it("opens the daily Azure Silk Hood writ here and keeps the Cowardly Peon's hand-in coordinates", async () => {
  const { steps } = await exportScoped([94249], { ...emptyCharacter(2, 1, 60), zone: 331, bagItems: { 264049: 1, 7048: 1 } },
    { ...defaultPreferences(60), reputationGoals: [{ factionId: 2587, target: "exalted" }] });
  const pickup = steps.find(s => s.kind === "accept" && s.sourceItem === 264049);
  expect(pickup, steps.map(s => s.title).join(", ")).toBeDefined();
  expect([pickup!.x, pickup!.y, pickup!.walkPath]).toEqual([undefined, undefined, undefined]);
  expect(steps.find(s => s.questId === 94249 && s.kind === "reputation")).toMatchObject({ x: 78.21, y: 69.07 });
});
