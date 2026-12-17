// Player settings (docs/TECH.md section 28.1), kept in localStorage. One shared object: audio, alerts,
// camera and graphics read it. The game shell loads it on start and saves it on every change.

import { ALERTS, type AlertKind } from '../data/alerts';

export interface Settings {
  /** 0 to 1. */
  master: number;
  music: number;
  effects: number;
  muted: boolean;
  /** Alert kinds the player turned off (no card, no sound). */
  mutedAlerts: AlertKind[];
  edgePan: boolean;
  /** Camera pan speed multiplier. */
  cameraSpeed: number;
  /** 'low' | 'medium' | 'high': shadow size, unit LOD distances, pixel ratio cap. */
  quality: 'low' | 'medium' | 'high';
  /** Maximum frames drawn per second. Zero follows the display refresh rate. */
  frameLimit: 30 | 60 | 0;
  showFps: boolean;
}

export type Quality = Settings['quality'];

/** localStorage key. */
export const SETTINGS_KEY = 'row.settings';

/** Camera speed slider range. */
export const CAMERA_SPEED_MIN = 0.5;
export const CAMERA_SPEED_MAX = 2;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  master: 0.8,
  music: 0.5,
  effects: 0.9,
  muted: false,
  mutedAlerts: [] as AlertKind[],
  edgePan: true,
  cameraSpeed: 1,
  quality: 'high' as Quality,
  frameLimit: 60,
  showFps: false,
});

/** The one shared settings object (its identity never changes; load and update assign into it). */
export const settings: Settings = { ...DEFAULT_SETTINGS, mutedAlerts: [] };

/** The part of the Storage API settings use (a fake one in tests). */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];

const unit = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/**
 * A full, valid Settings from any parsed value: numbers clamped to their range, unknown alert kinds and
 * duplicates dropped, anything missing or of the wrong type taken from the defaults.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const alerts: AlertKind[] = [];
  if (Array.isArray(o.mutedAlerts)) {
    for (const k of o.mutedAlerts) {
      if (typeof k === 'string' && k in ALERTS && !alerts.includes(k as AlertKind)) alerts.push(k as AlertKind);
    }
  }
  const speed = typeof o.cameraSpeed === 'number' && Number.isFinite(o.cameraSpeed) ? o.cameraSpeed : d.cameraSpeed;
  return {
    master: unit(o.master, d.master),
    music: unit(o.music, d.music),
    effects: unit(o.effects, d.effects),
    muted: bool(o.muted, d.muted),
    mutedAlerts: alerts,
    edgePan: bool(o.edgePan, d.edgePan),
    cameraSpeed: Math.max(CAMERA_SPEED_MIN, Math.min(CAMERA_SPEED_MAX, speed)),
    quality: QUALITIES.includes(o.quality as Quality) ? (o.quality as Quality) : d.quality,
    frameLimit: o.frameLimit === 30 || o.frameLimit === 0 ? o.frameLimit : d.frameLimit,
    showFps: bool(o.showFps, d.showFps),
  };
}

/** The browser's localStorage, or null where it is missing or blocked. */
function defaultStorage(): SettingsStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const listeners = new Set<(s: Settings) => void>();

function emit(): void {
  for (const cb of listeners) cb(settings);
}

/** Read the stored settings into `settings` (defaults where nothing valid is stored). Returns `settings`. */
export function loadSettings(storage: SettingsStorage | null = defaultStorage()): Settings {
  let raw: unknown = null;
  try {
    const text = storage?.getItem(SETTINGS_KEY) ?? null;
    if (text !== null) raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  Object.assign(settings, sanitizeSettings(raw));
  emit();
  return settings;
}

/** Write `settings` to storage. False when storage is missing, full or blocked. */
export function saveSettings(storage: SettingsStorage | null = defaultStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** Change some settings: they are sanitised, applied to `settings`, saved and announced. */
export function updateSettings(patch: Partial<Settings>, storage: SettingsStorage | null = defaultStorage()): Settings {
  Object.assign(settings, sanitizeSettings({ ...settings, ...patch }));
  saveSettings(storage);
  emit();
  return settings;
}

/** Back to the defaults (saved and announced). */
export function resetSettings(storage: SettingsStorage | null = defaultStorage()): Settings {
  return updateSettings({ ...DEFAULT_SETTINGS, mutedAlerts: [] }, storage);
}

/** Unsubscribe functions of the subscriptions made inside collectSubscriptions, or null. */
let collecting: (() => void)[] | null = null;

/** Call `cb` after every load and change. Returns the unsubscribe function. */
export function onSettingsChange(cb: (s: Settings) => void): () => void {
  listeners.add(cb);
  const off = (): void => {
    listeners.delete(cb);
  };
  collecting?.push(off);
  return off;
}

/**
 * Run `build`, pushing the unsubscribe function of every onSettingsChange made meanwhile into `into`
 * (a game collects those of its parts and drops them all when it is disposed).
 */
export function collectSubscriptions<T>(build: () => T, into: (() => void)[]): T {
  const prev = collecting;
  collecting = into;
  try {
    return build();
  } finally {
    collecting = prev;
  }
}

/** Number of live subscriptions (tests and leak checks). */
export const subscriptionCount = (): number => listeners.size;

/** True when the player muted alerts of `kind`. */
export const alertMuted = (kind: AlertKind): boolean => settings.mutedAlerts.includes(kind);

/** Effective music gain 0 to 1 (master x music, 0 when muted). */
export const musicLevel = (s: Readonly<Settings> = settings): number => (s.muted ? 0 : s.master * s.music);

/** Effective effects gain 0 to 1 (master x effects, 0 when muted). */
export const effectsLevel = (s: Readonly<Settings> = settings): number => (s.muted ? 0 : s.master * s.effects);
