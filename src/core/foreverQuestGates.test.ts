import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { decodeGuide, encodeGuide } from "./addon";
import { catalogQuestMatches } from "./questLookup";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); }
  finally { vi.unstubAllGlobals(); }
});

it("explains Hammerfall against the starting snapshot, keeping active, permanent and uncertain closures distinct", () => {
  const lookup = (patch: Partial<CharacterProfile>, query = "#676") => catalogQuestMatches(world,
    { character: { ...emptyCharacter(6, 1, 46), ...patch }, preferences: defaultPreferences(60) }, query);
  const active = { questLog: [{ questId: 677, title: "Call to Arms" }] };
  expect(lookup(active)[0].pickup).toBe("Quest giver · Tallow · Hillsbrad Foothills (61.9, 19.6)");
  expect(lookup(active)[0].turnIn).toBe("Turn-in · Drum Fel · Arathi Highlands (74.2, 33.9)");
  expect(lookup({}, "#677")[0]).toMatchObject({ pickup: "Pickup and turn-in · Drum Fel · Arathi Highlands (74.2, 33.9)", turnIn: undefined });
  expect(lookup({}, "#92707")[0].pickup).toBe("Starts from Goliath's Wristguards");
  expect(lookup({}, "#461")[0].pickup).toMatch(/^Quest object · Shallow Grave · Silverpine Forest/);
  expect(lookup({}, "#461")[0].turnIn).toMatch(/^Turn-in · Dusty Shelf · Silverpine Forest/);
  expect(lookup(active)[0].reason).toMatch(/Call to Arms \(#677\) was already in the quest log/);
  expect(lookup({ questsDone: [679] })[0].reason).toMatch(/Turning in Call to Arms \(#677\) closed/);
  expect(lookup({ ambiguousCompletedQuestIds: [677] })[0].reason).toMatch(/uncertain/);
  expect(lookup({ questsDone: [676] }, "#677")[0].reason).not.toMatch(/closed|blocks/);
  expect(lookup({ race: 1 }, "The Hammer May Fall")[0].reason).toMatch(/selected race/);
  expect(lookup({}, "not a quest")).toEqual([]);
});

it("explains quest-log windows, one-time encounters and repeatable exchanges in a saved guide search", () => {
  const lookup = (questId: number, patch: Partial<CharacterProfile> = {}) => catalogQuestMatches(world,
    { character: { ...emptyCharacter(1, 1, 60), ...patch }, preferences: defaultPreferences(60) }, "#" + questId)[0].reason;
  expect(lookup(339)).toContain("The Green Hills of Stranglethorn (#338) must be in your quest log");
  expect(lookup(339, { questsDone: [338] })).toContain("already turned it in");
  expect(lookup(339, { questLog: [{ questId: 338, title: "The Green Hills of Stranglethorn" }] })).not.toContain("must be in");
  expect(lookup(3450, { questsDone: [3448] })).toContain("Start Arcane Runes (#3449)");
  expect(lookup(1194, { questsDone: [1190] })).toContain("during the hand-in for Keeping Pace (#1190)");
  expect(lookup(3801)).toMatch(/ghost form.*Franclorn.*story/);
  expect(lookup(3801, { questLog: [{ questId: 3801, title: "Dark Iron Legacy" }] })).toMatch(/story.*speak to him again/);
  expect(lookup(5122)).toMatch(/Aurius.*chapel.*service entrance/);
  expect(lookup(5122, { questLog: [{ questId: 5122, title: "The Medallion of Faith" }] })).toMatch(/Malor's Strongbox.*Aurius.*chapel/);
  expect(lookup(2749, { questsDone: [2741, 2749] })).toContain("repeatable");
  expect(lookup(5525, { questsDone: [5525] })).toBe("The starting quest history records a previous turn-in.");
});

it.each([
  [912, /alpha.*disguise/i],
  [1174, /race ticket.*unused/i],
  [1283, /dialogue/i],
  [7962, /test.*rabbit/i],
] as const)("explains the historical record for #%i without inventing a quest giver", (id, evidence) => {
  const guide = { character: emptyCharacter(1, 1, 60), preferences: defaultPreferences(60) };
  const [match] = catalogQuestMatches(world, guide, "#" + id);
  expect(match.reason).toMatch(evidence);
  expect(match.reason).toMatch(/no verified.*Forever/i);
  expect(match.quest).toMatchObject({ start: null, end: null, routeRestriction: match.reason });
});

it("shows the voucher's written destination and explains incomplete Zephras Isle objectives", () => {
  const guide = { character: emptyCharacter(1, 1, 12), preferences: defaultPreferences(20) };
  const find = (id: number) => catalogQuestMatches(world, guide, String(id))[0];
  expect(find(92454).turnIn).toMatch(/Thendal Grove Gift Voucher.*Dalia Windbreeze/);
  expect(find(92454).reason).toMatch(/Collector's Edition.*Thendal Grove.*unverified/);
  expect(find(92454).quest.end).toBeNull();
  expect(find(94901).reason).toMatch(/placeholder.*Gustjumper frogs.*quantity/i);
  expect(find(94902).reason).toMatch(/placeholder.*grapes.*quantity/i);
  const held = { ...guide, character: { ...guide.character, questLog: [{ questId: 92454, title: "Welcome!" }] } };
  expect(catalogQuestMatches(world, held, "Welcome!")[0].reason).toContain("Dalia the Collector");
});

it("keeps Tallow open after unrelated Hammerfall work for every eligible Horde class and closes it for the first hunt", async () => {
  const quests = [655, 676, 677].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const tallow = data.questById.get(676)!.start!;
  const preferences = { ...defaultPreferences(50), reputationGoals: [{ factionId: 530, target: "friendly" as const }] };
  for (const race of world.meta.races) {
    for (const cls of race.classes) {
      const character = { ...emptyCharacter(race.id, cls, 49), zone: tallow.zone!, x: tallow.x!, y: tallow.y!,
        questsDone: [655], reputations: [{ id: 530, name: "Darkspear Trolls", value: 2900, standing: 4, min: 0, max: 3000 }] };
      for (const stage of ["unrelated", "active", "rewarded"]) {
        const player = stage === "active" ? { ...character, questLog: [{ questId: 677, title: "Call to Arms" }] }
          : stage === "rewarded" ? { ...character, questsDone: [655, 677] } : character;
        const guide = await planRoute(data, { character: player, preferences });
        const offers = guide.steps.filter(s => s.kind === "accept" && s.questId === 676);
        expect(offers.length, `${race.name} class ${cls}, ${stage}`).toBe(race.faction === "Horde" && stage === "unrelated" ? 1 : 0);
      }
    }
  }
});

it("shows both sides of the Bloodsail standing requirement, using the guide's starting profile", () => {
  const reason = (pirates: number, goblins: number) => catalogQuestMatches(world,
    { character: { ...emptyCharacter(6, 1, 60), reputations: [[87, pirates], [21, goblins]].map(([id, value]) =>
      ({ id, name: "", value, standing: 4, min: 0, max: 3000 })) }, preferences: defaultPreferences(60) }, "#1036")[0].reason;
  expect(reason(0, -6001)).toMatch(/Bloodsail Buccaneers.*at least Friendly/);
  expect(reason(3000, -6000)).toMatch(/Booty Bay.*below Hostile/);
  expect(reason(3000, -6001)).not.toMatch(/at least|below/);
});

it("protects Tallow's introduction at Drum Fel or an earlier Hammerfall stop in a newly generated guide", async () => {
  const quests = [638, 655, 676, 677, 678, 679, 680, 92707].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const visit = scope.questById.get(638)!;
  const camp = visit.end!;
  const character: CharacterProfile = { ...emptyCharacter(6, 1, 49), zone: camp.zone!, x: camp.x!, y: camp.y!,
    questsDone: visit.preAny, questLog: [{ questId: visit.id, title: visit.name, readyForTurnIn: true }],
    reputations: [{ id: 530, name: "Darkspear Trolls", value: 2900, standing: 4, min: 0, max: 3000 }] };
  const preferences = { ...defaultPreferences(50), reputationGoals: [{ factionId: 530, target: "honored" as const }] };
  const route = (patch: Partial<CharacterProfile>) => planRoute(scope, { character: { ...character, ...patch }, preferences });
  const fresh = await route({});
  const handIn = fresh.steps.findIndex(s => s.kind === "turnin" && s.questId === 676);
  expect(handIn).toBeGreaterThan(fresh.steps.findIndex(s => s.kind === "accept" && s.questId === 676));
  expect(fresh.steps.findIndex(s => s.kind === "accept" && s.questId === 677)).toBeGreaterThan(handIn);
  const cue = "Turn in The Hammer May Fall before accepting Drum Fel's Call to Arms.";
  expect(fresh.steps.filter(s => s.detail?.includes(cue)).map(s => s.questId)).toEqual([638]);
  expect(decodeGuide(encodeGuide(fresh)).steps.find(s => s.questId === 638)?.detail).toContain(cue);

  const giant = scope.questById.get(92707)!;
  const twoContacts = await route({ questLog: [...character.questLog, { questId: giant.id, title: giant.name, readyForTurnIn: true }],
    bagItems: Object.fromEntries(giant.objectives.filter(o => o.type === "item").map(o => [o.target!, o.amount])) });
  const visits = twoContacts.steps.filter(s => s.kind === "turnin");
  expect(visits.slice(0, 2).map(s => s.questId)).toEqual([638, 92707]);
  const exported = decodeGuide(encodeGuide(twoContacts));
  expect(exported.steps.filter(s => s.detail?.includes(cue)).map(s => s.questId)).toEqual([92707]);

  for (const patch of [
    { questsDone: [677] },
    { questLog: [{ questId: 677, title: "Call to Arms" }] },
    { questLog: [{ questId: 679, title: "Call to Arms" }] },
  ]) {
    const closed = await route(patch);
    expect(closed.steps.some(s => s.questId === 676 || s.detail?.includes(cue))).toBe(false);
  }
  const carried = await route({ questLog: [{ questId: 676, title: "The Hammer May Fall", readyForTurnIn: true }] });
  expect(carried.steps.filter(s => s.questId === 676).map(s => s.kind)).toEqual(["turnin"]);
  expect(carried.steps.some(s => s.detail?.includes(cue))).toBe(false);
});

it("ties manuscript chapters and the warrior cauldron to the quest requesting their items", () => {
  const manuscript = world.questById.get(338)!;
  expect(manuscript.objectives.map(o => o.supplierQuest)).toEqual([339, 340, 341, 342]);
  for (const chapter of [339, 340, 341, 342]) expect(world.questById.get(chapter)?.pickupWhileActive).toBe(338);
  expect(world.questById.get(1714)).toMatchObject({ activeParent: 1712, instantTurnIn: true, xp: 0 });
  expect(world.questById.get(1712)?.objectives.find(o => o.target === 6851)?.supplierQuest).toBe(1714);
});

it("locates each invasion investigation at its own city's camp and keeps event offers conditional", () => {
  for (const id of [9085, 9153, 9154, 9292, 9310]) {
    const q = world.questById.get(id)!;
    expect(q.xp, String(id)).toBe(0);
    expect(q.liveTurnIn, String(id)).toContain("Scourge Invasion");
  }
  for (const [id, zone] of [[9260, 12], [9261, 1], [9262, 141], [9263, 14], [9264, 215], [9265, 85]]) {
    const quest = world.questById.get(id)!;
    const circle = quest.objectives.find(o => o.type === "trigger")!;
    const stones = quest.objectives.find(o => o.target === 22892)!;
    expect(circle.locations.length).toBeGreaterThan(0);
    expect(stones.locations.length).toBeGreaterThan(0);
    expect([...circle.locations, ...stones.locations].every(p => p.zone === zone)).toBe(true);
    expect(quest.liveTurnIn).toMatch(/circle.*Scourge Invasion/);
  }
  for (const id of [9292, 9310]) {
    const q = world.questById.get(id)!;
    expect(q.start?.x).toBeNull();
    expect(q.liveOffer).toContain("Pallid Horror");
    expect(q.liveTurnIn).toContain(q.end!.name);
  }
  expect(world.questById.get(9085)?.liveTurnIn).toContain("8 Necrotic Runes");
  expect(world.questById.get(9364)?.objectives[0].instruction).toMatch(/Polymorph.*Spitelash.*clones/);
});

it.each([[719, 1198, 1200, 27], [1337, 2398, 2240, 40]])(
  "turns in the introduction before accepting the quest from the same contact in dungeon %i", async (id, lead, destination, level) => {
  const dungeon = world.dungeonById.get(id)!;
  const quests = [lead, destination].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [{ ...dungeon, quests: quests.map(q => q.id) }], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, level), zone: dungeon.entrance.zone!,
    x: dungeon.entrance.x!, y: dungeon.entrance.y! };
  const carried = { questId: lead, title: quests[0].name };
  const fullLog = [...Array.from({ length: 39 }, (_, i) => ({ title: `Other quest ${i}` })), carried];
  for (const { questLog, mandatoryDungeons } of [
    { questLog: [], mandatoryDungeons: [id] }, { questLog: [carried], mandatoryDungeons: [id] },
    { questLog: fullLog, mandatoryDungeons: [id] }, { questLog: [carried], mandatoryDungeons: [] },
  ]) {
    const preferences = { ...defaultPreferences(level + 1), dungeons: [id], mandatoryDungeons };
    const guide = await planRoute(scope, { character: { ...character, questLog }, preferences });
    const steps = guide.steps.filter(s => s.kind === "accept" || s.kind === "turnin" || s.kind === "dungeon");
    expect(steps.map(s => [s.kind, s.questId])).toEqual([
      ...(!questLog.length ? [["accept", lead]] : []), ["turnin", lead], ["accept", destination],
      ["dungeon", undefined], ["turnin", destination],
    ]);
    expect(steps.find(s => s.kind === "dungeon")?.questRewards?.map(q => q.id)).toEqual([destination]);
  }
});

it("requires the warlock's chosen shard AND the returned orb for its matching reward", () => {
  for (const [shard, orb] of [[4962, 4964], [4963, 4975]]) {
    expect(world.questById.get(shard)?.pickupWhileActive).toBe(1799);
    expect(world.questById.get(orb)?.preAll).toEqual(expect.arrayContaining([4976, shard]));
  }
  expect(world.questById.get(4961)).toMatchObject({ preAll: [1799], preAny: [4962, 4963] });
});

it("accepts one acolyte's offer in time and honors either existing warlock choice", async () => {
  const ids = [1799, 4961, 4962, 4963, 4964, 4975, 4976];
  const quests = ids.map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 9, 40), zone: 17, x: 62.5, y: 35.5 };
  const preferences = { ...defaultPreferences(41), allowGroupQuests: true };
  const fresh = await planRoute(scope, { character, preferences });
  const shards = fresh.steps.filter(s => s.kind === "accept" && [4962, 4963].includes(s.questId ?? 0));
  expect(shards).toHaveLength(1);
  const parentStart = fresh.steps.findIndex(s => s.questId === 1799 && s.kind === "accept");
  expect(parentStart).toBeGreaterThanOrEqual(0);
  expect(fresh.steps.indexOf(shards[0])).toBeGreaterThan(parentStart);
  expect(fresh.steps.findIndex(s => s.questId === 1799 && s.kind === "turnin")).toBeGreaterThan(fresh.steps.indexOf(shards[0]));
  for (const [shard, reward] of [[4962, 4964], [4963, 4975]]) {
    const route = await planRoute(scope, { character: { ...character, questsDone: [1799, shard] }, preferences });
    const turnIns = route.steps.filter(s => s.kind === "turnin").map(s => s.questId);
    expect(turnIns).toEqual([4961, 4976, reward]);
    expect(route.steps.some(s => s.kind === "kill" && s.npcId === 6266)).toBe(false);
  }
});

it("preserves the shaman's replacement window across the turn-in that grants the first sapta", () => {
  for (const [helper, opens, closes] of [[1462, 1520, 1521], [1463, 1517, 1518], [94472, 94373, 94374]]) {
    const quest = world.questById.get(helper)!;
    expect(quest.preAny).toContain(opens);
    expect(quest.unavailableAfter).toBe(closes);
    expect(quest.activeParent).toBeUndefined();
  }
});

it("checks the Forever-only conversations and the completed prerequisite for An Easy Pickup", () => {
  expect(world.questById.get(92595)).toMatchObject({ availableAfterStarting: 92514 });
  expect(world.questById.get(92596)).toMatchObject({ availableAfterStarting: 93461 });
  expect(world.questById.get(3450)?.preAll).toContain(3448);
  expect(world.questById.get(3450)?.activeParent).toBeUndefined();
});

it("opens one Warsong bundle and exchanges each report after Kadrak's pickup", async () => {
  const quests = [6543, 6545, 6546, 6547].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 19), zone: 17, x: 48, y: 5 };
  const preferences = defaultPreferences(20);
  const guide = await planRoute(scope, { character, preferences });
  const route = guide.steps.filter(s => s.questId);
  expect(route.slice(0, 2).map(s => [s.questId, s.kind])).toEqual([[6543, "accept"], [6543, "use"]]);
  expect(route[1].shoppingItem).toMatchObject({ id: 16746, bagTarget: 3 });
  expect(route.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([6547, 6545, 6546, 6543]);

  const held = { ...character, questLog: [{ questId: 6543, title: "The Warsong Reports" }], bagItems: { 16746: 2, 16764: 1 } };
  const imported = await planRoute(scope, { character: held, preferences });
  const exchanges = imported.steps.filter(s => s.kind === "turnin").map(s => s.questId);
  expect(exchanges).toEqual([6545, 6546, 6543]);
  expect(imported.steps.some(s => s.questId === 6543 && s.kind === "use")).toBe(false);

  // The three unsigned reports stack, but the couriers return three distinct
  // replies. A quest item reward must fit before its input is consumed.
  for (const [bagFreeSlots, feasible] of [[3, false], [4, true]] as const) {
    const packed = await planRoute(scope, { character: { ...character, bagItems: {}, bagFreeSlots }, preferences });
    expect(packed.steps.some(s => s.questId === 6543 && s.kind === "turnin")).toBe(feasible);
  }
  const partiallyFilled = { ...held, bagItems: { 16783: 1, 16746: 2 }, bagFreeSlots: 2 };
  const opened = await planRoute(scope, { character: partiallyFilled, preferences });
  expect(opened.steps.find(s => s.title === "Open Bundle of Reports")?.shoppingItem).toMatchObject({ id: 16746, bagTarget: 5 });
  expect(opened.steps.some(s => s.questId === 6543 && s.kind === "turnin")).toBe(true);
  const full = await planRoute(scope, { character: { ...partiallyFilled, bagFreeSlots: 0 }, preferences });
  expect(full.steps.some(s => s.kind === "turnin")).toBe(false);
  const enoughReports = await planRoute(scope, { character: {
    ...partiallyFilled, bagFreeSlots: 3, bagItems: { 16783: 1, 16746: 3 } }, preferences });
  expect(enoughReports.steps.some(s => s.title === "Open Bundle of Reports")).toBe(false);
  expect(enoughReports.steps.some(s => s.questId === 6543 && s.kind === "turnin")).toBe(true);
});

it("prepares the feed outside before the paladin's Dire Maul West run", async () => {
  const quests = [7643, 7644, 7645].map(id => world.questById.get(id)!);
  const dungeon = world.dungeons.find(d => d.id === 10023)!;
  expect(quests[0].end).toMatchObject({ id: 14566, area: 10023 });
  expect(quests[1].start).toMatchObject({ id: 14566, area: 10023 });
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [{ ...dungeon, quests: quests.filter(q => q.id !== 7645).map(q => q.id) }], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 2, 60), zone: 1519, x: 48.5, y: 50, questsDone: [7642, 7648],
    bagItems: { 13724: 20 }, moneyCopper: 500000 };
  const preferences = { ...defaultPreferences(60), dungeons: [10023], mandatoryDungeons: [10023], includeClassQuests: true };
  const beforeDelivery = await planRoute(scope, { character: { ...character, questsDone: [7642] }, preferences });
  expect(beforeDelivery.steps.some(s => s.kind === "accept" && s.questId === 7643)).toBe(false);
  const guide = await planRoute(scope, { character, preferences });
  const parent = guide.steps.findIndex(s => s.kind === "accept" && s.questId === 7643);
  const feed = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 7645);
  const run = guide.steps.findIndex(s => s.kind === "dungeon");
  const spirit = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 7643);
  expect(parent).toBeGreaterThanOrEqual(0);
  expect(feed).toBeGreaterThan(parent);
  expect(guide.steps[feed].detail).toMatch(/Pay 50g/);
  expect(run).toBeGreaterThan(feed);
  expect(spirit).toBeGreaterThan(run);
  const short = await planRoute(scope, { character: { ...character, moneyCopper: 499999 }, preferences });
  expect(short.steps.some(s => s.kind === "turnin" && (s.questId === 7645 || s.questId === 7643))).toBe(false);
});

