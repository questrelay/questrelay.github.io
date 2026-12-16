import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { hasMapPosition } from "../core/mapWalks";
import { sampleReplay, type ReplayStep } from "../core/travelReplay";
import type { Dataset, Location } from "../core/types";
import { projectPoint, projectWalk } from "./mapWalks";

// Only the marker and readout subscribe to animation frames. The SVG artwork,
// route pins and step list need to update only on a zone or step change.
interface Frame {
  position: ReturnType<typeof sampleReplay>["position"];
  label: string;
  elapsed: number;
  duration: number;
}
const ReplayFrame = createContext<Frame | undefined>(undefined);
const ReplayTracks = createContext<Location[][] | undefined>(undefined);
export const ReplayZone = createContext<number | "atlas" | undefined>(undefined);

export function PlaybackClock({ dataset, route, speed, onAdvance, children }: {
  dataset: Dataset;
  route?: ReplayStep;
  speed: number;
  onAdvance: () => void;
  children: ReactNode;
}) {
  const [cursor, setCursor] = useState<{ route: ReplayStep; seconds: number }>();
  const seconds = cursor && cursor.route === route ? cursor.seconds : 0;
  const resumeTime = useEffectEvent(() => seconds);
  const advance = useEffectEvent(onAdvance);
  useEffect(() => {
    if (!route || !speed) return;
    let last = performance.now(), elapsed = resumeTime(), request: number;
    const tick = (now: number) => {
      elapsed += Math.max(0, now - last) * speed / 1000;
      last = now;
      // Keep a brief stop at the action, even on a route with no movement.
      if (elapsed >= route.seconds + Math.max(0.9, speed * 0.14)) {
        advance();
        return;
      }
      setCursor({ route, seconds: elapsed });
      request = requestAnimationFrame(tick);
    };
    const visibility = () => { last = performance.now(); };
    document.addEventListener("visibilitychange", visibility);
    request = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [route, speed]);

  const frame = route && { ...sampleReplay(dataset, route, seconds),
    elapsed: Math.min(seconds, route.seconds), duration: route.seconds };
  const zone = frame?.position && (hasMapPosition(frame.position) ? frame.position.zone : "atlas");
  return (
    <ReplayZone value={zone}>
      <ReplayTracks value={route?.tracks}>
        <ReplayFrame value={frame}>{children}</ReplayFrame>
      </ReplayTracks>
    </ReplayZone>
  );
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function TravelReadout() {
  const frame = useContext(ReplayFrame);
  if (!frame) return null;
  return (
    <div className="replay-travel">
      <span>{frame.label}</span>
      {frame.duration > 0 && <>
        <progress aria-label="Step travel" max={frame.duration} value={frame.elapsed} />
        <span>{clock(frame.elapsed)} / {clock(frame.duration)}</span>
      </>}
    </div>
  );
}

export function ReplayTrack({ dataset, surface, zone }: {
  dataset: Dataset;
  surface: Parameters<typeof projectPoint>[2];
  zone?: number;
}) {
  const tracks = useContext(ReplayTracks);
  return tracks?.flatMap(line => projectWalk(line, dataset, surface, zone)).map((points, index) => (
    <polyline key={index} className="replay-track" points={points} fill="none" stroke="#5cffe4"
      strokeWidth="2.5" strokeDasharray="6 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
  ));
}

export function ReplayMarker({ dataset, surfaces, zone, scale, reveal }: {
  dataset: Dataset;
  surfaces: (Parameters<typeof projectPoint>[2] & { offset?: number })[];
  zone?: number;
  scale: number;
  reveal: (x: number, y: number) => void;
}) {
  const frame = useContext(ReplayFrame);
  const point = frame?.position;
  const surface = point && surfaces.find(s => s.bounds.map === dataset.zoneById.get(point.zone)?.map?.bounds.map);
  const xy = point && surface && projectPoint(point, dataset, surface, zone);
  const x = xy && xy[0] + (surface?.offset ?? 0), y = xy?.[1];
  useEffect(() => {
    if (x != null && y != null) reveal(x, y);
  }, [x, y, reveal]);
  if (x == null || y == null) return null;
  return (
    <g className="replay-marker" pointerEvents="none" transform={`translate(${x}, ${y}) scale(${scale})`}>
      <circle r="9" fill="#052c33" stroke="#fff" strokeWidth="1.5" />
      <circle r="6" fill="#46f5d0" />
      <circle r="2.5" fill="#073a42" />
      <title>{frame?.label}</title>
    </g>
  );
}
