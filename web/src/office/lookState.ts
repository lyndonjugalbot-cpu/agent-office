export type LookKind = 'tower' | 'windows' | 'base' | 'props' | 'lamps' | 'trees' | 'cars';
export type Settle = 'loading' | 'loaded' | 'failed';
/** `shown` and `trims` hold each storey's drawn alpha and trim glow (1 at rest, HOVER_TRIM while hovered), as the tower last drew them. */
export interface LookState { settled: Record<LookKind, Settle>; bloom: boolean; storeys: number; trims: number[]; shown: number[] }

export const newLookState = (): LookState => ({
  settled: {
    tower: 'loading', windows: 'loading', base: 'loading', props: 'loading', lamps: 'loading', trees: 'loading', cars: 'loading',
  },
  bloom: true, storeys: 0, trims: [], shown: [],
});

export interface LookReading {
  loaded: boolean; fallback: boolean; bloom: boolean; storeys: number; trims: number[]; shown: number[];
  settled: Record<LookKind, Settle>;
}

/** `loaded`: nothing is still loading. `fallback`: some asset kind failed and today's look stands in. */
export function lookReading(s: LookState): LookReading {
  const v = Object.values(s.settled);
  return {
    loaded: !v.includes('loading'), fallback: v.includes('failed'), bloom: s.bloom, storeys: s.storeys, trims: s.trims,
    shown: s.shown, settled: { ...s.settled },
  };
}
