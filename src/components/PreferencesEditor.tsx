import { TrainingPreferences } from "./TrainingPreferences";
import { QuestPickupSettings } from "./QuestPickupSettings";
import { DEFAULT_QUEST_PICKUPS } from "../core/questPickupSettings";
import { ZonePreferences } from "./ZonePreferences";
import { lazy, Suspense, useMemo, useState } from "react";
import type { CharacterProfile, PlanPreferences, Standing } from "../core/types";
import { factionAvailable } from "../core/data";
import { reputationAdvice } from "../core/reputationAdvice";
import { normalizeProfessions } from "../core/professions";
import { STANDINGS, reputationPointsLabel, reputationStanding } from "../core/guide";
import { useApp } from "../state";
import { Button, SearchInput, Tabs, Toggle } from "./ui";
import { Check, Compass, GraduationCap, MapPin, RefreshCw, Sparkles, Star } from "lucide-react";

type PreferenceTab = "training" | "general" | "zones" | "dungeons" | "reputation";

const DungeonPreferences = lazy(() => import("./DungeonPreferences"));

export function PreferencesEditor({ value, onChange, character }: { value: PlanPreferences; onChange: (value: PlanPreferences) => void; character: CharacterProfile }) {
  const { dataset, syncProfile, notify } = useApp();
  const [tab, setTab] = useState<PreferenceTab>("general");
  const [zoneQuery, setZoneQuery] = useState("");
  const [dungeonQuery, setDungeonQuery] = useState("");
  const [reputationQuery, setReputationQuery] = useState("");
  const [previewFaction, setPreviewFaction] = useState<number>();
  if (!dataset) return null;

  const professionProgress = useMemo(() => {
    return new Map(normalizeProfessions(character.professions ?? [], dataset.meta.professions).map(p => [p.id, p]));
  }, [character.professions, dataset]);

  const factions = useMemo(() => {
    const q = reputationQuery.trim().toLowerCase();
    return dataset.factions
      .filter((faction) => factionAvailable(faction, character.race))
      .filter((faction) => !q || faction.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [character.race, dataset.factions, reputationQuery]);

  const reputationById = useMemo(() => {
    return new Map((character.reputations ?? []).map((reputation) => [reputation.id, reputation]));
  }, [character.reputations]);

  const reputationGoal = (id: number) => value.reputationGoals.find((goal) => goal.factionId === id);
  const preview = factions.find(f => f.id === previewFaction) ??
    factions.find(f => reputationGoal(f.id)) ?? factions[0];
  const advice = preview && reputationAdvice(preview.id, reputationById.get(preview.id)?.value);

  const removeConflicts = (id: number) => {
    const faction = dataset.factionById.get(id);
    const conflicts = new Set(faction?.exclusiveWith ?? []);
    const removed = value.reputationGoals.filter((goal) => conflicts.has(goal.factionId));
    if (removed.length) {
      const names = removed
        .map((goal) => dataset.factionById.get(goal.factionId)?.name)
        .filter(Boolean)
        .join(", ");
      notify(`Removed ${names}: it conflicts with ${faction?.name ?? "this faction"}.`, "info");
    }
    return value.reputationGoals.filter((goal) => !conflicts.has(goal.factionId));
  };

  const toggleReputation = (id: number) => {
    if (reputationGoal(id)) {
      onChange({ ...value, reputationGoals: value.reputationGoals.filter((goal) => goal.factionId !== id) });
      return;
    }
    onChange({
      ...value,
      reputationGoals: [...removeConflicts(id), { factionId: id, target: "honored" as Standing }],
    });
  };

  const setReputationTarget = (id: number, target: Standing) => {
    const exists = value.reputationGoals.some((goal) => goal.factionId === id);
    onChange({
      ...value,
      reputationGoals: exists
        ? value.reputationGoals.map((goal) => (goal.factionId === id ? { ...goal, target } : goal))
        : [...removeConflicts(id), { factionId: id, target }],
    });
  };

  return (
    <div className="preferences-editor">
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "general", label: "Content", icon: <Sparkles size={15} /> },
          { value: "training", label: "Training", icon: <GraduationCap size={15} />,
            count: new Set([...value.professions, ...(value.professionTargets ?? []).map(goal => goal.id)]).size + Number(!!value.routineClassTraining) || undefined },
          {
            value: "zones",
            label: "Zones",
            icon: <Compass size={15} />,
            count: value.preferredZones.length + value.excludedZones.length || undefined,
          },
          {
            value: "dungeons",
            label: "Dungeons",
            icon: <MapPin size={15} />,
            count: value.dungeons.length || undefined,
          },
          {
            value: "reputation",
            label: "Reputation",
            icon: <Star size={15} />,
            count: value.reputationGoals.length || undefined,
          },
        ]}
        label="Guide preferences"
        idPrefix="prefs"
      />

      {tab === "general" && (
        <div id="prefs-panel-general" role="tabpanel" aria-labelledby="prefs-tab-general" className="tab-panel preference-tab-panel">
          <div className="panel-inset">
            <Toggle
              checked={value.includeClassQuests}
              onChange={(includeClassQuests) => onChange({ ...value, includeClassQuests })}
              label="Include class quests"
              hint="Spells, forms, pets and other unlocks that matter while leveling."
            />
            <Toggle
              checked={value.includeRareQuests === true}
              onChange={(includeRareQuests) => onChange({ ...value, includeRareQuests })}
              label="Include rare mob quests"
              hint="Rare mobs and rare elites like the Silithid Harvester can take a long time to respawn. Leave this off to skip the wait. The planner can still use other sources or items in your bags."
            />
            <Toggle
              checked={value.allowGroupQuests === true}
              onChange={(allowGroupQuests) => onChange({ ...value, allowGroupQuests })}
              label="Group for outdoor quests"
              hint="With a group, fight outdoor elites at their level. Solo routes wait until you are three levels above them."
            />
          </div>
          <QuestPickupSettings value={value} onChange={onChange} />
        </div>
      )}

      {tab === "training" && <TrainingPreferences value={value} onChange={onChange} professions={dataset.meta.professions}
        professionProgress={professionProgress} showSyncHint={!professionProgress.size && character.source !== "addon"} />}

      {tab === "zones" && (
        <ZonePreferences dataset={dataset} value={value} onChange={onChange} query={zoneQuery} onQueryChange={setZoneQuery} />
      )}

      {tab === "dungeons" && (
        <Suspense fallback={<p className="muted small" role="status">Loading dungeons…</p>}>
          <DungeonPreferences dataset={dataset} character={character} value={value} onChange={onChange}
            query={dungeonQuery} onQueryChange={setDungeonQuery} />
        </Suspense>
      )}

      {tab === "reputation" && (
        <div id="prefs-panel-reputation" role="tabpanel" aria-labelledby="prefs-tab-reputation" className="tab-panel preference-tab-panel">
          <div className="preference-tab-head">
            <SearchInput value={reputationQuery} onChange={setReputationQuery} placeholder="Find a faction..." />
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, reputationGoals: [] })}>Clear</Button>
          </div>
          {reputationById.size === 0 && (
            <div className="reputation-sync-hint">
              <span className="muted small">Reload the game once (<code>/reload</code>) so the addon writes your reputation, then sync.</span>
              <Button size="sm" variant="ghost" onClick={() => syncProfile()} icon={<RefreshCw size={13} />}>Sync now</Button>
            </div>
          )}
          <div className="reputation-grid preference-scroll">
            {factions.map((faction) => {
              const goal = reputationGoal(faction.id);
              const current = reputationById.get(faction.id);
              const currentStanding = current ? reputationStanding(current.standing) : null;
              const conflictId = (faction.exclusiveWith ?? []).find((id) =>
                value.reputationGoals.some((item) => item.factionId === id),
              );
              const conflictName = conflictId != null ? dataset.factionById.get(conflictId)?.name : undefined;
              const blocked = !goal && Boolean(conflictName);
              return (
                <div key={faction.id} className={`reputation-choice${goal ? " selected" : ""}${blocked ? " blocked" : ""}`}
                  onPointerEnter={() => setPreviewFaction(faction.id)} onFocus={() => setPreviewFaction(faction.id)}>
                  <button
                    type="button"
                    className="reputation-name"
                    aria-pressed={Boolean(goal)}
                    aria-describedby={preview?.id === faction.id ? "faction-farm-preview" : undefined}
                    onClick={() => toggleReputation(faction.id)}
                    disabled={blocked}
                    title={
                      blocked
                        ? `${faction.name} conflicts with ${conflictName}`
                        : current && currentStanding
                          ? `${faction.name} · current ${currentStanding.label} (${reputationPointsLabel(current)})`
                          : faction.name
                    }
                  >
                    <span className={`reputation-check${goal ? " checked" : ""}`}>{goal && <Check size={12} />}</span>
                    <span className="reputation-name-text">
                      <span className="reputation-name-label">{faction.name}</span>
                      {blocked ? (
                        <small className="reputation-conflict">Conflicts with {conflictName}</small>
                      ) : current && currentStanding ? (
                        <small className="reputation-current" style={{ color: currentStanding.color }}>Current: {currentStanding.label}</small>
                      ) : (
                        <small className="reputation-current muted">No data</small>
                      )}
                    </span>
                  </button>
                  <select
                    className="select compact"
                    value={goal?.target ?? "honored"}
                    onChange={(e) => setReputationTarget(faction.id, e.target.value as Standing)}
                    disabled={blocked}
                    aria-label={`${faction.name} target`}
                  >
                    {STANDINGS.map((standing) => (
                      <option key={standing.key} value={standing.key}>{standing.label}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
          {factions.length === 0 && <p className="muted small">No faction matches that search.</p>}
          {preview && advice && (
            <aside className="reputation-advice small" id="faction-farm-preview" aria-label="Farming advice">
              <strong>{preview.name}</strong>
              <p>{advice}</p>
            </aside>
          )}
          <p className="muted small">Opposing factions and specialisations can't be combined.</p>
        </div>
      )}

      <div className="preference-footer">
        <Button variant="ghost" size="sm" onClick={() => onChange({ ...value, ...DEFAULT_QUEST_PICKUPS, preferredZones: [], excludedZones: [], dungeons: [], mandatoryDungeons: [], reputationGoals: [], professions: [], routineClassTraining: false, professionTargets: [], includeRareQuests: false })}>
          Reset choices
        </Button>
        <span className="muted small">You can change these at any time and generate a new version.</span>
      </div>
    </div>
  );
}
