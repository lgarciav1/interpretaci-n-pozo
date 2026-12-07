/**
 * «¿Qué tendría que pasar?» (docs/decisiones/0104): runtime contra el pozo real del TP, sin worker (en el mismo hilo).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import csvText from '../datos/pozo_tp_perfiles.csv?raw';
import { computeOnce, toEngineWell, type EngineRunResult } from '../src/core/engine/engine';
import type { Interpretation } from '../src/core/interpretation';
import { robustnessCatalog, summaryAncestors } from '../src/core/robustness/catalog';
import { scenarioChangesOf } from '../src/core/robustness/changes';
import { conclusionHolds, defaultConclusions, targetRequest } from '../src/core/robustness/conclusions';
import { robustnessInputs } from '../src/core/robustness/inputs';
import { METRIC_INDEX, metricsFromRow, summaryRowFor, summaryTable, zoneMetrics } from '../src/core/robustness/metrics';
import { applyDimValues, INCOMPLETE_LIMIT, RobustnessSession, runRobustnessJob } from '../src/core/robustness/run';
import type { RobustnessCatalog, RobustnessJob, RobustnessSearch } from '../src/core/robustness/types';
import { applyScenarioChanges } from '../src/core/state/scenarios';
import { addWell, createProject, type Project } from '../src/core/state/project';
import { addMaskInterval, entryPreparationPlan } from '../src/core/state/preparation';
import { createInProcessClient, type ClientResult } from '../src/core/engine/client';
import type { Zone } from '../src/core/well';
import { readWellFile } from '../src/io';
import { registry } from '../src/modules';
import { flipSearch, robustnessClass, seekTarget } from '../src/petro/robustness';
import { priorFor } from '../src/petro/robustnessPriors';

const search: RobustnessSearch = { flipSearch, seekTarget, robustnessClass };

let project: Project;
let wellId: string;
let interp: Interpretation;
let full: EngineRunResult;
let zoneD: Zone;
let zoneC: Zone;
let catalogD: RobustnessCatalog;
let session: RobustnessSession;

const fullMetrics = (i: Interpretation, zone: Zone): number[] => zoneMetrics(computeOnce(registry, toEngineWell(project.wells[0]!.well), i).outputs, zone)!;

beforeAll(async () => {
  const { well, zones } = readWellFile(csvText, 'pozo_tp_perfiles.csv');
  project = addWell(createProject(), well, zones);
  const entry = project.wells[0]!;
  wellId = entry.well.id;
  interp = entry.interpretation;
  zoneD = interp.zones.find((z) => z.name === 'D')!;
  zoneC = interp.zones.find((z) => z.name === 'C')!;
  full = computeOnce(registry, toEngineWell(entry.well), interp);
  catalogD = robustnessCatalog(registry, interp, full, zoneD.id, priorFor);
  session = await RobustnessSession.open(registry, robustnessInputs(project, wellId, registry));
});

describe('catálogo', () => {
  it('la zona D incluye Archie, GR, cutoffs y Rw, y nada de módulos inactivos', () => {
    const keys = catalogD.dims.map((d) => d.key);
    for (const k of ['m', 'n', 'grClean', 'grShale', 'vshCutoff', 'phiCutoff', 'swCutoff', 'rw-manual.rwRef']) expect(keys).toContain(k);
    const active = new Set(summaryAncestors(full.nodes));
    expect(active.has('sw-archie')).toBe(true);
    for (const id of ['sw-simandoux', 'sw-indonesia', 'perm-coates', 'rw-sp']) expect(active.has(id)).toBe(false);
    // Rsh solo lo leen Simandoux/Indonesia (inactivos); los parámetros propios de módulos inactivos tampoco.
    expect(keys).not.toContain('rsh');
    expect(keys.some((k) => k.startsWith('sw-simandoux.') || k.startsWith('perm-coates.') || k.startsWith('rw-sp.'))).toBe(false);
    for (const d of catalogD.dims) expect(d.moduleIds.every((id) => active.has(id))).toBe(true);
    // Valor efectivo, σ del prior y cotas = intersección prior ∩ esquema.
    const m = catalogD.dims.find((d) => d.key === 'm')!;
    expect(m).toMatchObject({ base: 2, scope: 'zone', label: 'Exponente de cementación (m)' });
    const prior = priorFor('m', 2)!;
    expect(m.sigma).toBe(prior.sigma);
    expect(m.min).toBe(Math.max(prior.min, 1));
    expect(m.max).toBe(Math.min(prior.max, 3.5));
    // Los globales se marcan (afectan a todo el pozo).
    const tSurface = catalogD.dims.find((d) => d.key === 'temp-gradient.tSurface');
    if (tSurface) expect(tSurface.scope).toBe('global');
    expect(catalogD.excluded.some((e) => e.reason === 'not-numeric' && e.key === 'permCutoffOn')).toBe(true);
    // `a` es de Archie (activo) pero sin prior a propósito (colineal con m): se lista como excluido, no desaparece.
    expect(catalogD.excluded.find((e) => e.key === 'a')?.reason).toBe('no-prior');
  });

  it('aplica por zona en la zona y globales en el pozo', () => {
    const m = catalogD.dims.find((d) => d.key === 'm')!;
    const tSurface = { key: 'temp-gradient.tSurface', base: 20, scope: 'global' as const };
    const next = applyDimValues(interp, [m, tSurface], [2.1, 25], zoneD.id);
    expect(next.params.zones[zoneD.id]?.m).toBe(2.1);
    expect(next.params.global.m).toBeUndefined();
    expect(next.params.global['temp-gradient.tSurface']).toBe(25);
    expect(Object.keys(next.params.zones)).toEqual([...new Set([...Object.keys(interp.params.zones), zoneD.id])]);
    expect(applyDimValues(interp, [m, tSurface], [m.base, 20], zoneD.id)).toBe(interp);
  });
});

describe('evaluador', () => {
  it('en la base reproduce exactamente la fila D del Sumario del motor completo', () => {
    const ev = session.evaluator(interp, zoneD.id, catalogD.dims);
    const row = summaryRowFor(summaryTable(full.outputs)!, zoneD)!;
    expect(ev.base).toEqual(metricsFromRow(row));
    expect(ev.base[METRIC_INDEX.netPay]).toBeCloseTo(44.8, 1);
    // La fila entera (no solo las métricas) coincide con la del motor completo.
    const scoped = summaryRowFor(summaryTable(session.run(interp).outputs)!, zoneD);
    expect(scoped).toEqual(row);
  });
});

describe('entradas preparadas', () => {
  it('con una exclusión activa, la base del worker coincide con el Sumario del motor principal (canal real)', async () => {
    const entry0 = project.wells[0]!;
    const gr = entry0.well.curves.find((c) => c.role === 'GR')!;
    const masked = addMaskInterval(project, wellId, gr.id, { id: 'r', top: zoneD.top + 2, base: zoneD.top + 8 }, 'mask-gr');
    const entry = masked.wells[0]!;
    const plan = entryPreparationPlan(masked, entry, registry);
    expect(plan.artifacts.length).toBeGreaterThan(0);
    const client = createInProcessClient(registry);
    try {
      const main = await new Promise<ClientResult>((resolve, reject) => {
        const off = client.subscribe((e) => {
          if (e.type === 'result') { off(); resolve(e.result); } else if (e.type === 'error') { off(); reject(new Error(e.message)); }
        });
        client.syncWell(toEngineWell(entry.well), plan.context);
        client.run(entry.interpretation, plan.context, plan);
      });
      const mainD = zoneMetrics(main.outputs, zoneD)!;
      // La exclusión cambia el resultado (si no, el test no probaría nada).
      expect(mainD).not.toEqual(zoneMetrics(full.outputs, zoneD));
      const prepared = await RobustnessSession.open(registry, robustnessInputs(masked, wellId, registry));
      const catalog = robustnessCatalog(registry, entry.interpretation, main, zoneD.id, priorFor);
      expect(prepared.evaluator(entry.interpretation, zoneD.id, catalog.dims).base).toEqual(mainD);
      // Sin la preparación (pozo original) la base sería otra: el worker no puede saltearla.
      expect(RobustnessSession.fromWell(registry, toEngineWell(entry.well)).evaluator(entry.interpretation, zoneD.id, catalog.dims).base).not.toEqual(mainD);
    } finally {
      client.dispose();
    }
  });
});

describe('conclusiones', () => {
  it('por defecto: D con pay tiene piso, techo y Sw; C sin pay tiene «no tiene pay»', () => {
    const d = defaultConclusions(zoneD, zoneMetrics(full.outputs, zoneD)!);
    expect(d.map((c) => c.kind)).toEqual(['pay-floor', 'pay-ceiling', 'sw-pay-below']);
    const c = defaultConclusions(zoneC, [0.5, 0.4, 0.2, 0.1, 3, 5, 10]);
    expect(c.map((x) => x.kind)).toEqual(['no-pay', 'sw-pay-below']);
    for (const x of d) expect(conclusionHolds(x, zoneMetrics(full.outputs, zoneD)!)).toBe(true);
  });

  it('dar vuelta las conclusiones de D: el resultado aplicado al motor completo las da vuelta', () => {
    const base = zoneMetrics(full.outputs, zoneD)!;
    const conclusions = defaultConclusions(zoneD, base);
    const job: RobustnessJob = { id: 'd', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions } };
    const times: string[] = [];
    const res = runRobustnessJob(session, interp, job, search);
    expect(res.status).toBe('done');
    expect(res.outcomes).toHaveLength(conclusions.length);
    for (const o of res.outcomes) {
      times.push(`${o.conclusion!.kind}: ${o.result.status} r=${o.result.radius.toFixed(2)}σ, ${o.result.evaluations} evals, ${o.ms.toFixed(0)} ms`);
      if (o.result.status !== 'flipped') continue;
      expect(o.robustness).toBe(robustnessClass(o.result.radius));
      expect(o.moves.length).toBeGreaterThan(0);
      for (const mv of o.moves) expect(mv.zoneId).toBe(mv.scope === 'zone' ? zoneD.id : null);
      // Verificación cruzada: los cambios como escenario sobre la interpretación real, en el motor completo.
      const applied = applyScenarioChanges(interp, scenarioChangesOf(o.moves), registry);
      const after = fullMetrics(applied, zoneD);
      expect(conclusionHolds(o.conclusion!, after)).toBe(false);
      expect(after).toEqual(o.result.metrics);
    }
    expect(res.outcomes.some((o) => o.result.status === 'flipped')).toBe(true);
    console.log(`[robustez TP, zona D] criba ${res.activeKeys.length}/${catalogD.dims.length} activos; ${res.runs} corridas del motor en ${res.ms.toFixed(0)} ms\n  ${times.join('\n  ')}`);
  }, 120_000);

  it('la zona C (2,1 m de pay): su conclusión de piso se da vuelta y se verifica en el motor completo', () => {
    const base = zoneMetrics(full.outputs, zoneC)!;
    const catalogC = robustnessCatalog(registry, interp, full, zoneC.id, priorFor);
    const conclusions = defaultConclusions(zoneC, base).filter((c) => c.kind === 'pay-floor' || c.kind === 'no-pay');
    expect(conclusions).toHaveLength(1);
    const res = runRobustnessJob(session, interp, { id: 'c', zoneId: zoneC.id, dims: catalogC.dims, task: { kind: 'conclusions', conclusions } }, search);
    const o = res.outcomes[0]!;
    console.log(`[robustez TP, zona C] ${o.conclusion!.kind}: ${o.result.status} r=${o.result.radius.toFixed(2)}σ, ${o.result.evaluations} evals, ${o.ms.toFixed(0)} ms`);
    if (o.result.status === 'flipped') {
      const after = fullMetrics(applyScenarioChanges(interp, scenarioChangesOf(o.moves), registry), zoneC);
      expect(conclusionHolds(o.conclusion!, after)).toBe(false);
    }
  }, 120_000);
});

describe('objetivo', () => {
  it('«quiero 30 m de pay en D»: encuentra un punto que lo alcanza y el motor completo lo confirma', () => {
    const base = zoneMetrics(full.outputs, zoneD)!;
    const request = targetRequest(zoneD, 'netPay', 30, base);
    const res = runRobustnessJob(session, interp, { id: 't', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'target', request } }, search);
    const o = res.outcomes[0]!;
    console.log(`[robustez TP, objetivo] pay D 30 m: ${o.result.status} r=${o.result.radius.toFixed(2)}σ, ${o.result.evaluations} evals, ${o.ms.toFixed(0)} ms`);
    expect(o.result.status).toBe('flipped');
    expect(o.robustness).toBeNull();
    const after = fullMetrics(applyScenarioChanges(interp, scenarioChangesOf(o.moves), registry), zoneD);
    expect(after[METRIC_INDEX.netPay]).toBeLessThanOrEqual(30);
    expect(() => targetRequest(zoneD, 'swPay', 1.5, base)).toThrow();
  }, 120_000);
});

describe('cancelación', () => {
  it('shouldStop corta la búsqueda en curso y el trabajo termina como cancelado', () => {
    const base = zoneMetrics(full.outputs, zoneD)!;
    const conclusions = defaultConclusions(zoneD, base);
    let calls = 0;
    const res = runRobustnessJob(session, interp, { id: 'x', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions }, options: { screen: false } }, search, {
      shouldStop: () => ++calls > 40,
    });
    expect(res.status).toBe('cancelled');
    expect(res.outcomes.length).toBeLessThan(conclusions.length);
  });

  it('un catálogo de otra interpretación se rechaza (las bases no coinciden)', () => {
    const other = applyScenarioChanges(interp, [{ kind: 'param', key: 'm', zoneId: zoneD.id, value: 2.2 }], registry);
    const job: RobustnessJob = { id: 'y', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions: [] } };
    expect(() => runRobustnessJob(session, other, job, search)).toThrow(/catálogo/);
  });
});

describe('fallas del motor', () => {
  const freshSession = () => RobustnessSession.fromWell(registry, toEngineWell(project.wells[0]!.well));
  const payFloor = () => defaultConclusions(zoneD, zoneMetrics(full.outputs, zoneD)!).filter((c) => c.kind === 'pay-floor');

  it('si el motor no da el Sumario en la base, el trabajo falla explícitamente (nunca «robusta»)', () => {
    const s = freshSession();
    const run = s.run.bind(s);
    vi.spyOn(s, 'run').mockImplementation((i) => ({ ...run(i), outputs: [] }));
    const job: RobustnessJob = { id: 'f', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions: payFloor() } };
    expect(() => runRobustnessJob(s, interp, job, search)).toThrow(/no pudo calcular el Sumario/);
  });

  it('si la base no coincide con la que vio la interfaz, el trabajo falla', () => {
    const [c] = payFloor();
    const job: RobustnessJob = { id: 'g', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions: [{ ...c!, baseValue: c!.baseValue + 1 }] } };
    expect(() => runRobustnessJob(session, interp, job, search)).toThrow(/no coincide con el Sumario/);
  });

  it('con muchas evaluaciones fallidas no se declara «robusta» y se avisa', () => {
    const s = freshSession();
    const run = s.run.bind(s);
    // Falla toda combinación que toque m en la zona D.
    vi.spyOn(s, 'run').mockImplementation((i) => {
      if (i.params.zones[zoneD.id]?.m !== undefined) throw new Error('falla simulada');
      return run(i);
    });
    const m = catalogD.dims.find((d) => d.key === 'm')!;
    // Buscador de prueba: recorre m y declara «robust» (lo que haría una búsqueda que solo ve NaN).
    const blind: RobustnessSearch = {
      ...search,
      flipSearch: (evaluate, dims) => {
        for (let k = 1; k <= 20; k++) evaluate([dims[0]!.base + 0.1 * k * dims[0]!.sigma]);
        return { status: 'robust', radius: Infinity, x: [0], values: [dims[0]!.base], metrics: null, contributions: [], evaluations: 20 };
      },
    };
    const res = runRobustnessJob(s, interp, { id: 'h', zoneId: zoneD.id, dims: [m], task: { kind: 'conclusions', conclusions: payFloor() }, options: { screen: false } }, blind);
    const o = res.outcomes[0]!;
    expect(o.incompleteEvaluations).toBe(20);
    expect(o.incomplete).toBe(true);
    expect(o.robustness).toBeNull();
    expect(o.warning).toMatch(/margen puede ser menor/);
  });

  it('una sola falla dentro del margen informado deja el margen sin comprobar (aunque sea menos del 5 %)', () => {
    const s = freshSession();
    const run = s.run.bind(s);
    const m = catalogD.dims.find((d) => d.key === 'm')!;
    const failAt = m.base + 0.5 * m.sigma;
    vi.spyOn(s, 'run').mockImplementation((i) => {
      if (i.params.zones[zoneD.id]?.m === failAt) throw new Error('falla simulada');
      return run(i);
    });
    // Buscador de prueba: 100 evaluaciones lejos, una sola a 0,5 σ que falla, y «vuelta» declarada a 1,5 σ.
    const fake = (radius: number): RobustnessSearch => ({
      ...search,
      flipSearch: (evaluate, dims) => {
        evaluate([failAt]);
        for (let k = 0; k < 99; k++) evaluate([dims[0]!.base - (2 + 0.01 * k) * dims[0]!.sigma]);
        return { status: 'flipped', radius, x: [radius], values: [dims[0]!.base + radius * dims[0]!.sigma], metrics: null, contributions: [], evaluations: 100 };
      },
    });
    const job: RobustnessJob = { id: 'near', zoneId: zoneD.id, dims: [m], task: { kind: 'conclusions', conclusions: payFloor() }, options: { screen: false } };
    const inside = runRobustnessJob(s, interp, job, fake(1.5)).outcomes[0]!;
    expect(inside.incompleteEvaluations).toBe(1);
    expect(inside.incomplete).toBe(true);
    expect(inside.robustness).toBeNull();
    expect(inside.warning).toMatch(/A 0,5 σ el motor no dio dato/);
    // Si la falla queda fuera del margen (vuelta a 0,4 σ), el resultado se sostiene.
    const outside = runRobustnessJob(s, interp, { ...job, id: 'far' }, fake(0.4)).outcomes[0]!;
    expect(outside.incomplete).toBeUndefined();
    expect(outside.robustness).toBe('fragile');
  });

  it('un punto con grClean ≥ grShale no es una interpretación posible: el buscador ve las métricas base', () => {
    const gc = catalogD.dims.find((d) => d.key === 'grClean')!;
    const gs = catalogD.dims.find((d) => d.key === 'grShale')!;
    const seen: number[][] = [];
    const probe: RobustnessSearch = {
      ...search,
      flipSearch: (evaluate, dims) => {
        seen.push(evaluate([gs.base + 1, gs.base])); // cruzadas
        seen.push(evaluate([dims[0]!.base + dims[0]!.sigma, dims[1]!.base])); // válida
        return { status: 'robust', radius: Infinity, x: [0, 0], values: [dims[0]!.base, dims[1]!.base], metrics: null, contributions: [], evaluations: 2 };
      },
    };
    const res = runRobustnessJob(session, interp, { id: 'ord', zoneId: zoneD.id, dims: [gc, gs], task: { kind: 'conclusions', conclusions: payFloor() }, options: { screen: false } }, probe);
    expect(seen[0]).toEqual(res.base);
    expect(seen[1]).not.toEqual(res.base);
    expect(res.outcomes[0]!.incompleteEvaluations).toBe(0);
  });

  it('con una región que falla, el buscador real cuenta las fallas y lo que encuentra sigue siendo una vuelta real', () => {
    const s = freshSession();
    const run = s.run.bind(s);
    vi.spyOn(s, 'run').mockImplementation((i) => {
      const z = i.params.zones[zoneD.id];
      if ((z?.m !== undefined && (z.m as number) > 2) || (z?.n !== undefined && (z.n as number) > 2)) throw new Error('falla simulada');
      return run(i);
    });
    const res = runRobustnessJob(s, interp, { id: 'r', zoneId: zoneD.id, dims: catalogD.dims, task: { kind: 'conclusions', conclusions: payFloor() } }, search);
    const o = res.outcomes[0]!;
    expect(o.incompleteEvaluations).toBeGreaterThan(0);
    const ratio = o.incompleteEvaluations! / o.result.evaluations;
    if (ratio > INCOMPLETE_LIMIT) expect(o.incomplete).toBe(true);
    if (o.incomplete) expect(o.robustness === null || o.robustness === 'fragile').toBe(true);
    if (o.result.status === 'flipped') {
      const after = fullMetrics(applyScenarioChanges(interp, scenarioChangesOf(o.moves), registry), zoneD);
      expect(conclusionHolds(o.conclusion!, after)).toBe(false);
    }
    console.log(`[robustez TP, región que falla] ${o.result.status} r=${o.result.radius.toFixed(2)}σ, incompletas ${o.incompleteEvaluations}/${o.result.evaluations}, clase ${o.robustness}`);
  }, 120_000);
});

describe('catálogo: parámetros que no llegan a las métricas', () => {
  it('un módulo que solo alimenta la k del Sumario queda excluido con motivo no-metric', () => {
    // Nodo sintético: un módulo de k que solo entra al Sumario por la entrada opcional `k`.
    const nodes = full.nodes.map((n) =>
      n.moduleId === 'zone-summary' ? { ...n, inputs: { ...n.inputs, k: { kind: 'module' as const, moduleId: 'perm-coates' } } } : n,
    );
    const coates = { moduleId: 'perm-coates', reason: 'chain' as const, status: 'ok' as const, computed: true, ms: 0, inputs: {}, params: { global: {}, byZone: {} } };
    const cat = robustnessCatalog(registry, interp, { nodes: [...nodes, coates] }, zoneD.id, priorFor);
    const coatesKeys = Object.entries(registry.get('perm-coates')!.params).map(([k, spec]) => (spec.shared ? k : `perm-coates.${k}`));
    expect(coatesKeys.length).toBeGreaterThan(0);
    for (const k of coatesKeys) expect(cat.excluded.find((e) => e.key === k)?.reason).toBe('no-metric');
    expect(cat.dims.some((d) => coatesKeys.includes(d.key))).toBe(false);
    // Los de la cadena real siguen entrando.
    expect(cat.dims.map((d) => d.key)).toContain('m');
  });
});
