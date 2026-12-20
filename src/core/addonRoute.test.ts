import { expect, it } from "vitest";
import { deflateSync, strToU8 } from "fflate";
import { decodeGuide, encodeForPrint, encodeGuide, encodeGuideText, GUIDE_ADDON_VERSION, guideToLua, isAddonGuideString, readAddonRoute } from "./addon";
import { defaultPreferences, emptyCharacter, olderThanGuideProgress } from "./guide";
import type { Guide } from "./types";

function route(): Guide {
  return {
    format: "questrelay", edition: "forever", version: 1, id: "from-the-desktop", name: "Riding ~ home",
    createdAt: "2026-10-01T00:00:00Z", routeRevision: "revision-b",
    generationSettings: {workers:4, budgetMs:240000, startingFlightPoint:13},
    character: { ...emptyCharacter(6, 1, 41), name: "Rider", realm: "Lights Forge" },
    preferences: { ...defaultPreferences(52), dungeons: [209], mandatoryDungeons: [209], allowGroupQuests: true,
      reputationGoals: [{ factionId: 76, target: "exalted" }], excludedZones: [3] },
    summary: { startLevel: 41, targetLevel: 52, reachedLevel: 42, estimatedMinutes: 25, stepCount: 2, questCount: 1,
      totalXp: 21, zones: [], xpBreakdown: { quests: 21, exploration: 0, mobs: 0, dungeons: 0 },
      reputations: [], levelCurve: [{level:41, xp:0, minutes:0}], classQuests: 0, dungeons: 0, professions: [] },
    steps: [{ id: "s1", kind: "fly", title: "Fly to Tarren Mill", detail: "Ask ~ Urda\nthen board", level: 41, zone: 45,
      zoneName: "Arathi Highlands", x: 73.02, y: 32.70, z: 81, walkFrom: { zone: 45, x: 74, y: 31 }, flightTo: 13, time: 3.2 },
    { id: "s2", kind: "turnin", title: "Turn in the quest", zone: 267, zoneName: "Hillsbrad", level: 42, questId: 123, xp: 21 }],
  };
}

it("tells solo players which guide addon ships with the planner in both exports", () => {
  const guide = route();
  expect(guideToLua([guide], guide.id)).toContain('QuestRelayGuideAddonVersion = "' + GUIDE_ADDON_VERSION + '"');
  const fields = encodeGuideText(guide).split("\n")[0].split("~");
  expect(fields.slice(5, 9)).toEqual(["", "", "", ""]);
  expect(fields[9]).toBe(GUIDE_ADDON_VERSION);
});

it("writes the character ID alongside a desktop guide even when Forever supplies no realm", () => {
  const guide = route();
  guide.character.realm = "";
  guide.character.playerGuid = "Player-6801-00ABCDEF";
  expect(guideToLua([guide], guide.id)).toContain('character = { name = "Rider", realm = "", playerGuid = "Player-6801-00ABCDEF" }');
});

it("retains elective training options and skill goals across both addon transports", () => {
  const guide = route();
  guide.preferences.routineClassTraining = true;
  guide.preferences.professionTargets = [{id: 393, target: 150}];
  guide.steps[0] = { ...guide.steps[0], kind: "profession", professionProgress: { id: 393, skill: 125 } };
  expect(decodeGuide(encodeGuideText(guide)).steps[0].professionProgress).toEqual({ id: 393, skill: 125 });
  expect(guideToLua([guide], guide.id)).toContain("professionProgress={id=393,skill=125}");
  const restored = readAddonRoute(encodeGuide(guide)).guide;
  expect(restored.preferences).toEqual(guide.preferences);
  expect(restored.steps[0].professionProgress).toEqual(guide.steps[0].professionProgress);
});

