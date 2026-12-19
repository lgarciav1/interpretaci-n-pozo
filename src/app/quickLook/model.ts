/**
 * Modelo puro del modo Quick-look (sin React ni stores):
 * pistas del visor, pestañas, presets de histograma, grupos de saturación,
 * indicadores automáticos, resumen de banderas y filtro de comandos permitidos.
 */
import type { TrackSpec } from '../../core/display';
import type { Command } from '../../ui/commands';
import type { IconName } from '../../ui/components/Icon';
import { clamp } from '../../ui/scale';
import { DEFAULT_LOOK, type ViewerLookId } from '../../viewer/look';
import { SW_MODELS_TRACK } from '../../viewer/swModels';
import { FACTORY_LAYOUTS } from '../../viewer/templates';

export type QuickLookTab = 'histogram' | 'saturation' | 'flags';

export interface QuickLookTabDef {
  id: QuickLookTab;
  label: string;
  icon: IconName;
  description: string;
}

export const QUICK_LOOK_TABS: readonly QuickLookTabDef[] = [
  {
    id: 'histogram',
    label: 'Histogramas',
    icon: 'histogram',
    description: 'Distribuciones interactivas con líneas de cutoff arrastrables.',
  },
  {
    id: 'saturation',
    label: 'Saturación',
    icon: 'droplet',
    description: 'Modelos de Sw, R0, BVW/Sh, hidrocarburo móvil y ajuste rápido de Rw.',
  },
  {
    id: 'flags',
    label: 'Flags automáticos',
    icon: 'activity',
    description: 'Indicadores de gas, arcilla, carbón y derrumbe, más banderas de cutoffs.',
  },
];

export type QuickLookCutoffKey = 'vshCutoff' | 'phiCutoff' | 'swCutoff';

export interface QuickLookHistogramPreset {
  role: 'GR' | 'VSH' | 'PHIE' | 'SW';
  label: string;
  cutoffKey: QuickLookCutoffKey | null;
  op: '≤' | '≥' | null;
}

export const QUICK_LOOK_HISTOGRAM_PRESETS: readonly QuickLookHistogramPreset[] = [
  { role: 'GR', label: 'GR', cutoffKey: null, op: null },
  { role: 'VSH', label: 'Vsh', cutoffKey: 'vshCutoff', op: '≤' },
  { role: 'PHIE', label: 'φe', cutoffKey: 'phiCutoff', op: '≥' },
  { role: 'SW', label: 'Sw', cutoffKey: 'swCutoff', op: '≤' },
];

export interface QuickLookSaturationGroup {
  id: 'models' | 'water';
  label: string;
  moduleIds: readonly string[];
}

export const QUICK_LOOK_SATURATION_GROUPS: readonly QuickLookSaturationGroup[] = [
  {
    id: 'models',
    label: 'Modelos de saturación',
    moduleIds: ['sw-archie', 'sw-simandoux', 'sw-indonesia', 'r0', 'bvw-sh', 'movable-hc'],
  },
  {
    id: 'water',
    label: 'Agua de formación',
    moduleIds: ['rw-manual'],
  },
];

export const QUICK_LOOK_SATURATION_IDS: readonly string[] = QUICK_LOOK_SATURATION_GROUPS.flatMap((g) => g.moduleIds);

export interface QuickLookIndicatorMeta {
  moduleId: string;
  role: string;
  label: string;
}

export const QUICK_LOOK_INDICATOR_META: readonly QuickLookIndicatorMeta[] = [
  { moduleId: 'ind-gas-crossover', role: 'IND_GAS', label: 'Crossover de gas' },
  { moduleId: 'ind-shale', role: 'IND_SHALE', label: 'Arcilla' },
  { moduleId: 'ind-coal', role: 'IND_COAL', label: 'Carbón' },
  { moduleId: 'ind-washout', role: 'IND_WASHOUT', label: 'Derrumbe' },
];

export interface QuickLookCutoffFlagMeta {
  role: string;
  label: string;
}

export const QUICK_LOOK_CUTOFF_FLAGS: readonly QuickLookCutoffFlagMeta[] = [
  { role: 'NET_SAND', label: 'Arena' },
  { role: 'NET_RES', label: 'Permeable' },
  { role: 'NET_PAY', label: 'Útil (Pay)' },
];

export const QUICK_LOOK_PANEL_LIMITS = {
  min: 340,
  max: 960,
  default: 600,
  wide: 780,
} as const;

