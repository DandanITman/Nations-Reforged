// The attack glow (docs/TECH.md sections 24.6 and 24.7, GDD 11): a soft red disc on the ground at each of
// the viewer's attack spots. It fades in, pulses while hits keep coming, holds a steady glow after the
// last hit, and fades out when ATTACK_GLOW.hold has passed or the spot is gone. Round 10b: it is a short
// warning: it fades ATTACK_GLOW.show after its first hit even in a long fight, and glows again only
// after a quiet gap of ATTACK_GLOW.rearm. Drawn by the ground
// materials (render/fog/groundShader.ts) from MAX_GLOWS uniform slots, so it drapes over any hill.
// A fixed pool of slots follows the spots by reference (or by place, should the sim replace one). With
// more spots than slots, the most recently hit ones glow.

import { smoothstep } from '../../core/math';
import { ATTACK_GLOW } from '../../data/alerts';
import type { AttackSpot } from '../../sim/types';
import type { World } from '../../sim/World';
import { MAX_GLOWS, type GroundUniforms } from '../fog/groundShader';

/** Seconds to fade in and out. */
const FADE_IN = 0.35;
const FADE_OUT = 1.1;
/** Pulse period (s), and how long after the last hit it keeps pulsing at full strength (s). */
const PULSE_PERIOD = 1.15;
const PULSE_HOLD = 1.2;
const PULSE_DECAY = 2.5;
/** Glow strength at rest and the extra at the top of a pulse. */
const REST = 0.5;
const PULSE = 0.5;
/** Disc radius as a share of the spot merge radius. */
const RADIUS_SHARE = 0.8;

interface Slot {
  spot: AttackSpot | null;
  x: number;
  z: number;
  last: number;
  /** Hit time the current glow began (round 10b: it shows for ATTACK_GLOW.show from here). */
  start: number;
  /** 0..1 fade. */
  level: number;
  /** 0..1 pulse strength (hits still coming). */
  heat: number;
  /** Update pass that last bound a spot to the slot. */
  bound: number;
}

export class AttackGlows {
  private readonly uniforms: GroundUniforms;
  private readonly slots: Slot[] = [];
  /** Latest hit times of the most recent spots, newest first (more spots than slots). */
  private readonly top = new Float64Array(MAX_GLOWS);
  private pass = 0;
  private clock = 0;
  /** Glows drawn this frame. */
  count = 0;

  constructor(uniforms: GroundUniforms) {
    this.uniforms = uniforms;
    for (let i = 0; i < MAX_GLOWS; i++) this.slots.push({ spot: null, x: 0, z: 0, last: 0, start: 0, level: 0, heat: 0, bound: 0 });
  }

  /** Intensity (0..1) of glow `i` this frame, for tests. */
  intensity(i: number): number {
    return this.uniforms.uGlows.value[i]!.w;
  }

