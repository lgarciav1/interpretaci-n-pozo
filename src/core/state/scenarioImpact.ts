/**
 * Impacto de un escenario frente a la interpretación vigente (docs/decisiones/0098). Puro: sin React ni stores.
 *
 * Se comparan dos corridas completas del motor sobre el mismo pozo: la vigente (A) y la del escenario (B). No se
 * recalcula ninguna ecuación: se leen el sumario por zona (ZONE_SUMMARY y volumétrico, vía `extractSummary`), la
 * curva SW activa y las banderas NET_RES/NET_PAY de cada corrida.
 *
 * - Sw: media de Sw del pay (columna del sumario) y media de Sw de la zona completa, ponderada por espesor de muestra
 *   sobre las muestras con dato. La segunda aísla el efecto de un cambio de método del cambio de qué tramo es pay.
 * - Clasificación por muestra: pay (NET_PAY = 1), reservorio sin pay (NET_RES = 1), no reservorio (NET_RES = 0) o
 *   sin dato (NaN). Los tramos contiguos de la misma zona con el mismo par «antes → después» forman un intervalo.
 */
import type { SourceRef } from '../interpretation';
import { convertArray, type UnitId } from '../units';
import { layoutZones, sampleThickness, type Zone } from '../well';
import type { BasisMetrics, DecisionOutcomeRow } from './decisionReview';
import { compareCell, compareSummaries, extractSummary, type CompareCell, type SummaryRun } from './snapshotCompare';

export type SampleClass = 'pay' | 'res' | 'non' | 'nodata';

export const CLASS_LABEL: Readonly<Record<SampleClass, string>> = {
  pay: 'útil',
  res: 'permeable sin útil',
  non: 'no permeable',
  nodata: 'sin dato',
};

/** Lo que el impacto necesita de una corrida: salidas y la fuente elegida por puerto. */
export interface ImpactRun extends SummaryRun {
  sources?: Readonly<Record<string, SourceRef>>;
}

export interface ImpactCurveSource {
  id: string;
  unit?: UnitId;
  data: ArrayLike<number>;
}

export interface ClassChangeRun {
  zoneId: string | null;
  zoneName: string;
  start: number;
  /** Exclusivo. */
  end: number;
  top: number;
  base: number;
  thickness: number;
  from: SampleClass;
  to: SampleClass;
}

export interface ZoneImpact {
  key: string;
  name: string;
  total: boolean;
  netPay: CompareCell;
  netRes: CompareCell;
  swPay: CompareCell;
  swZone: CompareCell;
  ooip: CompareCell;
  ogip: CompareCell;
  /** Espesor que pasa a pay / deja de ser pay (m). */
  payGained: number;
  payLost: number;
  /** Espesor cuya clasificación cambia (m). */
  changed: number;
}

export interface ScenarioImpact {
  zones: ZoneImpact[];
  total: ZoneImpact | null;
  runs: ClassChangeRun[];
  /** 1 donde cambia la clasificación (para resaltar en el visor). */
  mask: Uint8Array;
  hasOil: boolean;
  hasGas: boolean;
  /** Motivo por el que no hay comparación completa (falta sumario o banderas); null si está completa. */
  missing: string | null;
}

/** Curva activa de un puerto en una corrida, en `unit`; null si no está o no tiene el largo del pozo. */
export function activeCurve(run: ImpactRun, port: string, n: number, wellCurves: readonly ImpactCurveSource[], unit?: UnitId): Float64Array | null {
  const out = run.outputs.find((o) => o.kind === 'curve' && o.port === port && o.active);
  let data: ArrayLike<number> | null = null;
  let from: UnitId | undefined;
  if (out && out.value instanceof Float64Array) {
    data = out.value;
    from = out.unit;
  } else {
    const ref = run.sources?.[port];
    const curve = ref?.kind === 'curve' ? wellCurves.find((c) => c.id === ref.curveId) : undefined;
    if (curve) {
      data = curve.data;
      from = curve.unit;
    }
  }
  if (!data || data.length !== n) return null;
  if (!unit || !from || from === unit) return Float64Array.from(data);
  try {
    return convertArray(data, from, unit);
  } catch {
    return null;
  }
}

