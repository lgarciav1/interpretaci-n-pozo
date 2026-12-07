/**
 * Armado de «¿Qué tendría que pasar?» para la interfaz (docs/decisiones/0104): catálogo, conclusiones por defecto y
 * pedidos de objetivo a partir del resultado vigente del motor principal, y «Abrir como escenario». Sin React.
 */
import type { ClientResult } from '../../core/engine/client';
import { sameContext } from '../../core/engine/context';
import { robustnessCatalog } from '../../core/robustness/catalog';
import { canOpenAsScenario, scenarioChangesOf, scenarioNameOf } from '../../core/robustness/changes';
import { defaultConclusions, targetRequest } from '../../core/robustness/conclusions';
import { zoneMetrics } from '../../core/robustness/metrics';
import type { Conclusion, RobustnessCatalog, RobustnessJobSpec, RobustnessOutcome, RobustnessRunOptions, TargetMetric, TargetRequest } from '../../core/robustness/types';
import type { WellEntry } from '../../core/state/project';
import { registry } from '../../modules';
import { priorFor } from '../../petro/robustnessPriors';
import { openScenario } from '../assistant/scenarios/store';
import { entryContext } from '../preparation/data';

export interface ZoneRobustnessSetup {
  catalog: RobustnessCatalog;
  /** Métricas vigentes de la zona (`METRIC_KEYS`), leídas del Sumario del motor principal. */
  metrics: number[];
  conclusions: Conclusion[];
}

/**
 * Catálogo y conclusiones de una zona. `result` tiene que ser el resultado vigente del motor principal para `entry`
 * (si es de otra interpretación devuelve null: no se arma un análisis sobre datos viejos).
 */
export function zoneRobustnessSetup(entry: WellEntry, result: ClientResult | null, zoneId: string): ZoneRobustnessSetup | null {
  if (!result || result.wellId !== entry.well.id) return null;
  if (!sameContext(result.context, entryContext(entry))) return null;
  const zone = entry.interpretation.zones.find((z) => z.id === zoneId);
  if (!zone) return null;
  const metrics = zoneMetrics(result.outputs, zone);
  if (!metrics) return null;
  const catalog = robustnessCatalog(registry, entry.interpretation, result, zoneId, priorFor);
  return { catalog, metrics, conclusions: defaultConclusions(zone, metrics) };
}

/** Trabajo de conclusiones (todas las por defecto, o las elegidas). */
export function conclusionsJob(setup: ZoneRobustnessSetup, conclusions: Conclusion[] = setup.conclusions, options?: RobustnessRunOptions, keys?: readonly string[]): RobustnessJobSpec {
  return {
    zoneId: setup.catalog.zoneId,
    dims: keys ? setup.catalog.dims.filter((d) => keys.includes(d.key)) : setup.catalog.dims,
    task: { kind: 'conclusions', conclusions },
    ...(options ? { options } : {}),
  };
}

/** Trabajo de objetivo («quiero 30 m de pay en D»). Lanza con un mensaje en español si el objetivo no es válido. */
export function targetJob(setup: ZoneRobustnessSetup, metric: TargetMetric, target: number, options?: RobustnessRunOptions, keys?: readonly string[]): RobustnessJobSpec {
  const request: TargetRequest = targetRequest({ id: setup.catalog.zoneId, name: setup.catalog.zoneName }, metric, target, setup.metrics);
  return {
    zoneId: setup.catalog.zoneId,
    dims: keys ? setup.catalog.dims.filter((d) => keys.includes(d.key)) : setup.catalog.dims,
    task: { kind: 'target', request },
    ...(options ? { options } : {}),
  };
}

/**
 * Abre el resultado como escenario del Asistente (0098): no toca la interpretación real. Devuelve el id del escenario,
 * o null si no hay nada que abrir o ya hay tres escenarios abiertos.
 */
export function openOutcomeAsScenario(wellId: string, zoneId: string, zoneName: string, outcome: RobustnessOutcome): string | null {
  if (!canOpenAsScenario(outcome)) return null;
  return openScenario(wellId, { name: scenarioNameOf(outcome, zoneName), changes: scenarioChangesOf(outcome.moves), focusZoneId: zoneId });
}
