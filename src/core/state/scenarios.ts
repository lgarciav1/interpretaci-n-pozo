/**
 * Escenarios temporales de interpretación (docs/decisiones/0098). Puro: sin React ni stores.
 *
 * Un escenario es una lista de cambios sobre la interpretación vigente: método elegido para un puerto (fuente) o
 * valor de un parámetro, global o de una zona. Los cutoffs son parámetros compartidos con alcance de zona. El
 * escenario no se guarda en el proyecto: se calcula aparte y, si se confirma, se aplica en una sola receta que
 * primero guarda un snapshot del estado previo (un único paso de deshacer).
 */
import { sourceRefEquals, type Interpretation, type SourceRef } from '../interpretation';
import { isValidParamValue, paramScope, type ParamValue } from '../params';
import type { Registry } from '../registry';
import type { Zone } from '../well';
import { createSnapshot } from './snapshots';
import { getWellEntry, updateInterpretation, type Project, type Snapshot } from './project';

export type ScenarioChange =
  | { kind: 'param'; key: string; zoneId: string | null; value: ParamValue }
  | { kind: 'source'; port: string; source: SourceRef };

export interface Scenario {
  id: string;
  name: string;
  changes: readonly ScenarioChange[];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Validación de forma (al leer un archivo): no consulta el registro ni la interpretación. */
export function isScenarioChange(value: unknown): value is ScenarioChange {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  if (c.kind === 'param') {
    const v = c.value;
    return isText(c.key) && (c.zoneId === null || isText(c.zoneId))
      && ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string' || typeof v === 'boolean');
  }
  if (c.kind === 'source') {
    const s = c.source as Record<string, unknown> | null;
    return isText(c.port) && typeof s === 'object' && s !== null
      && ((s.kind === 'curve' && isText(s.curveId)) || (s.kind === 'module' && isText(s.moduleId)));
  }
  return false;
}

/** Claves de almacenamiento de los cutoffs (parámetros compartidos de zona). */
export const CUTOFF_PARAM_KEYS = ['vshCutoff', 'phiCutoff', 'swCutoff', 'permCutoffOn', 'permCutoff'] as const;

export function isCutoffKey(key: string): boolean {
  return (CUTOFF_PARAM_KEYS as readonly string[]).includes(key);
}

/** Identidad de un cambio: dos cambios con la misma identidad no conviven en un escenario (el último gana). */
export function changeIdentity(change: ScenarioChange): string {
  return change.kind === 'param' ? `param:${change.key}@${change.zoneId ?? '*'}` : `source:${change.port}`;
}

/** Agrega o reemplaza un cambio conservando el orden de los demás. */
export function upsertChange(changes: readonly ScenarioChange[], change: ScenarioChange): ScenarioChange[] {
  const id = changeIdentity(change);
  const i = changes.findIndex((c) => changeIdentity(c) === id);
  if (i < 0) return [...changes, change];
  return changes.map((c, k) => (k === i ? change : c));
}

/** Valor efectivo vigente de un parámetro (override de zona → global → default del esquema). */
export function effectiveParam(interpretation: Interpretation, key: string, zoneId: string | null, registry?: Registry): ParamValue | undefined {
  const zoneValue = zoneId !== null ? interpretation.params.zones[zoneId]?.[key] : undefined;
  return zoneValue ?? interpretation.params.global[key] ?? registry?.paramSpecs.get(key)?.spec.default;
}

/** Problemas de un cambio frente a la interpretación y el registro (en español); vacío si es aplicable. */
export function changeProblems(change: ScenarioChange, interpretation: Interpretation, registry?: Registry): string[] {
  if (change.kind === 'source') {
    if (!change.port) return ['Falta el puerto del método.'];
    if (registry && change.source.kind === 'module' && !registry.get(change.source.moduleId)) return [`No existe el método '${change.source.moduleId}'.`];
    return [];
  }
  const problems: string[] = [];
  if (change.zoneId !== null && !interpretation.zones.some((z) => z.id === change.zoneId)) problems.push('La zona del cambio ya no existe.');
  const spec = registry?.paramSpecs.get(change.key)?.spec;
  if (registry && !spec) problems.push(`No existe el parámetro '${change.key}'.`);
  if (spec && !isValidParamValue(spec, change.value)) problems.push(`El valor de ${spec.label} no es válido.`);
  if (spec && change.zoneId !== null && paramScope(spec) !== 'zone') problems.push(`${spec.label} vale para todo el pozo y no admite valor por zona.`);
  return problems;
}

/** Interpretación con los cambios del escenario aplicados. Lanza si algún cambio no es aplicable. */
export function applyScenarioChanges(interpretation: Interpretation, changes: readonly ScenarioChange[], registry?: Registry): Interpretation {
  let next = interpretation;
  for (const change of changes) {
    const problems = changeProblems(change, next, registry);
    if (problems.length) throw new Error(problems[0]);
    if (change.kind === 'source') {
      if (sourceRefEquals(next.sources[change.port], change.source)) continue;
      next = { ...next, sources: { ...next.sources, [change.port]: change.source } };
      continue;
    }
    if (change.zoneId === null) {
      if (next.params.global[change.key] === change.value) continue;
      next = { ...next, params: { ...next.params, global: { ...next.params.global, [change.key]: change.value } } };
    } else {
      const zoneValues = next.params.zones[change.zoneId] ?? {};
      if (zoneValues[change.key] === change.value) continue;
      next = { ...next, params: { ...next.params, zones: { ...next.params.zones, [change.zoneId]: { ...zoneValues, [change.key]: change.value } } } };
    }
  }
  return next;
}

/** Cambios que todavía modifican algo frente a la interpretación (por valor efectivo y fuente elegida). */
export function effectiveChanges(
  interpretation: Interpretation,
  changes: readonly ScenarioChange[],
  registry?: Registry,
  currentSources?: Readonly<Record<string, SourceRef>>,
): ScenarioChange[] {
  return changes.filter((c) => {
    if (c.kind === 'source') return !sourceRefEquals(currentSources?.[c.port] ?? interpretation.sources[c.port], c.source);
    return effectiveParam(interpretation, c.key, c.zoneId, registry) !== c.value;
  });
}

/**
 * Receta de confirmación: guarda un snapshot del estado previo y aplica el escenario sobre el pozo. Se usa dentro de
 * un único `commit`, así que un `Ctrl+Z` deshace ambos pasos.
 */
export function applyScenarioRecipe(
  project: Project,
  wellId: string,
  scenario: Scenario,
  opts: { registry?: Registry; snapshotName?: string; snapshotId?: string; createdAt?: string } = {},
): { project: Project; snapshot: Snapshot } {
  const entry = getWellEntry(project, wellId);
  // Valida antes de guardar nada: si un cambio no aplica, el proyecto no cambia.
  applyScenarioChanges(entry.interpretation, scenario.changes, opts.registry);
  const { project: saved, snapshot } = createSnapshot(project, wellId, opts.snapshotName ?? `Antes de «${scenario.name}»`, {
    ...(opts.snapshotId ? { id: opts.snapshotId } : {}),
    ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
  });
  const next = updateInterpretation(saved, wellId, (i) => applyScenarioChanges(i, scenario.changes, opts.registry));
  return { project: next, snapshot };
}

// ---------------------------------------------------------------------------------------------------------------
// Textos

const fmt = (v: ParamValue | undefined): string =>
  v === undefined ? '—' : typeof v === 'number' ? String(+v.toPrecision(6)).replace('.', ',') : typeof v === 'boolean' ? (v ? 'sí' : 'no') : String(v);

function sourceLabel(ref: SourceRef | undefined, registry?: Registry): string {
  if (!ref) return 'regla por defecto';
  return ref.kind === 'curve' ? `curva medida ${ref.curveId}` : (registry?.get(ref.moduleId)?.name ?? ref.moduleId);
}

function zoneLabel(zoneId: string | null, zones: readonly Pick<Zone, 'id' | 'name'>[]): string {
  if (zoneId === null) return 'todo el pozo';
  const z = zones.find((item) => item.id === zoneId);
  return `zona ${z?.name.trim() || zoneId}`;
}

/** Rótulo de un parámetro: su etiqueta del esquema, o la clave si no está registrado. */
export function paramLabel(key: string, registry?: Registry): string {
  return registry?.paramSpecs.get(key)?.spec.label ?? key;
}

/** «Sw máxima (zona D): 0,6 → 0,55» o «SW: Archie → Simandoux (todo el pozo)». */
export function describeChange(
  change: ScenarioChange,
  ctx: { interpretation: Interpretation; registry?: Registry; currentSources?: Readonly<Record<string, SourceRef>> },
): string {
  const zones = ctx.interpretation.zones;
  if (change.kind === 'source') {
    const before = ctx.currentSources?.[change.port] ?? ctx.interpretation.sources[change.port];
    return `${change.port}: ${sourceLabel(before, ctx.registry)} → ${sourceLabel(change.source, ctx.registry)} (todo el pozo)`;
  }
  const before = effectiveParam(ctx.interpretation, change.key, change.zoneId, ctx.registry);
  const spec = ctx.registry?.paramSpecs.get(change.key)?.spec;
  const unit = spec?.type === 'number' && spec.unit && spec.unit !== 'unitless' ? ` ${spec.unit}` : '';
  return `${paramLabel(change.key, ctx.registry)} (${zoneLabel(change.zoneId, zones)}): ${fmt(before)} → ${fmt(change.value)}${unit}`;
}

/** Zonas que toca el escenario (para proponer la zona de la decisión); null si alguno vale para todo el pozo. */
export function scenarioZoneIds(changes: readonly ScenarioChange[]): string[] | null {
  const ids = new Set<string>();
  for (const c of changes) {
    if (c.kind === 'source' || c.zoneId === null) return null;
    ids.add(c.zoneId);
  }
  return [...ids];
}
