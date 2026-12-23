export interface TokenizedLine {
  /** e.g. "G1", "M83" — null if the line has no command word (pure comment/blank). */
  command: string | null;
  params: Record<string, number>;
  /**
   * Colon-separated values of a word, e.g. RepRapFirmware's per-drive
   * `E1.2:0.8:0.4` on a mixing extruder. Only present for words that have a
   * colon; `params` still holds the first value, so code that knows nothing
   * about mixing reads such a line as before.
   */
  multi?: Record<string, number[]>;
  comment: string | null;
}

/** `X10`, `E1.2:0.8:0.4` or Python-style `X1e-05`: one word, the overwhelmingly common case. */
const SINGLE_WORD = /^[A-Za-z][^A-Za-z]*(?:[eE][-+]?\d+)?$/;

/** Splits a whitespace-free chunk into words, so compact G-code (`G1X10Y5E1`) reads like the spaced form. */
function splitWords(part: string): string[] {
  if (SINGLE_WORD.test(part)) return [part];
  return part.match(/[A-Za-z][^A-Za-z]*/g) ?? [];
}

/** Splits a raw G-code line into its command, numeric params, and comment text. */
export function tokenizeLine(rawLine: string): TokenizedLine {
  let line = rawLine;
  let comment: string | null = null;

  const semiIdx = line.indexOf(';');
  if (semiIdx !== -1) {
    comment = line.slice(semiIdx + 1).trim();
    line = line.slice(0, semiIdx);
  }

  const parenMatch = line.match(/\(([^)]*)\)/);
  if (parenMatch) {
    comment = comment ? `${comment} ${parenMatch[1]}` : parenMatch[1];
    line = line.replace(/\([^)]*\)/g, '');
  }

  line = line.trim();
  if (line.length === 0) {
    return { command: null, params: {}, comment };
  }

  const parts = line.split(/\s+/).flatMap(splitWords);
  let command: string | null = null;
  const params: Record<string, number> = {};
  let multi: Record<string, number[]> | undefined;

  for (const part of parts) {
    const letter = part[0]?.toUpperCase();
    if (!letter || !/[A-Z]/.test(letter)) continue;
    if (letter === 'N') continue; // line number, not a param we track

    if ((letter === 'G' || letter === 'M') && command === null) {
      command = letter + part.slice(1).replace(/^0+(?=\d)/, ''); // G01 is G1
      continue;
    }

    const text = part.slice(1);
    const value = parseFloat(text);
    if (!Number.isNaN(value)) {
      params[letter] = value;
      if (text.includes(':')) {
        const values = text.split(':').map((v) => parseFloat(v));
        if (values.every((v) => !Number.isNaN(v))) (multi ??= {})[letter] = values;
      }
    }
  }

  return multi ? { command, params, multi, comment } : { command, params, comment };
}
