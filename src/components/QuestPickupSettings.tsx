import { useId } from "react";
import { DEFAULT_QUEST_PICKUPS, QUEST_LOG_CAPACITY, questPickupSettings } from "../core/questPickupSettings";
import type { PlanPreferences } from "../core/types";
import { Button } from "./ui";

export function advancePickupHint(reserve: number) {
  if (reserve === QUEST_LOG_CAPACITY) return "Advance pickups are disabled.";
  if (reserve === 0) return "Advance pickups can use the last free slot.";
  return `Advance pickups stop at ${QUEST_LOG_CAPACITY - reserve} of ${QUEST_LOG_CAPACITY} quests in your log.`;
}

export function QuestPickupSettings({ value, onChange }: { value: PlanPreferences; onChange: (next: PlanPreferences) => void }) {
  const id = useId();
  const { questBatchSize, advancePickupReserve } = questPickupSettings(value);
  const defaults = questBatchSize === DEFAULT_QUEST_PICKUPS.questBatchSize &&
    advancePickupReserve === DEFAULT_QUEST_PICKUPS.advancePickupReserve;
  return (
    <section className="quest-pickups" aria-labelledby={id}>
      <div className="pickup-heading">
        <h3 className="eyebrow" id={id}>Quest pickups</h3>
        <Button size="sm" variant="ghost" disabled={defaults} onClick={() => onChange({ ...value, ...DEFAULT_QUEST_PICKUPS })}>
          Reset pickups
        </Button>
      </div>
      <div className="pickup-options">
        <div className="panel-inset">
          <div className="pickup-heading">
            <label htmlFor={id + "-batch"}>Outdoor quest batch size</label>
            <select id={id + "-batch"} className="select" value={questBatchSize} aria-describedby={id + "-batch-help"}
              onChange={event => onChange({ ...value, questBatchSize: Number(event.target.value) })}>
              {Array.from({ length: QUEST_LOG_CAPACITY }, (_, i) =>
                <option key={i} value={i + 1}>{i + 1} {i === 0 ? "quest" : "quests"}</option>)}
            </select>
          </div>
          <div id={id + "-batch-help"} className="small muted">
            Group outdoor quests with overlapping objectives into one trip. Quests already in your log count toward the batch.
            Larger batches can save trips back to town. Smaller batches leave more log space and give you fewer quests to track.
            <strong aria-live="polite">{questBatchSize === 1 ? "Plan one outdoor quest per batch." :
              `Group up to ${questBatchSize} quests when there's room in your log.`}</strong>
          </div>
        </div>
        <div className="panel-inset">
          <div className="pickup-heading">
            <label htmlFor={id + "-reserve"}>Advance pickup reserve</label>
            <select id={id + "-reserve"} className="select" value={advancePickupReserve} aria-describedby={id + "-reserve-help"}
              onChange={event => onChange({ ...value, advancePickupReserve: Number(event.target.value) })}>
              {Array.from({ length: QUEST_LOG_CAPACITY + 1 }, (_, i) =>
                <option key={i} value={i}>{i} {i === 1 ? "slot" : "slots"}</option>)}
            </select>
          </div>
          <div id={id + "-reserve-help"} className="small muted">
            Keep this many slots free when accepting a quest now for a fight at a higher level. A larger reserve leaves room
            for current quests. A smaller reserve lets you pick up more quests early and can save a return trip.
            Set it to {QUEST_LOG_CAPACITY} to turn off advance pickups.
            <strong aria-live="polite">{advancePickupHint(advancePickupReserve)}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}
