/**
 * Runtime de «¿Qué tendría que pasar?» (docs/decisiones/0104). Sin navegador ni React: corre igual en el Web Worker y
 * en los tests, en el mismo hilo.
 *
 * - `RobustnessSession`: un `Engine` acotado al Sumario (`targetModuleIds: ['zone-summary']`) sobre el pozo efectivo.
 *   Se reusa entre trabajos mientras no cambie el dominio de entradas (pozo, revisión, preparación), así que su caché
 *   incremental sobrevive.
 * - Evaluador: aplica los valores a una copia de la interpretación (por zona o global, según el esquema), corre el
 *   motor y devuelve el vector de métricas de la fila de la zona (`METRIC_KEYS`). Memoriza por valores exactos.
 * - `robustnessSteps`: generador que corre la criba y cada conclusión (o el objetivo) de forma síncrona y cede entre una
 *   y otra; el worker atiende mensajes (cancelación) en esas pausas. `runRobustnessJob` lo drena sin pausas.
 */
import { Engine, type EngineWell } from '../engine/engine';
import type { Interpretation } from '../interpretation';
import type { ParamValue } from '../params';
import type { Registry } from '../registry';
import type { Zone } from '../well';
import { staleDims, toSearchDims } from './catalog';
import { conclusionPredicate, targetMetricOf } from './conclusions';
import { inputsDomainKey, projectInputs, type RobustnessInputs } from './inputs';
import { METRIC_INDEX, METRIC_KEYS, zoneMetrics } from './metrics';
import type {
  ParamMove,
  RobustDim,
  RobustnessDim,
  RobustnessJob,
  RobustnessOutcome,
  RobustnessSearch,
  RobustOptions,
  RobustResult,
  ScreenEntry,
} from './types';
import { MaskEvaluator } from '../preparation/evaluate';

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Ancho de la criba, en σ. */
export const SCREEN_SIGMAS = 2;
const MEMO_LIMIT = 4096;

// ---------------------------------------------------------------------------------------------------------------
// Aplicar valores

/**
 * Copia de la interpretación con los valores de las dimensiones aplicados. Un parámetro por zona se escribe en
 * `params.zones[zoneId]`; uno global, en `params.global` (afecta a todo el pozo). Un valor igual a la base no se
 * escribe: en la base la interpretación sale idéntica (misma identidad de `params`).
 */
