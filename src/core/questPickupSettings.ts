import type { PlanPreferences, RouteReplayRecipe } from "./types";

export const QUEST_LOG_CAPACITY = 40;
export const DEFAULT_QUEST_PICKUPS = { questBatchSize: 10, advancePickupReserve: 10 } as const;

function validLimit(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= QUEST_LOG_CAPACITY;
}

export function validQuestPickupSettings(prefs: Record<string, unknown>) {
  return (prefs.questBatchSize === undefined || validLimit(prefs.questBatchSize, 1)) &&
    (prefs.advancePickupReserve === undefined || validLimit(prefs.advancePickupReserve, 0));
}

export function questPickupSettings(preferences: PlanPreferences, replay?: RouteReplayRecipe) {
  const saved = replay?.preferences ?? preferences;
  // Before these preferences existed, both limits were five, then ten in 0.0.11.
  // Preserve the old decisions only when editing an existing route.
  if (replay && saved.questBatchSize == null && saved.advancePickupReserve == null) {
    const oldLimit = replay.questBatchSize === 10 ? 10 : 5;
    return { questBatchSize: oldLimit, advancePickupReserve: oldLimit };
  }
  return {
    questBatchSize: validLimit(saved.questBatchSize, 1) ? saved.questBatchSize : DEFAULT_QUEST_PICKUPS.questBatchSize,
    advancePickupReserve: validLimit(saved.advancePickupReserve, 0) ? saved.advancePickupReserve : DEFAULT_QUEST_PICKUPS.advancePickupReserve,
  };
}
