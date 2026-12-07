/**
 * Revisión de decisiones y preguntas de defensa por zona (0099). Puro: sin React ni stores.
 *
 * - `contextReviews`: revisa la bitácora del pozo contra el estado vigente que trae el contexto del Asistente.
 * - `buildZoneDefense`: arma preguntas de examen oral por zona con los datos del sumario, los cutoffs y parámetros
 *   efectivos y las decisiones registradas. Las preguntas generales del pozo (métodos y decisiones sin zona) van en
 *   el grupo «Todo el pozo».
 */
import { sanitizeDecisionJournal, type DecisionEntry } from '../../core/state/decisionJournal';
import { reviewJournal, type DecisionReview } from '../../core/state/decisionReview';
import { effectiveParam, paramLabel } from '../../core/state/scenarios';
import { extractSummary, type SummarySide } from '../../core/state/snapshotCompare';
import { CUTOFF_PARAM_KEYS } from '../../core/state/scenarios';
import { cutoffAction, fmt, fmtPlain, SUMMARY_SRC, summaryAction, volumetricsAction } from './resolvers/common';
import type { Action, AssistantContext, DefenseCard } from './types';

export const JOURNAL_SRC = 'Bitácora de decisiones · revisión';

export function contextSummary(context: AssistantContext): SummarySide | null {
  if (!context.result || !context.well) return null;
  const s = extractSummary(context.result, context.zones as never, context.well.depth.values);
  return s.missing ? null : s;
}

export function contextJournal(context: AssistantContext): DecisionEntry[] {
  return sanitizeDecisionJournal(context.interpretation?.decisionJournal ?? [], 'bitácora', () => {}) ?? [];
}

export function contextReviews(context: AssistantContext, summary = contextSummary(context)): DecisionReview[] {
  if (!context.interpretation) return [];
  return reviewJournal(contextJournal(context), {
    interpretation: context.interpretation,
    inputRevisionId: context.inputRevisionId ?? null,
    summary,
    ...(context.registry ? { registry: context.registry } : {}),
  });
}

export interface ZoneDefense {
  /** null = todo el pozo. */
  zoneId: string | null;
  name: string;
  cards: DefenseCard[];
}

const journalAction = (decisionId: string, title: string): Action => ({ kind: 'journal', decisionId, label: `Abrir «${title}»` });

function reviewCard(review: DecisionReview, scope: string): DefenseCard {
  return {
    id: `def-review-${review.id}`,
    severity: 'warn',
    topic: `Decisión a revisar · ${scope}`,
    question: `La decisión «${review.title}» se tomó con otro estado: ¿la seguís sosteniendo?`,
    summary: review.reasons.map((r) => r.text).join(' '),
    evidence: review.metrics.filter((m) => m.drifted).map((m) => `${m.label}: ${fmtPlain(m.then, m.digits)} al decidir → ${fmtPlain(m.now, m.digits)} ${m.unit} ahora`),
    sources: [JOURNAL_SRC],
    actions: [journalAction(review.id, review.title)],
  };
}

