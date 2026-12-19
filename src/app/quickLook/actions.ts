/**
 * Acciones de entrada, salida y comparación de modelos de Sw en Quick-look.
 * No modifica `project.display.layouts` ni persiste estado de UI.
 */
import { activeWellEntry, setCompare } from '../../core/state/project';
import { swModelsToCompare } from '../../viewer/swModels';
import { closeHome } from '../home/actions';
import { useSelectionActionsUi } from '../selectionActions/store';
import { useProject } from '../store/project';
import { useResults } from '../store/results';
import { useUi } from '../store/ui';
import { stopTrendTool } from '../trends/actions';
import { exitDefense } from '../views/actions';
import { useViewsUi } from '../views/store';
import type { QuickLookTab } from './model';
import { useQuickLook } from './store';

/** Entra al modo Quick-look limpiando estados transitorios incompatibles. */
export function enterQuickLook(tab?: QuickLookTab): void {
  if (useViewsUi.getState().defense || useUi.getState().presenting) {
    exitDefense({ restoreRange: false });
  }
  stopTrendTool();
  closeHome();
  useSelectionActionsUi.getState().close();
  useUi.setState({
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
  if (tab) useQuickLook.getState().set({ tab });
}

/** Sale de Quick-look restaurando intacta la disposición de la app completa. */
export function exitQuickLook(): void {
  if (!useUi.getState().quickLook) return;
  useUi.setState({ quickLook: false });
  if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-testid="quick-look-open"]')?.focus({ preventScroll: true });
    });
  }
}

/** Alterna entre Quick-look y la aplicación completa. */
export function toggleQuickLook(): void {
  if (useUi.getState().quickLook) exitQuickLook();
  else enterQuickLook();
}

/**
 * Alterna la pista «Modelos de Sw» en el visor Quick-look sin tocar `project.display.layouts`.
 * Al activarla, habilita `compare` para los modelos faltantes en un único commit deshacible.
 */
export function toggleQuickLookSwModels(): void {
  const next = !useQuickLook.getState().showSwModels;
  useQuickLook.getState().set({ showSwModels: next });
  if (!next) return;
  const entry = activeWellEntry(useProject.getState().project);
  if (!entry) return;
  const result = useResults.getState().result;
  const explicitSw = entry.interpretation.sources.SW;
  const activeSwModuleId =
    result && result.wellId === entry.well.id
      ? (result.outputs.find((o) => o.port === 'SW' && o.kind === 'curve' && o.active)?.moduleId ?? null)
      : explicitSw?.kind === 'module'
        ? explicitSw.moduleId
        : undefined;
  // Sin resultado vigente del pozo ni fuente explícita, no se marca como alternativa un módulo posiblemente activo.
  if (activeSwModuleId === undefined) return;
  const missing = swModelsToCompare(entry.interpretation.compare, activeSwModuleId);
  if (missing.length === 0) return;
  useProject
    .getState()
    .commit('Comparar modelos de Sw', (p) => missing.reduce((acc, id) => setCompare(acc, entry.well.id, id, true), p));
}
