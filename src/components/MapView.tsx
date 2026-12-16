import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { CharacterProfile, Dataset, GuideStep, Zone } from "../core/types";
import { atlasPoint, mapUrl, regionOf, shapePath } from "./atlas";
import { activeWalkingLeg, hasMapPosition, mapLegs, nearbyWalkingPaths, projectPoint, projectWalk, type MapOrigin } from "./mapWalks";
import { atlasZoomLimit, MAP_ZOOM_STEP, panMapViewport, zoneZoomLimit, zoomMapViewport, type MapViewport } from "../core/mapViewport";
import { useApp } from "../state";
import { MapTerrainOverlay } from "./MapTerrainOverlay";
import { ReplayMarker, ReplayTrack, ReplayZone } from "./MapPlayback";
import { Segmented } from "./ui";
import { Map as MapIcon, Minus, Plus, RotateCcw } from "lucide-react";

/**
 * Wheel/drag navigation for an SVG map, in the same spirit as the WoW world map:
 * the cursor is the zoom focus, and dragging pans while zoomed in.
 */
function useMapViewport(baseW: number, baseH: number, limitAt: (fittedWidth: number, x: number, y: number) => number) {
  const [view, setView] = useState<MapViewport>({ x: 0, y: 0, w: baseW, h: baseH });
  const [dragging, setDragging] = useState(false);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const [fittedWidth, setFittedWidth] = useState(0);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    rectW: number;
    rectH: number;
    view: MapViewport;
    moved: boolean;
  } | null>(null);
  const dragged = useRef(false);

  useLayoutEffect(() => {
    if (!svg) return;
    let previousWidth = 0;
    const measure = () => {
      const width = svg.getBoundingClientRect().width;
      if (!width || width === previousWidth) return;
      previousWidth = width;
      setFittedWidth(width);
      setView(current => {
        const scale = baseW / current.w;
        const limit = limitAt(width, current.x + current.w / 2, current.y + current.h / 2);
        return scale > limit ? zoomMapViewport(current, baseW, baseH, limit / scale, 0.5, 0.5, limit) : current;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [svg, baseW, baseH, limitAt]);

  const reset = useCallback(() => setView({ x: 0, y: 0, w: baseW, h: baseH }), [baseW, baseH]);
  const reveal = useCallback((x: number, y: number) => {
    setView(current => {
      if (x >= current.x && x <= current.x + current.w && y >= current.y && y <= current.y + current.h) return current;
      return {
        ...current,
        x: Math.max(0, Math.min(baseW - current.w, x - current.w / 2)),
        y: Math.max(0, Math.min(baseH - current.h, y - current.h / 2)),
      };
    });
  }, [baseW, baseH]);

  const zoomAt = useCallback(
    (factor: number, px = 0.5, py = 0.5) => {
      setView(current => {
        const limit = limitAt(fittedWidth, current.x + px * current.w, current.y + py * current.h);
        return zoomMapViewport(current, baseW, baseH, factor, px, py, limit);
      });
    },
    [baseW, baseH, fittedWidth, limitAt],
  );

  useEffect(() => {
    reset();
  }, [reset]);

  useEffect(() => {
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Wheel events use pixels, lines or pages. Keep fractional trackpad movement.
      const unitsPerNotch = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 100
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 1;
      const ticks = -event.deltaY / unitsPerNotch;
      zoomAt(
        MAP_ZOOM_STEP ** ticks,
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
      );
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [svg, zoomAt]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // A native image or text drag cancels the pointer stream mid-pan.
    event.preventDefault();
    dragged.current = false;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      rectW: rect.width,
      rectH: rect.height,
      view,
      moved: false,
    };
    setDragging(true);
    // Capture on the hit shape so a stationary click still selects its zone.
    if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dx) + Math.abs(dy) > 3) current.moved = true;
    if (!current.moved) return;
    setView(panMapViewport(current.view, baseW, baseH, dx, dy, current.rectW, current.rectH));
  };

  const finishPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    // The browser releases pointer capture after pointerup or pointercancel.
    dragged.current = current.moved;
  };

  const onDoubleClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    zoomAt(
      event.shiftKey ? 1 / 1.8 : 1.8,
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
    );
  };

  /** A drag must not also select the zone underneath the pointer. */
  const consumeClick = () => dragged.current;

  const zoom = baseW / view.w;
  return {
    view,
    svgRef: setSvg,
    fittedWidth,
    zoom,
    // Keep the SVG's hit area exactly on the artwork. Wheel zoom and drag
    // can then use its bounding rectangle even in a tall or wide map panel.
    canvasStyle: { width: `min(100cqw, ${100 * baseW / baseH}cqh)` },
    dragging,
    zoomed: zoom > 1,
    atMaxZoom: zoom >= limitAt(fittedWidth, view.x + view.w / 2, view.y + view.h / 2) * (1 - 1e-9),
    percent: Math.round(zoom * 100),
    /** Inverse zoom, used to keep pins and route lines screen-sized. */
    markerScale: view.w / baseW,
    pixelScale: view.w / (fittedWidth || baseW),
    onPointerDown,
    onPointerMove,
    finishPointer,
    onDoubleClick,
    consumeClick,
    zoomIn: () => zoomAt(MAP_ZOOM_STEP),
    zoomOut: () => zoomAt(1 / MAP_ZOOM_STEP),
    reset,
    reveal,
  };
}

