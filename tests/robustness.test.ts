/**
 * «¿Qué tendría que pasar?» — motor de búsqueda de la vuelta de una conclusión (src/petro/robustness.ts).
 *
 * Los casos con solución cerrada se calcularon a mano (no con el código): para una frontera lineal  g·x = Δ  en
 * unidades de σ (g_i = a_i·σ_i), el punto de norma mínima es x* = Δ·g/‖g‖² y su radio r* = Δ/‖g‖; con cotas, la
 * solución es x_i = min(cap_i, λ|g_i|) con λ tal que Σ|g_i|·x_i = Δ (llenado por agua). Los casos escalonados se
 * contrastan con una grilla fina (fuerza bruta) y con el predicado exacto.
 */
import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { archieSw } from '../src/petro/saturation';
import {
  flipProbability,
  flipSearch,
  robustnessClass,
  seekTarget,
  type RobustDim,
  type RobustResult,
} from '../src/petro/robustness';
import { ROBUSTNESS_DOCS } from '../src/petro/robustnessDocs';

const TOL = 0.02;

function dot(a: number[], b: number[]): number {
  return a.reduce((s, v, i) => s + v * b[i]!, 0);
}

/** Métrica lineal m = Σ a_i·v_i; devuelve evaluador, dimensiones y la solución cerrada para m < T. */
function linearCase(a: number[], base: number[], sigma: number[], T: number, lo?: number[], hi?: number[]) {
  const dims: RobustDim[] = a.map((_, i) => ({
    key: `p${i}`,
    base: base[i]!,
    sigma: sigma[i]!,
    min: lo ? lo[i]! : base[i]! - 50 * sigma[i]!,
    max: hi ? hi[i]! : base[i]! + 50 * sigma[i]!,
  }));
  const evaluate = (v: number[]) => [dot(a, v)];
  const g = a.map((ai, i) => ai * sigma[i]!);
  const delta = T - dot(a, base);
  // llenado por agua en variables y_i = sign(g_i)·x_i ≥ 0 con y_i ≤ cap_i
  const sgn = g.map((gi) => (gi >= 0 ? 1 : -1));
  const ag = g.map(Math.abs);
  const cap = dims.map((dm, i) => (sgn[i]! > 0 ? (dm.max - dm.base) / dm.sigma : (dm.base - dm.min) / dm.sigma));
  const need = Math.abs(delta);
  let l = 0;
  let h = 1e6;
  for (let k = 0; k < 200; k++) {
    const mid = (l + h) / 2;
    const got = ag.reduce((s, gi, i) => s + gi * Math.min(cap[i]!, mid * gi), 0);
    if (got < need) l = mid;
    else h = mid;
  }
  const y = ag.map((gi, i) => Math.min(cap[i]!, h * gi));
  const dirSign = delta >= 0 ? 1 : -1;
  const xStar = y.map((yi, i) => dirSign * sgn[i]! * yi);
  return { dims, evaluate, xStar, rStar: Math.hypot(...xStar), delta };
}

function expectFlipped(res: RobustResult, evaluate: (v: number[]) => number[], holds: (m: number[]) => boolean) {
  expect(res.status).toBe('flipped');
  expect(holds(evaluate(res.values))).toBe(false); // da vuelta el predicado exacto
  expect(res.metrics).toEqual(evaluate(res.values));
  const sum = res.contributions.reduce((s, c) => s + c.share, 0);
  expect(sum).toBeCloseTo(1, 12);
  for (let i = 1; i < res.contributions.length; i++) expect(res.contributions[i - 1]!.share).toBeGreaterThanOrEqual(res.contributions[i]!.share);
}