export function applyDimValues(interpretation: Interpretation, dims: readonly Pick<RobustnessDim, 'key' | 'base' | 'scope'>[], values: readonly number[], zoneId: string): Interpretation {
  let global: Record<string, ParamValue> | null = null;
  let zone: Record<string, ParamValue> | null = null;
  dims.forEach((d, i) => {
    const v = values[i]!;
    if (v === d.base) return;
    if (d.scope === 'zone') (zone ??= { ...(interpretation.params.zones[zoneId] ?? {}) })[d.key] = v;
    else (global ??= { ...interpretation.params.global })[d.key] = v;
  });
  if (!global && !zone) return interpretation;
  return {
    ...interpretation,
    params: {
      global: global ?? interpretation.params.global,
      zones: zone ? { ...interpretation.params.zones, [zoneId]: zone } : interpretation.params.zones,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Sesión y evaluador

export interface ZoneEvaluator {
  /** Métricas de la zona para un vector de valores (mismo orden que `dims`). Sin Sumario → todo NaN. */
  evaluate(values: readonly number[]): number[];
  /** Métricas de la interpretación vigente. */
  readonly base: number[];
  /** Corridas reales del motor (sin contar aciertos de memoria). */
  readonly runs: number;
  /** Llamadas totales al evaluador. */
  readonly calls: number;
}

export class RobustnessSession {
  private readonly engine: Engine;

  private constructor(
    readonly registry: Registry,
    readonly domainKey: string,
    readonly well: EngineWell,
  ) {
    this.engine = new Engine(registry, { targetModuleIds: ['zone-summary'] });
    this.engine.setWell(well);
  }

  /** Sesión sobre el pozo efectivo de `inputs` (evalúa la preparación si la hay, como el motor principal). */
  static async open(registry: Registry, inputs: RobustnessInputs, opts: { evaluator?: MaskEvaluator; cancelled?: () => boolean } = {}): Promise<RobustnessSession> {
    const well = await projectInputs(inputs, registry, opts.evaluator, opts.cancelled);
    return new RobustnessSession(registry, inputsDomainKey(inputs), well);
  }

  /** Sesión directa sobre un pozo ya efectivo (tests, o pozos sin preparación). */
  static fromWell(registry: Registry, well: EngineWell, domainKey = `well:${well.id}`): RobustnessSession {
    return new RobustnessSession(registry, domainKey, well);
  }

  /** Corre el motor acotado sobre una interpretación (para leer nodos o el Sumario). */
  run(interpretation: Interpretation) {
    return this.engine.run(interpretation);
  }

  /** Evaluador de una zona para un conjunto de dimensiones, sobre la interpretación dada como base. */
  evaluator(interpretation: Interpretation, zoneId: string, dims: readonly Pick<RobustnessDim, 'key' | 'base' | 'scope'>[]): ZoneEvaluator {
    const zone = interpretation.zones.find((z) => z.id === zoneId);
    if (!zone) throw new Error(`La zona '${zoneId}' no existe en la interpretación.`);
    const engine = this.engine;
    const memo = new Map<string, number[]>();
    let runs = 0;
    let calls = 0;
    const nan = () => METRIC_KEYS.map(() => NaN);
    const compute = (values: readonly number[]): number[] => {
      runs++;
      try {
        return zoneMetrics(engine.run(applyDimValues(interpretation, dims, values, zoneId)).outputs, zone as Zone) ?? nan();
      } catch {
        // Un punto que rompe la cadena (valor límite) no da vuelta nada: «sin dato».
        return nan();
      }
    };
    const evaluate = (values: readonly number[]): number[] => {
      calls++;
      const key = values.join('|');
      const hit = memo.get(key);
      if (hit) return hit.slice();
      const m = compute(values);
      if (memo.size >= MEMO_LIMIT) memo.clear();
      memo.set(key, m);
      return m.slice();
    };
    const base = evaluate(dims.map((d) => d.base));
    return {
      evaluate,
      base,
      get runs() {
        return runs;
      },
      get calls() {
        return calls;
      },
    };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Criba

const same = (a: number, b: number): boolean => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** Prueba cada dimensión a ±2σ (acotado) y marca las que no mueven ninguna métrica de la zona. */
export function screenDims(evaluator: ZoneEvaluator, dims: readonly RobustDim[], sigmas = SCREEN_SIGMAS): ScreenEntry[] {
  const baseValues = dims.map((d) => d.base);
  return dims.map((d, i) => {
    const lo = Math.max(d.min, d.base - sigmas * d.sigma);
    const hi = Math.min(d.max, d.base + sigmas * d.sigma);
    const at = (v: number) => {
      const values = baseValues.slice();
      values[i] = v;
      return evaluator.evaluate(values);
    };
    const mLo = lo === d.base ? evaluator.base : at(lo);
    const mHi = hi === d.base ? evaluator.base : at(hi);
    const active = mLo.some((v, k) => !same(v, evaluator.base[k]!)) || mHi.some((v, k) => !same(v, evaluator.base[k]!));
    const pay = METRIC_INDEX.netPay;
    const swing = (mHi[pay] ?? NaN) - (mLo[pay] ?? NaN);
    return { key: d.key, active, paySwing: Number.isFinite(swing) ? swing : 0 };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Trabajo

export type RobustnessEvent =
  | { type: 'started'; jobId: string; base: number[]; screen: ScreenEntry[] | null; activeKeys: string[]; evaluations: number; ms: number }
  | { type: 'outcome'; jobId: string; outcome: RobustnessOutcome };

export interface RobustnessHooks {
  onProgress?: (p: { index: number; evaluations: number; bestRadius: number }) => void;
  shouldStop?: () => boolean;
}

export interface RobustnessJobResult {
  jobId: string;
  status: 'done' | 'cancelled';
  base: number[];
  screen: ScreenEntry[] | null;
  activeKeys: string[];
  outcomes: RobustnessOutcome[];
  /** Corridas reales del motor en todo el trabajo (criba incluida). */
  runs: number;
  ms: number;
}

/** Movimientos de parámetros de un resultado (de → a), sobre las dimensiones de la búsqueda. */
export function movesOf(result: RobustResult, dims: readonly RobustnessDim[], zoneId: string): ParamMove[] {
  if (result.status === 'already' || result.status === 'cancelled' || result.values.length !== dims.length) return [];
  const contrib = new Map(result.contributions.map((c) => [c.key, c]));
  const moves: ParamMove[] = [];
  dims.forEach((d, i) => {
    const to = result.values[i]!;
    if (!Number.isFinite(to) || to === d.base) return;
    const c = contrib.get(d.key);
    moves.push({
      key: d.key,
      label: d.label,
      unit: d.unit,
      scope: d.scope,
      zoneId: d.scope === 'zone' ? zoneId : null,
      from: d.base,
      to,
      deltaSigma: c?.deltaSigma ?? (to - d.base) / d.sigma,
      share: c?.share ?? 0,
    });
  });
  return moves.sort((a, b) => b.share - a.share || Math.abs(b.deltaSigma) - Math.abs(a.deltaSigma));
}

/** Resultado sin búsqueda (ninguna dimensión activa): la conclusión no se puede dar vuelta con estos parámetros. */
function noSearch(holdsAtBase: boolean, base: number[], n: number): RobustResult {
  return {
    status: holdsAtBase ? 'robust' : 'already',
    radius: holdsAtBase ? Infinity : 0,
    x: new Array(n).fill(0),
    values: [],
    metrics: base,
    contributions: [],
    evaluations: 0,
  };
}

/**
 * Corre un trabajo paso a paso: cede un evento `started` tras la criba y uno `outcome` por conclusión (o el objetivo).
 * Devuelve el resumen. Todo lo que hace entre dos `yield` es síncrono.
 */
export function* robustnessSteps(
  session: RobustnessSession,
  interpretation: Interpretation,
  job: RobustnessJob,
  search: RobustnessSearch,
  hooks: RobustnessHooks = {},
): Generator<RobustnessEvent, RobustnessJobResult, void> {
  const t0 = now();
  const stop = hooks.shouldStop ?? (() => false);
  const allDims = job.dims;
  // Las bases del catálogo tienen que ser los valores efectivos de ESTA interpretación (si no, «de → a» mentiría).
  const stale = staleDims(session.registry, interpretation, session.run(interpretation), job.zoneId, allDims);
  if (stale.length) throw new Error(`El catálogo no corresponde a la interpretación vigente (${stale.join(', ')}). Volvé a abrir el análisis.`);
  const evaluator = session.evaluator(interpretation, job.zoneId, allDims);
  const fullValues = (activeIdx: number[], values: number[]): number[] => {
    const v = allDims.map((d) => d.base);
    activeIdx.forEach((k, i) => (v[k] = values[i]!));
    return v;
  };

  let screen: ScreenEntry[] | null = null;
  let activeIdx = allDims.map((_, i) => i);
  if (job.options?.screen !== false && allDims.length) {
    screen = screenDims(evaluator, toSearchDims(allDims));
    activeIdx = activeIdx.filter((i) => screen![i]!.active);
  }
  const dims = activeIdx.map((i) => allDims[i]!);
  const searchDims = toSearchDims(dims);
  const evaluate = (values: number[]) => evaluator.evaluate(fullValues(activeIdx, values));
  const outcomes: RobustnessOutcome[] = [];
  const result = (status: 'done' | 'cancelled'): RobustnessJobResult => ({
    jobId: job.id,
    status,
    base: evaluator.base,
    screen,
    activeKeys: dims.map((d) => d.key),
    outcomes,
    runs: evaluator.runs,
    ms: now() - t0,
  });
  yield { type: 'started', jobId: job.id, base: evaluator.base, screen, activeKeys: dims.map((d) => d.key), evaluations: evaluator.runs, ms: now() - t0 };

  const opts = (index: number): RobustOptions => ({
    ...(job.options?.maxRadius !== undefined ? { maxRadius: job.options.maxRadius } : {}),
    ...(job.options?.tol !== undefined ? { tol: job.options.tol } : {}),
    ...(job.options?.budget !== undefined ? { budget: job.options.budget } : {}),
    onProgress: (p) => hooks.onProgress?.({ index, ...p }),
    shouldStop: stop,
  });

  const finish = (index: number, r: RobustResult, t: number, conclusion: RobustnessOutcome['conclusion'], target: RobustnessOutcome['target']): RobustnessOutcome => {
    // El resultado vuelve con las dimensiones activas; se expresa sobre todas (las cribadas quedan en su base).
    const full: RobustResult = { ...r, values: r.values.length === dims.length ? fullValues(activeIdx, r.values) : r.values, x: allDims.map((_, k) => { const i = activeIdx.indexOf(k); return i >= 0 ? (r.x[i] ?? 0) : 0; }) };
    // Con presupuesto agotado y una vuelta hallada, el radio es una cota superior del margen: la clase es prudente.
    const found = r.status === 'flipped' || (r.status === 'budget' && Number.isFinite(r.radius));
    const robustness = conclusion ? (found ? search.robustnessClass(r.radius) : r.status === 'robust' ? 'robust' : null) : null;
    return { index, conclusion, target, result: full, robustness, moves: movesOf(full, allDims, job.zoneId), ms: now() - t };
  };

  if (job.task.kind === 'conclusions') {
    for (let i = 0; i < job.task.conclusions.length; i++) {
      if (stop()) return result('cancelled');
      const c = job.task.conclusions[i]!;
      const t = now();
      const holds = conclusionPredicate(c);
      const r = dims.length ? search.flipSearch(evaluate, searchDims, holds, opts(i)) : noSearch(holds(evaluator.base), evaluator.base, 0);
      if (r.status === 'cancelled') return result('cancelled');
      const outcome = finish(i, r, t, c, null);
      outcomes.push(outcome);
      yield { type: 'outcome', jobId: job.id, outcome };
    }
  } else {
    if (stop()) return result('cancelled');
    const req = job.task.request;
    const t = now();
    const metric = targetMetricOf(req.metric);
    const r = dims.length ? search.seekTarget(evaluate, searchDims, metric, req.target, opts(0)) : noSearch(true, evaluator.base, 0);
    if (r.status === 'cancelled') return result('cancelled');
    const outcome = finish(0, r, t, null, req);
    outcomes.push(outcome);
    yield { type: 'outcome', jobId: job.id, outcome };
  }
  return result('done');
}

/** Corre un trabajo completo en el hilo actual (tests, o un worker sin cancelación entre pasos). */
export function runRobustnessJob(
  session: RobustnessSession,
  interpretation: Interpretation,
  job: RobustnessJob,
  search: RobustnessSearch,
  hooks: RobustnessHooks & { onEvent?: (e: RobustnessEvent) => void } = {},
): RobustnessJobResult {
  const it = robustnessSteps(session, interpretation, job, search, hooks);
  for (;;) {
    const step = it.next();
    if (step.done) return step.value;
    hooks.onEvent?.(step.value);
  }
}
