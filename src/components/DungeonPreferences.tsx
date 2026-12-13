import { useLayoutEffect, useMemo, useRef } from "react";
import { Check, MapPin, Star } from "lucide-react";
import { availableDungeons, characterDungeonQuests, located } from "../core/data";
import type { CharacterProfile, Dataset, Dungeon, PlanPreferences } from "../core/types";
import { mapUrl, shapePath } from "./atlas";
import { projectPoint } from "./mapWalks";
import { preferenceContinents, PreferenceContinent, useMapPreview } from "./PreferenceMap";
import { Button, SearchInput } from "./ui";

interface DungeonPreferencesProps {
  dataset: Dataset;
  character: CharacterProfile;
  value: PlanPreferences;
  onChange: (value: PlanPreferences) => void;
  query: string;
  onQueryChange: (query: string) => void;
}

const labels = { off: "Off", selected: "Likely", mandatory: "Required" };
const priority = { off: 0, selected: 1, mandatory: 2 };
type EntrancePin = { dungeon: Dungeon; point: [number, number] };

// A marker is 18 map units wide. Keep overlapping approaches together at
// continent scale, retaining every individual door for the hover preview.
function entranceGroups(dataset: Dataset, dungeons: Dungeon[], panel: Dataset["meta"]["continents"][number]) {
  const groups: EntrancePin[][] = [];
  for (const dungeon of dungeons) {
    if (!located(dungeon.entrance)) continue;
    const point = projectPoint(dungeon.entrance, dataset, panel);
    if (!point) continue;
    const group = groups.find(([pin]) => Math.hypot(pin.point[0] - point[0], pin.point[1] - point[1]) < 18);
    if (group) group.push({ dungeon, point });
    else groups.push([{ dungeon, point }]);
  }
  return groups;
}

