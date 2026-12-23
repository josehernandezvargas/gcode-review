import { tokenizeLine } from './tokenizer';
import { createInitialState, type ParserState } from './state';
import { resolveTarget } from './parse';
import { arcCenterOffset } from './arcs';

/**
 * Line-by-line G-code inspection: syntax tokens for colour-coding, and a
 * plain-language explanation of what a line does given the modal state the
 * file has built up by then (G90/G91, M82/M83, G20/G21, current position).
 *
 * Pure — no DOM, no Three.js. The inspector panel in src/ui/inspector.ts
 * renders what this returns. Dialect is Marlin/RepRap FDM, same as the
 * parser; an unknown command is still tokenised and its parameters listed,
 * it just gets a generic description.
 */

// ---- Syntax tokens ----------------------------------------------------------

export type GcodeTokenKind =
  /** N123 line number */
  | 'line-number'
  /** G0–G3: commands that move the tool */
  | 'motion'
  /** Any other G or M word */
  | 'command'
  /** T0, T1 … tool select */
  | 'tool'
  /** Parameter letter (X, Y, E, F, S …) */
  | 'param'
  /** Parameter value */
  | 'value'
  /** `; …` or `( … )` comment */
  | 'comment'
  /** `*57` checksum */
  | 'checksum'
  /** Free text argument, e.g. M117's message */
  | 'text'
  | 'space';

export interface GcodeToken {
  kind: GcodeTokenKind;
  text: string;
}

const MOTION_CODES = new Set(['G0', 'G1', 'G2', 'G3']);
/** Commands whose argument is a free-text string rather than letter/value words. */
const TEXT_ARGUMENT_CODES = new Set(['M23', 'M28', 'M30', 'M117', 'M118']);

/** Normalises a command word: `g01` → `G1`, `M104` → `M104`. */
export function normalizeCommand(letter: string, number: string): string {
  const n = Number(number);
  return letter.toUpperCase() + (number !== '' && Number.isFinite(n) ? String(n) : number);
}

/**
 * Splits a raw line into coloured tokens. Every character of the input ends
 * up in exactly one token, so joining the texts gives back the line.
 */
export function highlightLine(raw: string): GcodeToken[] {
  const tokens: GcodeToken[] = [];
  const word = /\s+|;.*$|\([^)]*\)?|\*\d*|([A-Za-z])([^\s;(*]*)|./g;
  let sawCommand = false;
  let match: RegExpExecArray | null;

  while ((match = word.exec(raw)) !== null) {
    const text = match[0];
    const first = text[0];

    if (/\s/.test(first)) {
      tokens.push({ kind: 'space', text });
    } else if (first === ';' || first === '(') {
      tokens.push({ kind: 'comment', text });
    } else if (first === '*') {
      tokens.push({ kind: 'checksum', text });
    } else if (match[1] !== undefined) {
      const letter = match[1].toUpperCase();
      const rest = match[2];
      if (letter === 'N' && !sawCommand) {
        tokens.push({ kind: 'line-number', text });
      } else if ((letter === 'G' || letter === 'M') && !sawCommand) {
        sawCommand = true;
        const code = normalizeCommand(letter, rest);
        tokens.push({ kind: MOTION_CODES.has(code) ? 'motion' : 'command', text });
        if (TEXT_ARGUMENT_CODES.has(code)) {
          // Everything up to a comment is the message itself.
          const remainder = raw.slice(word.lastIndex);
          const semi = remainder.indexOf(';');
          const body = semi === -1 ? remainder : remainder.slice(0, semi);
          if (body.length > 0) tokens.push({ kind: 'text', text: body });
          word.lastIndex += body.length;
        }
      } else if (letter === 'T' && !sawCommand) {
        sawCommand = true;
        tokens.push({ kind: 'tool', text });
      } else {
        tokens.push({ kind: 'param', text: text[0] });
        if (rest.length > 0) tokens.push({ kind: 'value', text: rest });
      }
    } else {
      tokens.push({ kind: 'text', text });
    }
  }
  return tokens;
}

// ---- Command reference --------------------------------------------------------

interface CommandInfo {
  title: string;
  description: string;
  /** Per-command parameter meanings, overriding GENERIC_PARAMS. */
  params?: Record<string, string>;
}

