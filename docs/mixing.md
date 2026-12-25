# Two-material mixing extruders

Files for a mixing extruder carry one E value per drive on every move,
RepRapFirmware style: `G1 X… Y… E152.79:150.99:1.77`. The viewer reads them,
draws the mix of the two materials along the toolpath, and predicts what
actually leaves the nozzle once the mixing delay is taken into account.

Example: `20261217_Wall_sine.gcode` from Grasshopper Delta Path / Delta Export.

## What the viewer reads

| In the file | Used for |
|---|---|
| `E0:E1:E2` on G0–G3 | Per-drive amounts (M83) or positions (M82). The move extrudes when any drive advances. The first value is still the E word for anything that knows nothing about mixing. |
| `;E0: 859774  E1(A): 573829  E2(B): 285945` | Which drive is material A and which is B (the bracket label), and that E0 is the total. |
| `;MODE: mixing (mix = share of B)` | Marks the file as a mixing file. |
| `;MIX_DELAY: 0 E0 (~0 mm look-ahead)` | The look-ahead the exporter already applied (see below). |
| `;NOZZLE: 10.0  LAYER: 4.0 … E/mm: 30.56` | Bead width, layer height, material per mm of path (for mm ⇄ E). |
| `;Material A: <name>` / `;Material B: <name>` *(optional, recommended)* | Material names in the panel and legend. |
| `M567 P0 E1:1:1` | Explained in the inspector; the per-move values override it. |

Without the header, two drives are A and B; with three or more, a first
drive that carries the sum of the others is the total and the next two are A
and B. The mix is the **share of B**: 0 % = all A, 100 % = all B.

## Colour modes

| Colour by | Shows |
|---|---|
| Mix (with delay) | The blend that comes out of the nozzle: the commanded mix shifted along the path by the mixing delay. With a delay of 0 it is the same as *as commanded*. |
| Mix (as commanded) | The blend of A and B each move commands, as written, without the delay. |
| Mix deviation | How far the nozzle mix is from the intended mix: green on target, yellow at 10 points, red from 20 points off. |

They only appear in the list for mixing files. A mixing file opens on *Mix
(with delay)* unless a colour mode other than Material or a mix mode was
chosen. Moving the delay while *as commanded* is shown switches to *with
delay*, so the shift is visible. Travel is grey; moves that push neither
material are neutral grey.

## Mixing delay slider

Details → Mixing starts with a **Mixing delay** slider in mm of bead (click
the value to type one; the E equivalent is shown under it). It shifts the
colours along the path: a mix commanded at one point comes out that many mm
of bead later. The material already in the nozzle at the start comes out
first, so the first commanded colour repeats for the first delay-length of
extrusion. Travel does not count, because nothing is pushed. The slider and
*Settings → Mixing → Mixing delay* are the same setting.

## The delay model

A change of mix is made at the mixer, but the material then has to travel
through the mixing chamber and the nozzle, so it reaches the part only after
that volume has been pushed out, and the chamber blends neighbouring mixes on
the way. Both depend on **material pushed**, not on time or path length, so
the model works in the file's E units, and travel (nothing pushed) does not
advance it.

Settings → Mixing:

| Setting | Meaning |
|---|---|
| A / B name and colour | Saved. *Swap* exchanges them. Empty names fall back to the file's names, then "Material A/B". |
| Mixing delay | Volume between mixer and nozzle exit, in E units or in mm of bead (converted at the file's E/mm). Measure it once for the machine, e.g. switch from A to B and see how many E units it takes until the colour changes. Default 0 (no lag). Same setting as the slider in Details → Mixing. |
| Blend | Share of that volume that acts as a stirred chamber. 0 % (default) = the colours just shift: the change arrives late but sharp (plug flow); 100 % = late and smeared (fully mixed). |
| Compensation in file | Look-ahead the exporter already applied (`;MIX_DELAY:`): the mix written at a point is the one intended that much material later. Filled in from each file; edit to try a value before re-exporting. |

So, for delay V, blend s and compensation n:

- intended mix at a point = commanded mix n units of material earlier,
- nozzle mix = the commanded mix through a stirred volume s·V and then a pure delay (1−s)·V,
- deviation = |nozzle − intended|.

With n = V and s = 0 the deviation is zero everywhere: the compensation
fully cancels a pure delay. With blending there is always some smear left
at fast changes of mix, and *Mix deviation* shows where.

Details → Mixing lists how much of each material the file uses, the commanded
mix range, the model settings and how much of the material is off by more
than 10 points, with buttons for the three colour modes.

## Notes for the exporter

- `MIX_DELAY: 0` means the file is uncompensated: every change of mix lands
  later on the part by the full mixing delay. Once the delay of the machine is
  known, exporting with that `MIX_DELAY` should take *Mix deviation* to
  green, apart from the smear.
- Adding `;Material A: …` and `;Material B: …` lines names the materials in
  the viewer.

## Where the code lives

| Piece | File |
|---|---|
| `E0:E1:E2` tokens | `src/parser/tokenizer.ts` |
| Per-move drive amounts, header keys | `src/parser/parse.ts`, `src/parser/metadata.ts` |
| Mix per move (A/B mapping, totals, E/mm) | `src/parser/mixing.ts` |
| Delay model | `src/analysis/mixing.ts` |
| Colours, colour modes | `src/render/colors.ts`, `src/render/toolpath.ts` |
| Settings, Details panel | `src/ui/mixing-settings.ts`, `src/ui/mixing-panel.ts` |
| Inspector text for drive values, M567 | `src/parser/explain.ts` |
