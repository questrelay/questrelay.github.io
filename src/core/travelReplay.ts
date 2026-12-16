import { CLASS_TRAVEL_SPELLS } from "./classTravel";
import { characterDepartureSpell, characterMountBonus, terrainGroundTravel, worldDistance } from "./data";
import { hasMapPosition, stepEnd, type MapLeg } from "./mapWalks";
import { terrainMapPoint, terrainWorldPoint, type GroundWaypoint } from "./terrain";
import { transitReplay } from "./transitReplay";
import type { Dataset, Guide, Location } from "./types";

interface Segment {
  label: string;
  start: number;
  end: number;
  from?: Location;
  to?: Location;
  transfer?: boolean;
}

export interface ReplayStep {
  segments: Segment[];
  tracks: Location[][];
  seconds: number;
  destination?: Location;
  status: string;
}

/** Only price movement. The guide's cumulative clock also includes combat, loot and quest work. */
export function replayStep(dataset: Dataset, guide: Pick<Guide, "steps" | "character" | "startPosition">,
  index: number, legs: MapLeg[]): ReplayStep {
  const step = guide.steps[index], previous = guide.steps[index - 1];
  const segments: Segment[] = [];
  const tracks: Location[][] = [];
  let seconds = 0;
  let status = step.manualTransfer ? "Transfer route unknown" : "At stop";
  function add(label: string, duration: number, from?: Location, to = from, transfer = false) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    segments.push({ label, start: seconds, end: seconds + duration, from, to, transfer });
    seconds += duration;
  }

  function ground(leg: MapLeg) {
    const { from, to } = leg;
    // A legacy link between regions may stand for a flight, boat or teleport.
    if (!leg.walking && from.zone !== to.zone) {
      status = "Travel route unknown";
      return;
    }
    const action = leg.pathField === "walkPath" ? step : guide.steps[leg.followingStepIndex ?? index];
    const terrain = dataset.terrain;
    const bonus = characterMountBonus(dataset, guide.character);
    const spell = leg.pathField === "walkPath" && step.travelSpell ? characterDepartureSpell(dataset, guide.character) : undefined;
    const yards = terrain?.distance(from, to);
    const travel = terrainGroundTravel({ terrain, groundMountBonus: bonus },
      spell && spell.spellId === step.travelSpell ? { ...from, departureSpell: spell } : from,
      action.walkOnly ? { ...to, walkOnly: true } : to, yards ?? Infinity);
    const mode = travel.usesGroundMount ? "mount" : travel.travelSpell ? "spell" : "foot";
    const path: GroundWaypoint[] | undefined = terrain?.replayPath
      ? terrain.replayPath(from, to, mode) : terrain?.path(from, to)?.map(point => ({ point }));
    if (!path?.length) {
      status = "Ground path unavailable";
      return;
    }
    const ability = travel.travelSpell && CLASS_TRAVEL_SPELLS[travel.travelSpell];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const distance = worldDistance(dataset, a.point, b.point);
      if (distance == null) continue;
      if (b.boosted && !a.boosted) {
        if (ability && spell) {
          if (!spell.active) add("Casting " + ability.name, spell.castMs / 1000, a.point);
        } else add("Mounting up", 3, a.point);
      }
      const speed = b.boosted ? 1 + (ability?.speedBonus ?? bonus) / 100 : b.swimming ? 1 / 1.5 : 1;
      const label = b.boosted ? ability?.name ?? `Riding +${bonus}%` : b.swimming ? "Swimming" : "Running";
      add(label, distance / (7 * speed), a.point, b.point);
      if (b.boosted && !ability && !path[i + 1]?.boosted) add("Dismounting", 1.5, b.point);
    }
  }

  // A shared landing path belongs to the transit card once, even if the next
  // objective also carries its walkFrom and rideApproach for the in-game guide.
  const approach = legs.find(leg => leg.stepIndex === index && leg.pathField === "walkPath");
  const landing = legs.find(leg => leg.stepIndex === index && leg.pathField === "arrivalPath");
  if (approach) ground(approach);
  const elapsed = ((step.time ?? 0) - (previous?.time ?? 0)) * 60;
  if ((step.kind === "fly" || step.kind === "transport") && hasMapPosition(step) && step.arrival) {
    const wait = (step.passengerTiming?.waitMinutes ?? 0) * 60;
    const boarding = step.passengerTiming ? step.passengerTiming.approachMinutes * 60 : approach ? Math.max(18, seconds) : 0;
    const duration = elapsed - boarding - wait - (step.landingWalkMinutes ?? 0) * 60;
    add("Waiting to board", wait, step);
    const track = transitReplay(dataset, guide.character, step);
    if (track) {
      for (const { label, seconds, from, to } of track) {
        add(label, seconds, from, to);
        if (from === to) continue;
        const line = tracks.at(-1);
        if (line?.at(-1) === from) line.push(to);
        else tracks.push([from, to]);
      }
    } else {
      add(step.kind === "fly" ? "Flight · estimated" : "Transport · estimated", duration, step, step.arrival);
      if (!(duration > 0)) status = "Transit time unknown";
    }
  } else if (step.kind === "hearth" && !step.walkFrom && hasMapPosition(step)) {
    const start = previous ? stepEnd(previous) : guide.startPosition ?? guide.character;
    add("Using hearthstone", elapsed > 0 ? elapsed : 30, hasMapPosition(start) ? start : undefined, step, true);
  }
  if (landing) ground(landing);
  return { seconds, segments, tracks, destination: stepEnd(step), status };
}

/** Interpolate in yards across map boundaries. A sea crossing has no common map. */
export function sampleReplay(dataset: Dataset, route: ReplayStep, seconds: number) {
  const { segments } = route;
  let lo = 0, hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (segments[mid].end <= seconds) lo = mid + 1;
    else hi = mid;
  }
  const segment = segments[lo];
  if (!segment) return { position: route.destination, label: route.status };
  const { label, start, end, from, to } = segment;
  if (!from || !to || segment.transfer || from === to || seconds <= start) return { position: from, label };
  const fraction = (seconds - start) / (end - start);
  const a = dataset.zoneById.get(from.zone), b = dataset.zoneById.get(to.zone);
  const p = terrainWorldPoint(a, from), q = terrainWorldPoint(b, to);
  if (!p || !q || p.map !== q.map) return { position: undefined, label };
  const world = { map: p.map, north: p.north + (q.north - p.north) * fraction, west: p.west + (q.west - p.west) * fraction };
  const position = terrainMapPoint(a, world);
  return { position: hasMapPosition(position) ? position : terrainMapPoint(b, world), label };
}
