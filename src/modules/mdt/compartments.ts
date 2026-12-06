/**
 * Compartimentos de presión MDT: estado guardado, recetas y resolución (sugerencia en vivo o quiebres aceptados) para
 * el panel y la superposición del visor. Puro: sin React ni stores. Motor en `src/petro/pressureCompartments.ts`
 * (docs/decisiones/0103-compartimentos-de-presion-mdt.md).
 *
 * Estado en `interpretation.moduleState['mdt'].compartments` (JSON puro; ausente = nada guardado, proyectos viejos):
 *   {
 *     show?: false,                                  // «Ver en el visor» (ausente = activado)
 *     sets: {
 *       [setId]: {
 *         scope?: string,                            // alcance elegido (ausente = el de por defecto)
 *         scopes: { [scopeKey]: { mode: 'common' | 'independent', breaks?: string[] } }
 *       }
 *     }
 *   }
 * `scopeKey` es `all` (todo el conjunto) o la clave del grupo de zona (`interpreted:<id de zona>`, `origin:<zona de
 * la tabla>` o `unassigned`, ver `groupSamplesByZone`). `breaks` son profundidades MD al centímetro ('8073.10'):
 * ausente = sin quiebres guardados (se muestra la sugerencia en vivo); `[]` = un único compartimento aceptado.
 * Las demás claves de `moduleState['mdt']` se conservan.
 */
import type { Interpretation, JsonValue } from '../../core/interpretation';
import type { PointSet, PointSetDecisions } from '../../core/pointSets';
import { setModuleState, type Project } from '../../core/state/project';
import {
  fitCompartments,
  suggestCompartments,
  type CompartmentFit,
  type CompartmentMode,
} from '../../petro/pressureCompartments';
import { HYDROSTATIC_NORMAL_DENSITY, densityFromPsiPerM, isCompartmentalizedDensity, psiPerMFromDensity } from '../../petro/pressure';
import { fitTrend } from '../../petro/regression';
import { groupSamplesByZone, includedPressureSamples, type MdtPointSample } from './model';

export const MDT_MODULE_STATE_ID = 'mdt';
export const ALL_SCOPE = 'all';
export const DEFAULT_COMPARTMENT_MODE: CompartmentMode = 'common';
const STATE_KEY = 'compartments';

// ── estado ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface CompartmentScopeState {
  mode: CompartmentMode;
  /** Quiebres aceptados (claves MD al cm, ordenadas) o null = sin guardar (sugerencia en vivo). */
  breaks: string[] | null;
}

export interface CompartmentSetState {
  /** Alcance elegido o null (el de por defecto). */
  scope: string | null;
  scopes: Record<string, CompartmentScopeState>;
}

export interface CompartmentsState {
  showOnViewer: boolean;
  sets: Record<string, CompartmentSetState>;
}

export const emptyCompartmentsState = (): CompartmentsState => ({ showOnViewer: true, sets: {} });

/** Clave estable de un quiebre: MD redondeada al centímetro ('8073.10'). '' si no es finita. */
export function compartmentBreakKey(depthM: number): string {
  if (!Number.isFinite(depthM)) return '';
  return Math.abs(depthM) < 0.005 ? '0.00' : depthM.toFixed(2);
}

