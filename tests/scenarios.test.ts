/** Escenarios temporales del Asistente (docs/decisiones/0098). */
import { describe, expect, it } from 'vitest';
import { syntheticWell } from '../src/app/demo/syntheticWell';
import { interpretQuestion } from '../src/app/assistant/intents';
import { answerQuestion, type AssistantContext } from '../src/app/assistant/model';
import { computeOnce, toEngineWell } from '../src/core/engine/engine';
import { emptyInterpretation } from '../src/core/interpretation';
import { addWell, createProject, getWellEntry, setParam } from '../src/core/state/project';
import { sanitizeDecisionJournal } from '../src/core/state/decisionJournal';
import {
  classificationChanges,
  describeScenarioImpact,
  sampleClass,
  scenarioImpact,
} from '../src/core/state/scenarioImpact';
import {
  applyScenarioChanges,
  applyScenarioRecipe,
  describeChange,
  effectiveChanges,
  scenarioZoneIds,
  upsertChange,
  type ScenarioChange,
} from '../src/core/state/scenarios';
import { sampleThickness } from '../src/core/well';
import { registry } from '../src/modules';

const demo = syntheticWell();
const zones = demo.zones;
const [zA, zB, zC] = zones;

describe('cambios de un escenario', () => {
  const base = emptyInterpretation(zones);

  it('aplica parámetros globales y por zona, y fuentes, sin mutar la interpretación vigente', () => {
    const changes: ScenarioChange[] = [
      { kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.5 },
      { kind: 'param', key: 'phiCutoff', zoneId: null, value: 0.1 },
      { kind: 'source', port: 'SW', source: { kind: 'module', moduleId: 'sw-simandoux' } },
    ];
    const next = applyScenarioChanges(base, changes, registry);
    expect(next.params.zones[zB!.id]).toEqual({ swCutoff: 0.5 });
    expect(next.params.global).toEqual({ phiCutoff: 0.1 });
    expect(next.sources.SW).toEqual({ kind: 'module', moduleId: 'sw-simandoux' });
    expect(base.params).toEqual({ global: {}, zones: {} });
    expect(base.sources).toEqual({});
  });

  it('rechaza zonas inexistentes, valores fuera de tipo y valores por zona en parámetros globales', () => {
    expect(() => applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: 'nada', value: 0.5 }], registry)).toThrow(/zona/);
    expect(() => applyScenarioChanges(base, [{ kind: 'param', key: 'swCutoff', zoneId: null, value: 'alto' }], registry)).toThrow(/no es válido/);
    const globalKey = [...registry.paramSpecs].find(([, { spec }]) => (spec.scope ?? 'global') === 'global' && spec.type === 'number')![0];
    expect(() => applyScenarioChanges(base, [{ kind: 'param', key: globalKey, zoneId: zA!.id, value: 1 }], registry)).toThrow(/no admite valor por zona/);
  });

  it('el último cambio sobre la misma clave y ámbito reemplaza al anterior', () => {
    let list: ScenarioChange[] = [];
    list = upsertChange(list, { kind: 'param', key: 'swCutoff', zoneId: zA!.id, value: 0.5 });
    list = upsertChange(list, { kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.45 });
    list = upsertChange(list, { kind: 'param', key: 'swCutoff', zoneId: zA!.id, value: 0.55 });
    expect(list).toEqual([
      { kind: 'param', key: 'swCutoff', zoneId: zA!.id, value: 0.55 },
      { kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.45 },
    ]);
    expect(scenarioZoneIds(list)).toEqual([zA!.id, zB!.id]);
    expect(scenarioZoneIds([...list, { kind: 'param', key: 'phiCutoff', zoneId: null, value: 0.1 }])).toBeNull();
  });

  it('distingue los cambios que ya coinciden con el valor efectivo vigente', () => {
    const vigente = { ...base, params: { global: { swCutoff: 0.5 }, zones: {} } };
    const list: ScenarioChange[] = [
      { kind: 'param', key: 'swCutoff', zoneId: zA!.id, value: 0.5 },
      { kind: 'param', key: 'vshCutoff', zoneId: null, value: 0.4 },
      { kind: 'param', key: 'phiCutoff', zoneId: null, value: 0.12 },
    ];
    expect(effectiveChanges(vigente, list, registry)).toEqual([list[2]]);
  });

  it('describe el valor vigente y el propuesto con coma decimal', () => {
    const text = describeChange({ kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.55 }, { interpretation: base, registry });
    expect(text).toBe(`Sw máxima (zona ${zB!.name}): 0,6 → 0,55 v/v`);
    const method = describeChange(
      { kind: 'source', port: 'SW', source: { kind: 'module', moduleId: 'sw-simandoux' } },
      { interpretation: base, registry, currentSources: { SW: { kind: 'module', moduleId: 'sw-archie' } } },
    );
    expect(method).toMatch(/^SW: .+ → .+ \(todo el pozo\)$/);
  });
});

