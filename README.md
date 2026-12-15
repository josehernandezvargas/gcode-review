# gcode-review
A standalone, browser-based viewer for reviewing G-code files.

- **Colours / light and dark mode:** all colours live in two files — the top of
  `src/ui/style.css` (page UI) and `src/render/colors.ts` (3D scene). See
  [`docs/theming.md`](docs/theming.md).
- **Script-generated files:** see [`docs/exporter-header.md`](docs/exporter-header.md)
  for the optional header the viewer reads, and what it deduces without one.
- **Appearance and overlays:** colour modes (material, feature, speed, layer,
  height, extruder), material presets, backgrounds, render modes, fixed
  screen-size labels, and see-through inspector/details panels you can hide
  (`I`, `D`) to see the model full size. See [`docs/appearance.md`](docs/appearance.md).
- **G-code inspector:** an optional overlay panel (Inspector button, or press `I`)
  listing the file line by line with syntax colours, go-to-line, find, and an
  explanation of each line. See [`docs/inspector.md`](docs/inspector.md).
- **Edit and save a new version:** change, insert, delete or comment out
  lines and add notes in the inspector; the 3D view updates after each edit,
  and **Save as new version** downloads the result as `name_v2.gcode`.
- **Playback and view controls:** time-based Play with an estimated clock,
  firmware-style motion defaults for files without feed rates, view presets,
  orthographic camera, layer range and visibility toggles. See
  [`docs/playback-and-view.md`](docs/playback-and-view.md).
