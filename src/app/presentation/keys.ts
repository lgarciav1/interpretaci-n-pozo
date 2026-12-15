/** Teclado del modo Presentación, como función pura (se prueba sin DOM). */

export type DeckAction =
  | { kind: 'go'; index: number }
  | { kind: 'exit' }
  | { kind: 'fullscreen' }
  | { kind: 'notes' };

export interface DeckKey {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/**
 * Qué hace una tecla con la diapositiva `index` de `total` (null: nada, dejarla pasar).
 * → / Espacio / AvPág / ↓ siguiente; ← / RePág / ↑ / Retroceso anterior; Inicio / Fin; Esc salir; F pantalla completa;
 * N notas. Los modificadores (Ctrl, ⌘, Alt) se dejan al navegador.
 */
export function deckActionForKey(e: DeckKey, index: number, total: number): DeckAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const last = total - 1;
  const go = (i: number): DeckAction => ({ kind: 'go', index: Math.min(last, Math.max(0, i)) });
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
    case ' ':
    case 'Spacebar':
    case 'Enter':
      return go(index + 1);
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
    case 'Backspace':
      return go(index - 1);
    case 'Home':
      return go(0);
    case 'End':
      return go(last);
    case 'Escape':
      return { kind: 'exit' };
    case 'f':
    case 'F':
      return { kind: 'fullscreen' };
    case 'n':
    case 'N':
      return { kind: 'notes' };
    default:
      return null;
  }
}