  update(world: World, viewer: number, dt: number): void {
    const step = dt > 0 ? dt : 0;
    this.clock += step;
    const pass = ++this.pass;
    const spots = world.attackSpots;
    const slots = this.slots;
    const cut = this.cutoff(spots, viewer);
    // Spots keep their slots; new ones (or replaced ones) take a slot glowing at their place, a free
    // slot, or the faintest.
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i]!;
      if (spot.owner !== viewer || spot.last < cut) continue;
      const own = this.ownSlot(spot);
      if (own !== null) this.bind(own, spot, pass);
    }
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i]!;
      if (spot.owner !== viewer || spot.last < cut || this.isBound(spot, pass)) continue;
      const slot = this.spareSlot(spot, pass);
      if (slot !== null) this.bind(slot, spot, pass);
    }

    const now = world.time;
    const pulse = 0.5 + 0.5 * Math.sin((this.clock * Math.PI * 2) / PULSE_PERIOD);
    const radius = ATTACK_GLOW.radius * RADIUS_SHARE;
    const out = this.uniforms.uGlows.value;
    let n = 0;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!;
      if (slot.bound !== pass) slot.spot = null;
      const since = now - slot.last;
      const live = slot.spot !== null && since < ATTACK_GLOW.hold && now - slot.start < ATTACK_GLOW.show;
      slot.level = live ? Math.min(1, slot.level + step / FADE_IN) : Math.max(0, slot.level - step / FADE_OUT);
      const hot = live ? 1 - smoothstep(PULSE_HOLD, PULSE_HOLD + PULSE_DECAY, since) : 0;
      slot.heat += (hot - slot.heat) * Math.min(1, step * 4);
      if (slot.level <= 0.001) continue;
      const fade = slot.level * slot.level * (3 - 2 * slot.level);
      out[n]!.set(slot.x, slot.z, radius, fade * (REST + PULSE * slot.heat * pulse));
      n++;
    }
    for (let i = n; i < out.length; i++) out[i]!.w = 0;
    this.uniforms.uGlowCount.value = n;
    this.count = n;
  }

  /** Clear every glow (dispose). */
  clear(): void {
    for (const s of this.slots) {
      s.spot = null;
      s.level = 0;
      s.heat = 0;
    }
    for (const v of this.uniforms.uGlows.value) v.w = 0;
    this.uniforms.uGlowCount.value = 0;
    this.count = 0;
  }

  /** With more of the viewer's spots than slots: the latest hit time that still glows; else -Infinity. */
  private cutoff(spots: readonly AttackSpot[], viewer: number): number {
    let n = 0;
    for (let i = 0; i < spots.length; i++) if (spots[i]!.owner === viewer) n++;
    if (n <= MAX_GLOWS) return -Infinity;
    const top = this.top;
    const last = MAX_GLOWS - 1;
    top.fill(-Infinity);
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      if (s.owner !== viewer || !(s.last > top[last]!)) continue;
      let k = last;
      while (k > 0 && top[k - 1]! < s.last) {
        top[k] = top[k - 1]!;
        k--;
      }
      top[k] = s.last;
    }
    return top[last]!;
  }

  private bind(slot: Slot, spot: AttackSpot, pass: number): void {
    slot.spot = spot;
    // A fresh glow (new spot on a dark slot) or a hit after a quiet gap starts the show clock again.
    if ((slot.spot !== spot && slot.level <= 0) || spot.last - slot.last > ATTACK_GLOW.rearm) slot.start = spot.last;
    slot.bound = pass;
    slot.x = spot.x;
    slot.z = spot.z;
    slot.last = spot.last;
  }

  private ownSlot(spot: AttackSpot): Slot | null {
    const slots = this.slots;
    for (let i = 0; i < slots.length; i++) if (slots[i]!.spot === spot) return slots[i]!;
    return null;
  }

  private isBound(spot: AttackSpot, pass: number): boolean {
    const slots = this.slots;
    for (let i = 0; i < slots.length; i++) if (slots[i]!.bound === pass && slots[i]!.spot === spot) return true;
    return false;
  }

  /** A slot not bound this pass: one still glowing near the spot, else a dark one, else the faintest. */
  private spareSlot(spot: AttackSpot, pass: number): Slot | null {
    const slots = this.slots;
    const near = ATTACK_GLOW.radius * 0.5;
    let free: Slot | null = null;
    let faint: Slot | null = null;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]!;
      if (s.bound === pass) continue;
      const dx = s.x - spot.x;
      const dz = s.z - spot.z;
      if (s.level > 0 && dx * dx + dz * dz < near * near) return s;
      if (s.level <= 0 && free === null) free = s;
      if (faint === null || s.level < faint.level) faint = s;
    }
    // A taken slot starts dark at its new place (a faint one stolen from a far spot too).
    const slot = free ?? faint;
    if (slot !== null) {
      slot.level = 0;
      slot.heat = 0;
    }
    return slot;
  }
}
