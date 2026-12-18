import { useMemo, useState } from "react";
import { useApp } from "../state";
import { cloneGuide, formatDuration, progressFraction } from "../core/guide";
import { classInfo, raceInfo } from "../core/data";
import { GUIDE_FILE_SUFFIX } from "../core/addon";
import { confirmAction } from "../core/desktop";
import { AddonRouteImport } from "../components/AddonRouteImport";
import { CharacterRoster } from "../components/CharacterRoster";
import { journeyPath } from "../core/characterRoster";
import { SavedRouteComparison } from "../components/SavedRouteComparison";
import { Badge, Button, Card, EmptyState, PageHeader, ProgressBar, SearchInput } from "../components/ui";
import { CheckCircle2, Copy, Download, Map as MapIcon, PlusCircle, RefreshCw, Search, Trash2, Upload } from "lucide-react";

export function GuidesPage() {
  const { dataset, guides, roster, characterLocation, activeId, setActiveId, navigate, removeGuide, exportGuideFile, importGuideFile, addGuide, progressMap, notify, syncAddon, settings } = useApp();
  const [query, setQuery] = useState("");
  const [characterFilter, setCharacterFilter] = useState("all");
  const [pair, setPair] = useState<[string, string] | null>(null);

  const selected = roster.find(row => row.key === characterFilter && row.guides.length);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (selected?.guides ?? guides)
      .filter((g) => !q || `${g.name} ${g.character.name} ${g.character.realm ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : b.createdAt.localeCompare(a.createdAt)));
  }, [activeId, selected, guides, query]);

  if (!dataset) return null;
  const baseline = pair && (guides.find(guide => guide.id === pair[0]) ?? guides[0]);
  const candidate = pair && (guides.find(guide => guide.id === pair[1] && guide.id !== baseline?.id) ??
    guides.find(guide => guide.id !== baseline?.id));
  const comparing = Boolean(baseline && candidate);
  const toggleComparison = () => {
    if (comparing) return setPair(null);
    const first = guides.find(guide => guide.id === activeId) ?? guides[0];
    const second = guides.find(guide => guide.id !== first?.id);
    if (first && second) setPair([first.id, second.id]);
  };

  const activate = async (id: string) => {
    if (!await setActiveId(id)) return;
    notify("Active guide changed.", "success");
    if (settings.addonInstalled) syncAddon();
  };

  return (
    <div className="page library-page">
      <PageHeader
        eyebrow="Library"
        title="My guides"
        subtitle="Choose a character or guide to see journey progress and equipment. The addon follows your active guide."
        actions={
          <>
            {guides.length > 1 && <Button variant="secondary" aria-expanded={comparing}
              onClick={toggleComparison}>{comparing ? "Close comparison" : "Compare"}</Button>}
            <Button variant="secondary" onClick={() => importGuideFile()} icon={<Upload size={16} />}>Import file</Button>
            <AddonRouteImport />
            <Button variant="primary" onClick={() => navigate("new")} icon={<PlusCircle size={16} />}>New guide</Button>
          </>
        }
      />

      {baseline && candidate ? <section className="library-comparison card" aria-label="Compare saved guides" tabIndex={0}>
        <h2>Compare saved guides</h2>
        <div className="comparison-pickers">
          {(["Baseline", "Candidate"] as const).map(label => {
            const isBaseline = label === "Baseline";
            return <label className="field" key={label}>{label} guide
              <select className="select" value={isBaseline ? baseline.id : candidate.id}
                onChange={event => setPair(isBaseline ? [event.target.value, candidate.id] : [baseline.id, event.target.value])}>
                {guides.map((g, index) => <option key={g.id} value={g.id} disabled={g.id === (isBaseline ? candidate.id : baseline.id)}>
                  {index + 1}. {g.name} · {g.character.name}
                </option>)}
              </select>
            </label>;
          })}
          <Button onClick={() => setPair([candidate.id, baseline.id])}>Swap guides</Button>
        </div>
        <SavedRouteComparison dataset={dataset} saved={baseline} candidate={candidate} />
      </section> : <div className="library-body">
      <CharacterRoster />
      <div className="library-toolbar">
        <h2>Saved guides</h2>
        <SearchInput value={query} onChange={setQuery} placeholder="Search guides or characters…" />
        <div className="library-filters">
          <select className="select" aria-label="Filter by character" value={selected?.key ?? "all"} onChange={event => setCharacterFilter(event.target.value)}>
            <option value="all">All characters</option>
            {roster.filter(row => row.guides.length).map(row => {
              const character = row.profile ?? row.guides[0].character;
              return <option key={row.key} value={row.key}>
                {character.name}{character.realm ? ` · ${character.realm}` : ""} ({row.guides.length})
              </option>;
            })}
          </select>
          <span className="muted small">{filtered.length} of {guides.length} guides</span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState icon={<MapIcon size={28} />} title={guides.length ? "No guides match that search" : "No guides yet"} action={<Button variant="primary" onClick={() => navigate("new")} icon={<PlusCircle size={16} />}>Create your first guide</Button>}>
            {guides.length ? "Try a different name." : "A guide is a route from your character's level to your target level, with zones, quests and steps."}
          </EmptyState>
        </Card>
      ) : (
        <div className="guide-list" role="region" aria-label="Saved guides">
          {filtered.map((guide) => {
            const progress = progressMap[guide.id];
            const fraction = progress ? progressFraction(guide, progress) : 0;
            const cls = classInfo(dataset, guide.character.class);
            const race = raceInfo(dataset, guide.character.race);
            const active = guide.id === activeId;
            return (
              <article key={guide.id} className={`card guide-card${active ? " active" : ""}`}>
                <div className="guide-card-top">
                  <div className="guide-identity">
                    <span className="guide-orb" style={{ ["--class-color" as string]: cls?.color ?? "#e0b85c" }}>{guide.character.level}</span>
                    <div>
                      <div className="guide-title-row">
                        <h3><a className="guide-title-link" href={`#/${journeyPath(guide.id)}`}>{guide.name}</a></h3>
                        {active && <Badge tone="gold"><CheckCircle2 size={12} /> Active</Badge>}
                      </div>
                      <span className="muted small">{guide.character.name}{guide.character.realm && ` · ${guide.character.realm}`} · {race?.name} {cls?.name} · level {guide.character.level}–{guide.summary.targetLevel}</span>
                      <div className="muted small">Last known location: {characterLocation(guide.character) ?? "Unknown"}</div>
                    </div>
                  </div>
                  <span className="guide-date">{new Date(guide.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                </div>
                <div className="guide-stats">
                  <span><strong>{guide.summary.questCount}</strong> quests</span>
                  <span><strong>{guide.summary.stepCount}</strong> steps</span>
                  <span><strong>{guide.summary.zones.length}</strong> zones</span>
                  <span><strong>{formatDuration(guide.summary.estimatedMinutes)}</strong> est.</span>
                </div>
                {progress && <ProgressBar value={fraction} label={`${progress.completed.length} of ${guide.steps.length} steps`} showValue tone={active ? "gold" : "blue"} />}
                <div className="guide-card-actions">
                  <Button size="sm" variant={active ? "secondary" : "primary"} onClick={(e) => { e.stopPropagation(); activate(guide.id); }} disabled={active}>
                    {active ? "Active" : "Follow this guide"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); navigate(`regenerate/${guide.id}`); }} icon={<RefreshCw size={14} />} title={`Regenerate ${guide.name}`} aria-label={`Regenerate ${guide.name}`} />
                  <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); exportGuideFile(guide); }} icon={<Download size={14} />}>Export</Button>
                  <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); addGuide(cloneGuide(guide), "copy"); }} icon={<Copy size={14} />}>Clone</Button>
                  <Button size="sm" variant="ghost" onClick={async (e) => {
                    e.stopPropagation();
                    if (await confirmAction(`Delete “${guide.name}”? This cannot be undone.`)) removeGuide(guide.id);
                  }} icon={<Trash2 size={14} />} aria-label={`Delete ${guide.name}`} />
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="library-note">
        <Search size={15} />
        <span>Guides are stored locally. Use Export to share a <code>{GUIDE_FILE_SUFFIX}</code> file.</span>
      </div>
      </div>}
    </div>
  );
}
