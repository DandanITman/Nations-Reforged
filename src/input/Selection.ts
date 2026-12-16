// Selected squads, the selected building or trap, the selected map objective or rare resource, and control
// groups 1 to 9 (docs/TECH.md sections 13, 22.5, 23.4, 24.7, 26.6 and 31). A building or a trap is selected
// alone: selecting squads clears it, and selecting a building or a trap clears the squads. An objective is
// selected alone too, except that its own building (a city-state's Town Hall, a pass fort) may be selected
// with it. A rare site (map.rares index) is selected alone. A control group may stand for an army (milestone
// 5): recalling it selects the army's squads as they are now.

import { UiState } from './UiState';

export class Selection {
  readonly selected = new Set<number>();
  /** Build menu, governor panel, placement and panel hotkeys (shared by input and HUD). */
  readonly ui = new UiState();
  /** An army chosen by its chip or control group follows live membership until the user edits the selection. */
  private followedArmy = -1;
  private buildingId = -1;
  private trapId = -1;
  private objectiveId = -1;
  private rareId = -1;
  private readonly listeners = new Set<() => void>();
  private readonly groups = new Map<number, number[]>();
  /** Control groups saved from a whole army: group number to army id. */
  private readonly groupArmies = new Map<number, number>();
  /** Last known existence check, used to drop dead ids when a group is recalled. */
  private exists: (id: number) => boolean = () => true;

  ids(): number[] {
    return [...this.selected];
  }

  has(id: number): boolean {
    return this.selected.has(id);
  }

  /** Number of selected squads. */
  get size(): number {
    return this.selected.size;
  }

  /** Selected building id, or -1. */
  get building(): number {
    return this.buildingId;
  }

  /** Selected own trap id (milestone 4), or -1. */
  get trap(): number {
    return this.trapId;
  }

  /** Selected map objective id, or -1 (milestone 7: the objectives UI shows its panel). */
  get objective(): number {
    return this.objectiveId;
  }

  set objective(id: number) {
    if (id < 0) this.clearObjective();
    else this.selectObjective(id);
  }

  /** Selected rare resource site (map.rares index), or -1 (TECH 31: the rare site card shows it). */
  get rare(): number {
    return this.rareId;
  }

  /** Select a rare site alone (clears the squads, the building, the trap and the objective). -1 clears only it. */
  selectRare(id: number): void {
    if (id < 0) {
      if (this.rareId < 0) return;
      this.rareId = -1;
      this.emit();
      return;
    }
    if (id === this.rareId && this.selected.size === 0 && this.buildingId < 0 && this.trapId < 0 && this.objectiveId < 0) return;
    this.rareId = id;
    this.buildingId = -1;
    this.trapId = -1;
    this.objectiveId = -1;
    this.selected.clear();
    this.emit();
  }

  /** Drop the selected rare site when it is no longer there. */
  pruneRare(exists: (id: number) => boolean): void {
    if (this.rareId >= 0 && !exists(this.rareId)) this.selectRare(-1);
  }

  /**
   * Select a map objective alone (clears the squads and the trap). `building` is its own building under
   * the cursor, selected with it (or -1).
   */
  selectObjective(id: number, building = -1): void {
    if (id < 0) {
      this.clearObjective();
      return;
    }
    if (id === this.objectiveId && building === this.buildingId && this.selected.size === 0 && this.trapId < 0 && this.rareId < 0) return;
    this.objectiveId = id;
    this.buildingId = building;
    this.trapId = -1;
    this.rareId = -1;
    this.selected.clear();
    this.emit();
  }

  /** Clear only the objective. */
  clearObjective(): void {
    if (this.objectiveId < 0) return;
    this.objectiveId = -1;
    this.emit();
  }

  /** Select one building alone (clears the squads and the trap). -1 clears only the building. */
  selectBuilding(id: number): void {
    if (id < 0) {
      if (this.buildingId < 0) return;
      this.buildingId = -1;
      this.emit();
      return;
    }
    if (id === this.buildingId && this.selected.size === 0 && this.trapId < 0 && this.objectiveId < 0 && this.rareId < 0) return;
    this.buildingId = id;
    this.trapId = -1;
    this.objectiveId = -1;
    this.rareId = -1;
    this.selected.clear();
    this.emit();
  }

  /** Select one trap alone (clears the squads and the building). -1 clears only the trap. */
  selectTrap(id: number): void {
    if (id < 0) {
      if (this.trapId < 0) return;
      this.trapId = -1;
      this.emit();
      return;
    }
    if (id === this.trapId && this.selected.size === 0 && this.buildingId < 0 && this.objectiveId < 0 && this.rareId < 0) return;
    this.trapId = id;
    this.buildingId = -1;
    this.objectiveId = -1;
    this.rareId = -1;
    this.selected.clear();
    this.emit();
  }

