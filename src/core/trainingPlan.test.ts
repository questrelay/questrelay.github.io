import { expect, it } from "vitest";
import { classTrainingVisit, professionTraining, type TrainingCard, type TrainingRoute } from "./trainingPlan";
import type { TrainingClass, TrainingProfession } from "./trainingCatalog";

const instructor = { id: 101, name: "Mira", factionMask: 1, zone: 1, x: 1, y: 2, spells: [116] };
const profession: TrainingProfession = {
  id: 129, name: "First Aid", primary: false, trainers: [instructor],
  tiers: [{ cap: 75, minLevel: 5, requiredSkill: 0, trainers: [instructor], kind: "trainer" },
    { cap: 150, minLevel: 10, requiredSkill: 50, trainers: [instructor], kind: "trainer" }],
  actions: [{ kind: "craft", name: "Linen Bandage", spellId: 3275, minSkill: 1, greySkill: 80,
    materials: [{ id: 2589, name: "Linen Cloth", count: 1 }], trainers: [101] }],
};

function route(level = 25) {
  const cards: TrainingCard[] = [];
  const run: TrainingRoute = { level, factionMask: 1, knownSpells: new Set(), bags: new Map(),
    minutesTo: () => 1, dungeonEntrance: () => undefined, itemName: () => undefined, questNames: () => [], add: c => cards.push(c) };
  return { cards, run };
}

it("plans an actionable base-skill milestone across a cap, with live confirmation and per-craft materials", () => {
  const { cards, run } = route();
  professionTraining(profession, 80, { id: 129, name: "First Aid", skill: 74, max: 75, bonus: 15 }, run);
  expect(cards.filter(c => c.professionProgress).map(c => c.professionProgress)).toEqual([
    { id: 129, skill: 75 }, { id: 129, cap: 150 }, { id: 129, skill: 80 }]);
  expect(cards.filter(c => c.kind === "profession").every(c => c.detail.includes("1 Linen Cloth"))).toBe(true);
  expect(cards.find(c => c.professionProgress?.cap)?.location).toEqual(instructor);
});

it("keeps level-gated, unmapped and opposing faction work from counting toward a target", () => {
  const { cards, run } = route(3);
  professionTraining(profession, 50, undefined, run);
  expect(cards.map(c => c.kind)).toEqual(["note"]);
  expect(cards[0].detail).toMatch(/level 5/i);
  cards.length = 0;
  professionTraining(profession, 50, undefined, { ...run, level: 20, factionMask: 2 });
  expect(cards.map(c => c.kind)).toEqual(["note"]);
  cards.length = 0;
  professionTraining(profession, 90, { id: 129, name: "First Aid", skill: 80, max: 150 }, run);
  expect(cards.map(c => c.kind)).toEqual(["note"]);
});

it("batches only eligible class lessons confirmed at the selected trainer", () => {
  const cls: TrainingClass = { id: 8, name: "Mage", trainers: [instructor], lessons: [
    { spellId: 116, name: "Frostbolt", rank: 1, level: 4 }, { spellId: 99, name: "Other Lesson", rank: 2, level: 4 },
    { spellId: 444, name: "Later Lesson", rank: 1, level: 20 }] };
  const { cards, run } = route(8);
  expect(classTrainingVisit(cls, 0, run, true)).toBe(true);
  expect(cards[0].detail).toContain("Frostbolt");
  expect(cards[0].detail).not.toContain("Mark this visit done");
  expect(cards[0].detail).not.toMatch(/Other Lesson|Later Lesson/);
  expect(classTrainingVisit(cls, 8, run, true)).toBe(false);
});

it("visits a recorded recipe seller once and skips the purchase for a carried or already learned manual", () => {
  const book = { id: 123, name: "Bandage Manual", vendors: [instructor] };
  const bookSkill = { ...profession, actions: [{ ...profession.actions[0], trainers: undefined, recipeItem: book }] };
  const held = { id: 129, name: "First Aid", skill: 1, max: 75 };
  const { cards, run } = route();
  professionTraining(bookSkill, 10, held, run);
  expect(cards[0]).toMatchObject({ kind: "train", npcId: 101 });
  expect(cards[0].detail).toContain("Buy and read Bandage Manual");
  cards.length = 0;
  professionTraining(bookSkill, 10, held, { ...run, bags: new Map([[123, 1]]) });
  expect(cards.map(c => c.kind)).toEqual(["profession"]);
  expect(cards[0].detail).toContain("Read Bandage Manual from your bags");
  cards.length = 0;
  professionTraining(bookSkill, 10, held, { ...run, knownSpells: new Set([3275]) });
  expect(cards[0].detail).not.toContain("Bandage Manual");
});

it("keeps unreviewed ranks available after a starter visit and skips an instructor who only offers known spells", () => {
  const advanced = {...instructor, id: 102, name: "Advanced", spells: [116, 117]};
  const cls: TrainingClass = {id: 8, name: "Mage", trainers: [instructor, advanced], lessons: [
    {spellId: 116, name: "Frostbolt", rank: 1, level: 4}, {spellId: 117, name: "Frostbolt", rank: 2, level: 8}]};
  const {run, cards} = route(20);
  run.minutesTo = t => t === instructor ? 0 : 4;
  const reviewed = new Set<number>();
  expect(classTrainingVisit(cls, 0, run, true, reviewed)).toBe(true);
  expect(classTrainingVisit(cls, 20, run, false, reviewed)).toBe(true);
  expect(cards.map(c => c.npcId)).toEqual([101, 102]);
  expect(cards[1].detail).toContain("Rank 2");
  expect(classTrainingVisit(cls, 20, run, false, reviewed)).toBe(false);
  expect(classTrainingVisit(cls, 0, {...run, knownSpells: new Set([116])}, true)).toBe(false);
});
