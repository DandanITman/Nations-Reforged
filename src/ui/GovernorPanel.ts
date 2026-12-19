// The target is the requested split. The live column counts actual gathering jobs,
// including workers on their way to a site, even if the governor is switched off.
import { gatherLimit } from '../data/buildings';
import { RESOURCE_NAMES } from '../data/resources';
import { isIdleCivil } from '../input/civilQueries';
import {
  allocate, emptySplit, GATHER_RESOURCES, gatherResource, governorWeights,
  type GatherResource, type WorkerSplit,
} from '../sim/economy/governorShares';
import type { Command, GovernorFocus, PlayerState } from '../sim/types';
import type { World } from '../sim/World';
import { CLOSE_ICON, el, isolatePointer, setText } from './dom';
import { captionedButton } from './panelKit';
import { iconOr } from './iconFiles';
import { resourceIcon } from './icons';
import { GOVERNOR_LABEL } from './TopBar';

const FOCI: readonly GovernorFocus[] = ['boom', 'military', 'balanced', 'custom', 'off'];
const FOCUS_HINT: Record<GovernorFocus, string> = {
  boom: 'Prioritize food and timber for growth.',
  military: 'Prioritize food, metal and wealth for armies.',
  balanced: 'Split gatherers evenly across the five resources.',
  custom: 'Adjust one target to rebalance the others.',
  off: 'Keep current jobs and leave new assignments to you.',
};
const SITE_HINT: Record<GatherResource, string> = {
  food: 'Build a farm to gather food.',
  timber: 'Build a woodcutter camp near trees.',
  stone: 'Build a mine on stone.',
  metal: 'Build a mine on metal.',
  wealth: 'Build a mine on gold. Trade uses caravans.',
};

interface Slider {
  res: GatherResource;
  input: HTMLInputElement;
  value: HTMLSpanElement;
  live: HTMLSpanElement;
}

export interface GovernorDeps {
  player: number;
  issue: (cmd: Command) => void;
  close: () => void;
}

/** Keep the dragged value exact. Use the split at drag start so moving back restores it. */
function adjusted(start: WorkerSplit, res: GatherResource, value: number): WorkerSplit {
  const others = { ...start, [res]: 0 };
  if (!GATHER_RESOURCES.some(r => others[r] > 0)) {
    for (const r of GATHER_RESOURCES) if (r !== res) others[r] = 1;
  }
  const split = allocate(others, 100 - value);
  split[res] = value;
  return split;
}

export class GovernorPanel {
  readonly root = el('div', 'rw-panel rw-gov');
  private readonly buttons = new Map<GovernorFocus, HTMLButtonElement>();
  private readonly hint = el('div', 'rw-gov-hint');
  private readonly sliders: Slider[] = [];
  private readonly totals = el('div', 'rw-gov-totals');
  private readonly study = el('input', 'rw-gov-study');
  private readonly note = el('div', 'rw-gov-note');
  private focus: GovernorFocus | null = null;
  private split = emptySplit();
  private dragStart: WorkerSplit | null = null;
  private ps: PlayerState | null = null;
  private world: World | null = null;

  constructor(parent: HTMLElement, private readonly deps: GovernorDeps) {
    this.root.hidden = true;
    const head = el('div', 'rw-gov-head');
    const close = el('button', 'rw-x');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close (Esc)';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => deps.close());
    head.append(el('span', 'rw-gov-title', 'Economy Governor'), close);

    const row = el('div', 'rw-gov-foci');
    for (const f of FOCI) {
      const { root: b, label, ico } = captionedButton('rw-gov-focus', iconOr('governor', f, ''), GOVERNOR_LABEL[f]);
      ico.classList.add('rw-licon');
      b.title = f === 'custom' ? 'Restore your last custom split' : FOCUS_HINT[f];
      b.addEventListener('click', () => {
        this.deps.issue({ kind: 'setGovernor', player: deps.player, focus: f, weights: null });
      });
      row.append(label);
      this.buttons.set(f, b);
    }

    const table = el('div', 'rw-gov-sliders');
    const labels = el('div', 'rw-gov-row rw-gov-columns');
    labels.append(el('span', '', 'Resource'), el('span', '', 'Target'), el('span', '', 'Assigned'));
    table.append(labels);
    for (const res of GATHER_RESOURCES) {
      const r = el('div', 'rw-gov-row');
      const icon = el('span', 'rw-ico');
      icon.innerHTML = resourceIcon(res);
      const name = el('span', 'rw-gov-name', RESOURCE_NAMES[res]);
      const input = el('input', 'rw-gov-range');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.tabIndex = -1;
      input.setAttribute('aria-label', RESOURCE_NAMES[res] + ' target');
      input.title = 'Drag to set the percentage of gatherers assigned to ' + RESOURCE_NAMES[res].toLowerCase();
      const value = el('span', 'rw-gov-val');
      const live = el('span', 'rw-gov-live');
      input.addEventListener('pointerdown', () => { this.dragStart = this.split; });
      input.addEventListener('input', () => {
        this.dragStart ??= this.split;
        this.renderTargets('custom', adjusted(this.dragStart, res, Number(input.value)));
      });
      input.addEventListener('change', () => {
        this.dragStart = null;
        this.applyCustom();
        input.blur();
      });
      // A press with no change must also release the preview lock.
      const release = (): void => { this.dragStart = null; };
      input.addEventListener('pointerup', release);
      input.addEventListener('pointercancel', release);
      input.addEventListener('lostpointercapture', release);
      input.addEventListener('blur', release);
      r.append(icon, name, input, value, live);
      table.append(r);
      this.sliders.push({ res, input, value, live });
    }

    const scholars = el('label', 'rw-gov-scholars');
    const book = el('span', 'rw-ico');
    book.innerHTML = resourceIcon('knowledge');
    this.study.type = 'checkbox';
    this.study.tabIndex = -1;
    this.study.addEventListener('change', () => this.applyCustom());
    scholars.append(book, el('span', '', 'Send idle scholars to universities'), this.study);
    this.root.append(head, row, this.hint, table, this.totals, this.note, scholars);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.root.hidden = !open;
    this.dragStart = null;
    if (open && this.ps && this.world) this.update(this.ps, this.world);
  }

