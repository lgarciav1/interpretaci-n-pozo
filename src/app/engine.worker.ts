/**
 * Entrada del Web Worker del motor. Es el punto de composición: une el motor genérico (core) con el registro de
 * módulos. No debe importar nada de React ni de la interfaz.
 *
 * El mismo archivo sirve también a «¿Qué tendría que pasar?» (docs/decisiones/0104) cuando el worker se crea con ese
 * nombre: así el registro de módulos se incrusta una sola vez en el HTML.
 */
import { serveEngine } from '../core/engine/serve';
import type { Endpoint } from '../core/engine/protocol';
import { registry } from '../modules';
import { startRobustnessWorker } from './robustness/workerEntry';
import { workerMode } from './robustness/workerName';

if (workerMode((self as unknown as { name?: string }).name) === 'robustness') startRobustnessWorker(self as unknown as Endpoint);
// En desarrollo el motor verifica que ningún módulo escriba en sus entradas (en producción no, por costo).
else serveEngine(self as unknown as Endpoint, registry, { checkInputs: import.meta.env.DEV });