it("transfers edit notes, service targets, dungeon identity and a copied route's resume position", () => {
  const guide = route();
  const note = "Wait ~ here 50% |\r\n買い物\u3000";
  guide.steps = [
    { id: "n1", kind: "talk", zone: 215, zoneName: "Mulgore", title: "Train", personalNote: note, trainerLesson: { trainerId: 3690, spellId: 33388 } },
    { id: "n2", kind: "collect", zone: 215, zoneName: "Mulgore", title: "Buy", vendorPurchase: { npcId: 12, itemId: 34, bagTarget: 5 } },
    { id: "n3", kind: "dungeon", zone: 3, zoneName: "Badlands", title: "Run Uldaman", dungeonId: 1337 },
  ];
  guide.editedCopy = true;
  const progress = {guideId:guide.id, completed:["n1"], currentStepId:"n3", source:"manual" as const, level:41, xp:0, updatedAt:guide.createdAt};
  const encoded = encodeGuideText(guide, false, progress);
  const imported = readAddonRoute(encoded);
  expect(imported.guide.steps[0]).toMatchObject({ personalNote: note, trainerLesson: guide.steps[0].trainerLesson });
  expect(imported.guide.steps[1].vendorPurchase).toEqual(guide.steps[1].vendorPurchase);
  expect(imported.guide.steps[2].dungeonId).toBe(1337);
  expect(imported.progress).toMatchObject({ completed: ["n1"], currentStepId: "n3" });
  expect(imported.guide.editedCopy).toBe(true);
  expect(readAddonRoute(encodeGuide(imported.guide, imported.progress)).progress?.currentStepId).toBe("n3");
  const lua = guideToLua([guide],guide.id,{[guide.id]:progress});
  for (const field of ["personalNote=", "dungeonId=1337", "trainerLesson=", "vendorPurchase=", 'resumeStep = "n3"']) expect(lua).toContain(field);
});

it("keeps refreshed playable notes and service metadata when the addon retains an older planner snapshot", () => {
  const original = route();
  original.editedCopy = true;
  original.steps[0].personalNote = "Old note";
  original.steps[0].dungeonId = 1337; // Attached dungeon work can also appear on non-run cards.
  const fresh = {...original, steps: original.steps.map(step => ({...step, personalNote: undefined}))};
  fresh.steps[1].vendorPurchase = { npcId: 999, itemId: 123, bagTarget: 5 };
  fresh.steps[1].shoppingItem = { id: 123, bagTarget: 5 };
  const [header, ...rows] = encodeGuideText(fresh).split("\n");
  const fields = header.split("~");
  fields[5] = encodeGuideText(original, true).split("\n")[0].split("~")[5];
  const imported = readAddonRoute([fields.join("~"), ...rows].join("\n")).guide;
  expect(imported.steps[0].personalNote).toBeUndefined();
  expect(imported.steps[0].dungeonId).toBe(1337);
  expect(imported.steps[1]).toMatchObject({vendorPurchase: fresh.steps[1].vendorPurchase, shoppingItem: fresh.steps[1].shoppingItem});
  expect(imported.summary).toEqual(original.summary);
});

// The addon writes the snapshot and live progress in fixed fields, even
// when the header carries optional notes or a bundled addon version.
function withHeaderField(raw: string, index: number, value: unknown) {
  const [header, ...rows] = raw.split("\n");
  const fields = header.split("~");
  fields[index] = JSON.stringify(value).replace(/~/g, "\\u007e");
  return [fields.join("~"), ...rows].join("\n");
}

function withProgress(raw: string, progress: unknown) {
  return withHeaderField(raw, 6, progress);
}

it("preserves full planner fields over both routes into WoW and maps live progress to a separate imported guide", () => {
  const original = route();
  const playable = encodeGuideText(original, true);
  const snapshot = playable.split("\n")[0].split("~")[5];
  expect(JSON.parse(snapshot)).toEqual(original);
  expect(guideToLua([original], original.id)).toContain("plannerSnapshot = " + JSON.stringify(snapshot));
  const raw = withProgress(playable, {completed:["s1"], currentStepId:"s2", identity:{name:"Rider",realm:"Lights Forge",race:6,class:1,level:44,xp:952}});
  const wrapped = "QRZ1:" + encodeForPrint(deflateSync(strToU8(raw))).match(/.{1,80}/g)!.join("\n");
  const imported = readAddonRoute(wrapped);
  expect(imported.guide.id).not.toBe(original.id);
  expect(imported.guide).toEqual({...original, id:imported.guide.id});
  expect(imported.hasGenerationOptions).toBe(true);
  expect(imported.progress).toMatchObject({guideId:imported.guide.id, completed:["s1"], currentStepId:"s2", level:44, xp:952, source:"addon"});
  expect(readAddonRoute(encodeGuide(original)).guide.steps).toEqual(original.steps);
});

