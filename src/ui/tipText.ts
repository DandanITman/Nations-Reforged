// How the HUD tooltip (HudTip) splits a button's title into parts: a bold name with its key cap, the
// lines that say what it does, and the reason it is greyed. Plain functions, no DOM (docs/TECH.md section 32).

export interface TipParts {
  name: string;
  key: string;
  lines: string[];
  reason: string;
  tone: 'bad' | 'warn' | '';
}

/** Longest name split from the first line at its first ': '. */
const NAME_MAX = 40;

/**
 * "Name: what it does\nmore\nreason". The name splits at the first ': ' of line 1 (when it comes before
 * 40 characters), else the whole first line is the name. A trailing " (K)" that repeats the key cap is
 * dropped from the name. With `off` or `warn`, the last line (when there are 2 or more) is the reason.
 */
export function tipParts(text: string, key: string, off: boolean, warn: boolean): TipParts {
  const raw = text.split('\n').filter((l) => l.trim() !== '');
  const first = raw[0] ?? '';
  const lines: string[] = [];
  let name = first;
  const at = first.indexOf(': ');
  if (at > 0 && at < NAME_MAX) {
    name = first.slice(0, at);
    const rest = first.slice(at + 2).trim();
    if (rest !== '') lines.push(rest);
  }
  lines.push(...raw.slice(1));
  if (key !== '') {
    const cap = ` (${key})`;
    if (name.endsWith(cap)) name = name.slice(0, -cap.length);
  }
  let reason = '';
  const tone: TipParts['tone'] = off ? 'bad' : warn ? 'warn' : '';
  if (tone !== '' && raw.length >= 2) reason = lines.pop() ?? '';
  return { name, key, lines, reason, tone: reason !== '' ? tone : '' };
}