/** Sanea una lista de claves (descarta inválidas, normaliza al cm, sin duplicados, ordenadas por MD). */
export function sanitizeBreakKeys(raw: readonly unknown[]): string[] {
  const seen = new Map<string, number>();
  for (const item of raw) {
    const v = typeof item === 'string' ? Number(item.trim() || NaN) : typeof item === 'number' ? item : NaN;
    if (!Number.isFinite(v)) continue;
    const key = compartmentBreakKey(v);
    if (!seen.has(key)) seen.set(key, Number(key));
  }
  return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const asMode = (v: unknown): CompartmentMode => (v === 'independent' ? 'independent' : 'common');

/** Lee y sanea el estado de compartimentos (cualquier cosa corrupta se ignora; nunca falla). */
export function readCompartmentsState(interpretation: Pick<Interpretation, 'moduleState'> | undefined): CompartmentsState {
  const root = interpretation?.moduleState?.[MDT_MODULE_STATE_ID];
  const raw = isObj(root) ? root[STATE_KEY] : undefined;
  const out = emptyCompartmentsState();
  if (!isObj(raw)) return out;
  out.showOnViewer = raw['show'] !== false;
  if (isObj(raw['sets'])) {
    for (const [setId, rawSet] of Object.entries(raw['sets'])) {
      if (!setId || !isObj(rawSet)) continue;
      const scopes: Record<string, CompartmentScopeState> = {};
      if (isObj(rawSet['scopes'])) {
        for (const [k, v] of Object.entries(rawSet['scopes'])) {
          if (!k || !isObj(v)) continue;
          scopes[k] = { mode: asMode(v['mode']), breaks: Array.isArray(v['breaks']) ? sanitizeBreakKeys(v['breaks']) : null };
        }
      }
      const scope = typeof rawSet['scope'] === 'string' && rawSet['scope'].length > 0 ? rawSet['scope'] : null;
      out.sets[setId] = { scope, scopes };
    }
  }
  return out;
}

/** Codifica el estado como JSON puro (undefined si no queda nada distinto del de por defecto). Idempotente. */
export function encodeCompartmentsState(state: CompartmentsState): JsonValue | undefined {
  const sets: Record<string, JsonValue> = {};
  for (const setId of Object.keys(state.sets).sort()) {
    const s = state.sets[setId]!;
    const scopes: Record<string, JsonValue> = {};
    for (const k of Object.keys(s.scopes).sort()) {
      const sc = s.scopes[k]!;
      const mode = asMode(sc.mode);
      if (mode === DEFAULT_COMPARTMENT_MODE && sc.breaks === null) continue;
      scopes[k] = sc.breaks === null ? { mode } : { mode, breaks: sanitizeBreakKeys(sc.breaks) };
    }
    const entry: Record<string, JsonValue> = {};
    if (s.scope) entry['scope'] = s.scope;
    if (Object.keys(scopes).length > 0) entry['scopes'] = scopes;
    if (Object.keys(entry).length > 0) sets[setId] = entry;
  }
  const out: Record<string, JsonValue> = {};
  if (!state.showOnViewer) out['show'] = false;
  if (Object.keys(sets).length > 0) out['sets'] = sets;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Escribe el estado en `moduleState['mdt'].compartments` conservando las otras claves de `moduleState['mdt']`. */
export function writeCompartmentsState(project: Project, wellId: string, state: CompartmentsState): Project {
  const entry = project.wells.find((w) => w.well.id === wellId);
  if (!entry) return project;
  const root = entry.interpretation.moduleState?.[MDT_MODULE_STATE_ID];
  const base: Record<string, JsonValue> = isObj(root) ? { ...(root as Record<string, JsonValue>) } : {};
  const encoded = encodeCompartmentsState(state);
  const prev = base[STATE_KEY];
  if (JSON.stringify(prev) === JSON.stringify(encoded)) return project;
  if (encoded === undefined) delete base[STATE_KEY];
  else base[STATE_KEY] = encoded;
  return setModuleState(project, wellId, MDT_MODULE_STATE_ID, Object.keys(base).length > 0 ? base : undefined);
}

/** Aplica `fn` al estado actual del pozo y lo guarda (un único cambio de proyecto, o el mismo si no cambia nada). */
export function updateCompartmentsState(project: Project, wellId: string, fn: (s: CompartmentsState) => CompartmentsState): Project {
  const entry = project.wells.find((w) => w.well.id === wellId);
  if (!entry) return project;
  return writeCompartmentsState(project, wellId, fn(readCompartmentsState(entry.interpretation)));
}

function patchScope(
  s: CompartmentsState,
  setId: string,
  scopeKey: string,
  fn: (sc: CompartmentScopeState) => CompartmentScopeState,
): CompartmentsState {
  const set = s.sets[setId] ?? { scope: null, scopes: {} };
  const cur = set.scopes[scopeKey] ?? { mode: DEFAULT_COMPARTMENT_MODE, breaks: null };
  // Lo que se escribe queda atado al alcance sobre el que se actúa (el que se ve): si después cambia el alcance por
  // defecto (aparecen zonas interpretadas, se descartan pruebas), los quiebres guardados se siguen viendo, y si el
  // alcance guardado había desaparecido, actuar sobre el visible lo reemplaza y el aviso se va.
  const scope = scopeKey;
  return { ...s, sets: { ...s.sets, [setId]: { ...set, scope, scopes: { ...set.scopes, [scopeKey]: fn(cur) } } } };
}

/** Quiebres guardados del alcance (claves) o null. */
export function savedBreakKeys(s: CompartmentsState, setId: string, scopeKey: string): string[] | null {
  return s.sets[setId]?.scopes[scopeKey]?.breaks ?? null;
}

// ── recetas (cada una: un cambio de proyecto → un paso de deshacer) ─────────────────────────────────────────

/** Acepta quiebres (p. ej. la sugerencia) para el alcance, con su modo. */
export function acceptBreaksRecipe(project: Project, wellId: string, setId: string, scopeKey: string, mode: CompartmentMode, breaksM: readonly number[]): Project {
  return updateCompartmentsState(project, wellId, (s) => patchScope(s, setId, scopeKey, () => ({ mode, breaks: sanitizeBreakKeys(breaksM) })));
}

/** Quita un quiebre (por profundidad, al cm). Sin quiebres guardados parte de `fallbackBreaksM` (la sugerencia visible). */
export function removeBreakRecipe(project: Project, wellId: string, setId: string, scopeKey: string, depthM: number, fallbackBreaksM: readonly number[] = []): Project {
  const key = compartmentBreakKey(depthM);
  return updateCompartmentsState(project, wellId, (s) =>
    patchScope(s, setId, scopeKey, (sc) => {
      const cur = sc.breaks ?? sanitizeBreakKeys(fallbackBreaksM);
      return { ...sc, breaks: cur.filter((k) => k !== key) };
    }),
  );
}

/** Agrega un quiebre. Sin quiebres guardados parte de `fallbackBreaksM` (la sugerencia visible). */
export function addBreakRecipe(project: Project, wellId: string, setId: string, scopeKey: string, depthM: number, fallbackBreaksM: readonly number[] = []): Project {
  if (!Number.isFinite(depthM)) return project;
  return updateCompartmentsState(project, wellId, (s) =>
    patchScope(s, setId, scopeKey, (sc) => ({ ...sc, breaks: sanitizeBreakKeys([...(sc.breaks ?? sanitizeBreakKeys(fallbackBreaksM)), compartmentBreakKey(depthM)]) })),
  );
}

/** Cambia el modo del alcance (conserva los quiebres guardados). */
export function setCompartmentModeRecipe(project: Project, wellId: string, setId: string, scopeKey: string, mode: CompartmentMode): Project {
  return updateCompartmentsState(project, wellId, (s) => patchScope(s, setId, scopeKey, (sc) => ({ ...sc, mode })));
}

/** Borra los quiebres guardados del alcance (vuelve a la sugerencia en vivo; conserva el modo). */
export function clearBreaksRecipe(project: Project, wellId: string, setId: string, scopeKey: string): Project {
  return updateCompartmentsState(project, wellId, (s) => patchScope(s, setId, scopeKey, (sc) => ({ ...sc, breaks: null })));
}

/** Elige el alcance del conjunto. */
export function setCompartmentScopeRecipe(project: Project, wellId: string, setId: string, scopeKey: string | null): Project {
  return updateCompartmentsState(project, wellId, (s) => {
    const set = s.sets[setId] ?? { scope: null, scopes: {} };
    return { ...s, sets: { ...s.sets, [setId]: { ...set, scope: scopeKey } } };
  });
}

/** «Ver en el visor». */
export function setCompartmentsVisibleRecipe(project: Project, wellId: string, show: boolean): Project {
  return updateCompartmentsState(project, wellId, (s) => ({ ...s, showOnViewer: show }));
}

// ── alcances y pruebas ──────────────────────────────────────────────────────────────────────────────────────

export interface CompartmentScope {
  key: string;
  /** Rótulo para la interfaz: «Todo el conjunto», «Zona D», «Fuera de zonas». */
  label: string;
  n: number;
  /** true si una sola recta da una densidad aparente no física (> 1,25 g/cm³). */
  alert: boolean;
  samples: MdtPointSample[];
}

function apparentAlert(samples: readonly MdtPointSample[]): boolean {
  if (samples.length < 3) return false;
  const fit = fitTrend(Float64Array.from(samples, (s) => s.z), Float64Array.from(samples, (s) => s.pPsi), 'linear');
  return !!fit && isCompartmentalizedDensity(densityFromPsiPerM(fit.b));
}

/** Alcances posibles: «Todo el conjunto» y cada zona con pruebas incluidas (si hay más de un grupo o es una zona). */
export function compartmentScopes(
  set: PointSet,
  decisions: PointSetDecisions | undefined,
  zones: readonly { id: string; name: string; top: number; base: number }[],
  originZoneColumn = 'zone',
): CompartmentScope[] {
  const samples = includedPressureSamples(set, decisions, originZoneColumn);
  const out: CompartmentScope[] = [{ key: ALL_SCOPE, label: 'Todo el conjunto', n: samples.length, alert: apparentAlert(samples), samples }];
  for (const g of groupSamplesByZone(samples, zones)) {
    if (g.key === ALL_SCOPE) continue;
    out.push({ key: g.key, label: g.source === 'all' ? g.name : `Zona ${g.name}`, n: g.samples.length, alert: apparentAlert(g.samples), samples: g.samples });
  }
  return out;
}

/** Alcance por defecto: la primera zona con alerta de compartimentalización; si no hay, todo el conjunto. */
export function defaultCompartmentScope(scopes: readonly CompartmentScope[]): string {
  return scopes.find((s) => s.key !== ALL_SCOPE && s.alert)?.key ?? ALL_SCOPE;
}

/** Pruebas incluidas de un alcance como arrays para el motor (z en m, p en psi, ids de punto). */
export interface ScopeSamples {
  z: Float64Array;
  p: Float64Array;
  ids: string[];
}

export function scopeSamples(scope: Pick<CompartmentScope, 'samples'> | undefined): ScopeSamples {
  const s = scope?.samples ?? [];
  return { z: Float64Array.from(s, (q) => q.z), p: Float64Array.from(s, (q) => q.pPsi), ids: s.map((q) => q.id) };
}

/** Pruebas incluidas del alcance pedido de un conjunto (atajo de `compartmentScopes` + `scopeSamples`). */
export function includedScopeSamples(
  set: PointSet,
  decisions: PointSetDecisions | undefined,
  zones: readonly { id: string; name: string; top: number; base: number }[],
  scopeKey: string,
  originZoneColumn = 'zone',
): ScopeSamples {
  return scopeSamples(compartmentScopes(set, decisions, zones, originZoneColumn).find((s) => s.key === scopeKey));
}

// ── resolución: lo que se muestra ───────────────────────────────────────────────────────────────────────────

export interface ResolvedCompartments {
  setId: string;
  scopes: CompartmentScope[];
  scope: CompartmentScope;
  mode: CompartmentMode;
  /** 'saved' = quiebres aceptados; 'suggested' = sugerencia en vivo. */
  status: 'saved' | 'suggested';
  fit: CompartmentFit;
  /** Ajuste con una sola recta (densidad aparente, para comparar). */
  single: CompartmentFit;
  /** La sugerencia en vivo (siempre calculada: «Volver a sugerir» la usa). */
  suggestion: { breaksM: number[]; selectedK: number; atMaxBreaks: boolean };
  samples: ScopeSamples;
  /** Aviso neutro si el alcance guardado ya no existe y se muestra otro (null si no). */
  notice: string | null;
}

/**
 * Resuelve los compartimentos del alcance activo de un conjunto: quiebres guardados (`fitCompartments`) o la sugerencia
 * en vivo (`suggestCompartments`). null si el alcance no tiene pruebas.
 */
export function resolveCompartments(
  set: PointSet,
  decisions: PointSetDecisions | undefined,
  zones: readonly { id: string; name: string; top: number; base: number }[],
  state: CompartmentsState,
  originZoneColumn = 'zone',
): ResolvedCompartments | null {
  const scopes = compartmentScopes(set, decisions, zones, originZoneColumn);
  const setState = state.sets[set.id];
  const wanted = setState?.scope ?? null;
  const savedScopes = scopes.filter((s) => s.n > 0 && !!setState?.scopes[s.key]?.breaks);
  const byDefault = scopes.find((s) => s.key === defaultCompartmentScope(scopes))!;
  let scope = scopes.find((s) => s.key === wanted);
  let notice: string | null = null;
  if (!scope) {
    // Alcance guardado inexistente (o nunca elegido): el primero con quiebres guardados; si no hay, el de por defecto.
    scope = (wanted === null && setState?.scopes[byDefault.key]?.breaks ? byDefault : savedScopes[0]) ?? byDefault;
    if (wanted !== null) notice = `El alcance guardado ya no está disponible: se muestra «${scope.label}».`;
  }
  if (scope.n === 0) return null;
  const saved = setState?.scopes[scope.key];
  const mode = saved?.mode ?? DEFAULT_COMPARTMENT_MODE;
  const samples = scopeSamples(scope);
  const sug = suggestCompartments(samples.z, samples.p, { mode });
  const suggestion = {
    breaksM: sug.best.breaksM,
    selectedK: sug.selectedK,
    atMaxBreaks: sug.selectedK > 0 && sug.selectedK === sug.maxBreaksSearched,
  };
  const single = sug.byBreakCount[0]?.fit ?? fitCompartments(samples.z, samples.p, [], mode);
  if (saved?.breaks) {
    return { setId: set.id, scopes, scope, mode, status: 'saved', fit: fitCompartments(samples.z, samples.p, saved.breaks.map(Number), mode), single, suggestion, samples, notice };
  }
  return { setId: set.id, scopes, scope, mode, status: 'suggested', fit: sug.best, single, suggestion, samples, notice };
}

// ── huecos para partir un compartimento ─────────────────────────────────────────────────────────────────────

export interface SplitCandidate {
  /** Profundidad del quiebre: punto medio entre las dos pruebas (m). */
  depthM: number;
  topM: number;
  baseM: number;
  /** Salto local en exceso de presión respecto de ρ_ref (psi): ΔP − gradiente_ref·Δz. */
  deltaExcessPsi: number;
  /** Pruebas que quedarían arriba y abajo dentro del compartimento. */
  above: number;
  below: number;
  /** true si ya hay un quiebre guardado en esa clave. */
  exists: boolean;
}

/**
 * Huecos entre pruebas consecutivas de distinta profundidad dentro de un compartimento (de arriba hacia abajo), con el
 * salto local en exceso de presión (ρ_ref por defecto 1,00 g/cm³).
 */
export function splitCandidates(
  fit: CompartmentFit,
  compartmentIndex: number,
  samples: Pick<ScopeSamples, 'z' | 'p'>,
  rhoRef = HYDROSTATIC_NORMAL_DENSITY,
): SplitCandidate[] {
  const c = fit.compartments[compartmentIndex];
  if (!c) return [];
  const pts = c.indices.map((i) => ({ z: samples.z[i]!, p: samples.p[i]! })).sort((a, b) => a.z - b.z);
  const grad = psiPerMFromDensity(Number.isFinite(rhoRef) && rhoRef >= 0 ? rhoRef : HYDROSTATIC_NORMAL_DENSITY);
  const existing = new Set(fit.breaksM.map(compartmentBreakKey));
  const out: SplitCandidate[] = [];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!;
    const b = pts[k]!;
    if (!(b.z > a.z)) continue;
    const depthM = (a.z + b.z) / 2;
    out.push({
      depthM,
      topM: a.z,
      baseM: b.z,
      deltaExcessPsi: b.p - a.p - grad * (b.z - a.z),
      above: k,
      below: pts.length - k,
      exists: existing.has(compartmentBreakKey(depthM)),
    });
  }
  return out;
}
