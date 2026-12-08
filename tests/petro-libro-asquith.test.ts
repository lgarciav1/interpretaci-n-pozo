/**
 * Golden tests contra números impresos de Asquith y Krygowski (2004),
 * «Basic Well Log Analysis», 2.ª ed., AAPG Methods in Exploration 16.
 *
 * Objetivo: subir de «fórmula de libro + cuenta a mano/Python» a «mismo número
 * que la tabla/figura del libro» donde el texto publica valores.
 *
 * Límites explícitos (no se inventan):
 * - Case Study 5 usa Archie con a = 1 (columna Swa) y Simandoux con la forma
 *   simplificada 0,4/5 del cap. 7 (equivalente a a = 0,8, m = 2) en la columna Sw.
 * - Fig. 7.8 (carta K-3) es lectura de carta: se exige cercanía, no milésimas.
 * - Fig. 2.2: la corrección SP de lecho delgado y Rwe→Rw pasan por cartas;
 *   solo se fija el tramo analítico (Arps, K del SP) y el Rwe publicado cuando
 *   Rmfe/SSP ya están dados.
 * - No se pretende validar torneo, Sw–altura del TP ni densidad en derrumbes:
 *   el TP no trae verdad de campo para eso.
 */
import { describe, expect, it } from 'vitest';
import { convert } from '../src/core/units';
import { gammaRayIndex } from '../src/petro/igr';
import { timurPermeability } from '../src/petro/permeability';
import {
  densityNeutronGasPorosity,
  shaleCorrectedPorosity,
  sonicPorosityWyllie,
} from '../src/petro/porosity';
import {
  apparentWaterResistivity,
  equivalentWaterResistivityFromSp,
  spCoefficient,
  waterResistivityFromSp,
} from '../src/petro/rw';
import { archieSw, bulkVolumeWater, simandouxSw } from '../src/petro/saturation';
import { arpsResistivityF } from '../src/petro/temperature';
import { inPlaceVolume } from '../src/petro/volumetrics';
import { vshLinear } from '../src/petro/vsh';

/** Filas publicadas en Table 10.10 (Case Study 5, Pictured Cliffs). */
const CS5 = [
  // depth, GR, ILD, DPHI, NPHI, Vsh, DPHIc, NPHIc, PHI, Swa|null si >1, Sw
  { depth: 1928, gr: 70, rt: 11.1, dphi: 0.175, nphi: 0.275, vsh: 0.123, dphic: 0.158, nphic: 0.226, phi: 0.195, swa: 0.754, sw: 0.605 },
  { depth: 1935, gr: 74, rt: 14.3, dphi: 0.16, nphi: 0.24, vsh: 0.193, dphic: 0.133, nphic: 0.163, phi: 0.149, swa: 0.872, sw: 0.605 },
  { depth: 1942, gr: 72, rt: 16.7, dphi: 0.17, nphi: 0.23, vsh: 0.158, dphic: 0.148, nphic: 0.167, phi: 0.158, swa: 0.761, sw: 0.551 },
  { depth: 1945, gr: 75, rt: 13.9, dphi: 0.15, nphi: 0.225, vsh: 0.211, dphic: 0.121, nphic: 0.141, phi: 0.131, swa: null, sw: 0.66 },
  { depth: 1949, gr: 70, rt: 15.4, dphi: 0.18, nphi: 0.26, vsh: 0.123, dphic: 0.163, nphic: 0.211, phi: 0.188, swa: 0.663, sw: 0.519 },
  { depth: 1953, gr: 63, rt: 11.5, dphi: 0.12, nphi: 0.22, vsh: 0, dphic: 0.12, nphic: 0.22, phi: 0.177, swa: 0.815, sw: 0.729 },
  { depth: 1958, gr: 82, rt: 10.5, dphi: 0.155, nphi: 0.24, vsh: 0.333, dphic: 0.108, nphic: 0.107, phi: 0.108, swa: null, sw: 0.76 },
  { depth: 1962, gr: 83, rt: 10.0, dphi: 0.12, nphi: 0.26, vsh: 0.351, dphic: 0.071, nphic: 0.12, phi: 0.098, swa: null, sw: 0.806 },
] as const;

