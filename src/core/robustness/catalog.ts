/**
 * Catálogo de parámetros de «¿Qué tendría que pasar?» (docs/decisiones/0104). Puro.
 *
 * Lista los parámetros numéricos que realmente llegan al Sumario de una zona: los de los módulos que corrieron bien y
 * son ancestros de `zone-summary` en la corrida vigente (lo usado, `NodeReport.inputs`, no lo planeado). El valor base
 * es el que recibió `compute` en esa zona (`NodeReport.params.byZone`), así que coincide con lo que ve la usuaria.
 * Cada parámetro necesita un prior operativo (σ y cotas); sin prior queda listado aparte como excluido.
 */
import type { NodeReport } from '../engine/engine';
import type { Interpretation } from '../interpretation';
import { resolveParamsForModule } from '../module';
import { paramScope, paramStorageKey, type NumberParamSpec, type ParamSpec } from '../params';
import type { Registry } from '../registry';
import type { ExcludedParam, PriorLookup, RobustDim, RobustnessCatalog, RobustnessDim } from './types';

export const SUMMARY_MODULE_ID = 'zone-summary';

/**
 * Ids de los módulos activos que alimentan al Sumario (incluido), en el orden de ejecución de la corrida. Solo cuenta
 * nodos `ok` y entradas efectivamente usadas: un método alternativo que no es la fuente elegida no aparece.
 */
export function summaryAncestors(nodes: readonly NodeReport[], targetId = SUMMARY_MODULE_ID, skipTargetInputs: readonly string[] = []): string[] {
  const byId = new Map(nodes.map((n) => [n.moduleId, n]));
  const seen = new Set<string>();
  const stack = [targetId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    const node = byId.get(id);
    if (!node || node.status !== 'ok') continue;
    seen.add(id);
    for (const [key, src] of Object.entries(node.inputs ?? {})) {
      if (id === targetId && skipTargetInputs.includes(key)) continue;
      if (src?.kind === 'module') stack.push(src.moduleId);
    }
  }
  return nodes.filter((n) => seen.has(n.moduleId)).map((n) => n.moduleId);
}

/**
 * Entradas del Sumario que solo alimentan columnas fuera de `METRIC_KEYS` (Vsh del pay, k y kh del pay). Un módulo que
 * llega al Sumario únicamente por ellas (p. ej. perm-core por la entrada opcional PERM, si el corte de k no la usa) no
 * puede mover ninguna métrica de la búsqueda. Mantener en sincronía con `METRIC_KEYS` y con las entradas de
 * `src/modules/zone-summary`: una entrada nueva cuenta como relevante mientras no se la liste acá.
 */
export const SUMMARY_NON_METRIC_INPUTS: readonly string[] = ['vsh', 'k'];

interface ParamEntry {
  key: string;
  spec: ParamSpec;
  moduleIds: string[];
  moduleName: string;
  /** Valor efectivo en la zona (lo que recibió `compute`); undefined si no es numérico o no se pudo resolver. */
  base: number | undefined;
  /** true si algún módulo que lo lee llega a una columna de `METRIC_KEYS`. */
  reachesMetrics: boolean;
}

/**
 * Parámetros de los módulos activos de la cadena del Sumario, una vez por clave de almacenamiento, con su valor
 * efectivo en la zona. Base común del catálogo y de la verificación de bases en el worker.
 */
function summaryParams(registry: Registry, interpretation: Interpretation, result: { nodes: readonly NodeReport[] }, zoneId: string): { entries: ParamEntry[]; moduleIds: string[] } {
  const moduleIds = summaryAncestors(result.nodes);
  const metricModules = new Set(summaryAncestors(result.nodes, SUMMARY_MODULE_ID, SUMMARY_NON_METRIC_INPUTS));
  const nodes = new Map(result.nodes.map((n) => [n.moduleId, n]));
  const entries: ParamEntry[] = [];
  const byKey = new Map<string, ParamEntry>();
  const zoneIds = interpretation.zones.map((z) => z.id);
  for (const id of moduleIds) {
    const m = registry.get(id);
    if (!m) continue; // módulos de fórmula del usuario: no tienen esquema en el registro base
    const node = nodes.get(id);
    let fallback: Record<string, unknown> | null = null;
    for (const [local, spec] of Object.entries(m.params)) {
      const key = paramStorageKey(id, local, spec);
      const known = byKey.get(key);
      if (known) {
        if (!known.moduleIds.includes(id)) known.moduleIds.push(id);
        continue;
      }
      let base: unknown = node?.params?.byZone[zoneId]?.[local];
      if (spec.type === 'number' && typeof base !== 'number') {
        fallback ??= resolveParamsForModule(m, interpretation.params, zoneIds).byZone.get(zoneId) ?? {};
        base = fallback[local];
      }
      const entry: ParamEntry = { key, spec, moduleIds: [id], moduleName: m.name, base: spec.type === 'number' && typeof base === 'number' && Number.isFinite(base) ? base : undefined, reachesMetrics: false };
      byKey.set(key, entry);
      entries.push(entry);
    }
  }
  for (const e of entries) e.reachesMetrics = e.moduleIds.some((id) => metricModules.has(id));
  return { entries, moduleIds };
}

