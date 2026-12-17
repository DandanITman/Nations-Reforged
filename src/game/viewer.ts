import type { World } from '../sim/World';

// This is a rendering preference. Multiplayer must keep both human flags in the simulation.
const localSeats = new WeakMap<World, number>();
export function setViewer(world: World, seat: number): void {
  localSeats.set(world, seat);
}

export function viewerOf(world: World, fallback = 0): number {
  return localSeats.get(world) ?? world.players.find(p => p.isHuman)?.id ?? fallback;
}
