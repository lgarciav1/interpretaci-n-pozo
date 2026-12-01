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
  const changes = scenario?.changes;
  const scenarioId = scenario?.id;
  const candidate = useMemo(
    () => (changes?.length ? scenarioInterpretation(entry.interpretation, { changes }) : null),
    [entry.interpretation, changes],
  );
  // Mientras el motor principal calcula no se pide la corrida aislada: no compite con él durante un arrastre.
  const busy = useResults((s) => s.busy);
  const snapshot = useMemo<Snapshot | null>(() => {
    if (!scenarioId || !candidate || candidate instanceof Error || busy) return null;
    return {
      id: `scenario:${scenarioId}`,
      name: 'Escenario',
      wellId: entry.well.id,
      createdAt: '1970-01-01T00:00:00.000Z',
      interpretation: candidate,
      ...(entry.inputRevisionId ? { inputRevisionId: entry.inputRevisionId, inputBinding: 'pinned' as const } : {}),
    };
  }, [scenarioId, candidate, busy, entry.well.id, entry.inputRevisionId]);
  const run = useSnapshotRun(snapshot, entry.well, project);
  // Objeto estable por resultado: el impacto se recalcula solo cuando llega otra corrida.
  const readyResult = run?.status === 'ready' ? run.result : null;
  const readyWell = run?.status === 'ready' ? run.well : null;
  const errorMessage = run?.status === 'error' ? run.message : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- el pozo efectivo se deriva del resultado
  const ready = useMemo(() => (readyResult && readyWell && candidate && !(candidate instanceof Error) ? { status: 'ready' as const, result: readyResult, well: readyWell, interpretation: candidate } : null), [readyResult, candidate]);
  return useMemo<ScenarioRun | null>(() => {
    if (!changes?.length) return null;
    if (candidate instanceof Error) return { status: 'error', message: candidate.message };
    if (ready) return ready;
    if (errorMessage !== null) return { status: 'error', message: errorMessage };
    return { status: 'pending' };
  }, [changes, candidate, ready, errorMessage]);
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
