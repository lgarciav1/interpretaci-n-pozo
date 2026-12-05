/**
 * Revisión de decisiones de la bitácora (docs/decisiones/0099). Puro: sin React ni stores.
 *
 * Al registrar una decisión se guarda su referencia (`DecisionBasis`): revisión de datos de entrada, geometría de la
 * zona, métodos y parámetros elegidos explícitamente y, si el cálculo estaba vigente, el sumario de su zona (o el
 * total). `reviewDecision` compara esa referencia con el estado actual y explica por qué conviene volver a mirar la
 * decisión. Una decisión antigua sin referencia solo se puede revisar por sus cambios estructurados (`changes`).
 */
import { sourceRefEquals, type Interpretation, type SourceRef } from '../interpretation';
import type { ParamValue } from '../params';
import type { Registry } from '../registry';
import type { DecisionEntry } from './decisionJournal';
import { effectiveParam, paramLabel, type ScenarioChange } from './scenarios';
import { WHOLE_WELL_KEY, type SummarySide } from './snapshotCompare';

export type BasisMetricId = 'netRes' | 'netPay' | 'phiPay' | 'swPay' | 'vshPay' | 'ooip' | 'ogip';
export type BasisMetrics = Partial<Record<BasisMetricId, number>>;

export interface DecisionBasis {
  /** ISO 8601. */
  capturedAt: string;
  inputRevisionId?: string;
  zone?: { id: string; name: string; top: number; base: number };
  /** Fuentes elegidas explícitamente (`Interpretation.sources`). */
  sources: Record<string, SourceRef>;
  /** Valores explícitos: globales y, si hay zona, los propios de la zona. */
  params: { global: Record<string, ParamValue>; zone?: Record<string, ParamValue> };
  /** Sumario de la zona (o total) al decidir; ausente si el cálculo no estaba vigente. */
  summary?: BasisMetrics;
}

/** Antes y después de un escenario confirmado (0098), por zona y total. */
export interface DecisionOutcomeRow {
  key: string;
  name: string;
  before: BasisMetrics;
  after: BasisMetrics;
}

export const BASIS_METRICS: readonly { id: BasisMetricId; label: string; unit: string; digits: number; summary: 'netRes' | 'netPay' | 'phi' | 'sw' | 'vsh' | 'ooip' | 'ogip' }[] = [
  { id: 'netRes', label: 'Espesor permeable', unit: 'm', digits: 1, summary: 'netRes' },
  { id: 'netPay', label: 'Espesor útil', unit: 'm', digits: 1, summary: 'netPay' },
  { id: 'phiPay', label: 'φe del pay', unit: 'v/v', digits: 3, summary: 'phi' },
  { id: 'swPay', label: 'Sw del pay', unit: 'v/v', digits: 3, summary: 'sw' },
  { id: 'vshPay', label: 'Vsh del pay', unit: 'v/v', digits: 3, summary: 'vsh' },
  { id: 'ooip', label: 'Petróleo in situ', unit: 'MMbbl', digits: 2, summary: 'ooip' },
  { id: 'ogip', label: 'Gas in situ', unit: 'Bcf', digits: 2, summary: 'ogip' },
];

/** Umbrales para considerar que un resultado se movió: absoluto o relativo (el mayor). */
const DRIFT: Readonly<Record<BasisMetricId, { abs: number; rel?: number }>> = {
  netRes: { abs: 0.5, rel: 0.05 },
  netPay: { abs: 0.5, rel: 0.05 },
  phiPay: { abs: 0.01 },
  swPay: { abs: 0.02 },
  vshPay: { abs: 0.02 },
  ooip: { abs: 0.01, rel: 0.05 },
  ogip: { abs: 0.01, rel: 0.05 },
};

/** Fila del sumario para una zona (o el total si `zoneId` es undefined). */
export function summaryMetrics(summary: SummarySide | null | undefined, zoneId?: string): BasisMetrics | undefined {
  if (!summary || summary.missing) return undefined;
  const row = zoneId ? summary.zones.find((z) => z.key === zoneId) : (summary.total ?? summary.zones.find((z) => z.key === WHOLE_WELL_KEY));
  if (!row) return undefined;
  const out: BasisMetrics = {};
  for (const m of BASIS_METRICS) {
    const v = row.values[m.summary];
    if (typeof v === 'number' && Number.isFinite(v)) out[m.id] = v;
  }
  return out;
}

