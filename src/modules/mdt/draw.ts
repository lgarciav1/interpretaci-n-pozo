import { pointNumbers, type PointSet } from '../../core/pointSets';
import { conversionCoefficients, unitLabel } from '../../core/units';
import { PRESSURE_COLUMNS, PRESSURE_UNIT } from '../../io/pressures';
import type { Interpretation } from '../../core/interpretation';
import { rampColor, SEQUENTIAL_PALETTE } from '../../ui/curves';
import { formatNumber } from '../../ui/format';
import type { OverlayColorLegend, ViewerData } from '../../viewer/overlay';
import { MDT_OVERLAY_ID, minMobilityOf, PRESSURE_KIND, type DisplayUnit } from './model';

const COLORS = ['#3167aa', '#5d5eac', '#8557a3', '#a65490', '#bd5a75', '#c66858', '#bd772f'] as const;
const MISSING_COLOR = '#78818b';
const MISSING_LABEL = 'Sin dato';

export type MdtPointColor = 'fluid' | 'drawdown' | 'mobility';

/** Modo de color de los puntos (ajuste de vista en `project.display.overlays.mdt.pointColor`; Fluido por defecto). */
export function pointColorOf(settings: Readonly<Record<string, unknown>> | undefined): MdtPointColor {
  const v = settings?.['pointColor'];
  return v === 'drawdown' || v === 'mobility' ? v : 'fluid';
}

export function formatDrawdown(psi: number | undefined, unit: DisplayUnit): string {
  if (psi === undefined || !Number.isFinite(psi)) return MISSING_LABEL;
  const [factor] = conversionCoefficients(PRESSURE_UNIT, unit);
  return formatNumber(psi * factor, { significant: 4, grouping: false });
}

type DrawdownRange = readonly [min: number, max: number];
const ranges = new WeakMap<readonly PointSet[], DrawdownRange | null>();

