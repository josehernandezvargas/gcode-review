# Appearance, panels and measuring

## Settings → Appearance

Everything here except the theme (`gcode-review-theme`) is saved in
`localStorage` (`gcode-review-appearance`) and
applies immediately. **Reset appearance** puts every setting but the theme back to its
default. The number beside any slider can be clicked to type a value (see
[playback-and-view.md](playback-and-view.md)).

| Setting | Options | Default |
|---|---|---|
| Theme | Dark or Light. The first visit follows the operating system | OS setting |
| Colour by (controls bar) | Material, Feature type, Speed, Layer, Height (Z), Extruder (T0, T1 …), Support (overhangs — see `docs/print-analysis.md`), Mix in file / at nozzle / deviation (mixing extruders only — see `docs/mixing.md`) | Material |
| Render mode (**Display** in the top bar) | Standard, Technical, Realistic, X-ray, Flat colour, Wireframe, Lines. See [display-modes.md](display-modes.md) | Standard (fast) |
| Material | Filament/material presets (PLA, PETG, ABS, TPU, silk, wood, clay, concrete, bio-ink …) or a custom colour. This is the extrusion colour when Colour by is *Material*; travel stays blue. Picking a colour by hand switches to *Custom colour* | PLA orange |
| Corners | *Round*: constant bead width. *Bulge*: the bead widens where the path turns, see below | Round |
| Corner bulge | Extra width at a 180° turn, as % of the bead width | 25 % |
| Background | Theme (flat, follows light/dark), Gradient (per theme), Solid colour (colour picker) | Theme |
| Labels | *Scale with model (mm)*: dimension, scale-bar and measurement text is sized in millimetres and grows/shrinks as you zoom. *Fixed screen size*: the text stays the chosen number of pixels tall at any zoom, like dimensions in CAD | Scale with model |
| Current segment | Thickness of the current-line highlight, as % of the bead width | 40 % |
| Tool marker | Diameter of the tool marker, as % of the bead width | 60 % |
| Panel opacity | Background opacity of the inspector and details panels | 80 % |

Notes:

- *Extruder* colours moves by the tool selected with a bare `T<n>` line (or
  `M6 T<n>`). A `T` word on `M104`/`M109` only names a hotend for a
  temperature and does not change the colour. Moves before any tool change
  count as T0.
- *Height (Z)* runs violet at the bed to yellow at the top of the print.
- The current-segment highlight and the tool marker are drawn on top of the
  toolpath, so they stay visible even when thinner than the bead. Both follow
  the **Bead width** slider.

## Bulge corners

Material piles up where the nozzle turns. *Bulge* draws that with the model
used by the `bulge` corner style of `libs/beadlib.py` in Rhino_PyWorkshop:

    width = bead width × (1 + corner bulge × turn / 180°)

where *turn* is how much the path turns within half a bead width on either
side of the point. A 90° corner at the default 25 % is 12.5 % wider. Fine
polylines and arcs turn a little at each vertex, so the turn is summed over
the window rather than read at one vertex. The formula is reimplemented in
`src/render/bulge.ts` (no dependency on that repo) and tested against widths
computed with `beadlib`.

It changes the drawing only (all tube render modes, not *Lines*). The support
and collision checks keep using the plain bead width.

## Overlay panels

The 3D view fills the whole window above the controls bar. The **G-code
inspector** (left), **Details** (right: file info, checks, mixing, measuring)
and **Settings** (right) float over it as see-through panels, so the model
shows behind them. Settings takes the place of Details while it is open.

- **Display** in the top bar, or `V`, opens a small panel with the render
  mode, section cut and exploded layers ([display-modes.md](display-modes.md)).
- The buttons at the right of the top bar, or `I`, `D` and `S`, show and hide
  each panel. The × in each panel hides it too. Hide both to see the model
  full size.
- Sections inside Details and Settings fold; click the heading. The number
  beside a check's heading is how many problem areas it found.
- Whether Inspector and Details are open is saved with the view options
  (`gcode-review-view-options`).
- Panel opacity is in Settings → Appearance.

## Measuring

- **Measure** in the top bar (ruler icon) or `M` turns the measure tool
  on. While it is on the button is filled with the accent colour and a hint
  at the top of the view says *Measuring: click two points on the toolpath*.
- `Esc`, the button again, or `M` turns it off.
- The switch in Details → Measure is the same control; the readout and Clear
  are there.

## Where the code lives

| Piece | File |
|---|---|
| Settings inputs, validation, storage | `src/ui/appearance.ts` |
| Colour modes, material colour, render modes, marker size | `src/render/toolpath.ts`, `src/render/tubes.ts` |
| Bulge corners | `src/render/bulge.ts` (profile), `src/render/tubes.ts` (shader) |
| Material presets, height and extruder palettes | `src/render/colors.ts` |
| Background modes | `src/render/scene.ts` |
| Label sizing | `src/render/labels.ts` |
| Overlay layout, switch, measure hint | `src/ui/style.css` |
| Wiring | `src/main.ts` |
