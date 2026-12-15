/** Estado del modo Presentación (no se guarda en el proyecto). Abrir no requiere pozo cargado. */
import { create } from 'zustand';

interface PresentationState {
  open: boolean;
  /** Diapositiva actual (se recuerda al cerrar: volver a abrir retoma donde quedó). */
  index: number;
  notes: boolean;
  set(patch: Partial<Omit<PresentationState, 'set'>>): void;
}

export const usePresentation = create<PresentationState>((set) => ({
  open: false,
  index: 0,
  notes: false,
  set: (patch) => set(patch),
}));

export function openPresentation(index?: number): void {
  usePresentation.getState().set({ open: true, ...(index !== undefined ? { index } : {}) });
}

export function closePresentation(): void {
  usePresentation.getState().set({ open: false });
}
