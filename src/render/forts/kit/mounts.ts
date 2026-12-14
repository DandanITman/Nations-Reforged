// The walk can be narrower than the model. Give the emplacement a planked platform
// that follows the wall, independent of which way its occupant is facing.
import { Mesher } from '../../buildings/kit/Mesher';
import { styleOf, tone } from '../../buildings/kit/style';

export function wallPlatform() {
  const m = new Mesher(733);
  const wood = styleOf('england', 2).fresh;
  m.set(tone(wood, 0.72));
  for (const x of [-1.28, 1.28]) {
    m.block(x, -0.42, 0, 0.23, 0.3, 3.36, true);
    for (const sign of [-1, 1]) m.beam([x, -1.26, 0], [x, -0.33, sign * 1.45], 0.19);
  }
  m.set(wood);
  for (let i = -4; i <= 4; i++) m.block(0, -0.14, i * 0.37, 3.5, 0.14, 0.35, true);
  return m.buildArchitecture().geometry;
}
