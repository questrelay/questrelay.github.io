import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react-dom";
import { Shield, Swords } from "lucide-react";
import { characterIcon } from "../core/characterIcons";
import { classInfo, raceInfo } from "../core/data";
import { attributeNames, characterAttributes, equippedItems } from "../core/equipment";
import type { CharacterProfile, Dataset, EquippedItem } from "../core/types";
import icons from "../data/equipment-item-icons.json";
import names from "../data/equipment-item-names.json";
import atlas from "../data/equipment-items.webp";
import { ItemCard, ItemIcon, rewardDetails, type ItemTooltip } from "./QuestRewardItems";
import "../styles/character-equipment.css";

const left = [1, 2, 3, 15, 5, 4, 19, 9];
const right = [10, 6, 7, 8, 11, 12, 13, 14];
const weapons = [16, 17, 18];
const slots = ["", "Head", "Neck", "Shoulders", "Shirt", "Chest", "Waist", "Legs", "Feet", "Wrists",
  "Hands", "Ring 1", "Ring 2", "Trinket 1", "Trinket 2", "Back", "Main hand", "Off hand", "Ranged / relic", "Tabard"];
const tiles: Record<number, number | undefined> = icons.items;
const baseNames: Record<number, string | undefined> = names;

function textureFor(icon?: number) {
  const tile = icon && tiles[icon];
  if (tile != null) return { tile, atlas, columns: icons.columns, rows: icons.rows };
}

function detailsFor(item: EquippedItem, catalog: Dataset["items"]): ItemTooltip {
  const reward = rewardDetails[item.id];
  const record = catalog[item.id];
  const name = item.name ?? reward?.name ?? record?.name ?? baseNames[item.id] ?? `Item ${item.id}`;
  const info: ItemTooltip = { name, quality: item.quality ?? reward?.quality, sellCopper: item.sellCopper, lines: [] };
  if (item.lines?.length) return { ...info, lines: item.lines };
  if (reward && (!item.name || item.name === reward.name)) {
    return { ...info, source: reward.source, lines: [{ text: "Quest reward reference", tone: "muted" }, ...reward.lines],
      sellCopper: item.sellCopper ?? reward.sellCopper };
  }
  if (record?.itemLevel) info.lines.push({ text: `Item level ${record.itemLevel}` });
  if (record?.requiredLevel) info.lines.push({ text: `Requires level ${record.requiredLevel}` });
  info.lines.push({ text: "No tooltip recorded at last sync.", tone: "muted" });
  return info;
}

function Portrait({ character, dataset }: { character: CharacterProfile; dataset: Dataset }) {
  const race = raceInfo(dataset, character.race);
  const cls = classInfo(dataset, character.class);
  const portrait = characterIcon("race", character.race);
  const badge = characterIcon("class", character.class);
  const attributes = characterAttributes(character.attributes);
  return (
    <div className="equipment-character" style={{ "--class-color": cls?.color ?? "var(--gold)" } as React.CSSProperties}>
      <div className="equipment-identity">
        <div className="equipment-portrait">
          {portrait && <img src={portrait} width={80} height={80} alt="" />}
          {badge && <img src={badge} width={30} height={30} alt="" />}
        </div>
        <strong>{character.name}</strong>
        <span>{race?.name} {cls?.name}</span>
      </div>
      {attributes && <dl>{attributeNames.map(key => {
        const value = attributes[key];
        return value != null && <div key={key}><dt>{key}</dt><dd>{value.toLocaleString()}</dd></div>;
      })}</dl>}
    </div>
  );
}

export default function CharacterEquipment({ character, dataset }: { character: CharacterProfile; dataset: Dataset }) {
  const equipment = equippedItems(character.equipment);
  // Older exports scanned 1..19 in order and skipped holes. Only a full list preserves positions.
  const ids = !equipment && Array.isArray(character.equippedGear) ? character.equippedGear
    .filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 19) : [];
  const complete = ids.length === 19;
  const legacy: EquippedItem[] = ids.map((id, i) => ({ id, slot: complete ? i + 1 : -i - 1 }));
  const items = new Map((equipment ?? legacy).map(item => [item.slot, item]));
  const [active, setActive] = useState<{ slot: number; button: HTMLButtonElement }>();
  const tipId = useId();
  const { refs, floatingStyles } = useFloating({
    elements: { reference: active?.button }, strategy: "fixed", placement: "right", whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ fallbackPlacements: ["left", "top", "bottom"] }), shift({ padding: 8, crossAxis: true })],
  });
  const timer = useRef<number | undefined>(undefined);
  const cancelClose = () => window.clearTimeout(timer.current);
  const closeSoon = () => {
    cancelClose();
    timer.current = window.setTimeout(() => setActive(undefined), 120);
  };
  useEffect(() => {
    if (!active) return;
    const dismiss = (event: PointerEvent) => {
      if (!active.button.contains(event.target as Node) && !refs.floating.current?.contains(event.target as Node)) setActive(undefined);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setActive(undefined); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      cancelClose();
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [active, refs.floating]);

  const slotButton = (slot: number) => {
    const item = items.get(slot);
    const label = slots[slot];
    const Glyph = weapons.includes(slot) ? Swords : Shield;
    if (!item) return (
      <div className="equipment-slot empty" key={slot}>
        <span className="equipment-icon"><Glyph size={16} /></span>
        <span><small>{label}</small>Empty</span>
      </div>
    );
    const detail = detailsFor(item, dataset.items);
    const open = (button: HTMLButtonElement) => {
      cancelClose();
      setActive({ slot, button });
    };
    return (
      <button key={slot} type="button" className="equipment-slot" data-quality={detail.quality}
        aria-describedby={active?.slot === slot ? tipId : undefined}
        onPointerEnter={event => { if (event.pointerType === "mouse") open(event.currentTarget); }}
        onPointerLeave={event => { if (event.pointerType === "mouse") closeSoon(); }}
        onFocus={event => open(event.currentTarget)} onBlur={closeSoon} onClick={event => open(event.currentTarget)}>
        <span className="equipment-icon">
          <ItemIcon itemId={item.id} texture={textureFor(item.icon)} />
          <Glyph size={16} />
        </span>
        <span>{label && <small>{label}</small>}<strong>{detail.name}</strong></span>
      </button>
    );
  };
  const hovered = active && items.get(active.slot);
  if (!equipment && !legacy.length) return null;
  return (
    <section className="character-equipment" aria-label="Equipment">
      <header>
        <h3 className="eyebrow">Equipment</h3>
        <span>{items.size} equipped at last sync</span>
      </header>
      {!equipment && <p className="muted small">This profile only saved item IDs. Update the addon and sync again or paste a new <code>/qr profile</code> to see {complete ? "item details and stats" : "slots and stats"}.</p>}
      {equipment || complete ? (
        <div className="equipment-sheet">
          <div className="equipment-left">{left.map(slotButton)}</div>
          <Portrait character={character} dataset={dataset} />
          <div className="equipment-right">{right.map(slotButton)}</div>
          <div className="equipment-weapons">{weapons.map(slotButton)}</div>
        </div>
      ) : (
        <div className="equipment-legacy">{legacy.map(item => slotButton(item.slot))}</div>
      )}
      {hovered && createPortal(
        <div className="equipment-tooltip" id={tipId} role="tooltip" ref={refs.setFloating} style={floatingStyles}
          onPointerEnter={cancelClose} onPointerLeave={closeSoon}>
          <ItemCard id={hovered.id} item={detailsFor(hovered, dataset.items)} texture={textureFor(hovered.icon)} equipped />
        </div>, document.body,
      )}
    </section>
  );
}
