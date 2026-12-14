// Deposit texts for the hover note (docs/TECH.md 32): the kind's name, what a mine there gathers and whose
// mine stands on it as the viewer may see it. Plain functions over sim data, no DOM.

import { allied } from '../sim/cities/sides';
import { seenMineOwner } from '../sim/cities/deposits';
import type { Deposit } from '../sim/map/types';
import type { World } from '../sim/World';
import { playerName } from './cityText';

/** "Stone deposit", "Metal deposit", "Gold deposit" ("Oil deposit" from its age). */
export function depositName(kind: Deposit['kind']): string {
  return kind === 'stone' ? 'Stone deposit' : kind === 'metal' ? 'Metal deposit' : kind === 'gold' ? 'Gold deposit' : 'Oil deposit';
}

/** What a mine on the kind gathers: Stone, Metal or Wealth (gold). */
export function depositGives(kind: Deposit['kind']): string {
  return kind === 'stone' ? 'Stone' : kind === 'metal' ? 'Metal' : kind === 'gold' ? 'Wealth' : 'Oil';
}

/** Whose mine, from the seen owner: "No mine yet", "Your mine", "Red's mine", "Blue's mine (ally)". */
export function depositMineText(world: World, viewer: number, owner: number): string {
  if (owner < 0) return 'No mine yet';
  if (owner === viewer) return 'Your mine';
  const name = `${playerName(world, owner)}'s mine`;
  return viewer >= 0 && allied(world, owner, viewer) ? `${name} (ally)` : name;
}

/** The hover note of deposit `index` (in map.deposits): "Metal deposit: a mine next to it gathers Metal. Never runs out. No mine yet." */
export function depositTipText(world: World, viewer: number, index: number, owner = seenMineOwner(world, viewer, index)): string {
  const d = world.map.deposits[index];
  if (d === undefined) return '';
  return `${depositName(d.kind)}: a mine next to it gathers ${depositGives(d.kind)}. Never runs out. ${depositMineText(world, viewer, owner)}.`;
}
