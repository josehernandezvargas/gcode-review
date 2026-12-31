# Display modes, section cut and exploded layers

The **Display** button in the top bar (or `V`) opens a small panel. It stays
open while you orbit and only shows the options of the render mode in use.

## Render modes

| Mode | What it draws | Cost |
|---|---|---|
| **Standard (fast)**, the default | Shaded beads, one fixed light | One pass, nothing extra |
| Technical | Matte beads with a dark outline, lit by two lights that turn with the camera. *Outlines* sets how dark the lines are | One pass |
| Realistic | Shadows between beads and on the plate, soft reflections. *Light from* turns the light around the plate, *Plate shadow* sets how dark the shadow on the plate is | A shadow pass whenever something other than the camera changes, a 4096 px shadow map |
| X-ray, Flat colour, Wireframe, Lines | See-through beads, unlit colour, mesh edges, path centre lines | One pass |

The mode and its options are saved with the other appearance settings.
Nothing the advanced modes need is loaded or computed until one is chosen.

- Outlines are a constant width in pixels and fade out when beads get only a
  few pixels wide, so zoom in to see them.
- In Technical the brightness of a face changes as you orbit. That is the
  light, not the material. In Realistic, light and shadow also change how
  colours read: use Flat colour to compare against a legend.
- Playback in Realistic redraws the shadows every frame, so it is the slowest
  combination on a large file.

## Section cut

Cuts the print across X, Y or Z at a position in G-code millimetres. Cut beads
are filled in, in their own colour (whatever *Colour by* is set to) with a
darker rim, so bead cross-sections and overlaps can be read. *Keep the other
side* flips it. X-ray, Wireframe and Lines are cut without the fill.

It combines with the layer range in Settings → View. The current-line
highlight, tool marker and issue markers are not cut.

## Exploded layers

Widens the gaps between layers: 100 % doubles the distance from one layer to
the next. The first layer stays where it is and Fit frames the taller print.
Only the drawing changes, not the G-code or the checks. Distances
between exploded layers aren't the print's, so turning on Measure closes the
exploded view, and exploding turns Measure off and hides the bounding box.

A cut or exploded view is not saved, and opening another file clears both. An
orange dot on the Display button shows that one of them is on.

## Where the code lives

| Piece | File |
|---|---|
| Section plane and spread height (pure, tested) | `src/render/section.ts` |
| Outlines, cut faces, shadow material | `src/render/tubes.ts` |
| Applying cut and spread to beads and lines | `src/render/toolpath.ts` |
| Lights, shadows, reflections | `src/render/scene.ts` (`setLighting`) |
| Section and spread inputs | `src/ui/section-controls.ts` |
| Render mode options, storage | `src/ui/appearance.ts` |

Cut faces need no second pass: a back-facing pixel seen through the cut is
moved to the cutting plane if that point lies inside the bead. The exploded
view rewrites one height per bead, not the geometry.
