import { useEffect, useRef, useState } from "react";
import { MapPin, RotateCcw, X } from "lucide-react";
import { profileMapPosition, raceInfo, startZoneFor, taxiLandingChoices, zoneName } from "../core/data";
import { isStartPosition } from "../core/mapWalks";
import { terrainMapPoint, terrainWorldPoint } from "../core/terrain";
import type { CharacterProfile, Dataset, StartPosition, Zone } from "../core/types";
import { mapUrl, regionOf } from "./atlas";
import { Button, Select } from "./ui";
import "./StartPositionField.css";

interface StartProps {
  dataset: Dataset;
  character: CharacterProfile;
  value?: StartPosition;
  onChange: (point?: StartPosition) => void;
}

function defaultStart(dataset: Dataset, character: CharacterProfile) {
  if (character.source === "addon" && character.onTaxi) return "After landing";
  const point = profileMapPosition(dataset, character);
  if (point.zone && !dataset.zoneById.has(point.zone)) return "Instance exit";
  const name = zoneName(dataset, point.zone ?? startZoneFor(dataset, character.race));
  if (isStartPosition(point)) return `Character location · ${name} (${point.x}, ${point.y})`;
  return `${point.zone ? "Character zone" : "Starting zone"} · ${name}`;
}

function startingLandmarks(dataset: Dataset, race: number, zone: Zone) {
  const faction = raceInfo(dataset, race)?.faction;
  const landmarks: (StartPosition & { label: string })[] = [];
  for (const point of taxiLandingChoices(dataset, race)) {
    const label = `Flight point · ${point.name.split(",")[0].trim()}`;
    if (point.zone === zone.id) {
      landmarks.push({ ...point, label });
    } else if (point.zone === regionOf(zone.id)) {
      // Capital flight masters are recorded in coordinates of the surrounding zone.
      const world = terrainWorldPoint(dataset.zoneById.get(point.zone), point);
      const city = world && terrainMapPoint(zone, world);
      if (isStartPosition(city)) {
        landmarks.push({ zone: zone.id, x: Number(city.x.toFixed(2)), y: Number(city.y.toFixed(2)), label });
      }
    }
  }
  for (const inn of dataset.innByZone.get(zone.id) ?? []) {
    if (faction && inn.friendly?.includes(faction[0])) landmarks.push({ ...inn, label: `Innkeeper · ${inn.name}` });
  }
  return landmarks.filter(isStartPosition);
}

export function StartPositionField({ dataset, character, value, onChange }: StartProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="route-start">
      <MapPin size={19} aria-hidden />
      <div className="route-start-description">
        <span className="field-label">Starting position</span>
        <strong>{value ? `${zoneName(dataset, value.zone)} (${value.x}, ${value.y})` : defaultStart(dataset, character)}</strong>
        {value && <span className="field-hint">Travel to this point is excluded from the route.</span>}
      </div>
      <div className="route-start-actions">
        {value && <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={() => onChange()}>Reset start</Button>}
        <Button size="sm" onClick={() => setOpen(true)}>Change start</Button>
      </div>
      {open && <StartPositionDialog dataset={dataset} character={character} value={value}
        onChange={point => { if (point) onChange(point); setOpen(false); }} />}
    </div>
  );
}

function StartPositionDialog({ dataset, character, value, onChange: close }: StartProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const zones = dataset.zones.filter(z => z.map).sort((a, b) => a.name.localeCompare(b.name));
  const initial = value ?? profileMapPosition(dataset, character);
  const [zoneId, setZoneId] = useState(() => zones.find(z => z.id === initial.zone)?.id
    ?? zones.find(z => z.id === startZoneFor(dataset, character.race))?.id ?? zones[0]?.id);
  const zone = dataset.zoneById.get(zoneId);
  const [x, setX] = useState(() => String(initial.x ?? ""));
  const [y, setY] = useState(() => String(initial.y ?? ""));
  const point = { zone: zoneId, x: Number(x), y: Number(y) };
  const valid = x !== "" && y !== "" && isStartPosition(point);
  const landmarks = zone ? startingLandmarks(dataset, character.race, zone) : [];
  const selected = valid ? landmarks.findIndex(p => p.x === point.x && p.y === point.y) : -1;

  function place(pin?: Pick<StartPosition, "x" | "y">) {
    setX(String(pin?.x ?? ""));
    setY(String(pin?.y ?? ""));
  }

  return (
    <dialog className="start-picker" ref={dialog} aria-labelledby="start-title" onCancel={() => close()}>
      <form onSubmit={event => { event.preventDefault(); if (valid) close(point); }}>
        <header>
          <h2 id="start-title">Choose a starting position</h2>
          <Button type="button" size="sm" variant="ghost" aria-label="Close" onClick={() => close()}><X size={18} /></Button>
        </header>
        <p>Plan as if you’re already here. Your saved character location stays the same.</p>
        <div className="start-picker-body">
          <div className="start-map">
            {zone?.map && <img key={zone.id} src={mapUrl(zone.map.file)} alt={`Map of ${zone.name}`}
              draggable={false} onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                const percent = (fraction: number) => Math.round(Math.min(1, Math.max(0, fraction)) * 10000) / 100;
                place({ x: percent((event.clientX - rect.left) / rect.width), y: percent((event.clientY - rect.top) / rect.height) });
              }} />}
            {valid && <MapPin className="start-pin" size={29} aria-hidden style={{ left: `${point.x}%`, top: `${point.y}%` }} />}
          </div>
          <div className="start-fields">
            <label className="field">
              <span className="field-label">Starting zone</span>
              <Select value={zoneId} onChange={id => { setZoneId(Number(id)); place(); }}>
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </label>
            {landmarks.length > 0 && <label className="field">
              <span className="field-label">Landmark</span>
              <Select value={selected} onChange={index => place(landmarks[Number(index)])}>
                <option value={-1}>Custom point</option>
                {landmarks.map((p, index) => <option key={p.label} value={index}>{p.label}</option>)}
              </Select>
            </label>}
            <div className="start-coordinates">
              <label className="field"><span className="field-label">X</span>
                <input type="number" className="text-input" min="0" max="100" step="any" required
                  value={x} onChange={event => setX(event.target.value)} placeholder="0–100" />
              </label>
              <label className="field"><span className="field-label">Y</span>
                <input type="number" className="text-input" min="0" max="100" step="any" required
                  value={y} onChange={event => setY(event.target.value)} placeholder="0–100" />
              </label>
            </div>
            {x && y && !valid ? <p role="alert">Both coordinates must be between 0 and 100.</p>
              : <p>Click the map to place the pin or enter coordinates from 0 to 100.</p>}
          </div>
        </div>
        <footer>
          <Button type="button" variant="ghost" onClick={() => close()}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} icon={<MapPin size={16} />}>Use this start</Button>
        </footer>
      </form>
    </dialog>
  );
}
