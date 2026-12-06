/**
 * Intervalo de trabajo de la sesión: un tramo de profundidad que no es una zona.
 * Limita el histograma, el crossplot y los cuatro espesores del tablero. No se guarda en el proyecto.
 */
import { create } from 'zustand';

export interface WorkIntervalStore {
  top: number | null;
  base: number | null;
  /** Cuando está prendido, histograma y crossplot cuentan solo este tramo. */
  limitPlots: boolean;
  setRange(top: number, base: number): void;
  setEdge(which: 'top' | 'base', value: number | null): void;
  clear(): void;
  setLimitPlots(on: boolean): void;
}

export const useWorkInterval = create<WorkIntervalStore>((set) => ({
  top: null,
  base: null,
  limitPlots: true,
  setRange(top, base) {
    if (!Number.isFinite(top) || !Number.isFinite(base)) return;
    const lo = Math.min(top, base);
    const hi = Math.max(top, base);
    if (!(hi > lo)) return;
    set({ top: lo, base: hi, limitPlots: true });
  },
  setEdge(which, value) {
    if (value != null && !Number.isFinite(value)) return;
    set({ [which]: value });
  },
  clear() {
    set({ top: null, base: null });
  },
  setLimitPlots(on) {
    set({ limitPlots: on });
  },
}));

/** Tramo vigente para gráficos, o null si no hay que limitar. */
export function plotIntervalOf(s: Pick<WorkIntervalStore, 'top' | 'base' | 'limitPlots'>): { top: number; base: number } | null {
  if (!s.limitPlots || s.top == null || s.base == null) return null;
  const top = Math.min(s.top, s.base);
  const base = Math.max(s.top, s.base);
  return base > top ? { top, base } : null;
}

/** Envuelve un filtro de muestras con el intervalo de trabajo. */
export function limitInclude(depth: ArrayLike<number>, include: (i: number) => boolean, range: { top: number; base: number } | null): (i: number) => boolean {
  if (!range) return include;
  const { top, base } = range;
  return (i) => include(i) && depth[i]! >= top && depth[i]! <= base;
}
