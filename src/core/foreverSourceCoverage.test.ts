import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canLootNpc } from "./combat";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { canShopForQuestItem } from "./foreverData";
import { planRoute } from "./planner";
import { openingBagItems, questLogReady, questStarterProblem } from "./questInventory";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("uses the original Partial Mystical Notes for delivery and only replaces a lost scroll", async () => {
  const q = world.questById.get(95384)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const player = { ...emptyCharacter(2, 1, 48), zone: 33, x: 45.92, y: 38 };
  const preferences = defaultPreferences(49);
  for (const [bagged, active] of [[false, false], [true, false], [false, true], [true, true]]) {
    const bagItems: Record<number, number> = bagged ? { 213127: 1 } : {};
    const character = { ...player, bagItems,
      questLog: active ? [{ questId: q.id, title: q.name, readyForTurnIn: false }] : [] };
    const guide = await planRoute(data, { character, preferences });
    const steps = guide.steps.filter(s => s.questId === q.id);
    expect(steps.at(-1)?.kind).toBe("turnin");
    expect(steps.filter(s => s.kind === "accept")).toHaveLength(active ? 0 : 1);
    expect(steps.filter(s => s.kind === "collect")).toHaveLength(active && !bagged ? 1 : 0);
    if (!active) expect(steps[0].sourceItem).toBe(213127);
  }
});

it("waits until the player can read a carried quest starter, even at the collector", async () => {
  const q = world.questById.get(95384)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  for (const level of [32, 34, 35]) {
    const character = { ...emptyCharacter(1, 1, level), zone: 33, x: 28.2, y: 76.2, bagItems: { 213127: 1 } };
    const guide = await planRoute(data, { character, preferences: defaultPreferences(level + 1) });
    const pickup = guide.steps.find(s => s.questId === q.id && s.kind === "accept");
    if (level < 35) expect(pickup?.level ?? 35).toBeGreaterThanOrEqual(35);
    else expect(pickup).toMatchObject({ level: 35, sourceItem: 213127 });
  }
});

it("distinguishes the two Tattered Notes and the requirements on the physical books and license", () => {
  const orc = emptyCharacter(2, 7, 60), dwarf = emptyCharacter(3, 7, 60);
  expect(questStarterProblem(world, 79358, 212748, orc, 60)).toBeUndefined();
  expect(questStarterProblem(world, 79358, 212748, dwarf, 60)).toMatch(/cannot use/);
  expect(questStarterProblem(world, 96135, 272319, dwarf, 60)).toBeUndefined();
  expect(questStarterProblem(world, 96135, 212748, orc, 60)).toMatch(/different quest/);
  expect(questStarterProblem(world, 7649, 18769, dwarf, 60)).toMatch(/profession/);
  expect(questStarterProblem(world, 7649, 18769, { ...dwarf,
    professions: [{ id: 164, name: "Blacksmithing", skill: 300, max: 300 }] }, 60)).toBeUndefined();
  expect(questStarterProblem(world, 95816, 270888, dwarf, 60, new Map([[2586, 8999]]))).toMatch(/reputation/);
  expect(questStarterProblem(world, 95816, 270888, dwarf, 60, new Map([[2586, 9000]]))).toBeUndefined();
});

it.each([0, 1])("keeps the same Cenarion Beacon across two salve quests when starting with %i", async held => {
  const quests = [4110, 4111].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 58), zone: 361, x: 46.75, y: 83.13,
    questsDone: [4102, 5889, 5890], bagItems: { 11511: held }, professions: [
      { id: 182, name: "Herbalism", skill: 285, max: 300 }, { id: 393, name: "Skinning", skill: 285, max: 300 },
    ] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(59), professions: [182, 393], dungeons: [] } });
  const pickups = guide.steps.filter(step => step.shoppingItem?.id === 11511);
  expect(guide.steps.filter(step => step.kind === "turnin").map(s => s.questId).sort()).toEqual([4110, 4111]);
  expect(pickups).toHaveLength(held ? 0 : 1);
  if (!held) expect(guide.steps.indexOf(pickups[0])).toBeLessThan(guide.steps.findIndex(s =>
    s.kind === "collect" && (s.shoppingItem?.id === 11512 || s.shoppingItem?.id === 11514)));
});

it("preserves documented farms outside the first twelve item sources", () => {
  // Silk Cloth from Lost One Seers and Troll Tribal Necklaces from Vilebranch Headhunters.
  for (const [itemId, npcId, zone] of [[4306, 761, 8], [9259, 2641, 47]]) {
    const source = world.items[itemId].sources.find(s => s.type === "npc" && s.id === npcId);
    expect(source?.chance).toBeGreaterThan(0);
    expect(source?.locations?.some(p => p.zone === zone)).toBe(true);
    expect(world.npcs[npcId]?.name).toBeTruthy();
  }
});

