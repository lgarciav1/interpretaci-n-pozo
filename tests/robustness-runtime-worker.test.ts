/**
 * Protocolo del worker de «¿Qué tendría que pasar?» (docs/decisiones/0104) sobre un MessageChannel en proceso: el
 * mismo `serveRobustness` que corre en el Web Worker, con el pozo real del TP.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import csvText from '../datos/pozo_tp_perfiles.csv?raw';
import { computeOnce, toEngineWell } from '../src/core/engine/engine';
import { robustnessCatalog } from '../src/core/robustness/catalog';
import { defaultConclusions, targetRequest } from '../src/core/robustness/conclusions';
import { robustnessInputs } from '../src/core/robustness/inputs';
import { zoneMetrics } from '../src/core/robustness/metrics';
import { serveRobustness, type FromRobustness, type ToRobustness } from '../src/core/robustness/serve';
import type { RobustnessJob } from '../src/core/robustness/types';
import { addWell, createProject, type Project } from '../src/core/state/project';
import { readWellFile } from '../src/io';
import { registry } from '../src/modules';
import { DEFAULT_CANCEL_GRACE_MS, RobustnessClient, type RobustnessWorkerLike } from '../src/app/robustness/client';
import { ROBUSTNESS_WORKER_NAME, workerMode } from '../src/app/robustness/workerName';
import engineWorkerSource from '../src/app/engine.worker.ts?raw';
import { flipSearch, robustnessClass, seekTarget } from '../src/petro/robustness';
import { priorFor } from '../src/petro/robustnessPriors';

let project: Project;
let server: MessagePort;
let client: MessagePort;
let stop: () => void;
const received: FromRobustness[] = [];
let conclusionsJob: Omit<RobustnessJob, 'id'>;
let targetJob: Omit<RobustnessJob, 'id'>;
let baseD: number[];

const send = (msg: ToRobustness) => client.postMessage(msg);
const waitFor = (pred: (m: FromRobustness) => boolean, timeout = 60_000) =>
  new Promise<FromRobustness>((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const hit = received.find(pred);
      if (hit) resolve(hit);
      else if (Date.now() - t0 > timeout) reject(new Error('tiempo agotado'));
      else setTimeout(tick, 5);
    };
    tick();
  });

beforeAll(() => {
  const { well, zones } = readWellFile(csvText, 'pozo_tp_perfiles.csv');
  project = addWell(createProject(), well, zones);
  const entry = project.wells[0]!;
  const zoneD = entry.interpretation.zones.find((z) => z.name === 'D')!;
  const full = computeOnce(registry, toEngineWell(entry.well), entry.interpretation);
  baseD = zoneMetrics(full.outputs, zoneD)!;
  const dims = robustnessCatalog(registry, entry.interpretation, full, zoneD.id, priorFor).dims;
  conclusionsJob = { zoneId: zoneD.id, dims, task: { kind: 'conclusions', conclusions: defaultConclusions(zoneD, baseD) } };
  targetJob = { zoneId: zoneD.id, dims, task: { kind: 'target', request: targetRequest(zoneD, 'netPay', 30, baseD) } };
  const channel = new MessageChannel();
  server = channel.port1;
  client = channel.port2;
  // Pausa entre conclusiones más larga que la de producción: en un solo hilo deja pasar el `cancel` del test.
  stop = serveRobustness(server, registry, { flipSearch, seekTarget, robustnessClass }, { yieldTask: () => new Promise((r) => setTimeout(r, 30)) });
  client.addEventListener('message', (ev: MessageEvent<FromRobustness>) => received.push(ev.data));
  client.start();
});

afterAll(() => {
  stop();
  server.close();
  client.close();
});

describe('worker (en proceso)', () => {
  it('un trabajo nuevo cancela el anterior; el último termina con las métricas base del motor principal', async () => {
    const inputs = robustnessInputs(project, project.wells[0]!.well.id, registry);
    send({ type: 'run', job: { ...conclusionsJob, id: 'a' }, inputs });
    send({ type: 'run', job: { ...targetJob, id: 'b' }, inputs });
    await waitFor((m) => m.jobId === 'b' && m.type === 'done');
    const a = received.filter((m) => m.jobId === 'a');
    expect(a.at(-1)?.type).toBe('cancelled');
    expect(a.some((m) => m.type === 'done')).toBe(false);
    const started = received.find((m) => m.jobId === 'b' && m.type === 'started') as Extract<FromRobustness, { type: 'started' }>;
    expect(started.base).toEqual(baseD);
    expect(started.context).toEqual(inputs.preparation.context);
    const done = received.find((m) => m.jobId === 'b' && m.type === 'done') as Extract<FromRobustness, { type: 'done' }>;
    expect(done.result.outcomes[0]!.result.status).toBe('flipped');
  }, 60_000);

  it('cancelar a mitad de camino: llegan parciales y después «cancelled», sin «done»', async () => {
    const inputs = robustnessInputs(project, project.wells[0]!.well.id, registry);
    send({ type: 'run', job: { ...conclusionsJob, id: 'c' }, inputs });
    await waitFor((m) => m.jobId === 'c' && m.type === 'partial');
    send({ type: 'cancel', jobId: 'c' });
    await waitFor((m) => m.jobId === 'c' && (m.type === 'cancelled' || m.type === 'done'));
    const mine = received.filter((m) => m.jobId === 'c');
    expect(mine.some((m) => m.type === 'done')).toBe(false);
    expect(mine.filter((m) => m.type === 'partial').length).toBeLessThan(3);
    expect(mine.some((m) => m.type === 'progress')).toBe(true);
  }, 60_000);
});

describe('cliente', () => {
  class FakeWorker implements RobustnessWorkerLike {
    static all: FakeWorker[] = [];
    sent: ToRobustness[] = [];
    terminated = false;
    onmessage: ((ev: MessageEvent) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    constructor() {
      FakeWorker.all.push(this);
    }
    postMessage(m: unknown) {
      this.sent.push(m as ToRobustness);
    }
    terminate() {
      this.terminated = true;
    }
    reply(m: FromRobustness) {
      this.onmessage?.({ data: m } as MessageEvent);
    }
  }

  it('estado por mensajes; un trabajo nuevo cancela el anterior y, sin confirmación, reemplaza el worker y reenvía', async () => {
    FakeWorker.all = [];
    const c = new RobustnessClient(() => new FakeWorker(), registry, { cancelGraceMs: 20 });
    const wellId = project.wells[0]!.well.id;
    const a = c.run(project, wellId, conclusionsJob);
    const w1 = FakeWorker.all[0]!;
    expect(w1.sent[0]).toMatchObject({ type: 'run', job: { id: a } });
    w1.reply({ type: 'started', jobId: a, context: (w1.sent[0] as Extract<ToRobustness, { type: 'run' }>).inputs.preparation.context, base: baseD, screen: null, activeKeys: [], evaluations: 1, ms: 1 });
    w1.reply({ type: 'progress', jobId: a, index: 0, evaluations: 10, bestRadius: 2 });
    expect(c.getState()).toMatchObject({ status: 'running', base: baseD, progress: { evaluations: 10 } });
    const b = c.run(project, wellId, targetJob);
    expect(w1.sent.map((m) => m.type)).toEqual(['run', 'cancel', 'run']);
    // Un mensaje tardío del trabajo viejo no pisa el estado del nuevo.
    w1.reply({ type: 'progress', jobId: a, index: 1, evaluations: 99, bestRadius: 1 });
    expect(c.getState()).toMatchObject({ status: 'running', jobId: b, progress: null });
    await new Promise((r) => setTimeout(r, 60));
    expect(w1.terminated).toBe(true);
    const w2 = FakeWorker.all[1]!;
    expect(w2.sent).toHaveLength(1);
    expect(w2.sent[0]).toMatchObject({ type: 'run', job: { id: b } });
    c.cancel();
    expect(c.getState().status).toBe('cancelled');
    w2.reply({ type: 'cancelled', jobId: b });
    await new Promise((r) => setTimeout(r, 40));
    expect(w2.terminated).toBe(false);
    c.dispose();
  });

  it('cancelar con id solo corta ese trabajo (un panel no cancela el de otro)', () => {
    FakeWorker.all = [];
    const c = new RobustnessClient(() => new FakeWorker(), registry);
    const a = c.run(project, project.wells[0]!.well.id, conclusionsJob);
    c.cancel('robustness-otro');
    expect(c.getState()).toMatchObject({ status: 'running', jobId: a });
    c.cancel(a);
    expect(c.getState().status).toBe('cancelled');
    expect(DEFAULT_CANCEL_GRACE_MS).toBeGreaterThanOrEqual(1500);
    c.dispose();
  });

  it('un mensaje desconocido (p. ej. resync del motor) o un postMessage que falla no dejan el trabajo en «running»', () => {
    FakeWorker.all = [];
    const c = new RobustnessClient(() => new FakeWorker(), registry);
    c.run(project, project.wells[0]!.well.id, conclusionsJob);
    FakeWorker.all[0]!.onmessage?.({ data: { type: 'resync', seq: 1, gen: 1, syncId: 0, message: 'x' } } as MessageEvent);
    expect(c.getState()).toMatchObject({ status: 'error' });
    expect(FakeWorker.all[0]!.terminated).toBe(true);

    const broken = new RobustnessClient(() => {
      const w = new FakeWorker();
      w.postMessage = () => {
        throw new Error('DataCloneError');
      };
      return w;
    }, registry);
    broken.run(project, project.wells[0]!.well.id, conclusionsJob);
    expect(broken.getState()).toMatchObject({ status: 'error', error: expect.stringMatching(/DataCloneError/) });
    c.dispose();
    broken.dispose();
  });
});

describe('selección de modo del worker del motor', () => {
  it('solo el nombre de «¿Qué tendría que pasar?» sirve el análisis; el resto, el motor', () => {
    expect(workerMode(ROBUSTNESS_WORKER_NAME)).toBe('robustness');
    for (const name of ['motor', 'motor-snapshots', '', undefined, null, 'que-tendria']) expect(workerMode(name)).toBe('engine');
    // engine.worker.ts despacha con esta función (y no con otra comparación propia).
    expect(engineWorkerSource).toMatch(/workerMode\(.*\) === 'robustness'\) startRobustnessWorker/);
    expect(engineWorkerSource).toMatch(/else serveEngine\(/);
  });
});
