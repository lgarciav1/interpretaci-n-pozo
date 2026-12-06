/**
 * Compartimentos de presión en MDT (src/petro/pressureCompartments.ts, docs/decisiones/0103-compartimentos-de-presion-mdt.md).
 *
 * Casos de referencia:
 *  - Sintéticos cerrados a mano (gradiente de agua 1,05 g/cm³ con un salto de +50 psi, gas sobre agua continuo, petróleo
 *    sobre agua con salto): los resultados exactos se deducen de la construcción de los datos.
 *  - Verificación independiente de la búsqueda por sumas prefijas contra fuerza bruta con regresión por ecuaciones
 *    normales (variables ficticias por compartimento), implementada aquí sin reutilizar el motor.
 *  - Datos reales del TP (zonas B y D de TP_MDT_POINTS): valores recalculados aparte en Python (numpy, búsqueda
 *    exhaustiva con las mismas reglas), no copiados de la salida del motor.
 */
import { describe, expect, it } from 'vitest';
import { TP_MDT_POINTS } from '../src/modules/mdt/tpData';
import { PSI_PER_M_PER_G_CM3 } from '../src/petro/pressure';
import {
  COMPARTMENT_BIC_MSE_FLOOR,
  compartmentPressureAt,
  fitCompartments,
  suggestCompartments,
} from '../src/petro/pressureCompartments';

const GRAD_WATER = 1.05 * PSI_PER_M_PER_G_CM3; // psi/m

/** Ruido determinista de amplitud ±amp. */
const noise = (i: number, amp: number): number => amp * Math.sin(1.3 * i + 0.4);

/** Dos compartimentos de agua (1,05 g/cm³) con un salto de +50 psi entre los puntos 11 y 12 (0-based). */
function twoWaterCompartments(noiseAmp: number): { z: number[]; p: number[] } {
  const z: number[] = [];
  const p: number[] = [];
  for (let i = 0; i < 24; i++) {
    const zi = 8000 + 4.5 * i + (i >= 12 ? 10 : 0); // hueco de 14,5 m entre i = 11 y i = 12
    z.push(zi);
    p.push(19000 + GRAD_WATER * (zi - 8000) + (i >= 12 ? 50 : 0) + noise(i, noiseAmp));
  }
  return { z, p };
}

