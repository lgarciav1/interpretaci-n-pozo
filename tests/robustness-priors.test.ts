/**
 * Incertidumbres por parámetro de «¿Qué tendría que pasar?» (src/petro/robustnessPriors.ts):
 * integridad de la tabla y existencia de cada clave en el registro de módulos.
 */
import { describe, expect, it } from 'vitest';
import { paramStorageKey } from '../src/core/params';
import { registry } from '../src/modules';
import { PARAM_PRIORS, orderViolations, priorFor } from '../src/petro/robustnessPriors';

/** clave de almacenamiento → especificación numérica (la primera que aparece, con su rango de módulo). */
function registeredNumericParams() {
  const map = new Map<string, { moduleId: string; min: number; max: number; default: number; unit?: string }>();
  for (const m of registry.modules) {
    for (const [k, spec] of Object.entries(m.params)) {
      if (spec.type !== 'number') continue;
      const key = paramStorageKey(m.id, k, spec);
      if (!map.has(key)) map.set(key, { moduleId: m.id, min: spec.min, max: spec.max, default: spec.default, unit: spec.unit });
    }
  }
  return map;
}

describe('tabla de incertidumbres', () => {
  const registered = registeredNumericParams();
  const entries = Object.entries(PARAM_PRIORS);

  it('no está vacía y cubre Vsh, porosidad, Rw, Sw y cutoffs', () => {
    expect(entries.length).toBeGreaterThanOrEqual(12);
    for (const k of ['grClean', 'grShale', 'm', 'n', 'rsh', 'vshCutoff', 'phiCutoff', 'swCutoff', 'rw-manual.rwRef', 'phi-density.rhoMa', 'phi-density.rhoFl']) {
      expect(PARAM_PRIORS[k], k).toBeDefined();
    }
  });

  it('a no está (colineal con m: F = a/φ^m) y su decisión está explicada en la nota de m', () => {
    expect(PARAM_PRIORS.a).toBeUndefined();
    expect(priorFor('a', 1)).toBeNull();
    expect(PARAM_PRIORS.m!.note).toMatch(/colineales/);
  });

  it('cada nota declara su criterio ([Rango publicado] o [Criterio de práctica]) y los de rango son σ = rango/4', () => {
    for (const [key, p] of entries) expect(p.note, key).toMatch(/^\[(Rango publicado|Criterio de práctica)\]/);
    // rango completo ≈ ±2σ → σ = rango/4
    expect(PARAM_PRIORS.m!.sigma).toBeCloseTo((2.2 - 1.8) / 4, 12);
    expect(PARAM_PRIORS.dtMa!.sigma).toBeCloseTo((55.5 - 51.0) / 4, 1);
    expect(PARAM_PRIORS['phi-sonic-wyllie.dtFl']!.sigma).toBeCloseTo((189 - 185) / 4, 12);
    expect(PARAM_PRIORS['phi-density.rhoMa']!.sigma).toBeCloseTo((2.71 - 2.63) / 4, 12);
  });

  it('permCutoff: la alternativa gas/petróleo (0,1 mD frente a 1 mD) queda a ≈ 1 σ', () => {
    const p = priorFor('permCutoff', 1)!;
    expect((1 - 0.1) / p.sigma).toBeCloseTo(1, 1);
  });

  it('todas las entradas son finitas, con min < max, σ > 0 y texto', () => {
    for (const [key, p] of entries) {
      expect(['abs', 'rel']).toContain(p.kind);
      expect(Number.isFinite(p.sigma), key).toBe(true);
      expect(p.sigma, key).toBeGreaterThan(0);
      expect(Number.isFinite(p.min) && Number.isFinite(p.max), key).toBe(true);
      expect(p.min, key).toBeLessThan(p.max);
      expect(p.label.trim(), key).not.toBe('');
      expect(p.note.trim().length, key).toBeGreaterThan(40);
      if (p.kind === 'rel') expect(p.sigma, key).toBeLessThan(1); // fracción del valor base
    }
  });

  it('cada clave es un parámetro numérico real de algún módulo del registro', () => {
    for (const [key] of entries) expect(registered.has(key), `${key} no existe en el registro de módulos`).toBe(true);
  });

  it('el valor por defecto del parámetro cae dentro de las cotas físicas y σ es razonable frente al rango del slider', () => {
    for (const [key, p] of entries) {
      const r = registered.get(key)!;
      expect(r.default, key).toBeGreaterThanOrEqual(p.min);
      expect(r.default, key).toBeLessThanOrEqual(p.max);
      // las cotas físicas no se salen del rango que el módulo acepta
      expect(p.min, key).toBeGreaterThanOrEqual(r.min - 1e-12);
      expect(p.max, key).toBeLessThanOrEqual(r.max + 1e-12);
      // σ razonable: bastante menor que el recorrido del slider (si no, el «1 σ» no tiene sentido)
      const sigmaAtDefault = priorFor(key, r.default)!.sigma;
      expect(sigmaAtDefault, key).toBeLessThan((r.max - r.min) / 4);
    }
  });
});

describe('priorFor', () => {
  it('abs: σ no depende de la base', () => {
    expect(priorFor('m', 2)).toEqual({ sigma: 0.1, min: 1, max: 3.5 });
    expect(priorFor('m', 1.8)!.sigma).toBe(0.1);
    expect(priorFor('vshCutoff', 0.4)).toEqual({ sigma: 0.05, min: 0, max: 1 });
  });

  it('rel: σ escala con el valor base', () => {
    const a = priorFor('rw-manual.rwRef', 0.05)!;
    const b = priorFor('rw-manual.rwRef', 0.5)!;
    expect(a.sigma).toBeCloseTo(0.2 * 0.05, 12);
    expect(b.sigma).toBeCloseTo(0.2 * 0.5, 12);
    expect(b.sigma / a.sigma).toBeCloseTo(10, 9);
    expect(a.min).toBe(0.005);
    expect(a.max).toBe(5);
    expect(priorFor('rsh', 2)!.sigma).toBeCloseTo(0.5, 12);
    expect(priorFor('rsh', -2)!.sigma).toBeCloseTo(0.5, 12); // |base|
  });

  it('devuelve null para claves sin prior y para bases inválidas', () => {
    expect(priorFor('no-existe', 1)).toBeNull();
    expect(priorFor('toString', 1)).toBeNull(); // sin heredar de Object.prototype
    expect(priorFor('m', Number.NaN)).toBeNull();
    expect(priorFor('rw-manual.rwRef', 0)).toBeNull(); // σ relativo sin base: no hay σ
    expect(priorFor('rw-manual.rwRef', Infinity)).toBeNull();
  });
});

describe('restricción grClean < grShale', () => {
  it('detecta el cruce y no se alcanza dentro de 4 σ con las bases por defecto', () => {
    expect(orderViolations({ grClean: 30, grShale: 120 })).toEqual([]);
    expect(orderViolations({ grClean: 130, grShale: 120 })).toHaveLength(1);
    expect(orderViolations({ grClean: 120, grShale: 120 })).toHaveLength(1);
    expect(orderViolations({ grClean: 50 })).toEqual([]);
    // distancia mínima en σ para cruzar: (120 − 30)/√(5² + 10²) = 8,05 σ > 4 σ
    const c = priorFor('grClean', 30)!;
    const sh = priorFor('grShale', 120)!;
    expect(90 / Math.hypot(c.sigma, sh.sigma)).toBeGreaterThan(4);
  });
});
