/**
 * Biblioteca de herramientas (I01, ADR 0101): agrupación, descripciones, atajos, búsqueda sin acentos y persistencia
 * personal (fijadas al riel y usadas recientemente por pozo) en `localStorage`.
 */
import type { AnyModule } from '../../core/module';
import { commandKeys, fold, type Command } from '../../ui/commands';
import type { DockPanelDef } from '../../ui/dockPanel';

export const TOOL_STORAGE_KEY = 'pozo.ui.tools';
export const DEFAULT_TOOLS_BUCKET = '__default__';
export const MAX_RECENT_TOOLS = 6;

/** Los cinco módulos obligatorios del profesor quedan siempre fijos en el riel con nombre completo. */
export const REQUIRED_TOOL_IDS = ['crossplot', 'histogram', 'mdt', 'core', 'trends'] as const;
export const DEFAULT_PINNED_IDS = ['glance', 'results', 'diagnostics', ...REQUIRED_TOOL_IDS] as const;

export type ToolGroupId = 'required' | 'interp' | 'data' | 'defense';

export interface ToolGroupDef {
  id: ToolGroupId;
  label: string;
}

export const LIBRARY_GROUPS: readonly ToolGroupDef[] = [
  { id: 'required', label: 'Obligatorias del TP' },
  { id: 'interp', label: 'Interpretación y laboratorio' },
  { id: 'data', label: 'Datos y validación' },
  { id: 'defense', label: 'Defensa y consulta' },
];

const DATA_GROUP_IDS = new Set([
  'results',
  'diagnostics',
  'preparation',
  'core-calibration',
  'model-tournament',
  'digitizer',
  'zone-distribution',
  'zone-distributions',
  'zone-cards',
  'zones',
  'cross-check',
]);

const DEFENSE_GROUP_IDS = new Set(['glance', 'assistant', 'views', 'provenance', 'engine']);
const REQUIRED_SET = new Set<string>(REQUIRED_TOOL_IDS);

/** Mapa explícito panel → módulo del registro cuando no comparten exactamente el mismo id. */
const PANEL_TO_MODULE: Readonly<Record<string, string>> = {
  scal: 'swi-pc',
  'invasion-radial': 'invasion-step',
  'core-calibration': 'core-calibration',
  'zone-cards': 'zone-cards',
  'zone-distribution': 'zone-distribution',
  'saturation-height': 'saturation-height',
  'formation-water': 'formation-water',
  'rock-typing': 'rock-typing',
  'model-tournament': 'model-tournament',
  'cross-check': 'cross-check',
};

const APP_DESCRIPTIONS: Readonly<Record<string, string>> = {
  glance: 'Síntesis petrofísica rápida de la zona o del pozo.',
  results: 'Tablas de salida y valores escalares por zona y del pozo.',
  diagnostics: 'Errores, advertencias y mensajes de cálculo por paso y zona.',
  provenance: 'Trazabilidad completa de fórmulas, entradas y parámetros de una muestra.',
  trends: 'Rectas de tendencia, regresiones y envolventes sobre tramos del perfil.',
  views: 'Vistas guardadas de tramos y modo de presentación para defensa.',
  assistant: 'Preguntas sobre el pozo, escenarios qué pasa si, bitácora y preparación de defensa.',
  engine: 'Estado del trabajador de cálculo, caché y tiempos por corrida.',
  crossplot: 'Crossplots petrofísicos, litológicos y de Pickett con selección enlazada.',
  histogram: 'Distribuciones de frecuencia, estadísticas y percentiles por curva o zona.',
  mdt: 'Presiones de formación, gradientes de fluidos y contactos agua–petróleo–gas.',
  core: 'Plugs de corona, puesta en profundidad y ajuste k–φ respecto del perfil.',
  digitizer: 'Digitalizador guiado y semiautomático desde escaneados de perfiles.',
  preparation: 'Limpieza de espurios, derrumbes y reconstrucción de densidad.',
  scal: 'Presiones capilares SCAL y saturación irreducible Swi.',
  micp: 'Intrusión de mercurio, presión de desplazamiento y radios de garganta poral.',
  'saturation-height': 'Modelos de saturación en función de la altura sobre el nivel de agua libre.',
  'formation-water': 'Salinidad y resistividad del agua de formación (Rw y Rwa).',
  'rock-typing': 'Tipificación petrofísica de rocas y unidades de flujo.',
  'invasion-radial': 'Perfil radial de resistividades y diámetro de invasión.',
  'invasion-step': 'Perfil radial de resistividades y diámetro de invasión.',
  'core-calibration': 'Calibración de parámetros y exponentes con datos de corona.',
  'model-tournament': 'Comparación sistemática de combinaciones de modelos contra la corona.',
  'zone-distribution': 'Comparación de distribuciones estadísticas por zona.',
  'zone-cards': 'Tarjetas resumen comparativas para cada zona interpretada.',
  'cross-check': 'Verificación cruzada de coherencia entre modelos y sensores.',
};

