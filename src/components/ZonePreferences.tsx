import { useMemo, useState, type KeyboardEvent } from "react";
import { Ban, Castle, MousePointerClick, Star } from "lucide-react";
import type { Dataset, PlanPreferences, Zone } from "../core/types";
import { atlasPoint, mapUrl, regionOf, shapePath } from "./atlas";
import { preferenceContinents, PreferenceContinent, useMapPreview } from "./PreferenceMap";
import { Button, SearchInput } from "./ui";

interface ZonePreferencesProps {
  dataset: Dataset;
  value: PlanPreferences;
  onChange: (value: PlanPreferences) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

const labels = { neutral: "Neutral", preferred: "Preferred", excluded: "Excluded" };

function moveMapFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const controls = Array.from(event.currentTarget.querySelectorAll<SVGGElement | HTMLButtonElement>("[data-zone-id]"));
  const index = controls.findIndex(control => control === event.target);
  const delta = event.key === "ArrowRight" ? 1 : -1;
  controls[(index + delta + controls.length) % controls.length]?.focus();
}

export function ZonePreferences({ dataset, value, onChange, query, onQueryChange }: ZonePreferencesProps) {
  const { preview, previewEvents } = useMapPreview<Zone>();
  const [mapFocus, setMapFocus] = useState<number>();
  const zones = useMemo(() => dataset.zones.filter(z => z.quests > 0)
    .sort((a, b) => a.levelMin - b.levelMin || a.name.localeCompare(b.name)), [dataset]);
  const search = query.trim().toLowerCase();
  const matches = zones.filter(zone => zone.name.toLowerCase().includes(search));

  // Keep the entire atlas visible when the list is filtered. Paint capitals last
  // so their markers stay clickable within the surrounding zones.
  const panels = useMemo(() => preferenceContinents(dataset).map(({ panel, left }) => {
    const regions = zones.flatMap(zone => {
      const map = zone.map;
      if (map?.parent !== panel.id) return [];
      const marker = regionOf(zone.id) !== zone.id || !map.shape?.length ? atlasPoint(map, panel) : null;
      return [{ zone, marker, path: map.shape && shapePath(map.shape) }];
    }).sort((a, b) => Number(!!a.marker) - Number(!!b.marker));
    return { panel, regions, left };
  }), [dataset, zones]);
  const island = zones.find(zone => zone.id === 16593);
  const mapTabStop = mapFocus ?? panels[0]?.regions[0]?.zone.id ?? island?.id;

  function zoneState(zone: Zone) {
    return value.preferredZones.includes(zone.id) ? "preferred" : value.excludedZones.includes(zone.id) ? "excluded" : "neutral";
  }

  function cycleZone(zone: Zone) {
    const state = zoneState(zone);
    const preferredZones = value.preferredZones.filter(id => id !== zone.id);
    const excludedZones = value.excludedZones.filter(id => id !== zone.id);
    if (state === "neutral") preferredZones.push(zone.id);
    else if (state === "preferred") excludedZones.push(zone.id);
    onChange({ ...value, preferredZones, excludedZones });
  }

  function control(zone: Zone, className: string) {
    const state = zoneState(zone);
    return {
      ...previewEvents(zone),
      onClick: () => cycleZone(zone),
      "data-zone-id": zone.id,
      "aria-label": `${zone.name}, level ${zone.levelMin}–${zone.levelMax}, ${labels[state]}`,
      className: `${className} ${state}${preview === zone ? " preview" : ""}`,
    };
  }

  return (
    <div id="prefs-panel-zones" role="tabpanel" aria-labelledby="prefs-tab-zones" className="tab-panel preference-tab-panel">
      <div className="zone-browser">
        <SearchInput value={query} onChange={onQueryChange} placeholder="Find a zone…" />
        <div className="zone-legend">
          <span><i className="legend-dot neutral" /> Neutral</span>
          <span><Star size={13} /> Preferred</span>
          <span><Ban size={13} /> Excluded</span>
          <Button size="sm" variant="ghost" aria-label="Clear zone choices"
            disabled={!value.preferredZones.length && !value.excludedZones.length}
            onClick={() => onChange({ ...value, preferredZones: [], excludedZones: [] })}>Clear</Button>
        </div>
        <div className="zone-grid preference-scroll">
          {matches.map(zone => (
            <button key={zone.id} type="button" {...control(zone, "zone-choice")}
              title={`${zone.name} · level ${zone.levelMin}–${zone.levelMax} · ${zone.quests} quests`}>
              <span className="zone-choice-name">{zone.name}</span>
              <span className="zone-choice-meta">{zone.levelMin}–{zone.levelMax}</span>
              {zoneState(zone) === "preferred" && <Star size={13} className="zone-state-icon" />}
              {zoneState(zone) === "excluded" && <Ban size={13} className="zone-state-icon" />}
            </button>
          ))}
          {!matches.length && <p className="muted small">No zone matches that search.</p>}
        </div>
        <div className="zone-atlas" role="group" aria-label="Zone map">
          <div className="zone-artwork" role="toolbar" aria-label="Browse zones with the left and right arrow keys"
            onKeyDown={moveMapFocus} onFocus={event => setMapFocus(Number(event.target.dataset.zoneId))}>
            {panels.map(({ panel, regions, left }) => (
              <PreferenceContinent key={panel.id} panel={panel} left={left}>
                {regions.map(({ zone, marker, path }) => (
                  <g key={zone.id} {...control(zone, "zone-region")} role="button" tabIndex={zone.id === mapTabStop ? 0 : -1}
                    onKeyDown={event => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (!event.repeat) cycleZone(zone);
                      }
                    }}>
                    {path && <path className="zone-outline" d={path} />}
                    {marker && <g transform={`translate(${marker[0]} ${marker[1]})`}>
                      <circle className="zone-capital" r={13} />
                      <Castle x={-8} y={-8} size={16} pointerEvents="none" />
                    </g>}
                  </g>
                ))}
              </PreferenceContinent>
            ))}
            {island?.map && (
              <button type="button" {...control(island, "zone-island")} tabIndex={island.id === mapTabStop ? 0 : -1}>
                <img src={mapUrl(island.map.file)} alt="" />
                <span>{island.name}</span>
              </button>
            )}
          </div>
          <div className="zone-map-status">
            {preview ? (
              <>
                <strong>{preview.name}</strong>
                <span>Level {preview.levelMin}–{preview.levelMax}</span>
                <span className={zoneState(preview)}>{labels[zoneState(preview)]}</span>
              </>
            ) : (
              <><MousePointerClick size={15} /> Click a zone to change its preference.</>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
