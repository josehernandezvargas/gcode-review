# Playback and view controls

## Play runs on a clock

**Play** moves the tool through the file the way the printer would: every
move takes its estimated time, and the tool marker travels *along* the move
being printed (the move is drawn up to the marker), instead of jumping one
segment per frame. Short fast moves flash by; long slow ones take their time.

- **Speed** (next to Play): 1× is real time, up to 5000×. Saved between visits.
- **Clock** (`0:12 / 12:56`): estimated time elapsed / total.
- **Scrub by**: *Time* (scrubber is the clock; label shows the layer),
  *Points* (one move per step) or *Layers*. All three share one position, so
  you can pause, switch, and keep going.
- **Space** plays/pauses.

## Time estimate and "firmware defaults"

The estimate uses each move's own `F` feed rate. Everything else a printer's
firmware decides is set under **Settings → Time estimate**:

| Setting | Meaning | Default |
|---|---|---|
| Default feed | Used until the file sets `F` (files with no `F` at all run entirely at this) | 1500 mm/min |
| Max speed | Cap on any move | 300 mm/s |
| Acceleration | Accel/decel for every move | 1000 mm/s² |
| Junction dev. | Cornering tolerance, as in Marlin | 0.013 mm |
| Speed factor | Feed override, like `M220` | 100 % |

The planner is a simplified Marlin look-ahead: trapezoidal speed profiles,
junction-deviation corner speeds, start and end at rest. It ignores per-axis
limits, extruder-only moves and dwells (`G4`), so treat it as a good
approximation, not the slicer's figure. The sidebar shows it as
**Est. time (viewer)**, separately from any print time the file declares, and
says how many moves used the default feed. Changing a setting re-estimates
immediately and keeps the playback position. Saved in `localStorage`
(`gcode-review-motion-settings`).

Large-format / 3DCP machines usually need a much lower acceleration than the
desktop default.

## View controls

- **View toolbar** (centre of the top bar): Top, Front, Right, Iso, Fit,
  **Ortho** (orthographic/perspective), **Measure** and **Display**
  (render mode, section cut, exploded layers: [display-modes.md](display-modes.md)). Keys: `1` Top,
  `2` Front, `3` Right, `4` Iso, `0` or `F` Fit, `5` Ortho, `M` Measure, `V` Display.
- **Extrusion / Travel** (controls bar): show or hide each move type.
- **Settings → View → Layer range → From layer**: hides everything below a layer, to look inside
  the print. The top of the range is the scrubber. **Single layer** shows only
  the layer playback has reached.
- **Settings → View**: plate and grid, axes, scale, bounding box.
- **Type a value**: click the number beside any slider, including the layer or
  point under the playback bar, and type. Enter applies it, Esc cancels. Units
  are optional and a comma works as the decimal point. Values are limited to
  the slider's range.

Projection and the toggles are saved with the other view options
(`gcode-review-view-options`).

## Labels

Bounding-box dimensions, scale-bar numbers and the measured distance are
vector text that stays sharp at any zoom and turns to face the camera. By
default their size is in millimetres, so they scale with the model when you
zoom; Settings → Appearance → Labels → *Fixed screen size* keeps them a set
number of pixels tall instead. See [appearance.md](appearance.md).

## Where the code lives

| Piece | File |
|---|---|
| Motion planner, time lookups | `src/analysis/timing.ts` (pure, tested in `timing.test.ts`) |
| Play clock, scrub modes, speed | `src/ui/playback.ts` |
| Firmware-default inputs | `src/ui/motion-settings.ts` |
| Partly drawn move, clip plane, extrusion toggle | `src/render/toolpath.ts` |
| View presets, Fit, ortho camera | `src/render/scene.ts` |
| Vector labels | `src/render/labels.ts` |
| Wiring | `src/main.ts` |