export function captureBasis(opts: {
  interpretation: Interpretation;
  zoneId?: string;
  inputRevisionId?: string | null;
  summary?: SummarySide | null;
  now?: Date;
}): DecisionBasis {
  const { interpretation, zoneId } = opts;
  const zone = zoneId ? interpretation.zones.find((z) => z.id === zoneId) : undefined;
  const summary = summaryMetrics(opts.summary, zone?.id);
  return {
    capturedAt: (opts.now ?? new Date()).toISOString(),
    ...(opts.inputRevisionId ? { inputRevisionId: opts.inputRevisionId } : {}),
    ...(zone ? { zone: { id: zone.id, name: zone.name, top: zone.top, base: zone.base } } : {}),
    sources: structuredClone(interpretation.sources),
    params: {
      global: { ...interpretation.params.global },
      ...(zone ? { zone: { ...(interpretation.params.zones[zone.id] ?? {}) } } : {}),
    },
    ...(summary && Object.keys(summary).length ? { summary } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Validación (al abrir un archivo)

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isParamValue = (v: unknown): v is ParamValue => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string' || typeof v === 'boolean';
const isSourceRef = (v: unknown): v is SourceRef =>
  isObj(v) && ((v.kind === 'curve' && typeof v.curveId === 'string' && !!v.curveId) || (v.kind === 'module' && typeof v.moduleId === 'string' && !!v.moduleId));
const isParams = (v: unknown) => isObj(v) && Object.values(v).every(isParamValue);
/** Métricas conocidas numéricas; las claves desconocidas (versiones futuras) se ignoran. */
const isMetrics = (v: unknown): v is BasisMetrics =>
  isObj(v) && Object.entries(v).every(([k, x]) => !BASIS_METRICS.some((m) => m.id === k) || (typeof x === 'number' && Number.isFinite(x)));

export function isDecisionBasis(v: unknown): v is DecisionBasis {
  if (!isObj(v) || typeof v.capturedAt !== 'string' || !Number.isFinite(Date.parse(v.capturedAt))) return false;
  if (v.inputRevisionId !== undefined && (typeof v.inputRevisionId !== 'string' || !v.inputRevisionId)) return false;
  if (v.zone !== undefined) {
    const z = v.zone;
    if (!isObj(z) || typeof z.id !== 'string' || typeof z.name !== 'string' || !Number.isFinite(z.top) || !Number.isFinite(z.base)) return false;
  }
  if (!isObj(v.sources) || !Object.values(v.sources).every(isSourceRef)) return false;
  const p = v.params;
  if (!isObj(p) || !isParams(p.global) || (p.zone !== undefined && !isParams(p.zone))) return false;
  return v.summary === undefined || isMetrics(v.summary);
}

export function isDecisionOutcome(v: unknown): v is DecisionOutcomeRow[] {
  return Array.isArray(v) && v.every((r) => isObj(r) && typeof r.key === 'string' && typeof r.name === 'string' && isMetrics(r.before) && isMetrics(r.after));
}

// ---------------------------------------------------------------------------------------------------------------
// Revisión

export type ReviewReasonKind = 'inputs' | 'zone' | 'zone-missing' | 'adopted' | 'method' | 'param' | 'result';

export interface ReviewReason {
  kind: ReviewReasonKind;
  text: string;
}

export interface ReviewMetric {
  id: BasisMetricId;
  label: string;
  unit: string;
  digits: number;
  then: number | null;
  now: number | null;
  drifted: boolean;
}

export interface DecisionReview {
  id: string;
  title: string;
  zoneId?: string;
  /**
   * `review`: algo cambió; `current`: nada relevante cambió; `pending`: no hay sumario vigente para comparar el
   * resultado (el motor calcula o falta el sumario); `unknown`: no hay referencia registrada.
   */
  status: 'review' | 'current' | 'pending' | 'unknown';
  reasons: ReviewReason[];
  metrics: ReviewMetric[];
}

export interface ReviewState {
  interpretation: Interpretation;
  inputRevisionId?: string | null;
  summary?: SummarySide | null;
  registry?: Registry;
}

const fmt = (v: ParamValue | number | null | undefined, digits?: number): string =>
  v === undefined || v === null ? '—'
    : typeof v === 'number' ? (digits !== undefined ? v.toFixed(digits) : String(+v.toPrecision(6))).replace('.', ',')
      : typeof v === 'boolean' ? (v ? 'sí' : 'no') : String(v);

function sourceName(ref: SourceRef | undefined, registry?: Registry): string {
  if (!ref) return 'regla por defecto';
  return ref.kind === 'curve' ? `curva ${ref.curveId}` : (registry?.get(ref.moduleId)?.name ?? ref.moduleId);
}

function adoptedReasons(changes: readonly ScenarioChange[], state: ReviewState): ReviewReason[] {
  const out: ReviewReason[] = [];
  for (const c of changes) {
    if (c.kind === 'source') {
      const now = state.interpretation.sources[c.port];
      if (!sourceRefEquals(now, c.source)) out.push({ kind: 'adopted', text: `${c.port}: se adoptó ${sourceName(c.source, state.registry)}; ahora ${sourceName(now, state.registry)}.` });
      continue;
    }
    if (c.zoneId !== null && !state.interpretation.zones.some((z) => z.id === c.zoneId)) {
      out.push({ kind: 'adopted', text: `${paramLabel(c.key, state.registry)}: la zona del cambio ya no existe.` });
      continue;
    }
    const now = effectiveParam(state.interpretation, c.key, c.zoneId, state.registry);
    if (now !== c.value) out.push({ kind: 'adopted', text: `${paramLabel(c.key, state.registry)}: se adoptó ${fmt(c.value)}; ahora ${fmt(now)}.` });
  }
  return out;
}

function basisParam(basis: DecisionBasis, key: string, registry?: Registry): ParamValue | undefined {
  return basis.params.zone?.[key] ?? basis.params.global[key] ?? registry?.paramSpecs.get(key)?.spec.default;
}

export function reviewDecision(entry: DecisionEntry, state: ReviewState): DecisionReview {
  const reasons: ReviewReason[] = [];
  const { interpretation, registry } = state;
  const basis = entry.basis;
  // Tras «Marcar como revisada», la referencia nueva ya incluye lo adoptado o lo que lo reemplazó: desde ahí se
  // compara contra ella (parámetros y métodos), no contra el valor adoptado original.
  const tracksAdopted = !(entry.reviewedAt && basis);
  if (tracksAdopted && entry.changes?.length) reasons.push(...adoptedReasons(entry.changes, state));
  let resultUnavailable = false;
  const metrics: ReviewMetric[] = [];

  if (basis) {
    if (basis.inputRevisionId && state.inputRevisionId && basis.inputRevisionId !== state.inputRevisionId) {
      reasons.push({ kind: 'inputs', text: 'Cambiaron los datos de entrada (otra revisión de las curvas o del laboratorio).' });
    }
    const zone = basis.zone ? interpretation.zones.find((z) => z.id === basis.zone!.id) : undefined;
    if (basis.zone && !zone) reasons.push({ kind: 'zone-missing', text: `La zona ${basis.zone.name} ya no existe.` });
    else if (basis.zone && zone && (zone.top !== basis.zone.top || zone.base !== basis.zone.base)) {
      reasons.push({ kind: 'zone', text: `La zona ${zone.name} se movió: ${fmt(basis.zone.top, 1)}–${fmt(basis.zone.base, 1)} → ${fmt(zone.top, 1)}–${fmt(zone.base, 1)} m MD.` });
    }
    // Métodos: los puertos elegidos al decidir y los elegidos ahora.
    const ports = [...new Set([...Object.keys(basis.sources), ...Object.keys(interpretation.sources)])].sort();
    const adoptedPorts = new Set(tracksAdopted ? (entry.changes ?? []).flatMap((c) => (c.kind === 'source' ? [c.port] : [])) : []);
    for (const port of ports) {
      if (adoptedPorts.has(port)) continue;
      const then = basis.sources[port];
      const now = interpretation.sources[port];
      if (!sourceRefEquals(then, now)) reasons.push({ kind: 'method', text: `${port}: ${sourceName(then, registry)} → ${sourceName(now, registry)}.` });
    }
    // Parámetros del ámbito de la decisión (zona o global), por valor efectivo.
    const zoneId = basis.zone && zone ? zone.id : null;
    const adoptedKeys = new Set(tracksAdopted ? (entry.changes ?? []).flatMap((c) => (c.kind === 'param' ? [c.key] : [])) : []);
    // Sin la zona, comparar sus parámetros contra los globales daría motivos falsos: alcanza con «ya no existe».
    const zoneGone = !!basis.zone && !zone;
    const keys = new Set([
      ...Object.keys(basis.params.global), ...Object.keys(basis.params.zone ?? {}),
      ...Object.keys(interpretation.params.global), ...(zoneId ? Object.keys(interpretation.params.zones[zoneId] ?? {}) : []),
    ]);
    const params: string[] = [];
    for (const key of zoneGone ? [] : [...keys].sort()) {
      if (adoptedKeys.has(key)) continue;
      const then = basisParam(basis, key, registry);
      const now = effectiveParam(interpretation, key, zoneId, registry);
      if (then !== now) params.push(`${paramLabel(key, registry)} ${fmt(then)} → ${fmt(now)}`);
    }
    if (params.length) {
      const shown = params.slice(0, 3).join('; ');
      reasons.push({ kind: 'param', text: `Parámetros: ${shown}${params.length > 3 ? ` y ${params.length - 3} más` : ''}.` });
    }
    // Resultado: el sumario de la zona (o total) al decidir frente al actual.
    const now = summaryMetrics(state.summary, basis.zone ? zone?.id : undefined);
    if (basis.summary && !zoneGone) {
      if (!now) resultUnavailable = true;
      const drifted: string[] = [];
      for (const m of BASIS_METRICS) {
        const a = basis.summary[m.id];
        const b = now?.[m.id];
        if (a === undefined && b === undefined) continue;
        // Un volumen nulo antes y ahora (p. ej. gas en un pozo de petróleo) no es evidencia.
        if ((m.id === 'ooip' || m.id === 'ogip') && !a && !b) continue;
        const d = DRIFT[m.id];
        const moved = a !== undefined && b !== undefined && Math.abs(b - a) > Math.max(d.abs, (d.rel ?? 0) * Math.abs(a)) + 1e-12;
        metrics.push({ id: m.id, label: m.label, unit: m.unit, digits: m.digits, then: a ?? null, now: b ?? null, drifted: moved });
        if (moved) drifted.push(`${m.label} ${fmt(a, m.digits)} → ${fmt(b, m.digits)} ${m.unit}`);
      }
      if (drifted.length) reasons.push({ kind: 'result', text: `El resultado cambió: ${drifted.join('; ')}.` });
    }
  }
  const status: DecisionReview['status'] = reasons.length ? 'review' : !basis ? 'unknown' : resultUnavailable ? 'pending' : 'current';
  return { id: entry.id, title: entry.title, ...(entry.zoneId ? { zoneId: entry.zoneId } : {}), status, reasons, metrics };
}

export function reviewJournal(entries: readonly DecisionEntry[] | undefined, state: ReviewState): DecisionReview[] {
  return (entries ?? []).map((e) => reviewDecision(e, state));
}

/**
 * Limpia los datos derivados de una entrada leída de un archivo: una referencia o un antes/después inválidos se
 * quitan (la decisión y su justificación se conservan) y las métricas desconocidas se ignoran.
 */
export function cleanDerivedFields<T extends { basis?: unknown; outcome?: unknown; reviewedAt?: unknown }>(entry: T): T {
  const out = { ...entry };
  const known = (m: unknown) => (isObj(m) ? Object.fromEntries(Object.entries(m).filter(([k]) => BASIS_METRICS.some((x) => x.id === k))) : m);
  if (out.basis !== undefined) {
    const b = isObj(out.basis) && out.basis.summary !== undefined ? { ...out.basis, summary: known(out.basis.summary) } : out.basis;
    if (isDecisionBasis(b)) out.basis = b;
    else delete out.basis;
  }
  if (out.outcome !== undefined) {
    const rows = Array.isArray(out.outcome) ? out.outcome.map((r) => (isObj(r) ? { ...r, before: known(r.before), after: known(r.after) } : r)) : out.outcome;
    if (isDecisionOutcome(rows)) out.outcome = rows;
    else delete out.outcome;
  }
  if (out.reviewedAt !== undefined && !(typeof out.reviewedAt === 'string' && Number.isFinite(Date.parse(out.reviewedAt)))) delete out.reviewedAt;
  return out;
}
