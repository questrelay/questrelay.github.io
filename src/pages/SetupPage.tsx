import { GUIDE_ADDON_VERSION } from "../core/addon";
import { useEffect, useState } from "react";
import { useApp } from "../state";
import { CharacterEditor } from "../components/CharacterEditor";
import { SourceCodeLink } from "../components/SourceCodeLink";
import { Button, ProgressBar, TextInput } from "../components/ui";
import { addonStatus as fetchStatus, detectWowFolder, installGuideAddonFiles, pickWowFolder } from "../core/desktop";
import { emptyCharacter } from "../core/guide";
import { routeTargetLevel } from "../core/data";
import type { AppSettings, CharacterProfile } from "../core/types";
import { CheckCircle2, ChevronLeft, ChevronRight, Compass, Download, FolderOpen, Map, PlugZap, Sparkles, UserRound } from "lucide-react";

const STEPS = [
  { id: "welcome", label: "Welcome", icon: <Sparkles size={17} /> },
  { id: "game", label: "Game folder", icon: <FolderOpen size={17} /> },
  { id: "addon", label: "Addon", icon: <PlugZap size={17} /> },
  { id: "character", label: "Character", icon: <UserRound size={17} /> },
  { id: "ready", label: "Ready", icon: <Compass size={17} /> },
];

