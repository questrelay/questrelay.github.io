import { beforeAll, expect, it, vi } from "vitest";
import oldProfile from "../../tests/fixtures/legacy-guessed-quest-profile.json";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter, latestSnapshot, retainBreadcrumbHistory } from "./guide";
import { inspectQuestCandidate, optimizeRoute, planRoute } from "./planner";
import { questLogReady } from "./questInventory";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("reads the same quest text from a WoW SavedVariables file and a pasted profile", () => {
  const text = 'First line\nTab\t"quoted" with a literal \\new and café';
  const json = JSON.stringify({ race: 6, class: 1, level: 47, questLog: [
    { questId: 600, title: "Venture Company Mining", objectives: [{ text, done: false }] },
  ] });
  const saved = "QuestRelayProfileJSON = " + JSON.stringify(json);
  expect(parseProfile(saved, world)).toEqual(parseProfile(json, world));
  expect(parseProfile(saved.replace("é", "\\195\\169"), world).questLog[0].objectives?.[0].text).toBe(text);
  expect(parseProfile(saved.replace("{", "{\\\r\n"), world)).toEqual(parseProfile(json, world));
});

async function route(ids: number[], character: CharacterProfile) {
  const quests = ids.map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], repeatables: [], mobReputation: [] };
  return planRoute(data, { character, preferences: defaultPreferences(character.level + 1) });
}

it("does not send a returning Horde character to Tallow after a later addon export omitted the completed Witherbark hunt", async () => {
  const tallow = world.questById.get(676)!.start!;
  const previous = { ...emptyCharacter(6, 1, 32), source: "addon" as const, name: "Warrior", realm: "Forever",
    zone: tallow.zone!, x: tallow.x!, y: tallow.y!, bagItems: { 4458: 1 }, questsDone: [677, 822], updatedAt: "2026-11-01T09:00:00Z" };
  const report = { ...previous, bagItems: {}, questsDone: [655], updatedAt: "2026-12-01T09:00:00Z" };
  const offersHammer = async (character: CharacterProfile) => (await route([676, 677], character))
    .steps.some(s => s.questId === 676 && s.kind === "accept");
  expect(await offersHammer(report)).toBe(true);
  const restored = latestSnapshot(previous, report, world);
  expect(await offersHammer(restored)).toBe(false);
  expect(restored).toEqual({ ...report, questsDone: [655, 677] });
  expect(report.questsDone).toEqual([655]);
});

it("uses only confirmed one-time breadcrumb targets from a compatible character's earlier addon capture", () => {
  const old = { ...emptyCharacter(6, 1, 32), source: "addon" as const, name: "Warrior", realm: "Forever",
    questsDone: [677, 870, 822, 95998], playerGuid: "Player-1-ACDC", updatedAt: "2026-11-01T09:00:00Z" };
  const recent = { ...old, questsDone: [655], bagItems: {}, updatedAt: "2026-12-01T09:00:00Z" };
  expect(world.meta.permanentBreadcrumbTargets).toContain(677);
  for (const id of [822, 95998]) expect(world.meta.permanentBreadcrumbTargets).not.toContain(id);
  for (const change of [{ realm: "Other" }, { realm: undefined }, { name: "Other" }, { race: 2 }, { class: 3 },
    { playerGuid: "Player-1-BEEF" }, { level: 25 }, { source: "manual" as const },
    { questLog: [{ questId: 677, title: "Call to Arms" }] }, { questLog: [{ questId: 676, title: "The Hammer May Fall" }] },
    { questLog: [{ title: "Call to Arms" }] }]) {
    const other = { ...recent, ...change };
    expect(retainBreadcrumbHistory(world, other, old)).toBe(other);
  }
  const parsed = parseProfile(JSON.stringify(recent), world);
  expect(parsed.playerGuid).toBe(recent.playerGuid);
  expect(retainBreadcrumbHistory(world, parsed, old)).toEqual({ ...parsed, questsDone: [655, 677, 870] });
  expect(retainBreadcrumbHistory(world, recent, { ...old, realm: undefined })).toBe(recent);
  const uncertain = { ...old, questsDone: [], ambiguousCompletedQuestIds: [677] };
  expect(retainBreadcrumbHistory(world, recent, uncertain)).toBe(recent);
});

