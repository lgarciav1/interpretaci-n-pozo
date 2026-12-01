/**
 * Revisión de la bitácora contra el estado vigente (0099): sumario actual del motor principal y revisiones de las
 * decisiones del pozo activo. El sumario solo cuenta si el resultado es del pozo y el motor no está calculando.
 */
import { useMemo } from 'react';
import type { ClientResult } from '../../core/engine/client';
import { captureBasis, reviewJournal, type DecisionBasis, type DecisionReview } from '../../core/state/decisionReview';
import type { WellEntry } from '../../core/state/project';
import { extractSummary, type SummarySide } from '../../core/state/snapshotCompare';
import { registry } from '../../modules';
import { effectiveWell } from '../preparation/data';
import { useResults } from '../store/results';

export function currentSummary(entry: WellEntry, result: ClientResult | null, busy: boolean): SummarySide | null {
  if (!result || busy || result.wellId !== entry.well.id) return null;
  const summary = extractSummary(result, entry.interpretation.zones, effectiveWell(entry.well, result).depth.values);
  return summary.missing ? null : summary;
}

export function useCurrentSummary(entry: WellEntry | null): SummarySide | null {
  const result = useResults((s) => s.result);
  const busy = useResults((s) => s.busy);
  return useMemo(() => (entry ? currentSummary(entry, result, busy) : null), [entry, result, busy]);
}

export function useJournalReviews(entry: WellEntry | null): DecisionReview[] {
  const summary = useCurrentSummary(entry);
  return useMemo(
    () => (entry ? reviewJournal(entry.interpretation.decisionJournal, { interpretation: entry.interpretation, inputRevisionId: entry.inputRevisionId ?? null, summary, registry }) : []),
    [entry, summary],
  );
}

export function basisFor(entry: WellEntry, zoneId: string | undefined, summary: SummarySide | null): DecisionBasis {
  return captureBasis({ interpretation: entry.interpretation, ...(zoneId ? { zoneId } : {}), inputRevisionId: entry.inputRevisionId ?? null, summary });
}
