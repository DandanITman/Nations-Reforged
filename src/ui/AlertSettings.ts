// Alert mutes (docs/TECH.md sections 24.6 and 28.1, GDD 11: each type can be muted): a small bell button
// above the notification stack opens a popover with one switch per alert kind. It writes the shared
// settings object (settings.mutedAlerts: no card, no sound), through the settings module's update (which
// saves and announces the change) when it has one. Icon round: each switch shows its alert's icon.

import { ALERTS, type AlertKind } from '../data/alerts';
import * as settingsModule from '../settings/settings';
import { settings, type Settings } from '../settings/settings';
import { el, isolatePointer } from './dom';
import { iconOr } from './iconFiles';
import { BELL_ICON } from './icons';
import { panelButton } from './panelKit';

/** Alert kinds in priority order (GDD 11). */
export const ALERT_ORDER: readonly AlertKind[] = (Object.keys(ALERTS) as AlertKind[]).sort(
  (a, b) => ALERTS[a].priority - ALERTS[b].priority,
);

/** The muted list with `kind` switched on (muted) or off, in priority order. */
export function withMute(muted: readonly AlertKind[], kind: AlertKind, mute: boolean): AlertKind[] {
  const out: AlertKind[] = [];
  for (const k of ALERT_ORDER) if (k === kind ? mute : muted.includes(k)) out.push(k);
  return out;
}

/** The settings module's optional hooks (save and announce; listen for changes from the settings screen). */
const hooks = settingsModule as unknown as {
  updateSettings?: (patch: Partial<Settings>) => unknown;
  onSettingsChange?: (cb: (s: Settings) => void) => () => void;
};

interface Row {
  kind: AlertKind;
  input: HTMLInputElement;
}

export class AlertSettings {
  readonly button: HTMLButtonElement;
  readonly popover: HTMLDivElement;
  private readonly rows: Row[] = [];
  private open = false;

  constructor(parent: HTMLElement) {
    const wrap = el('div', 'rw-alertset');
    this.button = panelButton('rw-alertset-btn');
    this.button.innerHTML = BELL_ICON;
    this.button.title = 'Alerts: choose which alerts show';
    this.button.addEventListener('click', () => this.setOpen(!this.open));
    this.popover = el('div', 'rw-panel rw-alertset-pop');
    this.popover.hidden = true;
    this.popover.append(el('div', 'rw-bsection-head', 'Alerts'));
    for (const kind of ALERT_ORDER) {
      const label = el('label', 'rw-alertset-row');
      const input = el('input', 'rw-alertset-check');
      input.type = 'checkbox';
      input.tabIndex = -1;
      input.addEventListener('change', () => this.write(kind, !input.checked));
      label.append(input);
      // The alert's painted icon (alerts/<kind>), as on its notice card; none without a file.
      const pic = iconOr('alerts', kind, '');
      if (pic !== '') {
        const slot = el('span', 'rw-alertset-icon');
        slot.innerHTML = pic;
        label.append(slot);
      }
      label.append(el('span', '', ALERTS[kind].name));
      label.title = `Show ${ALERTS[kind].name.toLowerCase()} alerts (off: no card and no sound)`;
      this.popover.append(label);
      this.rows.push({ kind, input });
    }
    this.popover.append(el('div', 'rw-muted', 'Off: no card and no sound.'));
    wrap.append(this.button, this.popover);
    isolatePointer(wrap);
    parent.append(wrap);
    hooks.onSettingsChange?.(() => this.read());
    this.read();
  }

  /** Close the popover. True when it was open. */
  close(): boolean {
    if (!this.open) return false;
    this.setOpen(false);
    return true;
  }

  private setOpen(open: boolean): void {
    this.open = open;
    this.popover.hidden = !open;
    this.button.classList.toggle('on', open);
    if (open) this.read();
  }

  /** Show the stored mutes. */
  private read(): void {
    const muted = settings.mutedAlerts;
    let any = false;
    for (const r of this.rows) {
      const off = muted.includes(r.kind);
      r.input.checked = !off;
      if (off) any = true;
    }
    this.button.classList.toggle('some-muted', any);
  }

  private write(kind: AlertKind, mute: boolean): void {
    const next = withMute(settings.mutedAlerts, kind, mute);
    if (hooks.updateSettings) hooks.updateSettings({ mutedAlerts: next });
    else settings.mutedAlerts = next;
    this.read();
  }
}