  /**
   * Replace the selection, or add to it when additive. Any squad selected clears the building, the trap, the
   * objective and the rare site.
   */
  select(ids: readonly number[], additive = false): void {
    this.followedArmy = -1;
    let changed = false;
    if ((this.buildingId >= 0 || this.trapId >= 0 || this.objectiveId >= 0 || this.rareId >= 0) && (ids.length > 0 || !additive)) {
      this.buildingId = -1;
      this.trapId = -1;
      this.objectiveId = -1;
      this.rareId = -1;
      changed = true;
    }
    if (!additive) {
      if (!changed && this.matches(ids)) return;
      this.selected.clear();
      changed = true;
    }
    for (const id of ids) {
      if (!this.selected.has(id)) {
        this.selected.add(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  selectArmy(army: number, ids: readonly number[]): void {
    this.select(ids);
    this.followedArmy = ids.length ? army : -1;
  }

  syncArmy(armySquads: (army: number) => readonly number[] | null): void {
    if (this.followedArmy < 0) return;
    const ids = armySquads(this.followedArmy);
    if (!ids) this.followedArmy = -1;
    else if (ids.length !== this.size || ids.some(id => !this.has(id))) this.selectArmy(this.followedArmy, ids);
  }

  /** Flip each id in or out of the selection. */
  toggle(ids: readonly number[]): void {
    if (ids.length === 0) return;
    this.followedArmy = -1;
    this.buildingId = -1;
    this.trapId = -1;
    this.objectiveId = -1;
    this.rareId = -1;
    for (const id of ids) {
      if (this.selected.has(id)) this.selected.delete(id);
      else this.selected.add(id);
    }
    this.emit();
  }

  /** Take ids out of the selection. */
  remove(ids: readonly number[]): void {
    let changed = false;
    for (const id of ids) if (this.selected.delete(id)) changed = true;
    if (changed) {
      this.followedArmy = -1;
      this.emit();
    }
  }

  /** Clear squads, the building, the trap, the objective and the rare site. */
  clear(): void {
    if (this.selected.size === 0 && this.buildingId < 0 && this.trapId < 0 && this.objectiveId < 0 && this.rareId < 0) return;
    this.selected.clear();
    this.buildingId = -1;
    this.trapId = -1;
    this.objectiveId = -1;
    this.rareId = -1;
    this.emit();
  }

  /**
   * Save the current squad selection as control group n (1..9). `army` (>= 0) makes the group stand for
   * that army: recalling it selects the army's squads of that moment.
   */
  setGroup(n: number, army = -1): void {
    if (!validGroup(n)) return;
    this.groups.set(n, [...this.selected]);
    if (army >= 0) this.groupArmies.set(n, army);
    else this.groupArmies.delete(n);
    this.emit();
  }

  /** The army control group n stands for, or -1. */
  groupArmy(n: number): number {
    return this.groupArmies.get(n) ?? -1;
  }

  /** Ids saved in control group n (live ones only after the last prune). Empty when unset. */
  group(n: number): readonly number[] {
    return this.groups.get(n) ?? EMPTY;
  }

  /**
   * Select control group n. Returns its ids. An empty or unset group leaves the selection alone. An army
   * group takes `armySquads(army)` (the army's squads now) when that gives any; a gone army falls back to the
   * saved ids.
   */
  recallGroup(n: number, armySquads?: (army: number) => readonly number[] | null): number[] {
    if (!validGroup(n)) return [];
    const g = this.groups.get(n);
    if (!g) return [];
    const army = this.groupArmies.get(n);
    if (army !== undefined && armySquads) {
      const now = armySquads(army);
      if (now !== null && now.length > 0) {
        g.length = 0;
        for (const id of now) g.push(id);
      } else if (now === null) {
        this.groupArmies.delete(n);
      }
    }
    filterInPlace(g, this.exists);
    if (g.length === 0) return [];
    if (army !== undefined && this.groupArmies.has(n) && armySquads) this.selectArmy(army, g);
    else this.select(g);
    return [...g];
  }

  /** Tell the selection how to check that an id still exists (used by recallGroup). */
  setExistsCheck(exists: (id: number) => boolean): void {
    this.exists = exists;
  }

  /** Drop ids that no longer exist, from the selection and from every control group. */
  prune(exists: (id: number) => boolean): void {
    this.exists = exists;
    for (const g of this.groups.values()) filterInPlace(g, exists);
    let changed = false;
    for (const id of this.selected) {
      if (!exists(id)) {
        this.selected.delete(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Drop the selected building when it no longer exists. */
  pruneBuilding(exists: (id: number) => boolean): void {
    if (this.buildingId >= 0 && !exists(this.buildingId)) this.selectBuilding(-1);
  }

  /** Drop the selected trap when it no longer exists. */
  pruneTrap(exists: (id: number) => boolean): void {
    if (this.trapId >= 0 && !exists(this.trapId)) this.selectTrap(-1);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** True when the selection holds exactly the ids in `ids` (duplicates in `ids` allowed). */
  private matches(ids: readonly number[]): boolean {
    if (ids.length < this.selected.size) return false;
    for (const id of ids) if (!this.selected.has(id)) return false;
    for (const id of this.selected) if (!ids.includes(id)) return false;
    return true;
  }

  private emit(): void {
    if (this.size === 0) this.followedArmy = -1;
    for (const cb of this.listeners) cb();
  }
}

const EMPTY: readonly number[] = [];

const validGroup = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 9;

function filterInPlace(ids: number[], keep: (id: number) => boolean): void {
  let w = 0;
  for (let r = 0; r < ids.length; r++) {
    const id = ids[r]!;
    if (keep(id)) ids[w++] = id;
  }
  ids.length = w;
}
