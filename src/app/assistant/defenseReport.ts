/**
 * Preguntas de defensa para el informe (0099): los puntos críticos del pozo y las preguntas por zona, como texto.
 * Puro: recibe el contexto del Asistente ya armado.
 */
import type { DefenseReport } from '../report/report';
import { buildDefensePrep } from './defense';
import { buildZoneDefense } from './defenseZones';
import type { AssistantContext, DefenseCard } from './types';

const item = (c: DefenseCard) => ({ severity: c.severity, topic: c.topic, question: c.question, answer: [c.summary, ...c.evidence].join(' '), sources: [...c.sources] });

export function defenseReport(context: AssistantContext): DefenseReport {
  const critical = buildDefensePrep(context);
  const zones = buildZoneDefense(context);
  return {
    groups: [
      ...(critical.length ? [{ name: 'Puntos críticos del pozo', items: critical.map(item) }] : []),
      ...zones.map((g) => ({ name: g.name, items: g.cards.map(item) })),
    ],
  };
}
