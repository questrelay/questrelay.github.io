import { lazy, Suspense, useEffect, useRef } from "react";
import { Map, PlusCircle, Shield, UserRound } from "lucide-react";
import { useApp } from "../state";
import { snapshotKey } from "../core/characterRoster";
import { classInfo, raceInfo, xpForLevel } from "../core/data";
import { formatNumber } from "../core/guide";
import type { CharacterProfile } from "../core/types";
import { Button, Card, EmptyState, PageHeader, ProgressBar } from "../components/ui";

const CharacterEquipment = lazy(() => import("../components/CharacterEquipment"));

/** Characters without a guide still have their own page in My guides. */
export function CharacterPage({ profileKey }: { profileKey: string }) {
  const { dataset, roster, navigate, profile, setProfile, characterLocation } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [profileKey]);
  if (!dataset) return null;
  const character = roster.find(row => row.profile && snapshotKey(row.profile) === profileKey)?.profile;
  const back = <Button variant="secondary" onClick={() => navigate("guides")} icon={<Map size={16} />}>My guides</Button>;
  if (!character) return (
    <div className="page"><EmptyState title="Character not found" icon={<UserRound size={24} />} action={back}>
      This character is no longer in your library.
    </EmptyState></div>
  );
  const race = raceInfo(dataset, character.race);
  const cls = classInfo(dataset, character.class);
  return (
    <div className="page dashboard-page">
      <PageHeader headingRef={heading}
        eyebrow={[`${race?.name ?? "Adventurer"} ${cls?.name ?? ""}`, character.realm].filter(Boolean).join(" · ")}
        title={character.name}
        subtitle={`Last known location: ${characterLocation(character) ?? "Unknown"}`}
        actions={<>
          {back}
          <Button variant="primary" icon={<PlusCircle size={16} />} onClick={async () => {
            if (profile === character || await setProfile(character)) navigate("new");
          }}>Create guide for {character.name}</Button>
        </>} />
      <div className="dashboard-panel">
        <CharacterContent character={character} />
      </div>
    </div>
  );
}

export function CharacterContent({ character, level = character.level, xp = character.xp }: {
  character: CharacterProfile; level?: number; xp?: number;
}) {
  const { dataset } = useApp();
  if (!dataset) return null;
  const needed = (level === character.level && character.xpMax) || xpForLevel(dataset.meta, level);
  const synced = character.source === "addon";
  const date = synced && character.updatedAt ? new Date(character.updatedAt) : null;
  const hasGear = Array.isArray(character.equipment) || Boolean(character.equippedGear?.length);
  return (
    <div className="character-content">
      <Card className="character-gear">
        {hasGear ? (
          <Suspense fallback={<p className="muted">Loading equipment…</p>}>
            <CharacterEquipment character={character} dataset={dataset} />
          </Suspense>
        ) : (
          <EmptyState title="No equipment recorded" icon={<Shield size={26} />}>
            Sync this character from the addon or import a fresh <code>/qr profile</code> to see equipped items and stats.
          </EmptyState>
        )}
      </Card>
      <aside className="character-facts" aria-label="Character progress">
        <Card>
          <span className="eyebrow">Progress</span>
          <h2>Level {level}</h2>
          {level < 60 && needed > 0 && <ProgressBar value={xp / needed} tone="blue" showValue
            label={`${formatNumber(xp)} / ${formatNumber(needed)} XP`} />}
          {character.hearth && <div>Hearthstone · {character.hearth}</div>}
          {date && Number.isFinite(date.getTime()) && <span className="muted small">
            Last sync · {date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </span>}
        </Card>
        <Card>
          <span className="eyebrow">Quests</span>
          <strong>{formatNumber(character.questsDone.length)} quests completed</strong>
          {character.questLog.length ? (
            <details>
              <summary>{character.questLog.length} in the log</summary>
              <ul>{character.questLog.map((quest, index) => <li key={index}>{quest.title || `Quest ${quest.questId}`}</li>)}</ul>
            </details>
          ) : <span className="muted">No quests in the log</span>}
        </Card>
        <Card>
          <span className="eyebrow">Professions</span>
          {character.professions.length ? character.professions.map(profession => (
            <div className="character-skill" key={profession.id}>
              <span>{profession.name}</span>
              <strong>{profession.skill}{profession.max > 0 && ` / ${profession.max}`}</strong>
            </div>
          )) : <span className="muted">No professions recorded</span>}
        </Card>
      </aside>
    </div>
  );
}