describe('fitCompartments: casos analíticos', () => {
  it('dos compartimentos de agua con salto de 50 psi, sin ruido: ρ exacta y ΔP = 50', () => {
    const { z, p } = twoWaterCompartments(0);
    const brk = (z[11]! + z[12]!) / 2;
    const fit = fitCompartments(z, p, [brk], 'common');
    expect(fit.compartments).toHaveLength(2);
    expect(fit.n).toBe(24);
    expect(fit.nParams).toBe(3); // 2 interceptos + 1 pendiente común
    expect(fit.compartments[0]!.n).toBe(12);
    expect(fit.compartments[1]!.n).toBe(12);
    expect(fit.common!.densityGPerCm3).toBeCloseTo(1.05, 9);
    expect(fit.common!.gradientPsiPerFt).toBeCloseTo(1.05 * 0.4335275, 6);
    expect(fit.compartments[0]!.fluid).toBe('water');
    expect(fit.jumps).toHaveLength(1);
    expect(fit.jumps[0]!.deltaPsi).toBeCloseTo(50, 6);
    expect(fit.jumps[0]!.depthM).toBeCloseTo(brk, 9);
    expect(fit.rss).toBeLessThan(1e-12);
    expect(fit.rmsPsi).toBeLessThan(1e-6);
    // BIC finito gracias al piso numérico
    expect(Number.isFinite(fit.bic)).toBe(true);
    expect(fit.bic).toBeCloseTo(24 * Math.log(COMPARTMENT_BIC_MSE_FLOOR) + 3 * Math.log(24), 9);
    // recta evaluable en cualquier profundidad
    expect(compartmentPressureAt(fit.compartments[1]!, 8100)).toBeCloseTo(19000 + GRAD_WATER * 100 + 50, 6);
  });

  it('independent sobre los mismos datos da el mismo ΔP y la misma ρ en ambos compartimentos', () => {
    const { z, p } = twoWaterCompartments(0);
    const fit = fitCompartments(z, p, [(z[11]! + z[12]!) / 2], 'independent');
    expect(fit.nParams).toBe(4);
    expect(fit.common).toBeNull();
    for (const c of fit.compartments) expect(c.densityGPerCm3).toBeCloseTo(1.05, 9);
    expect(fit.jumps[0]!.deltaPsi).toBeCloseTo(50, 6);
  });

  it('errores estándar: coinciden con σ/√Sxx calculado a mano en una recta con ruido', () => {
    // 6 puntos, z = 0..5 m, P = 2z + residuos ±1 alternados: Sxx = 17,5; b = 2 + Σ(x·r)/Sxx
    const z = [0, 1, 2, 3, 4, 5];
    const r = [1, -1, 1, -1, 1, -1];
    const p = z.map((zi, i) => 1000 + 2 * zi + r[i]!);
    const fit = fitCompartments(z, p, [], 'independent');
    const c = fit.compartments[0]!;
    // Σ(x·r) con x = z − 2,5 : −2,5·1 −1,5·(−1) −0,5·1 + 0,5·(−1) + 1,5·1 + 2,5·(−1) = −3 → b = 2 − 3/17,5
    const b = 2 - 3 / 17.5;
    expect(c.gradientPsiPerM).toBeCloseTo(b, 12);
    // RSS = Σr² − (Σxr)²/Sxx = 6 − 9/17,5 ; σ² = RSS/4 ; SE = σ/√17,5
    const rss = 6 - 9 / 17.5;
    expect(fit.rss).toBeCloseTo(rss, 12);
    expect(c.gradientSePsiPerM).toBeCloseTo(Math.sqrt(rss / 4 / 17.5), 12);
    expect(c.densitySeGPerCm3).toBeCloseTo(c.gradientSePsiPerM / PSI_PER_M_PER_G_CM3, 12);
    expect(c.gradientSePsiPerFt).toBeCloseTo(c.gradientSePsiPerM * 0.3048, 12);
    expect(fit.sigmaPsi).toBeCloseTo(Math.sqrt(rss / 4), 12);
  });

  it('gas sobre agua, continuo (sin salto), independent: densidades 0,25 y 1,05 y ΔP = 0 en el contacto', () => {
    const bGas = 0.25 * PSI_PER_M_PER_G_CM3;
    const bW = 1.05 * PSI_PER_M_PER_G_CM3;
    const zc = 8030;
    const pc = 19100;
    const z: number[] = [];
    const p: number[] = [];
    for (let zi = 8000; zi <= 8025; zi += 5) {
      z.push(zi);
      p.push(pc + bGas * (zi - zc));
    }
    for (let zi = 8035; zi <= 8060; zi += 5) {
      z.push(zi);
      p.push(pc + bW * (zi - zc));
    }
    // el punto medio entre 8025 y 8035 es exactamente el contacto
    const fit = fitCompartments(z, p, [8030], 'independent');
    expect(fit.compartments[0]!.densityGPerCm3).toBeCloseTo(0.25, 9);
    expect(fit.compartments[1]!.densityGPerCm3).toBeCloseTo(1.05, 9);
    expect(fit.compartments[0]!.fluid).toBe('gas');
    expect(fit.compartments[1]!.fluid).toBe('water');
    expect(fit.jumps[0]!.depthM).toBe(8030);
    expect(fit.jumps[0]!.deltaPsi).toBeCloseTo(0, 6);
    // una sola recta común no representa los dos fluidos: RSS mucho mayor
    const one = fitCompartments(z, p, [], 'independent');
    expect(one.rss).toBeGreaterThan(100); // ≈ 283 psi² frente a ≈ 0 con dos rectas
    // el motor sugiere k = 1 en independent
    const sug = suggestCompartments(z, p, { mode: 'independent' });
    expect(sug.selectedK).toBe(1);
    expect(sug.best.breaksM[0]).toBeCloseTo(8030, 9);
  });

  it('petróleo sobre agua con salto de +30 psi en el quiebre: densidades 0,75 y 1,05 y ΔP = 30', () => {
    const bO = 0.75 * PSI_PER_M_PER_G_CM3;
    const bW = 1.05 * PSI_PER_M_PER_G_CM3;
    const zs = 8032.5;
    const z = [8000, 8007.5, 8015, 8022.5, 8030, 8035, 8042.5, 8050, 8057.5, 8065];
    const p = z.map((zi) => (zi < zs ? 19000 + bO * (zi - 8000) : 19000 + bO * (zs - 8000) + 30 + bW * (zi - zs)));
    const fit = fitCompartments(z, p, [zs], 'independent');
    expect(fit.compartments[0]!.fluid).toBe('oil');
    expect(fit.compartments[1]!.fluid).toBe('water');
    expect(fit.compartments[0]!.densityGPerCm3).toBeCloseTo(0.75, 9);
    expect(fit.compartments[1]!.densityGPerCm3).toBeCloseTo(1.05, 9);
    expect(fit.jumps[0]!.depthM).toBe(8032.5);
    expect(fit.jumps[0]!.deltaPsi).toBeCloseTo(30, 6);
    // los SE no existen con n_j ≤ 2: aquí 5 y 5 puntos y σ ≈ 0 → SE = 0, no NaN
    expect(fit.compartments[0]!.gradientSePsiPerM).toBeLessThan(1e-6);
  });

  it('gradiente ≤ 0 o no físico: fluido null', () => {
    const z = [8000, 8010, 8020, 8030];
    const down = fitCompartments(z, [100, 90, 80, 70], [], 'independent');
    expect(down.compartments[0]!.gradientPsiPerM).toBeCloseTo(-1, 12);
    expect(down.compartments[0]!.fluid).toBeNull();
    // 1,69 g/cm³ = valor no físico (> 1,6) de la zona D con una sola recta
    const steep = fitCompartments(z, z.map((zi) => 1.7 * PSI_PER_M_PER_G_CM3 * zi), [], 'independent');
    expect(steep.compartments[0]!.fluid).toBeNull();
  });
});

