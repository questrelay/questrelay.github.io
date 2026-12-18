import { GUIDE_ADDON_VERSION } from "../core/addon";
import { version as appVersion } from "../../package.json";
import projectNotice from "../../NOTICE.md?raw";
import { useState } from "react";
import { useApp } from "../state";
import {
  addonStatus as fetchStatus,
  confirmAction,
  detectWowFolder,
  downloadText,
  installGuideAddonFiles,
  isDesktop,
  openPath,
  pickTextFile,
  pickWowFolder,
  saveTextFile,
} from "../core/desktop";
import { defaultSettings } from "../core/guide";
import { readLibrary, withLibraryLock } from "../core/libraryTransactions";
import { exportBackup, importBackup, loadCharacterLocations, loadOtherProfiles, loadProfile, loadSettings, resetAll } from "../core/storage";
import { Badge, Button, Card, Field, PageHeader, SectionTitle, Tabs, TextInput } from "../components/ui";
import type { AppSettings } from "../core/types";
import { CheckCircle2, Download, FolderOpen, HardDrive, Info, Moon, RefreshCw, RotateCcw, Save, Shield, Sun, Upload } from "lucide-react";

const downloadableNotice = projectNotice.replace(
  /\]\(((?:public|docs)\/[^)]+)\)/g,
  "](https://github.com/questrelay/questrelay.github.io/blob/main/$1)",
);

