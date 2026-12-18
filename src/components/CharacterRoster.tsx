import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { useApp } from "../state";
import { characterIcon } from "../core/characterIcons";
import { characterPath, journeyPath, rosterSnapshot } from "../core/characterRoster";
import { classInfo, raceInfo, xpForLevel } from "../core/data";
import { displayedProgress, formatNumber, progressFraction } from "../core/guide";
import type { CharacterProfile } from "../core/types";
import { Badge, ProgressBar } from "./ui";

export function CharacterIdentity({ character, level = character.level, realm = character.realm, children }: {
  character: CharacterProfile;
  level?: number;
  realm?: string;
  children?: ReactNode;
}) {
  const { dataset } = useApp();
  if (!dataset) return null;
  const race = raceInfo(dataset, character.race);
  const cls = classInfo(dataset, character.class);
  const raceIcon = characterIcon("race", character.race);
  const classIcon = characterIcon("class", character.class);
  return (
    <span className="roster-identity">
      {(raceIcon || classIcon) && <span className="roster-icons">
        {raceIcon && <img src={raceIcon} width={32} height={32} alt="" />}
        {classIcon && <img src={classIcon} width={32} height={32} alt="" />}
      </span>}
      <span className="roster-name">
        <span><strong>{character.name}</strong>{realm && <span className="muted small">{realm}</span>}</span>
        <span className="small">Level {level} · {race?.name} <span style={{ ["--class-color" as string]: cls?.color }}>{cls?.name}</span></span>
      </span>
      {children}
    </span>
  );
}

export function CharacterRoster() {
  const { dataset, roster, activeId, progressMap } = useApp();
  if (!dataset || !roster.length) return null;

  return (
    <section className="character-roster" aria-label="Characters">
      <h2>Characters</h2>
      <div className="roster-grid">
        {roster.map(entry => {
          const guide = entry.guides[0];
          const character = rosterSnapshot(entry);
          const progress = guide && displayedProgress(guide, progressMap[guide.id], character);
          const level = progress?.level ?? character.level;
          const realm = character.realm || guide?.character.realm;
          const active = guide?.id === activeId;
          const identity = (
            <CharacterIdentity character={character} realm={realm} level={level}>
              <ArrowRight size={17} />
            </CharacterIdentity>
          );
          if (!guide) {
            const needed = character.xpMax || xpForLevel(dataset.meta, level);
            return (
              <a className="card roster-card" key={entry.key} href={`#/${characterPath(entry)}`}>
                {identity}
                <span className="roster-route small">No guide yet · View character</span>
                {level < 60 && needed > 0 ? <ProgressBar value={character.xp / needed} tone="blue" showValue
                  label={`${formatNumber(character.xp)} / ${formatNumber(needed)} XP`} />
                  : <span className="muted small">{formatNumber(character.questsDone.length)} quests completed</span>}
              </a>
            );
          }
          const fraction = progressFraction(guide, progress);
          return (
            <a key={entry.key} className="card roster-card" href={`#/${journeyPath(guide.id)}`}>
              {identity}
              <span className="roster-route small">
                <span>{guide.name}</span>
                {active && <Badge tone="gold">Active</Badge>}
                {entry.guides.length > 1 && <span className="muted">{entry.guides.length} guides</span>}
              </span>
              <ProgressBar value={fraction} label={`${Math.round(fraction * guide.steps.length)} of ${guide.steps.length} steps`}
                showValue tone={active ? "gold" : "blue"} />
            </a>
          );
        })}
      </div>
    </section>
  );
}
