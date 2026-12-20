import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProgress, defaultPreferences, defaultSettings, emptyCharacter } from "./guide";
import { exportBackup, importBackup, loadActiveGuideId, loadCharacterLocations, loadGuides, loadProfile,
  loadOtherProfiles, loadProgressMap, loadSettings, persistBackup, resetAll, saveCharacterLocations, saveGuides, saveProfile, storageKeys } from "./storage";
import { guideFromFile, guideToFile } from "./addon";
import type { Guide } from "./types";
import savedLootSites from "./savedLootWaypoints.json";

const locations = {
  '["mara","forever"]': { zoneName: "Durotar", updatedAt: "2026-06-04T19:32:00Z" },
  '["mara",""]': { zoneName: "Ironforge" },
};

const damagedLocations = {
  ...locations,
  '["fen","forever"]': { zoneName: "  The Barrens ", updatedAt: 17 },
  '["kai",""]': { zoneName: "Moonglade", updatedAt: "invalid" },
  '["tara","forever"]': { zoneName: 14 },
  '["miri",""]': { zoneName: "  " },
  '["cal",""]': { zoneName: " UNKNOWN " },
  '["nid",""]': null,
  '["",""]': { zoneName: "Ghost zone" },
  '["mara",4]': { zoneName: "Ghost zone" },
  ["__proto__"]: { zoneName: "Ghost zone" },
};

const salvagedLocations = {
  ...locations,
  '["fen","forever"]': { zoneName: "The Barrens" },
  '["kai",""]': { zoneName: "Moonglade" },
};

