/** Revisión de decisiones y defensa por zona (docs/decisiones/0099). */
import { describe, expect, it } from 'vitest';
import { syntheticWell } from '../src/app/demo/syntheticWell';
import { buildZoneDefense } from '../src/app/assistant/defenseZones';
import { defenseReport } from '../src/app/assistant/defenseReport';
import { interpretQuestion } from '../src/app/assistant/intents';
import { answerQuestion, type AssistantContext } from '../src/app/assistant/model';
import { buildReportModel, defaultReportOptions, reportHtml } from '../src/app/report/report';
import { computeOnce, toEngineWell } from '../src/core/engine/engine';
import { emptyInterpretation, type Interpretation } from '../src/core/interpretation';
import { sanitizeDecisionJournal, type DecisionEntry } from '../src/core/state/decisionJournal';
import { captureBasis, reviewDecision } from '../src/core/state/decisionReview';
import { applyScenarioChanges } from '../src/core/state/scenarios';
import { extractSummary } from '../src/core/state/snapshotCompare';
import { registry } from '../src/modules';

const demo = syntheticWell();
const zones = demo.zones;
const zC = zones[2]!;
const zD = zones[3]!;
const w = toEngineWell(demo.well);
const base = emptyInterpretation(zones);
const runOf = (i: Interpretation) => computeOnce(registry, w, i);
const summaryOf = (i: Interpretation) => extractSummary(runOf(i), i.zones, demo.well.depth.values);
const baseSummary = summaryOf(base);

const decision = (fields: Partial<DecisionEntry> = {}): DecisionEntry => ({
  id: 'd1', createdAt: '2026-12-01T10:00:00.000Z', title: 'Cutoffs de C', rationale: 'Corona.', zoneId: zC.id, zoneLabel: zC.name, ...fields,
});
const withBasis = (i: Interpretation, fields: Partial<DecisionEntry> = {}, inputRevisionId: string | null = 'rev-1') =>
  decision({ basis: captureBasis({ interpretation: i, zoneId: fields.zoneId ?? zC.id, inputRevisionId, summary: summaryOf(i), now: new Date('2026-12-01T10:00:00Z') }), ...fields });

