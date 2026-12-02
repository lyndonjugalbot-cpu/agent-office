import { afterEach, describe, expect, it, vi } from 'vitest';
import { geometries, materials, retainAssets } from '../src/office3d/assets';

describe('retainAssets', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a StrictMode-style release and re-hold does not dispose', () => {
    vi.useFakeTimers();
    const dispose = vi.spyOn(geometries.box, 'dispose');
    const release = retainAssets();
    release();
    const again = retainAssets();
    vi.runAllTimers();
    expect(dispose).not.toHaveBeenCalled();
    again();
    vi.runAllTimers();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('disposes geometries and materials once the last holder lets go, and a release counts once', () => {
    vi.useFakeTimers();
    const geometry = vi.spyOn(geometries.body, 'dispose');
    const material = vi.spyOn(materials.desk, 'dispose');
    const a = retainAssets();
    const b = retainAssets();
    a();
    a();
    vi.runAllTimers();
    expect(geometry).not.toHaveBeenCalled();
    b();
    vi.runAllTimers();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
  });
});