it("recovers a mandatory Witherbark turn-in in either import order without assuming an active hunt was rewarded", async () => {
  const tallow = world.questById.get(676)!.start!;
  const earlier = { ...emptyCharacter(6, 1, 32), name: "Warrior", realm: "Forever", source: "addon" as const,
    zone: tallow.zone!, x: tallow.x!, y: tallow.y!, updatedAt: "2026-11-01T09:00:00Z" };
  const latest = { ...earlier, updatedAt: "2026-12-01T09:00:00Z", questsDone: [655], bagItems: { 4458: 2 } };
  for (const evidence of [{ questsDone: [677] }, { questsDone: [678] }, { questLog: [{ questId: 678, title: "Call to Arms" }] },
    { questLog: [{ questId: 679, title: "Call to Arms" }] }]) {
    const old = { ...earlier, ...evidence };
    for (const [first, second] of [[old, latest], [latest, old]]) {
      const selected = latestSnapshot(first, second, world);
      expect(selected).toEqual({ ...latest, questsDone: [655, 677] });
      expect((await route([676, 677], selected)).steps.some(s => s.questId === 676 && s.kind === "accept")).toBe(false);
    }
  }
  for (const entry of [{ questId: 677, title: "Call to Arms" }, { title: "Call to Arms" }]) {
    expect(latestSnapshot(latest, { ...earlier, questLog: [entry] }, world)).toBe(latest);
  }
});

it("resolves legacy completion titles only for the matching character and stage", () => {
  for (const [race, reagent] of [[1, 17], [6, 2202]]) {
    const p = parseProfile(JSON.stringify({ race, class: 1,
      questsDone: ["Uldaman Reagent Run", "The Bloodsail Buccaneers", "Caught!", "604", 999999] }), world);
    expect(p.questsDone).toEqual([reagent, 4449, 604, 999999]);
  }
});

it("avoids accepting a possible copy of an ambiguous carried or previously completed Bloodsail quest", async () => {
  const ids = [595, 597, 599, 604, 608];
  const title = "The Bloodsail Buccaneers";
  const start = world.questById.get(595)!.start!;
  const profile = { ...emptyCharacter(6, 1, 42), zone: start.zone, x: start.x, y: start.y, source: "addon" };
  for (const fragment of [{ questLog: [{ title }] }, { questsDone: [title] }]) {
    const p = parseProfile(JSON.stringify({ ...profile, ...fragment }), world);
    const guide = await route(ids, p);
    expect(guide.steps.filter(s => s.kind === "accept" && ids.includes(s.questId!))).toEqual([]);
  }
  const current = parseProfile(JSON.stringify({ ...profile, questLog: [{ title, objectives: [
    { text: "Bloodsail Swashbuckler slain: 3/10", done: false },
  ] }] }), world);
  expect(current.questLog[0].questId).toBe(604);
  const resumed = await route(ids, current);
  expect(resumed.steps.filter(s => s.kind === "accept" && [595, 597, 599, 604].includes(s.questId!))).toEqual([]);
});

