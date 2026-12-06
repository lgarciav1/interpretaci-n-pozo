/**
 * De un resultado de «¿Qué tendría que pasar?» a cambios aplicables (docs/decisiones/0104). Puro.
 *
 * El resultado nunca toca la interpretación real: se abre como escenario del Asistente (0098), que se calcula en el
 * motor aislado y solo se aplica si la usuaria lo confirma (con snapshot previo y entrada de bitácora).
 */
import type { ScenarioChange } from '../state/scenarios';
import type { ParamMove, RobustnessOutcome } from './types';

/**
 * Cambios de escenario de un resultado: un cambio de parámetro por cada dimensión que se movió. Los valores van
 * exactos (sin redondear): redondear puede dejar el punto del lado que no da vuelta la conclusión.
 */
export function scenarioChangesOf(moves: readonly ParamMove[]): ScenarioChange[] {
  return moves.map((m) => ({ kind: 'param', key: m.key, zoneId: m.zoneId, value: m.to }));
}

/** true si el resultado tiene algo para abrir como escenario. */
export function canOpenAsScenario(outcome: Pick<RobustnessOutcome, 'moves' | 'result'>): boolean {
  return outcome.moves.length > 0 && (outcome.result.status === 'flipped' || outcome.result.status === 'budget');
}

/** Nombre corto del escenario («Qué haría falta: zona D»), para la lista de escenarios del Asistente. */
export function scenarioNameOf(outcome: Pick<RobustnessOutcome, 'conclusion' | 'target'>, zoneName: string): string {
  return outcome.target ? `Objetivo en zona ${zoneName}` : `Vuelta de la zona ${zoneName}`;
}

/** true si algún cambio es global (afecta a todo el pozo, no solo a la zona analizada). */
export function changesTouchWholeWell(moves: readonly Pick<ParamMove, 'zoneId'>[]): boolean {
  return moves.some((m) => m.zoneId === null);
}