export function buildZoneDefense(context: AssistantContext, reviews = contextReviews(context)): ZoneDefense[] {
  const interp = context.interpretation;
  if (!interp) return [];
  const summary = contextSummary(context);
  const journal = contextJournal(context);
  const reviewById = new Map(reviews.map((r) => [r.id, r]));
  const registry = context.registry;
  const groups: ZoneDefense[] = [];

  // Todo el pozo: métodos elegidos y decisiones sin zona.
  {
    const cards: DefenseCard[] = [];
    const sources = context.clientResult?.sources ?? context.result?.sources ?? {};
    const chosen = ['VSH', 'PHIE', 'SW', 'PERM'].filter((p) => sources[p]);
    if (chosen.length) {
      const names = chosen.map((p) => {
        const s = sources[p]!;
        return `${p}: ${s.kind === 'module' ? (registry?.get(s.moduleId)?.name ?? s.moduleId) : `curva ${s.curveId}`}`;
      });
      const backing = journal.filter((d) => d.changes?.some((c) => c.kind === 'source' && chosen.includes(c.port)));
      cards.push({
        id: 'def-zone-methods',
        severity: backing.length ? 'info' : 'warn',
        topic: 'Métodos · todo el pozo',
        question: '¿Por qué elegiste estos métodos para Vsh, porosidad, Sw y permeabilidad?',
        summary: `${names.join(' · ')}.${backing.length ? ` Respaldado en la bitácora: ${backing.map((d) => `«${d.title}»`).join(', ')}.` : ' No hay decisiones registradas que respalden la elección de método.'}`,
        evidence: [],
        sources: ['Fuentes elegidas por puerto · motor'],
        actions: backing.length ? backing.slice(0, 2).map((d) => journalAction(d.id, d.title)) : [{ kind: 'journal', label: 'Registrar en la bitácora' }],
      });
    }
    // Sin zona, o con una zona que ya no existe (su motivo «ya no existe» tiene que verse en algún lado).
    const zoneIds = new Set(interp.zones.map((z) => z.id));
    for (const d of journal.filter((x) => !x.zoneId || !zoneIds.has(x.zoneId))) {
      const r = reviewById.get(d.id);
      if (r?.status === 'review') cards.push(reviewCard(r, 'todo el pozo'));
    }
    if (cards.length) groups.push({ zoneId: null, name: 'Todo el pozo', cards });
  }

  for (const zone of interp.zones) {
    const cards: DefenseCard[] = [];
    const row = summary?.zones.find((z) => z.key === zone.id);
    const v = row?.values ?? {};
    const zoneDecisions = journal.filter((d) => d.zoneId === zone.id);
    const isSeal = zone.kind === 'seal';

    // 1. Pay de la zona.
    if (row && !isSeal) {
      const pay = v.netPay ?? 0;
      const res = v.netRes ?? 0;
      cards.push(pay > 0 ? {
        id: `def-zone-pay-${zone.id}`,
        severity: 'info',
        topic: `Pay · zona ${zone.name}`,
        question: `¿Cómo llegás a ${fmt(pay, 'm', 1)} de espesor útil en la zona ${zone.name}?`,
        summary: `Espesor permeable ${fmt(res, 'm', 1)}, útil ${fmt(pay, 'm', 1)}; en el útil φe ${fmtPlain(v.phi, 3)}, Sw ${fmtPlain(v.sw, 3)} y Vsh ${fmtPlain(v.vsh, 3)}.`,
        evidence: [],
        sources: [SUMMARY_SRC],
        actions: [summaryAction],
      } : {
        id: `def-zone-nopay-${zone.id}`,
        severity: res > 0 ? 'warn' : 'info',
        topic: `Pay · zona ${zone.name}`,
        question: res > 0 ? `La zona ${zone.name} tiene ${fmt(res, 'm', 1)} de espesor permeable pero no útil: ¿es agua o es el cutoff de Sw?` : `¿Por qué la zona ${zone.name} no tiene espesor permeable?`,
        summary: res > 0 ? 'Todo el reservorio supera la Sw máxima. Conviene mostrar la Sw de la zona y la sensibilidad al cutoff.' : 'Ninguna muestra pasa los cortes de Vsh y porosidad.',
        evidence: [],
        sources: [SUMMARY_SRC],
        actions: [summaryAction, { kind: 'ask', question: `¿Qué pasa si pongo Sw a 0,7 en la zona ${zone.name}?`, label: 'Simular Sw 0,7' }],
      });
    }

    // 2. Cutoffs efectivos y de dónde salen.
    if (!isSeal) {
      const own = interp.params.zones[zone.id] ?? {};
      const cut = CUTOFF_PARAM_KEYS.filter((k) => k !== 'permCutoffOn' && k !== 'permCutoff').map((k) => {
        const val = effectiveParam(interp, k, zone.id, registry);
        const origin = k in own ? 'propio' : k in interp.params.global ? 'global' : 'de fábrica';
        return `${paramLabel(k, registry)} ${fmtPlain(val as number, 2)} (${origin})`;
      });
      const backed = zoneDecisions.filter((d) => d.changes?.some((c) => c.kind === 'param' && (CUTOFF_PARAM_KEYS as readonly string[]).includes(c.key)) || /cutoff|corte/i.test(d.title));
      const allDefault = CUTOFF_PARAM_KEYS.every((k) => !(k in own) && !(k in interp.params.global));
      cards.push({
        id: `def-zone-cutoffs-${zone.id}`,
        severity: allDefault ? 'warn' : backed.length ? 'info' : 'warn',
        topic: `Cutoffs · zona ${zone.name}`,
        question: `¿De dónde salen los cutoffs que usaste en la zona ${zone.name}?`,
        summary: `${cut.join(' · ')}.${allDefault ? ' Son los valores de fábrica: conviene justificarlos con corona, crossplots o la sensibilidad.' : backed.length ? ` Respaldo: ${backed.map((d) => `«${d.title}»`).join(', ')}.` : ' No hay una decisión registrada que los respalde.'}`,
        evidence: [],
        sources: ['Parámetros efectivos por zona'],
        actions: [cutoffAction, { kind: 'ask', question: `¿Qué tan estable es el pay en la zona ${zone.name}?`, label: 'Ver estabilidad' }],
      });
    }

    // 3. Parámetros propios de la zona (sin contar cutoffs).
    const ownParams = Object.keys(interp.params.zones[zone.id] ?? {}).filter((k) => !(CUTOFF_PARAM_KEYS as readonly string[]).includes(k));
    if (ownParams.length) {
      cards.push({
        id: `def-zone-params-${zone.id}`,
        severity: 'info',
        topic: `Parámetros propios · zona ${zone.name}`,
        question: `¿Por qué la zona ${zone.name} usa parámetros distintos del resto del pozo?`,
        summary: ownParams.slice(0, 5).map((k) => `${paramLabel(k, registry)} ${fmtPlain(interp.params.zones[zone.id]![k] as number, 3)}`).join(' · ') + (ownParams.length > 5 ? ` y ${ownParams.length - 5} más.` : '.'),
        evidence: [],
        sources: ['Parámetros efectivos por zona'],
        actions: zoneDecisions.slice(0, 2).map((d) => journalAction(d.id, d.title)),
      });
    }

    // 4. Volumen.
    const vol = v.ooip ?? v.ogip;
    if (vol !== undefined && vol > 0) {
      const oil = v.ooip !== undefined && v.ooip > 0;
      cards.push({
        id: `def-zone-vol-${zone.id}`,
        severity: 'info',
        topic: `Volumen · zona ${zone.name}`,
        question: `¿Qué tan firme es el volumen in situ de la zona ${zone.name}?`,
        summary: `${oil ? `Petróleo ${fmt(v.ooip, 'MMbbl', 2)}` : `Gas ${fmt(v.ogip, 'Bcf', 2)}`}. Depende del área, del factor de volumen y de los cutoffs; no es reserva recuperable.`,
        evidence: [],
        sources: ['Volumen in situ · VOLUMETRICS'],
        actions: [volumetricsAction, { kind: 'ask', question: `Incertidumbre del volumen en la zona ${zone.name}`, label: 'Ver incertidumbre' }],
      });
    }

    // 5. Decisiones de la zona que conviene revisar.
    for (const d of zoneDecisions) {
      const r = reviewById.get(d.id);
      if (r?.status === 'review') cards.push(reviewCard(r, `zona ${zone.name}`));
    }
    if (cards.length) groups.push({ zoneId: zone.id, name: `Zona ${zone.name}`, cards: sortCards(cards) });
  }
  return groups;
}

const RANK: Readonly<Record<DefenseCard['severity'], number>> = { error: 0, warn: 1, info: 2 };
function sortCards(cards: DefenseCard[]): DefenseCard[] {
  return cards.map((c, i) => ({ c, i })).sort((a, b) => RANK[a.c.severity] - RANK[b.c.severity] || a.i - b.i).map(({ c }) => c);
}
