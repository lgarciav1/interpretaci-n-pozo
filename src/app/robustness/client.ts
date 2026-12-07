/**
 * Cliente de «¿Qué tendría que pasar?» (docs/decisiones/0104): un worker dedicado, un trabajo a la vez (gana el
 * último), estado observable para React. Sin stores globales: el estado vive en la instancia (`robustnessClient`).
 *
 * Cancelación: el worker atiende `cancel` entre conclusiones. Si no confirma dentro de `cancelGraceMs` (una conclusión
 * puede tardar más), el cliente termina el worker y, si hay un trabajo nuevo esperando, lo reenvía a uno fresco.
 */
import type { EngineContext } from '../../core/engine/context';
import type { Registry } from '../../core/registry';
import { robustnessInputs } from '../../core/robustness/inputs';
import type { RobustnessJobResult } from '../../core/robustness/run';
import type { FromRobustness, ToRobustness } from '../../core/robustness/serve';
import type { RobustnessJobSpec, RobustnessOutcome, ScreenEntry } from '../../core/robustness/types';
import type { Project } from '../../core/state/project';

export interface RobustnessWorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((ev: MessageEvent) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type RobustnessJobStatus = 'running' | 'done' | 'cancelled' | 'error';

export type RobustnessJobState =
  | { status: 'idle' }
  | {
      status: RobustnessJobStatus;
      jobId: string;
      wellId: string;
      spec: RobustnessJobSpec;
      /** Contexto del cálculo del motor principal para el que vale el trabajo (comparar con el resultado vigente). */
      context: EngineContext | null;
      /** Métricas vigentes de la zona (`METRIC_KEYS`), cuando el worker terminó la criba. */
      base: number[] | null;
      screen: ScreenEntry[] | null;
      /** Claves que entraron en la búsqueda (las que la criba no descartó). */
      activeKeys: string[] | null;
      progress: { index: number; evaluations: number; bestRadius: number } | null;
      /** Una por conclusión terminada (en orden), o la del objetivo. */
      outcomes: RobustnessOutcome[];
      result: RobustnessJobResult | null;
      error: string | null;
    };

const IDLE: RobustnessJobState = { status: 'idle' };

/**
 * Espera a que el worker confirme una cancelación antes de reemplazarlo (ms). Una conclusión tarda 0,2–0,6 s en el TP
 * y la cancelación se atiende al terminarla: con 1,5 s casi siempre se confirma sin pagar el reinicio del worker.
 */
export const DEFAULT_CANCEL_GRACE_MS = 1500;

const KNOWN_REPLIES = new Set<FromRobustness['type']>(['started', 'progress', 'partial', 'done', 'cancelled', 'error']);

export interface RobustnessClientOptions {
  cancelGraceMs?: number;
}

export class RobustnessClient {
  private worker: RobustnessWorkerLike | null = null;
  private state: RobustnessJobState = IDLE;
  private readonly listeners = new Set<() => void>();
  private seq = 0;
  /** Último pedido enviado y no terminado (para reenviarlo si hubo que reemplazar el worker). */
  private pending: Extract<ToRobustness, { type: 'run' }> | null = null;
  /** Trabajos cancelados que el worker todavía no confirmó, con su temporizador de gracia. */
  private readonly unacked = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly grace: number;

  constructor(
    private readonly createWorker: () => RobustnessWorkerLike,
    private readonly registry: Registry,
    opts: RobustnessClientOptions = {},
  ) {
    this.grace = opts.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS;
  }

  getState = (): RobustnessJobState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Lanza un trabajo sobre el pozo `wellId` del proyecto (interpretación vigente, mismas entradas que el motor
   * principal). Cancela el anterior. Devuelve el id del trabajo.
   */
  run(project: Project, wellId: string, spec: RobustnessJobSpec): string {
    this.cancel();
    const jobId = `robustness-${++this.seq}`;
    let message: Extract<ToRobustness, { type: 'run' }>;
    try {
      const inputs = robustnessInputs(project, wellId, this.registry);
      message = { type: 'run', job: { ...spec, id: jobId }, inputs };
    } catch (error) {
      this.set({ ...this.blank(jobId, wellId, spec, null), status: 'error', error: error instanceof Error ? error.message : String(error) });
      return jobId;
    }
    this.set(this.blank(jobId, wellId, spec, message.inputs.preparation.context));
    this.pending = message;
    this.post(message);
    return jobId;
  }

  /**
   * Cancela el trabajo en curso (si lo hay). Con `jobId`, solo si el trabajo en curso es ese (un panel no cancela el de
   * otro). El estado pasa a `cancelled` en el acto.
   */
  cancel(jobId?: string): void {
    const s = this.state;
    if (s.status !== 'running' || (jobId !== undefined && s.jobId !== jobId)) return;
    this.pending = null;
    this.set({ ...s, status: 'cancelled' });
    if (!this.worker) return;
    if (this.post({ type: 'cancel', jobId: s.jobId })) this.unacked.set(s.jobId, setTimeout(() => this.replaceWorker(), this.grace));
  }

  /** Libera el worker (al desmontar la aplicación o en los tests). */
  dispose(): void {
    this.cancel();
    this.killWorker();
    this.listeners.clear();
  }

  private blank(jobId: string, wellId: string, spec: RobustnessJobSpec, context: EngineContext | null): Exclude<RobustnessJobState, { status: 'idle' }> {
    return { status: 'running', jobId, wellId, spec, context, base: null, screen: null, activeKeys: null, progress: null, outcomes: [], result: null, error: null };
  }

  /** Envía al worker (creándolo si hace falta). Si falla, el trabajo en curso pasa a error y devuelve false. */
  private post(message: ToRobustness): boolean {
    try {
      if (!this.worker) {
        const w = this.createWorker();
        w.onmessage = (ev) => this.onMessage(ev.data);
        w.onerror = () => this.onWorkerError();
        this.worker = w;
      }
      this.worker.postMessage(message);
      return true;
    } catch (error) {
      this.killWorker();
      this.fail(`No se pudo iniciar el análisis: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** El trabajo en curso pasa a error (no queda colgado en «running»). */
  private fail(message: string): void {
    this.pending = null;
    const s = this.state;
    if (s.status === 'running') this.set({ ...s, status: 'error', error: message });
  }

  private killWorker(): void {
    for (const t of this.unacked.values()) clearTimeout(t);
    this.unacked.clear();
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
  }

  /** El worker no confirmó una cancelación a tiempo: se reemplaza y se reenvía el trabajo vigente, si lo hay. */
  private replaceWorker(): void {
    this.killWorker();
    if (this.pending && this.state.status === 'running' && this.state.jobId === this.pending.job.id) this.post(this.pending);
  }

  private onWorkerError(): void {
    this.killWorker();
    this.fail('El análisis se detuvo por un error del worker.');
  }

  private onMessage(data: unknown): void {
    const raw = data as { type?: unknown; jobId?: unknown } | null;
    if (!raw || typeof raw.jobId !== 'string' || !KNOWN_REPLIES.has(raw.type as FromRobustness['type'])) {
      // P. ej. un `resync` del motor: el worker no sirve este protocolo (nombre de worker que no coincide).
      this.killWorker();
      this.fail('El worker del análisis respondió con un mensaje inesperado.');
      return;
    }
    const msg = data as FromRobustness;
    if (msg.type === 'cancelled' || msg.type === 'done' || msg.type === 'error') {
      const t = this.unacked.get(msg.jobId);
      if (t !== undefined) {
        clearTimeout(t);
        this.unacked.delete(msg.jobId);
      }
    }
    const s = this.state;
    if (s.status !== 'running' || msg.jobId !== s.jobId) return;
    switch (msg.type) {
      case 'started':
        this.set({ ...s, base: msg.base, screen: msg.screen, activeKeys: msg.activeKeys });
        break;
      case 'progress':
        this.set({ ...s, progress: { index: msg.index, evaluations: msg.evaluations, bestRadius: msg.bestRadius } });
        break;
      case 'partial':
        this.set({ ...s, outcomes: [...s.outcomes, msg.outcome] });
        break;
      case 'done':
        this.pending = null;
        this.set({ ...s, status: 'done', outcomes: msg.result.outcomes, result: msg.result, progress: null });
        break;
      case 'cancelled':
        this.pending = null;
        this.set({ ...s, status: 'cancelled' });
        break;
      case 'error':
        this.pending = null;
        this.set({ ...s, status: 'error', error: msg.message });
        break;
    }
  }

  private set(next: RobustnessJobState): void {
    this.state = next;
    for (const l of this.listeners) l();
  }
}
