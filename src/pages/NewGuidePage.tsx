import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { guideForProfile, profileForGuide, sameCharacter, useApp } from "../state";
import { CharacterEditor } from "../components/CharacterEditor";
import { CharacterIdentity } from "../components/CharacterRoster";
import { CharacterMenu } from "../components/CharacterSelect";
import { advancePickupHint } from "../components/QuestPickupSettings";
import { questPickupSettings } from "../core/questPickupSettings";
import { PREFERENCE_TABS, PreferencesEditor } from "../components/PreferencesEditor";
import { GenerationView } from "../components/GenerationView";
import { StartPositionField } from "../components/StartPositionField";
import { Badge, Button, Card, PageHeader, SectionTitle, Select } from "../components/ui";
import { defaultPreferences, emptyCharacter, journeyPreferences, latestSnapshot } from "../core/guide";
import { sameCharacterIdentity } from "../core/characterLocations";
import { snapshotKey, type RosterEntry } from "../core/characterRoster";
import { availableDungeons, classInfo, defaultDungeons, raceClassAllowed, raceInfo, professionName, routeTargetLevel, taxiLandingChoices } from "../core/data";
import { suggestedWorkers } from "../core/parallel";
import type { CharacterProfile, Dataset, Guide, GuideProgress, PlanPreferences, PlanRequest, StartPosition } from "../core/types";
import { ArrowLeft, ArrowRight, Check, Compass, RefreshCw, Sparkles, UserRound, UserRoundPlus } from "lucide-react";

const FIRST_TAB = PREFERENCE_TABS[0].value;
const SECTIONS = ["character", ...PREFERENCE_TABS.map(tab => tab.value), "generate"] as const;
type Section = (typeof SECTIONS)[number];
type Step = "character" | "journey" | "generate";

const STEPS: { id: Step; label: string; icon: React.ReactNode }[] = [
  { id: "character", label: "Character", icon: <UserRound size={16} /> },
  { id: "journey", label: "Your journey", icon: <Compass size={16} /> },
  { id: "generate", label: "Generate", icon: <Sparkles size={16} /> },
];

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