const MOVE_PARAMS: Record<string, string> = {
  X: 'Target X position (mm)',
  Y: 'Target Y position (mm)',
  Z: 'Target Z position (mm)',
  E: 'Extruder axis: filament/material to push',
  F: 'Feed rate (mm/min), stays in effect for later moves',
};

const TEMP_PARAMS: Record<string, string> = {
  S: 'Target temperature (°C)',
  R: 'Target temperature, waits for cooling as well as heating (°C)',
  T: 'Hotend index',
};

const COMMANDS: Record<string, CommandInfo> = {
  G0: { title: 'Rapid move', description: 'Moves the tool in a straight line without depositing material (travel).', params: MOVE_PARAMS },
  G1: { title: 'Linear move', description: 'Moves the tool in a straight line; extrudes if the E axis advances.', params: MOVE_PARAMS },
  G2: {
    title: 'Clockwise arc',
    description: 'Moves the tool along a clockwise arc in the XY plane.',
    params: { ...MOVE_PARAMS, I: 'Arc centre, X offset from the start point (mm)', J: 'Arc centre, Y offset from the start point (mm)', R: 'Arc radius (mm)' },
  },
  G3: {
    title: 'Counter-clockwise arc',
    description: 'Moves the tool along a counter-clockwise arc in the XY plane.',
    params: { ...MOVE_PARAMS, I: 'Arc centre, X offset from the start point (mm)', J: 'Arc centre, Y offset from the start point (mm)', R: 'Arc radius (mm)' },
  },
  G4: { title: 'Dwell', description: 'Pauses motion for a set time.', params: { P: 'Time (milliseconds)', S: 'Time (seconds)' } },
  G10: { title: 'Retract', description: 'Firmware retraction: pulls material back by the firmware-configured length.' },
  G11: { title: 'Recover', description: 'Firmware un-retraction: pushes material back after a G10.' },
  G17: { title: 'Select XY plane', description: 'Arcs (G2/G3) are drawn in the XY plane.' },
  G20: { title: 'Units: inches', description: 'Following coordinates are read as inches.' },
  G21: { title: 'Units: millimetres', description: 'Following coordinates are read as millimetres.' },
  G28: {
    title: 'Home axes',
    description: 'Moves the named axes (all, if none named) to their endstops and resets their position.',
    params: { X: 'Home X', Y: 'Home Y', Z: 'Home Z', O: 'Skip if already homed' },
  },
  G29: { title: 'Bed levelling probe', description: 'Probes the bed to build a levelling mesh.' },
  G80: { title: 'Mesh bed levelling', description: 'Runs mesh bed levelling (Prusa firmware).' },
  G90: { title: 'Absolute positioning', description: 'Following X/Y/Z values are absolute machine coordinates.' },
  G91: { title: 'Relative positioning', description: 'Following X/Y/Z values are offsets from the current position.' },
  G92: {
    title: 'Set position',
    description: 'Declares the current position without moving. Most often used to reset the extruder (G92 E0).',
    params: { X: 'New X value', Y: 'New Y value', Z: 'New Z value', E: 'New extruder value' },
  },
  M0: { title: 'Unconditional stop', description: 'Pauses until the user resumes.' },
  M1: { title: 'Sleep / pause', description: 'Pauses until the user resumes.' },
  M17: { title: 'Enable steppers', description: 'Powers the stepper motors.' },
  M18: { title: 'Disable steppers', description: 'Releases the stepper motors.', params: { S: 'Idle timeout (s)' } },
  M84: { title: 'Disable steppers', description: 'Releases the stepper motors.', params: { S: 'Idle timeout (s)' } },
  M73: { title: 'Set print progress', description: 'Updates the progress shown on the printer display.', params: { P: 'Progress (%)', R: 'Remaining time (min)' } },
  M82: { title: 'Absolute extrusion', description: 'E values are absolute extruder positions.' },
  M83: { title: 'Relative extrusion', description: 'E values are amounts to extrude on this move.' },
  M104: { title: 'Set hotend temperature', description: 'Sets the nozzle target temperature and continues without waiting.', params: TEMP_PARAMS },
  M105: { title: 'Report temperatures', description: 'Asks the firmware to report current temperatures.' },
  M106: { title: 'Fan on', description: 'Sets the part-cooling fan speed.', params: { S: 'Fan speed (0–255)', P: 'Fan index' } },
  M107: { title: 'Fan off', description: 'Turns the part-cooling fan off.', params: { P: 'Fan index' } },
  M109: { title: 'Set hotend temperature and wait', description: 'Sets the nozzle target temperature and waits until it is reached.', params: TEMP_PARAMS },
  M117: { title: 'Display message', description: 'Shows a message on the printer display.' },
  M118: { title: 'Serial message', description: 'Echoes a message to the host.' },
  M140: { title: 'Set bed temperature', description: 'Sets the bed target temperature and continues without waiting.', params: TEMP_PARAMS },
  M190: { title: 'Set bed temperature and wait', description: 'Sets the bed target temperature and waits until it is reached.', params: TEMP_PARAMS },
  M201: { title: 'Max acceleration', description: 'Sets the maximum acceleration per axis (mm/s²).' },
  M203: { title: 'Max feed rate', description: 'Sets the maximum feed rate per axis (mm/s).' },
  M204: { title: 'Default acceleration', description: 'Sets print/retract/travel acceleration (mm/s²).', params: { P: 'Printing acceleration', R: 'Retract acceleration', T: 'Travel acceleration', S: 'Print and travel acceleration' } },
  M205: { title: 'Advanced motion settings', description: 'Sets jerk / junction deviation and minimum speeds.' },
  M220: { title: 'Speed factor', description: 'Scales all feed rates by a percentage.', params: { S: 'Speed factor (%)' } },
  M221: { title: 'Flow factor', description: 'Scales extrusion by a percentage.', params: { S: 'Flow factor (%)' } },
  M300: { title: 'Beep', description: 'Plays a tone.', params: { S: 'Frequency (Hz)', P: 'Duration (ms)' } },
  M400: { title: 'Finish moves', description: 'Waits until all buffered moves are complete.' },
  M420: { title: 'Bed levelling state', description: 'Enables or disables the stored levelling mesh.', params: { S: '1 = on, 0 = off', Z: 'Fade height (mm)' } },
  M567: {
    title: 'Set mixing ratio',
    description: 'Sets the mix of a mixing tool (RepRapFirmware): how the extrusion is shared between its drives. Per-move E0:E1:E2 values override it for that move.',
    params: { P: 'Tool number', E: 'Share of each drive, colon-separated (E1:1:1)' },
  },
  M900: { title: 'Linear advance', description: 'Sets the pressure-advance factor.', params: { K: 'Advance factor' } },
};

