/**
 * Viewer preferences that outlive a page load: whether the G-code inspector is
 * open, the playback visuals (current-line highlight, camera follow, speed)
 * and the view toggles (projection, extrusion, axes, plate).
 * Stored in localStorage; any missing or unreadable value falls back to the
 * default, so adding an option never breaks a stored older set.
 */
export interface ViewOptions {
  /** G-code inspector overlay is open. */
  inspectorOpen: boolean;
  /** Details overlay (file info, measure, analysis) is open. */
  detailsOpen: boolean;
  /** Inspector scrolls to and marks the line playback/scrubbing has reached. */
  inspectorFollowsPlayback: boolean;
  /** Draw the current line's segment(s) as a highlight in the 3D view. */
  highlightCurrentLine: boolean;
  /** Camera keeps the tool centre point in view while playing / stepping. */
  cameraFollowsTool: boolean;
  /** Play runs this many times faster than the estimated print time. */
  playbackSpeed: number;
  /** Orthographic (true) or perspective (false) camera. */
  orthographic: boolean;
  showExtrusion: boolean;
  showAxes: boolean;
  /** Build plate, grid and machine volume. */
  showPlate: boolean;
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  inspectorOpen: false,
  detailsOpen: true,
  inspectorFollowsPlayback: true,
  highlightCurrentLine: true,
  cameraFollowsTool: false,
  playbackSpeed: 10,
  orthographic: false,
  showExtrusion: true,
  showAxes: true,
  showPlate: true,
};

const STORAGE_KEY = 'gcode-review-view-options';

export function loadViewOptions(): ViewOptions {
  const options = { ...DEFAULT_VIEW_OPTIONS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<keyof ViewOptions, unknown>>;
    const target = options as unknown as Record<string, unknown>;
    for (const key of Object.keys(options) as Array<keyof ViewOptions>) {
      const value = stored[key];
      // Only take a stored value of the same type as the default.
      if (typeof value === typeof options[key] && (typeof value !== 'number' || Number.isFinite(value))) {
        target[key] = value;
      }
    }
  } catch {
    // Private mode / corrupted value: defaults are fine.
  }
  return options;
}

export function saveViewOptions(options: ViewOptions): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Storage unavailable — the choice just won't persist.
  }
}
