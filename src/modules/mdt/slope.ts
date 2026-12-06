/**
 * Pendiente de un gradiente MDT fijada a la densidad de un fluido.
 * La recta sigue siendo y = a + b·x (profundidad en m, presión en la unidad de la serie).
 * Mover un extremo desplaza la ordenada y deja b quieto.
 */
import type { TrendPoint } from '../../core/trends';
import { conversionCoefficients, type UnitId } from '../../core/units';
import { psiPerMFromDensity } from '../../petro/pressure';
import type { Fluid } from './model';

/** Densidades de referencia dentro del rango de cada fluido (g/cm³). */
export const PINNED_FLUID_DENSITY: Readonly<Record<Fluid, number>> = {
  gas: 0.2,
  oil: 0.75,
  water: 1.05,
};

/** Pendiente dy/dx en la unidad de presión de la serie, por metro de profundidad. */
export function fluidSlopePerMetre(densityGcm3: number, yUnit: string): number | null {
  if (!Number.isFinite(densityGcm3)) return null;
  const psiPerM = psiPerMFromDensity(densityGcm3);
  if (yUnit === 'psi') return psiPerM;
  try {
    const [scale] = conversionCoefficients('psi', yUnit as UnitId);
    return Number.isFinite(scale) ? scale * psiPerM : null;
  } catch {
    return null;
  }
}

/**
 * Dos puntos del tramo con la pendiente pedida, anclados en la presión que la recta vigente
 * tiene en el medio del tramo. Null si el tramo no tiene largo.
 */
export function manualAtSlope(span: readonly [number, number], yAt: (x: number) => number, slope: number): [TrendPoint, TrendPoint] | null {
  const x0 = Math.min(span[0], span[1]);
  const x1 = Math.max(span[0], span[1]);
  if (!(x1 > x0) || !Number.isFinite(slope)) return null;
  const mid = (x0 + x1) / 2;
  const yMid = yAt(mid);
  if (!Number.isFinite(yMid)) return null;
  return [
    { x: x0, y: yMid + slope * (x0 - mid) },
    { x: x1, y: yMid + slope * (x1 - mid) },
  ];
}

/** Fluido cuya densidad de referencia reproduce esta pendiente, o null si no coincide. */
export function fluidOfPinnedSlope(slope: number | undefined, yUnit: string): Fluid | null {
  if (slope == null || !Number.isFinite(slope)) return null;
  const fluids = Object.keys(PINNED_FLUID_DENSITY) as Fluid[];
  for (const fluid of fluids) {
    const expected = fluidSlopePerMetre(PINNED_FLUID_DENSITY[fluid], yUnit);
    if (expected != null && Math.abs(expected - slope) <= 1e-6 * Math.max(1, Math.abs(expected))) return fluid;
  }
  return null;
}
