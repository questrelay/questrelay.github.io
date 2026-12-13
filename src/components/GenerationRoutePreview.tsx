import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Map, Route } from "lucide-react";
import { formatNumber } from "../core/guide";
import type { CharacterProfile, GuideStep, StartPosition } from "../core/types";
import { ZoneMap } from "./MapView";
import { stepEnd } from "./mapWalks";
import { Card } from "./ui";

const PAGE_SIZE = 40;

export function GenerationRoutePreview({ bestSteps, partialSteps, stepCount, profile, startPosition }: {
  bestSteps?: GuideStep[];
  partialSteps?: GuideStep[];
  stepCount?: number;
  profile?: CharacterProfile;
  startPosition?: StartPosition;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const total = bestSteps?.length ?? 0;
  const hasBest = bestSteps !== undefined;
  const selected = Math.min(position, Math.max(0, total - 1));
  const start = Math.floor(selected / PAGE_SIZE) * PAGE_SIZE;
  const steps = useMemo(() => bestSteps
    ? bestSteps.slice(start, start + PAGE_SIZE)
    : (partialSteps?.slice(-PAGE_SIZE) ?? []), [bestSteps, partialSteps, start]);
  const mapStep = hasBest ? steps[selected - start] : steps.at(-1);
  // Workers only send the latest page while searching. A later page must
  // never draw a link back to the original starting point.
  const atStart = hasBest ? start === 0 : stepCount === steps.length;
  const origin = atStart ? startPosition ?? profile : bestSteps && stepEnd(bestSteps[start - 1]);
  const rows = hasBest ? steps : steps.slice(-24).reverse();

  useEffect(() => {
    if (position > selected) setPosition(selected);
  }, [position, selected]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [start, hasBest]);

  function selectPin(id: string) {
    const index = steps.findIndex(step => step.id === id);
    if (index < 0) return;
    setPosition(start + index);
    const container = list.current;
    const row = container?.children[index];
    if (!container || !row) return;
    const { top, bottom } = row.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (top < bounds.top) container.scrollTop += top - bounds.top;
    else if (bottom > bounds.bottom) container.scrollTop += bottom - bounds.bottom;
  }

  return (
    <>
      <Card className="generation-log">
        <div className="card-head">
          <div>
            <span className="eyebrow">{hasBest ? "Best route" : "Route log"}</span>
            <h2>{hasBest ? "Steps in order" : "What it just added"}</h2>
          </div>
          {hasBest && total > 0 && (
            <div className="preview-pager" role="group" aria-label="Route pages">
              {total > PAGE_SIZE && (
                <button type="button" aria-label="Previous 40 steps" title="Previous 40 steps"
                  disabled={start === 0} onClick={() => setPosition(start - PAGE_SIZE)}>
                  <ChevronLeft size={16} />
                </button>
              )}
              <span>{formatNumber(start + 1)}–{formatNumber(start + steps.length)} of {formatNumber(total)}</span>
              {total > PAGE_SIZE && (
                <button type="button" aria-label="Next 40 steps" title="Next 40 steps"
                  disabled={start + steps.length >= total} onClick={() => setPosition(start + PAGE_SIZE)}>
                  <ChevronRight size={16} />
                </button>
              )}
            </div>
          )}
        </div>
        <div ref={list} className={hasBest ? "log-list preview-list" : "log-list"} role="region"
          aria-label={hasBest ? "Best route steps" : "Recent route steps"} tabIndex={hasBest ? undefined : 0}>
          {rows.map((step, index) => {
            const description = (
              <span>
                <strong>{step.title}</strong>
                <span className="muted small">{step.zoneName}{step.xp ? ` · ${step.xp} XP` : ""}</span>
              </span>
            );
            return hasBest ? (
              <button key={start + index} type="button" className="log-row preview-step"
                aria-current={start + index === selected ? "step" : undefined}
                onClick={() => setPosition(start + index)}>
                <span className="preview-step-number">{start + index + 1}</span>
                {description}
              </button>
            ) : (
              <div key={step.id} className="log-row">
                <span className={`log-dot ${step.kind}`} />
                {description}
              </div>
            );
          })}
          {rows.length === 0 && <p className="muted small">{hasBest ? "This route has no steps." : "The log fills in as the route grows."}</p>}
        </div>
      </Card>

      <Card className="generation-map">
        <div className="card-head">
          <div>
            <span className="eyebrow">{hasBest ? "Best route" : "Live route"}</span>
            <h2>{hasBest ? mapStep?.zoneName || "Route map" : "Plotting the road"}</h2>
          </div>
          {mapStep && <span className="badge blue"><Route size={13} /> {hasBest ? `Step ${formatNumber(selected + 1)}` : `${steps.length} latest steps`}</span>}
        </div>
        {mapStep && mapStep.zone > 0 ? (
          <ZoneMap zoneId={mapStep.zone} steps={steps} activeStepId={mapStep.id} profile={profile} origin={origin}
            stepOffset={hasBest ? start : undefined} onStepSelect={hasBest ? selectPin : undefined} fill />
        ) : (
          <div className="map-placeholder">
            <Map size={28} />
            <span>{hasBest ? (mapStep ? "This step has no map location." : "No steps to map.") : "Plotting the first hub…"}</span>
          </div>
        )}
      </Card>
    </>
  );
}
