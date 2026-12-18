import { ArrowRight, ChevronDown, MapPin, PlusCircle } from "lucide-react";
import { useApp } from "../state";
import { characterIcon } from "../core/characterIcons";
import { classInfo, raceInfo, xpForLevel } from "../core/data";
import { displayedProgress, formatNumber, progressFraction } from "../core/guide";
import { Badge, Button, ProgressBar } from "./ui";

export function CharacterRoster() {
  const { dataset, roster, profile, setProfile, activeId, progressMap, characterLocation, navigate } = useApp();
  if (!dataset || !roster.length) return null;

  return (
    <section className="character-roster" aria-label="Characters">
      <h2>Characters</h2>
      <div className="roster-grid">
        {roster.map(entry => {
          const guide = entry.guides[0];
          const character = entry.profile ?? guide.character;
          const progress = guide && displayedProgress(guide, progressMap[guide.id], entry.profile);
          const level = progress?.level ?? character.level;
          const race = raceInfo(dataset, character.race);
          const cls = classInfo(dataset, character.class);
          const icon = characterIcon("class", character.class);
          const realm = character.realm || guide?.character.realm;
          const location = characterLocation(character);
          const active = guide?.id === activeId;
          const identity = (
            <span className="roster-identity">
              {icon && <img src={icon} width={42} height={42} alt="" />}
              <span className="roster-name">
                <span><strong>{character.name}</strong>{realm && <span className="muted small">{realm}</span>}</span>
                <span className="small">Level {level} · {race?.name} <span style={{ ["--class-color" as string]: cls?.color }}>{cls?.name}</span></span>
              </span>
              {guide ? <ArrowRight size={17} /> : <ChevronDown size={17} />}
            </span>
          );
          if (!guide) {
            const needed = character.xpMax || xpForLevel(dataset.meta, level);
            return (
              <details className="card roster-card" key={entry.key}>
                <summary>{identity}<span className="muted small">No guide yet · View character progress</span></summary>
                <div className="roster-details">
                  {location && <span><MapPin size={14} /> {location}</span>}
                  {level < 60 && needed > 0 && <ProgressBar value={character.xp / needed} tone="blue" showValue
                    label={`${formatNumber(character.xp)} / ${formatNumber(needed)} XP`} />}
                  <span>{formatNumber(character.questsDone.length)} quests completed · {character.questLog.length} in the log</span>
                  <Button size="sm" variant="primary" icon={<PlusCircle size={15} />} onClick={async () => {
                    if (profile === character || await setProfile(character)) navigate("new");
                  }}>Create guide for {character.name}</Button>
                </div>
              </details>
            );
          }
          const fraction = progressFraction(guide, progress);
          return (
            <a key={entry.key} className="card roster-card" href={`#/dashboard/${encodeURIComponent(guide.id)}`}>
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