it("recovers earlier guides with available steps, character identity and progress while remembering missing choices", () => {
  const [header, ...rows] = encodeGuideText(route()).split("\n");
  const raw = [header.split("~").slice(0, 5).join("~"), ...rows].join("\n");
  const imported = readAddonRoute(withProgress(raw,{completed:["s1"], currentStepId:"s2",identity:{name:"Rider",realm:"Lights Forge",race:6,class:1,level:44,xp:129}}));
  expect(imported.guide.steps).toEqual(decodeGuide(raw).steps);
  expect(imported.guide.character).toMatchObject({name:"Rider",realm:"Lights Forge",race:6,class:1,level:41});
  expect(imported.progress).toMatchObject({completed:["s1"],currentStepId:"s2",level:44,xp:129});
  expect(imported.guide.summary).toMatchObject({startLevel:41,targetLevel:52,stepCount:2,questCount:1,totalXp:21});
  expect(imported.guide.generationOptionsUnavailable).toBe(true);
  expect(readAddonRoute(encodeGuide(imported.guide)).hasGenerationOptions).toBe(false);
  expect(readAddonRoute(raw).progress).toBeUndefined();
});

it("restores the immutable clipboard snapshot with the addon's latest progress and notes", () => {
  const original = route();
  original.steps[0].x = 73.123456789012345;
  const packet = encodeGuide(original);
  expect(isAddonGuideString(packet)).toBe(true);
  const current = structuredClone(original);
  current.steps[0].x = 73.12346;
  current.steps[0].title = "Corrected in game";
  current.steps[0].personalNote = "Stop here";
  const [header, ...rows] = encodeGuideText(current).split("\n");
  const fields = header.split("~");
  fields[5] = packet.replace(/\s+/g, "");
  fields[6] = JSON.stringify({ completed: ["s1"], currentStepId: "s2" });
  const exported = [fields.join("~"), ...rows].join("\n");
  const { guide, progress } = readAddonRoute("QRZ1:" + encodeForPrint(deflateSync(strToU8(exported))));
  expect(guide.steps[0]).toEqual({ ...original.steps[0], personalNote: "Stop here" });
  expect(guide.generationSettings).toEqual(original.generationSettings);
  expect(progress).toMatchObject({ completed: ["s1"], currentStepId: "s2" });
});

it("rejects a partial or altered stream in a compact guide", () => {
  const encoded = encodeGuide(route()).replace(/\s+/g, "");
  const dot = encoded.indexOf(".");
  const changed = (i: number) => encoded.slice(0, i) + (encoded[i] === "a" ? "b" : "a") + encoded.slice(i + 1);
  for (const data of [encoded.slice(0, -1), changed(dot - 1), changed(dot + 1), encoded + ".abc"]) {
    expect(() => readAddonRoute(data)).toThrow(/damaged|incomplete/i);
  }
});

it("fills an old route's missing surname from /qr export only for its confirmed owner", () => {
  const original = route();
  original.character.playerGuid = "Player-1-AA";
  const data = encodeGuideText(original, true);
  const identity = { ...original.character, name: "Rider Stonehoof", level: 44 };
  const restored = readAddonRoute(withProgress(data, { completed: ["s1"], identity }));
  expect(restored.guide.character.name).toBe("Rider Stonehoof");
  expect(restored.progress).toMatchObject({ level: 44, completed: ["s1"] });
  const other = readAddonRoute(withProgress(data, { completed: [], identity: { ...identity, playerGuid: "Player-1-BB" } }));
  expect(other.guide.character.name).toBe("Rider");
  expect(other.progress?.playedBy?.name).toBe("Rider Stonehoof");
});

