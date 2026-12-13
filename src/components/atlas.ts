import type { Bounds, ZoneMap } from "../core/types";

const CITY_REGIONS: Record<number, number> = {
  1519: 12,
  1537: 1,
  1657: 141,
  1637: 14,
  1638: 215,
  1497: 85,
};

export function regionOf(zoneId: number | null | undefined): number {
  if (!zoneId) return 0;
  return CITY_REGIONS[zoneId] ?? zoneId;
}

export function mapUrl(file: string): string {
  return `${import.meta.env.BASE_URL}data/forever/maps/${file}`;
}

export function shapePath(shape: [number, number][][]): string {
  return shape.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`).join(" ");
}

/** Anchor a marker on the outline, or project the map center for zones without one. */
export function atlasPoint(map: ZoneMap, panel: { bounds: Bounds; width: number; height: number }): [number, number] {
  const ring = map.shape?.[0];
  if (ring?.length) {
    return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  }
  const cx = (map.bounds.minX + map.bounds.maxX) / 2;
  const cy = (map.bounds.minY + map.bounds.maxY) / 2;
  return [
    ((panel.bounds.maxY - cy) / (panel.bounds.maxY - panel.bounds.minY)) * panel.width,
    ((panel.bounds.maxX - cx) / (panel.bounds.maxX - panel.bounds.minX)) * panel.height,
  ];
}
