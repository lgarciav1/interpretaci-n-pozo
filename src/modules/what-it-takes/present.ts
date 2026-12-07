/**
 * Presentación de «¿Qué tendría que pasar?» (docs/decisiones/0104): textos, redondeos y geometría del medidor de
 * margen. Puro (sin React ni stores): lo prueban `tests/robustness-ui.test.ts`.
 *
 * No importa `ui/` (los `.ts` de `src/modules/` son puros y los carga el worker): el formato es-AR (coma decimal) está
 * acá, con el mismo criterio que `ui/format`.
 *
 * Sin ecuaciones: la interfaz habla de «margen» en σ y de cambios «de → a»; el método está en el módulo Ecuaciones.
 */
import type { ExcludedParam, ParamMove, RobustnessClass, RobustnessDim, RobustnessOutcome, TargetMetric } from '../../core/robustness/types';
import { METRIC_INDEX } from '../../core/robustness/metrics';
import { unitLabel, type UnitId } from '../../core/units';
import { robustnessClass } from '../../petro/robustness';

const formatters = new Map<string, Intl.NumberFormat>();

/** Número con coma decimal y decimales fijos (o cifras significativas); «—» si no es finito. */
export function formatNumber(v: number | null | undefined, opts: { digits?: number; significant?: number; grouping?: boolean } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const o: Intl.NumberFormatOptions =
    opts.significant !== undefined
      ? { maximumSignificantDigits: opts.significant, useGrouping: opts.grouping ?? true }
      : { minimumFractionDigits: opts.digits ?? 2, maximumFractionDigits: opts.digits ?? 2, useGrouping: opts.grouping ?? true };
  const key = JSON.stringify(o);
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.NumberFormat('es-AR', o)));
  return f.format(v);
}

/** Decimales que implica un paso (0,01 → 2; 0,5 → 1; 5 → 0). */
export function decimalsForStep(step: number | undefined): number {
  if (!step || !Number.isFinite(step) || step >= 1) return 0;
  const s = step.toString();
  if (s.includes('e-')) return Number(s.split('e-')[1]);
  return s.split('.')[1]?.length ?? 0;
}

/** Escala del medidor de margen (σ). Coincide con el radio máximo de búsqueda por defecto. */
export const GAUGE_MAX_SIGMA = 4;
/** Cambios que se muestran por tarjeta (el resto se resume). */
export const MAX_MOVES_SHOWN = 4;

/** Ayuda de una línea sobre σ (va como `title` y como texto de ayuda). */
export const SIGMA_HELP =
  'σ es la incertidumbre típica de cada parámetro: cuánto puede razonablemente estar mal su valor. El margen junta, en esa escala, todo lo que hay que mover para cambiar la conclusión.';

export const CLASS_LABEL: Readonly<Record<RobustnessClass, string>> = {
  fragile: 'frágil',
  moderate: 'moderada',
  robust: 'robusta',
};

export const CLASS_TONE: Readonly<Record<RobustnessClass, 'error' | 'warn' | 'ok'>> = {
  fragile: 'error',
  moderate: 'warn',
  robust: 'ok',
};

/** Bandas del medidor, en σ: frágil [0, 1), moderada [1, 2), robusta [2, 4]. */
export const GAUGE_BANDS: readonly { cls: RobustnessClass; from: number; to: number }[] = [
  { cls: 'fragile', from: 0, to: 1 },
  { cls: 'moderate', from: 1, to: 2 },
  { cls: 'robust', from: 2, to: GAUGE_MAX_SIGMA },
];

/** «1,4 σ» (una cifra decimal, coma). */
export function sigmaText(radius: number, digits = 1): string {
  if (radius === Infinity) return `más de ${formatNumber(GAUGE_MAX_SIGMA, { digits: 0 })} σ`;
  return `${formatNumber(radius, { digits })} σ`;
}

/** «+1,3 σ» / «−0,4 σ». */
export function signedSigmaText(delta: number): string {
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  return `${sign}${formatNumber(Math.abs(delta), { digits: 1 })} σ`;
}

/**
 * Posición del marcador en el medidor, en fracción de 0 a 1. `Infinity` (sin vuelta dentro del radio máximo) va al
 * final con `beyond`; un radio no finito o negativo no tiene marcador.
 */
export function gaugePosition(radius: number, max = GAUGE_MAX_SIGMA): { frac: number; beyond: boolean } | null {
  if (radius === Infinity) return { frac: 1, beyond: true };
  if (!Number.isFinite(radius) || radius < 0) return null;
  return { frac: Math.min(1, radius / max), beyond: radius > max };
}

