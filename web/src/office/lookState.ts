export type LookKind = 'tower' | 'windows' | 'base' | 'props';
export type Settle = 'loading' | 'loaded' | 'failed';
export interface LookState { settled: Record<LookKind, Settle>; bloom: boolean; storeys: number; bands: number[] }

export const newLookState = (): LookState => ({
  settled: { tower: 'loading', windows: 'loading', base: 'loading', props: 'loading' },
  bloom: true, storeys: 0, bands: [],
});

/** `loaded`: nothing is still loading. `fallback`: some asset kind failed and today's look stands in. */
export function lookReading(s: LookState): { loaded: boolean; fallback: boolean; bloom: boolean; storeys: number; bands: number[] } {
  const v = Object.values(s.settled);
  return { loaded: !v.includes('loading'), fallback: v.includes('failed'), bloom: s.bloom, storeys: s.storeys, bands: s.bands };
}
