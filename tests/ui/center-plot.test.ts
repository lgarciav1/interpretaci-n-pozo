/** Gráficos al centro (I03): abrir desde paneles o pasos (Lorenz / Superficie 2D), lazo enlazado y vuelta con Esc. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/commands';
import { syntheticWell } from '../../src/app/demo/syntheticWell';
import { useProject } from '../../src/app/store/project';
import { GLANCE_PANEL_ID, useUi, type ShellLayout } from '../../src/app/store/ui';
import { addWell, createProject } from '../../src/core/state/project';
import { clearPlotSelection, getPlotLink, makeSelection, setPlotSelection } from '../../src/plots/link';
import { listCommands } from '../../src/ui/commands';

const BASE_LAYOUT: ShellLayout = {
  leftWidth: 292,
  rightWidth: 368,
  dockHeight: 260,
  leftAuto: true,
  rightAuto: true,
  dockAuto: true,
  leftCollapsed: true,
  rightCollapsed: false,
  dockCollapsed: false,
  wellHeader: true,
  compactHeads: false,
  panels: 'side',
};

describe('gráficos al centro (I03)', () => {
  const store = new Map<string, string>();
  const wellData = syntheticWell(120);

  beforeEach(() => {
    vi.useFakeTimers();
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    clearPlotSelection();
    useProject.getState().replace(addWell(createProject('I03'), wellData.well, wellData.zones));
    useUi.setState({
      workspace: 'petrophysics',
      taskSpace: 'interpret',
      centeredReturnSpace: null,
      layout: { ...BASE_LAYOUT },
      sideView: 'panels',
      dockTab: GLANCE_PANEL_ID,
      activeStepId: 'cutoffs',
      activeModuleId: 'cutoffs',
      panelExpanded: false,
      readingMode: false,
      presenting: false,
    });
  });

  afterEach(() => {
    clearPlotSelection();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('centra Crossplot, Histograma o MDT con el visor lateral y vuelve al espacio previo', () => {
    useUi.getState().setTaskSpace('defend');
    expect(useUi.getState().dockTab).toBe('assistant');

    useUi.getState().openCenteredPlot({ kind: 'panel', panelId: 'crossplot' });
    let s = useUi.getState();
    expect(s.taskSpace).toBe('analyze');
    expect(s.sideView).toBe('panels');
    expect(s.dockTab).toBe('crossplot');
    expect(s.centeredReturnSpace).toBe('defend');

    // Al volver restaura el espacio desde donde se abrió y la pestaña recordada.
    expect(useUi.getState().closeCenteredPlot()).toBe(true);
    s = useUi.getState();
    expect(s.taskSpace).toBe('defend');
    expect(s.dockTab).toBe('assistant');
    expect(s.centeredReturnSpace).toBeNull();

    // Lo mismo para Histograma y MDT desde Interpretar.
    useUi.getState().setTaskSpace('interpret');
    for (const id of ['histogram', 'mdt']) {
      useUi.getState().openCenteredPlot({ kind: 'panel', panelId: id });
      expect(useUi.getState().taskSpace).toBe('analyze');
      expect(useUi.getState().dockTab).toBe(id);
      expect(useUi.getState().closeCenteredPlot()).toBe(true);
      expect(useUi.getState().taskSpace).toBe('interpret');
    }
  });

  it('permite centrar un gráfico de paso (Lorenz o superficie 2D) sin perder sideView step', () => {
    useUi.setState({ activeStepId: 'permeability', activeModuleId: 'flow-capacity', sideView: 'step' });
    useUi.getState().openCenteredPlot({ kind: 'step' });

    let s = useUi.getState();
    expect(s.taskSpace).toBe('analyze');
    expect(s.sideView).toBe('step');
    expect(s.activeStepId).toBe('permeability');

    expect(useUi.getState().closeCenteredPlot()).toBe(true);
    s = useUi.getState();
    expect(s.taskSpace).toBe('interpret');
    expect(s.sideView).toBe('step');
    expect(s.activeStepId).toBe('permeability');
  });

  it('mantiene intacta la selección enlazada (lazo/rectángulo) al centrar y al volver', () => {
    const depth = wellData.well.depth.values;
    const mask = new Uint8Array(depth.length);
    mask.fill(1, 10, 25);
    const sel = makeSelection('crossplot', depth, mask, { kind: 'shapes', x: 'c:phie:PHIE', y: 'r:RT', shapes: [] });
    expect(sel).not.toBeNull();
    setPlotSelection(sel);

    useUi.getState().openCenteredPlot({ kind: 'panel', panelId: 'crossplot' });
    expect(getPlotLink().selection?.count).toBe(15);

    useUi.getState().closeCenteredPlot();
    expect(getPlotLink().selection?.count).toBe(15);
  });

  it('registra el comando plot:center para alternar gráfico al centro desde la paleta', () => {
    useUi.getState().openPanel('mdt');
    const openCmd = listCommands().find((c) => c.id === 'plot:center');
    expect(openCmd?.title).toBe('Abrir el gráfico al centro');
    openCmd?.run?.();
    expect(useUi.getState().taskSpace).toBe('analyze');

    const closeCmd = listCommands().find((c) => c.id === 'plot:center');
    expect(closeCmd?.title).toBe('Volver el gráfico al panel lateral');
    closeCmd?.run?.();
    expect(useUi.getState().taskSpace).toBe('interpret');
  });
});
