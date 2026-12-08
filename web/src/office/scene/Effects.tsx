/**
 * The dusk glow: bloom on the emissive parts. A governor watches the frame rate and drops the effect for good if it
 * stays low; if postprocessing fails to load or draw, a boundary drops it too. Either way `lookRef.bloom` goes false.
 */
import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useCallback, useRef, useState, type JSX } from 'react';
import { BLOOM, newGovernor, tickGovernor } from '../bloom';
import type { LookState } from '../lookState';
import { Kind, type Outcome } from './Kind';

/** Ticks the governor each frame; it holds its state in a ref and re-renders only once, when bloom goes off. */
function Governed({ lookRef, movingRef, onOff }: {
  lookRef: { current: LookState };
  movingRef: { current: boolean };
  onOff: () => void;
}): JSX.Element {
  const governor = useRef(newGovernor());
  useFrame((_, delta) => {
    if (!governor.current.on) return;
    governor.current = tickGovernor(governor.current, performance.now(), delta * 1000, movingRef.current);
    if (!governor.current.on) onOff();
  });
  return (
    // No MSAA on the composer's target (its default is 8 samples): at half resolution the glow needs none, and it
    // made the first frame inside a floor stall much longer.
    <EffectComposer multisampling={0}>
      <Bloom luminanceThreshold={BLOOM.threshold} intensity={BLOOM.intensity} mipmapBlur resolutionScale={0.5} />
    </EffectComposer>
  );
}

export function Effects({ lookRef, movingRef }: {
  lookRef: { current: LookState };
  movingRef: { current: boolean };
}): JSX.Element | null {
  const [on, setOn] = useState(true);
  const off = useCallback(() => { lookRef.current.bloom = false; setOn(false); }, [lookRef]);
  const settle = useCallback((o: Outcome) => { if (o === 'failed') off(); }, [off]);
  if (!on) return null;
  return (
    <Kind name="bloom" warning="Bloom failed to load and is left out:" onSettle={settle}>
      <Governed lookRef={lookRef} movingRef={movingRef} onOff={off} />
    </Kind>
  );
}