const GENERIC_PARAMS: Record<string, string> = {
  X: 'X axis value',
  Y: 'Y axis value',
  Z: 'Z axis value',
  E: 'Extruder axis value',
  F: 'Feed rate (mm/min)',
  S: 'Setting value',
  P: 'Parameter / time / index',
  T: 'Tool index',
  I: 'X offset',
  J: 'Y offset',
  K: 'Z offset / factor',
  R: 'Radius / value',
};

// ---- Modal state --------------------------------------------------------------

/** What the file has set up by the start of a line: the parser's state plus a few things only the inspector shows. */
export interface ModalState extends ParserState {
  tool: number;
  /** Part-cooling fan, 0–255. */
  fanSpeed: number;
  nozzleTargetC?: number;
  bedTargetC?: number;
}

function createModalState(): ModalState {
  return { ...createInitialState(), tool: 0, fanSpeed: 0 };
}

interface ParsedLine {
  command: string | null;
  params: Record<string, number>;
  comment: string | null;
  /** Raw text of free-text arguments (M117 message), if any. */
  text?: string;
  /** Colon-separated per-drive values (`E1.2:0.8:0.4`). */
  multi?: Record<string, number[]>;
}

function parseLine(raw: string): ParsedLine {
  const tok = tokenizeLine(raw);
  let command = tok.command;
  if (command) {
    command = normalizeCommand(command[0], command.slice(1));
  } else {
    const toolMatch = /^\s*(?:N\d+\s+)?T(\d+)/i.exec(raw);
    if (toolMatch) command = `T${Number(toolMatch[1])}`;
  }
  let text: string | undefined;
  if (command && TEXT_ARGUMENT_CODES.has(command)) {
    const code = /[GM]\d+\s?(.*)$/i.exec(raw.split(';')[0]);
    text = code?.[1]?.trim() || undefined;
  }
  return { command, params: tok.params, comment: tok.comment, text, ...(tok.multi ? { multi: tok.multi } : {}) };
}

