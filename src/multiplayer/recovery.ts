import { createMatch, type Match } from '../game/match';
import type { GameOptions } from '../game/Game';
import { defeat } from '../sim/capture';
import { hostile } from '../sim/cities/sides';
import type { Command } from '../sim/types';
import type { World } from '../sim/World';
import { worldHash } from '../save/hash';
import { allowedOrder } from './orders';

// A migration replays external inputs, including surrenders, with AI running, so its
// private plans are rebuilt too. Guests only receive ciphertext during normal play.
interface Input {
  tick: number;
  seat: number;
  command: Command | null;
}
export interface Checkpoint {
  tick: number;
  hash: string;
  inputs: Input[];
  paused: boolean;
  speed: number;
}

function apply(world: World, seat: number, command: Command | null): boolean {
  if (command) {
    if (!allowedOrder(world,seat,command)) return false;
    world.issue(command);
  } else {
    if (!world.players[seat]?.isHuman || world.player(seat).defeated || world.outcome) return false;
    const winner = world.players.find(p => !p.neutral && hostile(world,p.id,seat) && !world.player(p.id).defeated);
    defeat(world,seat,winner?.id ?? -1);
  }
  return true;
}

export class Journal {
  constructor(private readonly inputs: Input[] = []) {}

  submit(world: World, seat: number, command: Command | null): boolean {
    const input = { tick: world.tick, seat, command: structuredClone(command) };
    if (!apply(world, seat, command)) return false;
    this.inputs.push(input);
    return true;
  }

  capture(world: World, paused: boolean, speed: number): Checkpoint {
    return { tick: world.tick, hash: worldHash(world).all, inputs: this.inputs.slice(), paused, speed };
  }
}

const mismatch = 'Host recovery could not reproduce this match. No result was declared.';

export async function reconstruct(options: GameOptions, from: Checkpoint, active: () => boolean): Promise<Match> {
  if (!Number.isSafeInteger(from.tick) || from.tick < 0 || from.tick > 2_000_000 || !Array.isArray(from.inputs)) throw new Error(mismatch);
  const match = createMatch(options);
  const w = match.world;
  let i = 0;
  let start = performance.now();
  while (active()) {
    while (i < from.inputs.length && from.inputs[i].tick === w.tick) {
      const { seat, command } = from.inputs[i++];
      if (!Number.isInteger(seat) || !apply(w, seat, structuredClone(command))) throw new Error(mismatch);
    }
    if (w.tick === from.tick) {
      if (i !== from.inputs.length || worldHash(w).all !== from.hash) throw new Error(mismatch);
      return match;
    }
    w.step();
    if (performance.now() - start > 14) {
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  throw new Error('Recovery cancelled.');
}

function base64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const keyFor = (secret: string) => crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt','decrypt']);
export const migrationKey = () => base64(crypto.getRandomValues(new Uint8Array(32)));

export async function seal(checkpoint: Checkpoint, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(checkpoint));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), data);
  return base64(iv) + base64(new Uint8Array(ciphertext));
}

export async function unseal(blob: string, secret: string): Promise<Checkpoint> {
  const iv = decode(blob.slice(0,16));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor(secret), decode(blob.slice(16)));
  return JSON.parse(new TextDecoder().decode(data));
}
