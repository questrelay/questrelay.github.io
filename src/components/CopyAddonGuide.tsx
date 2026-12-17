import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Clipboard, Copy, X } from "lucide-react";
import { addonStringParts } from "../core/addon";
import { copyAddonGuide } from "../core/desktop";
import type { Guide, GuideProgress } from "../core/types";
import { useApp } from "../state";
import { Button } from "./ui";

export function CopyAddonGuide({ guide, progress, small }: { guide: Guide; progress?: GuideProgress; small?: boolean }) {
  const { dataset, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState<{ game: string; full: string }>();
  async function copy() {
    if (!dataset) return;
    setBusy(true);
    try {
      const strings = await copyAddonGuide(guide, dataset, progress);
      if (strings) setCopies(strings);
      else notify("Addon string copied. In game, type /qr import and paste it.", "success");
    } catch {
      notify("Could not copy to the clipboard.", "error");
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Button variant={small ? "ghost" : "secondary"} size={small ? "sm" : "md"} disabled={busy || !dataset}
      onClick={copy} icon={small ? <Copy size={14} /> : <Clipboard size={16} />}>
      {busy ? "Preparing…" : small ? "Addon string" : "Copy addon string"}
    </Button>
    {copies && <GuideCopies copies={copies} onClose={() => setCopies(undefined)} />}
  </>;
}

function GuideCopies({ copies, onClose }: { copies: { game: string; full: string }; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"game" | "full">("game");
  const [part, setPart] = useState<number>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const parts = useMemo(() => addonStringParts(copies[mode]), [copies, mode]);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function copy(next: typeof mode, index?: number) {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(index == null ? copies[next] : parts[index]);
      setMode(next);
      setPart(index);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <dialog ref={dialog} className="modal addon-route-dialog guide-copies" aria-label="Copy guide to WoW" onClose={onClose}>
    <div className="modal-head">
      <h2>Copy guide to WoW</h2>
      <button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
    </div>
    <div className="modal-body">
      <div role="status" className={error ? "panel-error" : "copy-status"}>
        {error ? "Copy failed. Try again." : part != null ? `Part ${part + 1} of ${parts.length} copied`
          : `${mode === "game" ? "Game" : "Full"} string copied · ${copies[mode].length.toLocaleString()} characters`}
      </div>
      <p>In WoW, type <code>/qr import</code>, paste the string and press <strong>Import</strong>.</p>
      <p className="muted small">Both copies include every step, path and note. Choose the full string to also recover the original character and planner settings through <code>/qr export</code>.</p>
      <div className="copy-buttons">
        {(["game", "full"] as const).map(key =>
          <Button key={key} size="sm" disabled={busy} variant={mode === key ? "primary" : "secondary"}
            onClick={() => copy(key)}>Copy {key} string · {copies[key].length.toLocaleString()}</Button>)}
      </div>
      {parts.length > 1 && <>
        <h3>Having trouble pasting?</h3>
        <p className="muted small">With addon 0.0.101 or newer, press <strong>Clear</strong> once. Copy and paste each part of the {mode} string into the same window in order. Press <strong>Import</strong> after the last part.</p>
        <div className="copy-buttons">
          {parts.map((_, i) => <Button key={i} size="sm" variant={part === i ? "primary" : "secondary"}
            disabled={busy} onClick={() => copy(mode, i)} icon={part === i && <Check size={14} />}>Copy part {i + 1}</Button>)}
        </div>
      </>}
    </div>
  </dialog>;
}
