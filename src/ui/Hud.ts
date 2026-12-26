// HUD (docs/TECH.md sections 14, 22.5, 23.4, 24.7 and 26.6): top bar with resources and the Economy
// Governor, corner notifications (alert priority, stacking, mutes, countdowns), the bottom panel (squad
// cards, the selected building's or trap's panel), the build menu for citizens (with wonders), the Fortify
// and trap menus of a city, floating capture bars over contested cities, the victory and defeat overlay,
// and the debug readout. Milestone 5: the armies bar (Make Army and a chip per army), the army panel
// (order menu with target picking, doctrine, reinforce), general skills, and floating army
// labels. Last round: toasts of every tone (UiState.toast) and AI messages show as corner cards. Fix round
// (TECH 31): the rare site card, and the idle merchant card when a rare resource lies free in the land.
// Play-test round 1 (TECH 32): the compact HUD. The army panel and the skill bar share one dock row, and the
// fast tooltip (HudTip) shows every title under the HUD. Play-test round 4: the idle citizen button above
// the minimap.

import { LAST_AGE } from '../data/ages';
import type { Selection } from '../input/Selection';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { World } from '../sim/World';
import { objectiveAt } from '../sim/objectives';
import { peaceRemaining } from '../sim/peace';
import type { Command } from '../sim/types';
import { ArmiesBar } from './ArmiesBar';
import { ArmyLabels } from './ArmyLabels';
import { ArmyPanel } from './ArmyPanel';
import { BuildingPanel } from './BuildingPanel';
import { BuildMenu } from './BuildMenu';
import { CaptureBars } from './CaptureBars';
import { DebugReadout } from './DebugReadout';
import { DefenseMenu } from './DefenseMenu';
import { ageAdvance, ageName } from './econText';
import { nationOf } from './cityText';
import { el, hudScale } from './dom';
import { GovernorPanel } from './GovernorPanel';
import { HudTip } from './HudTip';
import { IdleButton } from './IdleButton';
import { Notifications } from './Notifications';
import { refusedNote, toastNote } from './notify';
import { OutcomeOverlay, type OutcomeActions } from './OutcomeOverlay';
import type { PausedProduction } from './pausedProduction';
import { GainPops } from './GainPops';
import { HelperMarks } from './HelperMarks';
import { QueueCard } from './QueueCard';
import { RareCard } from './rares/RareCard';
import { RareWatch } from './rares/rareNotice';
import { SelectionPanel } from './SelectionPanel';
import { SkillBar } from './SkillBar';
import { TopBar } from './TopBar';
import { WorkerBadge } from './WorkerBadge';
import { TrapPanel } from './TrapPanel';

export interface HudDeps {
  world: World;
  production: PausedProduction;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  debug: boolean;
  /** Buttons for the victory and defeat overlay (the game shell: post-match screen, main menu). */
  outcome?: OutcomeActions;
  /** The idle citizen button: select the next idle citizen and centre on it (the input controller's period key). */
  nextIdleCitizen?: () => void;
}

/** Seconds between number refreshes (about 10 Hz). */
const REFRESH_INTERVAL = 0.1;

export class Hud {
  private readonly deps: HudDeps;
  readonly topBar: TopBar;
  readonly notifications: Notifications;
  private readonly panel: SelectionPanel;
  private readonly buildingPanel: BuildingPanel;
  private readonly production: PausedProduction;
  private readonly trapPanel: TrapPanel;
  private readonly buildMenu: BuildMenu;
  private readonly defenseMenu: DefenseMenu;
  private readonly governor: GovernorPanel;
  private readonly workers: WorkerBadge;
  private readonly captureBars: CaptureBars;
  private readonly queueCard: QueueCard;
  private readonly gains: GainPops;
  private readonly helpers: HelperMarks;
  private readonly armyLabels: ArmyLabels;
  private readonly armiesBar: ArmiesBar;
  private readonly armyPanel: ArmyPanel;
  private readonly skillBar: SkillBar;
  /** Army orders and skills replace the normal selection controls while browsing armies. */
  private readonly dockRow: HTMLDivElement;
  private readonly tip: HudTip;
  private readonly rareCard: RareCard;
  private readonly rareWatch: RareWatch;
  private readonly idleButton: IdleButton;
  readonly outcome: OutcomeOverlay;
  private readonly debug: DebugReadout | null;
  private acc = REFRESH_INTERVAL;
  private lastPeace = 0;
  private uiDirty = true;
  /** Listener removers for the UI state and the selection (dispose). */
  private readonly offs: (() => void)[] = [];

