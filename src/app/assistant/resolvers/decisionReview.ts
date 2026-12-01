/**
 * «¿Qué decisiones tengo que revisar?» (0099): revisa la bitácora contra el estado vigente y muestra, por decisión,
 * el motivo y la evidencia original frente al resultado actual.
 */
import { contextJournal, contextReviews, JOURNAL_SRC } from '../defenseZones';
import type { Action, Answer, AssistantContext, ContextZone, Intent } from '../types';
import { fmtPlain, textAnswer } from './common';

const STATUS = { review: { text: 'Revisar', tone: 'warn' }, current: { text: 'Vigente', tone: 'ok' }, unknown: { text: 'Sin referencia', tone: 'neutral' }, pending: { text: 'Esperando el cálculo', tone: 'neutral' } } as const;

export function decisionReviewAnswer(context: AssistantContext, _intent: Extract<Intent, { kind: 'journal-review' }>, zone?: ContextZone): Answer {
  const journal = contextJournal(context);
  if (!journal.length) {
    return textAnswer('Todavía no hay decisiones registradas en la bitácora de este pozo.', [JOURNAL_SRC], [{ kind: 'journal', label: 'Abrir la bitácora' }]);
  }
  const zoneOf = new Map(journal.map((d) => [d.id, d.zoneId]));
  const reviews = contextReviews(context).filter((r) => !zone || zoneOf.get(r.id) === zone.id);
  const pending = reviews.filter((r) => r.status === 'review');
  const unknown = reviews.filter((r) => r.status === 'unknown').length;
  const where = zone ? ` en la zona ${zone.name}` : '';
  if (!reviews.length) return textAnswer(`No hay decisiones registradas${where}.`, [JOURNAL_SRC], [{ kind: 'journal', label: 'Abrir la bitácora' }]);
  const n = (k: number) => (k === 1 ? '1 decisión' : `${k} decisiones`);
  const head = pending.length
    ? `Conviene revisar ${pending.length} de ${n(reviews.length)}${where}: cambiaron los datos, la zona, los métodos, los parámetros o el resultado desde que se registraron.`
    : reviews.length === 1 ? `La decisión${where} no quedó desactualizada.` : `Ninguna de las ${reviews.length} decisiones${where} quedó desactualizada.`;
  const tail = unknown ? ` ${unknown === 1 ? '1 no tiene' : `${unknown} no tienen`} referencia registrada (anterior a la revisión) y solo se controla por sus cambios adoptados.` : '';
  const ordered = [...pending, ...reviews.filter((r) => r.status !== 'review')];
  const actions: Action[] = pending.slice(0, 3).map((r) => ({ kind: 'journal', decisionId: r.id, label: `Abrir «${r.title}»` }));
  const copy = ordered.map((r) => [
    `- ${r.title} · ${STATUS[r.status].text}`,
    ...r.reasons.map((x) => `  - ${x.text}`),
    ...r.metrics.map((m) => `  - ${m.label}: ${fmtPlain(m.then, m.digits)} al decidir → ${fmtPlain(m.now, m.digits)} ${m.unit} ahora`),
  ].join('\n')).join('\n');
  return {
    ...textAnswer(head + tail, [JOURNAL_SRC], actions.length ? actions : [{ kind: 'journal', label: 'Abrir la bitácora' }], {
      table: {
        columns: [{ label: 'Decisión' }, { label: 'Estado' }, { label: 'Motivo' }],
        rows: ordered.map((r) => ({
          id: r.id,
          cells: [{ text: r.title }, { text: STATUS[r.status].text, tone: STATUS[r.status].tone }, { text: r.reasons[0]?.text ?? (r.status === 'unknown' ? 'Sin referencia al decidir' : '—') }],
          action: { kind: 'journal', decisionId: r.id, label: `Abrir «${r.title}»` },
        })),
      },
    }),
    copyText: `${head}${tail}\n\n${copy}\n\nFuente · ${JOURNAL_SRC}`,
  };
}
