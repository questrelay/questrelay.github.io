import { expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, encodeGuideText, guideToLua, isAddonGuideString } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import { expandGuideRows } from "./compactGuide";
import { clearDatasetCache, loadDataset } from "./data";
import { copyAddonGuide, installAddon } from "./desktop";
import type { Dataset, Guide, GuideStep, Location, Zone } from "./types";

const at = (x: number, y: number, zone = 14) => ({ zone, x, y });
const step = (id: string, fields: Partial<GuideStep> = {}): GuideStep =>
  ({ id, kind: "talk", title: id, zoneName: "Durotar", ...at(30, 40), ...fields });
const guide = (steps: GuideStep[]): Guide => ({
  name: "Walking trails", id: "route", character: { name: "Walker", ...at(10, 20) },
  summary: { startLevel: 1, targetLevel: 60 }, steps,
} as Guide);

it("exports a transport landing when neither shore has a walking path", async () => {
  const landing = at(63.55, 38.65, 3);
  const saved = guide([step("boat", { kind: "transport", arrival: landing })]);
  const dataset = { zoneById: new Map([[3, { map: { id: 1437 } }]]) } as Dataset;
  const [prepared] = await prepareAddonGuides([saved], dataset);
  const arrival = { ...landing, mapID: 1437 };
  const imported = decodeGuide(encodeGuide(prepared)).steps[0];
  expect(imported.arrival).toEqual(arrival);
  expect(imported).toMatchObject(at(30, 40));
  expect(imported.arrivalPath).toBeUndefined();
  expect(guideToLua([prepared], "route")).toContain("arrival={zone=3,mapID=1437,x=63.55,y=38.65}");
  expect(saved.steps[0].arrival).toEqual(landing);
  const raw = encodeGuideText(prepared);
  expect(decodeGuide(raw.replace("3:1437:63.55:38.65", "3:0:63.55:38.65")).steps[0].arrival).toBeUndefined();
  expect(decodeGuide(raw.replace("3:1437:63.55:38.65", "3:1437::38.65")).steps[0].arrival).toBeUndefined();
  const conflicting = guide([step("contradictory landing", { kind: "transport", arrival: { ...landing, mapID: 1456 } })]);
  const [safe] = await prepareAddonGuides([conflicting], dataset);
  expect(decodeGuide(encodeGuide(safe)).steps[0].arrival).toBeUndefined();
});

it("writes every same-named library entry under a distinct stable key, including names that look like keys", () => {
  const route = guide([]);
  const a = { ...route, id: "a", routeRevision: "revision-1" };
  const b = { ...route, id: "b", character: { ...route.character, name: "Rider" } };
  const literal = { ...route, name: "@route:a", id: "literal" };
  for (const guides of [[a, b, literal], [literal, b, a]]) {
    const lua = guideToLua(guides, a.id);
    expect(lua).toContain('QuestRelayActive = "@@route:a"');
    expect(lua).toContain('["@@route:a"] = {\n    name = "Walking trails",\n    libraryId = "a",\n    id = "a/revision-1"');
    expect(lua).toContain('["@route:b"] = {\n    name = "Walking trails",\n    libraryId = "b"');
    expect(lua).toContain('["@route:a"] = {\n    name = "@route:a",\n    libraryId = "literal"');
  }
});

it("detects an interrupted clipboard copy before treating the remaining steps as a guide", () => {
  const text = encodeGuideText(guide([step("a"), step("b")]));
  const [header, first] = text.split("\n");
  expect(() => decodeGuide([header, first].join("\n"))).toThrow(/incomplete/i);
  expect(() => decodeGuide([header, first, "broken"].join("\n"))).toThrow(/incomplete/i);
  expect(() => decodeGuide([header, first, first].join("\n"))).toThrow(/duplicate/i);
  expect(decodeGuide("QR1~Old~1~60\r\n" + first).steps.map(s => s.id)).toEqual(["a"]);
});

it("preserves compulsory ground travel in clipboard and desktop addon exports", () => {
  const itinerary = guide([step("walk", { kind: "travel", walkOnly: true }), step("unrestricted", { kind: "travel" })]);
  const [walk, unrestricted] = decodeGuide(encodeGuide(itinerary)).steps;
  expect(walk.walkOnly).toBe(true);
  expect(unrestricted.walkOnly).toBeUndefined();
  expect(guideToLua([itinerary], null).match(/walkOnly=true/g)).toHaveLength(1);
});