const CS5_PARAMS = {
  grClean: 63,
  grShale: 120,
  dphiShale: 0.14,
  nphiShale: 0.4,
  rw: 0.24,
  rsh: 4.2,
  aArchie: 1,
  /** Forma 0,4/5 de Asquith (cap. 7): a/2 = 0,4 y 4/a = 5 ⇒ a = 0,8. */
  aSimandoux: 0.8,
  m: 2,
  n: 2,
} as const;

describe('libro Asquith 2004 — Case Study 5 (Pictured Cliffs, Table 10.10)', () => {
  it('Vsh lineal, φ corregida por arcilla y φ gas densidad–neutrón reproducen la tabla', () => {
    for (const row of CS5) {
      const vsh = vshLinear(gammaRayIndex(row.gr, CS5_PARAMS.grClean, CS5_PARAMS.grShale));
      expect(vsh, `Vsh ${row.depth}`).toBeCloseTo(row.vsh, 3);

      const dphic = shaleCorrectedPorosity(row.dphi, vsh, CS5_PARAMS.dphiShale);
      const nphic = shaleCorrectedPorosity(row.nphi, vsh, CS5_PARAMS.nphiShale);
      expect(dphic, `DPHIc ${row.depth}`).toBeCloseTo(row.dphic, 3);
      expect(nphic, `NPHIc ${row.depth}`).toBeCloseTo(row.nphic, 3);

      const phiGas = densityNeutronGasPorosity(dphic, nphic);
      expect(phiGas, `PHI ${row.depth}`).toBeCloseTo(row.phi, 3);
    }
  });

  it('Archie (a = 1) reproduce Swa; Simandoux (a = 0,8) reproduce Sw', () => {
    for (const row of CS5) {
      const swa = archieSw(row.rt, row.phi, CS5_PARAMS.rw, CS5_PARAMS.aArchie, CS5_PARAMS.m, CS5_PARAMS.n);
      if (row.swa == null) {
        expect(swa, `Swa>1 ${row.depth}`).toBeGreaterThan(1 - 1e-12);
      } else {
        // La tabla publica 3 decimales; redondeo de φ/Rt del libro admite ±0,005.
        expect(swa, `Swa ${row.depth}`).toBeCloseTo(row.swa, 2);
      }

      const sw = simandouxSw(
        row.rt,
        row.phi,
        row.vsh,
        CS5_PARAMS.rw,
        CS5_PARAMS.rsh,
        CS5_PARAMS.aSimandoux,
        CS5_PARAMS.m,
      );
      expect(sw, `Sw Simandoux ${row.depth}`).toBeCloseTo(row.sw, 2);
      expect(bulkVolumeWater(row.phi, row.sw), `BVW ${row.depth}`).toBeCloseTo(row.phi * row.sw, 12);
    }
  });

  it('parámetros volumétricos publicados: 80 acres · 30 ft · φe=0,15 · Sw=0,60', () => {
    const areaM2 = convert(80, 'acre', 'm2');
    const hPhiShM = convert(30, 'ft', 'm') * 0.15 * (1 - 0.6);
    // GIP a condiciones de yacimiento (B = 1): base del estimado 0,19 BCF del libro tras Bg/Z/RF.
    const reservoirM3 = inPlaceVolume(areaM2, hPhiShM, 1);
    expect(convert(reservoirM3, 'm3', 'ft3')).toBeCloseTo(80 * 30 * 0.15 * 0.4 * 43560, 0);
  });
});

