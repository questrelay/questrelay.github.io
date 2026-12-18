export function CharacterChip({
  name,
  level,
  race,
  className,
  color,
  onClick,
}: {
  name: string;
  level: number;
  race: string;
  className: string;
  color: string;
  onClick: () => void;
}) {
  return (
    <button className="character-chip" onClick={onClick} title="View character">
      <span className="character-avatar" style={{ borderColor: color, color }}>
        {level}
      </span>
      <span className="character-meta">
        <strong>{name}</strong>
        <span>
          {race} {className}
        </span>
      </span>
    </button>
  );
}
