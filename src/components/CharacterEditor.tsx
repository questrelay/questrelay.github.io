import { useState, type ReactNode } from "react";
import type { CharacterProfile } from "../core/types";
import { classInfo, raceClassAllowed, raceInfo } from "../core/data";
import { isDesktop } from "../core/desktop";
import { emptyCharacter, groundTravelPace } from "../core/guide";
import { farmPaceText } from "../core/farmPace";
import { useApp } from "../state";
import { Badge, Button, Field, Stepper, TextInput } from "./ui";
import { CharacterSelect } from "./CharacterSelect";
import { AddonPaste } from "./AddonPaste";
import { Download, RefreshCw, RotateCcw, UserRound } from "lucide-react";

export function CharacterEditor({
  character,
  onChange,
  targetLevel,
  onTargetChange,
  showTarget = true,
  compact = false,
  draftRevision = 0,
  onGuideOpened,
  children,
}: {
  children?: ReactNode;
  character: CharacterProfile;
  onChange: (character: CharacterProfile) => void;
  targetLevel: number;
  onTargetChange: (level: number) => void;
  showTarget?: boolean;
  compact?: boolean;
  draftRevision?: number;
  onGuideOpened?: () => void;
}) {
  const { dataset, syncProfile, notify, characterLocation } = useApp();
  const [pasteDraft, setPasteDraft] = useState<number | null>(null);
  const pasting = pasteDraft === draftRevision;
  const closePaste = () => setPasteDraft(current => current === draftRevision ? null : current);
  const [syncing, setSyncing] = useState(false);
  if (!dataset) return null;
  const cls = classInfo(dataset, character.class);
  const pace = farmPaceText(dataset, character);
  const race = raceInfo(dataset, character.race);
  const classes = dataset.meta.classes.filter((c) => raceClassAllowed(dataset, character.race, c.id));

  const changeIdentity = (name: string, race: number, classId: number) =>
    onChange({ ...emptyCharacter(race, classId, character.level), name, zone: dataset.meta.startZones[String(race)] });

  const setName = (name: string) => {
    if (name.trim().toLowerCase() === character.name.trim().toLowerCase()) onChange({ ...character, name });
    else changeIdentity(name, character.race, character.class);
  };

  const setRace = (id: number) => {
    if (id === character.race) return;
    const allowed = dataset.meta.classes.filter((c) => raceClassAllowed(dataset, id, c.id));
    const fallback = race && cls ? allowed[0]?.id : undefined;
    const nextClass = allowed.some((c) => c.id === character.class) ? character.class : fallback ?? 0;
    changeIdentity(character.name, id, nextClass);
  };

  const importAddon = async () => {
    setSyncing(true);
    try {
      const parsed = await syncProfile();
      if (parsed) onChange({ ...parsed });
    } finally {
      setSyncing(false);
    }
  };

  const resetCharacter = () => {
    onChange({ ...emptyCharacter(character.race, character.class, 1), name: "" });
    notify("Character cleared.", "info");
  };

  return (
    <div className={`character-editor${compact ? " compact" : ""}`}>
      <div className="character-editor-head">
        <span className="class-orb" style={{ ["--class-color" as string]: cls?.color ?? "#e0b85c" }}>
          <UserRound size={20} />
        </span>
        <div>
          <strong>
            {race?.name ?? "Choose a race"} {cls?.name ?? "and class"}
          </strong>
          <span className="muted small">{race?.faction ?? "Forever"} · level {character.level} to {targetLevel}</span>
        </div>
        <div className="character-editor-actions">
          <Button size="sm" variant="ghost" icon={<Download size={15} />} aria-expanded={pasting} onClick={() => setPasteDraft(pasting ? null : draftRevision)}>
            Paste profile or guide
          </Button>
          {isDesktop() && <Button size="sm" variant="secondary" icon={<RefreshCw size={15} />} onClick={importAddon} disabled={syncing}>
            {syncing ? "Syncing…" : "From addon"}
          </Button>}
          <Button size="sm" variant="ghost" icon={<RotateCcw size={15} />} onClick={resetCharacter}>
            Reset
          </Button>
        </div>
      </div>

      {pasting && (
        <div className="inline-import">
          <AddonPaste id="character-profile-paste" onCancel={closePaste} onGuideOpened={onGuideOpened}
            onProfile={profile => { onChange({ ...profile }); closePaste(); }} />
        </div>
      )}

      <div className="form-grid">
        <Field label="Character name" htmlFor="character-name">
          <TextInput id="character-name" value={character.name} onChange={(e) => setName(e.target.value)} placeholder="My character" />
        </Field>
        <Field label="Race" htmlFor="character-race">
          <CharacterSelect kind="race" value={character.race} options={dataset.meta.races} onChange={setRace} />
        </Field>
        <Field label="Class" htmlFor="character-class">
          <CharacterSelect kind="class" value={character.class} options={classes}
            onChange={(id) => { if (id !== character.class) changeIdentity(character.name, character.race, id); }} />
        </Field>
        <div className="character-levels">
          <Field label="Start level">
            <Stepper value={character.level} min={1} max={Math.max(1, targetLevel - 1)} onChange={(level) => onChange({ ...character, level, xp: 0,
              usableMountSpells: level < character.level ? undefined : character.usableMountSpells, classTravel: undefined })} />
          </Field>
          {showTarget && (
            <Field label="Target level">
              <Stepper value={targetLevel} min={Math.min(60, character.level + 1)} max={60} onChange={onTargetChange} />
            </Field>
          )}
        </div>
      </div>

      <div className="profile-note">
        {character.source === "addon" && (
          <>
            <Badge tone="green">Synced from addon</Badge>
            <span className="muted small">
              {character.questsDone?.length ?? 0} completed quests · {character.questLog?.length ?? 0} in log · {character.professions?.length ?? 0} professions
            </span>
          </>
        )}
        <span className="muted small">Last known location: {characterLocation(character) ?? "Unknown"}</span>
        <span className="muted small">Ground travel: {groundTravelPace(dataset, character)}</span>
        {pace && <span className="muted small" title="Time between solo kills includes looting and short breaks. The planner uses an average after five samples against similar enemies.">Solo farming · {pace}</span>}
        {character.hearth && <span className="muted small">Hearth: {character.hearth}</span>}
      </div>
      {children}
    </div>
  );
}