describe('confirmación de un escenario', () => {
  const project = addWell(createProject(), demo.well, zones);
  const wellId = demo.well.id;
  const scenario = { id: 's1', name: 'Sw 0,5 en B', changes: [{ kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.5 }] as ScenarioChange[] };

  it('guarda un snapshot del estado previo y aplica los cambios en una sola receta', () => {
    const before = setParam(project, wellId, 'phiCutoff', 0.09);
    const { project: next, snapshot } = applyScenarioRecipe(before, wellId, scenario, { registry, snapshotId: 'snap-x', createdAt: '2026-12-01T10:00:00.000Z' });
    expect(snapshot).toMatchObject({ id: 'snap-x', name: 'Antes de «Sw 0,5 en B»', wellId });
    expect(snapshot.interpretation.params).toEqual(getWellEntry(before, wellId).interpretation.params);
    expect(next.snapshots.map((s) => s.id)).toEqual(['snap-x']);
    expect(getWellEntry(next, wellId).interpretation.params.zones[zB!.id]).toEqual({ swCutoff: 0.5 });
    expect(getWellEntry(next, wellId).interpretation.params.global).toEqual({ phiCutoff: 0.09 });
  });

  it('si un cambio no aplica, no guarda el snapshot ni cambia nada', () => {
    const bad = { ...scenario, changes: [{ kind: 'param', key: 'swCutoff', zoneId: 'nada', value: 0.5 }] as ScenarioChange[] };
    expect(() => applyScenarioRecipe(project, wellId, bad, { registry })).toThrow();
    expect(project.snapshots).toEqual([]);
  });
});

