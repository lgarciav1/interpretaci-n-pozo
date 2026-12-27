import csvText from '../../datos/pozo_tp_perfiles.csv?raw';
import { describe, expect, it } from 'vitest';
import { buildField, heatAt, percentile, riseAt, rowAt, rowGeometry, smooth, taper } from '../../src/app/home/heroField';
import { HERO_GAMMA, heroGammaValues } from '../../src/app/home/heroGamma';

describe('Inicio: GR incrustado del pozo del TP', () => {
  const lines = (csvText as string).trim().split(/\r?\n/);
  const head = lines[0]!.split(',');
  const rows = lines.slice(1).map((l: string) => l.split(','));
  const gr = rows.map((r: string[]) => Number(r[head.indexOf('GR')]));

  it('coincide con el CSV (mismas muestras, error de cuantización ≤ medio paso)', () => {
    const v = heroGammaValues();
    expect(v.length).toBe(rows.length);
    expect(HERO_GAMMA.top).toBeCloseTo(Number(rows[0]![0]), 3);
    expect(HERO_GAMMA.base).toBeCloseTo(Number(rows[rows.length - 1]![0]), 3);
    const halfStep = (HERO_GAMMA.max - HERO_GAMMA.min) / 254 / 2 + 1e-9;
    let worst = 0;
    gr.forEach((g: number, i: number) => (worst = Math.max(worst, Math.abs(v[i]! - Math.min(HERO_GAMMA.max, Math.max(HERO_GAMMA.min, g))))));
    expect(worst).toBeLessThanOrEqual(halfStep);
  });
});

describe('Inicio: modelo del paisaje', () => {
  it('percentil con huecos', () => {
    expect(percentile([3, NaN, 1, 2], 0.5)).toBe(2);
    expect(percentile([NaN], 0.5)).toBeNaN();
  });

  it('tramos consecutivos, normalizados 0–1, con GR medio y profundidades', () => {
    const values = Float64Array.from({ length: 1000 }, (_, i) => i);
    const f = buildField(values, 1000, 1999, 10, 20);
    expect(f.rows).toHaveLength(10);
    expect(f.top[0]).toBeCloseTo(1000);
    expect(f.base[9]).toBeCloseTo(1999);
    expect(f.mean[0]).toBeCloseTo(49.5);
    for (const r of f.rows) for (const x of r) expect(x).toBeGreaterThanOrEqual(0), expect(x).toBeLessThanOrEqual(1);
    // creciente: el primer tramo queda abajo del último
    expect(f.rows[0]![10]!).toBeLessThan(f.rows[9]![10]!);
  });

  it('interpola columnas sin dato y deja plano un tramo vacío', () => {
    const values = Float64Array.from({ length: 200 }, (_, i) => (i >= 100 ? NaN : i % 2 ? 10 : 0));
    const f = buildField(values, 0, 199, 2, 10);
    expect(Number.isNaN(f.mean[1]!)).toBe(true);
    expect([...f.rows[1]!].every((x) => x === 0)).toBe(true);
    expect([...f.rows[0]!].every(Number.isFinite)).toBe(true);
  });

  it('suavizado 1-2-1 conserva una constante', () => {
    expect([...smooth(Float32Array.from([0.5, 0.5, 0.5]))]).toEqual([0.5, 0.5, 0.5]);
  });

  it('geometría: de atrás hacia adelante baja hacia el pie y crece', () => {
    const frame = { width: 1920, height: 1080, horizon: 600 };
    const a = rowGeometry(0, 50, frame);
    const b = rowGeometry(49, 50, frame);
    expect(a.y).toBeGreaterThanOrEqual(frame.horizon);
    expect(b.y).toBeGreaterThan(a.y);
    expect(b.amp).toBeGreaterThan(a.amp);
    expect(rowAt(b.y, 50, frame)).toBe(49);
    expect(rowAt(100, 50, frame)).toBeNull();
  });

  it('atenuación y entrada', () => {
    expect(taper(0)).toBe(0);
    expect(taper(0.5)).toBeCloseTo(1);
    expect(riseAt(1, 0)).toBe(0);
    expect(riseAt(0.2, 10_000)).toBe(1);
    expect(riseAt(1, 450)).toBeGreaterThan(riseAt(0.1, 450));
  });

  it('gradiente térmico en los extremos', () => {
    const stops = ['#000000', '#404040', '#808080', '#ffffff'];
    expect(heatAt(stops, 0)).toBe('rgb(0,0,0)');
    expect(heatAt(stops, 1)).toBe('rgb(255,255,255)');
  });
});