/** Clase del margen para mostrar: la del resultado o, en objetivos (sin clase), la que corresponde al radio. */
/**
 * El motor falló en parte de las evaluaciones (o avisó algo): el resultado no da seguridad. Nunca se muestra como
 * «robusta»; queda en un estado neutro «sin dato confiable» con el aviso.
 */
export function isUnreliable(outcome: Pick<RobustnessOutcome, 'incomplete' | 'warning'>): boolean {
  return outcome.incomplete === true || (typeof outcome.warning === 'string' && outcome.warning.trim() !== '');
}

export function displayClass(outcome: Pick<RobustnessOutcome, 'robustness' | 'result' | 'target' | 'incomplete' | 'warning'>): RobustnessClass | null {
  if (isUnreliable(outcome)) return null;
  if (outcome.robustness) return outcome.robustness;
  const { status, radius } = outcome.result;
  // Objetivo alcanzado: la distancia se clasifica igual. Con presupuesto agotado el radio es solo una cota superior:
  // no se inventa una clase.
  if (outcome.target && status === 'flipped' && Number.isFinite(radius)) return robustnessClass(radius);
  return null;
}

/**
 * Decimales para mostrar un valor de parámetro: los del `step` del esquema, con una cifra más (hasta tres) si con
 * esos decimales el «de» y el «a» quedan iguales (un cambio chico no puede leerse «2,00 → 2,00»).
 */
export function moveDigits(from: number, to: number, step: number | undefined): number {
  let d = step !== undefined ? decimalsForStep(step) : significantDigitsFor(from);
  const max = d + 3;
  while (d < max && from !== to && formatNumber(from, { digits: d, grouping: false }) === formatNumber(to, { digits: d, grouping: false })) d++;
  return d;
}

/** Sin paso: decimales para unas tres cifras significativas. */
function significantDigitsFor(v: number): number {
  const a = Math.abs(v);
  if (!(a > 0) || !Number.isFinite(a)) return 2;
  return Math.max(0, Math.min(4, 2 - Math.floor(Math.log10(a))));
}

/** Valor redondeado al paso del esquema (para mostrar; el escenario lleva el valor exacto). */
export function roundToStep(v: number, step: number | undefined): number {
  if (!step || !(step > 0) || !Number.isFinite(v)) return v;
  const d = decimalsForStep(step);
  return Number((Math.round(v / step) * step).toFixed(d));
}

const unitSuffix = (unit: UnitId | null): string => (unit && unit !== 'unitless' ? ` ${unitLabel(unit)}` : '');

export interface MoveView {
  key: string;
  label: string;
  /** «2,00 → 2,13» (con unidad al final si la tiene). */
  change: string;
  /** «+1,3 σ». */
  sigma: string;
  /** Participación de 0 a 1 (barra). */
  share: number;
  /** El parámetro es global: cambiarlo afecta a todo el pozo. */
  global: boolean;
}

/** Cambio listo para la tarjeta: «Exponente de cementación (m) · 2,00 → 2,13 (+1,3 σ)». */
export function moveView(move: ParamMove, step: number | undefined): MoveView {
  const d = moveDigits(move.from, move.to, step);
  const f = (v: number) => formatNumber(v, { digits: d, grouping: false });
  return {
    key: move.key,
    label: move.label,
    change: `${f(move.from)} → ${f(move.to)}${unitSuffix(move.unit)}`,
    sigma: signedSigmaText(move.deltaSigma),
    share: Math.max(0, Math.min(1, move.share)),
    global: move.zoneId === null,
  };
}

/** Texto plano de un cambio (lectores de pantalla y portapapeles). */
export function moveText(move: ParamMove, step: number | undefined): string {
  const v = moveView(move, step);
  return `${v.label} ${v.change} (${v.sigma})`;
}

/** Los cambios principales (por participación) y cuántos quedan afuera. */
export function topMoves(moves: readonly ParamMove[], dims: readonly Pick<RobustnessDim, 'key' | 'step'>[], max = MAX_MOVES_SHOWN): { shown: MoveView[]; rest: number } {
  const steps = new Map(dims.map((d) => [d.key, d.step]));
  const sorted = [...moves].sort((a, b) => b.share - a.share);
  return { shown: sorted.slice(0, max).map((m) => moveView(m, steps.get(m.key))), rest: Math.max(0, sorted.length - max) };
}

export type OutcomeTone = 'ok' | 'warn' | 'error' | 'neutral' | 'info';

