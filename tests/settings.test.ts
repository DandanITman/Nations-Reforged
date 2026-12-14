// Settings storage (docs/TECH.md section 28.1): load and save in 'row.settings' with a fake storage,
// sanitising, change listeners and the shared object's identity.

import { afterEach, describe, expect, it } from 'vitest';
import {
  alertMuted,
  collectSubscriptions,
  DEFAULT_SETTINGS,
  effectsLevel,
  loadSettings,
  musicLevel,
  onSettingsChange,
  resetSettings,
  sanitizeSettings,
  saveSettings,
  settings,
  SETTINGS_KEY,
  updateSettings,
  subscriptionCount,
  type SettingsStorage,
} from '../src/settings/settings';
import { QUALITY } from '../src/settings/quality';

class FakeStorage implements SettingsStorage {
  readonly data = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    this.data.set(key, value);
  }
}

class BrokenStorage implements SettingsStorage {
  getItem(): string | null {
    throw new Error('blocked');
  }
  setItem(): void {
    throw new Error('full');
  }
}

afterEach(() => {
  loadSettings(new FakeStorage());
});

describe('settings storage', () => {
  it('loads the defaults when nothing is stored, keeping the object', () => {
    const before = settings;
    const s = loadSettings(new FakeStorage());
    expect(s).toBe(before);
    expect({ ...settings, mutedAlerts: [...settings.mutedAlerts] }).toEqual({ ...DEFAULT_SETTINGS, mutedAlerts: [] });
  });

  it('round-trips through the storage key', () => {
    const store = new FakeStorage();
    updateSettings({ master: 0.3, quality: 'low', mutedAlerts: ['idle', 'lowIncome'], showFps: true }, store);
    expect(store.data.has(SETTINGS_KEY)).toBe(true);
    loadSettings(new FakeStorage());
    expect(settings.master).toBe(DEFAULT_SETTINGS.master);
    loadSettings(store);
    expect(settings.master).toBe(0.3);
    expect(settings.quality).toBe('low');
    expect(settings.mutedAlerts).toEqual(['idle', 'lowIncome']);
    expect(settings.showFps).toBe(true);
    expect(alertMuted('idle')).toBe(true);
    expect(alertMuted('attack')).toBe(false);
  });

  it('sanitises bad stored data field by field', () => {
    const store = new FakeStorage();
    store.data.set(
      SETTINGS_KEY,
      JSON.stringify({ master: 4, music: -1, effects: 'loud', muted: 'yes', mutedAlerts: ['attack', 'nope', 'attack', 3], cameraSpeed: 99, quality: 'ultra', edgePan: false }),
    );
    loadSettings(store);
    expect(settings.master).toBe(1);
    expect(settings.music).toBe(0);
    expect(settings.effects).toBe(DEFAULT_SETTINGS.effects);
    expect(settings.muted).toBe(false);
    expect(settings.mutedAlerts).toEqual(['attack']);
    expect(settings.cameraSpeed).toBe(2);
    expect(settings.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(settings.edgePan).toBe(false);
  });

  it('survives broken JSON and storage that throws', () => {
    const store = new FakeStorage();
    store.data.set(SETTINGS_KEY, '{not json');
    expect(() => loadSettings(store)).not.toThrow();
    expect(settings.master).toBe(DEFAULT_SETTINGS.master);
    const broken = new BrokenStorage();
    expect(() => loadSettings(broken)).not.toThrow();
    expect(saveSettings(broken)).toBe(false);
    expect(() => updateSettings({ music: 0.2 }, broken)).not.toThrow();
    expect(settings.music).toBe(0.2);
    expect(saveSettings(null)).toBe(false);
    expect(sanitizeSettings(null).quality).toBe(DEFAULT_SETTINGS.quality);
  });

  it('announces changes and resets to the defaults', () => {
    const store = new FakeStorage();
    let calls = 0;
    const off = onSettingsChange(() => calls++);
    updateSettings({ muted: true }, store);
    expect(calls).toBe(1);
    expect(store.writes).toBe(1);
    resetSettings(store);
    expect(calls).toBe(2);
    expect(settings.muted).toBe(false);
    off();
    updateSettings({ muted: true }, store);
    expect(calls).toBe(2);
  });

  it('collects the subscriptions made while a game builds, to drop them later', () => {
    const before = subscriptionCount();
    const subs: (() => void)[] = [];
    const out = collectSubscriptions(() => {
      onSettingsChange(() => undefined);
      onSettingsChange(() => undefined);
      return 7;
    }, subs);
    expect(out).toBe(7);
    expect(subs).toHaveLength(2);
    expect(subscriptionCount()).toBe(before + 2);
    // Outside the collection nothing is recorded.
    const off = onSettingsChange(() => undefined);
    expect(subs).toHaveLength(2);
    for (const f of subs) f();
    off();
    expect(subscriptionCount()).toBe(before);
  });

  it('works out the effective levels', () => {
    const s = { ...DEFAULT_SETTINGS, master: 0.5, music: 0.4, effects: 0.8, mutedAlerts: [] };
    expect(musicLevel(s)).toBeCloseTo(0.2);
    expect(effectsLevel(s)).toBeCloseTo(0.4);
    expect(musicLevel({ ...s, muted: true })).toBe(0);
  });

  it('has a preset per quality, rising from low to high', () => {
    expect(QUALITY.low.shadowSize).toBeLessThan(QUALITY.medium.shadowSize);
    expect(QUALITY.medium.shadowSize).toBeLessThan(QUALITY.high.shadowSize);
    expect(QUALITY.low.pixelRatioCap).toBeLessThan(QUALITY.high.pixelRatioCap);
    expect(QUALITY.high.lodScale).toBe(1);
  });
});
