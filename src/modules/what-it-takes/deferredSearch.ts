/**
 * Búsqueda diferida del objetivo al moverlo con flechas: espera una pausa y busca una sola vez. Al disparar vuelve a
 * leer el estado ACTUAL (`current`): si la usuaria cambió de zona o de pozo, o si hay un análisis de conclusiones en
 * curso, no hace nada (así una flecha seguida de «Analizar» no cancela el análisis). Toda acción explícita (Buscar,
 * Enter, Analizar, cambiar de métrica, de zona o de pozo) tiene que llamar a `cancel()`. Puro (solo temporizadores).
 */
export interface DeferredSearch {
  /** Programa una búsqueda para la zona `key` con el valor `value` (reemplaza la anterior). */
  schedule(key: string, value: number): void;
  cancel(): void;
  pending(): boolean;
}

export function createDeferredSearch(
  delayMs: number,
  run: (key: string, value: number) => void,
  current: () => { key: string; busy: boolean },
): DeferredSearch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    schedule(key, value) {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        const now = current();
        if (now.key !== key || now.busy) return;
        run(key, value);
      }, delayMs);
    },
    cancel,
    pending: () => timer !== null,
  };
}