it.each([0, 14])("farms Caught! from attackable mobs on each side with %i of 15 Silk Cloth held", async held => {
  const quest = world.questById.get(4449)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const camp = world.items[4306].sources.find(s => s.type === "npc" && s.id === 754)!.locations![0];
  for (const race of [1, 2]) {
    const guide = await planRoute(data, {
      character: { ...camp, name: "Tester", source: "addon", race, class: 1, level: 46, xp: 0, professions: [],
        questsDone: [], questLog: [{ title: quest.name, questId: quest.id, objectives: [
          { text: `${held}/15 Silk Cloth`, done: false }, { text: "8/8 Dark Iron Geologist slain", done: true },
        ] }] },
      preferences: { ...defaultPreferences(46), targetLevel: 47, dungeons: [], mandatoryDungeons: [], reputationGoals: [] },
    });
    const collection = guide.steps.find(step => step.kind === "collect" && step.questId === quest.id);
    expect(collection).toBeDefined();
    expect(guide.steps.filter(step => step.kind === "kill" && step.questId === quest.id)).toEqual([]);
    expect(collection?.title).toBe(held ? "Collect Silk Cloth" : "Collect Silk Cloth ×15");
    const names = collection!.detail!.split(" · ")[0].replace(/^Loot from /, "").split(" or ");
    const sources = names.map(name => world.items[4306].sources.find(s => s.type === "npc" && world.npcs[s.id]?.name === name));
    for (const source of sources) {
      expect(source).toBeDefined();
      expect(canLootNpc(world, source!.id, 46, "solo", quest.level, race)).toBe(true);
    }
    // A Horde player can finish one cloth here. Farming all fifteen on the lone guard incurs repeated waits.
    expect(sources.some(s => s!.id === 754)).toBe(race === 2 && held === 14);
  }
});

it("retains neutral wildlife, At War trading factions, and an opposing city's guards", () => {
  for (const race of [1, 2, 95, 96]) {
    expect(canLootNpc(world, 454, 60, "solo", 60, race)).toBe(true); // Young Goretusk
    expect(canLootNpc(world, 4624, 60, "solo", 60, race)).toBe(true); // Booty Bay Bruiser
    expect(canLootNpc(world, 754, 60, "solo", 60, race)).toBe(race === 2 || race === 96);
  }
  const hostile = { id: 72, name: "Stormwind", standing: 1, value: -12000, min: -42000, max: -6000 };
  expect(canLootNpc(world, 754, 60, "solo", 60, 1, [hostile])).toBe(true);
});

it("routes quest summons through their activation sites and keeps their incidental loot off ordinary farms", () => {
  for (const [qid, target, npc] of [[437,3622,1983], [611,4034,2624], [656,4473,2755], [735,4641,2937],
    [736,4641,2937], [778,4847,2919], [851,5023,3395], [881,5100,3475], [882,5101,3257],
    [1126,17346,13301], [1136,5811,4504], [1380,6077,5402], [1381,6077,5402], [1713,6894,6239],
    [2381,7968,7168], [2937,9324,2707], [3062,9528,8075], [91500,10597,8578], [3628,10759,7664],
    [4021,11227,9456], [4023,10575,9461], [4292,11510,9684], [4507,11835,10041], [5060,12739,10836],
    [5088,12925,10882], [5781,14613,11886], [6027,15803,12369], [8315,20465,14862], [8729,21137,15571], [96222,6077,5402]]) {
    const objective = world.questById.get(qid)!.objectives.find(o => o.target === target)!;
    expect(objective.itemAction, String(qid)).toBeTruthy();
    expect(objective.locations.length, String(qid)).toBeGreaterThan(0);
    expect(objective.locations.every(p => p.sourceId === npc), String(qid)).toBe(true);
    expect(canLootNpc(world, npc, 60, "group", 60, 2), String(qid)).toBe(false);
  }
  expect(world.questById.get(4022)!.objectives[0]).toMatchObject({ target: 10575, bagContainer: 10569, requiredTool: 10569 });
  expect(world.questById.get(434)!.objectives[0]).toMatchObject({ type: "trigger", locations: [{ zone: 1519, x: 72.8, y: 35.61 }] });
  expect(world.questById.get(5056)!.objectives[0].exchangeInput).toEqual({ id: 12733, perItem: 1 });
  const portals = world.questById.get(5581)!.objectives[0];
  expect(portals).toMatchObject({ amount: 6, requiredTool: 14547 });
  expect(new Set(portals.locations.map(p => p.x + "," + p.y)).size).toBeGreaterThanOrEqual(6);
  expect(world.questById.get(452)!.objectives[0]).toMatchObject({ followNpc: true, eventCombatLevel: 15 });
  const treasure = world.questById.get(2882)!.objectives[0];
  expect(treasure.itemAction).toContain("Inconspicuous Landmark");
  expect(new Set(treasure.locations.map(p => p.sourceId))).toEqual(new Set([7899, 7901, 7902]));
  expect(world.questById.get(4971)!.objectives[0].requiredTool).toBe(12627);
  expect(world.questById.get(7640)!.objectives[0].requiredTool).toBe(18752);
  expect(world.questById.get(9085)!.objectives[0].manualAction).toContain("active Scourge Invasion");
  expect(canLootNpc(world, 2673, 60, "group", 60, 1)).toBe(false);
  expect(canShopForQuestItem(world, 2841, true)).toBe(true);
});