export default function DungeonPreferences({ dataset, character, value, onChange, query, onQueryChange }: DungeonPreferencesProps) {
  const { preview: hovered, previewEvents } = useMapPreview<Dungeon | EntrancePin[]>();
  const previewCard = useRef<HTMLButtonElement>(null);
  const dungeons = useMemo(() => availableDungeons(dataset, character)
    .sort((a, b) => a.levelMin - b.levelMin || a.name.localeCompare(b.name)), [character, dataset]);
  const search = query.trim().toLowerCase();
  const matches = dungeons.filter(d => d.name.toLowerCase().includes(search));

  // Use outdoor route coordinates, including city maps. Search only narrows
  // the cards, so chosen runs remain visible across both continents.
  const panels = useMemo(() => preferenceContinents(dataset).map(({ panel, left }) => ({
    panel, left, groups: entranceGroups(dataset, dungeons, panel),
  })), [dataset, dungeons]);

  function stateOf(id: number): keyof typeof labels {
    if (value.mandatoryDungeons?.includes(id)) return "mandatory";
    return value.dungeons.includes(id) ? "selected" : "off";
  }

  function strongest(group: EntrancePin[]) {
    return group.reduce((a, b) => priority[stateOf(a.dungeon.id)] >= priority[stateOf(b.dungeon.id)] ? a : b);
  }

  // Keep the marker fixed during a search, but preview a matching wing when possible.
  const nearby = Array.isArray(hovered) ? hovered.filter(pin => matches.includes(pin.dungeon)) : [];
  const preview = Array.isArray(hovered) ? strongest(nearby.length ? nearby : hovered).dungeon : hovered;

  useLayoutEffect(() => {
    const card = previewCard.current;
    const list = card?.parentElement;
    if (!Array.isArray(hovered) || !card || !list) return;
    // Scrolling the whole page would move the marker away from the pointer.
    const row = card.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [hovered, preview]);

  function toggleDungeon(id: number) {
    const state = stateOf(id);
    const mandatory = value.mandatoryDungeons ?? [];
    onChange({
      ...value,
      dungeons: state === "off" ? [...value.dungeons, id] : state === "mandatory" ? value.dungeons.filter(d => d !== id) : value.dungeons,
      mandatoryDungeons: state === "selected" ? [...mandatory, id] : mandatory.filter(d => d !== id),
    });
  }

  const entrance = located(preview?.entrance) ? preview.entrance : undefined;
  const zone = entrance && dataset.zoneById.get(entrance.zone);

  return (
    <div id="prefs-panel-dungeons" role="tabpanel" aria-labelledby="prefs-tab-dungeons" className="tab-panel preference-tab-panel">
      <div className="zone-browser">
        <SearchInput value={query} onChange={onQueryChange} placeholder="Find a dungeon..." />
        <div className="zone-legend dungeon-legend">
          <span><i className="legend-dot neutral" /> Off</span>
          <span><Check size={14} /> Likely</span>
          <span><Star size={13} /> Required</span>
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, dungeons: dungeons.map(d => d.id), mandatoryDungeons: [] })}>All</Button>
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, dungeons: [], mandatoryDungeons: [] })}>Clear</Button>
        </div>
        <div className="dungeon-grid preference-scroll">
          {matches.map(dungeon => {
            const state = stateOf(dungeon.id);
            const count = characterDungeonQuests(dataset, dungeon, character).length;
            const highlight = preview === dungeon ? " preview" : nearby.some(pin => pin.dungeon === dungeon) ? " nearby" : "";
            return (
              <button key={dungeon.id} type="button" data-dungeon-id={dungeon.id} {...previewEvents(dungeon)}
                ref={preview === dungeon ? previewCard : null}
                className={`dungeon-choice${state !== "off" ? " selected" : ""}${state === "mandatory" ? " mandatory" : ""}${highlight}`}
                onClick={() => toggleDungeon(dungeon.id)}
                title={state === "off" ? dungeon.name : `${dungeon.name} — ${labels[state].toLowerCase()}`}>
                <span>{dungeon.name}</span>
                <small>
                  {dungeon.instanceType === 2 ? "Raid · " : ""}Level {dungeon.levelMin}–{dungeon.levelMax} · {count ? `${count} quest${count === 1 ? "" : "s"}` : "Clear only"}
                  {state !== "off" && <em className="dungeon-state-label"> · {labels[state]}</em>}
                </small>
                {state === "mandatory" ? <Star size={14} /> : state === "selected" ? <Check size={14} /> : null}
              </button>
            );
          })}
          {!matches.length && <p className="muted small">No dungeon matches that search.</p>}
        </div>
        <div className="zone-atlas dungeon-atlas" role="group" aria-label="Dungeon locations">
          <div className="zone-artwork" aria-hidden="true">
            {panels.map(({ panel, left, groups }) => {
              const active = groups.flat().find(pin => pin.dungeon === preview);
              return (
                <PreferenceContinent key={panel.id} panel={panel} left={left}>
                  {active && zone?.map?.shape && <path className="dungeon-zone" d={shapePath(zone.map.shape)} />}
                  {groups.map(group => {
                    const { dungeon, point: [x, y] } = strongest(group);
                    const state = stateOf(dungeon.id);
                    return (
                      <g key={dungeon.id} data-dungeon-id={dungeon.id} className={`dungeon-marker ${state}`}
                        transform={`translate(${x} ${y})`} {...previewEvents(group)}>
                        <circle r={state === "off" ? 5 : 9} />
                        {state === "selected" && <Check size={13} x={-6.5} y={-6.5} strokeWidth={3.5} />}
                        {state === "mandatory" && <Star size={12} x={-6} y={-6} fill="currentColor" />}
                        <circle className="dungeon-hover-target" r={10} />
                      </g>
                    );
                  })}
                  {active && (
                    <g className="dungeon-location" data-dungeon-id={active.dungeon.id} transform={`translate(${active.point[0]} ${active.point[1]})`}>
                      <circle r={17} />
                      <MapPin size={48} x={-24} y={-44} fill="currentColor" stroke="#fff" strokeWidth={1.6} />
                    </g>
                  )}
                </PreferenceContinent>
              );
            })}
            {zone?.map && entrance && (
              <div className="dungeon-inset">
                <img key={zone.id} src={mapUrl(zone.map.file)} alt="" />
                <i style={{ left: `${entrance.x}%`, top: `${entrance.y}%` }} />
              </div>
            )}
          </div>
          <div className="zone-map-status dungeon-map-status" role="status">
            {preview ? (
              <>
                <strong>{preview.name}</strong>
                <span>{zone?.map && entrance
                  ? `${zone.name} · ${entrance.x.toFixed(1)}, ${entrance.y.toFixed(1)}`
                  : "Entrance unavailable"}</span>
                <span className={stateOf(preview.id)}>{labels[stateOf(preview.id)]}</span>
              </>
            ) : (
              <span>Hover over a point to find its card. Click a card once for Likely, twice for Required.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
