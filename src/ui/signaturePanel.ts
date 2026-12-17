// The power section of a signature building's card (play-test round 10b, data/signatures.ts, sim/signature):
// one big button for the nation's power with its painted icon (powers/<id>.png, a flat SVG until then), a
// cooldown sweep that empties as the power comes back, the seconds left (or the seconds the power still
// runs), and the passive in a line below. The click issues signaturePower; the action set greys it with the
// sim's own reason (powerProblem). Plain DOM, patched by the building panel at about 10 Hz.

import { COUNCIL, SIGNATURES, signatureOfType, type SignatureDef } from '../data/signatures';
import { costText } from './econText';
import { el, setText } from './dom';
import { iconOr } from './iconFiles';
import { panelButton, svgSpan, type Action, type ActionSet } from './panelKit';
import { powerCooldown, powerProblem, powerUntil } from '../sim/signature';
import { wardenProblem } from '../sim/signature/council';
import type { Building, Command } from '../sim/types';
import type { World } from '../sim/World';

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

/** Flat fallbacks until the painted power icons come (docs/ICON_PROMPTS.md, Round 10 additions). */
export const POWER_SVGS: Record<string, string> = {
  // A beacon brazier with its flame.
  beaconFires: svg('<path d="M8 1c1.8 2 3 3.4 3 5.2A3 3 0 0 1 5 6.2C5 5 5.6 4 6.4 3.4 6.4 4.6 7 5.2 7.6 5.2 7.4 3.8 7.4 2.4 8 1z" fill="currentColor"/><path d="M3.4 8h9.2l-1.4 2.4H4.8zM7 10.4h2V15H7zM4.6 15h6.8" fill="currentColor" stroke="currentColor" stroke-width="0.8"/>'),
  // The eagle standard.
  legionMuster: svg('<path d="M8 1.4c.8 0 1.2.6 1.2 1.2L13.8 2c-.8 1.6-2.4 2.6-4.4 2.8L8 6 6.6 4.8C4.6 4.6 3 3.6 2.2 2l4.6.6c0-.6.4-1.2 1.2-1.2z" fill="currentColor"/><path d="M8 6v9" stroke="currentColor" stroke-width="1.1"/><path d="M5.6 7.4h4.8v3.2H5.6z" fill="currentColor"/>'),
  // A galloping courier's horse head and the wind behind it.
  swiftRelay: svg('<path d="M6 14.6 7.8 9 5.4 7.4 9 3c1.6-.8 3.4-.6 4.6.6l-1 1.6-1.4-.4L10 7l1.6 2.6-1.4.8L8.6 9l-1 5.6z" fill="currentColor"/><path d="M.8 5h4M1.6 8h3M.8 11h4" stroke="currentColor" stroke-width="0.9"/>'),
  // The river rising over a wheat ear.
  nileInundation: svg('<path d="M8 1v8" stroke="currentColor" stroke-width="0.9"/><path d="M8 2.4c1.4.4 1.6 1.4 0 2C6.4 3.8 6.6 2.8 8 2.4zM8 5c1.4.4 1.6 1.4 0 2C6.4 6.4 6.6 5.4 8 5z" fill="currentColor"/><path d="M1 11c1.2-1 2.2-1 3.4 0s2.2 1 3.6 0 2.4-1 3.6 0 2.2 1 3.4 0M1 14c1.2-1 2.2-1 3.4 0s2.2 1 3.6 0 2.4-1 3.6 0 2.2 1 3.4 0" fill="none" stroke="currentColor" stroke-width="1.1"/>'),
};

/** The power's icon: its painted file when there is one, else the flat SVG. */
export function powerIcon(id: string): string {
  return iconOr('powers', id, POWER_SVGS[id] ?? '');
}

/** The tooltip head of a power button: name, what it does, cooldown and price. */
export function powerTitle(def: SignatureDef): string {
  const p = def.power;
  const price = costText(p.cost);
  return `${p.name}: ${p.help}\nCooldown ${p.cooldown} s${price !== 'Free' ? `. Costs ${price}` : ''}.`;
}

