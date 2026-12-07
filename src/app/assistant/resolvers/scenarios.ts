/**
 * Escenarios de método desde una pregunta (0098): «¿qué pasa si uso Simandoux en la zona D?». No calcula: arma el
 * cambio de fuente contra los candidatos que el motor ya ofrece por puerto y deja que el panel Escenarios corra la
 * comparación completa en el motor aislado.
 */
import { sourceRefEquals } from '../../../core/interpretation';
import { normalizeQuestion } from '../intents';
import type { Action, Answer, AssistantContext, ContextZone, Intent } from '../types';
import { clientResultOf, textAnswer } from './common';

const SCENARIO_SRC = 'Candidatos de método del motor · Escenarios';

interface Match {
  port: string;
  moduleId: string;
  name: string;
}

export function scenarioMethodAnswer(
  context: AssistantContext,
  intent: Extract<Intent, { kind: 'scenario-method' }>,
  zone?: ContextZone,
): Answer {
  const result = clientResultOf(context);
  if (!result) return textAnswer('Todavía no hay resultados vigentes del motor para armar el escenario.');
  const query = normalizeQuestion(intent.query).replace(/^(?:metodo\s+(?:de\s+)?)/, '').trim();
  const all: Match[] = [];
  for (const [port, list] of Object.entries(result.candidates ?? {})) {
    if (list.length < 2) continue;
    for (const ref of list) {
      if (ref.kind !== 'module') continue;
      const name = context.registry?.get(ref.moduleId)?.name ?? ref.moduleId;
      all.push({ port, moduleId: ref.moduleId, name });
    }
  }
  const matches = all.filter((m) => {
    const hay = `${normalizeQuestion(m.name)} ${normalizeQuestion(m.moduleId.replace(/-/g, ' '))}`;
    const words = query.split(/\s+/).filter((w) => w.length >= 4);
    return query.length >= 3 && (hay.includes(query) || (words.length > 0 && words.every((w) => hay.includes(w))));
  });
  const where = zone ? ` en la zona ${zone.name}` : '';
  const zoneNote = zone ? ' El método se elige para todo el pozo; la comparación destaca la zona pedida.' : '';
  if (matches.length === 0) {
    const sample = [...new Set(all.map((m) => m.name))].slice(0, 6);
    return textAnswer(
      `No encontré un método «${intent.query}» entre los alternativos del pozo.${sample.length ? ` Disponibles: ${sample.join(', ')}.` : ''}`,
      [SCENARIO_SRC],
      [{ kind: 'scenario', name: 'Escenario nuevo', zoneId: zone?.id ?? null, changes: [], label: 'Abrir Escenarios' }],
    );
  }
  if (matches.length > 1) {
    return textAnswer(
      `Hay ${matches.length} métodos que coinciden con «${intent.query}». Elegí uno para compararlo${where}.`,
      [SCENARIO_SRC],
      matches.slice(0, 4).map((m): Action => ({
        kind: 'scenario',
        name: `${m.port} con ${m.name}`,
        zoneId: zone?.id ?? null,
        changes: [{ kind: 'source', port: m.port, source: { kind: 'module', moduleId: m.moduleId } }],
        label: `${m.port}: ${m.name}`,
      })),
    );
  }
  const m = matches[0]!;
  const ref = { kind: 'module' as const, moduleId: m.moduleId };
  if (sourceRefEquals(result.sources?.[m.port], ref)) {
    return textAnswer(`${m.name} ya es el método vigente de ${m.port}.`, [SCENARIO_SRC]);
  }
  const current = result.sources?.[m.port];
  const currentName = current?.kind === 'module' ? (context.registry?.get(current.moduleId)?.name ?? current.moduleId) : current?.kind === 'curve' ? `la curva medida ${current.curveId}` : 'la regla por defecto';
  return textAnswer(
    `Escenario: ${m.port} con ${m.name} en lugar de ${currentName}${where}. Abrilo en Escenarios para ver cuánto cambian Sw, el espesor útil y el volumen, y dónde cambia la clasificación. No modifica la interpretación hasta que lo confirmes.${zoneNote}`,
    [SCENARIO_SRC],
    [{ kind: 'scenario', name: `${m.port} con ${m.name}`, zoneId: zone?.id ?? null, changes: [{ kind: 'source', port: m.port, source: ref }], label: 'Comparar en Escenarios' }],
  );
}

export function scenariosAnswer(zone?: ContextZone): Answer {
  return textAnswer(
    'En Escenarios podés combinar métodos, parámetros y cutoffs por zona, ver su impacto frente a la interpretación vigente y confirmarlos con un snapshot previo.',
    [],
    [{ kind: 'scenario', name: 'Escenario nuevo', zoneId: zone?.id ?? null, changes: [], label: 'Abrir Escenarios' }],
  );
}