describe('referencia y revisión de una decisión', () => {
  it('sin cambios queda vigente; sin referencia, sin poder evaluarla', () => {
    const entry = withBasis(base);
    expect(entry.basis?.summary?.netPay).toBeGreaterThan(0);
    const review = reviewDecision(entry, { interpretation: base, inputRevisionId: 'rev-1', summary: baseSummary, registry });
    expect(review.status).toBe('current');
    expect(review.metrics.every((m) => !m.drifted)).toBe(true);
    expect(reviewDecision(decision(), { interpretation: base, registry }).status).toBe('unknown');
  });

  it('un parámetro de su zona y el resultado que se mueve piden revisión; otra zona no', () => {
    const entry = withBasis(base);
    const otherZone = applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zD.id, value: 0.5 }], registry);
    expect(reviewDecision(entry, { interpretation: otherZone, inputRevisionId: 'rev-1', summary: summaryOf(otherZone), registry }).status).toBe('current');
    const moved = applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.1 }], registry);
    const review = reviewDecision(entry, { interpretation: moved, inputRevisionId: 'rev-1', summary: summaryOf(moved), registry });
    expect(review.status).toBe('review');
    expect(review.reasons.map((r) => r.kind)).toEqual(['param', 'result']);
    expect(review.reasons[0]!.text).toContain('Sw máxima 0,6 → 0,1');
    const pay = review.metrics.find((m) => m.id === 'netPay')!;
    expect(pay.drifted).toBe(true);
    expect(pay.now!).toBeLessThan(pay.then!);
  });

  it('detecta cambios de método, de datos y de zona', () => {
    const entry = withBasis(base);
    const method = { ...base, sources: { SW: { kind: 'module' as const, moduleId: 'sw-simandoux' } } };
    const kinds = (i: Interpretation, rev = 'rev-1') => reviewDecision(entry, { interpretation: i, inputRevisionId: rev, registry }).reasons.map((r) => r.kind);
    expect(kinds(method)).toEqual(['method']);
    expect(kinds(base, 'rev-2')).toEqual(['inputs']);
    const shifted = { ...base, zones: base.zones.map((z) => (z.id === zC.id ? { ...z, top: z.top + 1 } : z)) };
    expect(kinds(shifted)).toEqual(['zone']);
    expect(kinds({ ...base, zones: base.zones.filter((z) => z.id !== zC.id) })).toContain('zone-missing');
  });

  it('un cambio adoptado que ya no rige se informa una vez, sin repetirlo como parámetro', () => {
    const adopted = applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.5 }], registry);
    const entry = withBasis(adopted, { changes: [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.5 }] });
    const reverted = { ...adopted, params: { ...adopted.params, zones: {} } };
    const review = reviewDecision(entry, { interpretation: reverted, inputRevisionId: 'rev-1', registry });
    expect(review.reasons.map((r) => r.kind)).toEqual(['adopted']);
    expect(review.reasons[0]!.text).toBe('Sw máxima: se adoptó 0,5; ahora 0,6.');
    // Sin referencia también se controla por los cambios adoptados.
    expect(reviewDecision(decision({ changes: entry.changes }), { interpretation: reverted, registry }).status).toBe('review');
  });

  it('al abrir un archivo limpia la referencia o el antes/después inválidos sin perder la decisión', () => {
    const ok = withBasis(base, { outcome: [{ key: zC.id, name: zC.name, before: { netPay: 10 }, after: { netPay: 8 } }] });
    const bad = { ...ok, id: 'd2', basis: { ...ok.basis!, summary: { netPay: 'diez' } } };
    const badOutcome = { ...ok, id: 'd3', outcome: [{ key: 'x', name: 'X', before: 'nada', after: {} }] };
    const future = { ...ok, id: 'd4', basis: { ...ok.basis!, summary: { netPay: 5, kPay: 12 } }, outcome: [{ key: 'x', name: 'X', before: { netPay: 1, nueva: 2 }, after: {} }] };
    const warn: string[] = [];
    const out = sanitizeDecisionJournal(JSON.parse(JSON.stringify([ok, bad, badOutcome, future])), 'v7', (m) => warn.push(m))!;
    expect(warn).toEqual([]);
    expect(out.map((e) => e.id)).toEqual(['d1', 'd2', 'd3', 'd4']);
    expect(out[1]!.basis).toBeUndefined();
    expect(out[1]!.rationale).toBe('Corona.');
    expect(out[2]!.outcome).toBeUndefined();
    expect(out[3]!.basis?.summary).toEqual({ netPay: 5 });
    expect(out[3]!.outcome?.[0]!.before).toEqual({ netPay: 1 });
  });

  it('tras marcarla como revisada, compara contra la referencia nueva y no contra lo adoptado', () => {
    const adopted = applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.5 }], registry);
    const changes = [{ kind: 'param' as const, key: 'swCutoff', zoneId: zC.id, value: 0.5 }];
    const later = applyScenarioChanges(adopted, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.55 }], registry);
    const reviewed = { ...withBasis(later, { changes }), reviewedAt: '2026-12-02T10:00:00.000Z' };
    expect(reviewDecision(reviewed, { interpretation: later, inputRevisionId: 'rev-1', summary: summaryOf(later), registry }).status).toBe('current');
    const again = applyScenarioChanges(later, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.3 }], registry);
    expect(reviewDecision(reviewed, { interpretation: again, inputRevisionId: 'rev-1', registry }).reasons[0]!.kind).toBe('param');
  });

  it('sin sumario vigente no la da por vigente; con la zona borrada no inventa parámetros', () => {
    const entry = withBasis(base);
    expect(reviewDecision(entry, { interpretation: base, inputRevisionId: 'rev-1', summary: null, registry }).status).toBe('pending');
    const gone = { ...base, zones: base.zones.filter((z) => z.id !== zC.id), params: { global: {}, zones: {} } };
    const withOwn = withBasis(applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.5 }], registry));
    expect(reviewDecision(withOwn, { interpretation: gone, inputRevisionId: 'rev-1', registry }).reasons.map((r) => r.kind)).toEqual(['zone-missing']);
  });
});

