import { useState, type PointerEvent, type ReactNode } from "react";
import type { Dataset } from "../core/types";
import { mapUrl } from "./atlas";

// Crop the ocean at the sides of the two 1002 × 668 textures. All geometry
// stays in native map coordinates, including the planner's entrance points.
export function preferenceContinents(dataset: Dataset) {
  return [{ id: 1414, left: 344 }, { id: 1415, left: 324 }].flatMap(({ id, left }) => {
    const panel = dataset.meta.continents.find(c => c.id === id);
    return panel ? [{ panel, left }] : [];
  });
}

type ContinentProps = ReturnType<typeof preferenceContinents>[number] & { children: ReactNode };

export function PreferenceContinent({ panel, left, children }: ContinentProps) {
  return (
    <svg role="group" aria-label={panel.name} viewBox={`${left} 0 352 ${panel.height}`}>
      <image href={mapUrl(panel.file)} width={panel.width} height={panel.height} />
      <rect width={panel.width} height={panel.height} fill="#080e20" opacity={0.18} />
      {children}
    </svg>
  );
}

export function useMapPreview<T>() {
  const [preview, setPreview] = useState<T | null>(null);

  function previewEvents(item: T) {
    const leave = () => setPreview(current => current === item ? null : current);
    return {
      onPointerEnter: () => setPreview(item),
      onPointerLeave: (event: PointerEvent) => { if (event.pointerType !== "touch") leave(); },
      onFocus: () => setPreview(item),
      onBlur: leave,
    };
  }

  return { preview, previewEvents };
}