function MapZoomControls({
  percent,
  zoomed,
  atMaxZoom,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  percent: number;
  zoomed: boolean;
  atMaxZoom: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  return (
    <div className="map-zoom" role="group" aria-label="Map zoom">
      <button type="button" className="map-zoom-btn" onClick={onZoomOut} disabled={!zoomed} aria-label="Zoom out" title="Zoom out">
        <Minus size={14} />
      </button>
      <span className="map-zoom-level">{percent}%</span>
      <button type="button" className="map-zoom-btn" onClick={onZoomIn} disabled={atMaxZoom} aria-label="Zoom in" title="Zoom in">
        <Plus size={14} />
      </button>
      <button
        type="button"
        className="map-zoom-btn"
        onClick={onReset}
        disabled={!zoomed}
        aria-label="Reset zoom"
        title="Reset zoom"
      >
        <RotateCcw size={13} />
      </button>
    </div>
  );
}

/** Route colour by level: green while leveling starts, red near 60. */
function levelColor(level: number): string {
  const t = Math.max(0, Math.min(1, (level - 1) / 59));
  return `hsl(${Math.round(120 - t * 120)}, 72%, 56%)`;
}

const KIND_COLORS: Record<string, string> = {
  accept: "#f0cf7a",
  turnin: "#f0cf7a",
  kill: "#e06a5a",
  collect: "#5fd97a",
  use: "#b48cff",
  talk: "#5fd97a",
  explore: "#8fb9ff",
  travel: "#8fb9ff",
  fly: "#8fb9ff",
  transport: "#8fb9ff",
  hearth: "#ff9f43",
  dungeon: "#b48cff",
  note: "#9aa4b2",
  train: "#8fb9ff",
  profession: "#5fd97a",
  reputation: "#f0cf7a",
};

function kindColor(kind: string | undefined): string {
  return (kind && KIND_COLORS[kind]) || "#8fb9ff";
}

interface ZonePoint {
  zone: Zone;
  x: number;
  y: number;
  panel: number;
}

function useWalkingRoute(dataset: Dataset | null, steps: GuideStep[], activeIndex: number, origin?: MapOrigin) {
  const legs = useMemo(() => mapLegs(steps, origin), [steps, origin]);
  const paths = useMemo(() => nearbyWalkingPaths(legs, activeIndex, dataset?.terrain), [legs, activeIndex, dataset?.terrain]);
  const unavailable = [...paths].some(([leg, path]) => activeWalkingLeg(leg, activeIndex) && !path?.length);
  return { legs, paths, unavailable };
}

function WalkingOverlay({ dataset, paths, activeIndex, surface, zoneId, scale }: {
  dataset: Dataset;
  paths: ReturnType<typeof nearbyWalkingPaths>;
  activeIndex: number;
  surface: Parameters<typeof projectWalk>[2];
  zoneId?: number;
  scale: number;
}) {
  const lines = useMemo(() => [...paths].flatMap(([leg, path]) => {
    if (!path) return [];
    return projectWalk(path, dataset, surface, zoneId).map(points => ({ points, active: activeWalkingLeg(leg, activeIndex) }));
  }).sort((a, b) => Number(a.active) - Number(b.active)), [dataset, paths, activeIndex, surface, zoneId]);
  return lines.map(({ points, active }, index) => (
    <polyline key={index} points={points} fill="none" stroke="#ffe9a6"
      strokeWidth={(active ? 4.5 : 2.5) * scale} opacity={active ? 1 : 0.7} strokeLinejoin="round"
      strokeLinecap="round" pointerEvents="none" className="walking-path">
      <title>{active ? "Selected ground path" : "Nearby ground path"}</title>
    </polyline>
  ));
}

/** Number each region on first entry, but connect consecutive visits in itinerary order. */
export function atlasRoute(
  steps: readonly Pick<GuideStep, "zone" | "level" | "manualTransfer" | "walkFrom" | "arrival" | "journeyDestination">[],
  panelFor: (region: number) => number | undefined,
  origin?: MapOrigin,
) {
  const pins = new Map<number, { number: number; level?: number }>();
  const connections: { from: number; to: number; level?: number }[] = [];
  const drawn = new Set<string>();
  let previous: number | undefined;
  const visit = (zone: number, level?: number) => {
    const region = regionOf(zone);
    const panel = panelFor(region);
    if (panel == null) {
      previous = undefined;
      return;
    }
    if (previous === region) return;
    if (!pins.has(region)) pins.set(region, { number: pins.size + 1, level });
    if (previous != null && panelFor(previous) === panel) {
      // A return along the same undirected SVG line adds no new geometry.
      const key = `${Math.min(previous, region)}-${Math.max(previous, region)}`;
      if (!drawn.has(key)) {
        drawn.add(key);
        connections.push({ from: previous, to: region, level });
      }
    }
    previous = region;
  };
  const firstZone = steps[0]?.walkFrom?.zone ?? origin?.zone ?? steps[0]?.zone;
  if (steps.length && firstZone) visit(firstZone, steps[0].level);
  for (const step of steps) {
    if (step.manualTransfer) previous = undefined;
    visit(step.zone, step.level);
    if (step.arrival) visit(step.arrival.zone, step.level);
    if (step.journeyDestination) visit(step.journeyDestination.zone, step.level);
  }
  const startRegion = regionOf(firstZone);
  return { pins, connections, start: panelFor(startRegion) != null ? startRegion : undefined, finish: previous };
}

export function AtlasMap({
  steps,
  activeStepId,
  profile,
  origin,
  height = 370,
  fill = false,
  onZoneSelect,
}: {
  steps: GuideStep[];
  activeStepId?: string | null;
  profile?: CharacterProfile | null;
  origin?: MapOrigin;
  height?: number;
  fill?: boolean;
  onZoneSelect?: (zoneId: number) => void;
}) {
  const { dataset } = useApp();
  const [hover, setHover] = useState<number | null>(null);

  const panels = useMemo(() => {
    if (!dataset) return [];
    const continents = [1415, 1414].map(id => dataset.meta.continents.find(c => c.id === id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const visited = new Set([profile?.zone, origin?.zone]);
    for (const step of steps) {
      visited.add(step.zone);
      visited.add(step.walkFrom?.zone);
      visited.add(step.arrival?.zone);
      visited.add(step.journeyDestination?.zone);
    }
    const visitedZones = dataset.zones.filter(zone => visited.has(zone.id));
    // Zephras Isle has its own world coordinate system. Give a visited
    // standalone zone its own map instead of projecting it onto a continent.
    const standalone = visitedZones.flatMap(zone => zone.map &&
      !continents.some(panel => panel.bounds.map === zone.map!.bounds.map)
      ? [{ ...zone.map, name: zone.name }] : []);
    const maps = standalone.length ? [...continents.filter(panel =>
      visitedZones.some(zone => zone.map?.parent === panel.id)), ...standalone] : continents;
    let offset = 0;
    return maps.map(map => {
      const panel = { ...map, offset };
      offset += map.width + 20;
      return panel;
    });
  }, [dataset, steps, origin?.zone, profile?.zone]);
  const lastPanel = panels.at(-1);
  const atlasWidth = lastPanel ? lastPanel.offset + lastPanel.width : 1;
  const atlasHeight = Math.max(1, ...panels.map(panel => panel.height));
  const limitAt = useCallback((width: number, x: number, y: number) =>
    atlasZoomLimit(panels, dataset?.zones ?? [], atlasWidth, atlasHeight, width, x, y),
  [panels, dataset, atlasWidth, atlasHeight]);
  const viewport = useMapViewport(atlasWidth, atlasHeight, limitAt);

  const zonePoints = useMemo(() => {
    const out = new Map<number, ZonePoint>();
    if (!dataset) return out;
    for (const zone of dataset.zones) {
      if (!zone.map) continue;
      const panelIndex = panels.findIndex(p => p.id === zone.map?.parent || p.id === zone.map?.id);
      if (panelIndex < 0) continue;
      const panel = panels[panelIndex];
      const [x, y] = atlasPoint(zone.map, panel);
      out.set(zone.id, { zone, x, y, panel: panelIndex });
    }
    return out;
  }, [dataset, panels]);

  const route = useMemo(() => atlasRoute(steps, region => zonePoints.get(region)?.panel, origin), [steps, zonePoints, origin]);
  const current = steps.find((s) => s.id === activeStepId)
    ?? steps.find(s => !["travel", "fly", "transport", "hearth"].includes(s.kind)) ?? steps[0];
  const activeIndex = current ? steps.indexOf(current) : -1;
  const walking = useWalkingRoute(dataset, steps, activeIndex, origin);

  if (!dataset) return null;

  const currentRegion = regionOf(current?.zone);
  const atlasX = (point: ZonePoint) => panels[point.panel].offset + point.x;
  const start = route.start != null ? zonePoints.get(route.start) : undefined;
  const end = route.finish != null ? zonePoints.get(route.finish) : undefined;
  const playerZone = zonePoints.get(profile?.zone ?? 0) ?? zonePoints.get(regionOf(profile?.zone));
  const playerPanel = playerZone && panels[playerZone.panel];
  const playerPosition = playerPanel && hasMapPosition(profile) ? projectPoint(profile, dataset, playerPanel) : undefined;
  const pins = [...route.pins.keys()].filter(id => id !== currentRegion);
  if (route.pins.has(currentRegion)) pins.push(currentRegion);
  const markerScale = viewport.markerScale;

  return (
    <div
      className={`map-shell${fill ? " map-shell-fill" : ""}`}
      style={fill ? undefined : { aspectRatio: `${atlasWidth} / ${atlasHeight}`, minHeight: height }}
    >
      {!route.pins.size && (
        <div className="map-empty">
          <MapIcon size={26} />
          <span>Your route will be drawn here.</span>
        </div>
      )}
      <svg
        ref={viewport.svgRef}
        style={viewport.canvasStyle}
        viewBox={`${viewport.view.x} ${viewport.view.y} ${viewport.view.w} ${viewport.view.h}`}
        className={`world-map${viewport.zoomed ? " zoomed" : ""}${viewport.dragging ? " dragging" : ""}`}
        onPointerDown={viewport.onPointerDown}
        onPointerMove={viewport.onPointerMove}
        onPointerUp={viewport.finishPointer}
        onPointerCancel={viewport.finishPointer}
        onDoubleClick={viewport.onDoubleClick}
        role="img"
        aria-label="Route map of Azeroth"
        onClick={event => {
          if (viewport.consumeClick() || !(event.target instanceof Element)) return;
          const id = event.target.closest("[data-zone-id]")?.getAttribute("data-zone-id");
          if (id) onZoneSelect?.(Number(id));
        }}
      >
        {panels.map((panel) => (
          <g key={panel.id} transform={`translate(${panel.offset}, 0)`}>
            <image href={mapUrl(panel.file)} x={0} y={0} width={panel.width} height={panel.height} preserveAspectRatio="xMidYMid slice" />
            <MapTerrainOverlay surface={panel} view={viewport.view} zoom={viewport.zoom} offsetX={panel.offset} screenWidth={viewport.fittedWidth} />
            <rect x={0} y={0} width={panel.width} height={panel.height} fill="#0a0e18" opacity={0.25} />
            {dataset.zones
              .filter((z) => z.map?.parent === panel.id && z.map.shape)
              .map((zone) => {
                const inRoute = route.pins.has(zone.id);
                const isCurrent = currentRegion === zone.id;
                return (
                  <path
                    key={zone.id}
                    data-zone-id={zone.id}
                    d={shapePath(zone.map!.shape!)}
                    className={`zone-shape${inRoute ? " in-route" : ""}${isCurrent ? " current" : ""}${hover === zone.id ? " hover" : ""}`}
                    vectorEffect="non-scaling-stroke"
                    onMouseEnter={() => setHover(zone.id)}
                    onMouseLeave={() => setHover(null)}
                  >
                    <title>{zone.name}</title>
                  </path>
                );
              })}
          </g>
        ))}
        {route.connections.map(({ from, to, level }) => {
          const previous = zonePoints.get(from)!;
          const point = zonePoints.get(to)!;
          return (
            <line
              key={`${from}-${to}`}
              x1={atlasX(previous)}
              y1={previous.y}
              x2={atlasX(point)}
              y2={point.y}
              stroke={levelColor(level ?? 1)}
              strokeWidth={2 * markerScale}
              strokeDasharray={`${8 * markerScale} ${6 * markerScale}`}
              strokeLinecap="round"
              opacity={0.6}
              pointerEvents="none"
            />
          );
        })}
        {panels.map(panel => (
          <g key={panel.id} transform={`translate(${panel.offset}, 0)`}>
            <WalkingOverlay dataset={dataset} paths={walking.paths} activeIndex={activeIndex} surface={panel} scale={markerScale} />
            <ReplayTrack dataset={dataset} surface={panel} />
          </g>
        ))}
        {pins.map(id => {
          const point = zonePoints.get(id)!;
          const { level, number } = route.pins.get(id)!;
          const active = currentRegion === id;
          return (
            <g key={id} data-zone-id={id} className={`map-pin${active ? " active" : ""}`} transform={`translate(${atlasX(point)}, ${point.y}) scale(${markerScale})`}>
              <circle r={active ? 15 : 11} />
              <text y={4} textAnchor="middle">
                {number}
              </text>
              {level != null && (
                <text y={active ? 30 : 26} textAnchor="middle" className="pin-level">
                  lvl {level}
                </text>
              )}
              <title>{point.zone.name + (level != null ? ` · level ${level}` : "")}</title>
            </g>
          );
        })}
        {start && (
          <g data-zone-id={start.zone.id} transform={`translate(${atlasX(start)}, ${start.y}) scale(${markerScale})`}>
            <circle cx={-11} cy={-10} r={5} className="start-dot" />
            <title>{`Start · ${start.zone.name}`}</title>
          </g>
        )}
        {end && (
          <g data-zone-id={end.zone.id} transform={`translate(${atlasX(end)}, ${end.y}) scale(${markerScale})`}>
            <circle cx={11} cy={-10} r={5} className="end-dot" />
            <title>{`Finish · ${end.zone.name}`}</title>
          </g>
        )}
        {playerZone && playerPanel && (
          <g data-zone-id={profile?.zone} className="you-here"
            transform={`translate(${playerPanel.offset + (playerPosition?.[0] ?? playerZone.x)}, ${playerPosition?.[1] ?? playerZone.y}) scale(${markerScale})`}>
            <g transform={!playerPosition && route.pins.has(playerZone.zone.id) ? "translate(13, 10)" : undefined}>
              <circle r={6} />
              <circle r={11} className="pulse" />
              <title>{playerPosition ? "Last known position" : `Last known zone · ${playerZone.zone.name}`}</title>
            </g>
          </g>
        )}
        <ReplayMarker dataset={dataset} surfaces={panels} scale={viewport.pixelScale} reveal={viewport.reveal} />
      </svg>
      <MapZoomControls
        percent={viewport.percent}
        zoomed={viewport.zoomed}
        atMaxZoom={viewport.atMaxZoom}
        onZoomIn={viewport.zoomIn}
        onZoomOut={viewport.zoomOut}
        onReset={viewport.reset}
      />
      <div className="map-hint">Scroll to zoom · drag to pan</div>
      <div className="map-legend">
        {route.connections.length > 0 && <span><i className="map-key-order" /> Zone visit order</span>}
        {[...walking.paths.values()].some(path => path?.length) && <span><i className="map-key-walk" /> Ground path</span>}
        {walking.unavailable && <span>Ground path unavailable</span>}
        {current?.manualTransfer && <span>Transfer route unknown</span>}
        <span><i className="dot gold" /> Start</span>
        <span><i className="dot blue" /> Finish</span>
        <span><i className="dot green" /> You</span>
      </div>
    </div>
  );
}

export function ZoneMap({ zoneId, steps, activeStepId, profile, origin, fill = false, stepOffset, onStepSelect, followSelection = Boolean(onStepSelect) }: {
  zoneId: number;
  steps: GuideStep[];
  activeStepId?: string | null;
  profile?: CharacterProfile | null;
  origin?: MapOrigin;
  fill?: boolean;
  /** Original zero-based position of the first step shown on this map. */
  stepOffset?: number;
  onStepSelect?: (id: string) => void;
  /** Bring selections from the step list into view, keeping the player's zoom. */
  followSelection?: boolean;
}) {
  const { dataset } = useApp();
  const zone = dataset?.zoneById.get(zoneId);
  const width = zone?.map?.width ?? 1002;
  const height = zone?.map?.height ?? 668;
  const bounds = zone?.map?.bounds;
  const worldWidth = bounds ? bounds.maxY - bounds.minY : 0;
  const limitAt = useCallback((fittedWidth: number) => zoneZoomLimit(worldWidth, fittedWidth), [worldWidth]);
  const viewport = useMapViewport(width, height, limitAt);
  const pins = useMemo(() => steps.flatMap((step, index) => {
    if (step.zone !== zoneId || !hasMapPosition(step)) return [];
    return [{
      step,
      index,
      x: step.x / 100 * width,
      y: step.y / 100 * height,
    }];
  }), [steps, zoneId, width, height]);
  const selectedStep = steps.findIndex(step => step.id === activeStepId);
  const selected = steps[selectedStep];
  const touchesZone = selected && [selected.zone, selected.walkFrom?.zone, selected.arrival?.zone,
    selected.journeyDestination?.zone].includes(zoneId);
  // Browsing another zone should reveal a nearby visit rather than an empty
  // overlay centered many steps away on the currently tracked quest.
  const focusIndex = touchesZone ? selectedStep : pins.reduce((nearest, pin) =>
    Math.abs(pin.index - selectedStep) < Math.abs(nearest - selectedStep) ? pin.index : nearest,
    pins[0]?.index ?? Math.max(0, selectedStep));
  const walking = useWalkingRoute(dataset, steps, focusIndex, origin);
  const orderLines = useMemo(() => walking.legs.filter(leg =>
    leg.from.zone === zoneId && leg.to.zone === zoneId && !walking.paths.has(leg)
  ), [walking.legs, walking.paths, zoneId]);
  useEffect(() => {
    viewport.reset();
  }, [zoneId, viewport.reset]);
  const activeIndex = pins.findIndex(pin => pin.step.id === activeStepId);
  const activeX = pins[activeIndex]?.x;
  const activeY = pins[activeIndex]?.y;
  const interactive = Boolean(onStepSelect);
  useEffect(() => {
    if (followSelection && activeX != null && activeY != null) viewport.reveal(activeX, activeY);
  }, [followSelection, activeStepId, activeX, activeY, viewport.reveal]);
  if (!dataset) return null;
  if (!zone?.map) return <div className="empty small">No map is available for this zone.</div>;
  const you = hasMapPosition(profile) && profile.zone === zoneId
    ? [profile.x / 100 * width, profile.y / 100 * height]
    : null;
  const markerScale = viewport.markerScale;
  const renderPin = (index: number) => {
    const { x, y, step, index: routeIndex } = pins[index];
    const active = index === activeIndex;
    const number = stepOffset == null ? index + 1 : stepOffset + routeIndex + 1;
    const radius = Math.max(active ? 14 : 10, stepOffset == null ? 0 : 3 + String(number).length * 3.5);
    return (
      <g key={step.id} className={`map-pin${active ? " active" : ""}`} data-step-id={interactive ? step.id : undefined}
        transform={`translate(${x}, ${y}) scale(${markerScale})`}
        style={{ ["--pin-color" as string]: kindColor(step.kind), cursor: interactive ? "pointer" : undefined }}>
        <circle r={radius} />
        <text y={3.5} textAnchor="middle">{number}</text>
        <title>{stepOffset == null ? step.title : `Step ${number} · ${step.title}`}</title>
      </g>
    );
  };

  return (
    <div
      className={`map-shell zone-map${fill ? " map-shell-fill" : ""}`}
      style={fill ? undefined : { aspectRatio: `${width} / ${height}` }}
    >
      <svg
        ref={viewport.svgRef}
        style={viewport.canvasStyle}
        viewBox={`${viewport.view.x} ${viewport.view.y} ${viewport.view.w} ${viewport.view.h}`}
        className={`world-map${viewport.zoomed ? " zoomed" : ""}${viewport.dragging ? " dragging" : ""}`}
        onPointerDown={viewport.onPointerDown}
        onPointerMove={viewport.onPointerMove}
        onPointerUp={viewport.finishPointer}
        onPointerCancel={viewport.finishPointer}
        onDoubleClick={viewport.onDoubleClick}
        role="img"
        aria-label={`Map of ${zone.name}`}
        onClick={onStepSelect && (event => {
          if (viewport.consumeClick() || !(event.target instanceof Element)) return;
          const id = event.target.closest("[data-step-id]")?.getAttribute("data-step-id");
          if (id) onStepSelect(id);
        })}
      >
        <image href={mapUrl(zone.map.file)} x={0} y={0} width={width} height={height} />
        {bounds && <MapTerrainOverlay surface={zone.map} view={viewport.view} zoom={viewport.zoom} screenWidth={viewport.fittedWidth} />}
        <rect x={0} y={0} width={width} height={height} fill="#0a0e18" opacity={0.18} />
        {orderLines.map((leg, index) => (
            <line
              key={index}
              x1={leg.from.x / 100 * width}
              y1={leg.from.y / 100 * height}
              x2={leg.to.x / 100 * width}
              y2={leg.to.y / 100 * height}
              stroke="#bfcde1"
              strokeWidth={2 * markerScale}
              strokeDasharray={`${7 * markerScale} ${5 * markerScale}`}
              strokeLinecap="round"
              opacity={0.6}
              pointerEvents="none"
            />
        ))}
        <WalkingOverlay dataset={dataset} paths={walking.paths} activeIndex={focusIndex} surface={zone.map}
          zoneId={zoneId} scale={markerScale} />
        <ReplayTrack dataset={dataset} surface={zone.map} zone={zoneId} />
        {pins.map((_, index) => index !== activeIndex && renderPin(index))}
        {you && (
          <g transform={`translate(${you[0]}, ${you[1]}) scale(${markerScale})`} className="you-here">
            <circle r={9} />
            <circle r={16} className="pulse" />
            <title>Last known position</title>
          </g>
        )}
        {activeIndex >= 0 && renderPin(activeIndex)}
        <ReplayMarker dataset={dataset} surfaces={[zone.map]} zone={zoneId} scale={viewport.pixelScale} reveal={viewport.reveal} />
      </svg>
      <MapZoomControls
        percent={viewport.percent}
        zoomed={viewport.zoomed}
        atMaxZoom={viewport.atMaxZoom}
        onZoomIn={viewport.zoomIn}
        onZoomOut={viewport.zoomOut}
        onReset={viewport.reset}
      />
      <div className="map-hint">Scroll to zoom · drag to pan</div>
      <div className="map-legend">
        {orderLines.length > 0 && <span><i className="map-key-order" /> Step order</span>}
        {[...walking.paths.values()].some(path => path?.length) && <span><i className="map-key-walk" /> Ground path</span>}
        {walking.unavailable && <span>Ground path unavailable</span>}
        {steps[focusIndex]?.manualTransfer && <span>Transfer route unknown</span>}
        <span><i className="dot gold" /> Accept / turn in</span>
        <span><i className="dot red" /> Kill</span>
        <span><i className="dot green" /> Collect</span>
        <span><i className="dot blue" /> Travel</span>
        <span><i className="dot green" /> You</span>
      </div>
    </div>
  );
}

export function GuideMapCard({ steps, activeStepId, profile, origin, title = "Route map", height, fill = false, defaultMode = "atlas", onStepSelect }: {
  steps: GuideStep[]; activeStepId?: string | null; profile?: CharacterProfile | null; origin?: MapOrigin;
  title?: string; height?: number; fill?: boolean; defaultMode?: "atlas" | "zone"; onStepSelect?: (id: string) => void;
}) {
  const { dataset } = useApp();
  const [mode, setMode] = useState<"atlas" | "zone">(defaultMode);
  const following = useContext(ReplayZone);
  const displayMode = following === "atlas" ? "atlas" : mode;
  const zones = useMemo(() => {
    if (!dataset) return [];
    const ids = new Set<number>();
    for (const step of steps) {
      for (const id of [step.zone, step.walkFrom?.zone, step.arrival?.zone, step.journeyDestination?.zone]) {
        if (id) ids.add(id);
      }
    }
    if (origin?.zone) ids.add(origin.zone);
    return [...ids].map((id) => dataset.zoneById.get(id)).filter((z): z is Zone => Boolean(z));
  }, [dataset, steps, origin]);
  const activeZone = steps.find((s) => s.id === activeStepId)?.zone ?? zones[0]?.id ?? 0;
  const [selected, setSelected] = useState<number>(activeZone);
  const zone = selected || activeZone;
  const extraZone = zones.some(z => z.id === zone) ? undefined : dataset?.zoneById.get(zone);
  useLayoutEffect(() => {
    if (typeof following === "number") setSelected(following);
    else if (activeZone) setSelected(activeZone);
  }, [activeStepId, activeZone, following]);

  return (
    <div className="card map-card">
      <div className="card-head map-head">
        <div>
          <span className="eyebrow">Journey</span>
          <h2>{title}</h2>
        </div>
        <div className="map-controls">
          <Segmented
            value={displayMode}
            onChange={(v) => setMode(v)}
            options={[
              { value: "atlas", label: "Atlas" },
              { value: "zone", label: "Zone" },
            ]}
          />
          {displayMode === "zone" && (
            <select className="select compact" value={zone} onChange={(e) => setSelected(Number(e.target.value))} aria-label="Zone">
              {extraZone && <option value={extraZone.id}>{extraZone.name}</option>}
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {displayMode === "atlas" ? (
        <AtlasMap steps={steps} activeStepId={activeStepId} profile={profile} origin={origin} height={height} fill={fill} onZoneSelect={(id) => { setSelected(id); setMode("zone"); }} />
      ) : (
        <ZoneMap key={zone} zoneId={zone} steps={steps} stepOffset={0} activeStepId={activeStepId} onStepSelect={onStepSelect}
          followSelection profile={profile} origin={origin} fill={fill} />
      )}
    </div>
  );
}