describe('Asistente: decisiones a revisar y defensa por zona', () => {
  const moved = applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: zC.id, value: 0.1 }], registry);
  const journal = [withBasis(base), { ...withBasis(base, { zoneId: zD.id, zoneLabel: zD.name }), id: 'd2', title: 'Rw de D' }, decision({ id: 'd3', title: 'Antigua' })];
  const interpretation = { ...moved, decisionJournal: journal };
  const result = runOf(moved);
  const context: AssistantContext = {
    zones, result, equations: [], commands: [], well: demo.well, rawWell: demo.well, interpretation, registry, inputRevisionId: 'rev-1',
    clientResult: { ...result, context: { wellId: demo.well.id } as never, seq: 1, wellId: demo.well.id, gen: 1, roundTripMs: 0, coalesced: 0 },
  };

  it('reconoce la pregunta y lista primero las decisiones a revisar', () => {
    expect(interpretQuestion('¿Qué decisiones tengo que revisar?')).toEqual({ kind: 'journal-review' });
    expect(interpretQuestion('Decisiones desactualizadas en la zona C')).toEqual({ kind: 'journal-review', zone: 'c' });
    const answer = answerQuestion('¿Qué decisiones tengo que revisar?', context);
    expect(answer.text).toContain('Conviene revisar 1 de 3 decisiones');
    expect(answer.text).toContain('1 no tiene referencia');
    expect(answer.table?.rows.map((r) => [r.id, r.cells[1]!.text])).toEqual([['d1', 'Revisar'], ['d2', 'Vigente'], ['d3', 'Sin referencia']]);
    expect(answer.copyText).toContain('al decidir →');
    expect(answerQuestion(`¿Qué decisiones tengo que revisar en la zona ${zD.name}?`, context).text).toContain(`La decisión en la zona ${zD.name} no quedó desactualizada`);
  });

  it('arma preguntas por zona con pay, cutoffs y decisiones a revisar', () => {
    const groups = buildZoneDefense(context);
    expect(groups[0]!.zoneId).toBeNull();
    const c = groups.find((g) => g.zoneId === zC.id)!;
    expect(c.cards.map((x) => x.id)).toEqual(expect.arrayContaining([`def-zone-cutoffs-${zC.id}`, `def-review-d1`]));
    const cutoffs = c.cards.find((x) => x.id === `def-zone-cutoffs-${zC.id}`)!;
    expect(cutoffs.summary).toContain('Sw máxima 0,10 (propio)');
    expect(c.cards[0]!.severity).toBe('warn');
    const d = groups.find((g) => g.zoneId === zD.id)!;
    expect(d.cards.some((x) => x.id.startsWith('def-review'))).toBe(false);
  });

  it('una decisión de una zona borrada pasa al grupo de todo el pozo', () => {
    const gone = { ...interpretation, zones: interpretation.zones.filter((z) => z.id !== zC.id) };
    const groups = buildZoneDefense({ ...context, interpretation: gone, zones: gone.zones });
    const well = groups.find((g) => g.zoneId === null)!;
    expect(well.cards.some((c) => c.id === 'def-review-d1' && /ya no existe/.test(c.summary))).toBe(true);
  });

  it('el informe lleva las decisiones marcadas con su revisión, el antes y después, la defensa y las limitaciones', () => {
    const marked = journal.map((d) => ({ ...d, includeInReport: true, ...(d.id === 'd1' ? { outcome: [{ key: zC.id, name: zC.name, before: { netPay: 46.8 }, after: { netPay: 12.3 } }] } : {}) }));
    const interp = { ...moved, decisionJournal: marked };
    const model = { ...buildReportModel(demo.well, interp, null), defense: defenseReport({ ...context, interpretation: interp }) };
    expect(model.decisions?.find((d) => d.id === 'd1')?.review?.status).toBe('review');
    const html = reportHtml(model, [], { ...defaultReportOptions(), includeDefense: true });
    expect(html).toContain('Antes y después del cambio');
    expect(html).toContain('Conviene revisarla');
    expect(html).toContain('Preparación de la defensa');
    expect(html).toContain(`Zona ${zC.name}`);
    expect(html).toContain('se registró con otro estado');
    expect(reportHtml(model, [], defaultReportOptions())).not.toContain('Preparación de la defensa');
  });
});