export interface OutcomeState {
  /** Estado para estilos y tests. */
  kind: 'flipped' | 'robust' | 'already' | 'budget' | 'cancelled' | 'unreachable' | 'reached' | 'unreliable';
  /** Título corto del estado (null si el medidor ya lo dice). */
  title: string | null;
  /** Explicación en una línea (null si no hace falta). */
  note: string | null;
  /** Mostrar el medidor y los cambios. */
  showGauge: boolean;
  showMoves: boolean;
}

/** Cómo mostrar un resultado según su estado (conclusiones y objetivos). */
export const UNRELIABLE_NOTE = 'El cálculo falló en parte de las pruebas: este resultado no permite afirmar nada.';

export function outcomeState(outcome: Pick<RobustnessOutcome, 'result' | 'target' | 'moves' | 'incomplete' | 'warning'>): OutcomeState {
  const isTarget = outcome.target !== null;
  const hasMoves = outcome.moves.length > 0;
  if (isUnreliable(outcome) && outcome.result.status !== 'cancelled') {
    return { kind: 'unreliable', title: 'Sin dato confiable', note: outcome.warning?.trim() || UNRELIABLE_NOTE, showGauge: false, showMoves: false };
  }
  switch (outcome.result.status) {
    case 'flipped':
      return { kind: 'flipped', title: null, note: null, showGauge: true, showMoves: hasMoves };
    case 'robust':
      return isTarget
        ? { kind: 'unreachable', title: 'No se alcanza', note: `Ni moviendo todos los parámetros hasta ${GAUGE_MAX_SIGMA} σ se llega al objetivo dentro de sus rangos físicos.`, showGauge: true, showMoves: false }
        : { kind: 'robust', title: 'Robusta', note: `Ni moviendo todos los parámetros hasta ${GAUGE_MAX_SIGMA} σ cambia la conclusión.`, showGauge: true, showMoves: false };
    case 'already':
      return isTarget
        ? { kind: 'reached', title: 'Ya está ahí', note: 'Con la interpretación vigente el valor ya es el objetivo.', showGauge: false, showMoves: false }
        : { kind: 'already', title: 'Ya no se cumple', note: 'Con la interpretación vigente esta conclusión ya no vale: no hay nada que dar vuelta.', showGauge: false, showMoves: false };
    case 'budget':
      return {
        kind: 'budget',
        title: 'Presupuesto agotado',
        note: hasMoves ? 'Resultado parcial: es la mejor combinación encontrada; puede haber una más cercana.' : 'Se agotaron las evaluaciones antes de encontrar una combinación.',
        showGauge: hasMoves && Number.isFinite(outcome.result.radius),
        showMoves: hasMoves,
      };
    case 'cancelled':
      return { kind: 'cancelled', title: 'Cancelado', note: 'El análisis se detuvo antes de terminar esta búsqueda.', showGauge: false, showMoves: false };
  }
}

/** Texto de la cifra del margen («1,4 σ», «≤ 1,8 σ» si es parcial, «más de 4 σ»). */
export function marginText(outcome: Pick<RobustnessOutcome, 'result'>): string {
  const { status, radius } = outcome.result;
  if (status === 'robust') return sigmaText(Infinity);
  if (status === 'budget') return `≤ ${sigmaText(radius)}`;
  return sigmaText(radius);
}

/** Radio efectivo para el medidor (Infinity si es robusta). */
export function gaugeRadius(outcome: Pick<RobustnessOutcome, 'result'>): number {
  return outcome.result.status === 'robust' ? Infinity : outcome.result.radius;
}

/**
 * Una conclusión con margen conocido: tiene clase y dato confiable, o agotó el presupuesto con una vuelta ya hallada
 * (su radio es una cota superior: el margen real es igual o menor, sin clase salvo «frágil»).
 */
function hasKnownMargin(o: RobustnessOutcome): boolean {
  if (isUnreliable(o)) return false;
  if (o.robustness) return true;
  return o.result.status === 'budget' && Number.isFinite(o.result.radius);
}

/**
 * Conclusión sin margen respaldado: sin dato confiable, o presupuesto agotado sin vuelta hallada (margen desconocido).
 * «Ya no se cumple» y canceladas no cuentan: no afirman ni niegan un margen.
 */
export function lacksMargin(o: RobustnessOutcome): boolean {
  if (!o.conclusion) return false;
  if (o.result.status === 'already' || o.result.status === 'cancelled') return false;
  return !hasKnownMargin(o);
}

/**
 * La conclusión más frágil: menor radio entre las de margen conocido. Una con presupuesto agotado entra con su cota
 * superior (si su cota es la menor, la zona tiene a lo sumo ese margen).
 */
