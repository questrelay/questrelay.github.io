import type { GuideStep, Location, StartPosition } from "./types";

export type MapOrigin = { zone?: number | null; x?: number | null; y?: number | null; z?: number };

export interface MapLeg {
  from: Location;
  to: Location;
  stepIndex: number;
  /** A landing trail can also be the approach for the immediately following stop. */
  followingStepIndex?: number;
  walking: boolean;
  pathField: "walkPath" | "arrivalPath";
}

export function hasMapPosition(value: MapOrigin | null | undefined): value is Location {
  return Boolean(value?.zone && typeof value.x === "number" && value.x >= 0 && value.x <= 100 &&
    typeof value.y === "number" && value.y >= 0 && value.y <= 100);
}

export function isStartPosition(value: unknown): value is StartPosition {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const point = value as MapOrigin;
  return hasMapPosition(point) && Number.isSafeInteger(point.zone) && point.zone > 0;
}

/** Old indoor steps could use an outdoor map pin as a placeholder. */
function legacyInterior(step: GuideStep) {
  return step.kind === "dungeon" || step.detail?.startsWith("Inside ");
}

export function sameMapPosition(a: Location, b: Location) {
  return a.zone === b.zone && a.x === b.x && a.y === b.y && a.z === b.z;
}

export function stepEnd(step: GuideStep | undefined): Location | undefined {
  if (!step) return;
  return step.journeyDestination ?? step.arrival ??
    (step.kind === "fly" || step.kind === "transport" || legacyInterior(step) || !hasMapPosition(step) ? undefined : step);
}

export function mapLegs(steps: GuideStep[], origin?: MapOrigin) {
  const legs: MapLeg[] = [];
  let previous = origin;
  for (const [stepIndex, step] of steps.entries()) {
    const transit = step.kind === "fly" || step.kind === "transport";
    const add = (from: MapOrigin | undefined, to: MapOrigin | undefined, walking: boolean, pathField: MapLeg["pathField"]) => {
      if (!hasMapPosition(from) || !hasMapPosition(to)) return;
      if (sameMapPosition(from, to)) return;
      legs.push({ from, to, walking, stepIndex, pathField });
    };
    // Older guides record walk time and transit endpoints, but may only have
    // consecutive pins for other actions. Those links represent step order.
    if (!step.manualTransfer && (step.walkFrom || (step.kind !== "hearth" && !legacyInterior(step)))) {
      const landing = legs.at(-1);
      if (landing?.pathField === "arrivalPath" && landing.stepIndex === stepIndex - 1 &&
        hasMapPosition(step) && sameMapPosition(landing.to, step) &&
        (!step.walkFrom || sameMapPosition(landing.from, step.walkFrom))) {
        landing.followingStepIndex = stepIndex;
      } else {
        add(step.walkFrom ?? previous, step, Boolean(step.walkFrom || step.travelMinutes || step.kind === "travel" || transit), "walkPath");
      }
    }
    if (!step.manualTransfer && step.journeyDestination) {
      add(step.arrival ?? (step.kind === "hearth" ? step : undefined), step.journeyDestination, true, "arrivalPath");
    }
    previous = stepEnd(step);
  }
  return legs;
}
