// The command record of a match (docs/TECH.md section 17). World.recorder appends every applied command
// with its tick; this recorder keeps its own deep copy of each one as it is applied, so a command object
// that its sender reuses or changes later never changes the record.

import type { CommandRecord } from '../sim/World';
import { clonePlain } from './clone';

export class CommandRecorder extends Array<CommandRecord> {
  /** Slices and maps of the record are plain arrays. */
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  override push(...items: CommandRecord[]): number {
    for (let i = 0; i < items.length; i++) {
      const r = items[i]!;
      super.push({ tick: r.tick, cmd: clonePlain(r.cmd) });
    }
    return this.length;
  }

  /** Append records that are already private copies (a loaded save's record), without copying again. */
  adopt(records: readonly CommandRecord[]): void {
    for (let i = 0; i < records.length; i++) super.push(records[i]!);
  }
}
