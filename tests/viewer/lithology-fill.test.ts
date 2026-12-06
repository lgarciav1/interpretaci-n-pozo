import { describe, expect, it } from 'vitest';
import { emptyParamState } from '../../src/core/params';
import { grSandLimit } from '../../src/plots/params';
import { grLithologyDiff } from '../../src/viewer/lithologyFill';

describe('relleno de GR por el corte', () => {
  it('con los valores de fábrica, bajo 66 es arena y por encima es arcilla', () => {
    const out = new Float64Array(3);
    grLithologyDiff(Float64Array.from([30, 66, 120]), Float64Array.from([1000, 1001, 1002]), [], emptyParamState(), out);
    const limit = grSandLimit(30, 120, 0.4);
    expect(limit).toBeCloseTo(66, 9);
    expect(out[0]).toBeLessThan(0);
    expect(out[1]).toBeCloseTo(0, 9);
    expect(out[2]).toBeGreaterThan(0);
  });

  it('usa el GR limpio y el de arcilla de la zona, no los globales', () => {
    const params = emptyParamState();
    params.global.grClean = 20;
    params.global.grShale = 100;
    params.zones.z = { grClean: 40, grShale: 140 };
    const out = new Float64Array(2);
    const zones = [{ id: 'z', name: 'Z', top: 10, base: 20, color: '#000' }];
    grLithologyDiff(Float64Array.from([50, 50]), Float64Array.from([15, 25]), zones, params, out);
    // En la zona el corte es 40 + 0,4·(140−40) = 80 → 50 queda limpio. Fuera, 20 + 0,4·80 = 52 → 50 queda limpio por poco.
    expect(out[0]).toBeCloseTo(50 - 80, 9);
    expect(out[1]).toBeCloseTo(50 - 52, 9);
  });
});