/** Dominio en psi de todas las series de la pista, independiente del zoom, los topes y los descartes. */
function drawdownRange(sets: readonly PointSet[]): DrawdownRange | null {
  const cached = ranges.get(sets);
  if (cached !== undefined) return cached;
  let min = Infinity;
  let max = -Infinity;
  for (const set of sets) {
    if (set.kind !== PRESSURE_KIND) continue;
    const values = pointNumbers(set, PRESSURE_COLUMNS.drawdown);
    if (!values) continue;
    for (const value of values) {
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const range: DrawdownRange | null = min <= max ? [min, max] : null;
  ranges.set(sets, range);
  return range;
}

/** Un mismo dominio, paleta y formato para puntos, encabezado interactivo y figuras. */
export function drawdownScale(data: ViewerData, unit: DisplayUnit): {
  colorOf: (value: number | undefined) => string;
  legend: OverlayColorLegend;
} | null {
  if (pointColorOf(data.overlaySettings?.[MDT_OVERLAY_ID]) !== 'drawdown') return null;
  const range = drawdownRange(data.well.pointSets);
  const single = range !== null && range[0] === range[1];
  const middle = Math.floor(COLORS.length / 2);
  const colorOf = (value: number | undefined): string => {
    if (!range || value === undefined || !Number.isFinite(value)) return MISSING_COLOR;
    if (single) return COLORS[middle]!;
    const fraction = (value - range[0]) / (range[1] - range[0]);
    const index = Math.max(0, Math.min(COLORS.length - 1, Math.floor(fraction * COLORS.length)));
    return COLORS[index]!;
  };
  return {
    colorOf,
    legend: {
      title: `Drawdown (${unitLabel(unit)})`,
      colors: range ? (single ? [COLORS[middle]!] : COLORS) : [],
      minLabel: range ? formatDrawdown(range[0], unit) : '',
      maxLabel: range && !single ? formatDrawdown(range[1], unit) : '',
      missing: { label: MISSING_LABEL, color: MISSING_COLOR },
    },
  };
}

// ── Movilidad ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Rampa de movilidad: la viridis del crossplot (`SEQUENTIAL_PALETTE`), en su versión de arranque claro y sin el tramo
 * amarillo. Es una sola rampa para los dos temas porque la leyenda de la pista se resuelve sin tema (y la figura
 * exportada siempre es clara): así puntos, encabezado, panel y figura usan exactamente los mismos colores. Los
 * extremos quedan con contraste ≥ 2,5:1 sobre el fondo de pista claro (#fff) y oscuro (#111316). Bajo = violeta
 * (prueba dudosa), alto = verde.
 */
export const MOBILITY_RAMP: readonly string[] = SEQUENTIAL_PALETTE.dark.slice(1, 7);
export const MOBILITY_UNIT = 'mD/cP';
/** Gris neutro de «sin dato» (el mismo que en Drawdown). */
export const MOBILITY_MISSING_COLOR = MISSING_COLOR;

/** Dominio de la escala log en décadas enteras: 10^minExp … 10^maxExp mD/cP. */
export interface MobilityDomain {
  minExp: number;
  maxExp: number;
}

const MOBILITY_EXP_FLOOR = -3;
const MOBILITY_EXP_CEIL = 5;

/**
 * ¿Es una movilidad válida? Finita y ≥ 0: el 0 es una prueba seca (físicamente posible, va al extremo bajo); un
 * negativo o un no finito es un error de carga y se trata como «sin dato» en el color, los conteos y la tabla.
 */
export function isMobilityValue(v: number | undefined): v is number {
  return v !== undefined && Number.isFinite(v) && v >= 0;
}

/**
 * Dominio log de las movilidades (> 0 y finitas) y de los umbrales `extra` (la movilidad mínima, para que su marca
 * siempre caiga dentro de la barra), redondeado a décadas, con al menos dos décadas y acotado a 0,001–100 000 mD/cP.
 * null si no hay ninguna movilidad válida (`isMobilityValue`); si solo hay ceros, el dominio sale de la mínima.
 */
export function mobilityDomain(values: Iterable<number>, extra: Iterable<number> = []): MobilityDomain | null {
  let lo = Infinity;
  let hi = -Infinity;
  let any = false;
  const take = (v: number) => {
    if (!Number.isFinite(v) || v <= 0) return;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  };
  for (const v of values) {
    if (isMobilityValue(v)) any = true;
    take(v);
  }
  if (!any) return null;
  for (const v of extra) take(v);
  if (!(lo <= hi)) lo = hi = 1;
  const clampExp = (e: number) => Math.max(MOBILITY_EXP_FLOOR, Math.min(MOBILITY_EXP_CEIL, e));
  let minExp = clampExp(Math.floor(Math.log10(lo) + 1e-9));
  let maxExp = clampExp(Math.ceil(Math.log10(hi) - 1e-9));
  if (maxExp - minExp < 2) {
    const mid = (minExp + maxExp) / 2;
    minExp = clampExp(Math.floor(mid - 1));
    maxExp = clampExp(minExp + 2);
    minExp = Math.min(minExp, maxExp - 2);
  }
  return { minExp, maxExp };
}

/** Posición 0–1 de una movilidad en la escala log (acotada; un cero cae en el extremo bajo). */
export function mobilityPosition(value: number, domain: MobilityDomain): number {
  if (!(value > 0)) return 0;
  const t = (Math.log10(value) - domain.minExp) / (domain.maxExp - domain.minExp);
  return Math.max(0, Math.min(1, t));
}

/** Color de una movilidad; sin dato (ausente, no finita o negativa) o sin dominio → gris neutro. */
export function mobilityColor(value: number | undefined, domain: MobilityDomain | null): string {
  if (!domain || !isMobilityValue(value)) return MISSING_COLOR;
  return rampColor(mobilityPosition(value, domain), MOBILITY_RAMP);
}

/** Valores redondos de las décadas del dominio, para los ticks de la barra. */
export function mobilityDecades(domain: MobilityDomain): number[] {
  const out: number[] = [];
  for (let e = domain.minExp; e <= domain.maxExp; e++) out.push(Number(`1e${e}`));
  return out;
}

/** Rótulo de una movilidad o de una década: 0,01 · 1 · 1.000. */
export function formatMobility(value: number | undefined): string {
  if (!isMobilityValue(value)) return MISSING_LABEL;
  if (value > 0 && value < 1) return formatNumber(value, { significant: 2 });
  return formatNumber(value, value >= 100 ? { digits: 0 } : { significant: 3 });
}

const mobilityDomains = new WeakMap<readonly PointSet[], WeakMap<object, MobilityDomain | null>>();
const NO_INTERP = {};

/**
 * Dominio común de todas las series de presión del pozo (con sus movilidades mínimas): el mismo en la pista del
 * visor, en el encabezado y en el panel, para que un color signifique lo mismo en todos lados.
 */
export function wellMobilityDomain(sets: readonly PointSet[], interpretation: Readonly<Pick<Interpretation, 'pointSets'>> | undefined): MobilityDomain | null {
  const key = (interpretation?.pointSets as object | undefined) ?? NO_INTERP;
  let byInterp = mobilityDomains.get(sets);
  if (!byInterp) mobilityDomains.set(sets, (byInterp = new WeakMap()));
  const cached = byInterp.get(key);
  if (cached !== undefined) return cached;
  const values: number[] = [];
  const mins: number[] = [];
  for (const set of sets) {
    if (set.kind !== PRESSURE_KIND) continue;
    const mob = pointNumbers(set, PRESSURE_COLUMNS.mobility);
    if (!mob) continue;
    for (const v of mob) values.push(v);
    mins.push(minMobilityOf(interpretation?.pointSets?.[set.id]));
  }
  const domain = mobilityDomain(values, mins);
  byInterp.set(key, domain);
  return domain;
}

/** Muestras de la rampa para la leyenda segmentada del encabezado de la pista (contrato `OverlayColorLegend`). */
const LEGEND_SAMPLES = 24;

/** Escala de movilidad para la pista del visor: color por punto y leyenda del encabezado y de la figura. */
export function mobilityScale(data: ViewerData): {
  colorOf: (value: number | undefined) => string;
  domain: MobilityDomain | null;
  legend: OverlayColorLegend;
} | null {
  if (pointColorOf(data.overlaySettings?.[MDT_OVERLAY_ID]) !== 'mobility') return null;
  const domain = wellMobilityDomain(data.well.pointSets, data.interpretation);
  return {
    domain,
    colorOf: (value) => mobilityColor(value, domain),
    legend: {
      title: `Movilidad (${MOBILITY_UNIT})`,
      colors: domain ? Array.from({ length: LEGEND_SAMPLES }, (_, k) => rampColor((k + 0.5) / LEGEND_SAMPLES, MOBILITY_RAMP)) : [],
      minLabel: domain ? formatMobility(Number(`1e${domain.minExp}`)) : '',
      maxLabel: domain ? formatMobility(Number(`1e${domain.maxExp}`)) : '',
      missing: { label: MISSING_LABEL, color: MISSING_COLOR },
    },
  };
}

/**
 * Color de relleno de un punto según el modo elegido (Drawdown o Movilidad); null = color por fluido. Una sola
 * entrada para la pista, la leyenda y la figura exportada. `isMissing`: la prueba no tiene el dato; la pista la dibuja
 * como anillo hueco gris (en oscuro, un disco gris chico se confunde con los azules de la rampa).
 */
export function pointValueScale(data: ViewerData, unit: DisplayUnit): {
  colorOf: (set: PointSet, i: number) => string;
  isMissing: (set: PointSet, i: number) => boolean;
  legend: OverlayColorLegend;
} | null {
  const dd = drawdownScale(data, unit);
  if (dd) {
    const value = (set: PointSet, i: number) => pointNumbers(set, PRESSURE_COLUMNS.drawdown)?.[i];
    return {
      colorOf: (set, i) => dd.colorOf(value(set, i)),
      isMissing: (set, i) => !Number.isFinite(value(set, i)),
      legend: dd.legend,
    };
  }
  const mob = mobilityScale(data);
  if (mob) {
    const value = (set: PointSet, i: number) => pointNumbers(set, PRESSURE_COLUMNS.mobility)?.[i];
    return {
      colorOf: (set, i) => mob.colorOf(value(set, i)),
      isMissing: (set, i) => !mob.domain || !isMobilityValue(value(set, i)),
      legend: mob.legend,
    };
  }
  return null;
}