export function SettingsPage() {
  const {
    dataset, settings, setSettings, addon, addonBusy, refreshAddon, syncAddon, guides, restoreBackup,
    notify, navigate,
  } = useApp();
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"general" | "data">("general");
  const desktop = isDesktop();

  if (!dataset) return null;

  const update = (patch: Partial<AppSettings>) => setSettings({ ...settings, ...patch });

  const browse = async () => {
    const dir = await pickWowFolder(settings.wowDir);
    if (dir) {
      update({ wowDir: dir });
      const status = await fetchStatus(dir);
      notify(status.found ? "WoW folder found." : status.message, status.found ? "success" : "error");
      await refreshAddon();
    }
  };

  const install = async () => {
    setBusy(true);
    try {
      const result = await installGuideAddonFiles(settings.wowDir || undefined);
      if (result.installed) {
        update({ addonInstalled: true, addonVersion: GUIDE_ADDON_VERSION });
        notify("Addon installed.", "success");
      } else {
        notify(result.message, "info");
      }
      await refreshAddon();
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const backup = async () => {
    try {
      const text = await withLibraryLock(() => {
        const { guides, active, progress } = readLibrary();
        return exportBackup(loadSettings(defaultSettings()), guides, active, progress, loadProfile(), loadCharacterLocations(), loadOtherProfiles());
      });
      await saveTextFile("questrelay-backup.json", text, [{ name: "Quest Relay backup", extensions: ["json"] }]);
    } catch (error) {
      notify(`Could not export the backup. ${String(error)}`, "error");
    }
  };

  const restore = async () => {
    try {
      const text = await pickTextFile([{ name: "Quest Relay backup", extensions: ["json"] }]);
      if (text === null) return;
      if (!text.trim()) throw new Error("The backup file is empty.");
      const data = importBackup(text);
      if (await restoreBackup(data)) notify("Backup restored.", "success");
    } catch (error) {
      notify(String(error), "error");
    }
  };

  const clear = async () => {
    if (!await confirmAction("Delete all guides, progress, profiles, saved character locations and settings from this app? This cannot be undone.")) return;
    try {
      await withLibraryLock(resetAll);
    } catch {
      notify("Could not clear local data.", "error");
      return;
    }
    window.location.hash = desktop ? "#/setup" : "#/dashboard";
    window.location.reload();
  };

  const themeOptions = [
    { value: "midnight" as const, label: "Midnight", icon: <Moon size={15} /> },
    { value: "slate" as const, label: "Slate", icon: <HardDrive size={15} /> },
    { value: "parchment" as const, label: "Parchment", icon: <Sun size={15} /> },
  ];

  return (
    <div className="page settings-page">
      <PageHeader title="Settings" />
      <Tabs value={section} onChange={setSection} idPrefix="settings" label="Settings sections"
        options={[{ value: "general", label: "General" }, { value: "data", label: "Data & backups" }]} />
      <div id="settings-panel-general" role="tabpanel" aria-labelledby="settings-tab-general" hidden={section !== "general"}
        className="management-panel settings-grid" tabIndex={0}>
        <Card className="settings-card">
          <SectionTitle title="Game & addon" />
          {desktop ? (
            <>
              <Field label="World of Warcraft folder" hint="The folder containing the Forever client." htmlFor="wow-dir">
                <div className="row">
                  <TextInput id="wow-dir" value={settings.wowDir} onChange={(e) => update({ wowDir: e.target.value })} placeholder="C:\Program Files (x86)\World of Warcraft" />
                  <Button onClick={browse} icon={<FolderOpen size={15} />}>Browse</Button>
                  <Button variant="ghost" onClick={async () => {
                    const dir = await detectWowFolder();
                    if (dir) await update({ wowDir: dir });
                  }}>Detect</Button>
                </div>
              </Field>
              <div className="settings-status-row">
                <div className={`status-line ${addon?.found ? "ok" : "warn"}`}>
                  {addon?.found ? <CheckCircle2 size={16} /> : <Info size={16} />}
                  <span>{addon?.message ?? "Checking the folder…"}</span>
                </div>
                <Badge tone={addon?.addonInstalled ? "green" : "gold"}>{addon?.addonInstalled ? "Addon installed" : "Addon not installed"}</Badge>
              </div>
              <div className="settings-actions">
                <Button variant="primary" onClick={install} disabled={busy || !settings.wowDir} icon={<Download size={15} />}>{busy ? "Installing…" : "Install / update addon"}</Button>
                <Button variant="secondary" onClick={() => syncAddon()} disabled={!guides.length} icon={<Upload size={15} />}>Write guides to game</Button>
                <Button variant="ghost" onClick={() => refreshAddon()} disabled={addonBusy} icon={<RefreshCw size={15} />}>Refresh</Button>
                <Button variant="ghost" onClick={() => (addon?.client ?? settings.wowDir) && openPath(`${addon?.client ?? settings.wowDir}\\Interface\\AddOns`)} icon={<FolderOpen size={15} />}>Open AddOns</Button>
              </div>
              <p className="muted small">If the game is running, restart it once after installing so it sees the new addon folder.</p>
            </>
          ) : (
            <div className="settings-browser">
              <Badge tone="blue">Browser mode</Badge>
              <p className="muted">Generate and export guides here. The desktop app also writes guides to the game and syncs your character.</p>
            </div>
          )}
        </Card>

        <Card className="settings-card">
          <SectionTitle title="Appearance" />
          <Field label="Theme">
            <div className="theme-grid">
              {themeOptions.map((option) => (
                <button key={option.value} type="button" aria-pressed={settings.theme === option.value} className={`theme-choice${settings.theme === option.value ? " active" : ""}`} onClick={() => { update({ theme: option.value }); document.documentElement.dataset.theme = option.value; }}>
                  <span className={`theme-swatch ${option.value}`} />
                  <span>{option.icon} {option.label}</span>
                </button>
              ))}
            </div>
          </Field>
          <p className="muted small">Language: English</p>
        </Card>
      </div>
      <div id="settings-panel-data" role="tabpanel" aria-labelledby="settings-tab-data" hidden={section !== "data"}
        className="management-panel settings-grid" tabIndex={0}>
        <Card className="settings-card">
          <SectionTitle title="Game data" />
          <div className="data-facts">
            <div><span>Edition</span><strong>{dataset.meta.editionName}</strong></div>
            <div><span>Data build</span><strong>{new Date(dataset.meta.builtAt).toLocaleDateString()}</strong></div>
            <div><span>Quests</span><strong>{dataset.meta.counts.quests.toLocaleString()}</strong></div>
            <div><span>Zones</span><strong>{dataset.meta.counts.zones}</strong></div>
            <div><span>Dungeons</span><strong>{dataset.meta.counts.dungeons}</strong></div>
            <div><span>Factions</span><strong>{dataset.factions.length}</strong></div>
          </div>
          <div className="info-line"><Shield size={15} /><span>The app code uses the MIT license. <code>NOTICE.md</code> lists the game data sources and their license terms.</span></div>
          <div className="settings-actions">
            <Button variant="secondary" onClick={backup} icon={<Save size={15} />}>Export backup</Button>
            <Button variant="secondary" onClick={restore} icon={<Upload size={15} />}>Restore backup</Button>
          </div>
        </Card>

        <Card className="settings-card">
          <SectionTitle title="About Quest Relay" />
          <div className="about-block">
            <div className="about-mark" aria-hidden="true">QR</div>
            <div>
              <strong>Quest Relay {appVersion}</strong>
              <p className="muted small">A simpler way to see a World of Warcraft leveling journey: a route, a map, visible progress and a companion addon.</p>
            </div>
          </div>
          <div className="about-links">
            <button onClick={() => downloadText("NOTICE.md", downloadableNotice, "text/markdown")}>Attribution & data license</button>
            <button onClick={() => navigate("addon")}>Addon help</button>
          </div>
          <div className="danger-zone">
            <div><strong>Clear local data</strong><span>Guides, progress, profile, saved character locations and settings on this device.</span></div>
            <Button variant="danger" onClick={clear} icon={<RotateCcw size={15} />}>Reset everything</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