it("round-trips independent approach and arrival terrain trails through both addon exports", () => {
  const walkPath = "1414:0,100000;10000,40000;30000,40000";
  const arrivalPath = "1415:65000,40000;65000,80000";
  const itinerary = guide([step("take boat", { kind: "transport", walkPath, arrivalPath })]);
  const [row] = decodeGuide(encodeGuide(itinerary)).steps;
  expect(row).toMatchObject({ walkPath, arrivalPath });
  expect(encodeGuideText(itinerary).split("\n")[1].split("~").slice(24)).toEqual([walkPath, arrivalPath]);
  const lua = guideToLua([itinerary], null);
  expect(lua).toContain(`walkPath="${walkPath}"`);
  expect(lua).toContain(`arrivalPath="${arrivalPath}"`);
});

function fixture(path: (from: Location, to: Location) => Location[] | undefined) {
  const bounds = { map: 1, minX: 0, maxX: 1000, minY: 0, maxY: 1000 };
  const zone = { id: 14, map: { bounds } } as Zone;
  const other = { id: 3, map: { bounds: { ...bounds, minY: -1000, maxY: 0 } } } as Zone;
  return { terrain: { path }, zoneById: new Map([[14, zone], [3, other]]),
    meta: { continents: [{ id: 1414, bounds: { ...bounds, minY: -1000 } }] } } as Dataset;
}

it("prepares existing guides from measured walks, preserving a detour and the separate walk after a boat", async () => {
  const path = vi.fn((from: Location, to: Location) => [from, at(from.x, to.y, from.zone), to]);
  const dataset = fixture(path);
  const saved = guide([
    step("boat", { kind: "transport", arrival: at(5, 55, 3), journeyDestination: at(35, 80, 3) }),
    step("next", { ...at(40, 90, 3), travelMinutes: 2 }),
    step("just a pin", { ...at(70, 90, 3) }),
  ]);
  const [prepared] = await prepareAddonGuides([saved], dataset);
  const [boat, onward, pin] = decodeGuide(encodeGuide(prepared)).steps;
  expect(boat.walkPath).toBe("1414:5000,20000;5000,40000;15000,40000");
  expect(boat.arrivalPath).toBe("1414:52500,55000;52500,80000;67500,80000");
  expect(onward.walkPath).toBe("1414:67500,80000;67500,90000;70000,90000");
  expect(pin.walkPath).toBeUndefined();
  expect(path).toHaveBeenCalledTimes(3);
  expect(saved.steps[0].walkPath).toBeUndefined();
  await prepareAddonGuides([saved], dataset);
  expect(path).toHaveBeenCalledTimes(3);
});

it("leaves gaps for missing terrain, invalid geometry, manual transfers, hearth casts and interior pins", async () => {
  const path = vi.fn((from: Location, to: Location) => to.x === 40 ? undefined : [from, at(5, 5, 99), to]);
  const saved = guide([
    step("transfer", { kind: "travel", manualTransfer: true }),
    step("hearth", { kind: "hearth", ...at(1, 5) }),
    step("inside", { kind: "dungeon", ...at(5, 5), travelMinutes: 5 }),
    step("missing origin", { travelMinutes: 3 }),
    step("unknown terrain", { ...at(40, 60), travelMinutes: 2 }),
    step("invalid waypoint", { ...at(55, 65), travelMinutes: 2 }),
  ]);
  const [prepared] = await prepareAddonGuides([saved], fixture(path));
  expect(path).toHaveBeenCalledTimes(2);
  expect(prepared.steps.every(s => !s.walkPath && !s.arrivalPath)).toBe(true);
});

it("encodes a landing trail once across a flight and its quest while keeping other floors distinct", async () => {
  const landing = { ...at(20, 40), z: 10 }, contact = { ...at(30, 50), z: 24 };
  const fly = step("flight", { kind: "fly", arrival: landing, journeyDestination: contact });
  const quest = step("contact", { ...contact, walkFrom: landing });
  const dataset = fixture((from, to) => [from, at(19, 48), to]);
  const [[taxi, next], [separate], [, upper]] = (await prepareAddonGuides([
    guide([fly, quest]), guide([quest]), guide([fly, { ...quest, z: 43 }]),
  ], dataset)).map(route => decodeGuide(encodeGuide(route)).steps);
  expect(taxi.arrivalPath).toBeTruthy();
  expect(next.walkPath).toBeUndefined();
  expect(separate.walkPath).toBe(taxi.arrivalPath);
  expect(upper.walkPath).toBeTruthy();
});

it("reduces a straight trail within the point budget and drops an oversized winding trail intact", async () => {
  const straight = Array.from({ length: 3000 }, (_, i) => at(i / 30, 20));
  const corners = straight.map((p, i) => ({ ...p, y: i % 2 ? 30 : 70 }));
  const dataset = fixture((_from, to) => to.x === 50 ? straight : corners);
  const saved = guide([step("a", { ...at(50, 40), walkFrom: at(10, 10) }), step("b", { travelMinutes: 1 })]);
  const [prepared] = await prepareAddonGuides([saved], dataset);
  expect(prepared.steps[0].walkPath).toBe("1414:0,20000;49983,20000");
  expect(prepared.steps[1].walkPath).toBeUndefined();
});

