import { describe, expect, it } from 'vitest';
import { OrthographicCamera } from 'three';
import { armyCue } from '../../src/audio/armyCues';
import { CampaignAudio } from '../../src/audio/campaignAudio';
import { SOUND_INDEX } from '../../src/audio/sounds';
import { Selection } from '../../src/input/Selection';
import { ToolMode } from '../../src/input/ToolMode';
import { ScreenProjector } from '../../src/input/ScreenProjector';
import type { RTSCamera } from '../../src/render/camera/RTSCamera';
import { FogFilter } from '../../src/render/effects/fog';
import { applyArmyCommand } from '../../src/sim/armies/commands';
import { setOrder } from '../../src/sim/armies/members';
import type { ArmyOrder, Command, SimEvent } from '../../src/sim/types';
import { CommandFeedback } from '../../src/ui/CommandFeedback';
import { army, city, objective, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
(globalThis as unknown as { window: unknown }).window = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 };

function fixture(general = true) {
  const w = world();
  const squads = [w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0)];
  if (general) squads.push(w.spawnSquad(0, 'jp_taisho', { x: 65, z: 65 }, 0));
  const a = army(w, 0, squads);
  const target = city(w, 1, 'York', 240, 240, true);
  const camera = new OrthographicCamera(-150, 150, 150, -150, 0.1, 1000);
  camera.position.set(150, 400, 150);
  camera.lookAt(150, 0, 150);
  camera.updateMatrixWorld(true);
  const root = new FakeEl('div');
  const notices: string[] = [];
  const feedback = new CommandFeedback(asHtml(root), w, { camera } as unknown as RTSCamera, 0, text => notices.push(text));
  return { w, a, target, camera, root, notices, feedback };
}

