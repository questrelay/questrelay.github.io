import { hasManualTraining } from "../core/trainingPreferences";
import { useEffect, useMemo, useRef, useState } from "react";
import { profileForGuide, useApp } from "../state";
import { GuideMapCard } from "../components/MapView";
import { GuideSteps } from "../components/GuideSteps";
import { auctionStandingOutlook } from "../core/auctionStandings";
import { auctionShoppingList } from "../core/shoppingTrips";
import { AuctionSupplies } from "../components/AuctionSupplies";
import { FarmStanding } from "../components/FarmStanding";
import { LevelCurveChart, XpBreakdown } from "../components/GuideCharts";
import {
  cloneGuide,
  createProgress,
  currentStep,
  formatDuration,
  formatXp,
  markStep,
  nextSteps,
  progressFraction,
  reputationPointsLabel,
  reputationStanding,
  standingLabel,
} from "../core/guide";
import { classInfo, raceInfo, zoneName } from "../core/data";
import { confirmAction, copyAddonGuide } from "../core/desktop";
import { startingReputation } from "../core/reputationSources";
import { hasMapPosition } from "../core/mapWalks";
import { Badge, Button, Card, EmptyState, PageHeader, ProgressBar, Stat, Tabs } from "../components/ui";
import type { GuideStep } from "../core/types";
import { ArrowLeft, BarChart3, Check, CheckCircle2, Clipboard, Copy, Download, LayoutDashboard, ListChecks, Map, Play, RefreshCw, RotateCcw, Trash2, Upload } from "lucide-react";

type GuideTab = "overview" | "map" | "steps" | "insights";

