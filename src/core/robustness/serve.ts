/**
 * Lado «servidor» del worker de «¿Qué tendría que pasar?» (docs/decisiones/0104). Escucha en un `Endpoint` (el `self`
 * del worker o un `MessagePort` en los tests) y corre un trabajo a la vez.
 *
 * Protocolo (todo clonable):
 *   → { type: 'run', job, inputs }   un trabajo nuevo cancela el anterior (gana el último).
 *   → { type: 'cancel', jobId }
 *   ← started (tras la criba, con métricas base) · progress (≤ 10 por segundo) · partial (una por conclusión)
 *     · done (resumen) · cancelled · error
 * Cada mensaje lleva `jobId`; los que dependen de las entradas llevan además `context` (el `EngineContext` del plan),
 * para que la interfaz descarte resultados de otra interpretación.
 *
 * La búsqueda de cada conclusión es síncrona; entre una y otra se cede al bucle de eventos para atender `cancel` y
 * `run`. Una conclusión en curso no se interrumpe desde acá: el cliente termina el worker si no responde a tiempo.
 */
import type { EngineContext } from '../engine/context';
import type { Endpoint } from '../engine/protocol';
import { MaskEvaluator } from '../preparation/evaluate';
import type { Registry } from '../registry';
import { inputsDomainKey, validateInputs, type RobustnessInputs } from './inputs';
import { RobustnessSession, robustnessSteps, type RobustnessJobResult } from './run';
import type { RobustnessJob, RobustnessOutcome, RobustnessSearch, ScreenEntry } from './types';

export type ToRobustness = { type: 'run'; job: RobustnessJob; inputs: RobustnessInputs } | { type: 'cancel'; jobId: string };

export type FromRobustness =
  | { type: 'started'; jobId: string; context: EngineContext; base: number[]; screen: ScreenEntry[] | null; activeKeys: string[]; evaluations: number; ms: number }
  | { type: 'progress'; jobId: string; index: number; evaluations: number; bestRadius: number }
  | { type: 'partial'; jobId: string; context: EngineContext; outcome: RobustnessOutcome }
  | { type: 'done'; jobId: string; context: EngineContext; result: RobustnessJobResult }
  | { type: 'cancelled'; jobId: string }
  | { type: 'error'; jobId: string; message: string };

/** Intervalo mínimo entre mensajes de progreso (ms). */
export const PROGRESS_INTERVAL_MS = 100;

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export interface ServeRobustnessOptions {
  /** Cede al bucle de eventos entre conclusiones (por defecto `setTimeout(0)`). */
  yieldTask?: () => Promise<void>;
}

export function serveRobustness(endpoint: Endpoint, registry: Registry, search: RobustnessSearch, options: ServeRobustnessOptions = {}): () => void {
  const yieldTask = options.yieldTask ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const masks = new MaskEvaluator();
  let session: RobustnessSession | null = null;
  let latest: string | null = null;
  /** Trabajos recibidos y todavía no terminados; solo esos admiten `cancel` (el Set de cancelados no acumula). */
  const queued = new Set<string>();
  const cancelled = new Set<string>();
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;

  const reply = (msg: FromRobustness) => {
    if (!stopped) endpoint.postMessage(msg);
  };

  const execute = async (job: RobustnessJob, inputs: RobustnessInputs): Promise<void> => {
    const stop = () => stopped || job.id !== latest || cancelled.has(job.id);
    try {
      if (stop()) {
        reply({ type: 'cancelled', jobId: job.id });
        return;
      }
      const key = inputsDomainKey(inputs);
      if (session?.domainKey === key) validateInputs(inputs, registry);
      else {
        session = null;
        session = await RobustnessSession.open(registry, inputs, { evaluator: masks, cancelled: stop });
      }
      if (stop()) {
        reply({ type: 'cancelled', jobId: job.id });
        return;
      }
      const context = inputs.preparation.context;
      let lastProgress = -Infinity;
      const steps = robustnessSteps(session, inputs.interpretation, job, search, {
        shouldStop: stop,
        onProgress: (p) => {
          const t = clock();
          if (t - lastProgress < PROGRESS_INTERVAL_MS) return;
          lastProgress = t;
          reply({ type: 'progress', jobId: job.id, ...p });
        },
      });
      for (;;) {
        const step = steps.next();
        if (step.done) {
          if (step.value.status === 'cancelled' || stop()) reply({ type: 'cancelled', jobId: job.id });
          else reply({ type: 'done', jobId: job.id, context, result: step.value });
          return;
        }
        const e = step.value;
        if (e.type === 'started') reply({ type: 'started', jobId: job.id, context, base: e.base, screen: e.screen, activeKeys: e.activeKeys, evaluations: e.evaluations, ms: e.ms });
        else reply({ type: 'partial', jobId: job.id, context, outcome: e.outcome });
        await yieldTask();
      }
    } catch (error) {
      if (stop()) reply({ type: 'cancelled', jobId: job.id });
      else reply({ type: 'error', jobId: job.id, message: error instanceof Error ? error.message : String(error) });
    } finally {
      queued.delete(job.id);
      cancelled.delete(job.id);
    }
  };

  const onMessage = (ev: MessageEvent) => {
    const msg = ev.data as ToRobustness;
    if (msg?.type === 'cancel') {
      if (queued.has(msg.jobId)) cancelled.add(msg.jobId);
      return;
    }
    if (msg?.type === 'run') {
      latest = msg.job.id;
      queued.add(msg.job.id);
      chain = chain.then(() => execute(msg.job, msg.inputs));
    }
  };

  endpoint.addEventListener('message', onMessage);
  endpoint.start?.();
  return () => {
    stopped = true;
    endpoint.removeEventListener('message', onMessage);
  };
}