export function weakestOutcome(outcomes: readonly RobustnessOutcome[]): RobustnessOutcome | null {
  let best: RobustnessOutcome | null = null;
  for (const o of outcomes) {
    if (!o.conclusion || !hasKnownMargin(o)) continue;
    if (!best || gaugeRadius(o) < gaugeRadius(best)) best = o;
  }
  return best;
}

/** Resumen de arriba: «D: 3 conclusiones · la más frágil, 1,4 σ (moderada)». */
export function summaryText(zoneName: string, outcomes: readonly RobustnessOutcome[]): string {
  const n = outcomes.filter((o) => o.conclusion).length;
  const head = `${zoneName}: ${n} ${n === 1 ? 'conclusión' : 'conclusiones'}`;
  const unknown = outcomes.filter(lacksMargin).length;
  const tail = unknown > 0 ? ` · ${unknown} sin dato confiable` : '';
  const weak = weakestOutcome(outcomes);
  if (!weak) return head + tail;
  // Con alguna sin margen respaldado, la más frágil puede ser justo esa: se aclara que es entre las que tienen dato.
  const which = unknown > 0 ? 'la más frágil con dato' : 'la más frágil';
  const cls = weak.robustness ? ` (${CLASS_LABEL[weak.robustness]})` : '';
  return `${head} · ${which}, ${marginText(weak)}${cls}${tail}`;
}

/**
 * Margen de la zona para la Cabina (`publishZoneMargin`), o null si no hay nada que afirmar (todas «ya no se cumple»,
 * canceladas…: el chip viejo se borra). Si alguna conclusión no tiene margen respaldado (sin dato confiable, o
 * presupuesto agotado sin vuelta) el chip dice «sin dato»: nunca un margen que el análisis no respalda.
 */
export function zoneMarginOf(outcomes: readonly RobustnessOutcome[]): { radius: number; robustness: RobustnessClass | null; upperBound: boolean } | null {
  if (outcomes.some(lacksMargin)) return { radius: NaN, robustness: null, upperBound: false };
  const weak = weakestOutcome(outcomes);
  if (!weak) return null;
  return { radius: gaugeRadius(weak), robustness: weak.robustness, upperBound: weak.result.status === 'budget' };
}

/**
 * Condición del análisis según los parámetros que se dejaron fijos: null (todos), «con cortes fijos» (exactamente
 * los cortes) o «con N parámetros fijos».
 */
export function fixedCondition(fixedKeys: readonly string[], cutoffKeys: readonly string[]): string | null {
  if (fixedKeys.length === 0) return null;
  const cut = new Set(cutoffKeys);
  if (cutoffKeys.length > 0 && fixedKeys.length === cutoffKeys.length && fixedKeys.every((k) => cut.has(k))) return 'con cortes fijos';
  return fixedKeys.length === 1 ? 'con 1 parámetro fijo' : `con ${fixedKeys.length} parámetros fijos`;
}

// ---------------------------------------------------------------------------------------------------------------
// Búsqueda de objetivo

export interface TargetMetricView {
  metric: TargetMetric;
  /** Rótulo corto para el selector. */
  short: string;
  unit: 'm' | '';
  digits: number;
  /** Paso de teclado (flechas). */
  step: number;
}

export const TARGET_VIEWS: readonly TargetMetricView[] = [
  // Mismos rótulos que el Sumario de la app (columnas de `zone-summary`).
  { metric: 'netPay', short: 'Espesor útil', unit: 'm', digits: 1, step: 0.5 },
  { metric: 'swPay', short: 'Sw pay', unit: '', digits: 2, step: 0.01 },
  { metric: 'phiPay', short: 'φ pay', unit: '', digits: 3, step: 0.005 },
  { metric: 'hphiShPay', short: 'h·φ·Sh pay', unit: 'm', digits: 2, step: 0.05 },
];

export const targetView = (metric: TargetMetric): TargetMetricView => TARGET_VIEWS.find((v) => v.metric === metric)!;

/** Valor de la métrica en el vector de métricas de la zona. */
export const metricValue = (metrics: readonly number[], metric: TargetMetric): number => metrics[METRIC_INDEX[metric]]!;

/**
 * Rango de la barra del objetivo: de 0 a un techo con sentido físico. Pay neto, hasta el espesor total de la zona;
 * Sw, hasta 1; φ, hasta 0,40 (o algo más que el valor de hoy); h·φ·Sh, hasta el espesor total por 0,30.
 */