  constructor(root: HTMLElement, deps: HudDeps) {
    this.deps = deps;
    const { world, selection, camera, humanPlayer, issue } = deps;
    const ui = selection.ui;
    // Capture bars and army labels float over the world, under every panel.
    this.workers = new WorkerBadge(root, world, camera);
    this.queueCard = new QueueCard(root, { world, camera, humanPlayer, production: deps.production });
    this.gains = new GainPops(root, { world, camera, humanPlayer });
    this.helpers = new HelperMarks(root, { world, camera, humanPlayer });
    this.captureBars = new CaptureBars(root, { world, camera, bell: { world, humanPlayer, issue, ui } });
    this.armyLabels = new ArmyLabels(root, { world, camera, humanPlayer });
    this.topBar = new TopBar(root, nationOf(world, humanPlayer), Math.min(LAST_AGE, world.rules.lastAge));
    // Scale the anchored chrome, leaving world-space labels and pointer coordinates in CSS pixels.
    const fit = (): void => {
      const width = root.clientWidth || window.innerWidth;
      const height = root.clientHeight || window.innerHeight;
      root.style.setProperty('--rw-scale', String(hudScale(width, height)));
    };
    if (typeof ResizeObserver !== 'undefined') {
      fit();
      const observer = new ResizeObserver(fit);
      observer.observe(root);
      this.offs.push(() => observer.disconnect());
    }
    this.governor = new GovernorPanel(root, { player: humanPlayer, issue, close: () => ui.setGovernor(false) });
    this.topBar.governorButton.addEventListener('click', () => ui.setGovernor(!ui.governor));
    this.notifications = new Notifications(root, {
      world,
      player: humanPlayer,
      jump: (x, z) => {
        camera.focus(x, z);
        // A thieves' camp opens its card: the prize is picked there.
        const o = objectiveAt(world, x, z);
        if (o?.kind === 'thievesCamp') selection.selectObjective(o.id);
      },
      onAlert: (x, z) => ui.setLastAlert(x, z),
    });
    this.panel = new SelectionPanel(root, deps);
    // Panels raise refusals straight here; everything else raises toasts through the UI state.
    const toast = (text: string): void => this.notifications.add(refusedNote(text));
    this.offs.push(ui.onToast((text, tone = 'bad') => this.notifications.add(toastNote(text, tone))));
    // The armies bar, army panel and skill buttons, the build and city menus, and the building and trap
    // panels share the bottom strip with the squad panel.
    this.armiesBar = new ArmiesBar(this.panel.root, { world, selection, camera, humanPlayer, issue, organize: this.panel.organize });
    this.dockRow = el('div', 'rw-dock-row');
    this.dockRow.hidden = true;
    this.panel.root.append(this.dockRow);
    this.armyPanel = new ArmyPanel(this.dockRow, { world, selection, humanPlayer, issue });
    this.skillBar = new SkillBar(this.dockRow, { world, selection, humanPlayer, issue });
    this.production = deps.production;
    this.buildMenu = new BuildMenu(this.panel.root, { world, selection, player: humanPlayer, issue, production: this.production });
    this.defenseMenu = new DefenseMenu(this.panel.root, { world, selection, humanPlayer, issue, toast, production: this.production });
    this.buildingPanel = new BuildingPanel(this.panel.root, { world, selection, humanPlayer, issue, toast, production: this.production });
    this.trapPanel = new TrapPanel(this.panel.root, { world, selection, humanPlayer, issue, toast });
    this.rareCard = new RareCard(this.panel.root, { world, selection, camera, humanPlayer, issue });
    this.rareWatch = new RareWatch(world, humanPlayer, (spec) => this.notifications.add(spec));
    this.idleButton = new IdleButton(root, { world, humanPlayer, next: () => deps.nextIdleCitizen?.() });
    this.outcome = new OutcomeOverlay(root, { world, humanPlayer, actions: deps.outcome });
    this.debug = deps.debug ? new DebugReadout(root) : null;
    this.tip = new HudTip(root);
    // Escape closes the small popovers too (after tools and placement, before menus).
    ui.addCloser(() => this.notifications.closeSettings());
    this.offs.push(
      ui.onChange(() => {
        this.uiDirty = true;
      }),
      selection.onChange(() => {
        this.uiDirty = true;
      }),
    );
  }

