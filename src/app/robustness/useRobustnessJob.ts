/**
 * Instancia del cliente de «¿Qué tendría que pasar?» y hook mínimo para la interfaz (docs/decisiones/0104).
 * El worker se crea recién con el primer trabajo. Es el archivo del motor (`engine.worker.ts`) con otro nombre: ver
 * `workerEntry.ts`.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { sameContext } from '../../core/engine/context';
import type { RobustnessJobSpec } from '../../core/robustness/types';
import { registry } from '../../modules';
import { entryContext } from '../preparation/data';
import { selectActiveEntry, useProject } from '../store/project';
import { RobustnessClient, type RobustnessJobState, type RobustnessWorkerLike } from './client';
import EngineWorker from '../engine.worker?worker&inline';
import { ROBUSTNESS_WORKER_NAME } from './workerName';

export const robustnessClient = new RobustnessClient(() => new EngineWorker({ name: ROBUSTNESS_WORKER_NAME }) as unknown as RobustnessWorkerLike, registry);

export interface UseRobustnessJob {
  state: RobustnessJobState;
  /**
   * true si el trabajo (en curso o terminado) se calculó sobre otra interpretación o datos que los vigentes del pozo
   * activo: la interfaz tiene que mostrarlo como desactualizado o relanzarlo.
   */
  stale: boolean;
  /** Lanza un trabajo sobre el pozo activo (cancela el anterior). Devuelve el id, o null si no hay pozo activo. */
  run(spec: RobustnessJobSpec): string | null;
  cancel(): void;
}

export function useRobustnessJob(opts: { cancelOnUnmount?: boolean } = {}): UseRobustnessJob {
  const client = robustnessClient;
  const state = useSyncExternalStore(client.subscribe, client.getState);
  const entry = useProject(selectActiveEntry);
  const stale = state.status !== 'idle' && (!entry || entry.well.id !== state.wellId || !state.context || !sameContext(state.context, entryContext(entry)));
  const run = useCallback((spec: RobustnessJobSpec) => {
    const project = useProject.getState().project;
    const active = selectActiveEntry(useProject.getState());
    return active ? client.run(project, active.well.id, spec) : null;
  }, [client]);
  const cancel = useCallback(() => client.cancel(), [client]);
  const cancelOnUnmount = opts.cancelOnUnmount ?? true;
  useEffect(() => (cancelOnUnmount ? () => client.cancel() : undefined), [client, cancelOnUnmount]);
  return { state, stale, run, cancel };
}