export function SetupPage() {
  const { dataset, settings, setSettings, profile, setProfile, addon, refreshAddon, navigate, notify, guides } = useApp();
  const [step, setStep] = useState(0);
  const [character, setCharacter] = useState<CharacterProfile>(() => profile ?? emptyCharacter(1, 1, 1));
  const [requestedTarget, setTargetLevel] = useState(settings.setupTargetLevel);
  const targetLevel = routeTargetLevel(character.level, requestedTarget);
  const [installBusy, setInstallBusy] = useState(false);

  useEffect(() => {
    if (settings.wowDir) return;
    let cancelled = false;
    void detectWowFolder().then(dir => {
      if (dir && !cancelled) void setSettings({ ...settings, wowDir: dir });
    });
    return () => { cancelled = true; };
  }, [setSettings, settings]);

  if (!dataset) return null;

  const update = (patch: Partial<AppSettings>) => setSettings({ ...settings, ...patch });

  const finish = async (goNew: boolean) => {
    if (character.name.trim() && !await setProfile(character)) return;
    if (!await update({ onboardingDone: true, setupTargetLevel: targetLevel })) return;
    navigate(goNew ? "new" : "dashboard");
  };

  const installAddon = async () => {
    setInstallBusy(true);
    try {
      const result = await installGuideAddonFiles(settings.wowDir || undefined);
      if (result.installed) {
        update({ addonInstalled: true, addonVersion: GUIDE_ADDON_VERSION });
        notify("Guide addon installed. Restart the game once if it is running.", "success");
        await refreshAddon();
      } else {
        notify(result.message, "info");
      }
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setInstallBusy(false);
    }
  };

  const browse = async () => {
    const dir = await pickWowFolder(settings.wowDir);
    if (dir) {
      update({ wowDir: dir });
      const status = await fetchStatus(dir);
      notify(status.found ? "World of Warcraft folder found." : status.message, status.found ? "success" : "error");
      refreshAddon();
    }
  };

  return (
    <div className="setup-screen">
      <div className="setup-ambient" />
      <header className="setup-topbar">
        <div className="brand large">
          <span className="brand-mark"><Compass size={24} strokeWidth={1.7} /></span>
          <span className="brand-text"><strong>Quest</strong>{" "}<span>Relay</span></span>
        </div>
        <div className="row wrap setup-topbar-actions">
          <SourceCodeLink />
          <button className="skip-link" onClick={() => finish(false)}>Skip setup</button>
        </div>
      </header>

      <main className="setup-layout">
        <aside className="setup-rail">
          <div className="setup-kicker">First run</div>
          <h1>Set up Quest Relay</h1>
          <ol className="setup-steps">
            {STEPS.map((item, index) => (
              <li key={item.id} className={`${index === step ? "active" : ""}${index < step ? " done" : ""}`}>
                <button aria-current={index === step ? "step" : undefined} onClick={() => setStep(index)}>
                  <span className="setup-step-icon">{index < step ? <CheckCircle2 size={17} /> : item.icon}</span>
                  <span>{item.label}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="setup-progress">
            <ProgressBar value={(step + 1) / STEPS.length} />
            <span className="muted small">Step {step + 1} of {STEPS.length}</span>
          </div>
        </aside>

        <section className="setup-card">
          {step === 0 && (
            <div className="setup-panel welcome-panel">
              <span className="eyebrow"><Sparkles size={14} /> Welcome</span>
              <h2>Plan the route. Play the game.</h2>
              <p className="lead">
                Quest Relay turns the Forever quest world into a visual, personal leveling route. Set a character,
                choose how you like to play, and follow the map in game.
              </p>
              <div className="welcome-feature-grid">
                <div><Map size={20} /><strong>A route you can see</strong><span>Every zone, quest and level on one map.</span></div>
                <div><Compass size={20} /><strong>Progress that makes sense</strong><span>Level, XP, steps and what comes next.</span></div>
                <div><PlugZap size={20} /><strong>Works in game</strong><span>The companion addon follows the route with you.</span></div>
              </div>
              <div className="setup-note">
                <strong>WoW Forever, levels 1–60.</strong>{" "}
                The first version focuses on Forever. Classic and TBC can come later.
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="setup-panel">
              <span className="eyebrow"><FolderOpen size={14} /> Game folder</span>
              <h2>Where is World of Warcraft?</h2>
              <p className="muted">The desktop app uses this folder to install the addon and read your character profile.</p>
              <label className="field">
                <span>World of Warcraft folder</span>
                <div className="row">
                  <TextInput value={settings.wowDir} onChange={(e) => update({ wowDir: e.target.value })} placeholder="C:\Program Files (x86)\World of Warcraft" />
                  <Button onClick={browse} icon={<FolderOpen size={16} />}>Browse</Button>
                </div>
              </label>
              <div className={`status-line ${settings.wowDir ? "ok" : "warn"}`}>
                {settings.wowDir ? <CheckCircle2 size={16} /> : <Compass size={16} />}
                <span>{settings.wowDir ? "Folder set. The app will look for the Forever client and the addon inside it." : "You can also finish this later in Settings."}</span>
              </div>
              <div className="setup-inline-actions">
                <Button variant="ghost" onClick={async () => {
                  const dir = await detectWowFolder();
                  if (dir) await update({ wowDir: dir });
                }}>Detect automatically</Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="setup-panel">
              <span className="eyebrow"><PlugZap size={14} /> Addon</span>
              <h2>Bring the route into the game.</h2>
              <p className="muted">The addon shows the current step, next steps, a compass and a progress bar.</p>
              <div className="status-line ok">
                <PlugZap size={16} />
                <span>{addon?.addonInstalled ? "Quest Relay Guide is installed." : addon?.found === false ? "Choose a valid WoW folder first." : "Ready to install the guide addon files."}</span>
              </div>
              <div className="setup-inline-actions">
                <Button variant="primary" icon={<Download size={16} />} onClick={installAddon} disabled={installBusy || !settings.wowDir}>
                  {installBusy ? "Installing…" : "Install addon files"}
                </Button>
                <Button variant="ghost" onClick={() => refreshAddon()}>Refresh status</Button>
              </div>
              <div className="setup-note">
                <strong>One-time step.</strong> If the game is already running, restart it once so it finds the new addon folder. The app keeps it updated afterwards.
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="setup-panel">
              <span className="eyebrow"><UserRound size={14} /> Character</span>
              <h2>Who is leveling?</h2>
              <p className="muted">Set the character you want to plan for. If you already have one in game, import it and the route starts from its level, quests and location.</p>
              <CharacterEditor character={character} onChange={setCharacter} targetLevel={targetLevel} onTargetChange={setTargetLevel}
                onGuideOpened={() => update({ onboardingDone: true })} />
            </div>
          )}

          {step === 4 && (
            <div className="setup-panel">
              <span className="eyebrow"><CheckCircle2 size={14} /> Ready</span>
              <h2>You are set.</h2>
              <p className="muted">Here is what the app knows. You can change everything later in Settings.</p>
              <div className="ready-list">
                <div><span className="ready-check">{settings.wowDir ? <CheckCircle2 size={18} /> : <Compass size={18} />}</span><div><strong>Game folder</strong><span>{settings.wowDir || "Not set"}</span></div></div>
                <div><span className="ready-check">{addon?.addonInstalled ? <CheckCircle2 size={18} /> : <Compass size={18} />}</span><div><strong>Addon</strong><span>{addon?.addonInstalled ? "Installed" : "Install it from the Addon page anytime"}</span></div></div>
                <div><span className="ready-check">{character.name ? <CheckCircle2 size={18} /> : <Compass size={18} />}</span><div><strong>Character</strong><span>{character.name} · level {character.level} to {targetLevel}</span></div></div>
                <div><span className="ready-check">{guides.length ? <CheckCircle2 size={18} /> : <Compass size={18} />}</span><div><strong>First guide</strong><span>{guides.length ? `${guides.length} guide${guides.length === 1 ? "" : "s"} ready` : "Create it next — it only takes a moment"}</span></div></div>
              </div>
              <div className="ready-actions">
                <Button variant="primary" size="lg" onClick={() => finish(true)} icon={<Sparkles size={17} />}>Create my first guide</Button>
                <Button variant="ghost" size="lg" onClick={() => finish(false)}>Go to dashboard</Button>
              </div>
              <p className="muted small">Tip: you can paste your profile or import a character from the addon on the character step.</p>
            </div>
          )}

          <div className="setup-nav">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} icon={<ChevronLeft size={16} />}>Back</Button>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
                Continue <ChevronRight size={16} />
              </Button>
            ) : (
              <Button variant="primary" onClick={() => finish(false)}>Finish setup</Button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