/** Como el sumario: pay exige NET_RES = 1 y NET_PAY = 1. */
export function sampleClass(netRes: number | undefined, netPay: number | undefined): SampleClass {
  if (netRes === 1) return netPay === 1 ? 'pay' : netPay === 0 ? 'res' : 'nodata';
  if (netRes === 0) return 'non';
  return 'nodata';
}

/** Tramos donde cambia la clasificación, cortados también en los límites de zona. */
export function classificationChanges(
  depth: ArrayLike<number>,
  zones: readonly Zone[],
  before: { netRes: ArrayLike<number>; netPay: ArrayLike<number> },
  after: { netRes: ArrayLike<number>; netPay: ArrayLike<number> },
): { runs: ClassChangeRun[]; mask: Uint8Array } {
  const n = depth.length;
  const h = sampleThickness(depth);
  const layout = layoutZones(depth, zones);
  const mask = new Uint8Array(n);
  const runs: ClassChangeRun[] = [];
  let last: ClassChangeRun | undefined;
  for (let i = 0; i < n; i++) {
    const from = sampleClass(before.netRes[i], before.netPay[i]);
    const to = sampleClass(after.netRes[i], after.netPay[i]);
    if (from === to) continue;
    const z = layout.zoneIndex[i]!;
    const span = z >= 0 ? layout.spans[z]! : null;
    const zoneId = span?.id ?? null;
    mask[i] = 1;
    if (last && last.from === from && last.to === to && last.zoneId === zoneId && last.end === i) {
      last.end = i + 1;
      last.base = depth[i]!;
      last.thickness += h[i]!;
      continue;
    }
    last = { zoneId, zoneName: span?.name ?? 'Fuera de zonas', start: i, end: i + 1, top: depth[i]!, base: depth[i]!, thickness: h[i]!, from, to };
    runs.push(last);
  }
  return { runs, mask };
}

/** Media de `values` ponderada por espesor, en las muestras [start, end) con dato. */
function weightedMean(values: ArrayLike<number>, h: ArrayLike<number>, start: number, end: number): number | null {
  let sum = 0;
  let w = 0;
  for (let i = start; i < end; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    sum += v * h[i]!;
    w += h[i]!;
  }
  return w > 0 ? sum / w : null;
}

const EMPTY_CELL: CompareCell = { a: null, b: null, delta: null, pct: null, sign: null };