describe("saved character locations", () => {
  beforeEach(() => {
    const entries = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("upgrades a first-name-only snapshot without duplicating the character or removing a namesake", () => {
    const first = { ...emptyCharacter(), name: "Mara", playerGuid: "Player-1-AA", source: "addon" as const };
    const second = { ...first, playerGuid: "Player-1-BB" };
    saveProfile(first);
    saveProfile(second);
    saveProfile({ ...first, name: "Mara Stonehoof" });
    expect(loadOtherProfiles()).toEqual([second]);
    saveProfile({ ...second, name: "Mara Wildhorn" });
    expect(loadOtherProfiles().map(p => p.name)).toEqual(["Mara Stonehoof"]);
  });

  it("retains one addon snapshot per alt through switches, backups, restore and reset", () => {
    const first = { ...emptyCharacter(), name: "Mara", realm: "Forever", source: "addon" as const };
    const second = { ...first, realm: "Classic" };
    const latest = { ...first, name: "MARA", level: 42 };
    saveProfile(first);
    saveProfile(second);
    expect(loadOtherProfiles()).toEqual([first]);
    saveProfile(latest);
    saveProfile({ ...latest, level: 43 });
    expect(loadProfile()?.level).toBe(43);
    expect(loadOtherProfiles()).toEqual([second]);
    const backup = exportBackup(defaultSettings(), [], null, {}, loadProfile(), {}, loadOtherProfiles());
    resetAll();
    expect(loadOtherProfiles()).toEqual([]);
    persistBackup(importBackup(backup));
    expect(loadOtherProfiles()).toEqual([second]);
    persistBackup(importBackup(exportBackup(defaultSettings(), [], null, {}, null)));
    expect(loadOtherProfiles()).toEqual([]);
  });

  it("persists each character's reported location and clears it on reset", () => {
    saveCharacterLocations(locations);
    expect(loadCharacterLocations()).toEqual(locations);
    resetAll();
    expect(loadCharacterLocations()).toEqual({});
  });

  it("loads usable entries from damaged local data", () => {
    localStorage.setItem(storageKeys().characterLocations, JSON.stringify(damagedLocations));
    expect(loadCharacterLocations()).toEqual(salvagedLocations);
  });

  it("round-trips the saved locations through a backup", () => {
    const text = exportBackup(defaultSettings(), [], null, {}, null, locations);
    expect(importBackup(text).characterLocations).toEqual(locations);
  });

  it("retains separate sightings for recreated characters through reload and backup import", () => {
    const key = '["mara","forever"]';
    const locations = { [key]: [
      { zoneName: "Durotar", race: 2, class: 1, playerGuid: "Player-1-AAA" },
      { zoneName: "Thunder Bluff", race: 6, class: 1, playerGuid: "Player-1-BBB" },
    ] };
    saveCharacterLocations(locations);
    expect(loadCharacterLocations()).toEqual(locations);
    const backup = JSON.parse(exportBackup(defaultSettings(), [], null, {}, null, locations));
    backup.characterLocations[key].push({ zoneName: "Orgrimmar", playerGuid: "malformed" });
    expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual(locations);
  });

  it("salvages usable locations from a backup", () => {
    const backup = { ...JSON.parse(exportBackup(defaultSettings(), [], null, {}, null)), characterLocations: damagedLocations };
    expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual(salvagedLocations);
  });

  it("restores an empty index when an older or damaged backup has no usable location map", () => {
    for (const characterLocations of [undefined, null, false, [], "Durotar"]) {
      const backup = { ...JSON.parse(exportBackup(defaultSettings(), [], null, {}, null)), characterLocations };
      expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual({});
    }
  });
});

const guide: Guide = {
  format: "questrelay", version: 1, edition: "forever", id: "g1", name: "Elwynn", createdAt: "2026-01-01T00:00:00Z",
  character: emptyCharacter(), preferences: defaultPreferences(2),
  steps: [{ kind: "note", id: "s1", title: "Visit Northshire", zone: 12, zoneName: "Elwynn Forest" }],
  summary: { startLevel: 1, targetLevel: 2, reachedLevel: 2, totalXp: 400, questCount: 1, stepCount: 1,
    estimatedMinutes: 3, zones: [], xpBreakdown: { quests: 400, mobs: 0, exploration: 0, dungeons: 0 },
    professions: [], levelCurve: [], dungeons: 0, classQuests: 0, reputations: [] },
};

it("rejects damaged quest-box item lists when importing a saved guide", () => {
  const make = (bundleItems: unknown) => JSON.stringify({ ...guide, steps: [{ ...guide.steps[0],
    kind: "use", shoppingItem: { id: 10, bagTarget: 1, bundleItems } }] });
  expect(guideFromFile(make([{ id: 10, count: 1 }, { id: 11, count: 1, result: 14 }])).steps).toHaveLength(1);
  for (const damaged of [[], "tools", [null], [{ id: 11, count: 1 }], [{ id: 10, count: 1, result: -1 }],
    [{ id: 10, count: 1 }, { id: 10, count: 1 }]]) expect(() => guideFromFile(make(damaged))).toThrow();
});

describe("version-one library upgrades", () => {
  const source = "priorplanner";
  const prefix = source + ".v1.";
  const saved = {
    guides: [{ ...guide, format: source }], settings: { ...defaultSettings(), onboardingDone: true },
    active: guide.id, progress: { [guide.id]: { ...createProgress(guide), completed: ["s1"] } },
    profile: guide.character, characterLocations: locations, onboarding: true,
  };
  let entries: Map<string, string>;
  function openStore() {
    const store = {
      get length() { return entries.size; },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => { entries.set(key, value); }),
      removeItem: (key: string) => { entries.delete(key); },
    };
    vi.stubGlobal("localStorage", store);
    return store;
  }
  beforeEach(() => {
    entries = new Map(Object.entries(saved).map(([key, value]) => [prefix + key, JSON.stringify(value)]));
    openStore();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("copies the library, progress, settings and identity before removing its original keys", () => {
    entries.set("other.v1.guides", JSON.stringify([{ id: "other", steps: [] }]));
    expect(loadSettings(defaultSettings())).toEqual(saved.settings);
    expect(loadGuides()).toEqual([guide]);
    expect(loadActiveGuideId()).toBe(guide.id);
    expect(loadProgressMap()).toEqual(saved.progress);
    expect(loadProfile()).toEqual(saved.profile);
    expect(loadCharacterLocations()).toEqual(locations);
    expect([...entries.keys()].filter(k => k.startsWith(prefix))).toEqual([]);
    expect(entries.has("other.v1.guides")).toBe(true);
    expect(entries.get(storageKeys().onboarding)).toBe("true");
    expect(JSON.parse(entries.get(storageKeys().guides)!)[0].format).toBe("questrelay");
  });

  it("repairs the old crystal camp and connected walks in stored and imported guides", () => {
    const rare = { zone: 33, x: 36.41, y: 55.94, z: 44 };
    const camp = { zone: 33, x: 41.55, y: 43.48, z: 40 };
    const port = { zone: 33, x: 27.12, y: 77.21 };
    const oldPath = "1415:44062,93409;45746,89553";
    const collect = { kind: "collect" as const, id: "s83", title: "Collect Singing Blue Crystal ×10", zoneName: "Stranglethorn Vale",
      questId: 600, detail: "Loot from Verifonix · Quest: Venture Company Mining", objectiveRefs: [{ questId: 600, index: 1 }],
      ...rare, walkPath: oldPath, npcId: 14492, npcName: "Verifonix" };
    const turnin = { ...port, zoneName: collect.zoneName, kind: "turnin" as const, id: "s84", questId: 600, title: "Turn in", walkFrom: rare, walkPath: oldPath };
    const custom = { ...collect, id: "custom", y: 56.25 };
    const moved = { ...collect, ...camp, detail: "Loot from Venture Co. Strip Miner · Quest: Venture Company Mining" };
    const [retargeted, customized] = guideFromFile(JSON.stringify({ ...guide, steps: [moved, { ...moved, npcId: 675 }] })).steps;
    expect(retargeted).toEqual({ ...moved, npcId: 674, npcName: "Venture Co. Strip Miner" });
    expect(customized.npcId).toBe(675);
    for (const kind of ["travel", "fly"] as const) {
      const before = { ...(kind === "travel" ? rare : port), zoneName: collect.zoneName, kind, id: "s82", title: "Reach the camp",
        walkPath: oldPath, arrivalPath: oldPath, journeyDestination: rare };
      const original = { ...guide, steps: [before, collect, turnin, custom] };
      entries.set(storageKeys().guides, JSON.stringify([original]));
      const [stored] = loadGuides();
      expect(stored.id).toBe(guide.id);
      for (const result of [stored, guideFromFile(JSON.stringify(original))]) {
        expect(result.summary).toEqual(guide.summary);
        const [approach, crystal, back, other] = result.steps;
        expect(crystal).toMatchObject({ ...camp, id: "s83", objectiveRefs: collect.objectiveRefs, detail: expect.stringContaining("Strip Miner") });
        expect(crystal.walkPath).toBeUndefined();
        expect(crystal).toMatchObject({ npcId: 674, npcName: "Venture Co. Strip Miner" });
        expect(approach.journeyDestination).toEqual(camp);
        expect(approach.arrivalPath).toBeUndefined();
        expect(approach).toMatchObject(kind === "travel" ? camp : { ...port, walkPath: oldPath });
        if (kind === "travel") expect(approach.walkPath).toBeUndefined();
        expect(back).toMatchObject({ ...port, id: "s84", walkFrom: camp });
        expect(back.walkPath).toBeUndefined();
        expect(other).toEqual(custom);
      }
    }
  });

  it("restores missing loot targets on previously corrected collection pins without changing their walking paths", () => {
    for (const site of savedLootSites) {
      if (!site.oldNpcId) continue;
      for (const questId of site.quests) {
        const farm = { kind: "collect", id: "farm", title: "Collect supplies", zoneName: "Saved zone", questId,
          zone: site.zone, x: site.x, y: site.y, detail: `Loot from ${site.npc} · Quest: Farm`, walkPath: "existing terrain",
          objectiveRefs: [{ questId, index: 1 }] };
        const json = { ...guide, steps: [farm, { ...farm, id: "partial", npcId: site.npcId },
          { ...farm, id: "custom", npcName: "A different creature" }] };
        const [saved, partial, custom] = guideFromFile(JSON.stringify(json)).steps;
        expect(saved).toEqual({ ...farm, npcId: site.npcId, npcName: site.npc });
        expect(partial).toEqual({ ...saved, id: "partial" });
        expect(custom).toEqual(json.steps[2]);
      }
    }
  });

  it("repairs only the old standalone Goliath hunt cards and their attached walks", () => {
    const pickup = { id: "s99", kind: "accept", questId: 92707, sourceItem: 253711, npcId: 218032, npcName: "Witherbark Goliath",
      title: "Loot: The Giant in the Den", detail: "Kill Witherbark Goliath, loot the quest starter, then use it to accept the quest",
      zone: 45, zoneName: "Arathi Highlands", x: 67.8, y: 79.4, walkPath: "old path" };
    const oldStarterPins = [[67.8, 79.4], [68.4, 80.4], [68.4, 80.6], [69.2, 81.4],
      [69.2, 82.6], [69.4, 81.6], [69.6, 81.4], [69.6, 81.6]];
    for (const [x, y] of oldStarterPins) {
      const repaired = guideFromFile(JSON.stringify({ ...guide, steps: [{ ...pickup, x, y }] })).steps[0];
      expect(repaired, `old hunt at ${x}, ${y}`).toMatchObject({ zone: 45, x: 68, y: 74 });
    }
    const collect = { id: "s100", kind: "collect", questId: 92707, objectiveRefs: [{ questId: 92707, index: 1, name: "Goliath's Wristguards" }],
      title: "Collect Goliath's Wristguards", detail: "Loot from Witherbark Goliath · Quest: The Giant in the Den",
      zone: 45, zoneName: "Arathi Highlands", x: 69.2, y: 81.4, walkPath: "old path" };
    const delivery = { id: "s101", kind: "turnin", title: "Turn in: The Giant in the Den", zone: 45, zoneName: "Arathi Highlands",
      x: 74.24, y: 33.92, walkFrom: { zone: 45, x: 69.2, y: 81.4 }, walkPath: "from old creature" };
    const overrides = [{ ...pickup, x: 68.4, y: 81.4 }, { ...pickup, sourceItem: 123 }, { ...pickup, detail: "Custom hunt" },
      { ...collect, npcName: "Another mob" }, { ...collect, objectiveRefs: [{ questId: 92707, index: 2 }] }];
    const parsed = guideFromFile(JSON.stringify({ ...guide, steps: [pickup, collect, delivery, ...overrides] }));
    const [hunt, recovery, turnin] = parsed.steps;
    expect(hunt).toMatchObject({ id: "s99", kind: "accept", sourceItem: 253711, zone: 45, x: 68, y: 74,
      detail: expect.stringMatching(/Witherbark Mallet.*cave entrance.*southeastern chamber.*gong.*Goliath.*Wristguards/i) });
    expect(recovery).toMatchObject({ id: "s100", kind: "collect", objectiveRefs: collect.objectiveRefs, zone: 45, x: 68, y: 74,
      detail: expect.stringMatching(/Witherbark Mallet.*cave entrance.*southeastern chamber.*gong/i) });
    expect(hunt.walkPath).toBeUndefined();
    expect(recovery.walkPath).toBeUndefined();
    expect(turnin.walkPath).toBeUndefined();
    expect(turnin).toMatchObject({ id: delivery.id, x: delivery.x, y: delivery.y });
    expect(parsed.steps.slice(3)).toEqual(overrides);
    expect(guideFromFile(JSON.stringify(parsed)).steps).toEqual(parsed.steps);
  });

  it("moves the old Blackrock Spire quest starter across zones and keeps any real transit", () => {
    const old = { zone: 33, x: 54.6, y: 3.6 };
    const hall = { zone: 46, x: 34.94, y: 27.86, z: 278.26 };
    const detail = "For Blackrock Spire · Kill Scarshield Quartermaster, loot the quest starter, then use it to accept the quest";
    const pickup = { id: "starter", title: "Loot: Blackhand's Command", kind: "accept", questId: 7761, sourceItem: 18987,
      npcId: 9046, zoneName: "Stranglethorn Vale", ...old, detail };
    const travel = { id: "out", kind: "travel", zone: 51, zoneName: "Searing Gorge", x: 34.8, y: 85.3,
      title: "Travel to Searing Gorge", detail: "From Stranglethorn Vale · about 15 min", walkFrom: old, walkPath: "stale" };
    const boat = { id: "crossing", kind: "transport", zone: 17, zoneName: "The Barrens", title: "Take the boat to Booty Bay",
      walkPath: "to the boat", arrivalPath: "to the old camp", journeyDestination: old };
    const approach = { id: "in", kind: "travel", ...old, zoneName: "Stranglethorn Vale", title: "Travel to Stranglethorn Vale",
      detail: "From Duskwood · about 3 min", walkPath: "stale", journeyDestination: old };
    const custom = { ...pickup, detail: "Meet friends here" };
    const result = (prev: typeof boat | typeof approach) => guideFromFile(JSON.stringify({ ...guide, steps: [prev, pickup, travel, custom] })).steps;
    const [keep, repaired, leave, untouched] = result(boat);
    expect(keep).toMatchObject({ ...boat, journeyDestination: hall, arrivalPath: undefined });
    expect(repaired).toMatchObject({ ...hall, zoneName: "Burning Steppes", id: pickup.id, detail: expect.stringContaining("Travel to Blackrock Mountain") });
    expect(leave).toMatchObject({ walkFrom: hall, title: travel.title, detail: expect.stringContaining("Blackrock Mountain") });
    expect(leave.detail).not.toMatch(/Stranglethorn|15 min/);
    expect(leave.walkPath).toBeUndefined();
    expect(untouched).toEqual(custom);
    const [retargeted] = result(approach);
    expect(retargeted).toMatchObject({ ...hall, zoneName: "Burning Steppes", title: "Travel to Blackrock Mountain",
      journeyDestination: hall, walkPath: undefined });
  });

  it("repairs old stack farms without moving short, merged or customized objectives", () => {
    const old = { id: "bones", kind: "collect", zone: 139, zoneName: "Eastern Plaguelands", x: 21.95, y: 25.76,
      questId: 9127, title: "Collect Bone Fragments ×30", detail: "Loot from Lord Darkscythe · Quest: Bone Fragments" };
    const short = { ...old, id: "short", title: "Collect Bone Fragments ×5" };
    const merged = { ...old, id: "merged", objectiveRefs: [{ questId: 9127, index: 1 }, { questId: 9126, index: 1 }] };
    const custom = { ...old, id: "custom", detail: "Collect your remaining fragments here" };
    const malformed = { ...old, id: "malformed", detail: 5 };
    const yeti = { ...old, id: "yeti", questId: 7733, zone: 357, x: 55.29, y: 53.76, title: "Collect Rage Scar Yeti Hide ×10",
      detail: "Loot from Lurking Feral Scar · Quest: Improved Quality", minCombatLevel: 46 };
    const result = guideFromFile(JSON.stringify({ ...guide, steps: [old, short, merged, custom, malformed, yeti] }));
    expect(result.steps[0]).toMatchObject({ id: "bones", x: 14.28, y: 25.26, detail: "Loot from Scourge Soldier · Quest: Bone Fragments" });
    expect(result.steps.slice(1, 5)).toEqual([short, merged, custom, malformed]);
    expect(result.steps[5]).toMatchObject({ id: "yeti", x: 53.28, y: 31.85, minCombatLevel: 46, detail: expect.stringContaining("Rage Scar Yeti ·") });
  });

  it("preserves current guides and adds missing records from an older library", () => {
    const current = { ...guide, id: "current", name: "New entry" };
    entries.set(storageKeys().guides, JSON.stringify([current]));
    entries.set(storageKeys().active, JSON.stringify(current.id));
    expect(loadGuides()).toEqual([current, guide]);
    expect(loadActiveGuideId()).toBe(current.id);
  });

  it("keeps a quota-limited library editable and retries on the next load", () => {
    const store = openStore();
    store.setItem.mockImplementation((key, value) => {
      if (key === storageKeys().guides) throw new Error("Storage quota exceeded");
      entries.set(key, value);
    });
    expect(loadGuides()).toEqual([guide]);
    expect(entries.has(prefix + "guides")).toBe(true);
    expect(entries.has(prefix + "settings")).toBe(true);
    const renamed = { ...guide, name: "Renamed guide" };
    saveGuides([renamed]);
    expect(JSON.parse(entries.get(prefix + "guides")!)[0].name).toBe(renamed.name);
    openStore();
    expect(loadGuides()).toEqual([renamed]);
    expect([...entries.keys()].some(key => key.startsWith(prefix))).toBe(false);
  });

  it("retains the original when a write cannot be verified", () => {
    openStore().setItem.mockImplementation(() => {});
    expect(loadGuides()).toEqual([guide]);
    expect(entries.has(prefix + "guides")).toBe(true);
    expect(entries.size).toBe(Object.keys(saved).length);
  });

  it("leaves ambiguous or malformed namespaces alone", () => {
    entries.set("another.v1.settings", JSON.stringify(saved.settings));
    expect(loadGuides()).toEqual([]);
    entries.delete("another.v1.settings");
    entries.set(prefix + "guides", JSON.stringify([{ ...guide, format: "unrelated" }]));
    openStore();
    expect(loadGuides()).toEqual([]);
    expect(entries.has(prefix + "settings")).toBe(true);
  });

  it("normalizes matching earlier guide and backup files and refuses incomplete or mixed records", () => {
    const imported = guideFromFile(JSON.stringify(saved.guides[0]));
    expect(JSON.parse(guideToFile(imported))).toMatchObject({ format: "questrelay", name: guide.name });
    expect(imported.id).not.toBe(guide.id);
    const backup = { ...saved, exportedAt: guide.createdAt, version: 1, format: source + ".backup" };
    expect(importBackup(JSON.stringify(backup))).toMatchObject({ format: "questrelay.backup", guides: [guide], progress: saved.progress });
    expect(() => importBackup(JSON.stringify({ ...backup, format: "different.backup" }))).toThrow();
    expect(() => importBackup(JSON.stringify({ format: "other.backup", guides: [] }))).toThrow();
    expect(() => guideFromFile(JSON.stringify({ format: "other", steps: [] }))).toThrow();
  });
});