describe('suggestCompartments: selección del número de quiebres', () => {
  it('salto de 50 psi sin ruido: k = 1, quiebre entre las pruebas 11 y 12, ρ exacta, ΔP = 50', () => {
    const { z, p } = twoWaterCompartments(0);
    const sug = suggestCompartments(z, p, { mode: 'common' });
    expect(sug.selectedK).toBe(1);
    expect(sug.best.breaksM).toHaveLength(1);
    expect(sug.best.breaksM[0]).toBeCloseTo((z[11]! + z[12]!) / 2, 9);
    expect(sug.best.common!.densityGPerCm3).toBeCloseTo(1.05, 9);
    expect(sug.best.jumps[0]!.deltaPsi).toBeCloseTo(50, 6);
    expect(sug.reducedMaxBreaks).toBe(false);
    expect(sug.byBreakCount.map((r) => r.k)).toEqual([0, 1, 2, 3]);
    // el ΔBIC de 0 → 1 es enorme y el de 1 → 2 negativo (piso numérico: sin ganancia, solo penalización)
    const [b0, b1, b2] = sug.byBreakCount.map((r) => r.bic) as [number, number, number];
    expect(b0 - b1).toBeGreaterThan(100);
    expect(b1 - b2).toBeLessThan(0);
  });

  it('con ruido determinista pequeño (±0,05 psi) sigue sugiriendo k = 1 en common e independent', () => {
    const { z, p } = twoWaterCompartments(0.05);
    for (const mode of ['common', 'independent'] as const) {
      const sug = suggestCompartments(z, p, { mode });
      expect(sug.selectedK).toBe(1);
      expect(sug.best.breaksM[0]!).toBeGreaterThan(z[11]!);
      expect(sug.best.breaksM[0]!).toBeLessThan(z[12]!);
      for (const c of sug.best.compartments) expect(c.densityGPerCm3).toBeCloseTo(1.05, 2);
      expect(sug.best.jumps[0]!.deltaPsi).toBeCloseTo(50, 0);
      // el SE del salto es pequeño (≪ 50) y finito
      expect(sug.best.jumps[0]!.deltaSePsi).toBeGreaterThan(0);
      expect(sug.best.jumps[0]!.deltaSePsi).toBeLessThan(0.5);
    }
  });

  it('una sola recta limpia (con ruido determinista) → k = 0: no sobresegmenta', () => {
    const z: number[] = [];
    const p: number[] = [];
    for (let i = 0; i < 25; i++) {
      z.push(7700 + 6.5 * i);
      p.push(19000 + GRAD_WATER * (z[i]! - 7700) + noise(i, 0.5));
    }
    for (const mode of ['common', 'independent'] as const) {
      const sug = suggestCompartments(z, p, { mode });
      expect(sug.selectedK).toBe(0);
      expect(sug.best.compartments).toHaveLength(1);
      expect(sug.best.jumps).toHaveLength(0);
      expect(sug.best.compartments[0]!.densityGPerCm3).toBeCloseTo(1.05, 2);
    }
  });

  it('regla secuencial: minDeltaBic enorme impide cualquier quiebre; minDeltaBic = −Infinity sube hasta maxBreaks', () => {
    const { z, p } = twoWaterCompartments(0.05);
    expect(suggestCompartments(z, p, { mode: 'common', minDeltaBic: 1e9 }).selectedK).toBe(0);
    expect(suggestCompartments(z, p, { mode: 'common', minDeltaBic: -Infinity, maxBreaks: 2 }).selectedK).toBe(2);
  });

  it('tope de combinaciones: con n grande se reduce maxBreaks y se informa; con n chico no', () => {
    const z: number[] = [];
    const p: number[] = [];
    for (let i = 0; i < 400; i++) {
      z.push(7000 + i);
      p.push(15000 + GRAD_WATER * i + (i >= 200 ? 40 : 0) + noise(i, 0.3));
    }
    const t0 = Date.now();
    const sug = suggestCompartments(z, p, { mode: 'common', maxBreaks: 3 });
    expect(sug.reducedMaxBreaks).toBe(true);
    expect(sug.maxBreaksSearched).toBeLessThan(3);
    expect(sug.maxBreaksRequested).toBe(3);
    expect(sug.combosEvaluated).toBeLessThanOrEqual(4e6);
    expect(sug.selectedK).toBe(1); // el salto es único y se recupera con k = 2 como máximo
    expect(sug.best.breaksM[0]!).toBeCloseTo(7199.5, 6);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(suggestCompartments(z, p, { mode: 'common', maxBreaks: 3, maxCombos: 1e12 }).reducedMaxBreaks).toBe(false);
  });
});

