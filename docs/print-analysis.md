# Print analysis: overhangs, bridges, unsupported beads and collisions

These checks look at the **beads the file actually lays down** — the same
tubes the viewer draws, each *Bead width* wide on top of the layer before it —
not at the angles of a mesh. That is what lets them see things a model-based
overhang check cannot: a wall that leans because of how the paths step out
layer by layer, a span across a gap, a bead that ends in mid-air, or a nozzle
that comes back down beside a part that is already taller.

Everything runs in a Web Worker, so the page stays responsive.

## Material limits (Settings → Print analysis limits)

Pick a material and the limits it is checked against. The values are common
rules of thumb, **not guarantees**: tune them for your material, nozzle,
cooling or mix. Edits are saved per material in `localStorage`
(`gcode-review-material-profiles`); an edited field has an accent border, and
**Reset to guideline** puts that material's values back.

| Material | Max overhang | Max bridge | Max unsupported | Bead width | Layer height | Max layer / width | Nozzle clearance |
|---|---|---|---|---|---|---|---|
| PLA | 45° | 50 mm | 2 mm | 0.2–1.2 mm | 0.05–0.6 mm | 0.8 | 1 mm |
| ABS / ASA | 45° | 30 mm | 1.5 mm | 0.2–1.2 mm | 0.05–0.6 mm | 0.8 | 1 mm |
| Nylon (PA) | 40° | 20 mm | 1 mm | 0.2–1.2 mm | 0.05–0.5 mm | 0.75 | 1 mm |
| Clay / ceramic paste | 30° | 5 mm | 2 mm | 1–12 mm | 0.5–6 mm | 0.6 | 4 mm |
| Concrete / mortar | 20° | 0 mm | 5 mm | 10–80 mm | 5–30 mm | 0.6 | 30 mm |

- **Max overhang** — degrees from vertical. 45° means each layer may step out
  by one layer height.
- **Max bridge** — longest straight span over nothing, anchored at both ends.
  Concrete is set to 0: any span is flagged.
- **Max unsupported** — longest bead hanging in the air with a loose end (or
  curving through the air, which a printer cannot bridge).
- **Bead width / Layer height** — the scale the material is normally printed
  at. Outside these ranges the panel warns, which usually means the wrong
  material is selected or the *Bead width* slider is off.
- **Max layer / width** — layer height as a share of the bead width; above it
  beads squash too little to bond (thermoplastics) or slump (pastes).
- **Nozzle clearance** — radius around the nozzle tip that must stay clear of
  taller printed material. Used by the collision check only.

The material is picked automatically when the file names it (`;Material:
Concrete`, `;filament_type = PLA`), and choosing a matching colour preset in
Settings → Appearance (e.g. *Clay / terracotta*) switches to the matching
limits too. The material menu in Details → Overhangs & support is the same
setting.

## Overhangs & support (runs automatically)

Runs on load, and again whenever the material, its limits or the *Bead width*
slider (on release) change.

For points every half bead width along each extruding move:

1. The nearest bead of the **previous printed layer** is looked up. If it is a
   full bead width or more from the point, nothing is under the bead there:
   the point is **in the air**.
2. Otherwise both **edges** of the bead (half a bead width either side, across
   the direction of travel) are checked: how far each edge sticks out past the
   material below is the overhang `o`, and with the measured rise `dz` between
   the two layers the overhang angle is `atan(o / dz)`. Checking edges, not
   centres, keeps a bead crossing dense infill from reading as an overhang.
3. Beads on the first layer (at the lowest Z) sit on the plate.

**Each segment is judged once.** A segment is one G-code move (or one piece
of an arc). Its points are measured as above, then the segment gets a single
verdict: it is a problem segment when at least one bead width of it (or half
of it, for short segments) is past the limit or in the air, otherwise it is
supported (or near the limit, when half of it is). A sliver at the end of a
long move does not turn the whole move red.

Consecutive problem segments along one continuous path then form a **run**,
which is judged as a whole. Every segment belongs to at most one run, so the
colours never stack and the shares in the legend add up to 100%:

