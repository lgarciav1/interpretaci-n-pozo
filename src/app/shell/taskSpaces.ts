/**
 * Espacios por tarea (I02, ADR 0102): cuatro disposiciones del armazón ortogonales al espacio de dominio
 * (`petrophysics` / `geology`), con atajos `Alt+1..4`, persistencia de anchos por disposición en `localStorage` y
 * transiciones desde los pasos del flujo sin desmontar el visor ni recalcular el motor.
 */
import type { IconName } from '../../ui/components/Icon';
import { clamp } from '../../ui/scale';

export type TaskSpaceId = 'load' | 'interpret' | 'analyze' | 'defend';

export const TASK_SPACE_STORAGE_KEY = 'pozo.ui.taskSpaces';

export const ANALYZE_VIEWER_LIMITS = { min: 240, max: 680, default: 340 } as const;

/** Paneles gráficos que al abrir «Analizar» se muestran al centro. */
export const PLOT_PANEL_IDS: ReadonlySet<string> = new Set([
  'crossplot',
  'histogram',
  'mdt',
  'core',
  'core-calibration',
  'zone-distribution',
  'trends',
  'formation-water',
  'scal',
  'micp',
  'rock-typing',
  'saturation-height',
  'invasion-radial',
]);

export interface TaskSpaceDef {
  id: TaskSpaceId;
  label: string;
  short: string;
  digit: '1' | '2' | '3' | '4';
  icon: IconName;
  description: string;
}

export const TASK_SPACES: readonly TaskSpaceDef[] = [
  {
    id: 'load',
    label: 'Cargar y QC',
    short: 'Cargar',
    digit: '1',
    icon: 'check-circle',
    description: 'Columna de curvas abierta, visor y control de calidad.',
  },
  {
    id: 'interpret',
    label: 'Interpretar',
    short: 'Interpretar',
    digit: '2',
    icon: 'sliders',
    description: 'Visor ancho con el paso de interpretación a la derecha.',
  },
  {
    id: 'analyze',
    label: 'Analizar',
    short: 'Analizar',
    digit: '3',
    icon: 'scatter',
    description: 'Gráfico principal al centro con el visor angosto como referencia enlazada.',
  },
  {
    id: 'defend',
    label: 'Defender',
    short: 'Defender',
    digit: '4',
    icon: 'present',
    description: 'Sumario, Asistente en Defensa y vistas guardadas junto al visor.',
  },
];

export interface TaskSpaceMemory {
  leftWidth?: number;
  rightWidth?: number;
  leftAuto?: boolean;
  rightAuto?: boolean;
  leftCollapsed?: boolean;
  rightCollapsed?: boolean;
  analyzeViewerWidth?: number;
  dockTab?: string;
}

export type TaskSpaceMap = Partial<Record<TaskSpaceId, TaskSpaceMemory>>;

interface StoredTaskSpaces {
  version: 1;
  spaces: TaskSpaceMap;
}

function defaultStorage(): Storage | undefined {
  return typeof localStorage !== 'undefined' ? localStorage : undefined;
}

export function clampAnalyzeViewerWidth(w: number): number {
  if (!Number.isFinite(w)) return ANALYZE_VIEWER_LIMITS.default;
  return clamp(Math.round(w * 10) / 10, ANALYZE_VIEWER_LIMITS.min, ANALYZE_VIEWER_LIMITS.max);
}

export function loadTaskSpaceMap(storage: Storage | undefined = defaultStorage()): TaskSpaceMap {
  try {
    const raw = storage?.getItem(TASK_SPACE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredTaskSpaces> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.spaces !== 'object' || !parsed.spaces) return {};
    return { ...parsed.spaces };
  } catch {
    return {};
  }
}

export function saveTaskSpaceMap(spaces: TaskSpaceMap, storage: Storage | undefined = defaultStorage()): void {
  try {
    const payload: StoredTaskSpaces = { version: 1, spaces };
    storage?.setItem(TASK_SPACE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // sin almacenamiento disponible: las preferencias duran la sesión
  }
}

export function defaultMemoryFor(space: TaskSpaceId): TaskSpaceMemory {
  switch (space) {
    case 'load':
      return { leftCollapsed: false, rightCollapsed: false };
    case 'interpret':
      return { leftCollapsed: true, rightCollapsed: false };
    case 'analyze':
      return {
        leftCollapsed: true,
        rightCollapsed: false,
        analyzeViewerWidth: ANALYZE_VIEWER_LIMITS.default,
        dockTab: 'crossplot',
      };
    case 'defend':
      return {
        leftCollapsed: true,
        rightCollapsed: false,
        rightWidth: 440,
        rightAuto: false,
        dockTab: 'assistant',
      };
  }
}

const LOAD_STEPS = new Set(['load', 'qc', 'preparation']);
const DEFEND_STEPS = new Set(['summary', 'volumetrics']);
const INTERPRET_STEPS = new Set(['zones', 'shale', 'porosity', 'rw', 'saturation', 'permeability', 'cutoffs', 'lithology', 'geology']);

/** Disposición recomendada al elegir un paso del flujo guiado (null si no impone cambio). */
export function stepTaskSpace(stepId: string): TaskSpaceId | null {
  if (LOAD_STEPS.has(stepId)) return 'load';
  if (DEFEND_STEPS.has(stepId)) return 'defend';
  if (INTERPRET_STEPS.has(stepId)) return 'interpret';
  return null;
}

/** Elige qué panel gráfico abrir al pasar a «Analizar». */
export function pickAnalyzePanel(currentTab: string, rememberedTab?: string): string {
  if (PLOT_PANEL_IDS.has(currentTab)) return currentTab;
  if (rememberedTab && PLOT_PANEL_IDS.has(rememberedTab)) return rememberedTab;
  return 'crossplot';
}