it("fits the paladin's complete biscuit lot in existing partial stacks", async () => {
  const quests = [7643, 7644, 7645].map(id => world.questById.get(id)!);
  const dungeon = world.dungeons.find(d => d.id === 10023)!;
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [{ ...dungeon, quests: [7643, 7644] }], repeatables: [], mobReputation: [] };
  const donor = { ...emptyCharacter(1, 2, 60), zone: 28, x: 42.84, y: 83.72, questsDone: [7642],
    moneyCopper: 1000000, bagFreeSlots: 0, bagItems: { 13724: 17, 18753: 1 },
    questLog: [{ questId: 7643, title: quests[0].name }, { questId: 7645, title: quests[2].name }],
    reputations: [{ id: 529, name: "Argent Dawn", standing: 5, min: 3000, max: 9000, value: 5000 }] };
  const preferences = { ...defaultPreferences(60), dungeons: [10023], mandatoryDungeons: [10023], includeClassQuests: true };
  for (const slots of [1, 2]) {
    const character = { ...donor, bagSplitStacks: slots === 2 ? { 13724: 2 } : undefined };
    const guide = await planRoute(data, { character, preferences });
    const purchase = guide.steps.find(s => s.shoppingItem?.id === 13724);
    expect(purchase?.title).toContain(slots === 2 ? "Argent Quartermaster Lightspark" : "auction house");
    expect(purchase?.shoppingItem).toMatchObject(slots === 2 ? { quantity: 5, bagTarget: 22 } : { quantity: 3, bagTarget: 20 });
  }
});