export function groupOfPanel(panelId: string): ToolGroupId {
  if (REQUIRED_SET.has(panelId)) return 'required';
  if (DATA_GROUP_IDS.has(panelId)) return 'data';
  if (DEFENSE_GROUP_IDS.has(panelId)) return 'defense';
  // Todo módulo o panel nuevo va a «Interpretación y laboratorio» sin tocar el núcleo.
  return 'interp';
}

export function isRequiredTool(panelId: string): boolean {
  return REQUIRED_SET.has(panelId);
}

export function toolDescription(panel: DockPanelDef, modules: readonly AnyModule[]): string {
  if (panel.description) return panel.description;
  const modId = PANEL_TO_MODULE[panel.id] ?? panel.id;
  const mod = modules.find((m) => m.id === modId) ?? modules.find((m) => m.id.startsWith(`${panel.id}-`));
  if (mod?.description) return mod.description;
  return APP_DESCRIPTIONS[panel.id] ?? 'Herramienta de análisis y consulta.';
}

export function toolShortcutLabel(panelId: string, commands: readonly Command[], isMac = false): string | null {
  const candidates = [`dock:${panelId}`, `${panelId}:open`, panelId];
  for (const id of candidates) {
    const cmd = commands.find((c) => c.id === id);
    if (!cmd) continue;
    const keys = commandKeys(cmd, isMac);
    if (keys) return keys;
  }
  return null;
}

export interface WellToolPrefs {
  pinned: string[];
  recent: string[];
}

interface StoredToolState {
  version: 1;
  wells: Record<string, Partial<WellToolPrefs>>;
}

function defaultStorage(): Storage | undefined {
  return typeof localStorage !== 'undefined' ? localStorage : undefined;
}

function normalizePinned(raw: unknown): string[] {
  const base = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && v.length > 0) : [...DEFAULT_PINNED_IDS];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of base) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const req of REQUIRED_TOOL_IDS) {
    if (!seen.has(req)) {
      seen.add(req);
      out.push(req);
    }
  }
  return out;
}

function normalizeRecent(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v === 'string' && v.length > 0 && !seen.has(v)) {
      seen.add(v);
      out.push(v);
      if (out.length >= MAX_RECENT_TOOLS) break;
    }
  }
  return out;
}

function readStored(storage?: Storage): StoredToolState {
  try {
    const raw = storage?.getItem(TOOL_STORAGE_KEY);
    if (!raw) return { version: 1, wells: {} };
    const parsed = JSON.parse(raw) as Partial<StoredToolState> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.wells !== 'object' || !parsed.wells) {
      return { version: 1, wells: {} };
    }
    return { version: 1, wells: { ...parsed.wells } };
  } catch {
    return { version: 1, wells: {} };
  }
}

