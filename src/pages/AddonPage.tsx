import { useState } from "react";
import { useApp } from "../state";
import {
  addonStatus as fetchStatus,
  copyAddonGuide,
  downloadAddonZip,
  installGuideAddonFiles,
  isDesktop,
  openPath,
  pickWowFolder,
  saveTextFile,
} from "../core/desktop";
import { DATA_ADDON_TOC, GUIDE_ADDON_VERSION, crlf, guideToLua } from "../core/addon";
import { AddonPaste } from "../components/AddonPaste";
import { groundTravelPace } from "../core/guide";
import { farmPaceText } from "../core/farmPace";
import { prepareAddonGuides } from "../core/addonWalks";
import { questItemRequirements } from "../core/questItems";
import { Badge, Button, Card, EmptyState, PageHeader, SectionTitle, Tabs } from "../components/ui";
import { SourceCodeLink } from "../components/SourceCodeLink";
import { Clipboard, Download, FolderOpen, Gamepad2, PlugZap, RefreshCw, Star, Upload, UserRound } from "lucide-react";

export function AddonPage() {
  const { dataset, settings, setSettings, addon, addonBusy, refreshAddon, syncAddon, syncProfile, profile, characterLocation, guides, activeGuide, activeId, progressMap, notify, navigate } = useApp();
  const [section, setSection] = useState<"connection" | "profile" | "help">("connection");
  const [busy, setBusy] = useState(false);
  const desktop = isDesktop();

  if (!dataset) return null;
  const pace = profile && farmPaceText(dataset, profile);

  const browse = async () => {
    const dir = await pickWowFolder(settings.wowDir);
    if (dir) {
      setSettings({ ...settings, wowDir: dir });
      await fetchStatus(dir);
      refreshAddon();
    }
  };

  const installFiles = async () => {
    setBusy(true);
    try {
      const result = await installGuideAddonFiles(settings.wowDir || undefined);
      if (result.installed) {
        setSettings({ ...settings, addonInstalled: true, addonVersion: GUIDE_ADDON_VERSION });
        notify("Addon files installed. Restart the game once if needed.", "success");
        await refreshAddon();
      } else {
        notify(result.message, "info");
      }
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const copyGuide = async () => {
    if (!activeGuide) return;
    try {
      await copyAddonGuide(activeGuide, dataset, progressMap[activeGuide.id]);
      notify("Addon guide string copied. In game, type /qr import and paste it.", "success");
    } catch {
      notify("Could not copy to the clipboard.", "error");
    }
  };

  const downloadData = async () => {
    if (!activeGuide) return;
    const prepared = await prepareAddonGuides(guides, dataset);
    await saveTextFile("Guides.lua", guideToLua(prepared, activeId, progressMap, questItemRequirements(dataset)), [{ name: "Lua file", extensions: ["lua"] }]);
    await saveTextFile("QuestRelay_Data.toc", crlf(DATA_ADDON_TOC), [{ name: "TOC file", extensions: ["toc"] }]);
  };

  const downloadAddon = async () => {
    downloadAddonZip();
    notify("Downloaded the addon zip. Extract both folders into Interface/AddOns.", "success");
  };

  const openFolder = async () => {
    if (!settings.wowDir) {
      notify("Choose your World of Warcraft folder first.", "error");
      return;
    }
    const target = `${addon?.client ?? settings.wowDir}\\Interface\\AddOns`;
    try {
      await openPath(target);
    } catch {
      notify("Could not open the folder.", "error");
    }
  };

  return (
    <div className="page addon-page">
      <PageHeader
        title="Addon"
        actions={
          <>
            <Button variant="secondary" onClick={() => refreshAddon()} icon={<RefreshCw size={16} />} disabled={addonBusy}>Refresh</Button>
            <Button variant="primary" onClick={() => syncAddon()} icon={<Upload size={16} />} disabled={!guides.length}>Write guides to game</Button>
          </>
        }
      />

      <Tabs value={section} onChange={setSection} idPrefix="addon" label="Addon sections"
        options={[{ value: "connection", label: "Connection" }, { value: "profile", label: "Character profile" }, { value: "help", label: "Setup help" }]} />
      <div id="addon-panel-connection" role="tabpanel" aria-labelledby="addon-tab-connection" hidden={section !== "connection"}
        className="management-panel addon-grid" tabIndex={0}>
        <Card className={`addon-status-card${addon?.addonInstalled ? " ok" : ""}`}>
          <div className="addon-status-head">
            <span className="addon-status-icon"><PlugZap size={24} /></span>
            <div>
              <h2>{addon?.addonInstalled ? "Installed and ready" : desktop ? "Not installed yet" : "Browser mode"}</h2>
              <p className="muted small">{addon?.message ?? "Choose your WoW folder to check the addon."}</p>
            </div>
          </div>
          <div className="addon-facts">
            <div><span>Game folder</span><strong>{settings.wowDir || (desktop ? "Not set" : "Browser mode")}</strong></div>
            <div><span>Addon folder</span><strong>{settings.wowDir ? `${settings.wowDir}\\Interface\\AddOns` : "—"}</strong></div>
            <div><span>Data last written</span><strong>{addon?.dataWrittenAt ? new Date(addon.dataWrittenAt).toLocaleString() : "—"}</strong></div>
            <div><span>Profile</span><strong>{profile ? `${profile.name} · level ${profile.level}` : addon?.profileFound ? "Found" : "Not found"}</strong></div>
          </div>
          <div className="addon-actions">
            {desktop ? (
              <>
                <Button variant="primary" onClick={installFiles} disabled={busy || !settings.wowDir} icon={<Download size={16} />}>{busy ? "Installing…" : "Install / update addon"}</Button>
                <Button variant="secondary" onClick={browse} icon={<FolderOpen size={16} />}>Choose WoW folder</Button>
                <Button variant="ghost" onClick={openFolder} icon={<FolderOpen size={16} />}>Open AddOns</Button>
              </>
            ) : (
              <>
                <Button variant="primary" onClick={downloadAddon} icon={<Download size={16} />}>Download addon files</Button>
                <Button variant="secondary" onClick={downloadData} disabled={!activeGuide} icon={<Download size={16} />}>Download guide data</Button>
              </>
            )}
            <SourceCodeLink addon />
          </div>
        </Card>

        <Card className="addon-guide-card">
          <div className="card-head">
            <div><span className="eyebrow">Active guide</span><h2>{activeGuide?.name ?? "No active guide"}</h2></div>
            {activeGuide && <Badge tone="gold">{activeGuide.summary.targetLevel - activeGuide.character.level} levels</Badge>}
          </div>
          {activeGuide ? (
            <>
              <p className="muted small">{activeGuide.summary.questCount} quests · {activeGuide.steps.length} steps · {activeGuide.summary.zones.length} zones</p>
              <div className="addon-guide-actions">
                <Button variant="secondary" onClick={copyGuide} icon={<Clipboard size={16} />}>Copy addon string</Button>
                <Button variant="ghost" onClick={() => navigate(`guide/${activeGuide.id}`)} icon={<Gamepad2 size={16} />}>Open guide</Button>
              </div>
              <div className="command-block">
                <code>/qr</code><span>Show or hide the guide window</span>
                <code>/qr import</code><span>Paste an addon guide string</span>
                <code>/qr next</code><span>Go to the next step</span>
                <code>/qr done</code><span>Mark the current step done</span>
                <code>/qr profile</code><span>Open your profile for copying into the app</span>
                <code>/qr version</code><span>Show your addon version and any newer one detected</span>
              </div>
            </>
          ) : (
            <EmptyState icon={<Gamepad2 size={26} />} title="Create a guide first" action={<Button onClick={() => navigate("new")}>New guide</Button>}>
              The addon follows the active guide.
            </EmptyState>
          )}
        </Card>
      </div>

      <div id="addon-panel-help" role="tabpanel" aria-labelledby="addon-tab-help" hidden={section !== "help"}
        className="management-panel addon-help" tabIndex={0}>
        <Card>
          <SectionTitle title="Install the addon" />
          <ol className="install-steps">
            <li><span>1</span><div><strong>Choose the WoW folder</strong><p className="muted small">The folder that contains the Forever client and <code>Interface/AddOns</code>.</p></div></li>
            <li><span>2</span><div><strong>Install the addon</strong><p className="muted small">The app copies the guide addon and writes a small data addon with your guides.</p></div></li>
            <li><span>3</span><div><strong>Restart the game once</strong><p className="muted small">The client reads addon folders at startup. After that, guides update automatically.</p></div></li>
            <li><span>4</span><div><strong>Play</strong><p className="muted small">Type <code>/questrelay</code> or <code>/qr</code> in game. The guide shows the current step, the next ones and the compass.</p></div></li>
          </ol>
          <div className="addon-help-footer"><Button variant="ghost" onClick={() => navigate("settings")}>Open settings</Button></div>
        </Card>
      </div>
      <div id="addon-panel-profile" role="tabpanel" aria-labelledby="addon-tab-profile" hidden={section !== "profile"}
        className="management-panel addon-profile" tabIndex={0}>
        <Card>
          <SectionTitle
            title="Character profile"
            hint="Import character progress and bag contents from the game. Open a flight map in game to include the routes that master offers."
            action={profile ? <Button size="sm" variant="ghost" onClick={() => navigate("reputation")} icon={<Star size={14} />}>Reputation</Button> : undefined}
          />
          {desktop ? (
            <>
              <div className="profile-sync-card">
                <span className="profile-sync-icon"><UserRound size={22} /></span>
                <div>
                  <strong>{profile ? `${profile.name} · level ${profile.level}` : "No profile yet"}</strong>
                  <span className="muted small">{profile ? `${profile.questsDone.length} completed quests · ${profile.questLog.length} in log · ${profile.professions.length} professions · ${profile.reputations?.length ?? 0} factions` : "Log in once with the addon installed, then sync."}</span>
                </div>
                <Button variant="secondary" onClick={() => syncProfile()} icon={<RefreshCw size={15} />}>Sync now</Button>
              </div>
              <p className="muted small">The app reads <code>WTF/Account/.../SavedVariables/QuestRelay_Guide.lua</code> every 45 seconds while it is open.</p>
            </>
          ) : (
            <AddonPaste id="addon-profile-paste" />
          )}
          {profile && (
            <div className="profile-facts">
              <div><span>Level</span><strong>{profile.level}</strong></div>
              <div><span>Last known location</span><strong>{characterLocation(profile) ?? "Unknown"}</strong></div>
              {profile.hearth && <div><span>Hearthstone</span><strong>{profile.hearth}</strong></div>}
              <div><span>Quests done</span><strong>{profile.questsDone.length}</strong></div>
              <div><span>In log</span><strong>{profile.questLog.length}</strong></div>
              <div><span>Reputation</span><strong>{profile.reputations?.length ?? 0} factions</strong></div>
              <div><span>Bag contents</span><strong>{profile.bagItems
                ? `${Object.keys(profile.bagItems).length} item types` : "Awaiting bag scan"}</strong></div>
              <div><span>Ground travel</span><strong>{groundTravelPace(dataset, profile)}</strong></div>
              {pace && <div><span>Solo farming</span><strong>{pace}</strong></div>}
              <div><span>Flight points</span><strong>{profile.flightPoints
                ? `${profile.flightPoints.known.length} known · ${profile.flightPoints.unavailable.length} unavailable`
                : "Awaiting flight map"}</strong></div>
            </div>
          )}
        </Card>
      </div>

    </div>
  );
}
