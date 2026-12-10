# G-code inspector

Open it with the **Inspector** button in the controls bar, or press `I`.
It stays open (or closed) across page loads.

## What it shows

- **Every line of the file**, colour-coded: motion commands (G0–G3), other
  G/M commands, tool changes, parameter letters and values, comments, M117
  message text, line numbers/checksums. The list is virtualised, so files of
  200k+ lines scroll smoothly.
- **Go to line** and **Find** (Enter = next match, Shift+Enter = previous).
  With the list focused, ↑/↓, Page Up/Down, Home and End step through lines.
- **What the selected line does**: the command's name and purpose, a table of
  its parameters and what each one means, and the effect worked out from the
  machine state the file has reached — start and end point, path length, arc
  centre/radius/sweep, how much material is extruded or retracted, feed rate
  in mm/s and the time the move takes. Below that: the layer, feature type,
  toolpath point, and chips for the modal state at the start of the line
  (G90/G91, M82/M83, units, tool, temperatures, fan).

## How it ties into the 3D view

- Selecting a line moves playback to that point (Points mode), so the
  toolpath is drawn exactly as it stands once that line has run.
- **Follow playback** (inspector footer): the list tracks the line that Play
  or the scrubber has reached.
- **Highlight current line** (Settings): the segment(s) of the current line
  are drawn as a bright overlay that shows through the rest of the print.
- **Camera follows tool** (Settings): the orbit centre glides along with the
  tool centre point during playback and stepping. You can still orbit and
  zoom while it follows.

All of these are saved in `localStorage` (`gcode-review-view-options`).

## Where the code lives

| Piece | File |
|---|---|
| Syntax tokens, command reference, per-line explanation, modal-state replay | `src/parser/explain.ts` (pure, unit-tested in `explain.test.ts`) |
| Source line of each move | `Move.line`, set in `src/parser/parse.ts` |
| Panel UI (virtual list, go-to, find, detail pane) | `src/ui/inspector.ts` |
| Saved options | `src/ui/view-options.ts` |
| 3D highlight overlay | `src/render/highlight.ts` |
| Camera follow | `setFollowPoint()` in `src/render/scene.ts` |
| Wiring between panel, playback and scene | `src/main.ts` |

To explain a command that isn't covered yet, add it to `COMMANDS` in
`explain.ts`. Colours are tokens like everything else — see
[`theming.md`](theming.md).