it("keeps the guide character's XP separate when another character plays the exported route", () => {
  const original = route(), identity = { name: "Lira", realm: "Lights Forge", race: 4, class: 3, level: 53, xp: 4333 };
  const imported = readAddonRoute(withProgress(encodeGuideText(original,true), {completed:["s1"],currentStepId:"s2",identity}));
  expect(imported.guide.character).toEqual(original.character);
  expect(imported.progress).toMatchObject({completed:["s1"], currentStepId:"s2", level:original.character.level, xp:original.character.xp,
    playedBy:{name:identity.name, realm:identity.realm, level:identity.level, xp:identity.xp}});
  const sameName = {...identity, name: "RIDER", realm:"lights forge", race:6, class:1};
  expect(readAddonRoute(withProgress(encodeGuideText(original,true), {completed:[],identity:sameName})).progress?.playedBy).toBeUndefined();
  original.character.playerGuid = "Player-1-ABCD";
  const namesake = {...sameName, playerGuid: "Player-1-EF01"};
  const progress = {completed:[], identity:namesake};
  expect(readAddonRoute(withProgress(encodeGuideText(original,true), progress)).progress?.playedBy?.level).toBe(53);
  expect(readAddonRoute(withProgress(encodeGuideText(original), progress)).guide.character.playerGuid).toBe(namesake.playerGuid);
});

it("protects restored progress from older character syncs when the addon supplied a UTC capture time", () => {
  const raw = encodeGuideText(route(), true);
  const capturedAt = "2026-12-01T10:30:00Z";
  const restored = readAddonRoute(withProgress(raw, {completed: ["s1"], currentStepId: "s2", capturedAt}));
  expect(restored.progress?.profileCapturedAt).toBe(capturedAt);
  expect(olderThanGuideProgress(restored.guide, restored.progress!, { ...restored.guide.character, source: "addon",
    updatedAt: "2026-12-01T09:00:00Z" })).toBe(true);
  for (const invalid of ["not a date", "2026-02-31T10:30:00Z", null]) {
    expect(readAddonRoute(withProgress(raw,{completed: [],capturedAt:invalid})).progress?.profileCapturedAt).toBeUndefined();
  }
});

it("rejects damaged snapshots, wrong route rows or progress, and partial strings", () => {
  const original = route();
  const raw = encodeGuideText(original,true);
  const mismatched = raw.replace("\ns1~fly", "\nother~fly");
  const broken = raw.replace(/\"edition\":\"forever\"/, '"edition":"other"');
  const wrongMark = withProgress(raw,{completed:["invalid"]});
  for (const invalid of [broken,mismatched,raw.split("\n").slice(0,2).join("\n"),wrongMark,"QRPZ1:asdf"]) {
    expect(() => readAddonRoute(invalid)).toThrow();
  }
});

it("rejects malformed route fields before a pasted guide can enter the library", () => {
  const raw = encodeGuideText(route());
  const invalid = [
    raw.replace("~41~52~", "~abc~52~"),
    raw.replace("~41~52~", "~41~0~"),
    raw.replace("s1~fly~45~", "s1~madeup~45~"),
    raw.replace("s1~fly~45~", "s1~fly~bad~"),
    raw.replace("~41~", "~64~"),
  ];
  for (const damaged of invalid) expect(() => readAddonRoute(damaged)).toThrow();
  const snapshot = route();
  const corrupted = [
    {...snapshot, summary:{...snapshot.summary, reputations:{}}},
    {...snapshot, summary:{...snapshot.summary, zones:[{name:{}}]}},
    {...snapshot, preferences:{...snapshot.preferences, dungeons:"all"}},
    {...snapshot, preferences:{...snapshot.preferences, reputationGoals:[null]}},
    {...snapshot, preferences:{...snapshot.preferences, preferredZones:[{}]}},
    {...snapshot, generationSettings:{workers:-1,budgetMs:"bad"}},
  ];
  for (const damaged of corrupted) {
    const exported = withHeaderField(raw, 5, damaged);
    expect(() => readAddonRoute(exported)).toThrow();
  }
});
