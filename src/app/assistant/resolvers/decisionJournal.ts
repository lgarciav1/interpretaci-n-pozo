import { sanitizeDecisionJournal, type DecisionEntry } from '../../../core/state/decisionJournal';
import { cardsFrom } from '../../../modules/well-reading/model';
import { nearestIndex } from '../../../viewer/readout';
import { normalizeQuestion } from '../intents';
import type { Action, Answer, AssistantContext, ContextZone, Intent } from '../types';
import {
  depthAction, DIAGNOSTICS_SRC, fmtDepth, READING_SRC, rowsOf, textAnswer, warningAction,
} from './common';
import { depthAnswer } from './depthAndFilter';

type Interval = NonNullable<NonNullable<AssistantContext['viewerScope']>['interval']>;
const journalAction = (entry?: DecisionEntry): Action => entry
  ? { kind: 'journal', decisionId: entry.id, label: `Abrir decisión «${entry.title}»` }
  : { kind: 'journal', label: 'Abrir bitácora' };
const journalSource = 'Bitácora de decisiones del pozo';
const journalLimit = 5;
const localLimit = 3;
const dateFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });

function measuredSpan(context: AssistantContext, interval: Interval): Interval | undefined {
  if (!Number.isFinite(interval.top) || !Number.isFinite(interval.base) || interval.top > interval.base) return undefined;
  const depths = context.well?.depth.values;
  if (!depths) return interval;
  if (!depths.length) return undefined;
  const top = Math.max(interval.top, depths[0]!);
  const base = Math.min(interval.base, depths[depths.length - 1]!);
  return top <= base ? { top, base } : undefined;
}

const spanLabel = ({ top, base }: Interval) => top === base
  ? `${fmtDepth(top)} MD` : `${fmtDepth(top)} a ${fmtDepth(base)} MD`;
const intersects = (a: Interval, b: Interval) => a.top <= b.base && a.base >= b.top;

function viewerZone(context: AssistantContext): ContextZone | undefined {
  return context.zones.find(zone => zone.id === context.viewerScope?.zoneId);
}

function snapshotFor(context: AssistantContext, id?: string) {
  const wellId = context.well?.id;
  return id && wellId ? context.snapshots?.find(snapshot => snapshot.id === id && snapshot.wellId === wellId) : undefined;
}

function referenceLabel(context: AssistantContext): string {
  const reference = snapshotFor(context, context.viewerScope?.snapshotId);
  return reference ? ` Referencia de comparación: «${reference.name}».` : '';
}

function entrySpan(entry: DecisionEntry): Interval | undefined {
  return entry.top === undefined ? undefined : { top: entry.top, base: entry.base ?? entry.top };
}