/**
 * Catálogo de la zona `zoneId`. `result` tiene que ser el reporte de la corrida del motor sobre `interpretation` (el
 * resultado vigente del motor principal, o el de un motor acotado al Sumario: el plan es el mismo).
 */
export function robustnessCatalog(
  registry: Registry,
  interpretation: Interpretation,
  result: { nodes: readonly NodeReport[] },
  zoneId: string,
  priorFor: PriorLookup,
): RobustnessCatalog {
  const zone = interpretation.zones.find((z) => z.id === zoneId);
  if (!zone) throw new Error(`La zona '${zoneId}' no existe en la interpretación.`);
  const { entries, moduleIds } = summaryParams(registry, interpretation, result, zoneId);
  const dims: RobustnessDim[] = [];
  const excluded: ExcludedParam[] = [];
  for (const { key, spec, moduleIds: ids, moduleName, base, reachesMetrics } of entries) {
    const skip = (reason: ExcludedParam['reason']) => excluded.push({ key, label: spec.label, moduleIds: ids, reason });
    // Antes que la criba (y aunque esté apagada): sin camino a una métrica, no hay vuelta posible.
    if (!reachesMetrics) {
      skip('no-metric');
      continue;
    }
    if (spec.type !== 'number') {
      skip('not-numeric');
      continue;
    }
    if (base === undefined) {
      skip('degenerate');
      continue;
    }
    const prior = priorFor(key, base);
    if (!prior) {
      skip('no-prior');
      continue;
    }
    const bounds = intersectBounds(spec, prior, base);
    if (!bounds || !(prior.sigma > 0) || !Number.isFinite(prior.sigma)) {
      skip('degenerate');
      continue;
    }
    dims.push({
      key,
      base,
      sigma: prior.sigma,
      min: bounds.min,
      max: bounds.max,
      label: spec.label,
      unit: spec.unit ?? null,
      scope: paramScope(spec),
      moduleIds: ids,
      moduleName,
      ...(spec.step !== undefined ? { step: spec.step } : {}),
    });
  }
  return { zoneId, zoneName: zone.name, dims, excluded, moduleIds };
}

/**
 * Claves de las dimensiones cuya base ya no es el valor efectivo en la zona (o que dejaron de llegar al Sumario).
 * Vacío = el catálogo corresponde a la interpretación.
 */
export function staleDims(registry: Registry, interpretation: Interpretation, result: { nodes: readonly NodeReport[] }, zoneId: string, dims: readonly Pick<RobustnessDim, 'key' | 'base' | 'scope'>[]): string[] {
  const current = new Map(summaryParams(registry, interpretation, result, zoneId).entries.map((e) => [e.key, e]));
  return dims.filter((d) => {
    const e = current.get(d.key);
    return !e || e.base !== d.base || paramScope(e.spec) !== d.scope;
  }).map((d) => d.key);
}

/**
 * Cotas de búsqueda: intersección de las del prior y las del esquema. Si la base quedara afuera (un valor guardado
 * fuera del rango físico del prior) se amplían para incluirla: la búsqueda siempre parte del estado vigente.
 */
function intersectBounds(spec: NumberParamSpec, prior: { min: number; max: number }, base: number): { min: number; max: number } | null {
  let min = Math.max(spec.min, prior.min);
  let max = Math.min(spec.max, prior.max);
  min = Math.min(min, base);
  max = Math.max(max, base);
  return Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max } : null;
}

/** Dimensiones para el buscador (solo los campos del contrato). */
export function toSearchDims(dims: readonly RobustnessDim[]): RobustDim[] {
  return dims.map(({ key, base, sigma, min, max }) => ({ key, base, sigma, min, max }));
}

/** true si algún parámetro elegido es global: la interfaz tiene que avisar que el cambio afecta a todo el pozo. */
export function touchesWholeWell(dims: readonly Pick<RobustnessDim, 'scope'>[]): boolean {
  return dims.some((d) => d.scope === 'global');
}
