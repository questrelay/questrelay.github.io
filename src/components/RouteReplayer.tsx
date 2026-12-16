import { useMemo, useState, type ReactNode } from "react";
import type { Dataset, Guide } from "../core/types";
import { mapLegs } from "../core/mapWalks";
import { replayStep } from "../core/travelReplay";
import { replayRewards } from "../core/replayRewards";
import { PlaybackClock, TravelReadout } from "./MapPlayback";
import { Button, Card, EmptyState, Select } from "./ui";
import { ChevronLeft, ChevronRight, Map as MapIcon, Pause, Play, RotateCcw, SkipForward } from "lucide-react";

export type Playback = "idle" | "playing" | "paused" | "finished";

interface RouteReplayerProps {
  guide: Guide;
  dataset: Dataset;
  index: number;
  onSeek: (index: number) => void;
  playback: Playback;
  onPlaybackChange: (playback: Playback) => void;
  rewardAction: ReactNode;
  onMakeCurrent?: () => void;
  children: ReactNode;
}

export function RouteReplayer({ guide, dataset, index, onSeek, playback, onPlaybackChange, rewardAction, onMakeCurrent, children }: RouteReplayerProps) {
  const steps = guide.steps;
  const rewardIndices = useMemo(
    () => Array.from(replayRewards(steps, dataset).rewardsByStep.keys()), [steps, dataset],
  );
  const [speed, setSpeed] = useState(1);
  const lastIndex = steps.length - 1;
  const playing = playback === "playing";
  const active = playing || playback === "paused";
  const legs = useMemo(() => mapLegs(steps, guide.startPosition ?? guide.character), [steps, guide.startPosition, guide.character]);
  const route = useMemo(() => active && steps[index] ? replayStep(dataset, guide, index, legs) : undefined,
    [active, steps, index, dataset, guide, legs]);

  if (!steps.length) {
    return (
      <Card>
        <EmptyState icon={<MapIcon size={28} />} title="Nothing to replay">
          This guide does not contain any steps.
        </EmptyState>
      </Card>
    );
  }

  const current = steps[index];
  const nextReward = rewardIndices.find(stepIndex => stepIndex > index);
  const progress = lastIndex > 0 ? index / lastIndex : 1;
  const position = `Step ${index + 1} of ${steps.length}`;

  const seek = (next: number) => {
    onPlaybackChange("idle");
    onSeek(next);
  };
  const togglePlay = () => {
    if (playback === "finished") onSeek(0);
    onPlaybackChange(playing ? "paused" : "playing");
  };

  return (
    <div className="guide-map-pane replay">
      <PlaybackClock dataset={dataset} route={route} speed={playing ? speed : 0}
        onAdvance={() => index === lastIndex ? onPlaybackChange("finished") : onSeek(index + 1)}>
        <Card className="replay-controls">
          <div className="replay-position">
            <span>{position}</span>
            <strong>{current.title}</strong>
            {onMakeCurrent && <Button variant="ghost" size="sm" onClick={onMakeCurrent}>Make current step</Button>}
          </div>
          {current.personalNote && <p className="step-personal-note"><strong>My note</strong> {current.personalNote}</p>}
          <div className="replay-buttons" role="group" aria-label="Replay controls">
            <Button variant="primary" size="sm" onClick={togglePlay} icon={playing ? <Pause size={15} /> : <Play size={15} />}>
              {playing ? "Pause" : playback === "finished" ? "Replay" : "Play"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => seek(index - 1)} disabled={index === 0} icon={<ChevronLeft size={15} />}>Prev</Button>
            <Button variant="ghost" size="sm" onClick={() => seek(index + 1)} disabled={index === lastIndex} icon={<ChevronRight size={15} />}>Next</Button>
            <Button variant="ghost" size="sm" onClick={() => seek(0)} disabled={index === 0 && playback === "idle"} icon={<RotateCcw size={15} />}>Reset</Button>
            <Button variant="ghost" size="sm" onClick={() => nextReward != null && seek(nextReward)} disabled={nextReward == null} icon={<SkipForward size={15} />}>Next reward</Button>
            {rewardAction}
            <label className="replay-speed">
              <span>Speed</span>
              <Select value={String(speed)} onChange={(value) => setSpeed(Number(value))}>
                <option value="0.5">0.5×</option>
                <option value="1">1×</option>
                <option value="2">2×</option>
                <option value="4">4×</option>
                <option value="8">8×</option>
                <option value="16">16×</option>
                <option value="32">32×</option>
                <option value="64">64×</option>
              </Select>
            </label>
          </div>
          <TravelReadout />
          <input
            className="range-input replay-scrub"
            type="range"
            min={0}
            max={lastIndex}
            disabled={lastIndex === 0}
            value={index}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Route step"
            aria-valuetext={`${position}: ${current.title}`}
            style={{ ["--range-progress" as string]: `${progress * 100}%` }}
          />
        </Card>

        {children}
      </PlaybackClock>
    </div>
  );
}
