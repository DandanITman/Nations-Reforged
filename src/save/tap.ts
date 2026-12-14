// Counting the commands the sim queues itself (docs/TECH.md section 17). Some sim parts issue commands
// during a tick (an army casting a general's skill, digging in) and match setup may issue some before the
// first tick. Those land in the record like any other command, and a replay makes them again on its own,
// so the replay must not issue their recorded copies a second time. A tap wraps one World's issue and
// counts what goes through it; the rest of the World is untouched.

import type { Command } from '../sim/types';
import type { World } from '../sim/World';

type Issue = (cmd: Command) => void;

export class IssueTap {
  /** Commands issued through the world since the last reset. */
  count = 0;
  /** Their kinds, in order (for the replay's desync check). */
  readonly kinds: Command['kind'][] = [];
  private readonly world: World;
  private readonly hadOwn: boolean;
  private readonly prev: Issue;
  private installed = true;

  constructor(world: World) {
    this.world = world;
    this.hadOwn = Object.prototype.hasOwnProperty.call(world, 'issue');
    this.prev = world.issue;
    const prev = this.prev;
    world.issue = (cmd: Command): void => {
      this.count++;
      this.kinds.push(cmd.kind);
      prev.call(world, cmd);
    };
  }

  /** Queue a command without counting it. */
  pass(cmd: Command): void {
    this.prev.call(this.world, cmd);
  }

  reset(): void {
    this.count = 0;
    this.kinds.length = 0;
  }

  /** Give the world its own issue back. */
  remove(): void {
    if (!this.installed) return;
    this.installed = false;
    if (this.hadOwn) this.world.issue = this.prev;
    else delete (this.world as Partial<Pick<World, 'issue'>>).issue;
  }
}

/** Run `fn` and return how many commands it issued through `world`. */
export function countIssued(world: World, fn: () => void): number {
  const tap = new IssueTap(world);
  try {
    fn();
  } finally {
    tap.remove();
  }
  return tap.count;
}