describe('accepted army command feedback', () => {
  it('waits for simulation acceptance, then names the city and marks the actual click; marker expires', () => {
    const { w, a, target, camera, root, notices, feedback } = fixture();
    const selection = new Selection();
    const commands: Command[] = [];
    const tool = new ToolMode({ world: w, player: 0, camera: { camera, yaw: 0 } as unknown as RTSCamera,
      selection, overlay: asHtml(root), issue: c => commands.push(c), squadAt: () => null,
      buildingAt: () => w.getBuilding(target.townHall)!, attackMoveAt() {},
      armyIssued: (id, order, point) => feedback.expect(id, order, point),
    });
    selection.ui.setTool({ kind: 'army', army: a.id, order: 'siege', push: false });
    const click = { x: 234, z: 230 };
    tool.press(click);
    tool.release(300, 250, click);
    expect(commands).toHaveLength(1);
    expect(notices).toHaveLength(0);
    expect(root.find('rw-command-feedback')).toHaveLength(0);
    expect(selection.ui.tool).toBeNull();
    applyArmyCommand(w, commands[0]!);
    w.events.forEachSince(0, e => feedback.handle(e));
    feedback.update(0.1);
    expect(notices).toEqual(['1st Army · Siege started · York']);
    const marker = root.find('rw-command-feedback')[0]!;
    expect(marker.textContent).toContain('Siege started');
    expect(marker.find('rw-command-feedback-target')[0]!.textContent).toBe('York');
    expect(marker.find('rw-command-feedback-icon')[0]!.innerHTML).toContain('alerts/attack');
    const proj = new ScreenProjector();
    proj.begin(camera, 800, 600);
    proj.project(click.x, w.surfaceY(click.x, click.z), click.z);
    expect(marker.style.left).toBe(`${Math.round(proj.sx)}px`);
    expect(marker.style.top).toBe(`${Math.round(proj.sy)}px`);
    feedback.update(3);
    expect(root.find('rw-command-feedback')).toHaveLength(0);
  });

  it('keeps rejected target tools active, explains the reason, and emits no success event or sound', () => {
    const { w, a, target, camera, root, notices, feedback } = fixture(false);
    const selection = new Selection();
    const refusals: string[] = [];
    const commands: Command[] = [];
    selection.ui.onToast(text => refusals.push(text));
    const tool = new ToolMode({ world: w, player: 0, camera: { camera, yaw: 0 } as unknown as RTSCamera,
      selection, overlay: asHtml(root), issue: c => commands.push(c), squadAt: () => null,
      buildingAt: () => null, attackMoveAt() {},
    });
    selection.ui.setTool({ kind: 'army', army: a.id, order: 'conquer', push: false });
    tool.pickPoint(target.x, target.z, 0);
    expect(refusals).toEqual(['Needs a general']);
    expect(commands).toHaveLength(0);
    expect(selection.ui.tool).not.toBeNull();
    // A command that becomes invalid after input validation is also refused by the sim.
    applyArmyCommand(w, { kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: target.id } });
    const events: SimEvent[] = [];
    w.events.forEachSince(0, e => { events.push(e); feedback.handle(e); });
    feedback.update(0);
    expect(events.some(e => e.kind === 'refused')).toBe(true);
    expect(events.some(e => e.kind === 'armyOrdered')).toBe(false);
    expect(events.every(e => armyCue(e, 0) === null)).toBe(true);
    expect(notices).toHaveLength(0);
    expect(root.find('rw-command-feedback')).toHaveLength(0);
  });

  it('uses immutable accepted snapshots and ignores automatic state transitions and opposing armies', () => {
    const { w, a, target, notices, feedback } = fixture();
    const order: ArmyOrder = { kind: 'chainConquest', cities: [target.id] };
    applyArmyCommand(w, { kind: 'armyOrder', player: 0, army: a.id, order });
    order.cities[0] = 999;
    setOrder(w, a, { kind: 'none' });
    w.events.forEachSince(0, e => feedback.handle(e));
    feedback.handle({ kind: 'armyOrdered', army: 99, owner: 1, order: 'siege', command: { kind: 'siege', city: target.id }, seq: 99, tick: 0 });
    feedback.update(0);
    expect(notices).toEqual(['1st Army · Conquest route started · York']);
  });

  it('merges Send All confirmation, deduplicates one army, and plays one existing UI sound', () => {
    const { w, a, target, notices, feedback } = fixture();
    const b = army(w, 0, [w.spawnSquad(0, 'jp_taisho', { x: 70, z: 70 }, 0)], '2nd Army');
    const sounds: number[] = [];
    const audio = new CampaignAudio(w, 0, new FogFilter(w, 0), { at() {}, beat() {}, ui: sound => sounds.push(sound) });
    const e = (id: number): Extract<SimEvent, { kind: 'armyOrdered' }> => ({ kind: 'armyOrdered', army: id, owner: 0, order: 'siege', command: { kind: 'siege', city: target.id }, seq: id + 1, tick: 0 });
    for (const event of [e(a.id), e(a.id), e(b.id)]) { feedback.handle(event); audio.handle(event); }
    feedback.update(0);
    audio.watch(0, 0, 0, 0, 0);
    audio.watch(0, 0, 0, 0, 0);
    expect(notices).toEqual(['2 armies · Siege started · York']);
    expect(sounds).toEqual([SOUND_INDEX.clang]);
    const automatic = { ...e(a.id), command: undefined };
    expect(armyCue(automatic, 0)).toBeNull();
    expect(armyCue({ ...e(a.id), owner: 1 }, 0)).toBeNull();
    feedback.dispose();
  });

  it('announces just the last order per army on resume, at the last matching click', () => {
    const { w, a, target, camera, root, notices, feedback } = fixture();
    const sounds: number[] = [];
    const audio = new CampaignAudio(w, 0, new FogFilter(w, 0), { at() {}, beat() {}, ui: sound => sounds.push(sound) });
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 60, z: 60, r: 30 } });
    for (const [kind, x] of [['conquer', 245], ['siege', 242], ['siege', 236]] as const) {
      const order: ArmyOrder = { kind, city: target.id };
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order });
      feedback.expect(a.id, order, { x, z: 240 });
    }
    feedback.update(30);
    expect(notices).toHaveLength(0);
    w.step();
    w.events.forEachSince(0, e => { feedback.handle(e); audio.handle(e); });
    feedback.update(0.05);
    audio.watch(0, 0.05, 0, 0, 0);
    expect(sounds).toEqual([SOUND_INDEX.clang]);
    expect(notices).toEqual(['1st Army · Siege started · York']);
    const proj = new ScreenProjector();
    proj.begin(camera, 800, 600);
    proj.project(236, 0, 240);
    expect(root.find('rw-command-feedback').map(m => m.style.left)).toEqual([`${Math.round(proj.sx)}px`]);
  });

  it('never reuses the click of a refused command for a later order', () => {
    const { w, a, target, camera, root, notices, feedback } = fixture();
    const order: ArmyOrder = { kind: 'siege', city: target.id };
    const cmd = { kind: 'armyOrder', player: 0, army: a.id, order } as const;
    feedback.expect(a.id, order, { x: 260, z: 240 });
    w.issue(cmd);
    target.ruined = true;
    w.step();
    const seq = w.events.lastSeq;
    w.events.forEachSince(0, e => feedback.handle(e));
    feedback.update(0.05);
    expect(notices).toHaveLength(0);
    target.ruined = false;
    w.issue(cmd);
    w.step();
    w.events.forEachSince(seq, e => feedback.handle(e));
    feedback.update(0.05);
    const proj = new ScreenProjector();
    proj.begin(camera, 800, 600);
    proj.project(target.x, 0, target.z);
    expect(root.find('rw-command-feedback').map(m => m.style.left)).toEqual([`${Math.round(proj.sx)}px`]);
  });

  it.each([
    ['chainConquest', 'York'],
    ['raid', 'Salt Marsh'],
    ['captureObjective', 'Signal Tower'],
  ] as const)('marks the selected point for %s even when the sim targets a whole site', (kind, label) => {
    const { w, a, camera, root, feedback } = fixture();
    objective(w, 'signalTower', 240, 240);
    const selection = new Selection();
    const tool = new ToolMode({ world: w, player: 0, camera: { camera, yaw: 0 } as unknown as RTSCamera,
      selection, overlay: asHtml(root), issue: c => w.issue(c), squadAt: () => null, buildingAt: () => null, attackMoveAt() {},
      armyIssued: (id, order, point) => feedback.expect(id, order, point),
    });
    selection.ui.setTool({ kind: 'army', army: a.id, order: kind, push: false });
    tool.pickPoint(232, 240, 0);
    if (kind === 'chainConquest') tool.finish();
    w.step();
    w.events.forEachSince(0, e => feedback.handle(e));
    feedback.update(0.05);
    const marker = root.find('rw-command-feedback')[0]!;
    expect(marker.find('rw-command-feedback-target')[0]!.textContent).toBe(label);
    const proj = new ScreenProjector();
    proj.begin(camera, 800, 600);
    proj.project(232, 0, 240);
    expect(marker.style.left).toBe(`${Math.round(proj.sx)}px`);
  });
});