function writeStored(state: StoredToolState, storage?: Storage): void {
  try {
    storage?.setItem(TOOL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // sin almacenamiento disponible: las preferencias duran la sesión actual
  }
}

export function loadToolPrefs(wellId: string | null, storage: Storage | undefined = defaultStorage()): WellToolPrefs {
  const st = readStored(storage);
  const bucket = wellId ? st.wells[wellId] : undefined;
  const fallback = st.wells[DEFAULT_TOOLS_BUCKET];
  const pinnedRaw = bucket?.pinned ?? fallback?.pinned;
  return {
    pinned: normalizePinned(pinnedRaw),
    recent: normalizeRecent(bucket?.recent ?? (wellId ? [] : fallback?.recent)),
  };
}

export function toggleToolPin(wellId: string | null, panelId: string, storage: Storage | undefined = defaultStorage()): string[] {
  const current = loadToolPrefs(wellId, storage).pinned;
  if (REQUIRED_SET.has(panelId)) return current;
  const next = current.includes(panelId) ? current.filter((id) => id !== panelId) : [...current, panelId];
  const normalized = normalizePinned(next);
  const st = readStored(storage);
  const key = wellId ?? DEFAULT_TOOLS_BUCKET;
  st.wells[DEFAULT_TOOLS_BUCKET] = { ...st.wells[DEFAULT_TOOLS_BUCKET], pinned: normalized };
  if (key !== DEFAULT_TOOLS_BUCKET) {
    st.wells[key] = { ...st.wells[key], pinned: normalized };
  }
  writeStored(st, storage);
  return normalized;
}

export function recordRecentTool(wellId: string | null, panelId: string, storage: Storage | undefined = defaultStorage()): string[] {
  const st = readStored(storage);
  const key = wellId ?? DEFAULT_TOOLS_BUCKET;
  const prev = normalizeRecent(st.wells[key]?.recent);
  const next = [panelId, ...prev.filter((id) => id !== panelId)].slice(0, MAX_RECENT_TOOLS);
  st.wells[key] = { ...st.wells[key], recent: next };
  writeStored(st, storage);
  return next;
}

export interface LibraryToolItem {
  panel: DockPanelDef;
  groupId: ToolGroupId;
  groupLabel: string;
  description: string;
  shortcut: string | null;
  pinned: boolean;
  required: boolean;
}

export interface LibrarySection {
  id: ToolGroupId;
  label: string;
  items: LibraryToolItem[];
}

export interface LibraryView {
  recent: LibraryToolItem[];
  groups: LibrarySection[];
  total: number;
}

export function buildLibrarySections(
  panels: readonly DockPanelDef[],
  opts: {
    query: string;
    pinnedIds: readonly string[];
    recentIds: readonly string[];
    modules: readonly AnyModule[];
    commands: readonly Command[];
    isMac?: boolean;
  },
): LibraryView {
  const pinnedSet = new Set(opts.pinnedIds);
  const groupLabels = new Map(LIBRARY_GROUPS.map((g) => [g.id, g.label]));
  const items: LibraryToolItem[] = panels.map((panel) => {
    const groupId = groupOfPanel(panel.id);
    const groupLabel = groupLabels.get(groupId) ?? 'Interpretación y laboratorio';
    return {
      panel,
      groupId,
      groupLabel,
      description: toolDescription(panel, opts.modules),
      shortcut: toolShortcutLabel(panel.id, opts.commands, opts.isMac),
      pinned: REQUIRED_SET.has(panel.id) || pinnedSet.has(panel.id),
      required: REQUIRED_SET.has(panel.id),
    };
  });

  const terms = fold(opts.query.trim())
    .split(/\s+/)
    .filter((t) => t.length > 0);
  const matches = (item: LibraryToolItem) => {
    if (terms.length === 0) return true;
    const haystack = fold(
      [item.panel.title, item.panel.id, item.description, item.groupLabel, ...(item.panel.keywords ?? [])].join(' '),
    );
    return terms.every((t) => haystack.includes(t));
  };

  const filtered = items.filter(matches);
  const byId = new Map(filtered.map((item) => [item.panel.id, item]));
  const recent = terms.length === 0 ? opts.recentIds.map((id) => byId.get(id)).filter((x): x is LibraryToolItem => !!x) : [];
  const groups = LIBRARY_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: filtered.filter((item) => item.groupId === g.id),
  })).filter((g) => g.items.length > 0);

  return { recent, groups, total: filtered.length };
}
