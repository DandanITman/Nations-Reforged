// The sim starts structure shots at the centre of a building. The rig on its
// deck can stand higher or lower. Keep the visual offset with this flight only.
import type { Projectile } from '../../sim/types';

export const mountShots = new WeakMap<Projectile, { x: number; z: number; dx: number; dy: number; dz: number }>();
