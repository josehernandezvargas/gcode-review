/**
 * Viewer preferences that outlive a page load: whether the G-code inspector is
 * open, and the playback visuals (current-line highlight, camera follow).
 * Stored in localStorage; any missing or unreadable value falls back to the
 * default, so adding an option never breaks a stored older set.
 */
export interface ViewOptions {
  /** G-code inspector side panel is open. */
  inspectorOpen: boolean;
  /** Inspector scrolls to and marks the line playback/scrubbing has reached. */
  inspectorFollowsPlayback: boolean;
  /** Draw the current line's segment(s) as a highlight in the 3D view. */
  highlightCurrentLine: boolean;
  /** Camera keeps the tool centre point in view while playing / stepping. */
  cameraFollowsTool: boolean;
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  inspectorOpen: false,
  inspectorFollowsPlayback: true,
  highlightCurrentLine: true,
  cameraFollowsTool: false,
};

const STORAGE_KEY = 'gcode-review-view-options';

export function loadViewOptions(): ViewOptions {
  const options = { ...DEFAULT_VIEW_OPTIONS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<keyof ViewOptions, unknown>>;
    for (const key of Object.keys(options) as Array<keyof ViewOptions>) {
      if (typeof stored[key] === 'boolean') options[key] = stored[key] as boolean;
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
