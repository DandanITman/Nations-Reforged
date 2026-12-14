// Trade roads (docs/TECH.md 33, trade roads; GDD 6.4): caravans wear a dirt road along their route, like Rise of
// Nations. The first caravan lays a trail behind it as it goes, a full road after ROAD.fullTrips completed trips.
// The sim numbers (trips, fade) and the look (widths, colours) live here together.

export const ROAD = {
  /** Completed trips (one leg, end to end) until a route's road is full. */
  fullTrips: 6,
  /** Seconds a removed route's road takes to fade out. */
  fadeS: 120,

  // ---- Look (render) ----
  /** Road width in meters: a fresh trail and a full road. */
  trailWidth: 2.6,
  fullWidth: 4.4,
  /** Opacity of the road's middle: a fresh trail and a full road. */
  trailAlpha: 0.72,
  fullAlpha: 0.97,
  /** Wheel ruts show from this wear (0..1), darkest on a full road. */
  rutFrom: 0.5,
  /** Height above the ground (m), and the longest draped segment (m). */
  lift: 0.06,
  maxSeg: 2.5,
  /** Packed dirt and the darker ruts (sRGB hex, flat low poly palette). */
  color: 0xb39a72,
  rut: 0x7a6246,
  /** In full strategic zoom the road widens by this factor and lifts this much (m), so it reads as a line. */
  strategicWiden: 2.4,
  strategicLift: 1.2,
  /** Minimap road line: colour and width in CSS pixels at full wear. */
  minimapColor: 'rgba(214, 186, 140, 0.9)',
  minimapWidth: 1.3,
} as const;
