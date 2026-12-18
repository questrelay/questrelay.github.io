import * as Select from "@radix-ui/react-select";
import type { KeyboardEventHandler, ReactNode } from "react";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { characterIcon } from "../core/characterIcons";

export function CharacterSelect({ kind, value, options, onChange }: {
  kind: "race" | "class";
  value: number;
  options: { id: number; name: string }[];
  onChange: (id: number) => void;
}) {
  return (
    <CharacterMenu id={`character-${kind}`} label={kind === "race" ? "Race" : "Class"}
      placeholder={kind === "race" ? "Choose a race" : "Choose a class"}
      value={String(value)} onChange={id => onChange(Number(id))}
      options={options.map(({ id, name }) => {
        const icon = characterIcon(kind, id);
        return {
          value: String(id), text: name,
          content: <span className="character-select-choice">
            {icon && <img src={icon} alt="" width={24} height={24} />}
            {name}
          </span>,
        };
      })} />
  );
}

export function CharacterMenu({ id, label, placeholder, value, options, onChange, onKeyDown }: {
  id?: string;
  label: string;
  placeholder: string;
  value: string;
  options: { value: string; text: string; content: ReactNode }[];
  onChange: (value: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}) {
  return (
    <Select.Root value={options.some(option => option.value === value) ? value : ""} disabled={options.length === 0}
      onValueChange={onChange}>
      <Select.Trigger id={id} aria-label={label} className="select character-select" onKeyDown={onKeyDown}>
        <Select.Value placeholder={placeholder} />
        <Select.Icon asChild><ChevronDown size={15} aria-hidden="true" /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="character-select-menu" position="popper" sideOffset={4} collisionPadding={8} aria-label={label}>
          <Select.ScrollUpButton className="character-select-scroll"><ChevronUp size={16} /></Select.ScrollUpButton>
          <Select.Viewport>
            {options.map(({ value, text, content }) => (
              <Select.Item key={value} value={value} textValue={text} className="character-select-option">
                <Select.ItemText>{content}</Select.ItemText>
                <Select.ItemIndicator asChild><Check size={16} aria-hidden="true" /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="character-select-scroll"><ChevronDown size={16} /></Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
