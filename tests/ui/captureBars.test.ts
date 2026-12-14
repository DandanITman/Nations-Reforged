import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ScreenProjector } from '../../src/input/ScreenProjector';
import { World } from '../../src/sim/World';
import {
  BAR_FADE_FROM,
  BAR_FADE_TO,
  BAR_LIFT,
  BAR_MARGIN,
  barScreenPos,
  captureBarOpacity,
} from '../../src/ui/CaptureBars';
import { outcomeOf, statsLine } from '../../src/ui/outcomeText';
import { flatMap, PLAYERS } from '../sim/helpers';

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1600 / 900, 1, 2000);
  cam.position.set(100, 90, 170);
  cam.lookAt(100, 5 + BAR_LIFT, 100);
  cam.updateMatrixWorld();
  return cam;
}

describe('capture bar projection', () => {
  it('floats the bar over the Town Hall in screen pixels', () => {
    const proj = new ScreenProjector();
    proj.begin(camera(), 1600, 900);
    const out = { x: 0, y: 0 };
    expect(barScreenPos(proj, 100, 5, 100, out)).toBe(true);
    // The camera looks straight at the bar point: the screen centre.
    expect(out.x).toBeCloseTo(800, 3);
    expect(out.y).toBeCloseTo(450, 3);
    // A hall to the east shows right of centre; one further away shows higher up.
    barScreenPos(proj, 130, 5, 100, out);
    expect(out.x).toBeGreaterThan(800);
    barScreenPos(proj, 100, 5, 40, out);
    expect(out.y).toBeLessThan(450);
  });

  it('hides bars behind the camera or well off screen, keeps those just past the edge', () => {
    const proj = new ScreenProjector();
    proj.begin(camera(), 1600, 900);
    const out = { x: -1, y: -1 };
    expect(barScreenPos(proj, 100, 5, 260, out)).toBe(false);
    expect(barScreenPos(proj, -900, 5, 100, out)).toBe(false);
    expect(out.x).toBe(-1);
    // Find a point just past the left edge (within the margin) by stepping west.
    let x = 100;
    while (barScreenPos(proj, x, 5, 100, out) && out.x >= 0) x -= 0.5;
    expect(barScreenPos(proj, x, 5, 100, out)).toBe(true);
    expect(out.x).toBeLessThan(0);
    expect(out.x).toBeGreaterThan(-BAR_MARGIN);
  });

  it('fades out with strategic zoom', () => {
    expect(captureBarOpacity(0)).toBe(1);
    expect(captureBarOpacity(BAR_FADE_FROM)).toBe(1);
    expect(captureBarOpacity((BAR_FADE_FROM + BAR_FADE_TO) / 2)).toBeCloseTo(0.5);
    expect(captureBarOpacity(BAR_FADE_TO)).toBe(0);
    expect(captureBarOpacity(1)).toBe(0);
  });
});

describe('victory and defeat', () => {
  it('stays quiet while the match goes on, then says who won with the time and stats', () => {
    const w = new World(flatMap(100), { players: PLAYERS, seed: 2 });
    expect(outcomeOf(w, 0, 0)).toBeNull();
    const ps = w.player(0);
    ps.stats.kills = 340;
    ps.stats.lost = 210;
    ps.stats.trained = 28;
    ps.stats.buildings = 1;
    ps.stats.gathered.food = 12000;
    ps.stats.gathered.timber = 6250;
    expect(statsLine(ps.stats)).toBe('340 kills, 210 lost, 28 squads trained, 1 building, 18.2k gathered');
    w.outcome = { winner: 0, time: 1421 };
    const win = outcomeOf(w, 0, 0)!;
    expect(win.kind).toBe('victory');
    expect(win.title).toBe('Victory');
    expect(win.time).toBe('Match time 23:41');
    expect(win.sub).toBe('Every enemy capital has fallen.');
    const loss = outcomeOf(w, 1, 0)!;
    expect(loss.kind).toBe('defeat');
    expect(loss.sub).toBe('A has won the match.');
  });

  it('shows a defeat as soon as the human is out, timed when it happened', () => {
    const w = new World(flatMap(100), { players: PLAYERS, seed: 2 });
    w.player(0).defeated = true;
    const v = outcomeOf(w, 0, 754)!;
    expect(v.kind).toBe('defeat');
    expect(v.sub).toBe('Your capital has fallen.');
    expect(v.time).toBe('Match time 12:34');
  });
});