/** Advances modal state past one line. Mirrors the parser's applyCommand for everything it tracks. */
function step(state: ModalState, line: ParsedLine): void {
  const { command, params } = line;
  if (!command) return;
  switch (command) {
    case 'G20':
      state.unitsScale = 25.4;
      return;
    case 'G21':
      state.unitsScale = 1;
      return;
    case 'G90':
      state.absolutePosition = true;
      return;
    case 'G91':
      state.absolutePosition = false;
      return;
    case 'M82':
      state.absoluteExtrusion = true;
      return;
    case 'M83':
      state.absoluteExtrusion = false;
      return;
    case 'M104':
    case 'M109':
      if (params.S !== undefined) state.nozzleTargetC = params.S;
      return;
    case 'M140':
    case 'M190':
      if (params.S !== undefined) state.bedTargetC = params.S;
      return;
    case 'M106':
      state.fanSpeed = params.S ?? 255;
      return;
    case 'M107':
      state.fanSpeed = 0;
      return;
    case 'G92':
      if (params.X === undefined && params.Y === undefined && params.Z === undefined && params.E === undefined) {
        state.x = state.y = state.z = state.e = 0;
        return;
      }
      if (params.X !== undefined) state.x = params.X * state.unitsScale;
      if (params.Y !== undefined) state.y = params.Y * state.unitsScale;
      if (params.Z !== undefined) state.z = params.Z * state.unitsScale;
      if (params.E !== undefined) state.e = params.E * state.unitsScale;
      return;
    case 'G0':
    case 'G1':
    case 'G2':
    case 'G3': {
      const target = resolveTarget(params, state);
      state.x = target.x;
      state.y = target.y;
      state.z = target.z;
      state.e = target.e;
      if (params.F !== undefined) state.feedrate = params.F * state.unitsScale;
      return;
    }
    default:
      if (command.startsWith('T')) state.tool = Number(command.slice(1));
  }
}

// ---- Explanation ----------------------------------------------------------------

export interface ParamExplanation {
  letter: string;
  value: number;
  meaning: string;
}

export interface LineExplanation {
  /** Normalised command (`G1`, `M104`, `T1`), or null for a blank/comment-only line. */
  command: string | null;
  title: string;
  description: string;
  params: ParamExplanation[];
  /** What this line does from the state the file is in — target, distance, extrusion, speed … */
  effects: string[];
  comment: string | null;
  /** False when the command isn't in the reference table. */
  known: boolean;
  /** Modal state at the start of this line. */
  before: ModalState;
}

const fmt = (n: number, digits = 3): string => String(Number(n.toFixed(digits)));

