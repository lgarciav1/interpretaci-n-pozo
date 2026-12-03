/** Biblioteca de herramientas (I01, ADR 0101): agrupación, extensibilidad, búsqueda, fijado en riel y recientes. */
import { describe, expect, it } from 'vitest';
import { registry } from '../../src/modules';
import { listCommands } from '../../src/ui/commands';
import type { DockPanelDef } from '../../src/ui/dockPanel';
import { DOCK_PANELS } from '../../src/app/shell/dockPanels';
import { splitRail } from '../../src/app/shell/SidePanel';
import {
  DEFAULT_PINNED_IDS,
  LIBRARY_GROUPS,
  REQUIRED_TOOL_IDS,
  buildLibrarySections,
  loadToolPrefs,
  recordRecentTool,
  toggleToolPin,
} from '../../src/app/shell/toolLibrary';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => {
      data.delete(k);
    },
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('biblioteca de herramientas (I01)', () => {
  it('agrupa todas las herramientas de DOCK_PANELS en cuatro secciones sin duplicados ni pérdidas', () => {
    const view = buildLibrarySections(DOCK_PANELS, {
      query: '',
      pinnedIds: DEFAULT_PINNED_IDS,
      recentIds: [],
      modules: registry.modules,
      commands: listCommands(),
    });
    expect(view.groups.map((g) => g.label)).toEqual(LIBRARY_GROUPS.map((g) => g.label));
    const listedIds = view.groups.flatMap((g) => g.items.map((x) => x.panel.id));
    expect(listedIds.length).toBe(DOCK_PANELS.length);
    expect(new Set(listedIds).size).toBe(DOCK_PANELS.length);
  });

  it('un panel nuevo registrado aparece solo en «Interpretación y laboratorio» y responde a la búsqueda', () => {
    const custom: DockPanelDef = {
      id: 'mi-modulo-test',
      title: 'Saturación experimental',
      icon: 'activity',
      description: 'Cálculo de saturación con parámetro experimental de laboratorio.',
      component: () => null,
    };
    const view = buildLibrarySections([...DOCK_PANELS, custom], {
      query: 'experimental',
      pinnedIds: DEFAULT_PINNED_IDS,
      recentIds: [],
      modules: registry.modules,
      commands: [],
    });
    expect(view.groups.map((g) => g.label)).toEqual(['Interpretación y laboratorio']);
    expect(view.groups[0]!.items.map((i) => i.panel.id)).toEqual(['mi-modulo-test']);
  });

  it('fijar y quitar una herramienta cambia el riel y sobrevive en localStorage; las obligatorias quedan siempre fijas', () => {
    const store = memoryStorage();
    const initial = loadToolPrefs('well-1', store);
    expect(initial.pinned).toEqual([...DEFAULT_PINNED_IDS]);

    // Fijar Agua de formación y verificar que aparece en el riel.
    const pinnedAfterAdd = toggleToolPin('well-1', 'formation-water', store);
    expect(pinnedAfterAdd).toContain('formation-water');
    expect(loadToolPrefs('well-1', store).pinned).toContain('formation-water');
    const railAdded = splitRail(DOCK_PANELS, null, loadToolPrefs('well-1', store).pinned);
    expect(railAdded.pinned.map((p) => p.id)).toContain('formation-water');

    // Quitar Tablas (no obligatoria) y comprobar persistencia.
    toggleToolPin('well-1', 'results', store);
    const reloaded = loadToolPrefs('well-1', store);
    expect(reloaded.pinned).not.toContain('results');
    expect(reloaded.pinned).toContain('formation-water');

    // Intentar desfijar cualquiera de las 5 obligatorias del profesor las mantiene fijas.
    for (const req of REQUIRED_TOOL_IDS) {
      toggleToolPin('well-1', req, store);
      expect(loadToolPrefs('well-1', store).pinned, req).toContain(req);
      expect(splitRail(DOCK_PANELS, null, loadToolPrefs('well-1', store).pinned).pinned.map((p) => p.id)).toContain(req);
    }
  });

  it('recuerda las herramientas usadas recientemente por pozo', () => {
    const store = memoryStorage();
    recordRecentTool('well-A', 'formation-water', store);
    recordRecentTool('well-A', 'micp', store);
    recordRecentTool('well-B', 'digitizer', store);

    expect(loadToolPrefs('well-A', store).recent).toEqual(['micp', 'formation-water']);
    expect(loadToolPrefs('well-B', store).recent).toEqual(['digitizer']);
  });
});
