# G-code inspector

Open it with the **Inspector** button in the top bar, or press `I`.
It stays open (or closed) across page loads.

## What it shows

- **Every line of the file**, colour-coded: motion commands (G0–G3), other
  G/M commands, tool changes, parameter letters and values, comments, M117
  message text, line numbers/checksums. The list is virtualised, so files of
  200k+ lines scroll smoothly.
- **Go to line** and **Find** (Enter = next match, Shift+Enter = previous).
  With the list focused, ↑/↓, Page Up/Down, Home and End step through lines.
- **Lines with a problem** found by the checks have a small dot by the line
  number and a faint tint, in the colour of the issue's marker in 3D. Hover the
  line, or select it, to read what is wrong.
- **What the selected line does**: the command's name and purpose, a table of
  its parameters and what each one means, and the effect worked out from the
  machine state the file has reached — start and end point, path length, arc
  centre/radius/sweep, how much material is extruded or retracted, feed rate
  in mm/s and the time the move takes. Below that: the layer, feature type,
  toolpath point, and chips for the modal state at the start of the line
  (G90/G91, M82/M83, units, tool, temperatures, fan).

## Editing and saving a new version

The inspector can also change the file. Nothing is uploaded and the original
file is never overwritten.

- **Edit a line**: select it, then type in the edit field under the list (or
  press Enter / F2 on the list to jump there). Enter or **Apply** applies it,
  Esc puts the line back. Clicking away also keeps what you typed.
- **+ Line below** inserts an empty line; **+ Note above** inserts a
  `; NOTE: ` comment above the current line, ready to type into.
- **Comment out** puts `; ` in front of a command so the printer skips it
  (Ctrl+/ in the edit field). On a commented-out command the button reads
  **Restore** and takes the `;` off again.
- **Delete** removes the line.
- Changed lines get an amber line number, added lines a green one. The bar
  above the list counts them (changed · added · removed).
- **Undo / Redo** (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y when not typing in a field)
  step through edits. **Revert all** drops every edit after a confirmation.
- About a quarter second after each edit the text is re-parsed in the worker
  and the toolpath, layers, sidebar and analysis are redrawn. The camera, the
  machine choice and the bead sliders stay as they were, and playback jumps
  to the edited line.
- **Save as new version** (Ctrl+S) saves the edited text as a new file:
  `part.gcode` becomes `part_v2.gcode`, `part_v2.gcode` becomes
  `part_v3.gcode`. Chrome and Edge open a save dialog; other browsers
  download it. Line endings (LF or CRLF) are kept as loaded. After saving,
  that version is the new baseline and the edit marks clear.
- Leaving the page or opening another file with unsaved edits asks first.

## How it ties into the 3D view

- Selecting a line moves playback to that point (Points mode), so the
  toolpath is drawn exactly as it stands once that line has run.
- **Follow playback** (inspector footer): the list tracks the line that Play
  or the scrubber has reached.
- **Highlight current line** (Settings → View): the segment(s) of the current line
  are drawn as a bright overlay that shows through the rest of the print.
- **Camera follows tool** (Settings → View): the orbit centre glides along with the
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
| Edit history, changed-line tracking, comment-out, version file name | `src/ui/edit-buffer.ts` (pure, unit-tested in `edit-buffer.test.ts`) |
| Edit field, edit buttons, save | `src/ui/editor.ts` |
| Wiring between panel, playback and scene | `src/main.ts` |

To explain a command that isn't covered yet, add it to `COMMANDS` in
`explain.ts`. Colours are tokens like everything else — see
[`theming.md`](theming.md).
