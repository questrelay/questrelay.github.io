import { useState } from "react";
import { isAddonGuideString, parseProfileExport } from "../core/addon";
import type { CharacterProfile } from "../core/types";
import { useApp } from "../state";
import { Button } from "./ui";

export function AddonPaste({ id, onProfile, onCancel, onGuideOpened }: {
  id: string;
  onProfile?: (character: CharacterProfile) => void;
  onCancel?: () => void;
  onGuideOpened?: () => void;
}) {
  const { dataset, importAddonRoute, setProfile, navigate, notify } = useApp();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const isGuide = isAddonGuideString(text);

  async function submit() {
    if (pending || !dataset || !text.trim()) return;
    setPending(true);
    try {
      if (isGuide) {
        const guide = await importAddonRoute(text);
        onGuideOpened?.();
        navigate(`guide/${guide.id}`);
      } else {
        const profile = parseProfileExport(text, dataset);
        const result = await setProfile(profile);
        if (!result) return;
        setText("");
        onProfile?.(result.character);
        if (result.saved) notify(`Imported ${profile.name} · level ${profile.level}.`, "success");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Copy the whole string from WoW and try again.", "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <label className="muted small" htmlFor={id}>In WoW, copy the profile string with <code>/qr profile</code> to start a new guide, or use <code>/qr export</code> to open a saved guide.</label>
      <textarea id={id} className="text-area" rows={4} value={text} onChange={e => setText(e.target.value)}
        readOnly={pending} placeholder="Paste your profile or guide string here" spellCheck={false} />
      {isGuide && <p className="muted small" role="status">This guide will open with its saved steps and any exported progress.</p>}
      {!isGuide && onProfile && <p className="muted small">Visit dry outdoor ground once to record your usable mounts.</p>}
      <div className="row end">
        {onCancel && <Button size="sm" variant="ghost" disabled={pending} onClick={onCancel}>Cancel</Button>}
        <Button size={onCancel ? "sm" : "md"} variant="primary" disabled={pending || !text.trim()} onClick={submit}>
          {pending ? "Importing…" : isGuide ? "Import guide" : "Import profile"}
        </Button>
      </div>
    </>
  );
}
