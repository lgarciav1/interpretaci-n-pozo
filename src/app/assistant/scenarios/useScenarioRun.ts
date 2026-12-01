/**
 * Corrida de un escenario en el motor aislado de comparación (el mismo `snapshotRunner` de 0026): el motor principal,
 * su caché y el resultado vigente no se tocan. El escenario se presenta como un snapshot efímero de la interpretación
 * vigente con los cambios aplicados, fijado a la misma revisión de entradas del pozo.
 */
import { useMemo } from 'react';
import type { ClientResult } from '../../../core/engine/client';
import type { Interpretation } from '../../../core/interpretation';
import type { Project, Snapshot, WellEntry } from '../../../core/state/project';
import { applyScenarioChanges, type Scenario } from '../../../core/state/scenarios';
import type { Well } from '../../../core/well';
import { registry } from '../../../modules';
import { useSnapshotRun } from '../../snapshots/snapshotEngine';
import { effectiveWell } from '../../preparation/data';
import { useResults } from '../../store/results';

export type ScenarioRun =
  | { status: 'pending' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: ClientResult; well: Well; interpretation: Interpretation };

/**
 * Interpretación del escenario, memorizada por identidad de la vigente y contenido de los cambios: la clave de caché
 * del corredor depende de la identidad del objeto, así que el mismo escenario no se recalcula al volver a montarlo.
 */
const cache = new WeakMap<Interpretation, Map<string, Interpretation | Error>>();
export function scenarioInterpretation(base: Interpretation, scenario: Pick<Scenario, 'changes'>): Interpretation | Error {
  let byChanges = cache.get(base);
  if (!byChanges) cache.set(base, (byChanges = new Map()));
  const key = JSON.stringify(scenario.changes);
  let hit = byChanges.get(key);
  if (!hit) {
    try {
      hit = applyScenarioChanges(base, scenario.changes, registry);
    } catch (err) {
      hit = err instanceof Error ? err : new Error(String(err));
    }
    byChanges.set(key, hit);
  }
  return hit;
}

export function useScenarioRun(entry: WellEntry, scenario: Scenario | null, project: Project): ScenarioRun | null {
  const candidate = useMemo(
    () => (scenario && scenario.changes.length ? scenarioInterpretation(entry.interpretation, scenario) : null),
    [entry.interpretation, scenario],
  );
  const snapshot = useMemo<Snapshot | null>(() => {
    if (!scenario || !candidate || candidate instanceof Error) return null;
    return {
      id: `scenario:${scenario.id}`,
      name: scenario.name,
      wellId: entry.well.id,
      createdAt: '1970-01-01T00:00:00.000Z',
      interpretation: candidate,
      ...(entry.inputRevisionId ? { inputRevisionId: entry.inputRevisionId, inputBinding: 'pinned' as const } : {}),
    };
  }, [scenario, candidate, entry.well.id, entry.inputRevisionId]);
  const run = useSnapshotRun(snapshot, entry.well, project);
  if (!scenario || !scenario.changes.length) return null;
  if (candidate instanceof Error) return { status: 'error', message: candidate.message };
  if (!run || run.status === 'pending') return { status: 'pending' };
  if (run.status === 'error') return { status: 'error', message: run.message };
  return { status: 'ready', result: run.result, well: run.well, interpretation: candidate! };
}

/** Corrida vigente: el resultado del motor principal, ya calculado (no se repite). */
export function useCurrentRun(entry: WellEntry): ScenarioRun {
  const main = useResults((s) => s.result);
  const busy = useResults((s) => s.busy);
  const error = useResults((s) => s.error);
  const ready = main && main.wellId === entry.well.id && !busy ? main : null;
  return useMemo<ScenarioRun>(() => {
    if (ready) return { status: 'ready', result: ready, well: effectiveWell(entry.well, ready), interpretation: entry.interpretation };
    if (error && !busy) return { status: 'error', message: error };
    return { status: 'pending' };
  }, [ready, error, busy, entry.well, entry.interpretation]);
}