function words(text: string): string[] {
  return normalizeQuestion(text).match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function matchesQuery(entry: DecisionEntry, queryWords: readonly string[]): boolean {
  const content = new Set(words([entry.title, entry.rationale, entry.evidence, entry.impact].filter(Boolean).join(' ')));
  return queryWords.every(word => content.has(word));
}

export function decisionJournalAnswer(
  context: AssistantContext,
  intent: Extract<Intent, { kind: 'journal' }>,
  explicitZone?: ContextZone,
): Answer {
  if (!context.interpretation) return textAnswer('Cargá un pozo para consultar sus decisiones.');

  const useViewer = !explicitZone && !intent.wholeWell;
  const zone = explicitZone ?? (useViewer ? viewerZone(context) : undefined);
  const viewerInterval = useViewer ? context.viewerScope?.interval : undefined;
  const interval = viewerInterval && measuredSpan(context, viewerInterval);
  if (viewerInterval && !interval) {
    return textAnswer('El tramo consultado queda fuera del perfil actual. Volvé a elegir un tramo.', [journalSource], [journalAction()]);
  }
  const location = [zone && `zona ${zone.name}`, interval && spanLabel(interval)].filter(Boolean).join(', ') || 'todo el pozo';
  const topic = intent.query ? ` sobre «${intent.query}»` : '';
  const queryWords = intent.query ? words(intent.query) : [];
  const journal = sanitizeDecisionJournal(context.interpretation.decisionJournal, '', () => {}) ?? [];
  const results = journal.filter(entry => {
    if (!matchesQuery(entry, queryWords)) return false;
    const span = entrySpan(entry);
    if (zone && entry.zoneId !== zone.id && (entry.zoneId || !span || span.top < zone.top || span.base > zone.base)) return false;
    if (!interval) return true;
    if (span) return intersects(interval, span);
    const linkedZone = context.zones.find(candidate => candidate.id === entry.zoneId);
    const zoneSpan = linkedZone && measuredSpan(context, linkedZone);
    return !!zoneSpan && interval.top <= zoneSpan.top && interval.base >= zoneSpan.base;
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const reference = useViewer ? referenceLabel(context) : '';
  if (!results.length) {
    return textAnswer(`No encontré decisiones registradas${topic} en el ámbito consultado (${location}).${reference}`, [journalSource], [journalAction()]);
  }

  const shown = results.slice(0, journalLimit);
  const text = `${results.length} ${results.length === 1 ? 'decisión registrada' : 'decisiones registradas'}${topic} en el ámbito consultado (${location}).`
    + (results.length > shown.length ? ` Muestro las ${shown.length} más recientes.` : '') + reference;
  const actions: Action[] = [journalAction()];
  const rows = [];
  const copy: string[] = [text];
  const sources: string[] = [];

  for (const entry of shown) {
    const linkedZone = context.zones.find(candidate => candidate.id === entry.zoneId);
    const snapshot = snapshotFor(context, entry.snapshotId);
    const span = entrySpan(entry);
    const spanForAction = span ? measuredSpan(context, span) : undefined;
    const date = dateFormat.format(new Date(entry.createdAt));
    const zoneName = entry.zoneLabel ?? linkedZone?.name;
    const contextLabel = [zoneName && `Zona ${zoneName}`, span && spanLabel(span)].filter(Boolean).join(' · ');
    const snapshotName = entry.snapshotLabel ?? snapshot?.name;
    const details = [
      entry.evidence && `Evidencia: ${entry.evidence}`,
      entry.impact && `Impacto: ${entry.impact}`,
      snapshotName && `Snapshot: ${snapshotName}`,
    ].filter(Boolean);
    const source = `Bitácora · ${entry.title} · ${date}`;
    sources.push(source);
    const action = journalAction(entry);
    rows.push({
      id: entry.id,
      cells: [entry.title, date, contextLabel || '—', entry.rationale, details.join(' · ') || '—'].map(value => ({ text: value })),
      action,
    });
    copy.push([entry.title, date, contextLabel, entry.rationale, ...details, source].filter(Boolean).join('\n'));
    if (spanForAction && context.well) {
      actions.push(depthAction(spanForAction.top, `Ir al perfil · ${entry.title}`, spanForAction));
    }
    if (snapshot) actions.push({ kind: 'curtain', snapshotId: snapshot.id, label: `Comparar con «${snapshot.name}» · ${entry.title}` });
  }

  return {
    ...textAnswer(text, sources, actions, {
      table: { columns: ['Decisión', 'Fecha', 'Zona / intervalo', 'Justificación', 'Evidencia e impacto'].map(label => ({ label })), rows },
    }),
    copyText: copy.join('\n\n'),
  };
}

export function localReadingAnswer(context: AssistantContext): Answer {
  const zone = viewerZone(context);
  const viewerInterval = context.viewerScope?.interval;
  const inputSpan = viewerInterval ?? zone;
  const interval = inputSpan && measuredSpan(context, inputSpan);
  if (!interval) return textAnswer('Elegí un tramo o una zona en el visor para consultar qué hay ahí.');

  const location = [zone && `zona ${zone.name}`, spanLabel(interval)].filter(Boolean).join(', ');
  const intro = `Lectura en ${location}.${referenceLabel(context)}`;
  const actions: Action[] = [depthAction(interval.top, 'Ir al tramo consultado', interval)];
  const cards = cardsFrom(rowsOf(context, 'WELL_READING')).filter(card => (
    Number.isFinite(card.top) && Number.isFinite(card.base) && card.top <= card.base
    && (!zone || card.zoneId === zone.id) && intersects(card, interval)
  ));
  const zoneSpan = zone && measuredSpan(context, zone);
  const coversZone = zoneSpan && interval.top <= zoneSpan.top && interval.base >= zoneSpan.base;
  const diagnostics = (context.result?.diagnostics ?? []).filter(diagnostic => {
    if (diagnostic.level === 'info' || (zone && diagnostic.zoneId && diagnostic.zoneId !== zone.id)) return false;
    if (diagnostic.depth !== undefined) return diagnostic.depth >= interval.top && diagnostic.depth <= interval.base;
    return !!coversZone && diagnostic.zoneId === zone?.id;
  });

  if (cards.length || diagnostics.length) {
    const sources: string[] = [];
    const lines = [intro];
    if (cards.length) {
      sources.push(READING_SRC);
      lines.push(...cards.slice(0, localLimit).map(card => (
        `Lectura automática entre ${spanLabel(card)}: ${card.fluidLabel.toLowerCase()}, confianza ${card.confidenceLabel.toLowerCase()}. ${card.text} ${card.evidence.join(' · ')}`.trim()
      )));
      if (cards.length > localLimit) lines.push(`Muestro ${localLimit} de ${cards.length} tramos de la lectura automática.`);
    }
    if (diagnostics.length) {
      sources.push(DIAGNOSTICS_SRC);
      actions.push(warningAction);
      lines.push(...diagnostics.slice(0, localLimit).map(item => `Aviso${item.depth !== undefined ? ` a ${fmtDepth(item.depth)} MD` : ''}: ${item.message}`));
      if (diagnostics.length > localLimit) lines.push(`Muestro ${localLimit} de ${diagnostics.length} avisos.`);
    }
    return textAnswer(lines.join('\n'), sources, actions);
  }

  const depths = context.well?.depth.values;
  if (depths) {
    const index = nearestIndex(depths, interval.top + (interval.base - interval.top) / 2);
    const sample = depths[index];
    if (sample !== undefined && sample >= interval.top && sample <= interval.base) {
      const answer = depthAnswer(context, { kind: 'depth', depth: sample, mode: 'readout' });
      return {
        ...answer,
        text: `${intro} Muestro la muestra más cercana al centro dentro del tramo. Los valores corresponden solo a esa muestra.\n${answer.text}`,
        actions: [...actions, ...answer.actions],
      };
    }
  }
  return textAnswer(`${intro} No hay una lectura automática ni diagnósticos localizados disponibles para este tramo.`, [], actions);
}
