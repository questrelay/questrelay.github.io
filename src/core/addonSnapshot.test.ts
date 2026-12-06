import { expect, it } from "vitest";
import { packPlannerSnapshot, unpackPlannerSnapshot } from "./addonSnapshot";
import type { Guide, GuideStep } from "./types";

const step: GuideStep = {
  id: "lake", kind: "collect", title: "Collect a Singing Blue Crystal", zone: 33, zoneName: "Stranglethorn Vale",
  questId: 600, objectiveRefs: [{ questId: 600, index: 1 }], time: 5.1, detail: "Keep this ~ detail\nverbatim",
};
const guide = { id: "route", preferences: { targetLevel: 60 }, steps: [step] } as Guide;
const row = { ...step, detail: "Keep this detail verbatim", optional: false,
  objectiveRefs: [{ questId: 600, index: 1, name: undefined }] };

it("carries shared values only once and restores original JSON, including planner-only and future fields", () => {
  const extendedStep = { ...step, detail: "Two  spaces\n~", optional: undefined,
    extra: { empty: "", missing: null, list: [true, 0] }, ...JSON.parse('{"__proto__":{"privateFlag":true}}') };
  const source = { ...guide, steps: [extendedStep], unknownMetadata: [{ key: "value" }] };
  const packed = packPlannerSnapshot(source, [row]);
  expect(packed).not.toContain(step.title);
  const restored = unpackPlannerSnapshot(packed, [row]);
  expect(restored).toStrictEqual(JSON.parse(JSON.stringify(source)));
  expect(Object.prototype).not.toHaveProperty("privateFlag");
});

it("keeps identity independent from the playable rows and rejects mismatched or reordered rows", () => {
  const next = { ...row, id: "second" };
  const packed = packPlannerSnapshot({ ...guide, steps: [step, next] }, [row, next]);
  for (const rows of [[next, row], [row], [row, { ...next, questId: 42 }], [row, { ...next, kind: "kill" as const }]]) {
    expect(() => unpackPlannerSnapshot(packed, rows)).toThrow();
  }
});

it("rejects invalid field references, malformed residuals, and overlapping field lists", () => {
  const packed = packPlannerSnapshot(guide, [row]);
  expect(() => unpackPlannerSnapshot(packed, [{ ...row, title: undefined } as unknown as GuideStep])).toThrow();
  for (const bad of ["{}", "[9,{},[],[]]", "[1,{},[],[[5]]]",
    '[1,{},[[["title","title"],["id","kind"]]],[[0,"lake","collect"]]]',
    '[1,{},[[["title"],["title","id","kind"]]],[[0,"X","lake","collect"]]]',
    '[1,{},[[["constructor"],["id","kind"]]],[[0,"lake","collect"]]]']) {
    expect(() => unpackPlannerSnapshot(bad, [row])).toThrow();
  }
});

it("bounds expansion when a long literal field name is shared by many steps", () => {
  const key = "x".repeat(65536);
  const playable = Array.from({ length: 520 }, (_, i) => ({ ...row, id: String(i) }));
  const packed = JSON.stringify([1, {}, [[[], ["id", "kind", "questId", key]]],
    playable.map(original => [0, original.id, original.kind, original.questId, 1])]);
  expect(() => unpackPlannerSnapshot(packed, playable)).toThrow();
});