  /** Stop listening to the UI state and the selection, and drop the rare card's hotkeys (the game removes the DOM). */
  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.rareCard.dispose();
    this.tip.dispose();
  }

  /** Refresh on the next frame even if the usual numeric refresh is not due. */
  previewOrders(waiting: readonly Command[]): void {
    if (this.production.update(waiting)) this.acc = REFRESH_INTERVAL;
  }

  clearPreview(): void {
    if (this.production.clear()) this.acc = REFRESH_INTERVAL;
  }

  /** dt: render frame seconds. fps and simMs feed the debug readout. */
  update(dt: number, fps: number, simMs: number): void {
    // Selection and menu changes show at once; numbers refresh at about 10 Hz.
    this.panel.sync();
    this.armyPanel.sync();
    this.skillBar.sync();
    const dock = this.armyPanel.root.hidden && this.skillBar.root.hidden;
    if (this.dockRow.hidden !== dock) this.dockRow.hidden = dock;
    this.buildingPanel.sync();
    this.trapPanel.sync();
    this.rareCard.sync();
    this.rareCard.tick(dt);
    if (this.uiDirty) this.syncMenus();
    this.notifications.update(dt);
    this.captureBars.update();
    this.workers.selected(this.deps.selection.building, this.deps.humanPlayer);
    this.queueCard.update(dt, this.deps.selection.building, this.buildingPanel);
    this.gains.update(dt);
    this.helpers.update(dt);
    this.armyLabels.update(dt);
    this.idleButton.update(dt);
    this.acc += dt;
    if (this.acc < REFRESH_INTERVAL) return;
    const step = this.acc;
    this.acc = this.acc >= 2 * REFRESH_INTERVAL ? 0 : this.acc - REFRESH_INTERVAL;

    const { world, humanPlayer } = this.deps;
    const ps = this.production.queues.player(humanPlayer);
    const peace = peaceRemaining(world);
    this.topBar.setTime(world.time, peace);
    if (!world.outcome && this.lastPeace > 0 && !peace) {
      this.notifications.add(toastNote('Peace has ended. Combat and capture are now open.', 'info'));
    } else if (!world.outcome && this.lastPeace > 60 && peace > 0 && peace <= 60) {
      this.notifications.add(toastNote('Peace ends in one minute.', 'info'));
    }
    this.lastPeace = peace;
    if (ps) {
      this.topBar.update(ps, ageName(ps.age), ageAdvance(world, humanPlayer));
      this.governor.update(ps, world);
    }
    this.panel.refresh();
    this.armiesBar.refresh();
    this.armyPanel.refresh();
    this.skillBar.refresh();
    this.buildingPanel.refresh();
    this.trapPanel.refresh();
    this.rareCard.refresh();
    this.rareWatch.refresh();
    // Citizens can die or leave the selection between selection events.
    this.syncMenus();
    this.buildMenu.refresh();
    this.defenseMenu.refresh(step);
    this.outcome.update();
    this.tip.refresh();
    if (this.debug) {
      let soldiers = 0;
      const squads = world.squads;
      for (let i = 0; i < squads.length; i++) {
        const list = squads[i]!.soldiers;
        for (let j = 0; j < list.length; j++) if (list[j]!.alive) soldiers++;
      }
      this.debug.update(fps, simMs, squads.length, soldiers, this.deps.camera.height);
    }
  }

  /** A build palette belongs to the selected citizens or the selected Square Fort Town Hall. */
  private syncMenus(): void {
    this.uiDirty = false;
    const ui = this.deps.selection.ui;
    if (ui.buildMenu) {
      const { world, selection, humanPlayer } = this.deps;
      const city = ui.buildCity < 0 ? undefined : world.getCity(ui.buildCity);
      const valid = ui.buildCity < 0 ? this.panel.hasCitizens :
        city !== undefined && (city.fortLayout === 'squareFort' || world.players[humanPlayer]?.nation === 'kievan_rus') && city.owner === humanPlayer && city.townHall === selection.building &&
        !city.ruined && world.getBuilding(city.townHall)?.state === 'done';
      if (!valid) ui.setBuildMenu(false);
    }
    this.buildMenu.setShown(ui.buildMenu);
    this.defenseMenu.sync();
    this.governor.setOpen(ui.governor);
    this.topBar.setGovernorOpen(ui.governor);
    // Closing a menu above flagged a change that is already applied.
    this.uiDirty = false;
  }
}
