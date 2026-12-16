import { RESOURCES, type Resource } from '../../data/resources';
import type { Building, Command, PlayerState } from '../types';
import { GOVERNOR_WEIGHTS } from './tuning';

// Gold mines employ citizens. Scholars have their own jobs, and oil has no citizen work sites.
export const GATHER_RESOURCES = ['food', 'timber', 'stone', 'metal', 'wealth'] as const;
export type GatherResource = typeof GATHER_RESOURCES[number];
export type WorkerSplit = Record<GatherResource, number>;

export const emptySplit = (): WorkerSplit => ({ food: 0, timber: 0, stone: 0, metal: 0, wealth: 0 });

/** Match the primary output used by doWork, including the forest lodge's current activity. */
export function gatherResource(b: Building): GatherResource | null {
  if (b.type === 'woodcutter') {
    if (b.practice === 'maple') return 'food';
    if (b.practice === 'basket') return 'wealth';
    if (b.practice === 'regrow') return null;
  }
  return b.resource === 'knowledge' || b.resource === 'oil' ? null : b.resource;
}

export function governorWeights(ps: PlayerState): Record<Resource, number> | null {
  if (ps.governor === 'off') return null;
  return ps.governor === 'custom' ? ps.weights : GOVERNOR_WEIGHTS[ps.governor];
}

/** Shared by the live command and the paused HUD's private copy of the player. */
export function applyGovernor(ps: PlayerState, cmd: Extract<Command, { kind: 'setGovernor' }>): boolean {
  if (!['boom', 'military', 'balanced', 'custom', 'off'].includes(cmd.focus)) return false;
  ps.governor = cmd.focus;
  if (cmd.weights) {
    for (const r of RESOURCES) {
      const w = cmd.weights[r];
      if (Number.isFinite(w)) ps.weights[r] = Math.min(1, Math.max(0, w));
    }
  }
  return true;
}

/**
 * Webster apportionment. Give each additional worker to the highest weight divided by
 * (current count + 1/2). Fixed orders count toward their targets. Full sites drop out
 * so their remaining share goes to jobs with room. Stable ties avoid moving workers
 * back and forth. The same rounding splits 100 percentage points for the HUD.
 */
export function allocate(
  weights: WorkerSplit, additional: number, fixed: WorkerSplit = emptySplit(), capacity?: WorkerSplit,
): WorkerSplit {
  const counts = { ...fixed };
  for (let i = 0; i < additional; i++) {
    let best: GatherResource | undefined;
    let highest = 0;
    for (const r of GATHER_RESOURCES) {
      if (capacity && counts[r] >= capacity[r]) continue;
      const score = weights[r] / (counts[r] + 0.5);
      if (score > highest) {
        best = r;
        highest = score;
      }
    }
    if (best === undefined) break;
    counts[best]++;
  }
  return counts;
}
