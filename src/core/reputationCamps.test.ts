import { describe, expect, it } from "vitest";
import { buildReputationCamps, campNearPoint, estimateCampSeconds, planCampFarm } from "./reputationCamps";
import type { Dataset, Location, MobReputation } from "./types";

const dataset = { zoneById: new Map() } as Dataset;
const point = (x: number, y = 50, zone = 33): Location => ({ zone, x, y });
const mob = (id: number, spawnPoints: Location[], respawnSeconds = 300): MobReputation => ({
  creatureId: id, name: `Mob ${id}`, outdoor: true, minLevel: 38,
  awards: [], locations: [], spawnPoints, respawnSeconds,
});

describe("outdoor reputation camps", () => {
  it("counts walking within a camp once when using time between solo kills", () => {
    const [camp] = buildReputationCamps(dataset, [mob(7, [point(50), point(51)])]);
    const offers = new Map([[7, { gain: 1, combatSeconds: 8, cycleSeconds: 20 }]]);
    const first = planCampFarm(camp, offers, 1).seconds;
    expect(first).toBeLessThan(20);
    expect(planCampFarm(camp, offers, 2).seconds - first).toBeCloseTo(20);
    expect(planCampFarm(camp, offers, 3).seconds).toBeGreaterThan(300);
  });

  it("keeps spawns on opposite sides of a one-way ledge out of the same farming circuit", () => {
    const terrain: Dataset["terrain"] = { distance: (a, b) => a.x === b.x ? 0 : b.x < a.x ? 40 : 900, path: () => undefined };
    const data = { ...dataset, terrain };
    const lower = point(50), upper = point(51);
    const camps = buildReputationCamps(data, [mob(1, [lower]), mob(2, [upper])]);
    expect(camps).toHaveLength(2);
    const uphillCamp = camps.find(c => c.location.x === upper.x)!;
    expect(campNearPoint(data, uphillCamp, lower)).toBe(false);
  });
  it("waits for each respawn of a lone mob after the first kill", () => {
    const foreman = mob(4723, [point(42.64)], 390);
    const [camp] = buildReputationCamps(dataset, [foreman]);
    const offers = new Map([[4723, { gain: 5, combatSeconds: 8 }]]);
    expect(planCampFarm(camp, offers, 15)).toMatchObject({ gain: 15, seconds: 804, kills: [{ count: 3 }] });
    expect(planCampFarm(camp, offers, 5, false).seconds).toBe(398);
  });

  it("credits time spent away toward the next respawn, up to the actual timer", () => {
    const [camp] = buildReputationCamps(dataset, [mob(7, [point(50)], 390)]);
    const offers = new Map([[7, { gain: 5 }]]);
    expect(planCampFarm(camp, offers, 5, 150).seconds).toBe(248);
    expect(estimateCampSeconds(camp, new Map([[7, 2]]), offers, 150)).toBe(646);
    expect(planCampFarm(camp, offers, 5, 600).seconds).toBe(8);
  });

  it("fights overlapping respawns one at a time when all selected mobs are dead", () => {
    const [camp] = buildReputationCamps(dataset, [mob(7, [point(50)], 390), mob(8, [point(50.1)], 390)]);
    const counts = new Map([[7, 1], [8, 1]]);
    const offers = new Map([[7, { gain: 1, limit: 1 }], [8, { gain: 1, limit: 1 }]]);
    expect(estimateCampSeconds(camp, counts, offers, 0)).toBeCloseTo(390 + 16 + 3 / 7);
    expect(planCampFarm(camp, offers, 2, 0).seconds).toBeCloseTo(390 + 16 + 3 / 7);
  });

  it("keeps another species available while a recently cleared population respawns", () => {
    const [camp] = buildReputationCamps(dataset, [mob(7, [point(50)], 390), mob(8, [point(51)], 120)]);
    const offers = new Map([[7, { gain: 5 }], [8, { gain: 1 }]]);
    const stock = new Map([[7, 100]]);
    expect(planCampFarm(camp, offers, 1, stock)).toMatchObject({ location: point(51), seconds: 8 });
    expect(estimateCampSeconds(camp, new Map([[7, 1]]), offers, stock)).toBe(298);
    expect(camp.members.flatMap(m => m.spawns)).toEqual([point(50), point(51)]);
  });

  it("counts only distinct local spawn positions and separates distant populations", () => {
    const points = [point(10), point(10), point(10.2), point(70), point(10, 50, 17)];
    const camps = buildReputationCamps(dataset, [mob(1, points)]);
    expect(camps.map(c => c.members[0].spawnCount).sort()).toEqual([1, 1, 2]);
    const pair = camps.find(c => c.members[0].spawnCount === 2)!;
    const offers = new Map([[1, { gain: 1, combatSeconds: 8 }]]);
    expect(planCampFarm(pair, offers, 2).seconds).toBeLessThan(25);
    expect(planCampFarm(pair, offers, 3).seconds).toBeGreaterThan(315);
  });

  it("uses ordinary mobs while a better-paying named mob respawns", () => {
    const named = mob(1, [point(50)], 390);
    const workers = mob(2, Array.from({ length: 8 }, (_, i) => point(50.1 + i / 10)), 120);
    const [camp] = buildReputationCamps(dataset, [named, workers]);
    const offers = new Map([[1, { gain: 5 }], [2, { gain: 1 }]]);
    const mixed = planCampFarm(camp, offers, 150);
    expect(mixed.gain).toBe(150);
    expect(mixed.kills).toHaveLength(2);
    for (const [id, offer] of offers) {
      expect(mixed.seconds).toBeLessThan(planCampFarm(camp, new Map([[id, offer]]), 150).seconds);
    }
    const counts = new Map(mixed.kills.map(({ mob, count }) => [mob.creatureId, count]));
    expect(estimateCampSeconds(camp, counts, offers)).toBe(mixed.seconds);
    expect(planCampFarm(camp, offers, 5).kills).toMatchObject([{ mob: { creatureId: 1 }, count: 1 }]);
  });

  it("charges time to reach other mobs in the camp and respects finite awards", () => {
    const nearby = buildReputationCamps(dataset, [mob(1, [point(50)]), mob(2, [point(50.1)])])[0];
    const spread = buildReputationCamps(dataset, [mob(1, [point(50)]), mob(2, [point(54)])])[0];
    const offers = new Map([[1, { gain: 3, limit: 1 }], [2, { gain: 2, limit: 1 }]]);
    const plan = planCampFarm(spread, offers, 100);
    expect(plan.gain).toBe(5);
    expect(plan.seconds).toBeGreaterThan(planCampFarm(nearby, offers, 100).seconds + 10);
    expect(planCampFarm(spread, new Map(), 10).kills).toEqual([]);
  });

  it("uses one spawn for a legacy zone representative and skips explicitly empty spawn sets", () => {
    const locations = [{ ...point(50), count: 100 }];
    const old = { ...mob(1, []), locations, spawnPoints: undefined };
    const ambiguous = { ...mob(2, []), locations };
    const camps = buildReputationCamps(dataset, [old, ambiguous]);
    expect(camps).toHaveLength(1);
    expect(camps[0].members).toMatchObject([{ mob: { creatureId: 1 }, spawnCount: 1 }]);
  });

  it("directs a small farm to the eligible, faster kill even when another member is the camp center", () => {
    const expensive = mob(1, [point(50), point(50.1), point(50.2)]);
    const cheap = mob(2, [point(53)]);
    const [camp] = buildReputationCamps(dataset, [expensive, cheap]);
    const offers = new Map([[1, { gain: 25, combatSeconds: 12 }], [2, { gain: 2, combatSeconds: 4 }]]);
    const plan = planCampFarm(camp, offers, 2);
    expect(plan).toMatchObject({ location: point(53), kills: [{ mob: { creatureId: 2 }, count: 1 }], seconds: 4 });
    expect(planCampFarm(camp, new Map([[2, { gain: 2 }]]), 6).location).toEqual(point(53));
  });

  it("allows combat to start at the waypoint and prices walking between two separate packs", () => {
    const a = mob(1, [point(50), point(50.1)]);
    const b = mob(2, [point(53.9), point(54)]);
    const [camp] = buildReputationCamps(dataset, [a, b]);
    const offers = new Map([[1, { gain: 2, limit: 1 }], [2, { gain: 2, limit: 1 }]]);
    expect(planCampFarm(camp, offers, 2).seconds).toBe(8);
    // Two 8-second fights plus at least 114 yards between the packs at 7 yd/s.
    expect(planCampFarm(camp, offers, 4).seconds).toBeGreaterThanOrEqual(16 + 114 / 7 - 1e-6);
  });

  it("does not assume an ordinary respawn for a rare with no timer", () => {
    const unknown = { ...mob(42, [point(30)]), respawnSeconds: undefined };
    const data = { ...dataset, npcs: { 42: { id: 42, name: "Rare", rank: 4, subname: null, level: 38,
      friendly: null, zone: 33, locations: unknown.locations } } };
    expect(buildReputationCamps(data, [unknown])).toEqual([]);
    expect(buildReputationCamps(data, [{ ...unknown, respawnSeconds: 3600 }])).toHaveLength(1);
  });
});