describe('frontera lineal: contra la solución cerrada', () => {
  it('2 dimensiones con σ distintos y signos mixtos', () => {
    // m = 2·v0 − 3·v1; base (1, 0.5) → m0 = 0,5; σ = (0,1; 0,2); conclusión m < 2 (Δ = 1,5)
    // g = (0,2; −0,6); ‖g‖ = √0,4 = 0,632456; r* = 1,5/0,632456 = 2,371708; x* = 1,5·g/0,4 = (0,75; −2,25)
    const c = linearCase([2, -3], [1, 0.5], [0.1, 0.2], 2);
    expect(c.rStar).toBeCloseTo(2.371708, 5);
    expect(c.xStar[0]!).toBeCloseTo(0.75, 9);
    expect(c.xStar[1]!).toBeCloseTo(-2.25, 9);
    const holds = (m: number[]) => m[0]! < 2;
    const res = flipSearch(c.evaluate, c.dims, holds);
    expectFlipped(res, c.evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(c.rStar - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(c.rStar + 1.5 * TOL);
    // el óptimo es plano: con el radio a ≤ tol, la dirección puede apartarse ≈ √(2·tol/r*) rad (≈ 0,13) del punto exacto
    expect(Math.hypot(res.x[0]! - 0.75, res.x[1]! + 2.25)).toBeLessThan(0.35);
    expect(res.contributions[0]!.key).toBe('p1'); // share = 0,9 el segundo parámetro
    expect(res.contributions[0]!.share).toBeCloseTo(0.9, 1);
    expect(res.evaluations).toBeLessThan(260);
  });

  it('5 dimensiones con σ distintos: radio y punto', () => {
    const a = [1.5, -0.8, 2.2, 0.6, -1.1];
    const base = [10, 4, 1.5, 20, 7];
    const sigma = [0.4, 0.25, 0.1, 1.5, 0.6];
    const m0 = dot(a, base);
    const c = linearCase(a, base, sigma, m0 + 0.9);
    const holds = (m: number[]) => m[0]! < m0 + 0.9;
    const res = flipSearch(c.evaluate, c.dims, holds);
    expectFlipped(res, c.evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(c.rStar - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(c.rStar + 1.5 * TOL);
    expect(Math.hypot(...res.x.map((v, i) => v - c.xStar[i]!))).toBeLessThan(0.3 * c.rStar); // óptimo plano
    expect(res.evaluations).toBeLessThan(500);
  });

  it('la regla de los interceptos: ningún eje alcanza el radio máximo pero la combinación sí', () => {
    // Σ x_i ≥ 5 en 5D con σ = 1: cada eje corta en 5 > R = 4, la combinación está a 5/√5 = 2,236 σ
    const a = [1, 1, 1, 1, 1];
    const c = linearCase(a, [0, 0, 0, 0, 0], [1, 1, 1, 1, 1], 5);
    const holds = (m: number[]) => m[0]! < 5;
    const res = flipSearch(c.evaluate, c.dims, holds);
    expectFlipped(res, c.evaluate, holds);
    expect(c.rStar).toBeCloseTo(Math.sqrt(5), 12);
    expect(res.radius).toBeGreaterThanOrEqual(c.rStar - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(c.rStar + 1.5 * TOL);
    for (const c2 of res.contributions) expect(c2.share).toBeCloseTo(0.2, 1);
  });

  it('1 dimensión: el resultado es el intercepto', () => {
    const c = linearCase([4], [2], [0.5], 5); // m0 = 8; conclusión m < 5 se cumple?  m0 ≥ 5 → 'already'
    expect(flipSearch(c.evaluate, c.dims, (m) => m[0]! < 5).status).toBe('already');
    const c2 = linearCase([4], [2], [0.5], 11); // Δ = 3; g = 2; r* = 1,5
    const holds = (m: number[]) => m[0]! < 11;
    const res = flipSearch(c2.evaluate, c2.dims, holds);
    expectFlipped(res, c2.evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(1.5 + TOL);
    expect(res.values[0]!).toBeCloseTo(2.75, 1);
  });

  it('0 dimensiones: robusta si cumple, already si no', () => {
    expect(flipSearch(() => [1], [], () => true).status).toBe('robust');
    expect(flipSearch(() => [1], [], () => false).status).toBe('already');
  });

  it('con cotas activas coincide con la solución de llenado por agua (2D, exacta)', () => {
    // m = v0 + v1, σ = 1, conclusión m < 4. Sin cotas: x = (2,2), r = 2,83. Con max0 = 1: x0 = 1, x1 = 3 → r = √10.
    const c = linearCase([1, 1], [0, 0], [1, 1], 4, [-50, -50], [1, 50]);
    expect(c.rStar).toBeCloseTo(Math.sqrt(10), 9);
    const holds = (m: number[]) => m[0]! < 4;
    const res = flipSearch(c.evaluate, c.dims, holds, { maxRadius: 5 });
    expectFlipped(res, c.evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(c.rStar - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(c.rStar + 1.5 * TOL);
    expect(res.values[0]!).toBeLessThanOrEqual(1 + 1e-12); // nunca supera la cota física
  });

  it('con cotas activas en 3D (σ distintos) queda cerca de la solución de llenado por agua', () => {
    const a = [1, 2, 1];
    const sigma = [1, 0.5, 2];
    const c = linearCase(a, [0, 0, 0], sigma, 6, [-50, -50, -50], [0.8, 50, 50]);
    const holds = (m: number[]) => m[0]! < 6;
    const res = flipSearch(c.evaluate, c.dims, holds, { maxRadius: 6 });
    expectFlipped(res, c.evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(c.rStar - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(c.rStar * 1.02 + TOL);
    expect(res.values[0]!).toBeLessThanOrEqual(0.8 + 1e-12);
  });
});

describe('frontera escalonada', () => {
  // m = 3·⌊v0/0,5⌋ + 2·⌊v1/0,8⌋; base (1,2; 2,0), σ = (0,3; 0,5); m0 = 3·2 + 2·2 = 10; conclusión m < 15.
  // Mínimo exacto: un escalón de v0 (+3, en v0 = 1,5 → x0 = 1) y uno de v1 (+2, en v1 = 2,4 → x1 = 0,8): r = √1,64 = 1,2806.
  const evaluate = (v: number[]) => [3 * Math.floor(v[0]! / 0.5) + 2 * Math.floor(v[1]! / 0.8)];
  const dims: RobustDim[] = [
    { key: 'v0', base: 1.2, sigma: 0.3, min: 0, max: 5 },
    { key: 'v1', base: 2, sigma: 0.5, min: 0, max: 8 },
  ];
  const holds = (m: number[]) => m[0]! < 15;

  it('el punto da vuelta el predicado exacto y queda a ≤ tol de la frontera', () => {
    expect(evaluate([1.2, 2])[0]).toBe(10);
    const res = flipSearch(evaluate, dims, holds);
    expectFlipped(res, evaluate, holds);
    const rBrute = bruteMin();
    expect(rBrute).toBeCloseTo(Math.sqrt(1.64), 1);
    expect(res.radius).toBeGreaterThanOrEqual(rBrute - 0.02);
    expect(res.radius).toBeLessThanOrEqual(Math.sqrt(1.64) + 3 * TOL);
    // un paso de tol hacia la base ya cumple la conclusión
    const k = (res.radius - TOL) / res.radius;
    const back = dims.map((d, i) => d.base + d.sigma * res.x[i]! * k);
    expect(holds(evaluate(back))).toBe(true);
  });

  function bruteMin(): number {
    let best = Infinity;
    for (let i = -400; i <= 400; i++) {
      for (let j = -400; j <= 400; j++) {
        const x0 = i / 100;
        const x1 = j / 100;
        const r = Math.hypot(x0, x1);
        if (r >= best) continue;
        if (!holds(evaluate([1.2 + 0.3 * x0, 2 + 0.5 * x1]))) best = r;
      }
    }
    return best;
  }

  it('pay escalonado en 2D contra una grilla fina: el radio queda a ≤ 0,1 σ del mínimo real', () => {
    // Contador de muestras (frontera escalonada y no convexa en general). Se prueban 4 pares de parámetros × 6 zonas
    // sintéticas; la grilla fina (paso 0,05 σ) da el mínimo de referencia con error ≤ 0,04 σ.
    let seed = 99;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const all: RobustDim[] = [
      { key: 'phiCutoff', base: 0.08, sigma: 0.01, min: 0, max: 0.4 },
      { key: 'vshCutoff', base: 0.4, sigma: 0.05, min: 0, max: 1 },
      { key: 'rwRef', base: 0.05, sigma: 0.01, min: 0.005, max: 5 },
      { key: 'm', base: 2, sigma: 0.1, min: 1, max: 3.5 },
    ];
    const pairs = [
      [0, 1],
      [2, 3],
      [0, 2],
      [1, 3],
    ] as const;
    let cases = 0;
    let worst = 0;
    for (let z = 0; z < 24; z++) {
      const N = 200;
      const phi = Array.from({ length: N }, () => 0.05 + 0.2 * rnd());
      const vsh = Array.from({ length: N }, () => 0.5 * rnd());
      const rt = Array.from({ length: N }, () => 3 + 60 * rnd());
      const baseAll = all.map((dm) => dm.base);
      const pay = (v: number[]) => {
        let n = 0;
        for (let i = 0; i < N; i++) {
          const sw = archieSw(rt[i]!, phi[i]!, v[2]!, 1, v[3]!, 2);
          if (vsh[i]! < v[1]! && phi[i]! > v[0]! && sw < 0.6) n++;
        }
        return [n * 0.1524];
      };
      const p0 = pay(baseAll)[0]!;
      const frac = 0.5 + 0.45 * rnd();
      const holdsF = (m: number[]) => m[0]! >= frac * p0;
      const [i0, i1] = pairs[z % 4]!;
      const dims = [all[i0]!, all[i1]!];
      const evalPair = (v: number[]) => {
        const full = baseAll.slice();
        full[i0] = v[0]!;
        full[i1] = v[1]!;
        return pay(full);
      };
      const res = flipSearch(evalPair, dims, holdsF);
      let ref = Infinity;
      const step = 0.05;
      for (let a = -80; a <= 80; a++) {
        for (let b = -80; b <= 80; b++) {
          const x = a * step;
          const y = b * step;
          const rr = Math.hypot(x, y);
          if (rr >= ref || rr > 4) continue;
          const v0 = dims[0]!.base + dims[0]!.sigma * x;
          const v1 = dims[1]!.base + dims[1]!.sigma * y;
          if (v0 < dims[0]!.min || v0 > dims[0]!.max || v1 < dims[1]!.min || v1 > dims[1]!.max) continue;
          if (!holdsF(evalPair([v0, v1]))) ref = rr;
        }
      }
      if (!Number.isFinite(ref)) {
        expect(res.status === 'robust' || res.radius > 3.9).toBe(true);
        continue;
      }
      cases++;
      expect(res.status).toBe('flipped');
      expect(holdsF(evalPair(res.values))).toBe(false);
      expect(res.radius).toBeGreaterThanOrEqual(ref - 0.07); // la grilla es una referencia con resolución 0,05
      worst = Math.max(worst, res.radius - ref);
      expect(res.radius - ref, `zona ${z}`).toBeLessThanOrEqual(0.1);
    }
    expect(cases).toBeGreaterThanOrEqual(12);
    expect(worst).toBeLessThanOrEqual(0.1);
  });

  it('unión de dos semiplanos: encuentra el más cercano aunque el eje más cercano apunte al otro', () => {
    // Vuelta si x0 ≥ 1,2 (eje) o si (x0 + x1)/√2 ≥ 0,9 (oblicuo, a 0,9 σ del origen, con interceptos de eje 1,27).
    const evaluate = (v: number[]) => [v[0]!, (v[0]! + v[1]!) / Math.SQRT2];
    const holds = (m: number[]) => m[0]! < 1.2 && m[1]! < 0.9;
    const dims: RobustDim[] = [
      { key: 'u', base: 0, sigma: 1, min: -20, max: 20 },
      { key: 'v', base: 0, sigma: 1, min: -20, max: 20 },
    ];
    const res = flipSearch(evaluate, dims, holds);
    expectFlipped(res, evaluate, holds);
    expect(res.radius).toBeGreaterThanOrEqual(0.9 - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(0.9 + 0.06);
    // y una unión donde el plano oblicuo está lejos de los ejes pero a 2,0 σ, mientras el de eje está a 2,6 σ
    const holds2 = (m: number[]) => m[0]! < 2.6 && m[1]! < 2;
    const res2 = flipSearch(evaluate, dims, holds2);
    expectFlipped(res2, evaluate, holds2);
    expect(res2.radius).toBeLessThanOrEqual(2 + 0.06);
  });

  it('región de vuelta que ningún eje toca (esquina de un cuadrante): el abanico la encuentra', () => {
    // Vuelta si x0 ≥ 3 (el eje la encuentra a 3,0 σ) o si x0 ≥ 1,2 Y x1 ≥ 1,2 (esquina a √2·1,2 = 1,697 σ del origen,
    // que ningún eje corta). Un arranque desde el eje daría 3,0 σ; el abanico y el refinamiento dan ≈ 1,70.
    const evaluate = (v: number[]) => [v[0]!, Math.min(v[0]!, v[1]!)];
    const holds = (m: number[]) => !(m[0]! >= 3 || m[1]! >= 1.2);
    const dims: RobustDim[] = [
      { key: 'u', base: 0, sigma: 1, min: -20, max: 20 },
      { key: 'v', base: 0, sigma: 1, min: -20, max: 20 },
    ];
    const res = flipSearch(evaluate, dims, holds);
    expectFlipped(res, evaluate, holds);
    const exact = 1.2 * Math.SQRT2;
    expect(res.radius).toBeGreaterThanOrEqual(exact - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(exact + 0.1);
    expect(res.evaluations).toBeLessThan(260);
    // en 3D (esquina del octante a √3·1,2 = 2,078 σ) con el abanico de Fibonacci
    const evaluate3 = (v: number[]) => [v[0]!, Math.min(v[0]!, v[1]!, v[2]!)];
    const dims3: RobustDim[] = [...dims, { key: 'w', base: 0, sigma: 1, min: -20, max: 20 }];
    const res3 = flipSearch(evaluate3, dims3, holds);
    expectFlipped(res3, evaluate3, holds);
    expect(res3.radius).toBeGreaterThanOrEqual(1.2 * Math.sqrt(3) - 1e-9);
    expect(res3.radius).toBeLessThanOrEqual(1.2 * Math.sqrt(3) + 0.1);
  });

  it('una zona con muestras: pay neto de Archie con cutoffs, contra el predicado exacto', () => {
    // 300 muestras sintéticas de 0,1524 m (determinista); pay = muestras con Vsh < cV, φ > cφ y Sw < cSw
    let seed = 7;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const N = 300;
    const phi = Array.from({ length: N }, () => 0.05 + 0.2 * rnd());
    const vsh = Array.from({ length: N }, () => 0.5 * rnd());
    const rt = Array.from({ length: N }, () => 3 + 60 * rnd());
    const pay = (v: number[]) => {
      const [m, n, rw, cV, cPhi, cSw] = v as [number, number, number, number, number, number];
      let count = 0;
      for (let i = 0; i < N; i++) {
        const sw = archieSw(rt[i]!, phi[i]!, rw, 1, m, n);
        if (vsh[i]! < cV && phi[i]! > cPhi && sw < cSw) count++;
      }
      return [count * 0.1524];
    };
    const zoneDims: RobustDim[] = [
      { key: 'm', base: 2, sigma: 0.1, min: 1, max: 3.5 },
      { key: 'n', base: 2, sigma: 0.15, min: 1, max: 4 },
      { key: 'rwRef', base: 0.05, sigma: 0.01, min: 0.005, max: 5 },
      { key: 'vshCutoff', base: 0.4, sigma: 0.05, min: 0, max: 1 },
      { key: 'phiCutoff', base: 0.08, sigma: 0.01, min: 0, max: 0.4 },
      { key: 'swCutoff', base: 0.6, sigma: 0.05, min: 0, max: 1 },
    ];
    const pay0 = pay(zoneDims.map((d) => d.base))[0]!;
    expect(pay0).toBeGreaterThan(10); // hay pay de verdad
    const holdsHalf = (m: number[]) => m[0]! >= 0.5 * pay0;
    const res = flipSearch(pay, zoneDims, holdsHalf, { maxRadius: 6 });
    expect(['flipped', 'robust']).toContain(res.status);
    if (res.status === 'flipped') {
      expect(holdsHalf(pay(res.values))).toBe(false);
      expect(res.radius).toBeLessThanOrEqual(6);
      expect(res.contributions.length).toBe(6);
    }
    // la conclusión «el pay no baja de 0,95 de la base» es más frágil que «no baja a la mitad»
    const holds95 = (m: number[]) => m[0]! >= 0.95 * pay0;
    const res95 = flipSearch(pay, zoneDims, holds95, { maxRadius: 6 });
    expect(res95.status).toBe('flipped');
    expect(holds95(pay(res95.values))).toBe(false);
    if (res.status === 'flipped') expect(res95.radius).toBeLessThan(res.radius);
    expect(res95.evaluations).toBeLessThanOrEqual(600);
  });
});

describe('estados', () => {
  it('robust: la frontera está fuera de las cotas físicas', () => {
    // m = v0 + v1 < 100 con v ∈ [0, 3σ] cada uno: imposible de alcanzar
    const evaluate = (v: number[]) => [v[0]! + v[1]!];
    const dims: RobustDim[] = [
      { key: 'a', base: 1, sigma: 1, min: 0, max: 4 },
      { key: 'b', base: 1, sigma: 1, min: 0, max: 4 },
    ];
    const res = flipSearch(evaluate, dims, (m) => m[0]! < 100);
    expect(res.status).toBe('robust');
    expect(res.radius).toBe(Infinity);
    expect(res.contributions).toEqual([]);
    expect(res.values).toEqual([1, 1]);
    expect(res.metrics).toEqual([2]);
  });

  it('robust: la frontera está más allá de maxRadius', () => {
    const evaluate = (v: number[]) => [v[0]!];
    const dims: RobustDim[] = [{ key: 'a', base: 0, sigma: 1, min: -100, max: 100 }];
    const res = flipSearch(evaluate, dims, (m) => m[0]! < 6); // a 6σ, maxRadius 4
    expect(res.status).toBe('robust');
    expect(flipSearch(evaluate, dims, (m) => m[0]! < 6, { maxRadius: 7 }).status).toBe('flipped');
  });

  it('already: la base no cumple la conclusión', () => {
    const res = flipSearch(() => [3], [{ key: 'a', base: 0, sigma: 1, min: -5, max: 5 }], (m) => m[0]! < 1);
    expect(res.status).toBe('already');
    expect(res.radius).toBe(0);
    expect(res.evaluations).toBe(1);
    expect(res.values).toEqual([0]);
  });

  it('cotas asimétricas: el lado alcanzable es el que se elige', () => {
    // conclusión: v ∈ (base − 2σ, base + 3σ); el lado − está a 2σ y el + a 3σ
    const evaluate = (v: number[]) => [v[0]!];
    const holds = (m: number[]) => m[0]! > 8 && m[0]! < 13;
    const mk = (min: number, max: number): RobustDim[] => [{ key: 'p', base: 10, sigma: 1, min, max }];
    const wide = flipSearch(evaluate, mk(0, 20), holds);
    expect(wide.status).toBe('flipped');
    expect(wide.radius).toBeGreaterThan(2 - 1e-9);
    expect(wide.radius).toBeLessThanOrEqual(2 + TOL);
    expect(wide.x[0]!).toBeLessThan(0);
    // con la cota inferior a 1σ de la base, solo queda el lado +
    const lowCut = flipSearch(evaluate, mk(9, 20), holds);
    expect(lowCut.status).toBe('flipped');
    expect(lowCut.x[0]!).toBeGreaterThan(0);
    expect(lowCut.radius).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(lowCut.radius).toBeLessThanOrEqual(3 + TOL);
    expect(lowCut.values[0]!).toBeLessThanOrEqual(20);
    // con ambas cotas pegadas a la base no hay vuelta
    expect(flipSearch(evaluate, mk(9.5, 11), holds).status).toBe('robust');
  });

  it('una base fuera de cotas no se mueve a la cota al evaluar', () => {
    const seen: number[][] = [];
    const evaluate = (v: number[]) => {
      seen.push(v.slice());
      return [v[0]!];
    };
    flipSearch(evaluate, [{ key: 'p', base: 5, sigma: 1, min: 6, max: 9 }], (m) => m[0]! < 8);
    expect(seen[0]).toEqual([5]);
  });

  it('presupuesto agotado: devuelve el mejor parcial', () => {
    const c = linearCase([1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [1, 1, 1, 1, 1], 5);
    const holds = (m: number[]) => m[0]! < 5;
    const res = flipSearch(c.evaluate, c.dims, holds, { budget: 40 });
    expect(res.status).toBe('budget');
    expect(res.evaluations).toBe(40);
    // el parcial, si hay, es un punto que de verdad da vuelta
    if (res.radius < Infinity) {
      expect(holds(c.evaluate(res.values))).toBe(false);
      expect(res.metrics).toEqual(c.evaluate(res.values));
    } else {
      expect(res.contributions).toEqual([]);
    }
    expect(flipSearch(c.evaluate, c.dims, holds, { budget: 1 }).evaluations).toBe(1);
  });

  it('cancelación cooperativa', () => {
    const c = linearCase([1, 2, 3], [0, 0, 0], [1, 1, 1], 5);
    let calls = 0;
    const res = flipSearch(c.evaluate, c.dims, (m) => m[0]! < 5, { shouldStop: () => ++calls > 9 });
    expect(res.status).toBe('cancelled');
    expect(res.evaluations).toBe(9);
    const early = flipSearch(c.evaluate, c.dims, (m) => m[0]! < 5, { shouldStop: () => true });
    expect(early.status).toBe('cancelled');
    expect(early.evaluations).toBe(0);
    expect(early.metrics).toBeNull();
  });

  it('determinista: dos corridas dan lo mismo (también con muchas dimensiones, sondeo de esquinas incluido)', () => {
    const a = [1, -2, 0.5, 1.5, -1, 0.7, 2, -0.3];
    const c = linearCase(a, new Array(8).fill(0), new Array(8).fill(1), 9);
    const holds = (m: number[]) => m[0]! < 9;
    const r1 = flipSearch(c.evaluate, c.dims, holds);
    const r2 = flipSearch(c.evaluate, c.dims, holds);
    expect(r2).toEqual(r1);
    // frontera que solo se alcanza por una esquina (todas las componentes juntas)
    const corner = (v: number[]) => [Math.min(...v.map(Math.abs))];
    const dims8 = a.map((_, i) => ({ key: `k${i}`, base: 0, sigma: 1, min: -10, max: 10 }));
    const q1 = flipSearch(corner, dims8, (m) => m[0]! < 1.2);
    const q2 = flipSearch(corner, dims8, (m) => m[0]! < 1.2);
    expect(q2).toEqual(q1);
    // vuelta solo si |x_i| ≥ 1,2 en las 8 dimensiones: r* = 1,2·√8 = 3,394 (ningún eje ni dirección parcial sirve)
    expect(q1.status).toBe('flipped');
    expect(q1.radius).toBeGreaterThanOrEqual(1.2 * Math.sqrt(8) - 1e-9);
    expect(q1.radius).toBeLessThanOrEqual(1.2 * Math.sqrt(8) + 2 * TOL);
    // con 1,5 hace falta 4,24 σ > maxRadius: robusta
    expect(flipSearch(corner, dims8, (m) => m[0]! < 1.5).status).toBe('robust');
  });

  it('onProgress informa cada evaluación con un bestRadius que no crece', () => {
    const c = linearCase([1, 2], [0, 0], [1, 1], 4);
    const log: { evaluations: number; bestRadius: number }[] = [];
    const res = flipSearch(c.evaluate, c.dims, (m) => m[0]! < 4, { onProgress: (p) => log.push(p) });
    expect(log.length).toBe(res.evaluations);
    log.forEach((p, i) => expect(p.evaluations).toBe(i + 1));
    for (let i = 1; i < log.length; i++) expect(log[i]!.bestRadius).toBeLessThanOrEqual(log[i - 1]!.bestRadius);
    expect(log.at(-1)!.bestRadius).toBe(res.radius);
  });

  it('rechaza dimensiones inválidas', () => {
    expect(() => flipSearch(() => [0], [{ key: 'x', base: 0, sigma: 0, min: -1, max: 1 }], () => true)).toThrow(RangeError);
    expect(() => flipSearch(() => [0], [{ key: 'x', base: 0, sigma: 1, min: -1, max: 1 }], () => true, { tol: 0 })).toThrow(RangeError);
  });
});

describe('búsqueda de objetivo', () => {
  // pay = 20 + 2·v0 + 1·v1 (m); σ = (0,5; 2); g = (1; 2); ‖g‖ = √5
  const dims: RobustDim[] = [
    { key: 'p0', base: 1, sigma: 0.5, min: -20, max: 20 },
    { key: 'p1', base: 3, sigma: 2, min: -20, max: 20 },
  ];
  const evaluate = (v: number[]) => [20 + 2 * v[0]! + v[1]!, 0];
  const metric = (m: number[]) => m[0]!;

  it('hacia arriba: «quiero 30» con la solución cerrada', () => {
    // base: 20 + 2 + 3 = 25; Δ = 5; r* = 5/√5 = √5 = 2,2361; x* = 5·g/5 = (1; 2)
    const res = seekTarget(evaluate, dims, metric, 30);
    expect(res.status).toBe('flipped');
    expect(res.radius).toBeGreaterThanOrEqual(Math.sqrt(5) - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(Math.sqrt(5) + 1.5 * TOL);
    expect(Math.hypot(res.x[0]! - 1, res.x[1]! - 2)).toBeLessThan(0.3); // óptimo plano
    expect(metric(evaluate(res.values))).toBeGreaterThanOrEqual(30);
    expect(res.contributions[0]!.key).toBe('p1');
  });

  it('hacia abajo: «quiero 21»', () => {
    // Δ = −4; r* = 4/√5 = 1,7889; x* = (−0,8; −1,6)
    const res = seekTarget(evaluate, dims, metric, 21);
    expect(res.status).toBe('flipped');
    expect(res.radius).toBeGreaterThanOrEqual(4 / Math.sqrt(5) - 1e-9);
    expect(res.radius).toBeLessThanOrEqual(4 / Math.sqrt(5) + 1.5 * TOL);
    expect(Math.hypot(res.x[0]! + 0.8, res.x[1]! + 1.6)).toBeLessThan(0.3); // óptimo plano
    expect(metric(evaluate(res.values))).toBeLessThanOrEqual(21);
  });

  it('objetivo ya cumplido, inalcanzable y con métrica NaN', () => {
    expect(seekTarget(evaluate, dims, metric, 25).status).toBe('already');
    const far = seekTarget(evaluate, dims, metric, 500);
    expect(far.status).toBe('robust');
    expect(far.radius).toBe(Infinity);
    // una métrica NaN nunca alcanza el objetivo
    const nan = seekTarget(() => [Number.NaN], dims, metric, 10);
    expect(nan.status).toBe('robust');
  });

  it('la evaluación de la base respeta shouldStop, presupuesto y onProgress', () => {
    const stopped = seekTarget(evaluate, dims, metric, 30, { shouldStop: () => true });
    expect(stopped.status).toBe('cancelled');
    expect(stopped.evaluations).toBe(0);
    expect(stopped.metrics).toBeNull();
    const log: number[] = [];
    seekTarget(evaluate, dims, metric, 30, { onProgress: (p) => log.push(p.evaluations), budget: 3 });
    expect(log).toEqual([1, 2, 3]);
    expect(seekTarget(evaluate, dims, metric, 30, { budget: 3 }).status).toBe('budget');
  });

  it('cuenta la evaluación de la base una sola vez', () => {
    let calls = 0;
    const counted = (v: number[]) => {
      calls++;
      return evaluate(v);
    };
    const res = seekTarget(counted, dims, metric, 30);
    expect(res.evaluations).toBe(calls);
  });
});

describe('clasificación y probabilidad', () => {
  it('umbrales 1 σ y 2 σ', () => {
    expect(robustnessClass(0)).toBe('fragile');
    expect(robustnessClass(0.99)).toBe('fragile');
    expect(robustnessClass(1)).toBe('moderate');
    expect(robustnessClass(1.99)).toBe('moderate');
    expect(robustnessClass(2)).toBe('robust');
    expect(robustnessClass(Infinity)).toBe('robust');
    expect(robustnessClass(Number.NaN)).toBe('fragile');
  });

  it('Φ(−r) contra tabla normal estándar', () => {
    expect(flipProbability(0)).toBeCloseTo(0.5, 6);
    expect(flipProbability(1)).toBeCloseTo(0.158655, 5);
    expect(flipProbability(2)).toBeCloseTo(0.022750, 5);
    expect(flipProbability(3)).toBeCloseTo(0.001350, 5);
    expect(flipProbability(Infinity)).toBe(0);
    expect(flipProbability(-1)).toBeNaN();
  });
});

describe('documentación para el módulo Ecuaciones', () => {
  it('tiene resumen, ecuaciones y referencias, y el LaTeX renderiza en KaTeX estricto', () => {
    expect(ROBUSTNESS_DOCS.summary.trim()).not.toBe('');
    expect(ROBUSTNESS_DOCS.equations.length).toBeGreaterThanOrEqual(5);
    expect(ROBUSTNESS_DOCS.references.length).toBeGreaterThanOrEqual(2);
    for (const eq of ROBUSTNESS_DOCS.equations) {
      expect(() => katex.renderToString(eq.latex, { throwOnError: true, displayMode: true, strict: 'error' })).not.toThrow();
    }
  });
});