| Colour (Colour by: Support) | Meaning |
|---|---|
| Green — Supported | On the plate or the bead below, within the overhang limit. |
| Yellow — Near the limit | Within the last 20% of the limit, or past it for less than one bead width, or a loose end shorter than *Max unsupported*. |
| Cyan — Bridge within limit | In the air, straight, anchored on supported points at both ends, no longer than *Max bridge*. |
| Orange — Steep overhang | Still touching the bead below, but stepping out more than the limit, for at least a bead width. |
| Magenta — Bridge too long | A bridge longer than *Max bridge*. |
| Red — Unsupported | In the air with a loose end, no anchor, or curving, longer than *Max unsupported*. |
| Grey | Not analysed yet, or travel. |

Lengths used against the limits (bridge length, unsupported length) are the
part of the run that is actually in the air, not the whole length of its
moves.

**One issue per problem area.** A run that sits on a run of the same kind on
the layer below (a wall that keeps leaning out, an edge that hangs out layer
after layer) joins it, so a leaning wall 40 layers tall is one row in
Details, *Layers 22–61: up to 56° overhang over 1.6 m*, with one marker at
its worst point, instead of a marker on every layer. Click a row to jump to
that point and its G-code line.

**Issues follow the layers shown.** With part of the print on screen (playback
position, *From layer*, *Single layer*), only problems in that part are
marked. A problem that spans several layers is marked at its worst point if
that is showing, otherwise at the last affected layer showing. In Details,
rows outside the shown layers are dimmed; they stay clickable. The affected
G-code lines have a small coloured dot in the inspector (see
[inspector.md](inspector.md)).

The panel also shows the steepest overhang measured, the number and longest
of the bridges, and how much of the extruded length falls in each class.

On very large files the sampling step is widened to keep the scan to about
1.5 million points; the panel says so when it happens.

## Collisions (on demand)

Not run automatically, so loading and scrubbing stay fast. Press **Check** in
Details → Collisions. It is reset (back to *Not run yet*) when the file,
material or bead width changes.

| Check | What it flags |
|---|---|
| Nozzle hits taller printed material | The nozzle tip, or anything within *Nozzle clearance* of it, passes below the top of a bead printed earlier (by more than half a layer). Catches one-at-a-time printing gone wrong, travel that dives through the part, a second tool or a non-planar pass coming back down. |
| Travel crosses printed material (no Z-hop) | A travel at or below the current layer's height crossing a bead already laid on that layer — the nozzle drags through it. |
| Bead crosses a bead of the same layer | An extruding move crossing an earlier bead of the same layer: material is deposited twice at the crossing. Normal for grid/triangle infill in plastics; a real blob for clay and concrete. |

Hits are reported per area, the same way: hits within three bead widths (or
the nozzle clearance, if larger) of each other, on the same or neighbouring
layers, are one row and one marker, with the number of spots in it.

Limits: the nozzle is modelled as a cylinder of the clearance radius, not the
real cone, heater block, gantry or ducts. Results are advisory.

## Where the code lives

| Piece | File |
|---|---|
| Material profiles, guideline values, name matching | `src/analysis/materials.ts` |
| Support analysis | `src/analysis/support.ts` |
| Collision checks (and the automatic build-volume checks) | `src/analysis/collision.ts` |
| Which issues show for the layers on screen | `src/analysis/spots.ts` |
| Shared grid helpers | `src/analysis/grid.ts` |
| Worker jobs (`checks`, `support`, `collisions`) | `src/worker/analysis.worker.ts`, `src/worker/protocol.ts`, `src/worker/client.ts` |
| Settings inputs and storage | `src/ui/material-settings.ts` |
| Panels | `src/ui/analysis.ts` |
| Support colours, issue colours | `src/render/colors.ts` (`SUPPORT_CLASS_COLORS`, `ISSUE_COLORS`) |
| Support colour mode | `src/render/toolpath.ts` (`setSupportClasses`) |
