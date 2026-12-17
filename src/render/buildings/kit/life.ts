// Animated details are part of the ordinary instanced building mesh. Their
// vertex weights are shared by the colour and shadow shaders (material.ts).
import { lin } from '../../world/palette';
import { Layer, type Mesher, type P3 } from './Mesher';

const hem = lin(0xffc34a), fire = lin(0xff5914), heart = lin(0xffdc67);

/** A doubled, gold-edged cloth fixed to the mast along its entire leading edge. */
export function flutter(m: Mesher, x: number, y: number, z: number, width: number, height: number, dir = 1): void {
  const layer = m.layer, sway = m.sway;
  const [nx, nz] = m.axisZ();
  const sign = Math.abs(nz) >= Math.abs(nx) ? 1 : -1;
  const amplitude = Math.min(1, width * .58);
  m.push().move(x, y, z);
  m.layer = Layer.Prop;
  m.sway = u => sign * Math.min(1, Math.abs(u) / width) * amplitude;
  function pt(t: number, drop: number): P3 {
    return [dir * t * width, -height * (drop + .095 * t), Math.sin(t * 5) * width * .045];
  }
  // Both colours meet along the same vertices so there is no clipping in gusts.
  const edge = (t: number) => t < 1 ? .87 : .7;
  for (let i = 0; i < 5; i++) {
    const a = i / 5, b = (i + 1) / 5;
    m.player().panel(pt(a, 0), pt(b, 0), pt(b, edge(b)), pt(a, edge(a)), [0, 0, 1]);
    m.set(hem).panel(pt(a, edge(a)), pt(b, edge(b)), pt(b, edge(b) + .13), pt(a, edge(a) + .13), [0, 0, 1]);
  }
  m.pop();
  m.sway = sway;
  m.layer = layer;
}

/** Faceted brazier tongues with fixed bases. Only the tips dance. */
export function flame(m: Mesher, x: number, y: number, z: number, size: number): void {
  const layer = m.layer, sway = m.sway;
  m.layer = Layer.Flame;
  m.push().move(x, y, z);
  m.sway = (_x, h) => Math.min(1, h * h / size);
  m.set(fire).cyl(0, 0, 0, size * .29, size * .21, size * .29, 7, false);
  m.cyl(0, 0, size * .29, size, size * .29, 0, 7, false);
  for (let i = 0; i < 3; i++) {
    m.turn(Math.PI * 2 / 3);
    m.set(heart).cyl(.18 * size, 0, 0, size * (.46 + i * .087), size * .18, 0, 5, false);
  }
  m.pop();
  m.sway = sway;
  m.layer = layer;
}

/** Hoops around a vertical spindle on the building centreline. The third
 * bInfo channel stores the local distance from the spindle in Z. */
export function turnHoops(m: Mesher, z: number, draw: () => void): void {
  const layer = m.layer, sway = m.sway;
  m.layer = Layer.Rotor;
  m.sway = (_x, _y, pz) => pz - z;
  draw();
  m.sway = sway;
  m.layer = layer;
}
