/** Espacios por tarea (I02, ADR 0102): disposiciones, persistencia por espacio, atajos Alt+1..4 y transición desde el flujo. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/app/commands';
import { syntheticWell } from '../../src/app/demo/syntheticWell';
import { currentFlow, openStep } from '../../src/app/flow/useFlow';
import { ANALYZE_VIEWER_LIMITS, TASK_SPACES, TASK_SPACE_STORAGE_KEY, stepTaskSpace } from '../../src/app/shell/taskSpaces';
import { useProject } from '../../src/app/store/project';
import { GLANCE_PANEL_ID, useUi, type ShellLayout } from '../../src/app/store/ui';
import { sameEngineInputs } from '../../src/core/interpretation';
import { addWell, createProject } from '../../src/core/state/project';
import { commandForKey, listCommands, type KeyEventLike } from '../../src/ui/commands';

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

const altKey = (digit: string): KeyEventLike => ({ key: digit, ctrlKey: false, metaKey: false, shiftKey: false, altKey: true });

describe('espacios por tarea (I02)', () => {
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
    useProject.getState().replace(addWell(createProject('I02'), wellData.well, wellData.zones));
    useUi.setState({
      workspace: 'petrophysics',
      taskSpace: 'interpret',
      analyzeViewerWidth: ANALYZE_VIEWER_LIMITS.default,
      assistantModeRequest: null,
      layout: { ...BASE_LAYOUT },
      sideView: 'step',
      dockTab: GLANCE_PANEL_ID,
      activeStepId: 'cutoffs',
      activeModuleId: null,
      panelExpanded: false,
      readingMode: false,
      presenting: false,
    });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('cambia entre las 4 disposiciones sin tocar los datos del proyecto ni entradas del motor', () => {
    const beforeProj = useProject.getState().project;
    const beforeInterp = beforeProj.wells[0]!.interpretation;

    useUi.getState().setTaskSpace('load');
    let s = useUi.getState();
    expect(s.taskSpace).toBe('load');
    expect(s.layout.leftCollapsed).toBe(false);
    expect(s.layout.rightCollapsed).toBe(false);
    expect(s.activeStepId).toBe('qc');

    useUi.getState().setTaskSpace('analyze');
    s = useUi.getState();
    expect(s.taskSpace).toBe('analyze');
    expect(s.layout.leftCollapsed).toBe(true);
    expect(s.layout.panels).toBe('side');
    expect(s.sideView).toBe('panels');
    expect(s.dockTab).toBe('crossplot');

    useUi.getState().setTaskSpace('defend');
    s = useUi.getState();
    expect(s.taskSpace).toBe('defend');
    expect(s.layout.leftCollapsed).toBe(true);
    expect(s.sideView).toBe('panels');
    expect(s.dockTab).toBe('assistant');
    expect(s.assistantModeRequest?.mode).toBe('defense');

    useUi.getState().setTaskSpace('interpret');
    s = useUi.getState();
    expect(s.taskSpace).toBe('interpret');
    expect(s.sideView).toBe('step');

    const afterProj = useProject.getState().project;
    expect(afterProj).toBe(beforeProj);
    expect(sameEngineInputs(beforeInterp, afterProj.wells[0]!.interpretation)).toBe(true);
  });

  it('recuerda los anchos y pestañas propios de cada disposición en localStorage', () => {
    useUi.getState().setTaskSpace('load');
    useUi.getState().setLayout({ leftWidth: 333, leftAuto: false });
    useUi.getState().setTaskSpace('analyze');
    useUi.getState().setAnalyzeViewerWidth(410);
    useUi.getState().set({ dockTab: 'histogram' });
    useUi.getState().setTaskSpace('interpret');
    useUi.getState().setLayout({ rightWidth: 425, rightAuto: false });

    // Volver a Cargar y Analizar restaura sus anchos y gráficos recordados.
    useUi.getState().setTaskSpace('load');
    expect(useUi.getState().layout.leftWidth).toBe(333);
    useUi.getState().setTaskSpace('analyze');
    expect(useUi.getState().analyzeViewerWidth).toBe(410);
    expect(useUi.getState().dockTab).toBe('histogram');

    const persisted = JSON.parse(store.get(TASK_SPACE_STORAGE_KEY) ?? '{}');
    expect(persisted.version).toBe(1);
    expect(persisted.spaces.load.leftWidth).toBe(333);
    expect(persisted.spaces.analyze.analyzeViewerWidth).toBe(410);
    expect(persisted.spaces.interpret.rightWidth).toBe(425);
  });

  it('transiciona automáticamente desde Calidad → Cargar y QC y Sumario → Defender', () => {
    expect(stepTaskSpace('qc')).toBe('load');
    expect(stepTaskSpace('summary')).toBe('defend');
    expect(stepTaskSpace('cutoffs')).toBe('interpret');

    const flow = currentFlow().states;
    openStep(flow.find((s) => s.def.id === 'qc')!);
    expect(useUi.getState().taskSpace).toBe('load');
    expect(useUi.getState().layout.leftCollapsed).toBe(false);
    expect(useUi.getState().activeStepId).toBe('qc');

    openStep(flow.find((s) => s.def.id === 'summary')!);
    expect(useUi.getState().taskSpace).toBe('defend');
    expect(useUi.getState().activeStepId).toBe('summary');

    useUi.getState().setTaskSpace('analyze');
    openStep(flow.find((s) => s.def.id === 'cutoffs')!);
    expect(useUi.getState().taskSpace).toBe('interpret');
    expect(useUi.getState().sideView).toBe('step');
  });

  it('expone atajos Alt+1..4 y comandos en la paleta (deshabilitados al presentar)', () => {
    const cmds = listCommands();
    for (const sp of TASK_SPACES) {
      const hit = commandForKey(cmds, altKey(sp.digit), { mac: false, typing: false, dialogOpen: false });
      expect(hit?.id).toBe(`space:${sp.id}`);
      hit?.run?.();
      expect(useUi.getState().taskSpace).toBe(sp.id);
    }

    useUi.setState({ presenting: true });
    expect(commandForKey(listCommands(), altKey('3'), { mac: false, typing: false, dialogOpen: false })).toBeNull();
  });
});
