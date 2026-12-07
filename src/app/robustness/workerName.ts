/** Nombre del worker de «¿Qué tendría que pasar?»: `engine.worker.ts` lo usa para elegir qué servir (0104). */
export const ROBUSTNESS_WORKER_NAME = 'que-tendria-que-pasar';

/**
 * Qué sirve el archivo del motor según el nombre con que se creó el worker. Cualquier otro nombre (los del motor
 * principal y de snapshots, o ninguno) sirve el motor, como antes de 0104.
 */
export function workerMode(name: unknown): 'robustness' | 'engine' {
  return name === ROBUSTNESS_WORKER_NAME ? 'robustness' : 'engine';
}
