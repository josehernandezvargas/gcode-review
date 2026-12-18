# Appearance, panels and measuring

## Settings → Appearance

Everything here is saved in `localStorage` (`gcode-review-appearance`) and
applies immediately. **Reset** puts every appearance setting back to its
default.

| Setting | Options | Default |
|---|---|---|
| Color by (controls bar) | Material, Feature type, Speed, Layer, Height (Z), Extruder (T0, T1 …), Support (overhangs — see `docs/print-analysis.md`), Mix in file / at nozzle / deviation (mixing extruders only — see `docs/mixing.md`) | Material |
| Render mode | Tubes shaded, Tubes flat colour (unlit), Wireframe, X-ray (see-through tubes, to look at inner walls and infill), Lines | Tubes shaded |
| Material | Filament/material presets (PLA, PETG, ABS, TPU, silk, wood, clay, concrete, bio-ink …) or a custom colour. This is the extrusion colour when Color by is *Material*; travel stays blue. Picking a colour by hand switches to *Custom colour* | PLA orange |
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

## Overlay panels

The 3D view fills the whole window above the controls bar. The **G-code
inspector** (left) and **Details** (right: file info, Measure, Analysis) float
over it as see-through panels, so the model shows behind them.

- **Inspector** button or `I`, and **Details** button or `D`, show and hide
  each panel. The × in each panel hides it too. Hide both to see the model
  full size.
- Whether each panel is open is saved with the view options
  (`gcode-review-view-options`).
- Panel opacity is in Settings → Appearance.

## Measuring

- **Measure** in the view toolbar (ruler icon) or `M` turns the measure tool
  on. While it is on the button is filled with the accent colour and a hint
  under the toolbar says *Measuring: click two points on the toolpath*.
- `Esc`, the button again, or `M` turns it off.
- The switch in Details → Measure is the same control; the readout and Clear
  are there.

## Where the code lives

| Piece | File |
|---|---|
| Settings inputs, validation, storage | `src/ui/appearance.ts` |
| Colour modes, material colour, render modes, marker size | `src/render/toolpath.ts`, `src/render/tubes.ts` |
| Material presets, height and extruder palettes | `src/render/colors.ts` |
| Background modes | `src/render/scene.ts` |
| Label sizing | `src/render/labels.ts` |
| Overlay layout, switch, measure hint | `src/ui/style.css` |
| Wiring | `src/main.ts` |