describe('invariancias', () => {
  it('sumar una constante a la presión y trasladar las profundidades no cambia ρ, ΔP ni los quiebres relativos', () => {
    const { z, p } = twoWaterCompartments(0.05);
    const dz = -1234.25;
    const dp = 777.5;
    for (const mode of ['common', 'independent'] as const) {
      const a = suggestCompartments(z, p, { mode });
      const b = suggestCompartments(
        z.map((v) => v + dz),
        p.map((v) => v + dp),
        { mode },
      );
      expect(b.selectedK).toBe(a.selectedK);
      expect(b.best.breaksM.map((v) => v - dz)).toEqual(a.best.breaksM.map((v) => expect.closeTo(v, 8)));
      for (let j = 0; j < a.best.compartments.length; j++) {
        expect(b.best.compartments[j]!.densityGPerCm3).toBeCloseTo(a.best.compartments[j]!.densityGPerCm3, 9);
        expect(b.best.compartments[j]!.gradientSePsiPerM).toBeCloseTo(a.best.compartments[j]!.gradientSePsiPerM, 9);
      }
      expect(b.best.jumps[0]!.deltaPsi).toBeCloseTo(a.best.jumps[0]!.deltaPsi, 8);
      expect(b.best.bic).toBeCloseTo(a.best.bic, 8);
    }
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* Verificación independiente por fuerza bruta                                                                   */
/* ------------------------------------------------------------------------------------------------------------- */

/** Resuelve A·x = b por eliminación gaussiana con pivoteo parcial. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

/** RSS por regresión con matriz de diseño explícita y ecuaciones normales (z centrada). */
function bruteRss(z: number[], p: number[], cuts: number[], mode: 'common' | 'independent'): number {
  const n = z.length;
  const seg = z.map((_, i) => cuts.filter((c) => i >= c).length);
  const nSeg = cuts.length + 1;
  const zc = z.reduce((s, v) => s + v, 0) / n;
  const cols: number[][] = [];
  if (mode === 'common') {
    for (let j = 0; j < nSeg; j++) cols.push(z.map((_, i) => (seg[i] === j ? 1 : 0)));
    cols.push(z.map((v) => v - zc));
  } else {
    for (let j = 0; j < nSeg; j++) {
      cols.push(z.map((_, i) => (seg[i] === j ? 1 : 0)));
      cols.push(z.map((v, i) => (seg[i] === j ? v - zc : 0)));
    }
  }
  const m = cols.length;
  const XtX = cols.map((ci) => cols.map((cj) => ci.reduce((s, v, i) => s + v * cj[i]!, 0)));
  const Xty = cols.map((ci) => ci.reduce((s, v, i) => s + v * p[i]!, 0));
  const beta = solve(XtX, Xty);
  let rss = 0;
  for (let i = 0; i < n; i++) {
    let yh = 0;
    for (let c = 0; c < m; c++) yh += beta[c]! * cols[c]![i]!;
    rss += (p[i]! - yh) ** 2;
  }
  return rss;
}

describe('búsqueda exhaustiva vs. fuerza bruta independiente', () => {
  // datos con profundidades repetidas y un salto; LCG determinista
  let seed = 12345;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296 - 0.5;
  };
  const z: number[] = [];
  const p: number[] = [];
  for (let i = 0; i < 15; i++) {
    z.push(100 + 3 * i);
    p.push(5000 + 1.4 * (z[i]! - 100) + (i >= 9 ? 25 : 0) + 4 * rnd());
  }
  z[5] = z[4]!; // repetidas
  z[6] = z[7]!;

  for (const mode of ['common', 'independent'] as const) {
    it(`RSS mínimo por k coincide en modo ${mode} (k = 0..3, minPoints = 3, quiebres solo entre profundidades distintas)`, () => {
      const sug = suggestCompartments(z, p, { mode, maxBreaks: 3, minPoints: 3, minDeltaBic: -Infinity });
      const n = z.length;
      const sortedIdx = z.map((_, i) => i).sort((a, b) => z[a]! - z[b]! || a - b);
      const zs = sortedIdx.map((i) => z[i]!);
      const ps = sortedIdx.map((i) => p[i]!);
      const cand: number[] = [];
      for (let j = 1; j < n; j++) if (zs[j]! > zs[j - 1]!) cand.push(j);
      for (const r of sug.byBreakCount) {
        // todas las combinaciones válidas de k quiebres
        let best = Infinity;
        const rec = (start: number, left: number, chosen: number[]): void => {
          if (left === 0) {
            const bounds = [0, ...chosen, n];
            for (let i = 0; i + 1 < bounds.length; i++) {
              if (bounds[i + 1]! - bounds[i]! < 3) return;
              if (mode === 'independent' && zs[bounds[i + 1]! - 1] === zs[bounds[i]!]) return;
            }
            best = Math.min(best, bruteRss(zs, ps, chosen, mode));
            return;
          }
          for (const c of cand) if (c > start || (chosen.length === 0 && c >= 0)) {
            if (chosen.length > 0 && c <= chosen[chosen.length - 1]!) continue;
            rec(c, left - 1, [...chosen, c]);
          }
        };
        rec(0, r.k, []);
        expect(r.fit.rss).toBeCloseTo(best, 6);
        expect(Number.isFinite(best)).toBe(true);
      }
      expect(sug.byBreakCount.map((r) => r.k)).toEqual([0, 1, 2, 3]);
    });
  }
});

/* ------------------------------------------------------------------------------------------------------------- */
/* Datos reales del TP                                                                                           */
/* ------------------------------------------------------------------------------------------------------------- */

const zoneD = TP_MDT_POINTS.filter((q) => q.zone === 'D');
const zoneB = TP_MDT_POINTS.filter((q) => q.zone === 'B');
const dz = zoneD.map((q) => q.depthM);
const dp = zoneD.map((q) => q.pressurePsi);

describe('TP, zona D (31 pruebas)', () => {
  it('common: exactamente dos quiebres, entre 8070,95|8075,25 y 8103,13|8114,45', () => {
    expect(zoneD).toHaveLength(31);
    const sug = suggestCompartments(dz, dp, { mode: 'common' });
    expect(sug.selectedK).toBe(2);
    const [b1, b2] = sug.best.breaksM as [number, number];
    expect(b1).toBeCloseTo((8070.9546 + 8075.2493) / 2, 4);
    expect(b2).toBeCloseTo((8103.1293 + 8114.4466) / 2, 4);
    expect(sug.best.compartments.map((c) => c.n)).toEqual([12, 12, 7]);
    expect(sug.best.jumps.map((j) => j.depthM)).toEqual([b1, b2]);

    // gradiente común (numpy): ρ = 1,2804 ± 0,0261 g/cm³ (agua salada), rms 3,849 psi
    const c = sug.best.common!;
    expect(c.densityGPerCm3).toBeCloseTo(1.2804, 3);
    expect(c.densitySeGPerCm3).toBeCloseTo(0.02612, 4);
    expect(c.fluid).toBe('water');
    expect(sug.best.rmsPsi).toBeCloseTo(3.8487, 3);
    expect(sug.best.rss).toBeCloseTo(459.178, 2);
    // saltos de offset (numpy): 45,698 y 23,148 psi, con SE 2,877 y 2,244 psi
    expect(sug.best.jumps[0]!.deltaPsi).toBeCloseTo(45.698, 2);
    expect(sug.best.jumps[1]!.deltaPsi).toBeCloseTo(23.148, 2);
    expect(sug.best.jumps[0]!.deltaSePsi).toBeCloseTo(2.8768, 3);
    expect(sug.best.jumps[1]!.deltaSePsi).toBeCloseTo(2.2441, 3);
    // BIC por k (numpy): 168,772; 143,384; 97,295; 88,788 → el cuarto paso (ΔBIC = 8,5) no alcanza 10
    expect(sug.byBreakCount.map((r) => r.bic)).toEqual(sug.byBreakCount.map((r) => r.fit.bic));
    const bics = sug.byBreakCount.map((r) => r.bic);
    [168.772, 143.384, 97.295, 88.788].forEach((v, i) => expect(bics[i]).toBeCloseTo(v, 2));
    expect(bics[2]! - bics[3]!).toBeLessThan(10);
    expect(bics[1]! - bics[2]!).toBeGreaterThan(10);
    // k = 0 reproduce la densidad aparente de la regresión zonal (1,687 g/cm³, no física)
    expect(sug.byBreakCount[0]!.fit.compartments[0]!.densityGPerCm3).toBeCloseTo(1.6868, 3);
    expect(sug.byBreakCount[0]!.fit.compartments[0]!.fluid).toBeNull();
    // los índices enlazan con los datos originales
    const all = sug.best.compartments.flatMap((q) => q.indices).sort((a, b) => a - b);
    expect(all).toEqual(zoneD.map((_, i) => i));
  });

  it('independent (máx. 3 quiebres): fija lo que da el motor, contrastado con numpy', () => {
    // BIC (numpy): k0 168,77; k1 129,29; k2 95,54; k3 74,36 (agrega 8008,94|8025,73). Todos los pasos mejoran ≥ 10:
    // con rectas independientes el modelo es más flexible y sube hasta el tope de quiebres pedido.
    const sug = suggestCompartments(dz, dp, { mode: 'independent' });
    const bics = sug.byBreakCount.map((r) => r.bic);
    [168.772, 129.288, 95.544, 74.363].forEach((v, i) => expect(bics[i]).toBeCloseTo(v, 2));
    expect(sug.selectedK).toBe(3);
    const mids = [(8008.94 + 8025.7254) / 2, (8070.9546 + 8075.2493) / 2, (8103.1293 + 8114.4466) / 2];
    sug.best.breaksM.forEach((v, i) => expect(v).toBeCloseTo(mids[i]!, 4));
    // los dos quiebres de common siguen presentes en k = 2: mismo conjunto que el de gradiente común
    const k2 = sug.byBreakCount[2]!.fit;
    expect(k2.breaksM[0]).toBeCloseTo((8070.9546 + 8075.2493) / 2, 4);
    expect(k2.breaksM[1]).toBeCloseTo((8103.1293 + 8114.4466) / 2, 4);
    // densidades por compartimento con k = 2 (numpy): 1,2994 ± 0,0324; 1,0548 ± 0,0747; 0,9070 ± 0,105
    const ro = k2.compartments.map((c) => c.densityGPerCm3);
    [1.2994, 1.0548, 0.907].forEach((v, i) => expect(ro[i]).toBeCloseTo(v, 3));
    const se = k2.compartments.map((c) => c.densitySeGPerCm3);
    [0.0324, 0.0747, 0.105].forEach((v, i) => expect(se[i]).toBeCloseTo(v, 3));
    expect(k2.compartments.map((c) => c.fluid)).toEqual(['water', 'water', 'oil']);
    // saltos a la profundidad del quiebre (numpy): +49,55 y +34,59 psi, SE 3,225 y 2,726 psi
    expect(k2.jumps[0]!.deltaPsi).toBeCloseTo(49.551, 2);
    expect(k2.jumps[1]!.deltaPsi).toBeCloseTo(34.593, 2);
    expect(k2.jumps[0]!.deltaSePsi).toBeCloseTo(3.225, 2);
    expect(k2.jumps[1]!.deltaSePsi).toBeCloseTo(2.7258, 3);
    expect(k2.rss).toBeCloseTo(347.723, 2);
    // k = 3 (numpy): 5 / 7 / 12 / 7 pruebas; ρ = 0,989; 1,473; 1,055; 0,907
    expect(sug.best.compartments.map((c) => c.n)).toEqual([5, 7, 12, 7]);
    [0.9887, 1.4728, 1.0548, 0.907].forEach((v, i) => expect(sug.best.compartments[i]!.densityGPerCm3).toBeCloseTo(v, 3));
  });

  it('fitCompartments con los dos quiebres de la usuaria reproduce el ajuste sugerido y es invariante a puntos desordenados', () => {
    const sug = suggestCompartments(dz, dp, { mode: 'common' });
    const rev = [...dz.keys()].reverse();
    const fit = fitCompartments(
      rev.map((i) => dz[i]!),
      rev.map((i) => dp[i]!),
      [8073.1, 8108.8],
      'common',
    );
    expect(fit.rss).toBeCloseTo(sug.best.rss, 9);
    expect(fit.common!.densityGPerCm3).toBeCloseTo(sug.best.common!.densityGPerCm3, 12);
    // los índices originales se refieren al arreglo invertido que se pasó
    const first = fit.compartments[0]!.indices;
    expect(first.every((i) => rev[i]! < 12)).toBe(true);
  });

  it('invariante a trasladar profundidades y presiones (datos reales)', () => {
    const a = suggestCompartments(dz, dp, { mode: 'common' });
    const b = suggestCompartments(
      dz.map((v) => v - 7000),
      dp.map((v) => v - 15000),
      { mode: 'common' },
    );
    expect(b.selectedK).toBe(2);
    expect(b.best.common!.densityGPerCm3).toBeCloseTo(a.best.common!.densityGPerCm3, 9);
    expect(b.best.jumps[0]!.deltaPsi).toBeCloseTo(a.best.jumps[0]!.deltaPsi, 8);
    expect(b.best.breaksM[1]! + 7000).toBeCloseTo(a.best.breaksM[1]!, 8);
  });
});

describe('TP, zona B (25 pruebas)', () => {
  it('no hay compartimentos: k = 0 en common (ΔBIC = 8,3) e independent (ΔBIC = 5,8)', () => {
    const bz = zoneB.map((q) => q.depthM);
    const bp = zoneB.map((q) => q.pressurePsi);
    expect(zoneB).toHaveLength(25);
    const common = suggestCompartments(bz, bp, { mode: 'common' });
    expect(common.selectedK).toBe(0);
    // numpy: BIC k0 65,935; k1 57,649 (quiebre 7748,35|7760,61); ρ = 0,9505 ± 0,0095 g/cm³ (petróleo/agua dulce)
    expect(common.byBreakCount[0]!.bic).toBeCloseTo(65.935, 2);
    expect(common.byBreakCount[1]!.bic).toBeCloseTo(57.649, 2);
    expect(common.byBreakCount[1]!.fit.breaksM[0]).toBeCloseTo((7748.3543 + 7760.6134) / 2, 4);
    expect(common.byBreakCount[1]!.fit.jumps[0]!.deltaPsi).toBeCloseTo(7.257, 2);
    expect(common.best.common!.densityGPerCm3).toBeCloseTo(0.9505, 3);
    expect(common.best.common!.densitySeGPerCm3).toBeCloseTo(0.00948, 4);
    const ind = suggestCompartments(bz, bp, { mode: 'independent' });
    expect(ind.selectedK).toBe(0);
    expect(ind.byBreakCount[1]!.bic).toBeCloseTo(60.09, 2);
  });
});

describe('robustez', () => {
  it('menos de 2·minPoints pruebas: k = 0 sin error', () => {
    const sug = suggestCompartments([8000, 8010, 8020, 8030, 8040], [100, 110, 120, 140, 150], { mode: 'common' });
    expect(sug.selectedK).toBe(0);
    expect(sug.byBreakCount).toHaveLength(1);
    expect(sug.best.compartments).toHaveLength(1);
    expect(sug.best.n).toBe(5);
  });

  it('menos de minPoints pruebas, una prueba o ninguna: sin NaN en el BIC ni excepciones', () => {
    const two = suggestCompartments([8000, 8010], [100, 110], { mode: 'independent' });
    expect(two.selectedK).toBe(0);
    expect(Number.isFinite(two.best.bic)).toBe(true);
    expect(two.best.compartments[0]!.gradientSePsiPerM).toBeNaN(); // n_j ≤ 2: sin SE
    const one = suggestCompartments([8000], [100], { mode: 'independent' });
    expect(one.best.compartments[0]!.gradientPsiPerM).toBeNaN(); // una sola profundidad: sin pendiente
    expect(one.best.compartments[0]!.fluid).toBeNull();
    expect(Number.isFinite(one.best.bic)).toBe(true);
    const none = suggestCompartments([], [], { mode: 'common' });
    expect(none.best.compartments).toHaveLength(0);
    expect(none.best.n).toBe(0);
    expect(none.best.bic).toBe(0);
    expect(fitCompartments([NaN], [1], [], 'common').compartments).toHaveLength(0);
  });

  it('profundidades repetidas: no se proponen quiebres entre pruebas a la misma profundidad', () => {
    // dos pruebas por profundidad; el salto verdadero está entre 8020 y 8030
    const z = [8000, 8000, 8010, 8010, 8020, 8020, 8030, 8030, 8040, 8040, 8050, 8050];
    const p = z.map((zi, i) => 19000 + GRAD_WATER * (zi - 8000) + (zi >= 8030 ? 40 : 0) + (i % 2 ? 0.01 : -0.01));
    for (const mode of ['common', 'independent'] as const) {
      const sug = suggestCompartments(z, p, { mode, minPoints: 2 });
      expect(sug.selectedK).toBe(1);
      expect(sug.best.breaksM[0]).toBeCloseTo(8025, 9);
      // ningún quiebre cae sobre una profundidad con pruebas
      for (const b of sug.byBreakCount.flatMap((r) => r.fit.breaksM)) expect(z.includes(b)).toBe(false);
    }
  });

  it('arrays con NaN/Infinity: se descartan y se informan sus índices originales', () => {
    const { z, p } = twoWaterCompartments(0.05);
    const zz = [...z];
    const pp = [...p];
    zz.splice(3, 0, NaN);
    pp.splice(3, 0, 19000);
    zz.splice(10, 0, 8100);
    pp.splice(10, 0, Infinity);
    pp.splice(0, 0, NaN);
    zz.splice(0, 0, 7999);
    const sug = suggestCompartments(zz, pp, { mode: 'common' });
    expect(sug.best.n).toBe(24);
    expect(sug.best.discardedIndices).toEqual([0, 4, 11]);
    expect(sug.selectedK).toBe(1);
    const used = sug.best.compartments.flatMap((c) => c.indices);
    for (const i of sug.best.discardedIndices) expect(used.includes(i)).toBe(false);
    // los índices recuperan las pruebas originales
    for (const c of sug.best.compartments) for (const i of c.indices) expect(Number.isFinite(zz[i]) && Number.isFinite(pp[i])).toBe(true);
  });

  it('entradas desordenadas dan el mismo resultado; el orden es estable ante empates de profundidad', () => {
    const { z, p } = twoWaterCompartments(0.05);
    const perm = z.map((_, i) => (i * 7) % 24); // 7 y 24 son coprimos: permutación
    const sug1 = suggestCompartments(z, p, { mode: 'common' });
    const sug2 = suggestCompartments(
      perm.map((i) => z[i]!),
      perm.map((i) => p[i]!),
      { mode: 'common' },
    );
    expect(sug2.selectedK).toBe(sug1.selectedK);
    expect(sug2.best.rss).toBeCloseTo(sug1.best.rss, 9);
    expect(sug2.best.breaksM[0]).toBeCloseTo(sug1.best.breaksM[0]!, 9);
    // empates: mismo z, los índices originales salen en orden creciente
    const tie = fitCompartments([8000, 8000, 8000, 8010], [1, 2, 3, 4], [], 'common');
    expect(tie.compartments[0]!.indices).toEqual([0, 1, 2, 3]);
    const tie2 = fitCompartments([8010, 8000, 8000, 8000], [4, 1, 2, 3], [], 'common');
    expect(tie2.compartments[0]!.indices).toEqual([1, 2, 3, 0]);
  });

  it('quiebres inválidos se descartan y se informan', () => {
    const { z, p } = twoWaterCompartments(0);
    const good = (z[11]! + z[12]!) / 2;
    // fuera de rango, duplicado, no finito, dos quiebres sin pruebas entre medio
    const fit = fitCompartments(z, p, [7000, good, good, NaN, 9000, good + 1], 'common');
    const reasons = fit.invalidBreaks.map((b) => b.reason).sort();
    expect(fit.compartments.length).toBeGreaterThanOrEqual(2);
    expect(reasons).toContain('not-finite');
    expect(reasons).toContain('duplicate');
    expect(reasons).toContain('empty-compartment');
    // los quiebres válidos conservados dejan compartimentos no vacíos
    for (const c of fit.compartments) expect(c.n).toBeGreaterThan(0);
    expect(fit.breaksM.length).toBe(fit.compartments.length - 1);

    // independent: un compartimento con una sola profundidad no define recta → se elimina el quiebre que lo limita por arriba
    const z2 = [8000, 8010, 8020, 8030, 8030, 8040, 8050];
    const p2 = z2.map((zi) => 100 + 1.4 * (zi - 8000));
    const f2 = fitCompartments(z2, p2, [8025, 8035], 'independent'); // compartimento intermedio: 8030, 8030
    expect(f2.invalidBreaks.map((b) => b.reason)).toEqual(['degenerate-compartment']);
    expect(f2.invalidBreaks[0]!.depthM).toBe(8025);
    expect(f2.breaksM).toEqual([8035]);
    // en common ese compartimento (una profundidad) es válido
    const f3 = fitCompartments(z2, p2, [8025, 8035], 'common');
    expect(f3.invalidBreaks).toHaveLength(0);
    expect(f3.compartments.map((c) => c.n)).toEqual([3, 2, 2]);
  });

  it('una profundidad de quiebre asigna a «abajo» solo z > quiebre', () => {
    const z = [8000, 8010, 8020, 8030, 8040, 8050];
    const p = [1, 2, 3, 4, 5, 6];
    const fit = fitCompartments(z, p, [8020], 'common');
    expect(fit.compartments.map((c) => c.n)).toEqual([3, 3]); // 8020 queda arriba
  });

  it('RSS = 0 y n ≤ p: BIC finito, SE NaN en lugar de excepciones', () => {
    const fit = fitCompartments([8000, 8010, 8020, 8030], [1, 2, 3, 4], [8015], 'independent'); // 2 + 2 = p = 4 = n
    expect(fit.nParams).toBe(4);
    expect(Number.isFinite(fit.bic)).toBe(true);
    expect(fit.sigmaPsi).toBeNaN();
    expect(fit.jumps[0]!.deltaSePsi).toBeNaN();
  });
});

describe('opciones y entradas mal formadas (revisión independiente)', () => {
  const z = Array.from({ length: 12 }, (_, i) => 3000 + 2 * i);
  const p = z.map((zi, i) => 4500 + 1.05 * PSI_PER_M_PER_G_CM3 * (zi - 3000) + (i >= 6 ? 50 : 0));

  it('opciones NaN usan los valores por defecto', () => {
    const sug = suggestCompartments(z, p, { mode: 'common', maxBreaks: Number.NaN, minPoints: Number.NaN, minDeltaBic: Number.NaN });
    expect(sug.maxBreaksRequested).toBe(3);
    expect(sug.best.compartments.every((c) => c.n >= 3)).toBe(true);
    expect(sug.best.breaksM).toHaveLength(1);
  });

  it('con largos distintos, la cola sin pareja se informa como descartada', () => {
    const fit = fitCompartments([...z, 3030, 3032], p, [], 'common');
    expect(fit.n).toBe(12);
    expect(fit.discardedIndices).toEqual([12, 13]);
  });
});