export function targetDomain(metric: TargetMetric, metrics: readonly number[]): { min: number; max: number } {
  const base = metricValue(metrics, metric);
  const gross = metrics[METRIC_INDEX.gross]!;
  const b = Number.isFinite(base) ? base : 0;
  switch (metric) {
    case 'netPay':
      // Hasta el doble de hoy (la conclusión «no pasa del doble»), sin pasar del espesor total de la zona.
      return { min: 0, max: niceCeil(Math.max(1, Number.isFinite(gross) && gross > 0 ? Math.min(gross, Math.max(b * 2, 10)) : Math.max(b * 2, 10))) };
    case 'swPay':
      return { min: 0, max: 1 };
    case 'phiPay':
      return { min: 0, max: Math.max(0.4, niceCeil(b * 1.5, 0.05)) };
    case 'hphiShPay':
      return { min: 0, max: niceCeil(Math.max(Number.isFinite(gross) ? gross * 0.3 : 0, b * 2, 0.5), 0.5) };
  }
}

function niceCeil(v: number, unit = 1): number {
  return Math.ceil(v / unit - 1e-9) * unit;
}

/** Valor sugerido al cambiar de métrica: un paso razonable hacia «mejor» desde hoy, dentro del rango. */
export function defaultTarget(metric: TargetMetric, metrics: readonly number[]): number {
  const { min, max } = targetDomain(metric, metrics);
  const base = metricValue(metrics, metric);
  const v = Number.isFinite(base) ? (metric === 'swPay' ? base - 0.1 : base * 1.3) : (min + max) / 2;
  return clampTo(snap(v, targetView(metric).step), min, max);
}

export const clampTo = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const snap = (v: number, step: number): number => Number((Math.round(v / step) * step).toFixed(6));

/** Fracción de la barra para un valor. */
export const domainFrac = (v: number, d: { min: number; max: number }): number => (d.max > d.min ? clampTo((v - d.min) / (d.max - d.min), 0, 1) : 0);

/** Valor del objetivo para mostrar («30,0 m», «0,35»). */
export function targetValueText(metric: TargetMetric, v: number): string {
  const tv = targetView(metric);
  return Number.isFinite(v) ? `${formatNumber(v, { digits: tv.digits, grouping: false })}${tv.unit ? ` ${tv.unit}` : ''}` : 'sin dato';
}

// ---------------------------------------------------------------------------------------------------------------
// Catálogo

export const EXCLUDED_REASON: Readonly<Record<ExcludedParam['reason'], string>> = {
  'no-metric': 'no cambia ningún resultado que se analiza (solo afecta Vsh o k)',
  'no-prior': 'sin incertidumbre definida',
  'not-numeric': 'no es un número',
  degenerate: 'sin valor utilizable en la zona',
};

/** «σ 0,10 · de 1,60 a 2,50» con los decimales del paso. */
export function dimDetail(dim: Pick<RobustnessDim, 'sigma' | 'min' | 'max' | 'step' | 'unit' | 'base'>): string {
  const d = moveDigits(dim.base, dim.base, dim.step);
  const sd = Math.max(d, dim.sigma > 0 && dim.sigma < 1 ? Math.min(4, 1 - Math.floor(Math.log10(dim.sigma))) : d);
  const f = (v: number, digits = d) => formatNumber(v, { digits, grouping: false });
  return `hoy ${f(dim.base)}${unitSuffix(dim.unit)} · σ ${f(dim.sigma, sd)} · de ${f(dim.min)} a ${f(dim.max)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Zona por defecto

/**
 * Zona con la que abre el panel: la que se está editando; si no, la que ocupa la mayor parte de la ventana del visor
 * (al menos el 60 %, para no elegir por azar cuando se ve todo el pozo); si no, la de más pay neto.
 */
export function pickDefaultZone(
  zones: readonly { id: string; top: number; base: number }[],
  payOf: (zoneId: string) => number,
  editingZoneId: string | null,
  visible: { top: number; base: number } | null,
): string | null {
  if (zones.length === 0) return null;
  if (editingZoneId && zones.some((z) => z.id === editingZoneId)) return editingZoneId;
  if (visible && visible.base > visible.top) {
    const span = visible.base - visible.top;
    for (const z of zones) {
      const overlap = Math.min(z.base, visible.base) - Math.max(z.top, visible.top);
      if (overlap / span >= 0.6) return z.id;
    }
  }
  let best: string | null = null;
  let bestPay = -Infinity;
  for (const z of zones) {
    const p = payOf(z.id);
    if (Number.isFinite(p) && p > bestPay) {
      bestPay = p;
      best = z.id;
    }
  }
  return best ?? zones[0]!.id;
}

/** En un objetivo la distancia no es «fragilidad»: dice cuán lejos de lo razonable queda llegar. */
export const TARGET_CLASS_LABEL: Readonly<Record<RobustnessClass, string>> = {
  fragile: 'cerca',
  moderate: 'a media distancia',
  robust: 'lejos',
};
