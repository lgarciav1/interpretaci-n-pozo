import { createStore, useStore, type StoreApi } from 'zustand';
import type { Well } from '../../core/well';
import type { AssistantContext, Intent } from './types';

export type ViewerScope = NonNullable<AssistantContext['viewerScope']>;
export type ScopeMode = 'well' | 'viewer';

export interface HistoryEntry {
  id: number;
  question: string;
  previousIntent: Intent | null;
  scope?: ViewerScope;
}

interface Session {
  scopeMode: ScopeMode;
  active: HistoryEntry | null;
  history: readonly HistoryEntry[];
  setScopeMode(mode: ScopeMode): void;
  submit(entry: Omit<HistoryEntry, 'id'>, replayId?: number): void;
  clear(): void;
}

// Cada pozo conserva su sesión al reubicar o volver a abrir el panel. Abrir otro
// proyecto tiene sus propios objetos de pozo y, por lo tanto, su propia sesión.
const sessions = new WeakMap<Well, StoreApi<Session>>();

function sessionFor(well: Well): StoreApi<Session> {
  const existing = sessions.get(well);
  if (existing) return existing;
  let sequence = 0;
  const store = createStore<Session>()(set => ({
    scopeMode: 'well',
    active: null,
    history: [],
    setScopeMode: scopeMode => set({ scopeMode }),
    submit(entry, replayId) {
      const active = { ...entry, id: replayId ?? ++sequence };
      set(state => ({
        active,
        history: [active, ...state.history.filter(item => item.id !== active.id)].slice(0, 8),
      }));
    },
    clear: () => set({ active: null }),
  }));
  sessions.set(well, store);
  return store;
}

export function useAssistantSession(well: Well): Session {
  return useStore(sessionFor(well));
}
