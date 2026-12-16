import { lazy, Suspense, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { remainingXpToCap } from "../core/data";
import { currentStep } from "../core/guide";
import type { CharacterProfile, Dataset, Guide, GuideProgress, GuideStep } from "../core/types";
import { GuideStepList } from "./GuideStepList";
import { GuideMapCard } from "./MapView";
import { QuestRewardsButton } from "./QuestRewardsButton";
import { RouteReplayer, type Playback } from "./RouteReplayer";
import { Button, Card } from "./ui";
const GuideEditDialog = lazy(() => import("./GuideEditDialog"));

interface GuideStepsProps {
  guide: Guide;
  dataset: Dataset;
  progress: GuideProgress;
  profile: CharacterProfile | null;
  onToggle: (stepId: string, done: boolean) => void;
  onMakeCurrent: (step: GuideStep) => void;
  actions: ReactNode;
}

export function GuideSteps({ guide, dataset, progress, profile, onToggle, onMakeCurrent, actions }: GuideStepsProps) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [playback, setPlayback] = useState<Playback>("idle");
  const pause = () => { if (playback === "playing") setPlayback("paused"); };
  const [editing, setEditing] = useState(false);
  const current = currentStep(guide, progress);
  const currentIndex = current ? guide.steps.indexOf(current) : 0;
  const index = previewIndex ?? currentIndex;
  const selected = guide.steps[index];
  const characterLevel = Math.max(progress.level, profile?.level ?? 0);
  const completed = selected && progress.completed.includes(selected.id);
  const rewardLevel = completed ? selected.level ?? characterLevel : Math.max(characterLevel, selected?.level ?? 0);
  const liveXp = Math.max(progress.level === characterLevel ? progress.xp : 0, profile?.level === characterLevel ? profile.xp : 0);
  const rewardLimit = completed ? undefined : remainingXpToCap(dataset.meta, characterLevel, liveXp);

  function followCurrent() {
    setPlayback("idle");
    setPreviewIndex(null);
  }

  function previewStep(stepId: string) {
    const next = guide.steps.findIndex(step => step.id === stepId);
    if (next < 0) return;
    setPlayback("idle");
    setPreviewIndex(stepId === current?.id ? null : next);
  }

  return (
    <div className="guide-workbench">
      <Card className="steps-card guide-steps-pane">
        <div className="card-head">
          <div><span className="eyebrow">The route</span><h2>Every step, in order</h2></div>
          <div className="step-header-actions">{actions}<Button size="sm" variant="ghost" disabled={!selected}
            onClick={() => { pause(); setEditing(true); }} icon={<Pencil size={14} />}>Edit a copy</Button></div>
        </div>
        <GuideStepList guide={guide} dataset={dataset} progress={progress} profile={profile} previewStepId={selected?.id}
          onSelect={step => previewStep(step.id)}
          onToggle={(stepId, done) => {
            followCurrent();
            onToggle(stepId, done);
          }} />
      </Card>
      <RouteReplayer guide={guide} dataset={dataset} index={index} playback={playback} onPlaybackChange={setPlayback}
        onSeek={setPreviewIndex}
        rewardAction={selected && <QuestRewardsButton key={selected.id} dataset={dataset} step={selected}
          race={guide.character.race} level={rewardLevel} diplomatRank={guide.character.diplomatRank}
          xpLimit={rewardLimit} onOpen={pause} />}
        onMakeCurrent={selected && selected.id !== current?.id ? () => {
          onMakeCurrent(selected);
          followCurrent();
        } : undefined}>
        <GuideMapCard steps={guide.steps} origin={guide.startPosition ?? guide.character} activeStepId={selected?.id} profile={profile}
          title="Route map" defaultMode="zone" onStepSelect={previewStep} fill />
      </RouteReplayer>
      {editing && <Suspense fallback={<span role="status">Opening route editor…</span>}>
        <GuideEditDialog source={guide} dataset={dataset} progress={progress} initialIndex={index} onClose={() => setEditing(false)} />
      </Suspense>}
    </div>
  );
}
