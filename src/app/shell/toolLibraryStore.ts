/**
 * Store reactivo de preferencias de la biblioteca de herramientas (`pozo.ui.tools`), sincronizado con `localStorage`.
 */
import { create } from 'zustand';
import { loadToolPrefs, recordRecentTool, toggleToolPin, type WellToolPrefs } from './toolLibrary';

interface ToolLibraryStore {
  version: number;
  togglePin(wellId: string | null, panelId: string): void;
  recordRecent(wellId: string | null, panelId: string): void;
}

export const useToolLibrary = create<ToolLibraryStore>()((set) => ({
  version: 0,
  togglePin: (wellId, panelId) => {
    toggleToolPin(wellId, panelId);
    set((s) => ({ version: s.version + 1 }));
  },
  recordRecent: (wellId, panelId) => {
    recordRecentTool(wellId, panelId);
    set((s) => ({ version: s.version + 1 }));
  },
}));

export function readWellToolPrefs(wellId: string | null, _version: number): WellToolPrefs {
  return loadToolPrefs(wellId);
}
