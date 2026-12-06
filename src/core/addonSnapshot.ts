import { isRecord } from "./guideFile";
import type { Guide, GuideStep } from "./types";

// Each shape lists the fields copied from the corresponding original addon row,
// then the fields whose original values are supplied in the residual.
type Shape = [copied: string[], literal: string[]];
const identityKeys = new Set(["id", "kind", "questId"]);
const maxExpandedKeyLength = 32 * 1024 * 1024;

function damaged(): never {
  throw new Error("The saved planner data is incomplete or does not match the playable route.");
}

function rowField(row: GuideStep, key: string): unknown {
  return Object.hasOwn(row, key) ? row[key as keyof GuideStep] : undefined;
}

function sameJson(a: unknown, b: unknown): boolean {
  return a === b || a !== null && b !== null && typeof a === "object" && typeof b === "object" &&
    JSON.stringify(a) === JSON.stringify(b);
}

/** Keep the exact JSON version of the guide, reusing values already present in the immutable playable rows. */
export function packPlannerSnapshot(guide: Guide, originalRows: GuideStep[]): string {
  const { steps, ...metadata } = guide;
  if (steps.length !== originalRows.length) damaged();
  const shapes: Shape[] = [];
  const shapeIds = new Map<string, number>();
  const residuals = steps.map((step, index) => {
    const copied: string[] = [], literal: string[] = [];
    const values: unknown[] = [];
    for (const key of Object.keys(step).sort()) {
      const value = rowField(step, key);
      if (value === undefined) continue;
      // Keep an independent record of the step identity so rows cannot be swapped.
      if (!identityKeys.has(key) && sameJson(value, rowField(originalRows[index], key))) copied.push(key);
      else {
        literal.push(key);
        values.push(value);
      }
    }
    const shape: Shape = [copied, literal];
    const signature = JSON.stringify(shape);
    let id = shapeIds.get(signature);
    if (id === undefined) {
      id = shapes.length;
      shapes.push(shape);
      shapeIds.set(signature, id);
    }
    return [id, ...values];
  });
  return JSON.stringify([1, metadata, shapes, residuals]);
}

function isKeyList(keys: unknown): keys is string[] {
  return Array.isArray(keys) && keys.every(key => typeof key === "string");
}

function checkedShape(raw: unknown): { shape: Shape; keyLength: number } {
  if (!Array.isArray(raw) || raw.length !== 2) damaged();
  const [copied, literal] = raw;
  if (!isKeyList(copied) || !isKeyList(literal) || !literal.includes("id") || !literal.includes("kind") ||
      copied.some(key => identityKeys.has(key))) damaged();
  const keys = [...copied, ...literal];
  if (new Set(keys).size !== keys.length) damaged();
  return { shape: [copied, literal], keyLength: keys.reduce((sum, key) => sum + key.length + 4, 0) };
}

/** Only the app reconstructs the planner snapshot. WoW carries it through as opaque data. */
export function unpackPlannerSnapshot(text: string, originalRows: GuideStep[]): unknown {
  const raw: unknown = JSON.parse(text);
  if (!Array.isArray(raw) || raw.length !== 4) damaged();
  const [version, metadata, shapeTable, residuals] = raw;
  if (version !== 1 || !isRecord(metadata) || Object.hasOwn(metadata, "steps") ||
      !Array.isArray(shapeTable) || !Array.isArray(residuals) || residuals.length !== originalRows.length ||
      shapeTable.length > residuals.length) damaged();
  const shapes = shapeTable.map(checkedShape);
  let expandedKeys = 0;
  const steps = residuals.map((row, index) => {
    if (!Array.isArray(row)) damaged();
    const id = row[0];
    if (!Number.isSafeInteger(id) || id < 0 || id >= shapes.length) damaged();
    const { shape: [copied, literal], keyLength } = shapes[id];
    // One malicious, very long key in a shared shape must not expand on every step.
    expandedKeys += keyLength;
    if (expandedKeys > maxExpandedKeyLength || row.length !== literal.length + 1) damaged();
    const original = originalRows[index];
    const entries: [string, unknown][] = copied.map(key => {
      const value = rowField(original, key);
      if (value === undefined) damaged();
      // Some nested addon fields are set to undefined when absent. Restore JSON's
      // omission semantics and keep the reconstructed route independent of the rows.
      return [key, value !== null && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value];
    });
    for (const [i, key] of literal.entries()) entries.push([key, row[i + 1]]);
    // fromEntries preserves even future JSON field names such as "__proto__".
    const step = Object.fromEntries(entries);
    if (step.id !== original.id || step.kind !== original.kind || (step.questId || undefined) !== original.questId) damaged();
    return step;
  });
  return { ...metadata, steps };
}