function syncAgeLabel(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}m`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function searchTimeLabel(ms: number): string {
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  if (seconds === 0) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return `${minutes}m ${seconds}s`;
}

function matchesWizardCharacter(current: CharacterProfile, report: CharacterProfile, source: Guide | null | undefined,
  reportMatchesGuide: boolean): boolean {
  if (!source) return sameCharacter(current, report);
  if (sameCharacterIdentity(current, source.character)) return reportMatchesGuide;
  return sameCharacterIdentity(current, report);
}

function guideSnapshot(guide: Guide, profile: CharacterProfile | null, progress?: GuideProgress, dataset?: Dataset | null) {
  const capture = profile ? latestSnapshot(guide.character, profile, dataset) : guide.character;
  if (progress && (progress.level > capture.level || (progress.level === capture.level && progress.xp > capture.xp))) {
    return { ...capture, level: progress.level, xp: progress.xp };
  }
  return capture;
}

function CharacterPicker({ selected, choose }: {
  selected?: RosterEntry;
  choose: (entry: RosterEntry | null) => void;
}) {
  const { roster, guides, progressMap } = useApp();
  const options = roster.map(row => {
    const guide = row.guides[0];
    const character = guide
      ? guideSnapshot(guide, profileForGuide(guides, row.profile ?? null, guide), progressMap[guide.id])
      : row.profile!;
    const realm = character.realm || row.profile?.realm || guide?.character.realm;
    return {
      value: row.key,
      text: [character.name, realm].filter(Boolean).join(" "),
      content: <CharacterIdentity character={character} realm={realm} />,
    };
  });
  return (
    <div className="wizard-character-source">
      <CharacterMenu label="Saved character" placeholder="Choose a saved character" value={selected?.key ?? ""}
        options={options}
        onChange={key => {
          const entry = roster.find(row => row.key === key);
          if (entry) choose(entry);
        }}
        onKeyDown={event => {
          // Preserve arrow-key switching with the menu closed. Alt+Down opens the list.
          if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          const index = roster.findIndex(row => row.key === selected?.key);
          const next = roster[index + (event.key === "ArrowDown" ? 1 : -1)];
          if (next) choose(next);
        }} />
      <Button variant={selected ? "secondary" : "primary"} aria-pressed={!selected}
        icon={<UserRoundPlus size={16} />} onClick={() => choose(null)}>Custom character</Button>
    </div>
  );
}

interface GuideDraft {
  revision: number;
  /** Undefined uses the usual synced character. Null explicitly starts a custom character. */
  entry?: RosterEntry | null;
  source?: Guide | null;
  character: CharacterProfile;
  custom: boolean;
  selectedSection: Section;
  requestedTarget: number;
  autoDungeons: number[];
  choices: PlanPreferences;
  landing?: { capture: CharacterProfile; id: number };
  customStart?: { owner: CharacterProfile; point: StartPosition };
  name: string;
  searchWorkers: number;
  searchBudgetMs: number;
}

export function NewGuidePage({ regenerateId }: { regenerateId?: string } = {}) {
  const { dataset, profile: syncedProfile, roster, progressMap, characterLocation, activeGuide, guides, settings,
    libraryEpoch, addGuide, replaceGuide, syncProfile, navigate } = useApp();
  const regenerating = Boolean(regenerateId);
  const maxWorkers = Math.max(
    1,
    Math.min(12, typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4),
  );
  // Keep the route this wizard started with. A regenerated route in another tab
  // must be reviewed before this candidate can replace it.
  const [originalEpoch] = useState(libraryEpoch);
  const profileAtSearch = useRef<CharacterProfile | null>(null);
  const [blankCharacter] = useState(() => emptyCharacter());
  const [timerRefresh, setTimerRefresh] = useState(0);
  const [request, setRequest] = useState<PlanRequest | null>(null);
  const wizard = useRef<HTMLDivElement>(null);

  // Reset the character's inputs together, without remounting the page or its picker.
  function newDraft(revision: number, entry?: RosterEntry | null, report = syncedProfile): GuideDraft {
    const profile = entry === undefined ? report : entry?.profile ?? null;
    const source = regenerateId ? guides.find(guide => guide.id === regenerateId)
      : entry !== undefined ? entry?.guides[0]
      : profile ? guideForProfile(guides, profile, activeGuide?.id ?? null) : activeGuide;
    const character = source
      ? guideSnapshot(source, profileForGuide(guides, profile, source), regenerating ? undefined : progressMap[source.id], dataset)
      : profile ?? (entry === null ? { ...emptyCharacter(), name: "" } : blankCharacter);
    const requestedTarget = source?.summary.targetLevel ?? (guides.length || entry === null ? 60 : settings.setupTargetLevel ?? 60);
    const autoDungeons = source || !dataset ? [] : defaultDungeons(dataset, character);
    const choices = source
      ? {
          ...source.preferences,
          dungeons: source.preferences.dungeons ?? [],
          mandatoryDungeons: source.preferences.mandatoryDungeons ?? [],
          reputationGoals: source.preferences.reputationGoals ?? [],
          targetLevel: source.summary.targetLevel,
        }
      : { ...defaultPreferences(routeTargetLevel(character.level, requestedTarget)), dungeons: autoDungeons };
    const draft: GuideDraft = {
      revision, entry, source, character, custom: entry === null, requestedTarget, autoDungeons, choices, name: "",
      selectedSection: regenerating && dataset && raceClassAllowed(dataset, character.race, character.class) ? FIRST_TAB : "character",
      searchWorkers: Math.min(source?.generationSettings?.workers ?? suggestedWorkers(), maxWorkers),
      searchBudgetMs: source?.generationSettings?.budgetMs ?? 120_000,
    };
    const id = source?.generationSettings?.startingFlightPoint;
    if (id && dataset && character.onTaxi && source) {
      const sameCapture = character === source.character || (sameCharacterIdentity(character, source.character)
        && character.updatedAt && character.updatedAt === source.character.updatedAt);
      if (sameCapture && taxiLandingChoices(dataset, character.race).some(point => point.id === id)) {
        draft.landing = { capture: character, id };
      }
    }
    if (regenerating && source?.startPosition && dataset?.zoneById.get(source.startPosition.zone)?.map) {
      draft.customStart = { owner: character, point: source.startPosition };
    }
    return draft;
  }

  const [draft, setDraft] = useState(() => newDraft(0));
  const { revision, entry, source, character, custom, selectedSection, requestedTarget, autoDungeons, choices,
    landing, customStart, name, searchWorkers, searchBudgetMs } = draft;
  // An addon import may finish after the player has already picked another character.
  const updateDraft = (patch: Partial<GuideDraft>) => setDraft(current =>
    current.revision === revision ? { ...current, ...patch } : current);
  const choose = (entry?: RosterEntry | null, report?: CharacterProfile) => {
    const next = newDraft(revision + 1, entry, report);
    setDraft(current => current.revision === revision ? next : current);
  };
  const setSection = (selectedSection: Section) => updateDraft({ selectedSection });
  const setPreferences = (choices: PlanPreferences) => updateDraft({ choices });
  const selected = entry && (roster.find(row => row.key === entry.key) ?? entry);
  const profile = entry === undefined ? syncedProfile : selected?.profile ?? null;
  const matchedProfile = source && profileForGuide(guides, profile, source);
  const profileMatchesSource = Boolean(matchedProfile);
  const snapshot = source
    ? guideSnapshot(source, matchedProfile ?? null, regenerating ? undefined : progressMap[source.id])
    : profile;
  const validCharacter = Boolean(dataset && raceClassAllowed(dataset, character.race, character.class));
  const section = validCharacter ? selectedSection : "character";
  const inJourney = section !== "character" && section !== "generate";
  const step = inJourney ? "journey" : section;

  function move(direction: -1 | 1) {
    const next = SECTIONS[SECTIONS.indexOf(section) + direction];
    if (!next) return;
    setSection(next);
    // Bring the new tab into view even when the footer is a screen below it.
    window.requestAnimationFrame(() => {
      const target = wizard.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
        ?? wizard.current?.querySelector<HTMLButtonElement>('.wizard-step[aria-current="step"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    });
  }
  const startPosition = customStart && sameCharacter(customStart.owner, character) ? customStart.point : undefined;
  const inFlight = !startPosition && character.source === "addon" && character.onTaxi === true;
  const startingFlightPoint = inFlight && landing?.capture === character ? landing.id : undefined;
  const targetLevel = routeTargetLevel(character.level, requestedTarget);
  const preferences = useMemo(() => dataset ? journeyPreferences(dataset, character, choices) : choices, [dataset, character, choices]);
  const searchBudgetLabel = searchTimeLabel(searchBudgetMs);

  // Follow the character's level until the player manually changes the dungeon selection.
  useEffect(() => {
    if (source || !dataset) return;
    const next = defaultDungeons(dataset, character);
    if (sameIds(next, autoDungeons)) return;
    setDraft(current => current.revision !== revision ? current : {
      ...current, autoDungeons: next,
      choices: sameIds(current.choices.dungeons, autoDungeons) ? { ...current.choices, dungeons: next } : current.choices,
    });
  }, [source, autoDungeons, character, dataset, revision]);

  // Follow a fresh addon sync for the same character, including level and quest log.
  useEffect(() => {
    if (!profile || custom) return;
    setDraft(current => {
      if (current.revision !== revision || current.custom) return current;
      const previous = current.character;
      const next = previous === blankCharacter || (!source && !previous.name.trim()) ? profile
        : matchesWizardCharacter(previous, profile, source, profileMatchesSource) ? latestSnapshot(previous, profile, dataset) : previous;
      return next === previous ? current : { ...current, character: next };
    });
  }, [dataset, profile, source, profileMatchesSource, blankCharacter, custom, revision]);

  const onDone = useCallback(
    async (candidate: Guide): Promise<string | null> => {
      const guide = { ...candidate, generationSettings: { workers: searchWorkers, budgetMs: searchBudgetMs,
        ...(request?.startingFlightPoint && { startingFlightPoint: request.startingFlightPoint }) } };
      if (regenerating) {
        return source ? (await replaceGuide(source, guide, originalEpoch, profileAtSearch.current))?.id ?? null : null;
      }
      return await addGuide(guide, "generated") ? guide.id : null;
    },
    [addGuide, originalEpoch, source, regenerating, replaceGuide, request, searchBudgetMs, searchWorkers],
  );

  const requestPreview = useMemo<PlanRequest>(
    () => ({
      name: regenerating ? source?.name : name.trim() || undefined,
      character, startingFlightPoint, startPosition,
      preferences: { ...preferences, targetLevel },
    }),
    [character, name, preferences, regenerating, source, startingFlightPoint, startPosition, targetLevel],
  );

  if (!dataset) return null;
  if (regenerating && !source) {
    return (
      <div className="page wide">
        <PageHeader
          eyebrow="Regenerate guide"
          title="Guide not found"
          subtitle="This guide may have been deleted."
          actions={<Button variant="ghost" onClick={() => navigate("guides")}>Back to guides</Button>}
        />
      </div>
    );
  }
  const cls = classInfo(dataset, character.class);
  const race = raceInfo(dataset, character.race);
  const preferredZones = preferences.preferredZones.map((id) => dataset.zoneById.get(id)?.name).filter(Boolean);
  const excludedZones = preferences.excludedZones.map((id) => dataset.zoneById.get(id)?.name).filter(Boolean);
  const mandatoryDungeonCount = (preferences.mandatoryDungeons ?? []).length;
  const { questBatchSize, advancePickupReserve } = questPickupSettings(preferences);
  const syncAgeMinutes = snapshot?.source === "addon" && snapshot.updatedAt
    ? Math.max(0, (Date.now() - Date.parse(snapshot.updatedAt)) / 60_000)
    : null;
  const staleProfile = !custom && syncAgeMinutes != null && syncAgeMinutes >= 10 && profile &&
    matchesWizardCharacter(character, profile, source, profileMatchesSource);

  const changeCharacter = (next: CharacterProfile) => {
    const changedIdentity = !sameCharacterIdentity(character, next);
    if (!regenerating && next.source === "addon" && (custom || changedIdentity)) {
      choose(undefined, next);
      return;
    }
    updateDraft({ character: next, custom: custom || (!regenerating && changedIdentity && next.source === "manual") });
  };

  const canChoose = !regenerating && roster.length > 0;
  const selectedRow = custom ? undefined : selected ?? roster.find(row =>
    row.profile && snapshotKey(row.profile) === snapshotKey(character)) ??
    roster.find(row => source && row.guides.some(g => g.id === source.id));

  const generate = () => {
    if (!validCharacter || (inFlight && !startingFlightPoint)) return;
    profileAtSearch.current = profile;
    setRequest(requestPreview);
    setSection("generate");
  };

  if (request && step === "generate") {
    return (
      <div className="page wide wizard-page wizard-live">
        <GenerationView
          key={timerRefresh}
          onTimerExpired={() => setTimerRefresh(attempt => attempt + 1)}
          dataset={dataset}
          request={request}
          savedGuide={regenerating ? source ?? undefined : undefined}
          onDone={onDone}
          onCancel={() => { setRequest(null); setSection(FIRST_TAB); }}
          useLabel={regenerating ? "Apply & save" : "Save guide"}
          workers={searchWorkers}
          budgetMs={searchBudgetMs}
        />
      </div>
    );
  }

  const trainingChoices = [
    ...(preferences.routineClassTraining ? ["Class trainer visits"] : []),
    ...(preferences.professionTargets ?? []).map(({id, target}) => `${professionName(dataset, id)} ${target}`),
  ];
  const syncNotice = snapshot && staleProfile && (
    <div className="profile-sync-card">
      <span className="profile-sync-icon"><RefreshCw size={20} /></span>
      <div>
        <strong>Addon sync is {syncAgeLabel(syncAgeMinutes ?? 0)} old</strong>
        <span className="muted small">
          The profile shows level {snapshot.level} with {snapshot.questLog?.length ?? 0} quests in the log.
          In WoW, type <code>/reload</code> (or log out) so the addon writes the current level and quest log, then sync again.
        </span>
      </div>
      <Button
        variant="secondary"
        size="sm"
        icon={<RefreshCw size={14} />}
        onClick={async () => {
          const next = await syncProfile();
          if (!next) return;
          if (!regenerating && !sameCharacterIdentity(character, next)) {
            choose(undefined, next);
            return;
          }
          const matchesGuide = Boolean(source && profileForGuide(guides, next, source));
          setDraft(current => {
            if (current.revision !== revision) return current;
            if (matchesWizardCharacter(current.character, next, source, matchesGuide)) {
              return { ...current, character: latestSnapshot(current.character, next, dataset) };
            }
            return regenerating ? current : { ...current, character: next };
          });
        }}
      >
        Sync and use this character
      </Button>
    </div>
  );
  return (
    <div ref={wizard} className="page wide wizard-page">
      <PageHeader
        eyebrow={regenerating ? "Regenerate guide" : "New guide"}
        title={regenerating ? "Adjust your route" : "Build your route"}
        actions={
          <Button variant="ghost" onClick={() => navigate(regenerating && source ? `guide/${source.id}` : roster.length ? "guides" : "")}>
            Cancel
          </Button>
        }
      />

      <div className="wizard-steps">
        {STEPS.map((item, index) => {
          const active = item.id === step;
          const done = STEPS.findIndex((s) => s.id === step) > index;
          return (
            <button key={item.id} className={`wizard-step${active ? " active" : ""}${done ? " done" : ""}`}
              onClick={() => { if (!active) setSection(item.id === "journey" ? FIRST_TAB : item.id); }}
              type="button" aria-current={active ? "step" : undefined}
              disabled={!validCharacter && item.id !== "character"}>
              <span className="wizard-step-icon">{done ? <Check size={15} /> : item.icon}</span>
              <span>{item.label}</span>
              {index < STEPS.length - 1 && <span className="wizard-line" />}
            </button>
          );
        })}
      </div>

      {inJourney && syncNotice}

      {step === "character" && (
        <div className="wizard-layout">
          <Card className="wizard-main">
            <SectionTitle title="Who is leveling?" hint={!validCharacter && source?.generationOptionsUnavailable
              ? "Choose the race and class for this route. The addon export did not identify a playable combination."
              : canChoose ? "Choose a saved character or start with a custom one."
              : "Review your character details or import an addon profile."}
              action={canChoose && <CharacterPicker selected={selectedRow} choose={choose} />} />
            <CharacterEditor character={character} onChange={changeCharacter} targetLevel={targetLevel}
              onTargetChange={requestedTarget => updateDraft({ requestedTarget })} draftRevision={revision}>
              {syncNotice}
            </CharacterEditor>
            <div className="wizard-footer">
              <span className="muted small">Your race and class decide which quests are available.</span>
              <Button variant="primary" disabled={!validCharacter} onClick={() => move(1)}>Continue <ArrowRight size={16} /></Button>
            </div>
          </Card>
          <aside className="wizard-aside">
            <Card>
              <span className="eyebrow">Character preview</span>
              <div className="preview-character" style={{ ["--class-color" as string]: cls?.color ?? "#e0b85c" }}>
                <span className="preview-orb"><UserRound size={22} /></span>
                <div>
                  <strong>{character.name || "Unnamed hero"}</strong>
                  <span>{race?.name} {cls?.name}</span>
                  <span className="muted small">{race?.faction} · level {character.level} → {targetLevel}</span>
                </div>
              </div>
              <div className="preview-facts">
                <div><span>Quests in world</span><strong>{dataset.meta.counts.quests.toLocaleString()}</strong></div>
                <div><span>Zones</span><strong>{dataset.zones.filter((z) => z.quests > 0).length}</strong></div>
                <div><span>Dungeons</span><strong>{availableDungeons(dataset, character).length}</strong></div>
              </div>
            </Card>
            <Card className="tip-card">
              <Sparkles size={18} />
              <div>
                <strong>Starting mid-journey?</strong>
                <p className="muted small">Paste <code>/qr profile</code> to plan from your current position and quest log. Paste <code>/qr export</code> to continue your existing route.</p>
              </div>
            </Card>
          </aside>
        </div>
      )}

      {inJourney && (
        <div className="wizard-layout wizard-layout-fill">
          <Card className="wizard-main">
            <SectionTitle title="What should the route include?" hint={source?.generationOptionsUnavailable
              ? "This older addon export contains the route steps. Choose the options for your new route."
              : "Choose the content and the few constraints that matter. The defaults are a good starting point."} />
            <PreferencesEditor value={{ ...preferences, targetLevel }} onChange={setPreferences} character={character}
              tab={section} onTabChange={setSection} />
            <div className="wizard-footer">
              <Button variant="ghost" onClick={() => move(-1)} icon={<ArrowLeft size={16} />}>Back</Button>
              <Button variant="primary" onClick={() => move(1)}>Continue <ArrowRight size={16} /></Button>
            </div>
          </Card>
          <aside className="wizard-aside">
            <Card>
              <span className="eyebrow">At a glance</span>
              <div className="preview-facts vertical">
                <div><span>Target</span><strong>Level {targetLevel}</strong></div>
                <div><span>Dungeons</span><strong>{preferences.dungeons.length ? `${preferences.dungeons.length} selected${mandatoryDungeonCount ? ` · ${mandatoryDungeonCount} required` : ""}` : "None"}</strong></div>
                <div><span>Reputation goals</span><strong>{preferences.reputationGoals.length ? `${preferences.reputationGoals.length} selected` : "None"}</strong></div>
                <div><span>Class quests</span><strong>{preferences.includeClassQuests ? "Included" : "Excluded"}</strong></div>
                <div><span>Rare mob quests</span><strong>{preferences.includeRareQuests ? "Included" : "Excluded"}</strong></div>
                {trainingChoices.length > 0 && <div><span>Training</span><strong>{trainingChoices.join(", ")}</strong></div>}
                <div><span>Outdoor combat</span><strong>{preferences.allowGroupQuests ? "Group" : "Solo"}</strong></div>
                <div><span>Profession quests</span><strong>{preferences.professions.length ? preferences.professions.map((id) => professionName(dataset, id)).join(", ") : "None"}</strong></div>
              </div>
            </Card>
            {preferredZones.length > 0 && (
              <Card><span className="eyebrow">Preferred zones</span><div className="tag-list">{preferredZones.map((z) => <Badge key={z} tone="gold">{z}</Badge>)}</div></Card>
            )}
            {excludedZones.length > 0 && (
              <Card><span className="eyebrow">Skipping</span><div className="tag-list">{excludedZones.map((z) => <Badge key={z} tone="red">{z}</Badge>)}</div></Card>
            )}
          </aside>
        </div>
      )}

      {step === "generate" && (
        <div className="wizard-layout wizard-review">
          <Card className="wizard-main">
            <SectionTitle
              title={regenerating ? "Ready to regenerate the route" : "Ready to compute your route"}
              hint={
                regenerating
                  ? `After building the first route, the planner tries alternatives for up to ${searchBudgetLabel}. Choose Apply & save when you’re ready to replace your guide.`
                  : "The planner reads the Forever quest world, scores hubs and builds a step-by-step route."
              }
            />
            <div className="wizard-review-body">
              <StartPositionField dataset={dataset} character={character} value={startPosition}
                onChange={point => updateDraft({ customStart: point && { owner: character, point } })} />
              {inFlight && (
                <label className="field">
                  <span>Flight destination</span>
                  <Select value={startingFlightPoint ?? ""} onChange={id => updateDraft({ landing: { capture: character, id: Number(id) } })}>
                    <option value="">Choose your landing station</option>
                    {taxiLandingChoices(dataset, character.race).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                  <small className="muted">Your profile was captured during a flight. Start the route at your destination, or sync again after landing.</small>
                </label>
              )}
              {regenerating ? (
                <div className="summary-line">
                  <Sparkles size={16} />
                  <span>This guide keeps its name and place in your library. Completed step ticks will be reset.</span>
                </div>
              ) : (
                <label className="field">
                  <span>Guide name <small className="muted">(optional)</small></span>
                  <input className="text-input" value={name} onChange={e => updateDraft({ name: e.target.value })} placeholder={`${race?.name ?? "Character"} ${cls?.name ?? ""} ${character.level}-${targetLevel}`} />
                </label>
              )}
              <label className="field">
                <span>Route search workers <small className="muted">({maxWorkers} available on this PC)</small></span>
                <Select value={searchWorkers} onChange={value => updateDraft({ searchWorkers: Number(value) })}>
                  {Array.from({ length: maxWorkers }, (_, index) => {
                    const count = index + 1;
                    return <option key={count} value={count}>{count} {count === 1 ? "worker" : "workers"}</option>;
                  })}
                </Select>
              </label>
              <label className="field">
                <span>Time to improve the first route <small className="muted">{searchBudgetLabel}</small></span>
                <input
                  className="range-input"
                  type="range"
                  min={10}
                  max={1800}
                  step={10}
                  value={Math.round(searchBudgetMs / 1000)}
                  onChange={event => updateDraft({ searchBudgetMs: Number(event.target.value) * 1000 })}
                  style={{ ["--range-progress" as string]: `${((searchBudgetMs - 10_000) / (1_800_000 - 10_000)) * 100}%` }}
                />
                <span className="range-scale"><span>10s</span><span>30m</span></span>
              </label>
              <p className="muted small">Each worker uses one CPU core. More workers can try more routes in the available time.</p>
            </div>
            <div className="wizard-footer">
              <Button variant="ghost" onClick={() => move(-1)} icon={<ArrowLeft size={16} />}>Back</Button>
              <Button variant="primary" size="lg" disabled={inFlight && !startingFlightPoint} onClick={generate} icon={<Sparkles size={17} />}>{regenerating ? "Regenerate guide" : "Generate guide"}</Button>
            </div>
          </Card>
          <aside className="wizard-aside" aria-label="Route summary">
            <Card>
              <span className="eyebrow">Route summary</span>
              <div className="review-grid">
                <div className="review-card">
                  <span className="eyebrow">Character</span>
                  <strong>{character.name}</strong>
                  <span>{race?.name} {cls?.name} · {character.level} → {targetLevel}</span>
                  <span>Last known location: {characterLocation(character) ?? "Unknown"}</span>
                </div>
                {character.hearth && (
                  <div className="review-card">
                    <span className="eyebrow">Hearthstone</span>
                    <strong>{character.hearth}</strong>
                    <span>Starting bind · the route can rebind when it saves time</span>
                  </div>
                )}
                <div className="review-card">
                  <span className="eyebrow">Quest pickups</span>
                  <strong>{questBatchSize === 1 ? "One quest per batch" : `Up to ${questBatchSize} quests per batch`}</strong>
                  <span>{advancePickupHint(advancePickupReserve)}</span>
                </div>
                <div className="review-card">
                  <span className="eyebrow">Reputation goals</span>
                  <strong>{preferences.reputationGoals.length ? `${preferences.reputationGoals.length} selected` : "None"}</strong>
                  <span>Quests awarding these factions are favoured</span>
                </div>
                <div className="review-card">
                  <span className="eyebrow">Quest choices</span>
                  <strong>Class quests {preferences.includeClassQuests ? "included" : "excluded"}</strong>
                  <span>Rare mob quests {preferences.includeRareQuests ? "included" : "excluded"}</span>
                </div>
                <div className="review-card">
                  <span className="eyebrow">World</span>
                  <strong>{preferredZones.length ? `${preferredZones.length} preferred zones` : "All zones open"}</strong>
                  <span>{preferences.allowGroupQuests ? "Outdoor group" : "Solo outdoors"} · {excludedZones.length ? `${excludedZones.length} excluded` : "No zones excluded"} · {preferences.dungeons.length ? `${preferences.dungeons.length} dungeons selected${mandatoryDungeonCount ? ` (${mandatoryDungeonCount} required)` : ""}` : "no dungeons"}</span>
                </div>
                {trainingChoices.length > 0 && <div className="review-card">
                  <span className="eyebrow">Training</span>
                  <strong>{trainingChoices.join(", ")}</strong>
                  <span>Travel estimates exclude time gathering materials and practicing skills.</span>
                </div>}
                <div className="review-card">
                  <span className="eyebrow">Profession quests</span>
                  <strong>{preferences.professions.length ? preferences.professions.map((id) => professionName(dataset, id)).join(", ") : "None selected"}</strong>
                  <span>Optional steps where they fit</span>
                </div>
              </div>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