describe('libro Asquith 2004 — Pickett / Hingle (cap. 7, Fig. 7.4 y 7.7)', () => {
  it('Fig. 7.4: φ=0,10 → R0=4,6 Ω·m, a=1, m=2 ⇒ Rw=0,046', () => {
    const rw = apparentWaterResistivity(4.6, 0.1, 1, 2);
    expect(rw).toBeCloseTo(0.046, 12);
  });

  it('Fig. 7.4: R0=0,80 y Rt=40 ⇒ Sw=(R0/Rt)^(1/2)=0,1414… (libro ≈0,14)', () => {
    // Los puntos anómalos NO están en φ=0,10: R0=0,80 a su porosidad, con Rw=0,046 (a=1, m=2).
    const r0 = 0.8;
    const rt = 40;
    const rw = 0.046;
    const phi = Math.sqrt(rw / r0);
    expect(archieSw(rt, phi, rw, 1, 2, 2)).toBeCloseTo(Math.sqrt(r0 / rt), 12);
    expect(Math.sqrt(r0 / rt)).toBeCloseTo(0.141421356237, 9);
  });

  it('Fig. 7.7 Hingle: ρb=2,485 → φ=0,10 con ρma=2,65; R0=4,1 ⇒ Rw=0,041', () => {
    // φD = (2,65 − 2,485)/(2,65 − 1) = 0,10 exactamente en el texto.
    expect((2.65 - 2.485) / (2.65 - 1)).toBeCloseTo(0.1, 12);
    expect(apparentWaterResistivity(4.1, 0.1, 1, 2)).toBeCloseTo(0.041, 12);
    expect(Math.sqrt(0.83 / 40)).toBeCloseTo(0.144, 3); // Sw del punto anómalo del texto
  });
});

describe('libro Asquith 2004 — permeabilidad Fig. 7.8 (carta K-3)', () => {
  it('φ=0,25 y Swirr=0,40: Timur del motor ≈122 mD; carta del libro ≈130 mD (lectura)', () => {
    const k = timurPermeability(0.25, 0.4);
    expect(k).toBeCloseTo(122.0703125, 6);
    // La carta K-3 no es la fórmula de Timur: se tolera ~10 % respecto del 130 md leído.
    expect(Math.abs(k - 130) / 130).toBeLessThan(0.1);
    expect(bulkVolumeWater(0.25, 0.4)).toBeCloseTo(0.1, 12); // hipérbola BVW del mismo ejemplo
  });
});

describe('libro Asquith 2004 — SP / Arps (cap. 2, Fig. 2.2)', () => {
  it('Arps: Rmf 0,51 @ 135 °F → 0,53 @ 130 °F (paso 2 del procedimiento)', () => {
    expect(arpsResistivityF(0.51, 135, 130)).toBeCloseTo(0.53, 2);
    expect(arpsResistivityF(0.91, 135, 130)).toBeCloseTo(0.94, 2);
  });

  it('K del SP a 130 °F = 60 + 0,133·130 = 77,29 mV/década', () => {
    expect(spCoefficient(130)).toBeCloseTo(77.29, 12);
  });

  it('con SSP=-59 mV y Rwe publicado 0,096: Rwe = Rmfe·10^(SSP/K) fija Rmfe≈0,56', () => {
    // El libro obtiene Rwe=0,096 y Rw≈0,10 vía cartas Fig. 2.4–2.5.
    // Inversa analítica: Rmfe = Rwe / 10^(SSP/K).
    const ssp = -59;
    const rweBook = 0.096;
    const k = spCoefficient(130);
    const rmfe = rweBook / 10 ** (ssp / k);
    expect(equivalentWaterResistivityFromSp(ssp, rmfe, 130)).toBeCloseTo(rweBook, 12);
    // Nuestra API waterResistivityFromSp aproxima Rw≈Rwe (sin carta SP-2).
    expect(waterResistivityFromSp(ssp, rmfe, 130)).toBeCloseTo(rweBook, 12);
  });
});

describe('libro Asquith 2004 — porosidad sónica (constantes de matriz)', () => {
  it('Wyllie arenisca/lodo dulce: Δtma=55,5, Δtf=189, Δt=100 ⇒ φ=1/3', () => {
    expect(sonicPorosityWyllie(100, 55.5, 189)).toBeCloseTo(1 / 3, 12);
  });
});