it.each([[1, 8507, 8508], [2, 8731, 8732]])("has race %i prepare the unsigned Field Duty papers before requesting a signature", async (race, parent, signature) => {
  const quests = [parent, signature].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, 60), zone: 1377, x: 49.98, y: 36.35 };
  const preferences = { ...defaultPreferences(60), reputationGoals: [{ factionId: 609, target: "friendly" as const }] };
  const guide = await planRoute(scope, { character, preferences });
  const steps = guide.steps.filter(s => s.questId);
  expect(steps.map(s => [s.questId, s.kind])).toEqual([[parent, "accept"], [signature, "collect"], [signature, "turnin"], [parent, "turnin"]]);
  expect(steps[1].title).toMatch(/prepare the unsigned/i);
  const imported = { ...character, questLog: [{ questId: parent, title: quests[0].name }], bagItems: {} };
  const noPapers = await planRoute(scope, { character: imported, preferences });
  expect(noPapers.steps.filter(s => s.questId === parent && s.kind === "turnin")).toEqual([]);
});

it("takes a Flawed Power Stone from the table while The Demon Seed is active, before using the altar", async () => {
  const quests = [924, 926].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 15), zone: 17, x: 62, y: 20, questsDone: [809] };
  const route = await planRoute(scope, { character, preferences: defaultPreferences(16) });
  expect(route.steps.filter(s => s.questId).map(s => [s.questId, s.kind])).toEqual([
    [924, "accept"], [926, "turnin"], [924, "use"], [924, "turnin"],
  ]);
});

it.each([[4293, 4661, 12230, 20], [4294, 4561, 12235, 17]])("farms and tests samples for quest %i", async (parent, helper, raw, count) => {
  const quests = [parent, helper].map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(5, 8, 55), zone: 1497, x: 47.8, y: 73.5 };
  const guide = await planRoute(scope, { character, preferences: defaultPreferences(56) });
  const steps = guide.steps.filter(s => s.questId === parent);
  expect(steps.map(s => s.kind)).toEqual(["accept", "collect", "collect", "turnin"]);
  expect(steps[1].shoppingItem).toMatchObject({ id: raw, bagTarget: count });
  expect(steps[1].zone).toBe(parent === 4293 ? 361 : 490);
  expect(steps[2].zone).toBe(1497);
  expect(steps[2].detail).toMatch(/until the quest counter is full/i);
});
