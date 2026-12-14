// Nation identity data (GDD section 5). Colours are hex numbers (0xRRGGBB).

export type NationId = 'japan' | 'egypt' | 'england' | 'rome';

export interface NationDef {
  id: NationId;
  name: string;
  /** Main nation colour (GDD section 3, unit look). */
  primary: number;
  /** Second nation colour. */
  secondary: number;
  /** Trim and detail colour. */
  accent: number;
}

export const NATIONS: Record<NationId, NationDef> = {
  japan: { id: 'japan', name: 'Japan', primary: 0xb3261e, secondary: 0x1d1d1f, accent: 0xe8d9b0 },
  egypt: { id: 'egypt', name: 'Egypt', primary: 0xd4a017, secondary: 0x1f4e9c, accent: 0xf2ead3 },
  england: { id: 'england', name: 'England', primary: 0xc8102e, secondary: 0x1b2a49, accent: 0xe9e4d4 },
  // Play-test round 8: deep imperial red with gold and bone trim, darker and browner than England's red.
  rome: { id: 'rome', name: 'Rome', primary: 0x7d1a1a, secondary: 0xc9a227, accent: 0xe8dcc0 },
};