export function clampQuickLookWidth(w: number): number {
  if (!Number.isFinite(w)) return QUICK_LOOK_PANEL_LIMITS.default;
  return clamp(Math.round(w * 10) / 10, QUICK_LOOK_PANEL_LIMITS.min, QUICK_LOOK_PANEL_LIMITS.max);
}

export function quickLookPanelCss(width: number, auto: boolean, wide: boolean): string {
  if (wide) return `min(calc(${QUICK_LOOK_PANEL_LIMITS.wide}px * var(--ui-scale, 1)), 62vw)`;
  const px = `calc(${clampQuickLookWidth(width)}px * var(--ui-scale, 1))`;
  return auto ? `min(${px}, 46vw)` : `min(${px}, 70vw)`;
}

const QUICK_LOOK_BASE_TRACK_IDS = ['correlation', 'depth', 'resistivity', 'porosity', 'saturation'] as const;

function cloneTrack(track: TrackSpec): TrackSpec {
  return structuredClone(track) as TrackSpec;
}

/**
 * Plantilla de pistas para Quick-look (sin tocar `project.display.layouts`):
 * Correlación, Prof., Resistividad (R0/Rt), Densidad–Neutrón, Porosidad·Sw,
 * opcionalmente Modelos de Sw, Banderas explícitas de cutoffs e Indicadores automáticos.
 */
export function quickLookTracks(look: ViewerLookId = DEFAULT_LOOK, showSwModels = false): TrackSpec[] {
  const source = FACTORY_LAYOUTS[look].petrophysics;
  const byId = new Map(source.map((t) => [t.id, t]));
  const out: TrackSpec[] = [];
  for (const id of QUICK_LOOK_BASE_TRACK_IDS) {
    const t = byId.get(id);
    if (t) out.push(cloneTrack(t));
    if (id === 'saturation' && showSwModels) {
      out.push(cloneTrack(SW_MODELS_TRACK));
    }
  }
  out.push({
    id: 'flags',
    title: 'Banderas',
    kind: 'flags',
    curves: QUICK_LOOK_CUTOFF_FLAGS.map((f) => ({ select: { role: f.role } })),
    hideWhenEmpty: true,
  });
  const indicators = byId.get('indicators');
  if (indicators) out.push(cloneTrack(indicators));
  return out;
}

export interface FlagSummary {
  flaggedSamples: number;
  validSamples: number;
  flaggedThickness: number;
  validThickness: number;
  pct: number;
  thicknessPct: number;
}

/** Resumen de muestras y espesor marcados (= 1) sobre una curva de bandera 0/1/NaN. */
export function summarizeFlagCurve(
  thickness: ArrayLike<number>,
  data: ArrayLike<number> | undefined,
  include?: (i: number) => boolean,
): FlagSummary {
  if (!data) {
    return { flaggedSamples: 0, validSamples: 0, flaggedThickness: 0, validThickness: 0, pct: 0, thicknessPct: 0 };
  }
  const len = Math.min(thickness.length, data.length);
  let flaggedSamples = 0;
  let validSamples = 0;
  let flaggedThickness = 0;
  let validThickness = 0;
  for (let i = 0; i < len; i++) {
    if (include && !include(i)) continue;
    const v = data[i]!;
    if (!Number.isFinite(v)) continue;
    const rawH = thickness[i]!;
    const h = Number.isFinite(rawH) && rawH > 0 ? rawH : 0;
    validSamples += 1;
    validThickness += h;
    if (v === 1) {
      flaggedSamples += 1;
      flaggedThickness += h;
    }
  }
  return {
    flaggedSamples,
    validSamples,
    flaggedThickness,
    validThickness,
    pct: validSamples > 0 ? (flaggedSamples / validSamples) * 100 : 0,
    thicknessPct: validThickness > 0 ? (flaggedThickness / validThickness) * 100 : 0,
  };
}

const ALLOWED_EXACT_COMMANDS = new Set(['edit:undo', 'edit:redo', 'well:load', 'well:tp', 'well:demo', 'home:open']);
const ALLOWED_COMMAND_PREFIXES = ['quick-look:', 'well:go:', 'theme:', 'scale:', 'doc:viewer-', 'doc:number-'] as const;

/** Filtro estricto de paleta/atajos mientras la app está en Quick-look. */
export function isQuickLookCommand(cmd: Pick<Command, 'id'>): boolean {
  const { id } = cmd;
  if (ALLOWED_EXACT_COMMANDS.has(id)) return true;
  if (id === 'zone:mark') return false;
  if (id.startsWith('zone:')) return true;
  return ALLOWED_COMMAND_PREFIXES.some((prefix) => id.startsWith(prefix));
}
