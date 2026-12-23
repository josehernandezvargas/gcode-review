import { formatClock } from '../analysis';

export type ScrubMode = 'time' | 'points' | 'layers';

/**
 * What playback needs to know about the loaded file: its estimated timeline
 * (see src/analysis/timing.ts) and how moves group into layers.
 */
export interface PlaybackTimeline {
  totalSeconds: number;
  moveCount: number;
  layerCount: number;
  /** Tool position at time t: move index and fraction (0–1) along it. */
  locate(t: number): { moveIndex: number; fraction: number };
  /** Time at which move i ends; -1 gives 0. */
  moveEndTime(moveIndex: number): number;
  /** Time at which move i starts. */
  moveStartTime(moveIndex: number): number;
  /** Exclusive end move of a layer. */
  layerEndMove(layerIndex: number): number;
  /** Layer a move belongs to. */
  layerOfMove(moveIndex: number): number;
}

export interface PlaybackPosition {
  /** Seconds since the first move (estimated). */
  time: number;
  /** Move the tool is on; moves before it are complete. -1 = nothing revealed. */
  moveIndex: number;
  /** How far along `moveIndex` (0–1). 1 = the move is complete. */
  fraction: number;
  /** True while Play is running (as opposed to a scrub or jump). */
  playing: boolean;
}

export interface PlaybackElements {
  playPauseButton: HTMLButtonElement;
  scrubber: HTMLInputElement;
  label: HTMLElement;
  timeLabel: HTMLElement;
  speedSelect: HTMLSelectElement;
  modeTimeRadio: HTMLInputElement;
  modeLayersRadio: HTMLInputElement;
  modePointsRadio: HTMLInputElement;
}

export interface PlaybackController {
  /** Call once a file is parsed (or its timeline is re-estimated). Keeps the position on a re-estimate. */
  setTimeline(timeline: PlaybackTimeline, keepPosition?: boolean): void;
  /** Stops playback and reveals up to the end of `layerIndex`, switching to layer mode. */
  showLayer(layerIndex: number): void;
  /** Goes to the number the label shows: a 1-based point in Points mode, else a 1-based layer. Keeps the mode. */
  goToNumber(value: number): void;
  /** That number, and how high it goes. */
  getNumber(): { value: number; max: number };
  /** Stops playback and reveals moves 0…`moveIndex`, switching to Points mode. */
  showMove(moveIndex: number): void;
  togglePlay(): void;
  isPlaying(): boolean;
  getPosition(): PlaybackPosition;
  dispose(): void;
}

/** Resolution of the scrubber in Time mode. */
const TIME_STEPS = 10000;
/**
 * Longest a single animation frame may advance the clock (real seconds). A
 * backgrounded tab resumes with one huge frame; without this it would jump
 * straight to the end.
 */
const MAX_FRAME_SECONDS = 0.1;

/**
 * Drives the scrubber + play/pause button. Play runs on a clock: the tool
 * moves through each segment at its planned speed (times the playback speed),
 * so short fast moves flash by and long slow ones take their time — the way
 * the printer runs the file. The scrubber can step by time, by individual
 * moves ("points") or by whole layers; all three share one position.
 */