it("writes terrain for old library entries in sync order and copies the same trail to the clipboard", async () => {
  const saved = guide([step("old trail", { travelMinutes: 1 })]);
  const dataset = fixture((from, to) => [from, at(10, 40), to]);
  const path = "1414:5000,20000;5000,40000;15000,40000";
  const writeText = vi.fn(async (_text: string) => {});
  let finishFirst!: () => void;
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const invoke = vi.fn(async (_command: string, _args: { lua: string }) => {
    if (invoke.mock.calls.length === 1) {
      markStarted();
      await new Promise<void>(resolve => { finishFirst = resolve; });
    }
    return { installed: true };
  });
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    const first = installAddon([saved], saved.id, {}, "Classic", {}, dataset);
    const second = installAddon([], null, {}, "Classic", {}, dataset);
    await started;
    expect(invoke).toHaveBeenCalledTimes(1);
    finishFirst();
    await Promise.all([first, second]);
    expect(invoke.mock.calls[0][1].lua).toContain(`walkPath="${path}"`);
    expect(invoke.mock.calls[1][1].lua).not.toContain("old trail");
    await copyAddonGuide(saved, dataset);
    expect(decodeGuide(writeText.mock.calls[0][0]).steps[0].walkPath).toBe(path);
  } finally {
    finishFirst?.();
    vi.unstubAllGlobals();
  }
});