it("collects the summoning kelp before fighting Dagun when the other two relics are already held", async () => {
  const quest = world.questById.get(736)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(6, 1, 55), zone: 15, x: 59, y: 10, questLog: [{ questId: quest.id, title: quest.name, objectives: [] }],
      bagItems: { 4646: 1, 4644: 1 } },
    preferences: { ...defaultPreferences(55), targetLevel: 56, dungeons: [], mandatoryDungeons: [], reputationGoals: [] },
  });
  const steps = guide.steps.filter(s => s.questId === quest.id);
  const kelp = steps.findIndex(s => s.shoppingItem?.id === 4639);
  expect(kelp).toBeGreaterThanOrEqual(0);
  expect(steps.findIndex(s => s.npcId === 2937)).toBeGreaterThan(kelp);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("lets a level 18 Horde rogue get the E.C.A.C. and fight the weakened Polly in the ship", async () => {
  const quest = world.questById.get(2381)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(2, 4, 18), zone: 17, x: 63.07, y: 36.32, bagItems: {},
      questsDone: [2382], questLog: [{ questId: quest.id, title: quest.name, objectives: [] }] },
    preferences: { ...defaultPreferences(18), targetLevel: 19, dungeons: [], mandatoryDungeons: [], reputationGoals: [] },
  });
  const steps = guide.steps.filter(s => s.questId === quest.id);
  const tool = steps.findIndex(s => s.shoppingItem?.id === 7970);
  expect(tool).toBeGreaterThanOrEqual(0);
  expect(steps.findIndex(s => s.npcId === 7168)).toBeGreaterThan(tool);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("chooses the Helboar camp for the combined Blasted Boar Lungs of two active quests", async () => {
  const quests = [2581, 2585].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])) };
  const { zone, x, y } = world.npcs[8303].locations[0];
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(6, 1, 56), zone, x, y,
      questLog: quests.map(q => ({ questId: q.id, title: q.name, objectives: [] })) },
    preferences: { ...defaultPreferences(56), targetLevel: 58, dungeons: [], mandatoryDungeons: [], reputationGoals: [] },
  });
  const work = guide.steps.filter(s => s.kind === "collect" && s.title.includes("Blasted Boar Lung"));
  expect(work).toHaveLength(1);
  expect(work[0]).toMatchObject({ title: "Collect Blasted Boar Lung ×3", x: 50.2, y: 38.6 });
  expect(work[0].detail).toContain("Loot from Helboar");
  expect(work[0].objectiveRefs?.map(ref => ref.questId).sort()).toEqual([2581, 2585]);
});

it("keeps objects in their own ID space and resolves the names of mapped containers", () => {
  const container = world.items[20807].sources.find(s => s.type === "item" && s.id === 20805);
  expect(container).toBeDefined();
  expect(container?.locations ?? []).toHaveLength(0);
  expect(world.objects[2843]?.name).toBe("Battered Chest");
});

it("keeps quest-bound and pickup-bound items out of auction procurement", () => {
  expect(world.items[11562].auctionRestricted).toBe(true); // Crystal Restore
  expect(world.items[22047].auctionRestricted).toBe(true); // Top Piece of Lord Valthalak's Amulet
  expect(world.items[3829].auctionRestricted).toBeFalsy(); // Frost Oil
});

it("does not invent Silk Cloth from a finished geologist counter when the item row is absent", () => {
  const entry = { questId: 4449, title: "Caught!", objectives: [{ text: "Dark Iron Geologist slain: 8/8", done: true }] };
  expect(questLogReady(entry, world.questById.get(4449))).toBe(false);
  const profile = { ...emptyCharacter(), questLog: [{ ...entry, readyForTurnIn: false }] };
  expect(openingBagItems(profile, world).has(4306)).toBe(false);
});

it("imports only positive integer spell IDs from a recipe observation", () => {
  const profile = parseProfile(JSON.stringify({ knownSpells: [1229432, 1229432, -1, 0, "1230171", null, 1230171] }), world);
  expect(profile.knownSpells).toEqual([1229432, 1230171]);
  expect(parseProfile("{}", world).knownSpells).toBeUndefined();
});