describe('clasificación por muestra', () => {
  it('pay, reservorio sin pay, no reservorio y sin dato', () => {
    expect(sampleClass(1, 1)).toBe('pay');
    expect(sampleClass(1, 0)).toBe('res');
    expect(sampleClass(1, NaN)).toBe('nodata');
    expect(sampleClass(0, 0)).toBe('non');
    expect(sampleClass(NaN, NaN)).toBe('nodata');
    // Como el sumario: NET_PAY = 1 sin NET_RES = 1 no es pay.
    expect(sampleClass(0, 1)).toBe('non');
  });

  it('el total solo cuenta lo que está dentro de alguna zona, como el sumario', () => {
    const depth = Float64Array.from({ length: 8 }, (_, i) => 100 + i);
    const z = [{ id: 'z1', name: 'Z1', top: 100, base: 103, color: '#000', kind: 'formation' as const }];
    const flags = (netPay: number[]) => ({ netRes: new Float64Array(8).fill(1), netPay: Float64Array.from(netPay) });
    const summary = (pay: number) => ({ key: 'zone-summary:ZONE_SUMMARY', moduleId: 'zone-summary', port: 'ZONE_SUMMARY', kind: 'table' as const, active: true, version: 1, label: '', value: { columns: [], rows: [{ zone: 'Z1', netRes: 4, netPay: pay }, { zone: 'Total', netRes: 4, netPay: pay }] } as never });
    const run = (netPay: number[], sw: number[]) => ({
      outputs: [
        summary(netPay.slice(0, 4).reduce((a, b) => a + b, 0)),
        { key: 'c:NET_RES', moduleId: 'c', port: 'NET_RES', kind: 'curve' as const, active: true, version: 1, label: '', value: flags(netPay).netRes },
        { key: 'c:NET_PAY', moduleId: 'c', port: 'NET_PAY', kind: 'curve' as const, active: true, version: 1, label: '', value: flags(netPay).netPay },
        { key: 's:SW', moduleId: 's', port: 'SW', kind: 'curve' as const, active: true, version: 1, label: '', unit: 'v/v' as const, value: Float64Array.from(sw) },
      ],
    });
    // Cambia una muestra en Z1 (102) y dos fuera de zona (105, 106).
    const impact = scenarioImpact({
      depth, zones: z, wellCurves: [],
      before: run([0, 0, 0, 0, 0, 0, 0, 0], [0.5, 0.5, 0.5, 0.5, 0.9, 0.9, 0.9, 0.9]),
      after: run([0, 0, 1, 0, 0, 1, 1, 0], [0.5, 0.5, 0.3, 0.5, 0.1, 0.1, 0.1, 0.1]),
    });
    expect(impact.runs.map((r) => r.zoneId)).toEqual(['z1', null]);
    const z1 = impact.zones.find((r) => r.key === 'z1')!;
    expect(z1.payGained).toBe(1);
    expect(z1.swZone.b).toBeCloseTo((0.5 + 0.5 + 0.3 + 0.5) / 4, 12);
    // Total: los dos metros que cambian fuera de zona no entran, y el balance cierra con Δ neto pay del sumario.
    expect(impact.total!.payGained - impact.total!.payLost).toBe(impact.total!.netPay.delta);
    expect(impact.total!.changed).toBe(1);
    expect(impact.total!.swZone.b).toBeCloseTo(z1.swZone.b!, 12);
  });

  it('agrupa tramos contiguos con el mismo cambio y los corta en los límites de zona', () => {
    const depth = Float64Array.from({ length: 10 }, (_, i) => 100 + i * 0.5);
    const z = [
      { id: 'z1', name: 'Z1', top: 100, base: 102.2, color: '#000', kind: 'formation' as const },
      { id: 'z2', name: 'Z2', top: 102.3, base: 105, color: '#000', kind: 'formation' as const },
    ];
    const netRes = [1, 1, 1, 1, 1, 1, 1, 0, 0, 0];
    const before = { netRes, netPay: [0, 0, 0, 1, 1, 0, 0, 0, 0, 0] };
    const after = { netRes: [1, 1, 1, 1, 1, 1, 1, 1, 0, 0], netPay: [0, 1, 1, 1, 0, 1, 1, 0, 0, 0] };
    const { runs, mask } = classificationChanges(depth, z, before, after);
    expect([...mask]).toEqual([0, 1, 1, 0, 1, 1, 1, 1, 0, 0]);
    expect(runs.map((r) => [r.zoneId, r.start, r.end, r.from, r.to])).toEqual([
      ['z1', 1, 3, 'res', 'pay'],
      ['z1', 4, 5, 'pay', 'res'],
      ['z2', 5, 7, 'res', 'pay'],
      ['z2', 7, 8, 'non', 'res'],
    ]);
    const h = sampleThickness(depth);
    expect(runs[0]!.thickness).toBeCloseTo(h[1]! + h[2]!, 12);
    expect(runs[0]).toMatchObject({ top: 100.5, base: 101 });
  });
});

describe('impacto contra el motor (pozo sintético)', () => {
  const w = toEngineWell(demo.well);
  const vigente = emptyInterpretation(zones);
  const before = computeOnce(registry, w, vigente);
  const impactOf = (changes: ScenarioChange[]) =>
    scenarioImpact({
      depth: demo.well.depth.values,
      zones,
      wellCurves: demo.well.curves,
      before,
      after: computeOnce(registry, w, applyScenarioChanges(vigente, changes, registry)),
    });

  it('sin cambios no hay diferencias', () => {
    const impact = scenarioImpact({ depth: demo.well.depth.values, zones, wellCurves: demo.well.curves, before, after: before });
    expect(impact.missing).toBeNull();
    expect(impact.runs).toEqual([]);
    for (const z of impact.zones) expect(z.netPay.sign === 0 || z.netPay.sign === null).toBe(true);
    expect(describeScenarioImpact(impact)).toBe('Sin cambios en el sumario ni en la clasificación.');
  });

  it('un cutoff de Sw en una zona solo reclasifica esa zona y el balance de espesores cierra con el sumario', () => {
    const impact = impactOf([{ kind: 'param', key: 'swCutoff', zoneId: zC!.id, value: 0.1 }]);
    expect(impact.missing).toBeNull();
    expect(impact.runs.length).toBeGreaterThan(0);
    expect(impact.runs.every((r) => r.zoneId === zC!.id && r.from === 'pay' && r.to === 'res')).toBe(true);
    const zoneB = impact.zones.find((z) => z.key === zC!.id)!;
    expect(zoneB.netPay.sign).toBe(-1);
    expect(zoneB.payGained - zoneB.payLost).toBeCloseTo(zoneB.netPay.delta!, 6);
    // Un cutoff no cambia la curva de Sw: la media de la zona es la misma.
    expect(zoneB.swZone.sign).toBe(0);
    for (const z of impact.zones.filter((x) => x.key !== zC!.id)) {
      expect(z.changed).toBe(0);
      expect(z.netPay.sign === 0 || z.netPay.sign === null).toBe(true);
    }
    const text = describeScenarioImpact(impact);
    expect(text).toContain(`Zona ${zC!.name}: espesor útil`);
    expect(text).toContain('dejan de ser pay');
    expect(text).toMatch(/útil → permeable sin útil/);
  });

  it('un cambio de método de Sw cambia la Sw de las zonas', () => {
    const candidates = (before.candidates.SW ?? []).filter((c) => c.kind === 'module');
    const current = before.sources.SW;
    const alternative = candidates.find((c) => c.kind === 'module' && !(current?.kind === 'module' && current.moduleId === c.moduleId));
    expect(alternative).toBeDefined();
    const impact = impactOf([{ kind: 'source', port: 'SW', source: alternative! }]);
    expect(impact.zones.some((z) => z.swZone.sign !== 0 && z.swZone.sign !== null)).toBe(true);
  });
});

