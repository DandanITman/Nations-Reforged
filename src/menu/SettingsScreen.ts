// Settings screen (docs/TECH.md section 28.1): volumes and mute, alert mutes per kind, edge pan and
// camera speed, graphics quality and the FPS readout. Every change is saved at once. Used by the main
// menu and the in-game menu.

import { ALERTS, type AlertKind } from '../data/alerts';
import { QUALITY_NAMES } from '../settings/quality';
import {
  CAMERA_SPEED_MAX,
  CAMERA_SPEED_MIN,
  onSettingsChange,
  resetSettings,
  settings,
  updateSettings,
  type Quality,
  type Settings,
} from '../settings/settings';
import { el, setText } from '../ui/dom';

type VolumeKey = 'master' | 'music' | 'effects';

const ALERT_ORDER: readonly AlertKind[] = (Object.keys(ALERTS) as AlertKind[]).sort((a, b) => ALERTS[a].priority - ALERTS[b].priority);
const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const speedText = (v: number): string => `${v.toFixed(2).replace(/0$/, '')}x`;

export class SettingsScreen {
  readonly root: HTMLDivElement;
  private readonly sync: (() => void)[] = [];
  private readonly off: () => void;

  constructor(parent: HTMLElement, onBack: () => void) {
    this.root = el('div', 'rw-menu-page rw-settings');
    this.root.append(el('h2', 'rw-menu-heading', 'Settings'));
    const grid = el('div', 'rw-settings-grid');
    this.root.append(grid);

    const audio = this.section(grid, 'Sound');
    this.volume(audio, 'Master volume', 'master');
    this.volume(audio, 'Music', 'music');
    this.volume(audio, 'Effects', 'effects');
    this.toggle(audio, 'Mute all sound (M)', () => settings.muted, (on) => updateSettings({ muted: on }));

    const alerts = this.section(grid, 'Alerts');
    alerts.append(el('div', 'rw-settings-note', 'Turned off: no card and no sound.'));
    for (const kind of ALERT_ORDER) {
      this.toggle(
        alerts,
        ALERTS[kind].name,
        () => !settings.mutedAlerts.includes(kind),
        (on) => {
          const rest = settings.mutedAlerts.filter((k) => k !== kind);
          updateSettings({ mutedAlerts: on ? rest : [...rest, kind] });
        },
      );
    }

    const camera = this.section(grid, 'Camera');
    this.toggle(camera, 'Pan at the screen edge', () => settings.edgePan, (on) => updateSettings({ edgePan: on }));
    this.slider(camera, 'Camera speed', CAMERA_SPEED_MIN, CAMERA_SPEED_MAX, 0.05, () => settings.cameraSpeed, speedText, (v) =>
      updateSettings({ cameraSpeed: v }),
    );

    const gfx = this.section(grid, 'Graphics');
    this.quality(gfx);
    gfx.append(el('div', 'rw-settings-note', 'Shadow detail, unit detail distance and screen sharpness.'));
    this.frameLimit(gfx);
    gfx.append(el('div', 'rw-settings-note', 'Lower FPS reduces GPU load. Match speed stays the same.'));
    this.toggle(gfx, 'Show FPS', () => settings.showFps, (on) => updateSettings({ showFps: on }));

    const bar = el('div', 'rw-menu-actions');
    const reset = el('button', 'rw-menu-btn rw-menu-btn-quiet', 'Reset to defaults');
    reset.type = 'button';
    reset.addEventListener('click', () => resetSettings());
    const back = el('button', 'rw-menu-btn rw-menu-btn-primary', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => onBack());
    bar.append(reset, back);
    this.root.append(bar);
    parent.append(this.root);

    this.off = onSettingsChange(() => this.refresh());
    this.refresh();
  }

  /** Show the stored values. */
  refresh(): void {
    for (const f of this.sync) f();
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }

  private section(parent: HTMLElement, title: string): HTMLDivElement {
    const s = el('div', 'rw-settings-section');
    s.append(el('h3', 'rw-settings-title', title));
    parent.append(s);
    return s;
  }

  private volume(parent: HTMLElement, label: string, key: VolumeKey): void {
    this.slider(parent, label, 0, 1, 0.01, () => settings[key], percent, (v) => updateSettings({ [key]: v } as Partial<Settings>));
  }

  private slider(
    parent: HTMLElement,
    label: string,
    min: number,
    max: number,
    step: number,
    get: () => number,
    format: (v: number) => string,
    set: (v: number) => void,
  ): void {
    const row = el('label', 'rw-settings-row');
    const name = el('span', 'rw-settings-label', label);
    const input = el('input', 'rw-settings-range');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const value = el('span', 'rw-settings-value');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      setText(value, format(v));
      set(v);
    });
    row.append(name, input, value);
    parent.append(row);
    this.sync.push(() => {
      const v = get();
      if (document.activeElement !== input) input.value = String(v);
      setText(value, format(v));
    });
  }

  private toggle(parent: HTMLElement, label: string, get: () => boolean, set: (on: boolean) => void): void {
    const row = el('label', 'rw-settings-row rw-settings-check');
    const input = el('input', 'rw-settings-box');
    input.type = 'checkbox';
    input.addEventListener('change', () => set(input.checked));
    row.append(input, el('span', 'rw-settings-label', label));
    parent.append(row);
    this.sync.push(() => {
      input.checked = get();
    });
  }

  private frameLimit(parent: HTMLElement): void {
    const row = el('div', 'rw-settings-row');
    const seg = el('div', 'rw-seg');
    row.append(el('span', 'rw-settings-label', 'FPS limit'), seg);
    for (const limit of [30, 60, 0] as const) {
      const button = el('button', 'rw-seg-btn', limit ? String(limit) : 'Display');
      button.type = 'button';
      button.addEventListener('click', () => updateSettings({frameLimit: limit}));
      seg.append(button);
      this.sync.push(() => {
        button.classList.toggle('on', settings.frameLimit === limit);
        button.setAttribute('aria-pressed', String(settings.frameLimit === limit));
      });
    }
    parent.append(row);
  }

  private quality(parent: HTMLElement): void {
    const row = el('div', 'rw-settings-row');
    row.append(el('span', 'rw-settings-label', 'Quality'));
    const seg = el('div', 'rw-seg');
    const buttons = QUALITIES.map((q) => {
      const b = el('button', 'rw-seg-btn', QUALITY_NAMES[q]);
      b.type = 'button';
      b.addEventListener('click', () => updateSettings({ quality: q }));
      seg.append(b);
      return b;
    });
    row.append(seg);
    parent.append(row);
    this.sync.push(() => {
      QUALITIES.forEach((q, i) => buttons[i]!.classList.toggle('on', settings.quality === q));
    });
  }
}
