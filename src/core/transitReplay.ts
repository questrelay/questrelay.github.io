import { worldDistance } from "./data";
import { hasMapPosition } from "./mapWalks";
import { terrainMapPoint } from "./terrain";
import type { CharacterProfile, Dataset, FlightPoint, GuideStep, Location } from "./types";

interface Hop { from: FlightPoint; to: FlightPoint; seconds: number; dwell?: number }
type Movement = { from: Location; to: Location; seconds: number; label: string };

function station(data: Dataset, pin: Location, destinationId?: number) {
  // Some retired taxi nodes share a pin with an active station (Southshore).
  const matches = data.flightByZone.get(pin.zone)?.filter(p => p.x === pin.x && p.y === pin.y &&
    (destinationId != null ? p.id === destinationId : data.flightEdges.has(p.id) || data.flightTransports.has(p.id)));
  return matches?.length === 1 ? matches[0] : undefined;
}

function flights(data: Dataset, character: CharacterProfile, step: GuideStep, from: FlightPoint, to: FlightPoint) {
  if (step.fareCeilingCopper != null) return;
  // Saved guides record the intermediate stops of a through ticket by their
  // short names. Require a unique outgoing link at every one of those stops.
  const via = step.detail?.match(/ via ([^·]+) · about /)?.[1].split(", ") ?? [];
  const hops: Hop[] = [];
  let current = from;
  for (const name of [...via, undefined]) {
    const candidates = data.flightEdges.get(current.id)?.filter(edge => name === undefined ? edge.to === to.id :
      data.flightById.get(edge.to)?.name.split(",")[0].trim() === name);
    if (candidates?.length !== 1) return;
    const edge = candidates[0], target = data.flightById.get(edge.to);
    if (!target || !edge.rideMinutes) return;
    hops.push({ from: current, to: target, seconds: edge.rideMinutes * 60 });
    current = target;
  }
  const key = [from.id, ...hops.map(hop => hop.to.id)].join("/");
  const total = hops.reduce((n, hop) => n + hop.seconds, 0);
  const measured = data.taxiRideSeconds?.[key] ?? total;
  const faster = character.source === "addon" && (character.frequentFlierRank ?? character.taxiMenu?.flierRank) === 1;
  for (const hop of hops) hop.seconds *= measured / total / (faster ? 1.2 : 1);
  return hops;
}

function sailings(data: Dataset, step: GuideStep, from: FlightPoint, to: FlightPoint) {
  const hops: Hop[] = [];
  const service = step.passengerTiming?.service;
  let current = from;
  do {
    const edge = data.flightTransports.get(current.id)?.find(e => e.kind !== "walk" &&
      (service ? e.timetable?.route === service : e.to === to.id));
    if (!edge || edge.kind === "walk" || hops.some(hop => hop.from.id === current.id)) return;
    const next = data.flightById.get(edge.to);
    if (!next) return;
    hops.push({ from: current, to: next, seconds: edge.minutes * 60, dwell: hops.length ? edge.timetable?.dwellSeconds : 0 });
    current = next;
  } while (current.id !== to.id);
  return hops;
}

/** Return a full, verified itinerary or allow the guide to display a timed estimate. */
export function transitReplay(data: Dataset, character: CharacterProfile, step: GuideStep): Movement[] | undefined {
  if (!hasMapPosition(step) || !step.arrival) return;
  const start = station(data, step), finish = station(data, step.arrival, step.flightTo);
  if (!start || !finish) return;
  const direct = data.flightTransports.get(start.id)?.find(edge => edge.to === finish.id);
  if (direct && (direct.kind === "portal" || direct.kind === "tram" || direct.kind === "lift")) {
    // Only the lift's two landings are in the outdoor world. A portal or
    // instance transfer stays at the entrance until the destination loads.
    const label = { portal: "Using portal", tram: "Deeprun Tram", lift: "Taking lift" }[direct.kind];
    return [{ from: start, to: direct.kind === "lift" ? finish : start, label, seconds: direct.minutes * 60 }];
  }
  if (!data.transitTracks) return;
  const taxi = start.id > 0 && finish.id > 0;
  const hops = taxi ? flights(data, character, step, start, finish) : sailings(data, step, start, finish);
  if (!hops) return;
  const result: Movement[] = [];
  for (const hop of hops) {
    const { from, to, seconds } = hop;
    const track = data.transitTracks[from.id + "/" + to.id];
    if (!track?.length) return;
    const length = track.reduce((sum, p) => sum + p[3], 0);
    if (!length) return;
    const origin = data.zoneById.get(from.zone), destination = data.zoneById.get(to.zone);
    if (hop.dwell) result.push({ from, to: from, seconds: hop.dwell, label: "At intermediate stop" });
    let previous: Location | undefined;
    for (const [map, north, west, yards] of track) {
      const world = { map, north, west };
      const a = terrainMapPoint(origin, world);
      const point = hasMapPosition(a) ? a : terrainMapPoint(destination, world) ?? a;
      if (!point) return;
      if (!previous && (worldDistance(data, from, point) ?? Infinity) > 75) return;
      // A zero length at a map change means the client loads a new continent.
      if (previous && yards) result.push({ from: previous, to: point, seconds: seconds * yards / length,
        label: taxi ? "Flight · estimated" : "Transport · estimated" });
      previous = point;
    }
    if (!previous || (worldDistance(data, previous, to) ?? Infinity) > 75) return;
  }
  return result;
}