describe('Asistente: escenarios desde una pregunta', () => {
  it('reconoce el cambio de método con y sin zona, sin desplazar las simulaciones de cutoffs', () => {
    expect(interpretQuestion('¿Qué pasa si uso Simandoux en la zona D?')).toEqual({ kind: 'scenario-method', query: 'simandoux', zone: 'd' });
    expect(interpretQuestion('Escenario con Indonesia')).toEqual({ kind: 'scenario-method', query: 'indonesia' });
    expect(interpretQuestion('Abrir escenarios')).toEqual({ kind: 'scenarios' });
    expect(interpretQuestion('¿Qué pasa si pongo Sw a 0,5?')).toMatchObject({ kind: 'cutoff', variable: 'sw' });
  });

  const result = computeOnce(registry, toEngineWell(demo.well), emptyInterpretation(zones));
  const context: AssistantContext = {
    zones, result, equations: [], commands: [], well: demo.well, rawWell: demo.well,
    interpretation: emptyInterpretation(zones), registry,
    clientResult: { ...result, context: { wellId: demo.well.id } as never, seq: 1, wellId: demo.well.id, gen: 1, roundTripMs: 0, coalesced: 0 },
  };

  it('arma un escenario con el método alternativo y no modifica nada', () => {
    const alt = (result.candidates.SW ?? []).find((c) => c.kind === 'module' && !(result.sources.SW?.kind === 'module' && result.sources.SW.moduleId === c.moduleId));
    const name = alt?.kind === 'module' ? registry.get(alt.moduleId)!.name : '';
    const word = name.split(/\s+/).find((t) => t.length >= 6) ?? name;
    const answer = answerQuestion(`¿Qué pasa si uso ${word}?`, context);
    const action = answer.actions.find((a) => a.kind === 'scenario');
    expect(action).toBeDefined();
    if (action?.kind === 'scenario' && action.changes.length === 1) {
      expect(action.changes[0]).toMatchObject({ kind: 'source', port: expect.any(String) });
    }
  });

  it('las simulaciones de cutoffs ofrecen compararlas como escenario', () => {
    const answer = answerQuestion(`¿Qué pasa si pongo Sw a 0,5 en la zona ${zB!.name}?`, context);
    const action = answer.actions.find((a) => a.kind === 'scenario');
    expect(action).toMatchObject({ kind: 'scenario', zoneId: zB!.id, changes: [{ kind: 'param', key: 'swCutoff', zoneId: zB!.id, value: 0.5 }] });
  });
});

describe('cambios estructurados en la bitácora', () => {
  const entry = { id: 'd1', createdAt: '2026-12-01T10:00:00.000Z', title: 'Aplicar escenario', rationale: 'Criterio.' };
  it('acepta cambios válidos y descarta entradas con cambios mal formados', () => {
    const warn: string[] = [];
    const ok = { ...entry, changes: [{ kind: 'param', key: 'swCutoff', zoneId: 'z', value: 0.5 }, { kind: 'source', port: 'SW', source: { kind: 'module', moduleId: 'sw-simandoux' } }] };
    const bad = { ...entry, id: 'd2', changes: [{ kind: 'param', key: 'swCutoff', zoneId: 'z', value: NaN }] };
    const out = sanitizeDecisionJournal([ok, bad], 'v7', (m) => warn.push(m));
    expect(out?.map((e) => e.id)).toEqual(['d1']);
    expect(warn).toHaveLength(1);
  });
});
