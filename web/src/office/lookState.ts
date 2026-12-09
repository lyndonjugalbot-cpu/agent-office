export type LookKind = 'tower' | 'windows' | 'base' | 'props' | 'lamps' | 'trees' | 'cars';
export type Settle = 'loading' | 'loaded' | 'failed';
/** `shown` and `bands` hold each storey's drawn alpha and band glow, as the tower last drew them. */
export interface LookState { settled: Record<LookKind, Settle>; bloom: boolean; storeys: number; bands: number[]; shown: number[] }

export const newLookState = (): LookState => ({
  settled: {
    tower: 'loading', windows: 'loading', base: 'loading', props: 'loading', lamps: 'loading', trees: 'loading', cars: 'loading',
  },
  bloom: true, storeys: 0, bands: [], shown: [],
});

export interface LookReading {
  loaded: boolean; fallback: boolean; bloom: boolean; storeys: number; bands: number[]; shown: number[];
  settled: Record<LookKind, Settle>;
}

/** `loaded`: nothing is still loading. `fallback`: some asset kind failed and today's look stands in. */
export function lookReading(s: LookState): LookReading {
  const v = Object.values(s.settled);
  return {
    loaded: !v.includes('loading'), fallback: v.includes('failed'), bloom: s.bloom, storeys: s.storeys, bands: s.bands,
    shown: s.shown, settled: { ...s.settled },
  };
}
