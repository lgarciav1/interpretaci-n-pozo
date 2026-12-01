/**
 * Escenarios temporales del Asistente (0098): viven en memoria, por pozo, fuera del proyecto. No entran en deshacer,
 * autoguardado ni snapshots; se pierden al cambiar de pozo o recargar la página.
 */
import { create } from 'zustand';
import { changeIdentity, upsertChange, type Scenario, type ScenarioChange } from '../../../core/state/scenarios';

/** Escenarios simultáneos: cada uno es una corrida completa del motor aislado. */
export const MAX_SCENARIOS = 3;

export interface ScenarioDraft extends Scenario {
  /** Zona que destaca la comparación (null = todo el pozo). */
  focusZoneId: string | null;
}

interface ScenarioStore {
  wellId: string | null;
  scenarios: ScenarioDraft[];
  activeId: string | null;
  /** Pedido de abrir la pestaña Escenarios (lo consume el panel del Asistente). */
  openRequest: number;
  reset(wellId: string | null): void;
  add(wellId: string, init?: Partial<Omit<ScenarioDraft, 'id'>>): string | null;
  remove(id: string): void;
  select(id: string): void;
  rename(id: string, name: string): void;
  setFocus(id: string, zoneId: string | null): void;
  upsert(id: string, change: ScenarioChange): void;
  removeChange(id: string, identity: string): void;
}

let counter = 0;
const nextId = () => `scenario-${Date.now().toString(36)}-${(++counter).toString(36)}`;

export const useScenarios = create<ScenarioStore>()((set, get) => {
  const patch = (id: string, fn: (s: ScenarioDraft) => ScenarioDraft) =>
    set({ scenarios: get().scenarios.map((s) => (s.id === id ? fn(s) : s)) });
  return {
    wellId: null,
    scenarios: [],
    activeId: null,
    openRequest: 0,
    reset(wellId) {
      if (get().wellId === wellId) return;
      set({ wellId, scenarios: [], activeId: null });
    },
    add(wellId, init = {}) {
      if (get().wellId !== wellId) set({ wellId, scenarios: [], activeId: null });
      const list = get().scenarios;
      if (list.length >= MAX_SCENARIOS) return null;
      const used = new Set(list.map((s) => s.name));
      let k = list.length + 1;
      while (used.has(`Escenario ${k}`)) k++;
      const scenario: ScenarioDraft = {
        id: nextId(),
        name: init.name?.trim() || `Escenario ${k}`,
        changes: init.changes ? init.changes.reduce<ScenarioChange[]>((acc, c) => upsertChange(acc, c), []) : [],
        focusZoneId: init.focusZoneId ?? null,
      };
      set({ scenarios: [...list, scenario], activeId: scenario.id });
      return scenario.id;
    },
    remove(id) {
      const list = get().scenarios.filter((s) => s.id !== id);
      set({ scenarios: list, activeId: get().activeId === id ? (list[list.length - 1]?.id ?? null) : get().activeId });
    },
    select(id) {
      if (get().scenarios.some((s) => s.id === id)) set({ activeId: id });
    },
    rename(id, name) {
      patch(id, (s) => ({ ...s, name }));
    },
    setFocus(id, zoneId) {
      patch(id, (s) => ({ ...s, focusZoneId: zoneId }));
    },
    upsert(id, change) {
      patch(id, (s) => ({ ...s, changes: upsertChange(s.changes, change) }));
    },
    removeChange(id, identity) {
      patch(id, (s) => ({ ...s, changes: s.changes.filter((c) => changeIdentity(c) !== identity) }));
    },
  };
});

/** Abre Escenarios con un escenario nuevo (desde una respuesta del Asistente). */
export function openScenario(wellId: string, init: Partial<Omit<ScenarioDraft, 'id'>>): string | null {
  const store = useScenarios.getState();
  const hasChanges = (init.changes?.length ?? 0) > 0;
  let id: string | null = null;
  if (hasChanges || store.scenarios.length === 0 || store.wellId !== wellId) id = store.add(wellId, init);
  useScenarios.setState((s) => ({ openRequest: s.openRequest + 1 }));
  return id;
}