it("always copies one full guide with the planner snapshot, even for long routes", async () => {
  const saved = guide(Array.from({ length: 2200 }, (_, i) => step("s" + i, {
    walkPath: `1414:${i},20000;${i + 1},40000;15000,${30000 + i}`,
    detail: `Visit camp ${i * 3191} in Durotar`, personalNote: i === 24 ? "Wait ~ here" : undefined,
    time: i * 3.14, walkFrom: at(i / 100, 20),
  })));
  const writeText = vi.fn(async (_text: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    await copyAddonGuide(saved, {} as Dataset);
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0][0];
    expect(copied.slice(0, 5)).toBe("QRZ2:");
    expect(copied.length).toBeGreaterThan(16_000);
    expect(copied).toBe(encodeGuide(saved));
    const decoded = decodeGuide(copied);
    expect(JSON.parse(decoded.plannerSnapshot!)).toEqual(JSON.parse(JSON.stringify(saved)));
    expect(decoded.steps[24].personalNote).toBe("Wait ~ here");
    await copyAddonGuide(guide([step("short")]), {} as Dataset);
    expect(writeText.mock.calls[1][0]).toMatch(/^QRZ2:/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("copies the full edited guide and marks through the asynchronous clipboard API", async () => {
  const saved = guide([step("s1"), step("edited-7", { personalNote: "Wait ~ 50% 買い物" })]);
  saved.editedCopy = true;
  const progress = { guideId: saved.id, completed: ["s1"], currentStepId: "edited-7", level: 1, xp: 0, updatedAt: "", source: "manual" as const };
  class Item {
    constructor(readonly contents: Record<string, Promise<Blob>>) {}
  }
  const write = vi.fn(async (_items: Item[]) => {});
  vi.stubGlobal("ClipboardItem", Item);
  vi.stubGlobal("navigator", { clipboard: { write } });
  try {
    await copyAddonGuide(saved, {} as Dataset, progress);
    expect(write).toHaveBeenCalledTimes(1);
    const [items] = write.mock.calls[0];
    expect(items).toHaveLength(1);
    const text = await (await items[0].contents["text/plain"]).text();
    expect(text.slice(0, 5)).toBe("QRZ2:");
    const decoded = decodeGuide(text);
    expect(decoded.steps[1].personalNote).toBe("Wait ~ 50% 買い物");
    expect(JSON.parse(decoded.progressJson!)).toEqual({ completed: ["s1"], currentStepId: "edited-7" });
    expect(JSON.parse(decoded.plannerSnapshot!).editedCopy).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("still opens previously copied short strings with repeated paths and actions", () => {
  // The three-step path dictionary fixture from tests/addon/guide-import.lua.
  const text = "QRZ3:12d02c83:vzymkiqqmu0(9umhHe3Gf2Qha1gRJob3GloqMSc28p7oT(4bV3LRmoR5sP6psV9wJVGXEcZtDHrg6hBfSGtBrl1aZeeceWXO17LCXk3dV(0WnD9f(hg80qR6PvhdlSCGODJ87d";
  expect(isAddonGuideString(text)).toBe(true);
  const { steps } = decodeGuide(text);
  expect(steps.map(s => s.id)).toEqual(["s41", "s42", "edited"]);
  expect(steps[2]).toMatchObject({ title: "Cross the bridge", walkPath: "1414:0,0;1,2;0,4", arrivalPath: "1414:0,0;1,2;0,4" });
  expect(() => decodeGuide(text.slice(0, -5))).toThrow(/damaged|incomplete/);
});

it("restores names in old short strings without interpreting special characters", () => {
  const row = "s1~turnin~14~Durotar~30~40~1~A bounty $& 50%~Turn in \x02~\x03 in \x01~0~0~0~2~Rashona $1";
  const compact = "QR1~Guide~1~60~1\n" + row;
  expect(expandGuideRows(compact, 10000)).toContain("Turn in A bounty $& 50%~Rashona $1 in Durotar");
  expect(() => expandGuideRows(compact.replace("Turn in", "\x02"), 10000)).toThrow();
});

it("checks path bounds, backwards references and the expanded size before accepting compact rows", () => {
  const row = "s41~travel~14~Durotar~30~40~0~~Cross the bridge~Walk" + "~".repeat(15) + "1";
  const compact = "QR1~Guide~1~60~2\n" + row + "\n~1\n1414:002414";
  const raw = expandGuideRows(compact, 10000);
  expect(expandGuideRows(compact, raw.length)).toBe(raw);
  expect(() => expandGuideRows(compact, raw.length - 1)).toThrow();
  for (const invalid of [compact + "o", compact.slice(0, -1), compact.replace("002414", "102414"),
    compact.replace("\n~1\n", "\n~2\n"), compact.replace("1414:", "1416:"), compact.replace("s41~", "~")]) {
    expect(() => expandGuideRows(invalid, raw.length)).toThrow();
  }
});

it("ignores a malformed trail without throwing away the valid trail or step", () => {
  const good = "1415:0,100000;50000,55000";
  const fields = encodeGuideText(guide([step("accept")])).split("\n")[1].split("~");
  for (const invalid of ["1416:0,0;5,5", "1415:0,0", "1415:0,0;;4,4", "1415:-1,0;2,5",
    "1415:10,0;100001,0", "1415:0,0;1.2,2", "1415:" + Array(2049).fill("0,0").join(";")]) {
    fields[24] = invalid;
    fields[25] = good;
    const [row] = decodeGuide("QR1~Test~1~60\n" + fields.join("~")).steps;
    expect(row.walkPath).toBeUndefined();
    expect(row.arrivalPath).toBe(good);
    expect(row.title).toBe("accept");
    expect(guideToLua([guide([step("accept", { walkPath: invalid })])], null)).not.toContain("walkPath=");
  }
});

it("exports the real Valley of Trials exit road between stops on opposite sides of its ridge", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const dataset = await loadDataset();
    const [prepared] = await prepareAddonGuides([guide([
      step("leave valley", { kind: "travel", walkFrom: at(44.5, 56.5), ...at(42, 50.5) }),
    ])], dataset);
    const trail = decodeGuide(encodeGuide(prepared)).steps[0].walkPath!;
    expect(trail).toMatch(/^1414:58104,52921;.*;57744,52059$/);
    const samples = trail.slice(5).split(";").map(pair => pair.split(",").map(Number));
    // Within 120 yards of the southeast exit (47.4, 67.7 in Durotar). A
    // line drawn straight between the two pins stays north of this road.
    expect(Math.min(...samples.map(([x, y]) => Math.hypot((x - 58520) * 0.368, (y - 54530) * 0.245))))
      .toBeLessThan(120);
    expect(guideToLua([prepared], null)).toContain(`walkPath="${trail}"`);
  } finally {
    clearDatasetCache();
    vi.unstubAllGlobals();
  }
});

it("exports the outdoor walk for Infestation Investigation on Forever's Zephras Isle map", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const dataset = await loadDataset();
    const from = at(43.44, 24.79, 16593), to = at(46.14, 27.03, 16593);
    expect(dataset.terrain!.path(from, to)?.length).toBeGreaterThan(1);
    const [prepared] = await prepareAddonGuides([guide([
      step("Infestation Investigation", { kind: "kill", zoneName: "Zephras Isle", walkFrom: from, ...to }),
    ])], dataset);
    expect(decodeGuide(encodeGuide(prepared)).steps[0].walkPath).toMatch(/^2521:43440,24790;.*46140,27030$/);
    expect(guideToLua([prepared], null)).toContain('walkPath="2521:');
  } finally {
    clearDatasetCache();
    vi.unstubAllGlobals();
  }
});
