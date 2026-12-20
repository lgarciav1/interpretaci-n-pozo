/**
 * Estado efímero de la interfaz Quick-look (no se guarda en el proyecto ni en localStorage).
 */
import { create } from 'zustand';
import { clampQuickLookWidth, QUICK_LOOK_PANEL_LIMITS, type QuickLookTab } from './model';

export interface QuickLookStore {
  tab: QuickLookTab;
  saturationModuleId: string;
  flagModuleId: string;
  showSwModels: boolean;
  panelWidth: number;
  panelAuto: boolean;
  panelWide: boolean;
  cutoffsOpen: boolean;
  set(patch: Partial<Omit<QuickLookStore, 'set'>>): void;
}

export const useQuickLook = create<QuickLookStore>()((set) => ({
  tab: 'histogram',
  saturationModuleId: 'sw-archie',
  flagModuleId: 'ind-gas-crossover',
  showSwModels: false,
  panelWidth: QUICK_LOOK_PANEL_LIMITS.default,
  panelAuto: true,
  panelWide: false,
  cutoffsOpen: false,
  set: (patch) =>
    set(() => ({
      ...patch,
      ...(patch.panelWidth !== undefined ? { panelWidth: clampQuickLookWidth(patch.panelWidth) } : {}),
    })),
}));
