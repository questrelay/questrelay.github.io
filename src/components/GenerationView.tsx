import { hasManualTraining, trainingCoverage } from "../core/trainingPreferences";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state";
import { confirmAction, isDesktop } from "../core/desktop";
import type { Dataset, Guide, PlanProgress, PlanRequest } from "../core/types";
import { optimizeRouteParallel } from "../core/parallel";
import { routeTimerExpired } from "../core/questTimers";
import { missingRequiredDungeons } from "../core/planner";
import { formatDuration, formatNumber, standingLabel } from "../core/guide";
import { GenerationRoutePreview } from "./GenerationRoutePreview";
import { RouteReputationComparison } from "./RouteReputationComparison";
import { auctionStandingOutlook } from "../core/auctionStandings";
import { auctionShoppingList } from "../core/shoppingTrips";
import { AuctionSupplies } from "./AuctionSupplies";
import { Button, Card, ProgressBar } from "./ui";
import { CheckCircle2, Circle, Loader2, Pause, Play, X } from "lucide-react";

export function GenerationView({
  dataset,
  request,
  savedGuide,
  onDone,
  onCancel,
  onTimerExpired,
  useLabel = "Use this route",
  workers: workerLimit,
  budgetMs = 120_000,
}: {
  dataset: Dataset;
  request: PlanRequest;
  savedGuide?: Guide;
  onDone: (guide: Guide) => Promise<string | null>;
  onCancel: () => void;
  onTimerExpired: () => void;
  useLabel?: string;
  workers?: number;
  budgetMs?: number;
}) {
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  const [best, setBest] = useState<Guide | null>(null);
  const [pastStart, setPastStart] = useState(false);
  useEffect(() => {
    const limit = best?.timedStartBy;
    setPastStart(limit != null && Date.now() >= limit);
    if (limit == null || limit <= Date.now()) return;
    const timer = window.setTimeout(() => setPastStart(true), limit - Date.now());
    return () => window.clearTimeout(timer);
  }, [best?.timedStartBy]);
  const [runs, setRuns] = useState(0);
  const [searching, setSearching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unsavedRoute, setUnsavedRoute] = useState<Guide | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [lastImprovement, setLastImprovement] = useState(0);
  const [workers, setWorkers] = useState(0);
  const [control, setControl] = useState<{ pause: () => void; resume: () => void } | null>(null);
  const [paused, setPaused] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const startedAt = useRef(Date.now());
  const pausedAt = useRef(0);
  const pausedTotal = useRef(0);
  const activeSeconds = useCallback((now: number) => {
    const currentPause = pausedAt.current ? now - pausedAt.current : 0;
    return Math.max(0, (now - startedAt.current - pausedTotal.current - currentPause) / 1000);
  }, []);
  const { setNavigationGuard, navigate, exportGuideFile, notify } = useApp();
  const leaving = useRef(false);
  const confirming = useRef(false);
  const saving = useRef(false);
  const searchingRef = useRef(true);
  // The search can report many improvements per second. Buffer them and move
  // the visible page twice a second instead of on every worker callback.
  const pending = useRef<{
    progress: PlanProgress | null;
    best: Guide | null;
    runs: number;
    workers: number;
    lastImprovement: number;
    dirty: boolean;
  }>({ progress: null, best: null, runs: 0, workers: 0, lastImprovement: 0, dirty: false });

  const flushLive = useCallback(() => {
    const next = pending.current;
    if (!next.dirty) return;
    next.dirty = false;
    setProgress(next.progress);
    setBest(next.best);
    setRuns(next.runs);
    setWorkers(next.workers);
    setLastImprovement(next.lastImprovement);
  }, []);

  const discardMessage = useCallback(() => {
    if (pending.current.best) return "A route has been generated but not saved. Leave and discard it?";
    if (searchingRef.current) return "A route is still being generated. Leave and discard it?";
  }, []);

  const confirmDiscard = useCallback(async (message?: string) => {
    if (leaving.current) return true;
    if (confirming.current || saving.current) return false;
    const pendingMessage = discardMessage();
    if (!pendingMessage) return true;
    confirming.current = true;
    try {
      return await confirmAction(message ?? pendingMessage);
    } finally {
      confirming.current = false;
    }
  }, [discardMessage]);

  useEffect(() => {
    leaving.current = false;
    setNavigationGuard(confirmDiscard);
    return () => setNavigationGuard(null);
  }, [confirmDiscard, setNavigationGuard]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      const message = discardMessage();
      if (!message) return;
      event.preventDefault();
      event.returnValue = message;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [discardMessage]);

  useEffect(() => {
    if (!isDesktop()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested(async (event) => {
          if (cancelled || leaving.current) return;
          const ok = await confirmDiscard("Close Quest Relay and discard this route?");
          if (!ok) event.preventDefault();
          else leaving.current = true;
        }),
      )
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [confirmDiscard]);

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    controller.current = ac;
    searchingRef.current = true;
    startedAt.current = Date.now();
    pausedAt.current = 0;
    pausedTotal.current = 0;
    const tick = window.setInterval(() => {
      setElapsed(activeSeconds(Date.now()));
      flushLive();
    }, 500);
    optimizeRouteParallel(dataset, request, {
      signal: ac.signal,
      timeBudgetMs: budgetMs,
      workers: workerLimit,
      onProgress: (next) => {
        if (cancelled) return;
        pending.current.progress = next;
        pending.current.dirty = true;
      },
      onWorkers: (count) => {
        if (cancelled) return;
        pending.current.workers = count;
        pending.current.dirty = true;
      },
      onRuns: (count) => {
        if (cancelled) return;
        pending.current.runs = count;
        pending.current.dirty = true;
      },
      onRoute: (guide) => {
        if (cancelled) return;
        const now = Date.now();
        if (!pending.current.best) {
          startedAt.current = now;
          setElapsed(0);
        }
        pending.current.best = guide;
        pending.current.lastImprovement = activeSeconds(now);
        pending.current.dirty = true;
      },
      onControl: (next) => {
        if (!cancelled) setControl(next);
      },
    })
      .then((result) => {
        if (cancelled) return;
        pending.current.best = result.guide;
        pending.current.runs = result.runs;
        pending.current.dirty = true;
        flushLive();
      })
      .catch((err) => {
        if (cancelled || err?.name === "AbortError") return;
        setError(String(err));
      })
      .finally(() => {
        if (!cancelled) {
          searchingRef.current = false;
          flushLive();
          setSearching(false);
          setPaused(false);
          setControl(null);
        }
        window.clearInterval(tick);
      });
    return () => {
      cancelled = true;
      window.clearInterval(tick);
      ac.abort();
    };
  }, [activeSeconds, budgetMs, dataset, flushLive, request, workerLimit]);

  const useThis = async () => {
    if (leaving.current || confirming.current || saving.current) return;
    flushLive();
    // Applying a regeneration must save the candidate whose changes are visible.
    const route = savedGuide ? best : pending.current.best ?? best;
    if (!route) return;
    const refreshExpiredRoute = () => {
      notify(route.timedStartReason === "sailing" ? "The sailing estimate has expired. Updating the route for review."
        : "A timed hand-in can no longer be reached. Updating the route for review.");
      onTimerExpired();
    };
    if (routeTimerExpired(route)) {
      refreshExpiredRoute();
      return;
    }
    saving.current = true;
    let id: string | null;
    try {
      id = await onDone(route);
    } finally {
      saving.current = false;
    }
    if (!id) {
      if (routeTimerExpired(route)) refreshExpiredRoute();
      else setUnsavedRoute(route);
      return;
    }
    leaving.current = true;
    setNavigationGuard(null);
    controller.current?.abort();
    navigate(`guide/${id}`);
  };

  const stopSearching = () => controller.current?.abort();

  const cancel = async () => {
    if (leaving.current || !(await confirmDiscard("Discard this route and return to your journey settings?"))) return;
    leaving.current = true;
    setNavigationGuard(null);
    controller.current?.abort();
    onCancel();
  };

  const togglePause = () => {
    if (!control) return;
    if (paused) {
      control.resume();
      if (pausedAt.current) {
        pausedTotal.current += Date.now() - pausedAt.current;
        pausedAt.current = 0;
      }
      setPaused(false);
    } else {
      control.pause();
      pausedAt.current = Date.now();
      setPaused(true);
    }
  };

  const level = best ? best.summary.reachedLevel : (progress?.level ?? request.character.level);
  const minutes = best ? best.summary.estimatedMinutes : (progress?.minutes ?? 0);
  const quests = best ? best.summary.questCount : (progress?.questsScanned ?? 0);
  const outlook = useMemo(() => auctionStandingOutlook(best), [best]);
  const auctionItems = useMemo(() => auctionShoppingList(best?.steps ?? []), [best]);
  const unfinished = useMemo(() => {
    if (!best) return [];
    const { reachedLevel, targetLevel, reputations } = best.summary;
    const goals = reachedLevel < targetLevel ? [`Level ${reachedLevel} of ${targetLevel}`] : [];
    for (const row of trainingCoverage(best.preferences, best.character, best.steps)) {
      if (row.planned < row.target) goals.push(`${dataset.meta.professions.find(p => p.id === row.id)?.name ?? "Profession"} · skill ${row.planned} of ${row.target} planned`);
    }
    for (const id of missingRequiredDungeons(best.steps, best.preferences.mandatoryDungeons ?? [])) {
      goals.push(`${dataset.dungeonById.get(id)?.name ?? `Dungeon ${id}`} · required run missing`);
    }
    for (const result of reputations ?? []) {
      const shortfall = result.targetPoints - result.earned;
      if (shortfall > 0) goals.push(`${result.name} · ${shortfall.toLocaleString()} rep short of ${standingLabel(result.target)}`);
    }
    return goals;
  }, [best, dataset]);
  const partial = unfinished.length > 0;
  const searchPct = Math.min(1, (elapsed * 1000) / budgetMs);
  const sinceImprovement = Math.max(0, Math.round(elapsed - lastImprovement));
  const phases: { key: string; label: string; done: boolean; live?: boolean }[] = [
    { key: "filter", label: "Read the quest world", done: Boolean(best) || (progress?.progress ?? 0) >= 0.08 },
    { key: "route", label: "Choose hubs and quests", done: Boolean(best) || (progress?.progress ?? 0) >= 0.9 },
    { key: "finish", label: searching ? (paused ? "Paused" : "Trying variations") : "Improve the route", done: !searching, live: searching && !paused },
  ];

  return (
    <div className="generation">
      <div className="generation-hero">
        <div className="generation-copy">
          <span className="eyebrow">
            {searching ? (paused ? <Pause size={14} /> : <Loader2 size={14} className="spin" />) : <CheckCircle2 size={14} />}
            {searching ? (paused ? "Paused" : best ? "Searching for better routes" : "Generating") : "Search finished"}
          </span>
          <h1>{!best ? "Building your route" : partial ? "Best partial route" : "Best route so far"}</h1>
          <p className="page-subtitle">
            {best
              ? `${formatDuration(minutes)} · level ${level} · ${formatNumber(quests)} quests · ${formatNumber(best.summary.stepCount)} steps`
              : (progress?.message ?? "Opening the map of Forever…")}
            {outlook.total > 0 && ` · ${outlook.label}`}
            {best && hasManualTraining(best.steps) && " · excludes training and practice time"}
          </p>
          {searching && (
            <div className="search-status" role="status" aria-live="polite">
              <span className="searching-dot" />
              <span>
                {best
                  ? `${paused ? "Paused" : "Searching"} · ${runs} route${runs === 1 ? "" : "s"} tried`
                  : `Building the first route · ${Math.round(elapsed)}s`}
                {workers > 1 && !paused ? ` · ${workers} searches in parallel` : ""}
                {best && !paused ? ` · last improvement ${sinceImprovement}s ago` : ""}
              </span>
            </div>
          )}
          <div className="phase-list">
            {phases.map((phase) => (
              <div key={phase.key} className={`phase${phase.done ? " done" : ""}`}>
                {phase.done ? <CheckCircle2 size={17} /> : phase.live ? <Loader2 size={17} className="spin" /> : <Circle size={17} />}
                <span>{phase.label}</span>
              </div>
            ))}
          </div>
          {searching && best && (
            <div className="search-progress">
              <ProgressBar
                value={searchPct}
                label={paused ? `Paused at ${Math.round(elapsed)}s of ${Math.round(budgetMs / 1000)}s` : `Search time ${Math.round(elapsed)}s of ${Math.round(budgetMs / 1000)}s`}
                showValue
                tone="blue"
              />
            </div>
          )}
          {best && pastStart && <p className="muted small generation-note">{best.timedStartReason === "sailing"
            ? "The sailing estimate has expired. Refresh the route to check the next departure."
            : "The remaining quest timer is too short for this route. Refresh it to update the hand-in."}</p>}
          {best && !pastStart && searching && (
            <p className="muted small generation-note">
              {partial ? (
                paused ? "Search is paused. This route still has unmet goals." : "Some selected goals are still open. Save this partial route now, or let the search continue."
              ) : auctionItems.length ? (
                "The route uses auction purchases. Check the listed materials before saving."
              ) : paused ? (
                "Search is paused. Resume it, or take the current best route."
              ) : (
                <>
                  This one is ready to use now, and the search keeps running. Press
                  <strong> {useLabel}</strong> whenever you want to take the current best.
                </>
              )}
            </p>
          )}
          {best && !searching && (
            <p className="muted small generation-note">Search finished after {runs} route{runs === 1 ? "" : "s"}. {partial ? "The best route found still has unmet goals." : auctionItems.length ? "Check the auction shopping list before following the route." : "All selected level, dungeon and reputation goals are covered."}</p>
          )}
          {outlook.reached > 0 && outlook.projected > 0 && (
            <details className="generation-goals">
              <summary>Reputation goal details</summary>
              <ul aria-label="Reputation goal timing">
                {best?.summary.reputations.map(goal => <li key={goal.factionId}>{goal.name} · {outlook.statuses.get(goal.factionId)}</li>)}
              </ul>
            </details>
          )}
          <AuctionSupplies items={auctionItems} dataset={dataset} />
          {partial && (
            <details className="generation-goals">
              <summary>{unfinished.length} unfinished {unfinished.length === 1 ? "goal" : "goals"}</summary>
              <ul aria-label="Unfinished route goals">
                {unfinished.map(goal => <li key={goal}>{goal}</li>)}
              </ul>
            </details>
          )}
          {best && savedGuide && <RouteReputationComparison dataset={dataset} saved={savedGuide} candidate={best} />}
        </div>
        <div className="generation-actions">
          {best && (
            <Button variant="primary" onClick={useThis} icon={<CheckCircle2 size={16} />}>
              {pastStart ? "Refresh route" : useLabel}
            </Button>
          )}
          {unsavedRoute && !routeTimerExpired(unsavedRoute) && (
            <Button variant="secondary" onClick={() => exportGuideFile(unsavedRoute)}>Export unsaved route</Button>
          )}
          {searching && control && (
            <Button variant="ghost" onClick={togglePause} icon={paused ? <Play size={16} /> : <Pause size={16} />}>
              {paused ? "Resume" : "Pause"}
            </Button>
          )}
          {searching && best && (
            <Button variant="ghost" onClick={stopSearching} icon={<X size={16} />}>
              Stop searching
            </Button>
          )}
          <Button variant="ghost" onClick={cancel}>Cancel</Button>
        </div>
      </div>

      <GenerationRoutePreview bestSteps={best?.steps} partialSteps={progress?.partialSteps} stepCount={progress?.steps}
        profile={request.character} startPosition={request.startPosition} />

      {error && (
        <Card className="error-card">
          <h3>Could not finish the route</h3>
          <p>{error}</p>
          <Button variant="secondary" onClick={cancel}>Back to setup</Button>
        </Card>
      )}
    </div>
  );
}