export function GuidePage({ id }: { id: string }) {
  const {
    dataset,
    guides,
    activeId,
    progressMap,
    profile: syncedProfile,
    characterLocation,
    updateProgress,
    setActiveId,
    navigate,
    exportGuideFile,
    addGuide,
    removeGuide,
    notify,
    syncAddon,
    settings,
  } = useApp();
  const [mapPreview, setMapPreview] = useState<{ stepId: string; revision: string } | null>(null);
  const [tab, setTab] = useState<GuideTab>("overview");
  const [initialMapMode, setInitialMapMode] = useState<"atlas" | "zone">("atlas");
  const guide = guides.find((g) => g.id === id);
  const heading = useRef<HTMLHeadingElement>(null);
  const outlook = useMemo(() => auctionStandingOutlook(guide), [guide]);
  const auctionItems = useMemo(() => auctionShoppingList(guide?.steps ?? []), [guide]);
  const profile = guide ? profileForGuide(guides, syncedProfile, guide) : null;
  const progress = guide ? progressMap[guide.id] ?? createProgress(guide, profile) : undefined;
  const cls = guide && dataset ? classInfo(dataset, guide.character.class) : undefined;
  const race = guide && dataset ? raceInfo(dataset, guide.character.race) : undefined;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    setTab("overview");
    setMapPreview(null);
  }, [id]);

  if (!dataset) return null;
  if (!guide || !progress) {
    return (
      <div className="page">
        <Card>
          <EmptyState icon={<Map size={28} />} title="Guide not found" action={<Button onClick={() => navigate("guides")}>Back to my guides</Button>}>
            This guide is not in your library anymore.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const reached = guide.summary.reachedLevel ?? guide.summary.targetLevel;
  const reputations = guide.summary.reputations ?? [];
  const openings = reputations.some(result => result.startingPoints == null) ? startingReputation(dataset, guide.character) : undefined;
  const fraction = progressFraction(guide, progress);
  const current = currentStep(guide, progress);
  const revision = guide.routeRevision ?? guide.createdAt;
  const mapStepId = tab === "map" && mapPreview?.revision === revision && guide.steps.some(s => s.id === mapPreview.stepId)
    ? mapPreview.stepId : current?.id;
  const upcoming = nextSteps(guide, progress, 3);
  const active = activeId === guide.id;
  const tabs = [
    { value: "overview" as const, label: "Overview", icon: <LayoutDashboard size={16} /> },
    { value: "map" as const, label: "Map", icon: <Map size={16} /> },
    {
      value: "steps" as const,
      label: "Steps",
      icon: <ListChecks size={16} />,
      count: `${progress.completed.length}/${guide.steps.length}`,
    },
    { value: "insights" as const, label: "Insights", icon: <BarChart3 size={16} /> },
  ];

  const changeTab = (next: GuideTab, mapMode: "atlas" | "zone" = "atlas") => {
    setMapPreview(null);
    if (next === "map") setInitialMapMode(mapMode);
    setTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggle = (stepId: string, done: boolean) => {
    updateProgress(guide.id, (p) => markStep(p, guide, stepId, done));
  };
  const focus = (step: GuideStep) => {
    if (current?.id === step.id) return;
    updateProgress(guide.id, (p) => ({ ...p, currentStepId: step.id, updatedAt: new Date().toISOString(), source: "manual" }));
  };
  const showStepOnMap = (step: GuideStep) => {
    changeTab("map", hasMapPosition(step) && dataset.zoneById.get(step.zone)?.map ? "zone" : "atlas");
    setMapPreview({ stepId: step.id, revision });
  };
  const reset = async () => {
    if (!await confirmAction("Reset every completed step in this guide?")) return;
    updateProgress(guide.id, (p) => ({ ...p, completed: [], currentStepId: guide.steps[0]?.id ?? null, updatedAt: new Date().toISOString(), source: "manual" }));
    setMapPreview(null);
  };
  const copyAddon = async () => {
    try {
      await copyAddonGuide(guide, dataset, progress);
      notify("Addon string copied. In game, type /qr import and paste it.", "success");
    } catch {
      notify("Could not copy to the clipboard.", "error");
    }
  };
  return (
    <div className={`page guide-page${tab === "steps" ? " guide-page-steps" : ""}`}>
      <button className="back-link" onClick={() => navigate("guides")}><ArrowLeft size={16} /> All guides</button>
      <PageHeader
        headingRef={heading}
        eyebrow={active ? "Active guide" : "Guide"}
        title={guide.name}
        subtitle={
          <span>
            {race?.name} {cls?.name} · {guide.character.name} · level {guide.character.level}–{guide.summary.targetLevel} · created {new Date(guide.createdAt).toLocaleDateString()}
            <br />Last known location: {characterLocation(guide.character) ?? "Unknown"}
            {guide.startPosition && <> · Route starts in {zoneName(dataset, guide.startPosition.zone)} ({guide.startPosition.x}, {guide.startPosition.y})</>}
            {guide.generationOptionsUnavailable && <><br />The original generation options are unavailable for this addon export.</>}
          </span>
        }
        actions={
          <>
            {reached < guide.summary.targetLevel && <Badge tone="red">Reached level {reached}</Badge>}
            {!active && !guide.editedCopy && <Button variant="secondary" onClick={async () => { if (await setActiveId(guide.id)) notify("Now following this guide.", "success"); }} icon={<Play size={16} />}>Follow this guide</Button>}
            <Button variant="secondary" onClick={() => navigate(`regenerate/${guide.id}`)} icon={<RefreshCw size={16} />}>Regenerate</Button>
            <Button variant="secondary" onClick={() => exportGuideFile(guide)} icon={<Download size={16} />}>Export</Button>
            <Button variant="secondary" onClick={copyAddon} icon={<Clipboard size={16} />}>Copy addon string</Button>
            {settings.addonInstalled && (
              <Button variant="primary" onClick={() => syncAddon()} icon={<Upload size={16} />}>Write to game</Button>
            )}
          </>
        }
      />

      {!active && (
        <div className="guide-banner">
          <Play size={16} />
          <span>This guide is not active. The dashboard and addon still point at another guide.</span>
          <Button size="sm" variant="primary" onClick={() => setActiveId(guide.id)}>{guide.editedCopy ? "Use this copy" : "Make active"}</Button>
        </div>
      )}

      <Tabs
        value={tab}
        onChange={changeTab}
        options={tabs}
        label="Guide sections"
        idPrefix="guide"
      />

      <div key={tab} id={`guide-panel-${tab}`} role="tabpanel" aria-labelledby={`guide-tab-${tab}`} className="tab-panel" tabIndex={0}>
        {tab === "overview" && (
          <>
            <div className="summary-grid">
              <Stat label="Estimated time" value={formatDuration(guide.summary.estimatedMinutes)} hint={hasManualTraining(guide.steps) ? "Excludes training and practice time" : `${guide.summary.startLevel} → ${reached}`} tone="gold" />
              <Stat label="Quests" value={guide.summary.questCount} hint={`${guide.summary.stepCount} steps`} tone="blue" />
              <Stat label="Zones" value={guide.summary.zones.length} hint={guide.summary.zones.slice(0, 3).map((z) => z.name).join(", ") || "—"} tone="green" />
              <Stat label="Dungeons" value={guide.summary.dungeons} hint={`${guide.summary.classQuests} class quests`} tone="purple" />
              <Stat label="Total XP" value={formatXp(guide.summary.totalXp)} hint={`Solo · ${guide.summary.zones.length} zones`} tone="gold" />
            </div>

            <AuctionSupplies items={auctionItems} dataset={dataset} />
            <div className="guide-progress-card">
              <div className="guide-progress-main">
                <div className="guide-progress-head">
                  <div>
                    <span className="eyebrow">Progress</span>
                    <h2>{current ? current.title : "Guide complete"}</h2>
                    {progress.playedBy && <span className="muted small">Imported progress from {progress.playedBy.name}{progress.playedBy.realm && ` · ${progress.playedBy.realm}`}</span>}
                    <p className="muted small">{progress.completed.length} of {guide.steps.length} steps done · level {progress.level}</p>
                  </div>
                  <div className="guide-progress-actions">
                    <Button variant="primary" onClick={() => current && toggle(current.id, true)} disabled={!current} icon={<Check size={16} />}>Done & next</Button>
                    <Button variant="ghost" onClick={reset} icon={<RotateCcw size={15} />}>Reset</Button>
                  </div>
                </div>
                <ProgressBar value={fraction} label="Journey" showValue tone={active ? "gold" : "blue"} />
                {current && (
                  <div className="focus-step">
                    <div>
                      <span className="eyebrow">Focused step</span>
                      <strong>{current.title}</strong>
                      <FarmStanding target={current.reputationTarget} profile={profile} opening={guide.character} />
                      <span className="muted small">{current.zoneName} · level {current.level ?? "—"}{current.xp ? ` · ${current.xp.toLocaleString()} XP` : ""}</span>
                    </div>
                    <div className="focus-step-actions">
                      <Button variant="ghost" size="sm" onClick={() => showStepOnMap(current)}>Show on map</Button>
                      {upcoming[0] && <Button variant="ghost" size="sm" onClick={() => focus(upcoming[0])}>Next</Button>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {tab === "map" && (
          <GuideMapCard steps={guide.steps} origin={guide.startPosition ?? guide.character} activeStepId={mapStepId} profile={profile} title="Route and focus" defaultMode={initialMapMode} fill />
        )}

        {tab === "steps" && (
          <GuideSteps key={`${guide.id}/${revision}/${guide.steps.length}`} guide={guide} dataset={dataset} progress={progress}
            profile={profile} onToggle={toggle} onMakeCurrent={focus}
            actions={<>
              <Badge tone="green"><CheckCircle2 size={13} /> {progress.completed.length} done</Badge>
              <Button variant="ghost" size="sm" onClick={copyAddon} icon={<Copy size={14} />}>Addon string</Button>
              <Button variant="ghost" size="sm" onClick={() => addGuide(cloneGuide(guide), "copy")} icon={<Copy size={14} />}>Clone</Button>
              <Button variant="ghost" size="sm" onClick={async () => {
                if (!await confirmAction(`Delete “${guide.name}”?`)) return;
                if (await removeGuide(guide.id)) navigate("guides");
              }} icon={<Trash2 size={14} />} aria-label="Delete guide" />
            </>} />
        )}

        {tab === "insights" && (
          <>
            <div className="guide-two-col">
              <Card>
                <div className="card-head"><div><span className="eyebrow">Level over time</span><h2>Route shape</h2></div></div>
                <LevelCurveChart summary={guide.summary} currentLevel={profile?.level ?? progress.level} />
              </Card>
              <Card>
                <div className="card-head"><div><span className="eyebrow">XP sources</span><h2>Breakdown</h2></div></div>
                <XpBreakdown summary={guide.summary} />
                <div className="summary-tags">
                  {guide.summary.professions.length > 0 && <Badge tone="blue">{guide.summary.professions.length} professions</Badge>}
                  {guide.summary.dungeons > 0 && <Badge tone="purple">{guide.summary.dungeons} dungeon runs</Badge>}
                  {guide.summary.classQuests > 0 && <Badge tone="gold">{guide.summary.classQuests} class quests</Badge>}
                </div>
              </Card>
            </div>

            {reputations.length > 0 && (
              <Card className="reputation-card">
                <div className="card-head">
                  <div><span className="eyebrow">Reputation</span><h2>Projected standings</h2></div>
                  <Badge tone={outlook.projected ? "gold" : "green"}>{outlook.label}</Badge>
                </div>
                <AuctionSupplies items={auctionItems} dataset={dataset} />
                <div className="reputation-results">
                  {reputations.map((result) => {
                    const current = profile?.reputations?.find((reputation) => reputation.id === result.factionId);
                    const opening = result.startingPoints ?? openings?.get(result.factionId) ?? 0;
                    const status = outlook.statuses.get(result.factionId);
                    const gain = result.earned - opening;
                    const shortfall = Math.max(0, result.targetPoints - result.earned);
                    const change = `${Math.abs(gain).toLocaleString()} rep ${gain < 0 ? "lost" : "gained"} on route`;
                    return (
                      <div key={result.factionId} className="reputation-result">
                        <div className="reputation-result-head">
                          <div>
                            <strong>{result.name}</strong>
                            <span className="muted small">
                              {current ? `Current ${reputationStanding(current.standing).label}${current.standing < 8 ? ` (${reputationPointsLabel(current)})` : ""} · ` : ""}Target {standingLabel(result.target)} · projected {standingLabel(result.standing)}
                            </span>
                          </div>
                          <Badge tone={result.reached ? (status === "Projected" ? "gold" : "green") : "red"}>{status}</Badge>
                        </div>
                        <ProgressBar
                          value={shortfall === 0 ? 1 : gain / Math.max(1, result.targetPoints - opening)}
                          label={shortfall ? `${change} · ${shortfall.toLocaleString()} rep short` : change}
                          tone={result.reached ? "green" : "gold"}
                        />
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
