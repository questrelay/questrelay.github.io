import type { CharacterAttributes, EquippedItem } from "./types";

export const attributeNames = ["health", "armor", "strength", "agility", "stamina", "intellect", "spirit"] as const;

const numberInRange = (value: unknown, min = 0, max = 2147483647): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const text = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 512) || undefined : undefined;

export function characterAttributes(raw?: CharacterAttributes): CharacterAttributes | undefined {
  if (!raw || typeof raw !== "object") return;
  const values: CharacterAttributes = {};
  for (const key of attributeNames) if (numberInRange(raw[key])) values[key] = raw[key];
  return Object.keys(values).length ? values : undefined;
}

export function equippedItems(raw?: EquippedItem[]): EquippedItem[] | undefined {
  if (!Array.isArray(raw)) return;
  const items = new Map<number, EquippedItem>();
  for (const row of raw.slice(0, 19)) {
    if (!numberInRange(row?.slot, 1, 19) || !numberInRange(row.id, 1) || items.has(row.slot)) continue;
    const item: EquippedItem = { id: row.id, slot: row.slot, name: text(row.name) };
    if (numberInRange(row.quality, 0, 7)) item.quality = row.quality;
    if (numberInRange(row.icon, 1)) item.icon = row.icon;
    if (numberInRange(row.sellCopper)) item.sellCopper = row.sellCopper;
    if (Array.isArray(row.lines)) {
      item.lines = row.lines.slice(0, 32).flatMap(line => {
        const left = text(line?.text);
        return left ? [{ text: left, right: text(line.right), tone: line.tone === "effect" ? "effect" as const : undefined }] : [];
      });
    }
    items.set(row.slot, item);
  }
  return !raw.length || items.size ? [...items.values()] : undefined;
}