  update(ps: PlayerState, world: World): void {
    this.ps = ps;
    this.world = world;
    if (!this.open) return;
    if (!this.dragStart) {
      const weights = governorWeights(ps);
      this.renderTargets(ps.governor, weights ? allocate(weights, 100) : emptySplit());
      this.study.checked = !!weights && weights.knowledge > 0;
    }
    this.renderAssignments(world, ps);
  }

  private renderTargets(focus: GovernorFocus, split: WorkerSplit): void {
    this.split = split;
    const off = focus === 'off';
    if (this.focus !== focus) {
      this.focus = focus;
      for (const [f, b] of this.buttons) {
        b.classList.toggle('on', f === focus);
        b.setAttribute('aria-pressed', String(f === focus));
      }
      setText(this.hint, FOCUS_HINT[focus]);
      this.study.disabled = off;
    }
    for (const s of this.sliders) {
      const pct = String(split[s.res]);
      if (s.input.value !== pct) s.input.value = pct;
      const text = off ? '–' : pct + '%';
      if (s.value.textContent !== text) {
        setText(s.value, text);
        s.input.setAttribute('aria-valuetext', text);
        s.input.disabled = off;
      }
    }
  }

  private renderAssignments(world: World, ps: PlayerState): void {
    const counts = emptySplit();
    const sites = emptySplit();
    let total = 0, building = 0, idle = 0;
    for (const b of world.buildings) {
      if (b.owner !== this.deps.player || b.state !== 'done') continue;
      const r = gatherResource(b);
      if (r) sites[r] += gatherLimit(b);
    }
    for (const sq of world.squads) {
      if (sq.owner !== this.deps.player || sq.destroyed || sq.garrison >= 0 || sq.type.role !== 'citizen') continue;
      if (!sq.job) {
        if (isIdleCivil(sq)) idle++;
      } else if (sq.job.kind === 'build') building++;
      else if (sq.job.kind === 'gather') {
        const b = world.getBuilding(sq.job.building);
        const r = b && gatherResource(b);
        if (r) { counts[r]++; total++; }
      }
    }
    const actual = allocate(counts, 100);
    const livePlayer = world.player(this.deps.player);
    const pending = ps.governor !== livePlayer.governor || (ps.governor === 'custom' && ps !== livePlayer &&
      (ps.weights.knowledge !== livePlayer.weights.knowledge || GATHER_RESOURCES.some(r => ps.weights[r] !== livePlayer.weights[r])));
    const full = GATHER_RESOURCES.filter(r => sites[r] > 0 && counts[r] === sites[r] && actual[r] < this.split[r]);
    let note = 'Open jobs and direct orders can change the actual split.';
    if (pending) note = 'Your changes will take effect when play resumes.';
    else if (this.focus === 'off') note = 'Choose a focus to resume automatic assignments.';
    else if (full.length) note = 'All work slots filled for ' + full.map(r => RESOURCE_NAMES[r].toLowerCase()).join(', ') + '.';
    setText(this.note, note);
    for (const { res, live } of this.sliders) {
      const missing = !sites[res] && !counts[res];
      setText(live, missing ? 'No site' : counts[res] + ' (' + actual[res] + '%)');
      live.classList.toggle('missing', missing);
      live.title = missing ? SITE_HINT[res] : counts[res] + ' of ' + total + ' gatherers assigned. ' +
        sites[res] + ' work slots built.';
    }
    setText(this.totals, total + ' gathering  ·  ' + building + ' building  ·  ' + idle + ' idle');
  }

  private applyCustom(): void {
    if (!this.ps) return;
    const weights = { ...this.ps.weights, knowledge: this.study.checked ? 1 : 0 };
    for (const r of GATHER_RESOURCES) weights[r] = this.split[r] / 100;
    this.deps.issue({ kind: 'setGovernor', player: this.deps.player, focus: 'custom', weights });
  }
}
