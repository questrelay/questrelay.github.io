import { useState } from "react";
import { Clipboard, Copy } from "lucide-react";
import { copyAddonGuide } from "../core/desktop";
import type { Guide, GuideProgress } from "../core/types";
import { useApp } from "../state";
import { Button } from "./ui";

export function CopyAddonGuide({ guide, progress, small }: { guide: Guide; progress?: GuideProgress; small?: boolean }) {
  const { dataset, notify } = useApp();
  const [busy, setBusy] = useState(false);
  async function copy() {
    if (!dataset) return;
    setBusy(true);
    try {
      await copyAddonGuide(guide, dataset, progress);
      notify("Addon string copied. In WoW, type /qr import, paste once and press Import.", "success");
    } catch {
      notify("Could not copy to the clipboard.", "error");
    } finally {
      setBusy(false);
    }
  }
  return <Button variant={small ? "ghost" : "secondary"} size={small ? "sm" : "md"} disabled={busy || !dataset}
    onClick={copy} icon={small ? <Copy size={14} /> : <Clipboard size={16} />}>
    {busy ? "Preparing…" : small ? "Addon string" : "Copy addon string"}
  </Button>;
}