/** Cooldown share left (1 just cast, 0 ready) for the sweep. */
export function sweepShare(world: World, player: number, def: SignatureDef): number {
  const left = powerCooldown(world, player);
  return def.power.cooldown > 0 ? Math.min(1, left / def.power.cooldown) : 0;
}

/** The small text under the button: the power runs, comes back, or is ready. */
export function powerState(world: World, player: number, def: SignatureDef): string {
  const run = powerUntil(world, player) - world.time;
  if (def.power.duration > 0 && run > 0) return `Active: ${Math.ceil(run)} s`;
  const left = powerCooldown(world, player);
  return left > 0 ? `Ready in ${Math.ceil(left)} s` : 'Ready';
}

export interface SignatureSection {
  root: HTMLDivElement;
  action: Action;
  patch(): void;
}

/**
 * The power section of an own finished signature building `b`, or null for any other building. Its action
 * joins `actions` (greyed and toasted like every other button); `issue` sends the command.
 */
export function buildSignatureSection(
  world: World,
  b: Building,
  player: number,
  actions: ActionSet,
  issue: (cmd: Command) => void,
): SignatureSection | null {
  const base = signatureOfType(b.type);
  if (!base) return null;
  const owner = world.players[player];
  const def = owner && SIGNATURES[owner.nation].id === b.type ? SIGNATURES[owner.nation] : base;
  const box = el('div', 'rw-bsection rw-sigsec');
  box.append(el('div', 'rw-bsection-head', 'Signature power'));
  const row = el('div', 'rw-sigrow');
  const btn = panelButton('rw-ibtn rw-sigpower');
  const ico = svgSpan('rw-ibtn-ico', powerIcon(def.power.id));
  const sweep = el('span', 'rw-sigsweep');
  const kbd = el('kbd', '', '');
  kbd.hidden = true;
  btn.append(ico, sweep, kbd);
  const words = el('div', 'rw-sigwords');
  const name = el('div', 'rw-signame', def.power.name);
  const state = el('div', 'rw-sigstate', '');
  words.append(name, state);
  row.append(btn, words);
  const passive = el('div', 'rw-sigpassive', def.passive);
  const wardens = b.council ? el('div', 'rw-signame rw-wardens') : null;
  box.append(row);
  if (wardens) box.append(wardens);
  box.append(passive);
  const id = b.id;
  const action = actions.add(
    btn,
    powerTitle(def),
    () => powerProblem(world, player, world.getBuilding(id)) ?? '',
    () => issue({ kind: 'signaturePower', player, building: id }),
  );
  let shownShare = -1;
  let shownState = '';
  const patch = (): void => {
    const current = wardens && world.getBuilding(id);
    if (wardens && current?.council) {
      const { wardens: squads, due } = current.council;
      const left = due === undefined ? COUNCIL.interval : Math.ceil(due - world.time);
      const status = squads.length >= COUNCIL.limit ? 'Full' : left > 0 ? `${left} s` : wardenProblem(world, current) || 'Ready';
      setText(wardens, `Forest Wardens ${squads.length}/${COUNCIL.limit} · ${status}`);
    }
    const share = Math.round(sweepShare(world, player, def) * 100) / 100;
    if (share !== shownShare) {
      shownShare = share;
      sweep.style.setProperty('--rw-cd', `${share * 360}deg`);
      sweep.hidden = share <= 0;
    }
    const s = powerState(world, player, def);
    if (s !== shownState) {
      shownState = s;
      state.textContent = s;
      btn.classList.toggle('on', s.startsWith('Active'));
    }
  };
  patch();
  return { root: box, action, patch };
}

/** Every power's name, for tests and the icon prompts. */
export const POWER_NAMES: readonly string[] = Object.values(SIGNATURES).map((s) => s.power.name);