export function scenarioImpact(opts: {
  depth: ArrayLike<number>;
  zones: readonly Zone[];
  wellCurves: readonly ImpactCurveSource[];
  before: ImpactRun;
  after: ImpactRun;
}): ScenarioImpact {
  const { depth, zones, wellCurves, before, after } = opts;
  const n = depth.length;
  const h = sampleThickness(depth);
  const sumA = extractSummary(before, zones, depth);
  const sumB = extractSummary(after, zones, depth);
  const flags = (run: ImpactRun) => {
    const netRes = activeCurve(run, 'NET_RES', n, wellCurves);
    const netPay = activeCurve(run, 'NET_PAY', n, wellCurves);
    return netRes && netPay ? { netRes, netPay } : null;
  };
  const flagsA = flags(before);
  const flagsB = flags(after);
  const swA = activeCurve(before, 'SW', n, wellCurves, 'v/v');
  const swB = activeCurve(after, 'SW', n, wellCurves, 'v/v');
  const changes = flagsA && flagsB ? classificationChanges(depth, zones, flagsA, flagsB) : { runs: [], mask: new Uint8Array(n) };

  const comparison = !sumA.missing && !sumB.missing ? compareSummaries(sumA, sumB) : null;
  const layout = layoutZones(depth, zones);
  const ranges = new Map<string, { start: number; end: number }[]>();
  for (const s of layout.segments) {
    if (s.zoneId === null) continue;
    const list = ranges.get(s.zoneId) ?? [];
    list.push({ start: s.start, end: s.end });
    ranges.set(s.zoneId, list);
  }
  // El total, como el sumario, solo cuenta muestras dentro de alguna zona (sin zonas: todo el pozo).
  const zoned = layout.spans.length > 0;
  const zoneSw = (sw: Float64Array | null, key: string): number | null => {
    if (!sw) return null;
    if (key.startsWith('#') && !zoned) return weightedMean(sw, h, 0, n);
    const keys = key.startsWith('#') ? [...ranges.keys()] : [key];
    let sum = 0;
    let w = 0;
    for (const r of keys.flatMap((k) => ranges.get(k) ?? [])) {
      for (let i = r.start; i < r.end; i++) {
        const v = sw[i]!;
        if (!Number.isFinite(v)) continue;
        sum += v * h[i]!;
        w += h[i]!;
      }
    }
    return w > 0 ? sum / w : null;
  };
  const classTotals = (key: string | null) => {
    let payGained = 0;
    let payLost = 0;
    let changed = 0;
    for (const r of changes.runs) {
      if (key !== null ? r.zoneId !== key : zoned && r.zoneId === null) continue;
      changed += r.thickness;
      if (r.to === 'pay') payGained += r.thickness;
      if (r.from === 'pay') payLost += r.thickness;
    }
    return { payGained, payLost, changed };
  };

  const rows: ZoneImpact[] = (comparison?.rows ?? []).map((row) => ({
    key: row.key,
    name: row.name,
    total: row.total,
    netPay: row.cells.netPay,
    netRes: row.cells.netRes,
    swPay: row.cells.sw,
    swZone: compareCell(zoneSw(swA, row.key), zoneSw(swB, row.key), false),
    ooip: row.cells.ooip,
    ogip: row.cells.ogip,
    ...classTotals(row.total || row.key.startsWith('#') ? null : row.key),
  }));
  // Sin sumario (falta el módulo): igual se informa Sw y la clasificación por zona.
  if (!comparison) {
    for (const span of layout.spans) {
      rows.push({
        key: span.id, name: span.name, total: false,
        netPay: EMPTY_CELL, netRes: EMPTY_CELL, swPay: EMPTY_CELL, ooip: EMPTY_CELL, ogip: EMPTY_CELL,
        swZone: compareCell(zoneSw(swA, span.id), zoneSw(swB, span.id), false),
        ...classTotals(span.id),
      });
    }
  }
  const total = rows.find((r) => r.total) ?? null;
  const metricIds = new Set(comparison?.metrics.map((m) => m.id) ?? []);
  const missing = sumA.missing ?? sumB.missing ?? (!flagsA || !flagsB ? 'Faltan las banderas de espesor permeable y útil en alguna de las dos corridas.' : null);
  return {
    zones: rows.filter((r) => !r.total),
    total,
    runs: changes.runs,
    mask: changes.mask,
    hasOil: metricIds.has('ooip'),
    hasGas: metricIds.has('ogip'),
    missing,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Texto para la bitácora y para copiar

const num = (v: number, digits: number) => (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).replace('.', ',').replace(/^-/, '−');
const signed = (v: number, digits: number) => {
  const s = num(Math.abs(v), digits);
  if (s === num(0, digits)) return s;
  return `${v > 0 ? '+' : '−'}${s}`;
};

function cellText(cell: CompareCell, unit: string, digits: number, pct = false): string | null {
  if (cell.a === null && cell.b === null) return null;
  if (cell.a === null || cell.b === null) return `${cell.a === null ? 'sin dato' : num(cell.a, digits)} → ${cell.b === null ? 'sin dato' : num(cell.b, digits)}${unit}`;
  const delta = cell.delta ?? 0;
  const tail = pct && cell.pct !== null && delta !== 0 ? `, ${signed(cell.pct, 1)} %` : '';
  return `${num(cell.a, digits)} → ${num(cell.b, digits)}${unit} (${signed(delta, digits)}${unit.trim() ? unit : ''}${tail})`;
}

/** Línea de impacto de una zona o del total: solo lo que cambia. */
export function describeZoneImpact(z: ZoneImpact, opts: { hasOil: boolean; hasGas: boolean }): string {
  const parts: string[] = [];
  const push = (label: string, cell: CompareCell, unit: string, digits: number, pct = false) => {
    if (cell.sign === 0 || (cell.a === null && cell.b === null)) return;
    const t = cellText(cell, unit, digits, pct);
    if (t) parts.push(`${label} ${t}`);
  };
  push('espesor útil', z.netPay, ' m', 1, true);
  push('Sw media del pay', z.swPay, '', 3);
  push('Sw media de la zona', z.swZone, '', 3);
  if (opts.hasOil) push('petróleo in situ', z.ooip, ' MMbbl', 2, true);
  if (opts.hasGas) push('gas in situ', z.ogip, ' Bcf', 2, true);
  if (z.payGained > 0) parts.push(`${num(z.payGained, 1)} m pasan a pay`);
  if (z.payLost > 0) parts.push(`${num(z.payLost, 1)} m dejan de ser pay`);
  const name = z.total ? 'Total' : `Zona ${z.name}`;
  return parts.length ? `${name}: ${parts.join('; ')}.` : `${name}: sin cambios.`;
}

/** Texto del impacto para la bitácora (zonas con cambios, total y hasta `maxRuns` tramos). */
export function describeScenarioImpact(impact: ScenarioImpact, maxRuns = 6): string {
  const changed = impact.zones.filter((z) => describeZoneImpact(z, impact).indexOf('sin cambios') < 0);
  const lines = changed.map((z) => describeZoneImpact(z, impact));
  if (impact.total && impact.zones.length > 1 && lines.length) lines.push(describeZoneImpact(impact.total, impact));
  if (!lines.length) lines.push('Sin cambios en el sumario ni en la clasificación.');
  const runs = [...impact.runs].sort((a, b) => b.thickness - a.thickness).slice(0, maxRuns).sort((a, b) => a.top - b.top);
  if (runs.length) {
    const more = impact.runs.length - runs.length;
    lines.push(
      `Cambia la clasificación en ${runs.map((r) => `${num(r.top, 1)}–${num(r.base, 1)} m MD (${CLASS_LABEL[r.from]} → ${CLASS_LABEL[r.to]})`).join(', ')}${more > 0 ? ` y ${more} tramo(s) más` : ''}.`,
    );
  }
  if (impact.missing) lines.push(`Limitación: ${impact.missing}`);
  return lines.join('\n');
}

/** Antes y después por zona con cambios y total, para guardar con la decisión (0099). */
export function scenarioOutcome(impact: ScenarioImpact): DecisionOutcomeRow[] {
  const side = (z: ZoneImpact, k: 'a' | 'b'): BasisMetrics => {
    const out: BasisMetrics = {};
    const put = (id: keyof BasisMetrics, cell: CompareCell) => {
      const v = cell[k];
      if (v !== null && Number.isFinite(v)) out[id] = v;
    };
    put('netRes', z.netRes);
    put('netPay', z.netPay);
    put('swPay', z.swPay);
    if (impact.hasOil) put('ooip', z.ooip);
    if (impact.hasGas) put('ogip', z.ogip);
    return out;
  };
  const moved = (z: ZoneImpact) => z.changed > 0 || [z.netRes, z.netPay, z.swPay, z.ooip, z.ogip].some((c) => c.sign === 1 || c.sign === -1);
  const rows = impact.zones.filter(moved);
  if (impact.total && rows.length) rows.push(impact.total);
  return rows.map((z) => ({ key: z.key, name: z.total ? 'Total' : z.name, before: side(z, 'a'), after: side(z, 'b') }));
}