it("keeps a failed Pyrewood Ambush out of routes and synced objective completions until retaken", async () => {
  const q = world.questById.get(452)!;
  const base = { ...emptyCharacter(5, 1, 18), zone: q.zone, x: q.start!.x, y: q.start!.y };
  const row = { questId: q.id, title: q.name, objectives: [{ text: q.objectives[0].name, done: true }] };
  const fresh = await route([q.id], parseProfile(JSON.stringify(base), world));
  expect(fresh.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
  const failed = parseProfile(JSON.stringify({ ...base, questLog: [{ ...row, failed: true }] }), world);
  expect((await route([q.id], failed)).steps.some(s => s.questId === q.id)).toBe(false);
  const objective = fresh.steps.find(s => s.objectiveRefs?.some(ref => ref.questId === q.id))!;
  expect(applyProfile(world, fresh, createProgress(fresh), failed).completed).not.toContain(objective.id);
});

it.each([938, 2845, 4491, 5321])("reopens a visibly failed follower attempt on quest %i and permits a fresh pickup", async id => {
  const q = world.questById.get(id)!;
  const base = { ...emptyCharacter(4, 1, q.level), source: "addon" as const, zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    bagItems: {}, updatedAt: new Date().toISOString(), questsDone: [...q.preAll, ...q.preAny] };
  const original = await route([id], base);
  const accept = original.steps.find(s => s.questId === id && s.kind === "accept")!;
  const handin = original.steps.find(s => s.questId === id && s.kind === "turnin")!;
  const event = original.steps.find(s => s.questId === id && s.kind === "explore")!;
  expect([accept, event, handin].every(Boolean)).toBe(true);
  const progress = { ...createProgress(original), completed: original.steps.filter(s => s !== handin).map(s => s.id), currentStepId: handin.id };
  const row = {questId:id,title:q.name,failed:true,readyForTurnIn:true,timeLeftSeconds:1200,timeLeftVerified:true};
  const profile = parseProfile(JSON.stringify({ ...base, questLog:[row] }), world);
  expect((await route([id], profile)).steps.some(s => s.questId === id)).toBe(false);
  const reopened = applyProfile(world, original, progress, profile);
  expect(reopened.currentStepId).toBe(accept.id);
  expect(reopened.completed).not.toContain(event.id);
  for (const step of original.steps.slice(original.steps.indexOf(event) + 1, original.steps.indexOf(handin))) {
    expect(reopened.completed).not.toContain(step.id);
  }
  const abandoned = parseProfile(JSON.stringify({ ...base, questLog:[] }), world);
  expect((await route([id], abandoned)).steps.some(s => s.questId === id && s.kind === "accept")).toBe(true);
});

it("requires the client's explicit completion flag for missing or restricted quest work", () => {
  const base = world.questById.get(617)!;
  const partial = { title: base.name, objectives: [{ text: "Akiris Reed: 10/10", done: true }] };
  for (const q of [{ ...base, routeRestriction: "Requires a live encounter" },
    { ...base, unresolvedRequirements: ["Perform an additional action"] }]) {
    expect(questLogReady(partial, q)).toBe(false);
    expect(questLogReady({ ...partial, readyForTurnIn: true }, q)).toBe(true);
  }
});

it("syncs same-name documents by item ID and same-name shackles by the named prisoner's credit", async () => {
  const player = emptyCharacter(2, 1, 22);
  const guide = await route([498], player);
  const ids = [4282, 498];
  guide.steps = ids.flatMap(id => world.questById.get(id)!.objectives.map(o => ({
    id: id + "-" + o.i, questId: id, kind: id === 498 ? "use" as const : "collect" as const,
    title: o.name!, zone: 0, zoneName: "", objectiveRefs: [{ questId: id, index: o.i, name: o.name! }],
  })));
  const questLog = ids.map(id => ({ questId: id, title: world.questById.get(id)!.name, readyForTurnIn: false,
    objectives: [{ text: id === 498 ? "Rescue Tog'thar: 1/1" : "Marshal Windsor's Lost Information: 1/1", done: true }] }));
  const sync = (bagItems?: Record<number, number>) => applyProfile(world, guide, createProgress(guide),
    { ...player, questLog, bagItems }).completed;
  expect(sync()).toEqual(["498-2"]);
  expect(sync({ 11464: 1 })).toEqual(["4282-1", "498-2"]);
});

it("syncs the current run of Chen's Empty Keg without checking off its next batch", async () => {
  const q = world.questById.get(822)!;
  const player = emptyCharacter(2, 1, 30);
  const guide = await route([q.id], player);
  const delivery = { title: q.name, questId: q.id, zone: q.zone, zoneName: "The Barrens" };
  guide.steps = [
    { ...delivery, id: "first", kind: "accept" },
    { ...delivery, id: "firstDelivery", kind: "reputation" },
    { ...delivery, id: "second", kind: "accept" },
    { ...delivery, id: "secondDelivery", kind: "reputation" },
  ];
  const old = { ...player, questsDone: [q.id] };
  const progress = createProgress(guide);
  expect(applyProfile(world, guide, progress, old).completed).toEqual([]);
  expect(applyProfile(world, guide, progress, { ...old, questLog: [{ title: q.name, questId: q.id }] }).completed).toEqual(["first"]);
});

it("keeps Akiris Reed collection open after an addon snapshot reports fewer carried reeds than the quest log", async () => {
  const quest = world.questById.get(617)!;
  for (const race of [1, 6]) {
    const player = { ...emptyCharacter(race, 1, 43), source: "addon" as const,
      zone: quest.zone, x: quest.start!.x!, y: quest.start!.y! };
    const guide = await route([quest.id], player);
    const collect = guide.steps.find(s => s.kind === "collect" && s.questId === quest.id)!;
    expect(collect?.objectiveRefs).toContainEqual({ questId: quest.id, index: 1, name: "Akiris Reed" });
    const entry = { title: quest.name, questId: quest.id, readyForTurnIn: true,
      objectives: [{ text: "Akiris Reed: 10/10", done: true }] };
    const sync = (report: Partial<CharacterProfile>) =>
      applyProfile(world, guide, createProgress(guide), { ...player, questLog: [entry], ...report }).completed;
    expect(sync({ bagItems: { 4029: 4 } })).not.toContain(collect.id);
    expect(sync({ bagItems: {}, questLog: [{ ...entry, readyForTurnIn: false }] })).not.toContain(collect.id);
    expect(sync({ bagItems: { 4029: 10 } })).toContain(collect.id);
    expect(sync({})).toContain(collect.id);
    expect(sync({ bagItems: {}, questLog: [], questsDone: [quest.id] })).toContain(collect.id);
    const replanned = await route([quest.id], { ...player, questLog: [entry], bagItems: { 4029: 4 } });
    expect(replanned.steps.find(s => s.kind === "collect" && s.questId === quest.id)?.title).toContain("6");
  }
});

it("credits finished kills separately when another material is missing from a mixed quest", async () => {
  const quest = world.questById.get(4449)!;
  const player = { ...emptyCharacter(6, 1, 46), x: quest.start!.x!, y: quest.start!.y!, zone: quest.zone };
  const guide = await route([quest.id], player);
  const kill = guide.steps.find(s => s.questId === quest.id && s.kind === "kill")!;
  const collect = guide.steps.find(s => s.questId === quest.id && s.kind === "collect")!;
  expect(kill.objectiveRefs?.map(r => r.index)).toEqual([1]);
  expect(collect.objectiveRefs?.map(r => r.index)).toEqual([2]);
  const entry = { questId: quest.id, title: quest.name, readyForTurnIn: true, objectives: [
    { text: "Dark Iron Geologist slain: 8/8", done: true }, { text: "Silk Cloth: 15/15", done: true }] };
  const progress = applyProfile(world, guide, createProgress(guide), { ...player, questLog: [entry], bagItems: { 4306: 6 } });
  expect(progress.completed).toContain(kill.id);
  expect(progress.completed).not.toContain(collect.id);
});

it("does not renew a missing or expired Scalding Mornbrew timer", async () => {
  const q = world.questById.get(3364)!;
  const now = Date.now();
  const player = { ...emptyCharacter(3, 1, 5), x: q.end!.x!, y: q.end!.y!, zone: q.zone,
    source: "addon" as const, bagItems: {10439: 1} };
  const profile = (age: number, seconds?: number, failed?: boolean) => parseProfile(JSON.stringify({ ...player,
    updatedAt: new Date(now - age).toISOString(), questLog: [{questId: q.id, title: q.name, readyForTurnIn: true,
      timeLeftSeconds: seconds, failed}] }), world);
  const timed = (p: CharacterProfile) => route([q.id, 3365], p).then(g => g.steps.filter(s => s.questId === q.id));
  const valid = profile(0, 120);
  const fresh = await route([q.id, 3365], valid);
  expect(fresh.steps.filter(s => s.questId === q.id).map(s => s.kind)).toEqual(["turnin"]);
  for (const stale of [profile(360_000), profile(0), profile(360_000, 120), profile(0, 120, true),
    { ...valid, updatedAt: undefined }]) {
    expect(await timed(stale)).toEqual([]);
    expect((await route([q.id, 3365], stale)).steps.some(s => s.questId === 3365)).toBe(false);
  }
  const original = await route([q.id], {...player, zone:q.start!.zone!,x:q.start!.x!,y:q.start!.y!});
  const accept = original.steps.find(s => s.questId === q.id && s.kind === "accept")!;
  for (const [report, completed] of [[valid, true], [profile(360_000, 120), false], [profile(0, 120, true), false]] as const) {
    const progress = applyProfile(world, original, createProgress(original), report).completed;
    expect(progress.includes(accept.id)).toBe(completed);
  }
  const narrow = { ...world, quests:[q], questById:new Map([[q.id,q]]), dungeons:[], repeatables:[],mobReputation:[] };
  for (const [report, reason] of [[profile(0), /no verified remaining countdown/], [profile(360_000), /timer has expired/]] as const) {
    let reasons: string[] = [];
    await planRoute(narrow, {character:report,preferences:defaultPreferences(6)}, {
      onLevelingComplete: state => { reasons = inspectQuestCandidate(state, q.id); },
    });
    expect(reasons.some(r => reason.test(r))).toBe(true);
  }
  expect((await timed({...player, zone:q.start!.zone!,x:q.start!.x!,y:q.start!.y!})).map(s=>s.kind)).toEqual(["accept","turnin"]);
});

it("replaces the scored Mornbrew route after its live deadline passes during a search pause", async () => {
  const q = world.questById.get(3364)!;
  const now = Date.now();
  const character = { ...emptyCharacter(3, 1, 5), zone:q.zone,x:q.end!.x!,y:q.end!.y!, bagItems:{10439:1},
    updatedAt:new Date(now).toISOString(),questLog:[{title:q.name,questId:q.id,readyForTurnIn:true,timeLeftSeconds:60}] };
  const data = { ...world, quests:[q], questById:new Map([[q.id,q]]), dungeons:[], repeatables:[],mobReputation:[] };
  const offers = (g: Awaited<ReturnType<typeof route>>) => g.steps.some(s=>s.kind==="turnin" && s.questId===q.id);
  const clock = vi.spyOn(Date,"now").mockReturnValue(now);
  const seen: boolean[] = [];
  try {
    const result = await optimizeRoute(data,{character, preferences: defaultPreferences(6)},{
      maxRuns: 3, onRoute: guide=>seen.push(offers(guide)), onControl: control=>{
        control.pause(); clock.mockReturnValue(now+120_000); control.resume();
      },
    });
    expect(seen[0]).toBe(true);
    expect(offers(result.guide)).toBe(false);
  } finally { clock.mockRestore(); }
});

it("keeps the untimed mug hand-in when an old export copied the selected quest's countdown onto it", async () => {
  const q = world.questById.get(3365)!;
  expect(q.timeLimit).toBeFalsy();
  const now = Date.now();
  const profile = { ...emptyCharacter(3, 1, 5), name: "Courier", realm: "Forever", source: "addon" as const,
    zone: q.zone, x: q.end!.x!, y: q.end!.y!, bagItems: { 10440: 1 }, questsDone: [3364] };
  const raw = { questId: q.id, title: q.name, readyForTurnIn: true, timeLeftSeconds: 4 };
  const snapshot = (age: number, entry: CharacterProfile["questLog"][number]) =>
    parseProfile(JSON.stringify({ ...profile, updatedAt: new Date(now-age).toISOString(), questLog: [entry] }), world);
  const earlier = snapshot(60_000, raw);
  const handins = (p: CharacterProfile) => route([3365],p).then(g => g.steps.filter(s => s.questId===3365).map(s=>s.kind));
  expect(await handins(earlier)).toEqual(["turnin"]);
  const verified = snapshot(40_000, { ...raw, timeLeftVerified: true });
  expect(await handins(verified)).toEqual([]); // a new server-side limit can precede a catalog update
  const clean = snapshot(0, { questId: q.id, title: q.name, readyForTurnIn: true });
  const current = latestSnapshot(verified, clean, world);
  expect(current.questLog[0].timeLeftSeconds).toBeUndefined();
  expect(await handins(current)).toEqual(["turnin"]);
});

it("retains the one proven Hammerfall hand-in from a shared completion title after a partial sync", async () => {
  const tallow = world.questById.get(676)!.start!;
  const base = { ...emptyCharacter(6, 1, 40), name: "Warrior", realm: "Forever", zone: tallow.zone, x: tallow.x, y: tallow.y };
  const first = parseProfile(JSON.stringify({ ...base, questsDone: ["Call to Arms"], updatedAt: "2026-11-01T09:00:00Z" }), world);
  const newer = parseProfile(JSON.stringify({ ...base, questsDone: [655], updatedAt: "2026-12-01T09:00:00Z" }), world);
  const current = latestSnapshot(first, newer, world);
  expect(current.questsDone).toEqual([655, 677]);
  const guide = await route([676, 677, 678, 679], current);
  expect(guide.steps.some(s => s.questId === 676)).toBe(false);
  for (const held of [{ questId: 676, title: "The Hammer May Fall" }, { questId: 677, title: "Call to Arms" },
    { title: "Call to Arms" }, { title: "Zu den Waffen" }]) {
    const conflict = parseProfile(JSON.stringify({ ...base, questsDone: ["Call to Arms"], questLog: [held] }), world);
    expect(conflict.questsDone).not.toContain(677);
    const abandoned = latestSnapshot({ ...conflict, updatedAt: first.updatedAt }, newer, world);
    expect(abandoned.questsDone).not.toContain(677);
    expect((await route([676, 677], abandoned)).steps.some(s => s.kind === "accept" && s.questId === 676)).toBe(true);
  }
});

it("resumes the final Call to Arms hand-in when the two earlier one-time quests were turned in", async () => {
  const quest = world.questById.get(679)!;
  const base = { ...emptyCharacter(6, 1, 40), zone: quest.end!.zone, x: quest.end!.x, y: quest.end!.y };
  const entry = { title: "Call to Arms", readyForTurnIn: true };
  const parse = (patch: object) => parseProfile(JSON.stringify({ ...base, questLog: [entry], ...patch }), world);
  expect(parse({ questsDone: [677] }).questLog[0].questId).toBeUndefined();
  expect(parse({ questsDone: [], questLog: [{ title: "Zu den Waffen" }] }).questLog[0].questId).toBeUndefined();
  expect(parse({ questLog: [{ questId: 679, title: "Zu den Waffen" }] }).questLog[0].questId).toBe(679);
  expect(parse({ questsDone: [678] }).questLog[0].questId).toBe(679);
  const p = parse({ questsDone: [678, 677] });
  expect(p.questLog[0].questId).toBe(679);
  expect((await route([676, 677, 678, 679], p)).steps.filter(s => s.questId).map(s => [s.kind, s.questId]))
    .toEqual([["turnin", 679]]);
});

it("identifies the two Westfall Isospring stages from their distinct required quantities", () => {
  function parse(text: string) {
    return parseProfile(JSON.stringify({ race: 1, class: 1, level: 15, questLog: [
      { title: "Harvesting the Harvesters", objectives: [{ text, done: false }] },
    ] }), world).questLog[0].questId;
  }
  expect(parse("Golem Isospring: 1/14")).toBe(92909);
  expect(parse("Golem Isospring: 1/8")).toBe(92911);
  expect(parse("Golem Isospring")).toBeUndefined();
  expect(parse("Golem Isospring: 1/12")).toBeUndefined();
});

it("does not assign a title-only log entry to the direct Water Pouch exchange or a finished one-time bounty", () => {
  const parse = (questsDone: number[]) => parseProfile(JSON.stringify({ race: 6, class: 1, level: 44,
    questsDone, questLog: [{ title: "Water Pouch Bounty" }] }), world);
  expect(parse([1878]).questLog[0].questId).toBeUndefined();
  expect(parse([1707, 1878]).questLog[0].questId).toBeUndefined();
  expect(parse([]).questLog[0].questId).toBe(1707);
});

// The 0.0.1 addon emitted this profile when the client omitted the native ID:
// the last matching title in the guide was #679, while the log slot held #677.
it("keeps a guessed last-stage ID from closing Tallow after abandoning the first Call to Arms", async () => {
  const older = parseProfile(JSON.stringify(oldProfile), world);
  const later = parseProfile(JSON.stringify({ ...oldProfile, questLog: [], questsDone: [655], updatedAt: "2026-12-01T12:00:00Z" }), world);
  const current = latestSnapshot(older, later, world);
  expect((await route([676, 677, 678, 679], current)).steps.some(s => s.questId === 676 && s.kind === "accept")).toBe(true);
  expect(current.questsDone).toEqual([655]);
  expect(older.questLog[0]).toMatchObject({ reportedQuestId: 679, objectives: oldProfile.questLog[0].objectives });
  expect(older.questLog[0].questId).toBeUndefined();
  const reread = parseProfile(JSON.stringify(older), world);
  expect(reread.questLog).toEqual(older.questLog);
  expect((await route([676, 677, 678, 679], reread)).steps.some(s => [677, 678, 679].includes(s.questId!))).toBe(false);
});

it("preserves modern native IDs and positive legacy evidence on otherwise ambiguous quest stages", () => {
  const original = oldProfile.questLog[0];
  const lateRows = ["Boulderfist Shaman slain: 0/15", "Boulderfist Lord slain: 0/10"].map(text => ({ text, done: false }));
  for (const patch of [{ playerGuid: "Player-1-A" }, { questLog: [{ ...original, readyForTurnIn: false }] },
    { questLog: [{ ...original, objectives: lateRows }] }, { questLog: [{ ...original, objectives: [] }] },
    { questLog: [{ ...original, objectives: original.objectives.slice(0, 1) }] }]) {
    expect(parseProfile(JSON.stringify({ ...oldProfile, ...patch }), world).questLog[0].questId).toBe(679);
  }
  expect(parseProfile(JSON.stringify({ ...oldProfile, questsDone: [677] }), world).questsDone).toContain(677);
});