function explainEffects(line: ParsedLine, before: ModalState): string[] {
  const { command, params } = line;
  const effects: string[] = [];
  if (!command) return effects;
  const units = before.unitsScale === 1 ? 'mm' : 'in';

  switch (command) {
    case 'G0':
    case 'G1':
    case 'G2':
    case 'G3': {
      const to = resolveTarget(params, before);
      const dx = to.x - before.x;
      const dy = to.y - before.y;
      const dz = to.z - before.z;
      const de = to.e - before.e;
      const hasAxis = params.X !== undefined || params.Y !== undefined || params.Z !== undefined;
      const mode = before.absolutePosition ? 'absolute' : 'relative';
      let distance = Math.hypot(dx, dy, dz);

      if (hasAxis) {
        effects.push(
          `Goes from (${fmt(before.x)}, ${fmt(before.y)}, ${fmt(before.z)}) to (${fmt(to.x)}, ${fmt(to.y)}, ${fmt(to.z)}) mm — ${mode} coordinates${units === 'in' ? ', in inches' : ''}.`,
        );
      }

      const isArc = params.I !== undefined || params.J !== undefined || params.R !== undefined;
      if ((command === 'G2' || command === 'G3') && isArc) {
        const scaled = (v: number | undefined) => (v === undefined ? undefined : v * before.unitsScale);
        const offset = arcCenterOffset(
          before,
          to,
          { i: scaled(params.I), j: scaled(params.J), r: scaled(params.R) },
          command === 'G2',
        );
        const cx = before.x + offset.i;
        const cy = before.y + offset.j;
        const radius = Math.hypot(before.x - cx, before.y - cy);
        const a0 = Math.atan2(before.y - cy, before.x - cx);
        let a1 = Math.atan2(to.y - cy, to.x - cx);
        if (command === 'G2') {
          if (a1 >= a0) a1 -= 2 * Math.PI;
        } else if (a1 <= a0) {
          a1 += 2 * Math.PI;
        }
        const sweep = Math.abs(a1 - a0);
        distance = Math.hypot(sweep * radius, dz);
        effects.push(
          `Arc around (${fmt(cx)}, ${fmt(cy)}), radius ${fmt(radius)} mm, sweeping ${fmt((sweep * 180) / Math.PI, 1)}°.`,
        );
      }

      if (hasAxis) effects.push(`Path length ${fmt(distance)} mm.`);

      if (de > 1e-9) {
        effects.push(
          hasAxis && distance > 1e-9
            ? `Extrudes ${fmt(de, 4)} mm of material (${fmt(de / distance, 4)} mm per mm of path).`
            : `Primes / un-retracts ${fmt(de, 4)} mm of material without moving.`,
        );
      } else if (de < -1e-9) {
        effects.push(`Retracts ${fmt(-de, 4)} mm of material.`);
      } else if (hasAxis && distance > 1e-9) {
        effects.push(command === 'G0' || params.E === undefined ? 'Travel move — nothing is deposited.' : 'No extrusion on this move.');
      }

      const drives = line.multi?.E;
      if (drives && drives.length > 1) effects.push(describeDrives(drives, before.absoluteExtrusion));

      const feed = params.F !== undefined ? params.F * before.unitsScale : before.feedrate;
      if (feed > 0) {
        const source = params.F !== undefined ? 'set here' : 'carried over from an earlier line';
        let speed = `Feed rate ${fmt(feed, 1)} mm/min = ${fmt(feed / 60, 1)} mm/s (${source}).`;
        if (distance > 1e-9) speed += ` About ${fmt(distance / (feed / 60), 2)} s at full speed.`;
        effects.push(speed);
      } else if (hasAxis) {
        effects.push('No feed rate has been set yet — the firmware default applies.');
      }
      if (!hasAxis && params.F !== undefined && de === 0) {
        effects.push('Only changes the feed rate for the moves that follow.');
      }
      return effects;
    }
    case 'G4': {
      const ms = params.P ?? (params.S !== undefined ? params.S * 1000 : undefined);
      if (ms !== undefined) effects.push(`Waits ${fmt(ms / 1000, 3)} s.`);
      return effects;
    }
    case 'G28': {
      const axes = ['X', 'Y', 'Z'].filter((a) => params[a] !== undefined);
      effects.push(axes.length > 0 ? `Homes ${axes.join(', ')}.` : 'Homes all axes.');
      return effects;
    }
    case 'G92': {
      const set = ['X', 'Y', 'Z', 'E'].filter((a) => params[a] !== undefined).map((a) => `${a} = ${fmt(params[a])}`);
      effects.push(set.length > 0 ? `Declares ${set.join(', ')} without moving.` : 'Declares every axis to be 0 without moving.');
      return effects;
    }
    case 'M104':
    case 'M109':
    case 'M140':
    case 'M190': {
      const target = params.S ?? params.R;
      const what = command === 'M140' || command === 'M190' ? 'Bed' : 'Nozzle';
      if (target !== undefined) {
        effects.push(target === 0 ? `${what} heater off.` : `${what} target ${fmt(target, 1)} °C.`);
        const previous = what === 'Bed' ? before.bedTargetC : before.nozzleTargetC;
        if (previous !== undefined && previous !== target) effects.push(`Previously ${fmt(previous, 1)} °C.`);
      }
      if (command === 'M109' || command === 'M190') effects.push('Motion stops until the temperature is reached.');
      return effects;
    }
    case 'M106': {
      const s = params.S ?? 255;
      effects.push(`Fan at ${fmt((s / 255) * 100, 0)} % (S${fmt(s, 0)} of 255).`);
      return effects;
    }
    case 'M107':
      effects.push('Fan at 0 %.');
      return effects;
    case 'M117':
    case 'M118':
      if (line.text) effects.push(`Message: “${line.text}”.`);
      return effects;
    case 'M220':
    case 'M221':
      if (params.S !== undefined) effects.push(`${command === 'M220' ? 'Speed' : 'Flow'} scaled to ${fmt(params.S, 0)} %.`);
      return effects;
    default:
      if (command.startsWith('T')) {
        const tool = Number(command.slice(1));
        effects.push(tool === before.tool ? `Tool ${tool} is already active.` : `Switches from tool ${before.tool} to tool ${tool}.`);
      }
      return effects;
  }
}

