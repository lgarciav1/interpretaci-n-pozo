/**
 * Modo Quick-look: pistas puras, resumen de banderas, ciclo de entrada/salida sin efectos
 * colaterales en proyecto ni localStorage, comparación de modelos de Sw, filtro de comandos
 * y render de humo (SSR) de las 3 pestañas y del visor.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mismos mocks SSR que tests/ui/render-smoke.test.ts para renderToStaticMarkup en Node.
vi.mock('react', async (importOriginal) => {
  const mod = await importOriginal<typeof import('react')>();
  const useSyncExternalStore = (<T,>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ) => mod.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot ?? getSnapshot)) as typeof mod.useSyncExternalStore;
  return { ...mod, default: { ...mod, useSyncExternalStore }, useSyncExternalStore };
});
vi.mock('zustand', async (importOriginal) => {
  const mod = await importOriginal<typeof import('zustand')>();
  type Api = { getState(): unknown; getInitialState(): unknown };
  const patch = <T extends Api>(api: T): T => {
    api.getInitialState = () => api.getState();
    return api;
  };
  const createStore = ((createState?: unknown) => {
    if (!createState) return (cs: never) => patch((mod.createStore as () => (f: never) => Api)()(cs));
    return patch((mod.createStore as (f: never) => Api)(createState as never));
  }) as typeof mod.createStore;
  const bind = (cs: never) => {
    const api = patch((mod.createStore as (f: never) => Api)(cs));
    const useBound = (selector?: (s: unknown) => unknown) =>
      (mod.useStore as (a: Api, s?: (s: unknown) => unknown) => unknown)(api, selector);
    return Object.assign(useBound, api);
  };
  const create = ((createState?: unknown) => {
    if (!createState) return (cs: never) => bind(cs);
    return bind(createState as never);
  }) as typeof mod.create;
  return { ...mod, create, createStore };
});

import { whileQuickLook } from '../../src/app/commands';
import { syntheticWell } from '../../src/app/demo/syntheticWell';
import { useHome } from '../../src/app/home/store';
import { enterQuickLook, exitQuickLook, toggleQuickLookSwModels } from '../../src/app/quickLook/actions';
import { commands as quickLookCommands } from '../../src/app/quickLook/commands';
import {
  QUICK_LOOK_CUTOFF_FLAGS,
  QUICK_LOOK_INDICATOR_META,
  isQuickLookCommand,
  quickLookPanelCss,
  quickLookTracks,
  summarizeFlagCurve,
} from '../../src/app/quickLook/model';
import { QuickLookPanel } from '../../src/app/quickLook/QuickLookPanel';
import { QuickLookTopBar } from '../../src/app/quickLook/QuickLookTopBar';
import { useQuickLook } from '../../src/app/quickLook/store';
import { ViewerSlot } from '../../src/app/shell/ViewerSlot';
import { useProject } from '../../src/app/store/project';
import { useResults } from '../../src/app/store/results';
import { GLANCE_PANEL_ID, useUi, type ShellLayout } from '../../src/app/store/ui';
import { useViewer } from '../../src/app/store/viewer';
import { enterDefense } from '../../src/app/views/actions';
import { useViewsUi } from '../../src/app/views/store';
import { computeOnce, toEngineWell } from '../../src/core/engine/engine';
import { emptyInterpretation } from '../../src/core/interpretation';
import { addWell, createProject, setTrackLayout } from '../../src/core/state/project';
import { serializeProject } from '../../src/core/state/serialize';
import { saveView } from '../../src/core/state/views';
import { registry } from '../../src/modules';
import type { Command } from '../../src/ui/commands';
import { SW_MODELS_TRACK_ID } from '../../src/viewer/swModels';

const CUSTOM_LAYOUT: ShellLayout = {
  leftWidth: 265,
  rightWidth: 382,
  dockHeight: 215,
  leftAuto: false,
  rightAuto: false,
  dockAuto: false,
  leftCollapsed: false,
  rightCollapsed: false,
  dockCollapsed: false,
  wellHeader: true,
  compactHeads: true,
  panels: 'side',
};

const demo = syntheticWell(160);
const makeProject = () => {
  let p = addWell(createProject('Quick-look test'), demo.well, demo.zones);
  p = setTrackLayout(p, 'petrophysics', [
    { id: 'depth', title: 'Prof.', kind: 'depth' },
    { id: 'gr-only', title: 'GR', kind: 'curves', curves: [{ select: { role: 'GR' } }] },
  ]);
  return p;
};

describe('quickLookTracks', () => {
  it('devuelve las pistas limpias para classic y modern sin pistas ajenas ni collect', () => {
    for (const look of ['classic', 'modern'] as const) {
      const tracks = quickLookTracks(look, false);
      const ids = tracks.map((t) => t.id);
      expect(ids).toEqual(['correlation', 'depth', 'resistivity', 'porosity', 'saturation', 'flags', 'indicators']);
      expect(ids).not.toContain('sonic');
      expect(ids).not.toContain('permeability');
      expect(ids).not.toContain('volumetric');
      expect(ids).not.toContain('computed');
      expect(ids).not.toContain(SW_MODELS_TRACK_ID);

      const flags = tracks.find((t) => t.id === 'flags')!;
      expect(flags.collect).toBeUndefined();
      expect(flags.curves?.map((c) => ('role' in c.select ? c.select.role : ''))).toEqual(
        QUICK_LOOK_CUTOFF_FLAGS.map((f) => f.role),
      );
      expect(flags.hideWhenEmpty).toBe(true);

      const indicators = tracks.find((t) => t.id === 'indicators')!;
      expect(indicators.hideWhenEmpty).toBe(true);
      const indRoles = indicators.curves?.map((c) => ('role' in c.select ? c.select.role : '')) ?? [];
      for (const meta of QUICK_LOOK_INDICATOR_META) expect(indRoles).toContain(meta.role);
      expect(indRoles).toContain('IND_NMR_DEFICIT');
    }
  });

  it('inserta Modelos de Sw justo después de Porosidad · Sw cuando showSwModels es true', () => {
    const tracks = quickLookTracks('classic', true);
    expect(tracks.map((t) => t.id)).toEqual([
      'correlation',
      'depth',
      'resistivity',
      'porosity',
      'saturation',
      SW_MODELS_TRACK_ID,
      'flags',
      'indicators',
    ]);
  });

  it('calcula quickLookPanelCss respetando ancho wide, auto y manual acotado', () => {
    expect(quickLookPanelCss(600, true, false)).toBe('min(calc(600px * var(--ui-scale, 1)), 46vw)');
    expect(quickLookPanelCss(520, false, false)).toBe('min(calc(520px * var(--ui-scale, 1)), 70vw)');
    expect(quickLookPanelCss(520, false, true)).toBe('min(calc(780px * var(--ui-scale, 1)), 62vw)');
  });
});

describe('summarizeFlagCurve', () => {
  it('maneja curva ausente, NaN, espesor variable y máscara de zona', () => {
    expect(summarizeFlagCurve([1, 2, 3], undefined)).toEqual({
      flaggedSamples: 0,
      validSamples: 0,
      flaggedThickness: 0,
      validThickness: 0,
      pct: 0,
      thicknessPct: 0,
    });

    const thickness = [0.5, 1.0, 2.0, 1.5, 1.0];
    const data = [1, 0, NaN, 1, 0];
    expect(summarizeFlagCurve(thickness, data)).toEqual({
      flaggedSamples: 2,
      validSamples: 4,
      flaggedThickness: 2.0,
      validThickness: 4.0,
      pct: 50,
      thicknessPct: 50,
    });

    // Solo índices 1..3 (muestras válidas: i=1 (0, h=1) y i=3 (1, h=1.5); i=2 es NaN)
    const masked = summarizeFlagCurve(thickness, data, (i) => i >= 1 && i <= 3);
    expect(masked.flaggedSamples).toBe(1);
    expect(masked.validSamples).toBe(2);
    expect(masked.flaggedThickness).toBeCloseTo(1.5, 6);
    expect(masked.validThickness).toBeCloseTo(2.5, 6);
    expect(masked.pct).toBeCloseTo(50, 6);
    expect(masked.thicknessPct).toBeCloseTo(60, 6);
  });
});

describe('ciclo de entrada y salida de Quick-look', () => {
  const write = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    write.mockClear();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: write });
    useProject.getState().replace(makeProject());
    useResults.setState({ busy: false, error: null, result: null });
    useViewer.setState({ visible: { top: demo.zones[0]!.top, base: demo.zones[1]!.base }, dragging: false });
    useViewsUi.setState({ defense: null, kpisHidden: false });
    useHome.setState({ phase: 'closed', via: 'boot' });
    useQuickLook.setState({
      tab: 'histogram',
      saturationModuleId: 'sw-archie',
      flagModuleId: 'ind-gas-crossover',
      showSwModels: false,
      panelWidth: 600,
      panelAuto: true,
      panelWide: false,
      cutoffsOpen: false,
    });
    useUi.setState({
      workspace: 'petrophysics',
      taskSpace: 'interpret',
      sideView: 'step',
      dockTab: GLANCE_PANEL_ID,
      layout: { ...CUSTOM_LAYOUT },
      readingMode: false,
      presenting: false,
      quickLook: false,
      trackBuilder: false,
      toolStringOpen: false,
      zoneMarking: false,
      curtain: null,
      panelExpanded: false,
    });
    vi.advanceTimersByTime(250);
    write.mockClear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('no modifica proyecto, layouts, historial, serialización ni localStorage y restaura la disposición al salir', async () => {
    const beforeProj = useProject.getState().project;
    const beforeHistory = useProject.getState().history;
    const beforeSerialized = JSON.parse(await serializeProject(beforeProj, { codec: 'f64le-b64' }));
    const beforeLayout = useUi.getState().layout;

    enterQuickLook('saturation');
    vi.advanceTimersByTime(300);

    expect(useUi.getState().quickLook).toBe(true);
    expect(useQuickLook.getState().tab).toBe('saturation');
    expect(write).not.toHaveBeenCalled();

    // Cambios de layout (p. ej. encabezado del visor) durante Quick-look no persisten en localStorage.
    useUi.getState().setLayout({ wellHeader: !beforeLayout.wellHeader });
    vi.advanceTimersByTime(300);
    expect(write).not.toHaveBeenCalled();
    useUi.getState().setLayout({ wellHeader: beforeLayout.wellHeader });
    useUi.setState({ layout: beforeLayout });

    // readingMode está bloqueado en Quick-look
    useUi.getState().toggleReadingMode();
    expect(useUi.getState().readingMode).toBe(false);

    exitQuickLook();
    vi.advanceTimersByTime(300);

    const ui = useUi.getState();
    expect(ui.quickLook).toBe(false);
    expect(ui.layout).toBe(beforeLayout);
    expect(ui.taskSpace).toBe('interpret');
    expect(ui.workspace).toBe('petrophysics');
    expect(ui.dockTab).toBe(GLANCE_PANEL_ID);
    expect(ui.sideView).toBe('step');
    expect(write).not.toHaveBeenCalled();

    expect(useProject.getState().project).toBe(beforeProj);
    expect(useProject.getState().history).toBe(beforeHistory);
    const afterSerialized = JSON.parse(await serializeProject(useProject.getState().project, { codec: 'f64le-b64' }));
    expect(afterSerialized.project).toEqual(beforeSerialized.project);
    expect(afterSerialized.project).not.toHaveProperty('quickLook');
  });

  it('limpia modos transitorios, cierra Inicio y tiene exclusión mutua con Defensa', async () => {
    const { exploreToolString } = await import('../../src/app/home/actions');
    useHome.setState({ phase: 'open', via: 'return' });
    useUi.setState({
      readingMode: true,
      trackBuilder: true,
      toolStringOpen: true,
      zoneMarking: true,
      curtain: { snapshotId: 'snap-1' },
      panelExpanded: true,
      loadDialog: {},
      snapshotsOpen: true,
      decisionJournal: 'list',
      exportOpen: true,
      qcReportOpen: true,
      equations: { moduleId: 'sw-archie' },
      manual: {},
    });

    enterQuickLook();
    expect(useHome.getState().phase).toBe('closed');
    expect(useUi.getState()).toMatchObject({
      quickLook: true,
      readingMode: false,
      trackBuilder: false,
      toolStringOpen: false,
      zoneMarking: false,
      curtain: null,
      panelExpanded: false,
      loadDialog: null,
      snapshotsOpen: false,
      decisionJournal: null,
      exportOpen: false,
      qcReportOpen: false,
      equations: null,
      manual: null,
    });

    // enterDefense sin vistas sale de Quick-look antes de abrir el panel Vistas.
    enterDefense(0);
    expect(useUi.getState().quickLook).toBe(false);
    expect(useUi.getState().dockTab).toBe('views');

    // Explorar sarta desde Inicio también sale de Quick-look.
    enterQuickLook();
    exploreToolString();
    expect(useUi.getState().quickLook).toBe(false);
    expect(useUi.getState().toolStringOpen).toBe(true);

    // Con vistas guardadas, entrar a Defensa apaga Quick-look.
    enterQuickLook();
    const wellId = demo.well.id;
    useProject.getState().replace(
      saveView(useProject.getState().project, {
        id: 'v-ql',
        name: 'Vista QL',
        wellId,
        workspace: 'petrophysics',
        top: demo.zones[0]!.top,
        base: demo.zones[0]!.base,
        tracks: null,
        zoneId: null,
        panel: null,
      }),
    );
    enterDefense(0);
    expect(useUi.getState().presenting).toBe(true);
    expect(useUi.getState().quickLook).toBe(false);

    // Entrar de nuevo a Quick-look sale de Defensa.
    enterQuickLook('flags');
    expect(useUi.getState().presenting).toBe(false);
    expect(useViewsUi.getState().defense).toBeNull();
    expect(useUi.getState().quickLook).toBe(true);
    expect(useQuickLook.getState().tab).toBe('flags');
  });

  it('toggleQuickLookSwModels no marca el módulo activo y no commitea si falta result sin fuente explícita', () => {
    const beforeLayouts = useProject.getState().project.display.layouts;
    const beforePast = useProject.getState().history.past.length;

    // Sin result ni fuente explícita: no agrega nada a compare.
    toggleQuickLookSwModels();
    expect(useQuickLook.getState().showSwModels).toBe(true);
    expect(useProject.getState().project.wells[0]!.interpretation.compare).toEqual([]);
    expect(useProject.getState().history.past.length).toBe(beforePast);

    toggleQuickLookSwModels();
    expect(useQuickLook.getState().showSwModels).toBe(false);

    // Con result válido del pozo donde sw-archie es la fuente activa de SW: solo agrega Simandoux e Indonesia.
    useResults.setState({
      result: {
        wellId: demo.well.id,
        outputs: [{ port: 'SW', kind: 'curve', active: true, moduleId: 'sw-archie' }],
      } as never,
    });
    toggleQuickLookSwModels();
    expect(useQuickLook.getState().showSwModels).toBe(true);
    const compare = useProject.getState().project.wells[0]!.interpretation.compare;
    expect(compare).not.toContain('sw-archie');
    expect(compare).toContain('sw-simandoux');
    expect(compare).toContain('sw-indonesia');
    expect(useProject.getState().history.past.length).toBe(beforePast + 1);
    expect(useProject.getState().project.display.layouts).toBe(beforeLayouts);

    // Deshacer revierte el único commit.
    useProject.getState().undo();
    expect(useProject.getState().project.wells[0]!.interpretation.compare).toEqual([]);
    toggleQuickLookSwModels();
    expect(useQuickLook.getState().showSwModels).toBe(false);
  });
});

describe('filtro de comandos en Quick-look', () => {
  it('mantiene solo los comandos permitidos y oculta navegación de la app completa', () => {
    const sample: Command[] = [
      { id: 'quick-look:exit', title: 'Salir', group: 'Vista', run: () => {} },
      { id: 'quick-look:tab:flags', title: 'Flags', group: 'Quick-look', run: () => {} },
      { id: 'edit:undo', title: 'Deshacer', group: 'Edición', run: () => {} },
      { id: 'well:load', title: 'Cargar', group: 'Pozo', run: () => {} },
      { id: 'zone:z1', title: 'Zona A', group: 'Zonas', run: () => {} },
      { id: 'zone:mark', title: 'Marcar zona', group: 'Zonas', run: () => {} },
      { id: 'step:porosity', title: 'Paso Porosidad', group: 'Flujo', run: () => {} },
      { id: 'dock:crossplot', title: 'Crossplot', group: 'Paneles', run: () => {} },
      { id: 'space:analyze', title: 'Analizar', group: 'Vista', run: () => {} },
      { id: 'library:open', title: 'Biblioteca', group: 'Paneles', run: () => {} },
      { id: 'project:export', title: 'Exportar', group: 'Proyecto', run: () => {} },
      { id: 'theme:dark', title: 'Tema oscuro', group: 'Vista', run: () => {} },
      { id: 'scale:compact', title: 'Compacto', group: 'Vista', run: () => {} },
      { id: 'home:open', title: 'Inicio', group: 'Vista', run: () => {} },
      { id: 'doc:viewer-zoom', title: 'Zoom', group: 'Visor', keys: '+' },
    ];
    expect(whileQuickLook(sample, false)).toHaveLength(sample.length);
    const filteredIds = whileQuickLook(sample, true).map((c) => c.id);
    expect(filteredIds).toEqual([
      'quick-look:exit',
      'quick-look:tab:flags',
      'edit:undo',
      'well:load',
      'zone:z1',
      'theme:dark',
      'scale:compact',
      'home:open',
      'doc:viewer-zoom',
    ]);
    expect(isQuickLookCommand({ id: 'quick-look:open' })).toBe(true);
    expect(isQuickLookCommand({ id: 'zone:mark' })).toBe(false);

    useUi.setState({ quickLook: false, presenting: false });
    expect(quickLookCommands().map((c) => c.id)).toEqual(['quick-look:open']);
    useUi.setState({ quickLook: true });
    expect(quickLookCommands().map((c) => c.id)).toEqual([
      'quick-look:exit',
      'quick-look:tab:histogram',
      'quick-look:tab:saturation',
      'quick-look:tab:flags',
      'quick-look:sw-models',
    ]);
    useUi.setState({ quickLook: false });
  });
});

describe('render de humo SSR de Quick-look', () => {
  const prevUi = useUi.getState();
  const prevQl = useQuickLook.getState();
  const prevProj = useProject.getState().project;
  const prevRes = useResults.getState();

  afterEach(() => {
    useProject.getState().replace(prevProj);
    useUi.setState(prevUi);
    useQuickLook.setState(prevQl);
    useResults.setState(prevRes);
  });

  it('renderiza QuickLookTopBar, las 3 pestañas sin pozo y con pozo + motor, y ViewerSlot en Quick-look', () => {
    useUi.setState({ quickLook: true, presenting: false, readingMode: false, editingZoneId: null });
    useProject.getState().replace(createProject('QL vacío'));
    useResults.setState({ busy: false, error: null, result: null });

    expect(renderToStaticMarkup(createElement(QuickLookTopBar))).toContain('quick-look-exit');
    for (const tab of ['histogram', 'saturation', 'flags'] as const) {
      useQuickLook.setState({ tab });
      const html = renderToStaticMarkup(createElement(QuickLookPanel));
      expect(html).toContain('quick-look-panel');
      expect(html).toContain('Cargar pozo');
    }

    const { well, zones } = syntheticWell(160);
    const interp = { ...emptyInterpretation(), zones };
    const run = computeOnce(registry, toEngineWell(well), interp);
    useProject.getState().replace(addWell(createProject('QL pozo'), well, zones));
    useResults.setState({
      busy: false,
      error: null,
      result: {
        ...run,
        wellId: well.id,
        seq: 1,
        gen: 1,
        roundTripMs: 2.5,
        coalesced: 0,
        context: {
          wellId: well.id,
          depthLength: well.depth.values.length,
          depthFirst: well.depth.values[0]!,
          depthLast: well.depth.values.at(-1)!,
          curves: [],
          interpretation: interp,
          preparation: null,
          sources: run.sources,
          zones: [],
        },
      } as never,
    });

    useQuickLook.setState({ tab: 'histogram', cutoffsOpen: false });
    const histHtml = renderToStaticMarkup(createElement(QuickLookPanel));
    expect(histHtml).toContain('ql-hist-pills');
    expect(histHtml).toContain('ql-cutoffs-bar');
    expect(histHtml).toContain('histogram-panel');

    useQuickLook.setState({ tab: 'saturation', saturationModuleId: 'movable-hc' });
    const satHtml = renderToStaticMarkup(createElement(QuickLookPanel));
    expect(satHtml).toContain('ql-saturation-tab');
    expect(satHtml).toContain('ql-sw-models-toggle');
    expect(satHtml).toContain('ql-sat-module-rw-manual');
    expect(satHtml).not.toContain('movable-open-rt-rxo');

    useQuickLook.setState({ tab: 'flags', flagModuleId: 'ind-gas-crossover' });
    const flagsHtml = renderToStaticMarkup(createElement(QuickLookPanel));
    expect(flagsHtml).toContain('ql-flags-tab');
    expect(flagsHtml).toContain('ql-flag-row-ind-gas-crossover');
    expect(flagsHtml).toContain('ql-flag-row-ind-washout');
    expect(flagsHtml).toContain('ql-flag-cutoffs');

    const viewerHtml = renderToStaticMarkup(createElement(ViewerSlot));
    expect(viewerHtml).toContain('is-quick-look');
    expect(viewerHtml).toContain('ql-viewer-sw-models');
  });
});