export function initPlayback(
  elements: PlaybackElements,
  onChange: (position: PlaybackPosition) => void,
): PlaybackController {
  const { playPauseButton, scrubber, label, timeLabel, speedSelect, modeTimeRadio, modeLayersRadio, modePointsRadio } =
    elements;

  let timeline: PlaybackTimeline | null = null;
  let mode: ScrubMode = modeLayersRadio.checked ? 'layers' : modePointsRadio.checked ? 'points' : 'time';
  let position: PlaybackPosition = { time: 0, moveIndex: -1, fraction: 1, playing: false };
  let playing = false;
  let frameId: number | null = null;
  let lastFrameAt = 0;

  function speed(): number {
    const value = Number(speedSelect.value);
    return Number.isFinite(value) && value > 0 ? value : 1;
  }

  function currentLayer(): number {
    if (!timeline || position.moveIndex < 0) return 0;
    return timeline.layerOfMove(position.moveIndex);
  }

  function updateScrubberAndLabels(): void {
    const total = timeline?.totalSeconds ?? 0;
    const moveCount = timeline?.moveCount ?? 0;
    const layerCount = timeline?.layerCount ?? 0;
    switch (mode) {
      case 'time':
        scrubber.max = String(TIME_STEPS);
        scrubber.value = String(total > 0 ? Math.round((position.time / total) * TIME_STEPS) : 0);
        label.textContent = `Layer ${layerCount > 0 ? currentLayer() + 1 : 0} / ${layerCount}`;
        break;
      case 'points':
        scrubber.max = String(Math.max(0, moveCount - 1));
        scrubber.value = String(Math.max(0, position.moveIndex));
        label.textContent = `Point ${moveCount > 0 ? position.moveIndex + 1 : 0} / ${moveCount}`;
        break;
      case 'layers':
        scrubber.max = String(Math.max(0, layerCount - 1));
        scrubber.value = String(currentLayer());
        label.textContent = `Layer ${layerCount > 0 ? currentLayer() + 1 : 0} / ${layerCount}`;
        break;
    }
    timeLabel.textContent = `${formatClock(position.time)} / ${formatClock(total)}`;
  }

  function emit(): void {
    position = { ...position, playing };
    updateScrubberAndLabels();
    onChange(position);
  }

  function goToTime(t: number): void {
    if (!timeline) return;
    const time = Math.max(0, Math.min(t, timeline.totalSeconds));
    const located = timeline.locate(time);
    position = { time, moveIndex: located.moveIndex, fraction: located.fraction, playing };
    emit();
  }

  /** Reveal through the end of a move (complete). */
  function goToMove(moveIndex: number): void {
    if (!timeline) return;
    const index = Math.max(-1, Math.min(moveIndex, timeline.moveCount - 1));
    position = { time: timeline.moveEndTime(index), moveIndex: index, fraction: 1, playing };
    emit();
  }

  function goToLayer(layerIndex: number): void {
    if (!timeline) return;
    const layer = Math.max(0, Math.min(layerIndex, timeline.layerCount - 1));
    goToMove(timeline.layerEndMove(layer) - 1);
  }

  function stop(): void {
    playing = false;
    playPauseButton.textContent = 'Play';
    playPauseButton.setAttribute('aria-pressed', 'false');
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
  }

  function tick(now: number): void {
    if (!playing || !timeline) return;
    // The first frame can carry a timestamp from just before Play was pressed.
    const dt = Math.max(0, Math.min((now - lastFrameAt) / 1000, MAX_FRAME_SECONDS));
    lastFrameAt = now;
    const next = position.time + dt * speed();
    if (next >= timeline.totalSeconds) {
      goToTime(timeline.totalSeconds);
      stop();
      emit(); // final position, reported as not playing
      return;
    }
    goToTime(next);
    frameId = requestAnimationFrame(tick);
  }

  function play(): void {
    if (!timeline || timeline.moveCount === 0) return;
    if (position.time >= timeline.totalSeconds - 1e-9) {
      position = { time: 0, moveIndex: -1, fraction: 1, playing: true };
    }
    playing = true;
    playPauseButton.textContent = 'Pause';
    playPauseButton.setAttribute('aria-pressed', 'true');
    lastFrameAt = performance.now();
    frameId = requestAnimationFrame(tick);
  }

  function togglePlay(): void {
    if (playing) {
      stop();
      emit();
    } else {
      play();
    }
  }

  function setMode(next: ScrubMode): void {
    if (next === mode) return;
    mode = next;
    updateScrubberAndLabels();
  }

  playPauseButton.addEventListener('click', togglePlay);

  scrubber.addEventListener('input', () => {
    stop();
    const value = Number(scrubber.value);
    if (mode === 'time') goToTime(((timeline?.totalSeconds ?? 0) * value) / TIME_STEPS);
    else if (mode === 'points') goToMove(value);
    else goToLayer(value);
  });

  modeTimeRadio.addEventListener('change', () => modeTimeRadio.checked && setMode('time'));
  modePointsRadio.addEventListener('change', () => modePointsRadio.checked && setMode('points'));
  modeLayersRadio.addEventListener('change', () => modeLayersRadio.checked && setMode('layers'));

  function setTimeline(next: PlaybackTimeline, keepPosition = false): void {
    const wasPlaying = playing;
    const previous = position;
    stop();
    const previousTimeline = timeline;
    timeline = next;
    scrubber.min = '0';
    if (keepPosition && previousTimeline && previous.moveIndex >= 0 && previous.moveIndex < next.moveCount) {
      // Same file, new estimate: stay on the same spot along the same move.
      const start = next.moveStartTime(previous.moveIndex);
      const end = next.moveEndTime(previous.moveIndex);
      const time = start + (end - start) * previous.fraction;
      position = { time, moveIndex: previous.moveIndex, fraction: previous.fraction, playing: false };
      emit();
      if (wasPlaying) play();
      return;
    }
    goToMove(next.moveCount - 1);
  }

  function showLayer(layerIndex: number): void {
    stop();
    if (mode !== 'layers') {
      modeLayersRadio.checked = true;
      setMode('layers');
    }
    goToLayer(layerIndex);
  }

  function showMove(moveIndex: number): void {
    stop();
    if (mode !== 'points') {
      modePointsRadio.checked = true;
      setMode('points');
    }
    goToMove(moveIndex);
  }

  function goToNumber(value: number): void {
    stop();
    if (mode === 'points') goToMove(Math.round(value) - 1);
    else goToLayer(Math.round(value) - 1);
  }

  function getNumber(): { value: number; max: number } {
    return mode === 'points'
      ? { value: position.moveIndex + 1, max: timeline?.moveCount ?? 0 }
      : { value: currentLayer() + 1, max: timeline?.layerCount ?? 0 };
  }

  return {
    goToNumber,
    getNumber,
    setTimeline,
    showLayer,
    showMove,
    togglePlay,
    isPlaying: () => playing,
    getPosition: () => position,
    dispose: stop,
  };
}