/**
 * Mixing extruder: one E value per drive. When the first drive carries the
 * sum of the others (E0 = E1 + E2, as Delta Export writes it), the shares
 * are of E1/E2 — the two materials.
 */
function describeDrives(drives: number[], absolute: boolean): string {
  const parts = drives.map((v, i) => `E${i} ${fmt(v, 4)}`).join(', ');
  const rest = drives.slice(1).reduce((sum, v) => sum + v, 0);
  const firstIsTotal = drives.length >= 3 && rest > 0 && Math.abs(drives[0] - rest) <= 0.02 * rest;
  const shared = firstIsTotal ? drives.slice(1) : drives;
  const offset = firstIsTotal ? 1 : 0;
  const sum = shared.reduce((a, v) => a + Math.max(0, v), 0);
  const kind = absolute ? 'positions' : 'amounts';
  if (absolute || sum <= 0) return `Mixing extruder drive ${kind}: ${parts}.`;
  const shares = shared.map((v, i) => `E${i + offset} ${fmt((Math.max(0, v) / sum) * 100, 1)} %`).join(' / ');
  return `Mixing extruder drive ${kind}: ${parts}${firstIsTotal ? ' (E0 is the total)' : ''} — mix ${shares}.`;
}

function describe(line: ParsedLine, before: ModalState): Omit<LineExplanation, 'before'> {
  const { command, params, comment } = line;
  if (!command) {
    return {
      command: null,
      title: comment !== null ? 'Comment' : 'Blank line',
      description:
        comment !== null ? 'Ignored by the machine. Slicers use comments for metadata, layer and feature markers.' : 'Nothing to execute.',
      params: [],
      effects: [],
      comment,
      known: true,
    };
  }

  const toolChange = /^T\d+$/.test(command);
  const info: CommandInfo | undefined = toolChange
    ? { title: 'Tool change', description: 'Selects the active tool / extruder.' }
    : COMMANDS[command];

  const paramList: ParamExplanation[] = Object.entries(params)
    .filter(([letter]) => !(toolChange && letter === 'T'))
    .map(([letter, value]) => ({
      letter,
      value,
      meaning: info?.params?.[letter] ?? GENERIC_PARAMS[letter] ?? 'Parameter',
    }));

  return {
    command,
    title: info?.title ?? `${command}`,
    description: info?.description ?? 'Not in the built-in command reference — it is passed to the firmware as-is and does not affect the drawn toolpath.',
    params: paramList,
    effects: explainEffects(line, before),
    comment,
    known: info !== undefined,
  };
}

/** Explains one line in isolation, from the given (or a fresh) modal state. */
export function explainLine(raw: string, before: ModalState = createModalState()): LineExplanation {
  return { ...describe(parseLine(raw), before), before: { ...before } };
}

// ---- Whole-file context --------------------------------------------------------------

const CHECKPOINT_INTERVAL = 2048;

export interface LineInspector {
  readonly lineCount: number;
  /** Modal state at the start of `lineIndex` (0-based). */
  stateBefore(lineIndex: number): ModalState;
  explain(lineIndex: number): LineExplanation;
}

/**
 * Explains lines of a whole file. Modal state is replayed from the nearest
 * checkpoint (every 2048 lines, filled in lazily), so explaining any line of
 * a 200k-line file costs at most a couple of thousand tokenised lines.
 */
export function createLineInspector(lines: readonly string[]): LineInspector {
  const checkpoints: ModalState[] = [createModalState()];

  function stateBefore(lineIndex: number): ModalState {
    const target = Math.max(0, Math.min(lineIndex, lines.length));
    const slot = Math.floor(target / CHECKPOINT_INTERVAL);
    // Fill in any missing checkpoints up to the one we need.
    while (checkpoints.length <= slot) {
      const from = (checkpoints.length - 1) * CHECKPOINT_INTERVAL;
      const state = { ...checkpoints[checkpoints.length - 1] };
      for (let i = from; i < from + CHECKPOINT_INTERVAL && i < lines.length; i++) step(state, parseLine(lines[i]));
      checkpoints.push(state);
    }
    const state = { ...checkpoints[slot] };
    for (let i = slot * CHECKPOINT_INTERVAL; i < target; i++) step(state, parseLine(lines[i]));
    return state;
  }

  return {
    lineCount: lines.length,
    stateBefore,
    explain: (lineIndex) => explainLine(lines[lineIndex] ?? '', stateBefore(lineIndex)),
  };
}
