import { getWellEntry, updateInterpretation, type Project } from './project';
import { cleanDerivedFields, isDecisionBasis, isDecisionOutcome, type DecisionBasis, type DecisionOutcomeRow } from './decisionReview';
import { isScenarioChange, type ScenarioChange } from './scenarios';

export interface DecisionEntry {
  id: string;
  createdAt: string;
  title: string;
  rationale: string;
  zoneId?: string;
  zoneLabel?: string;
  top?: number;
  base?: number;
  snapshotId?: string;
  snapshotLabel?: string;
  evidence?: string;
  impact?: string;
  includeInReport?: boolean;
  /** Cambios estructurados de un escenario confirmado (0098): permiten revisar después si siguen vigentes. */
  changes?: ScenarioChange[];
  /** Referencia del estado al registrar (0099): datos, zona, métodos, parámetros y sumario. */
  basis?: DecisionBasis;
  /** Antes y después del escenario confirmado, por zona y total (0099). */
  outcome?: DecisionOutcomeRow[];
  /** ISO 8601: última vez que el intérprete actualizó la referencia tras revisarla. */
  reviewedAt?: string;
}

const textFields = ['zoneId', 'zoneLabel', 'snapshotId', 'snapshotLabel', 'evidence', 'impact'] as const;
const hasText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

function validDecision(value: unknown): value is DecisionEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entry = value as DecisionEntry;
  return hasText(entry.id) && hasText(entry.createdAt) && Number.isFinite(Date.parse(entry.createdAt))
    && hasText(entry.title) && hasText(entry.rationale)
    && textFields.every(key => entry[key] === undefined || hasText(entry[key]))
    && (entry.top === undefined || Number.isFinite(entry.top))
    && (entry.base === undefined || (entry.top !== undefined && Number.isFinite(entry.base) && entry.base >= entry.top))
    && (entry.includeInReport === undefined || typeof entry.includeInReport === 'boolean')
    && (entry.changes === undefined || (Array.isArray(entry.changes) && entry.changes.every(isScenarioChange)))
    && (entry.basis === undefined || isDecisionBasis(entry.basis))
    && (entry.outcome === undefined || isDecisionOutcome(entry.outcome))
    && (entry.reviewedAt === undefined || (typeof entry.reviewedAt === 'string' && Number.isFinite(Date.parse(entry.reviewedAt))));
}

export function sanitizeDecisionJournal(raw: unknown, where: string, warn: (message: string) => void): DecisionEntry[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    warn(`${where}: la bitácora de decisiones no es una lista.`);
    return undefined;
  }
  const ids = new Set<string>();
  // Los datos derivados (referencia, antes/después) no hacen descartar la decisión: se limpian primero.
  return raw.map((entry: unknown) => (typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? cleanDerivedFields(entry as Record<string, unknown>) : entry)).filter((entry: unknown): entry is DecisionEntry => {
    if (!validDecision(entry) || ids.has(entry.id)) {
      warn(`${where}: se descartó una decisión inválida o repetida.`);
      return false;
    }
    ids.add(entry.id);
    return true;
  });
}

export function saveDecision(project: Project, wellId: string, entry: DecisionEntry): Project {
  if (!validDecision(entry)) throw new Error('Ingresá una decisión, su justificación y profundidades válidas.');
  const depth = getWellEntry(project, wellId).well.depth.values;
  return updateInterpretation(project, wellId, interpretation => {
    const journal = interpretation.decisionJournal ?? [];
    const previous = journal.find(item => item.id === entry.id);
    const moved = entry.top !== previous?.top || entry.base !== previous?.base;
    if (moved && entry.top !== undefined && (entry.top < depth[0]! || (entry.base ?? entry.top) > depth[depth.length - 1]!)) {
      throw new Error('El intervalo debe quedar dentro del pozo.');
    }
    if (previous && JSON.stringify(previous) === JSON.stringify(entry)) return interpretation;
    const decision = { ...entry };
    return { ...interpretation, decisionJournal: previous ? journal.map(item => item.id === entry.id ? decision : item) : [...journal, decision] };
  });
}
