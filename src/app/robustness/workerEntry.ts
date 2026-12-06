/**
 * Arranque de «¿Qué tendría que pasar?» dentro de un Web Worker (docs/decisiones/0104). Punto de composición: une el
 * servidor genérico del núcleo con el registro de módulos y el buscador de `src/petro/robustness.ts`.
 *
 * No tiene un archivo de worker propio: reusa el del motor (`src/app/engine.worker.ts`), que despacha por el nombre del
 * worker. Un `?worker&inline` aparte duplicaría en el HTML todo el registro de módulos (+1,8 MB medidos, sobre todo el
 * modelo de facies); compartido, el agregado es solo el buscador y este servidor.
 */
import type { Endpoint } from '../../core/engine/protocol';
import { serveRobustness } from '../../core/robustness/serve';
import { registry } from '../../modules';
import { flipSearch, robustnessClass, seekTarget } from '../../petro/robustness';

export { ROBUSTNESS_WORKER_NAME } from './workerName';

export function startRobustnessWorker(endpoint: Endpoint): () => void {
  return serveRobustness(endpoint, registry, { flipSearch, seekTarget, robustnessClass });
}
