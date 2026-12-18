import { useEffect, useRef } from "react";
import { CharacterContent } from "./CharacterPage";
import { journeyPath, rosterSnapshot, type JourneySection } from "../core/characterRoster";
import { auctionStandingOutlook } from "../core/auctionStandings";
import { profileForGuide, useApp } from "../state";
import { GuideMapCard } from "../components/MapView";
import { FarmStanding } from "../components/FarmStanding";
import { SourceCodeLink } from "../components/SourceCodeLink";
import {
  currentStep,
  displayedProgress,
  formatDuration,
  formatNumber,
  formatXp,
  guideLevelProgress,
  markStep,
  nextSteps,
  progressFraction,
} from "../core/guide";
import { classInfo, raceInfo, zoneName } from "../core/data";
import { isDesktop } from "../core/desktop";
import { Badge, Button, Card, EmptyState, PageHeader, ProgressBar, Ring, Stat, Tabs } from "../components/ui";
import { LevelCurveChart, XpBreakdown } from "../components/GuideCharts";
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Download,
  Map,
  MapPin,
  PlusCircle,
  RefreshCw,
  Route,
  Sparkles,
  Swords,
  Timer,
  UserRound,
} from "lucide-react";
import type { GuideStep } from "../core/types";

export function JourneyPage({ guideId, tab }: { guideId?: string; tab: JourneySection }) {
  const { dataset, guides, roster, activeGuide, progressMap, profile: syncedProfile, characterLocation, updateProgress,
    setActiveId, navigate, syncProfile, addon } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!guideId) return;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [guideId]);

  if (!dataset) return null;
  // Browsing another character must not change the guide the addon is following.
  const guide = guideId ? guides.find(g => g.id === guideId) : activeGuide;
  if (!guide) return guideId ? (
    <div className="page"><EmptyState title="Guide not found" icon={<Map size={24} />}
      action={<Button onClick={() => navigate("guides")}>My guides</Button>}>
      This guide is no longer in your library.
    </EmptyState></div>
  ) : <WelcomePage />;

  const entry = roster.find(row => row.guides.includes(guide));
  const profile = profileForGuide(guides, entry?.profile ?? null, guide);
  const character = entry ? rosterSnapshot(entry) : guide.character;
  const progress = displayedProgress(guide, progressMap[guide.id], character);
  const cls = classInfo(dataset, guide.character.class);
  const race = raceInfo(dataset, guide.character.race);
  const current = currentStep(guide, progress);
  const upcoming = nextSteps(guide, progress, 4);
  const fraction = progressFraction(guide, progress);
  const levelInfo = guideLevelProgress(dataset, guide, progress);
  const level = levelInfo.level;
  const stepLevel = current?.level ?? guide.summary.startLevel;
  const ahead = level - stepLevel;
  const doneSteps = progress.completed.length;
  const zoneCount = guide.summary.zones.length;
  const reputations = guide.summary.reputations ?? [];
  const outlook = auctionStandingOutlook(guide);
  const nextZone = current?.zoneName ?? zoneName(dataset, guide.steps[0]?.zone);

  const complete = (step: GuideStep, done: boolean) => {
    updateProgress(guide.id, (p) => markStep(p, guide, step.id, done));
  };

  return (
    <div className="page dashboard-page">
      <PageHeader
        headingRef={heading}
        eyebrow={[`${race?.name ?? "Adventurer"} ${cls?.name ?? ""}`, guide.character.realm ?? profile?.realm].filter(Boolean).join(" · ")}
        title={character.name}
        subtitle={
          <span>
            <strong>{guide.name}</strong>
            {tab !== "character" && <> · {formatDuration(guide.summary.estimatedMinutes)} estimated</>}
            {" · "}Last known location: {characterLocation(character) ?? "Unknown"}
          </span>
        }
        actions={
          <>
            {entry && entry.guides.length > 1 && (
              <select className="select dashboard-guide-picker" aria-label="Character guide" value={guide.id}
                onChange={event => navigate(journeyPath(event.target.value, tab))}>
                {entry.guides.map(g => <option key={g.id} value={g.id}>
                  {g.name}{g.id === activeGuide?.id ? " · Active" : ""}
                </option>)}
              </select>
            )}
            {profile?.source === "addon" && profile === syncedProfile && <Badge tone="green"><CheckCircle2 size={12} /> Synced · level {profile.level}</Badge>}
            <Button variant="secondary" onClick={() => navigate("guides")} icon={<Map size={16} />}>My guides</Button>
            {guide.id !== activeGuide?.id && <Button variant="primary" onClick={() => setActiveId(guide.id)}>Follow this guide</Button>}
          </>
        }
      />

      <Tabs value={tab} onChange={next => { if (next !== tab) navigate(journeyPath(guide.id, next)); }}
        label="Character and journey" idPrefix="dashboard" options={[
        { value: "journey", label: "Journey", icon: <Route size={16} /> },
        { value: "character", label: "Character", icon: <UserRound size={16} /> },
        { value: "map", label: "Map", icon: <Map size={16} /> },
        { value: "insights", label: "Insights", icon: <BarChart3 size={16} /> },
      ]} />
      <div key={tab} id={`dashboard-panel-${tab}`} role="tabpanel" aria-labelledby={`dashboard-tab-${tab}`} tabIndex={0} className="tab-panel dashboard-panel">
      {tab === "journey" && <div className="dashboard-hero">
        <Card className="journey-card">
          <div className="journey-top">
            <div>
              <span className="eyebrow">Journey progress</span>
              <h2>{nextZone ? `Next: ${nextZone}` : "Route complete"}</h2>
              <p className="muted small">{doneSteps} of {guide.steps.length} steps · level {level} of {guide.summary.targetLevel}</p>
            </div>
            <Ring value={fraction} size={84} stroke={7}>
              <strong>{Math.round(fraction * 100)}%</strong>
              <span className="muted small">steps</span>
            </Ring>
          </div>
          <div className="journey-bars">
            <ProgressBar value={fraction} label="Guide steps" showValue tone="gold" />
            <div className="level-progress">
              <div className="level-progress-head">
                <span>Level {level}</span>
                <span className="muted small">{formatNumber(levelInfo.xp)} / {formatNumber(levelInfo.needed)} XP</span>
                <span className="muted small">Target {guide.summary.targetLevel}</span>
              </div>
              <ProgressBar value={levelInfo.fraction} tone="blue" />
            </div>
          </div>
          <div className="journey-stats">
            <Stat label="Quests" value={formatNumber(guide.summary.questCount)} hint="in this guide" tone="gold" />
            <Stat label="Zones" value={zoneCount} hint="on the route" tone="blue" />
            <Stat label="Play time" value={formatDuration(guide.summary.estimatedMinutes)} hint="estimate" tone="green" />
            <Stat
              label="Level vs guide"
              value={ahead === 0 ? "0" : ahead > 0 ? `+${ahead}` : `${ahead}`}
              hint={ahead === 0 ? "on track" : ahead > 0 ? "levels ahead" : "levels behind"}
              tone={ahead >= 0 ? "green" : "red"}
            />
          </div>
          <div className="journey-actions">
            {current ? (
              <>
                <Button variant="primary" onClick={() => complete(current, true)} icon={<Check size={16} />}>Mark current step done</Button>
                <Button variant="secondary" onClick={() => navigate(`guide/${guide.id}`)} icon={<ArrowRight size={16} />}>Open guide</Button>
              </>
            ) : (
              <>
                <div className="complete-banner"><CheckCircle2 size={18} /> Every step is done.</div>
                <Button onClick={() => navigate(`guide/${guide.id}`)}>Open guide</Button>
              </>
            )}
          </div>
        </Card>

        <Card className="current-card">
          <div className="card-head">
            <div>
              <span className="eyebrow">Current step</span>
              <h2>{current ? current.title : "Guide complete"}</h2>
            </div>
            {current && <Badge tone={current.kind === "turnin" ? "gold" : current.kind === "kill" ? "red" : "blue"}>{current.kind}</Badge>}
          </div>
          {current ? (
            <>
                <FarmStanding target={current.reputationTarget} profile={profile} opening={guide.character} />
              <p className="current-detail">{current.detail ?? "Follow the route on the map."}</p>
              <div className="current-meta">
                <span><MapPin size={14} /> {current.zoneName}</span>
                {current.level != null && <span>Level {current.level}</span>}
                {current.xp ? <span>{current.xp.toLocaleString()} XP</span> : null}
              </div>
              <div className="current-actions">
                <Button variant="primary" onClick={() => complete(current, true)} icon={<Check size={16} />}>Done</Button>
                <Button variant="ghost" onClick={() => navigate(`guide/${guide.id}`)}>See all steps</Button>
              </div>
              <div className="up-next">
                <span className="eyebrow">Up next</span>
                {upcoming.map((step) => (
                  <button key={step.id} className="up-next-row" onClick={() => navigate(`guide/${guide.id}`)}>
                    <span className={`step-kind ${step.kind === "kill" ? "red" : step.kind === "travel" || step.kind === "fly" || step.kind === "transport" ? "blue" : "gold"}`}><Route size={14} /></span>
                    <span>{step.title}</span>
                    <ChevronRight size={14} />
                  </button>
                ))}
                {upcoming.length === 0 && <span className="muted small">No steps left.</span>}
              </div>
            </>
          ) : (
            <EmptyState icon={<CheckCircle2 size={26} />} title="You made it" action={<Button onClick={() => navigate("new")}>Plan another run</Button>}>
              This guide has no remaining steps.
            </EmptyState>
          )}
        </Card>
      </div>}

      {tab === "character" && <CharacterContent character={character} level={level} xp={levelInfo.xp} />}
      {tab === "map" && <GuideMapCard steps={guide.steps} origin={guide.startPosition ?? guide.character} activeStepId={current?.id} profile={profile} fill />}
      {tab === "insights" && <div className="dashboard-insights">
        <Card className="dashboard-side">
          <div className="card-head">
            <div>
              <span className="eyebrow">How it is going</span>
              <h2>At a glance</h2>
            </div>
            {profile && profile === syncedProfile && <Button variant="ghost" size="sm" icon={<RefreshCw size={14} />} onClick={() => syncProfile()}>Sync</Button>}
          </div>
          <div className="mini-stats">
            <div><span>Steps done</span><strong>{doneSteps}<small> / {guide.steps.length}</small></strong></div>
            <div><span>Estimated total</span><strong>{formatDuration(guide.summary.estimatedMinutes)}</strong></div>
            <div><span>Quest XP</span><strong>{formatXp(guide.summary.xpBreakdown.quests)}</strong></div>
            <div><span>Mob XP</span><strong>{formatXp(guide.summary.xpBreakdown.mobs)}</strong></div>
            <div><span>Dungeons</span><strong>{guide.summary.dungeons}</strong></div>
            <div><span>Professions</span><strong>{guide.summary.professions.length}</strong></div>
            <div><span>Reputation goals</span><strong title={outlook.label}>{reputations.length ? `${outlook.reached}/${outlook.total}${outlook.projected ? ` · ${outlook.projected} projected` : ""}` : "0"}</strong></div>
            <div><span>Class quests</span><strong>{guide.summary.classQuests}</strong></div>
          </div>
          <div className="side-note">
            <Timer size={16} />
            <span>Times are estimates. The addon compares your real level and quest progress with the route once it is installed.</span>
          </div>
          {!profile && (
            <div className="side-note">
              <UserRound size={16} />
              <span>Import your character to track real level and XP instead of manual steps.</span>
            </div>
          )}
          {addon?.addonInstalled && (
            <div className="side-note success">
              <Download size={16} />
              <span>Addon installed. Guides sync automatically.</span>
            </div>
          )}
        </Card>
      <div className="dashboard-bottom">
        <Card>
          <div className="card-head">
            <div><span className="eyebrow">Level over time</span><h2>The shape of the route</h2></div>
            <Badge tone="blue">{guide.summary.stepCount} steps</Badge>
          </div>
          <LevelCurveChart summary={guide.summary} currentLevel={level} />
        </Card>
        <Card>
          <div className="card-head">
            <div><span className="eyebrow">Where the XP comes from</span><h2>XP breakdown</h2></div>
          </div>
          <XpBreakdown summary={guide.summary} />
          <div className="zone-mini-list">
            {guide.summary.zones.slice(0, 6).map((zone) => (
              <div key={zone.id} className="zone-mini-row">
                <span>{zone.name}</span>
                <span className="muted small">lvl {zone.levelMin}–{zone.levelMax}</span>
                <div className="zone-mini-bar"><span style={{ width: `${Math.min(100, (zone.xp / Math.max(1, guide.summary.totalXp)) * 100 * 4)}%` }} /></div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      </div>}
      </div>
    </div>
  );
}

export function WelcomePage() {
  const { dataset, navigate } = useApp();
  const desktop = isDesktop();
  return (
    <div className="page dashboard-welcome">
      <PageHeader eyebrow="Welcome" title="Your leveling journey starts here" subtitle={desktop ? "A clear route, a visual map and a companion addon. No wall of settings." : "Plan your WoW Forever route online. Saved guides and progress stay in this browser."} />
      <div className="dashboard-welcome-body" role="region" aria-label="Getting started" tabIndex={0}>
      <div className="empty-dashboard">
        <Card className="empty-hero">
          <div className="empty-hero-copy">
            <span className="eyebrow"><Sparkles size={14} /> First guide</span>
            <h2>Make the whole 1–60 road feel manageable.</h2>
            <p className="lead">Pick a character and the content you care about, and Quest Relay turns the Forever quest world into a route with zones, steps and XP you can actually see.</p>
            <div className="empty-actions">
              <Button variant="primary" size="lg" onClick={() => navigate("new")} icon={<PlusCircle size={17} />}>Create my first guide</Button>
              {desktop
                ? <Button variant="secondary" size="lg" onClick={() => navigate("setup")} icon={<Compass size={17} />}>Finish setup</Button>
                : <>
                    <Button variant="secondary" size="lg" onClick={() => navigate("addon")} icon={<Download size={17} />}>Get the addon</Button>
                    <SourceCodeLink />
                  </>}
            </div>
            <div className="empty-metrics">
              <span><strong>{dataset?.meta.counts.quests.toLocaleString()}</strong> quests</span>
              <span><strong>{dataset?.zones.filter((z) => z.quests > 0).length}</strong> zones</span>
              <span><strong>1–60</strong> Forever</span>
            </div>
          </div>
          <div className="empty-hero-art" aria-hidden="true">
            <Compass size={70} strokeWidth={1} />
            <span /><span /><span />
          </div>
        </Card>
        {desktop && <DesktopSetupChecklist />}
      </div>
      <div className="empty-feature-row">
        <Card><Map size={22} /><h3>See the route</h3><p className="muted small">Zones, hubs and level badges on a real map of Azeroth.</p></Card>
        <Card><Swords size={22} /><h3>Know what is next</h3><p className="muted small">Accept, kill, collect, turn in — one clear step at a time.</p></Card>
        <Card><UserRound size={22} /><h3>Follow your character</h3><p className="muted small">Import level, quests and position from the addon.</p></Card>
      </div>
      </div>
    </div>
  );
}

function DesktopSetupChecklist() {
  const { navigate, settings, profile, characterLocation, guides, addon } = useApp();
  const checklist = [
    { label: "Game folder", done: Boolean(settings.wowDir), hint: settings.wowDir ? "Ready" : "Set it in Settings or setup" },
    { label: "Addon", done: Boolean(addon?.addonInstalled), hint: addon?.addonInstalled ? "Installed" : "Install from the Addon page" },
    { label: "Character", done: Boolean(profile), hint: profile ? `${profile.name} · level ${profile.level} · Last known location: ${characterLocation(profile) ?? "Unknown"}` : "Create or import one" },
    { label: "First guide", done: guides.length > 0, hint: guides.length ? `${guides.length} saved` : "Build a route next" },
  ];
  const done = checklist.filter((c) => c.done).length;
  return (
    <Card className="checklist-card">
      <div className="card-head">
        <div><span className="eyebrow">Setup</span><h2>{done} of {checklist.length} ready</h2></div>
        <Badge tone={done === checklist.length ? "green" : "gold"}>{Math.round((done / checklist.length) * 100)}%</Badge>
      </div>
      <div className="checklist">
        {checklist.map((item) => (
          <button key={item.label} onClick={() => navigate(item.label === "Addon" ? "addon" : "settings")} className={item.done ? "done" : ""}>
            <span className="checklist-icon">{item.done ? <CheckCircle2 size={17} /> : <span className="checklist-empty" />}</span>
            <span><strong>{item.label}</strong><small>{item.hint}</small></span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
      <p className="muted small">The browser works too. The desktop app adds the WoW folder, addon install and profile sync.</p>
    </Card>
  );
}
