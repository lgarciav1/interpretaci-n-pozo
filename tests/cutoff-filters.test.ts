import { describe, expect, it } from 'vitest';
import csvText from '../datos/pozo_tp_perfiles.csv?raw';
import { depthAnswer } from '../src/app/assistant/resolvers/depthAndFilter';
import type { AssistantContext } from '../src/app/assistant/types';
import {
  MAX_CUTOFF_FILTERS,
  sanitizeCutoffFilters,
  type CutoffFilterRule,
} from '../src/core/cutoffFilters';
import type { ClientResult } from '../src/core/engine/client';
import { engineContext } from '../src/core/engine/context';
import { interpretationRegistry } from '../src/core/engine/cutoffFilters';
import { Engine, activeOutput, toEngineWell } from '../src/core/engine/engine';
import { traceSample } from '../src/core/engine/provenance';
import { withCurveFormula } from '../src/core/engine/validateFormula';
import { formulaModuleId } from '../src/core/formulas';
import { emptyInterpretation, type Interpretation } from '../src/core/interpretation';
import type { ReadonlyTableValue } from '../src/core/module';
import { paramStorageKey } from '../src/core/params';
import { enableProjectInputRevisions } from '../src/core/state/inputRevisions';
import {
  addWell,
  applyZoneEdit,
  createProject,
  setCutoffFilters,
  setParam,
  setZones,
} from '../src/core/state/project';
import { deserializeProject, serializeProject } from '../src/core/state/serialize';
import { setToolOn } from '../src/core/state/toolString';
import { createWell, sampleThickness, type Curve, type Well, type Zone } from '../src/core/well';
import { readWellFile } from '../src/io';
import { registry } from '../src/modules';
import cutoffsModule from '../src/modules/cutoffs';
import {
  buildCutoffSurfaceView,
  evaluateCutoffScenario,
} from '../src/modules/cutoff-sensitivity/surfaceModel';
import {
  evalExtraStageAt,
  netFlagsInto,
  netReservoirFlagExtra,
  type Cutoffs,
  type ExtraCutoffRule,
} from '../src/petro/cutoffs';
import {
  cutoffSurface2D,
  cutoffSweep,
  evalCutoffPairPoint,
  type SurfacePairId,
  type SweepGrid,
  type SweepVariable,
} from '../src/petro/sensitivity';

function curve(id: string, role: string | null, values: number[], unit: string): Curve {
  return {
    id,
    mnemonic: id,
    role,
    unit,
    data: Float64Array.from(values),
    origin: { kind: 'measured' },
  };
}

function makeTestWell(extraCurves: Curve[] = []): { well: Well; zones: Zone[] } {
  const depth = Float64Array.from([1000, 1001, 1002, 1003, 1004, 1005]);
  const well = createWell({
    id: 'w-cf',
    name: 'Pozo Filtros',
    depth,
    curves: [
      curve('VSH_C', 'VSH', [0.1, 0.2, 0.2, 0.2, 0.5, 0.1], 'v/v'),
      curve('PHIE_C', 'PHIE', [0.22, 0.22, 0.22, 0.05, 0.25, 0.22], 'v/v'),
      curve('SW_C', 'SW', [0.3, 0.3, 0.8, 0.3, 0.3, NaN], 'v/v'),
      curve('GR_C', 'GR', [30, 40, 45, 50, 90, 35], 'gAPI'),
      ...extraCurves,
    ],
  });
  const zones: Zone[] = [
    { id: 'z1', name: 'Arena Superior', top: 1000, base: 1002.5, color: '#e6b800', kind: 'reservoir' },
    { id: 'z2', name: 'Arena Inferior', top: 1002.5, base: 1005, color: '#3b82f6', kind: 'reservoir' },
  ];
  return { well, zones };
}

function toClientResult(well: Well, interp: Interpretation, run: ReturnType<Engine['run']>): ClientResult {
  return {
    ...run,
    context: engineContext(toEngineWell(well), interp),
    wellId: well.id,
    seq: 1,
    gen: 1,
    roundTripMs: 0,
    coalesced: 0,
  };
}

function bruteForceExtra(
  vsh: Float64Array,
  phi: Float64Array,
  sw: Float64Array,
  thickness: Float64Array,
  cutoffs: Cutoffs,
  extraRules: readonly ExtraCutoffRule[],
  ranges: readonly { start: number; end: number }[],
) {
  const n = vsh.length;
  const outRes = new Float64Array(n);
  const outPay = new Float64Array(n);
  netFlagsInto(vsh, phi, sw, outRes, outPay, cutoffs, 0, n, { extraRules });

  let netRes = 0;
  let netPay = 0;
  let hphiShPay = 0;
  let noDataPay = 0;
  let resN = 0;
  let knownN = 0;

  for (const r of ranges) {
    for (let i = r.start; i < r.end; i++) {
      const h = thickness[i]!;
      if (!(h > 0) || !Number.isFinite(h)) continue;
      if (outRes[i] === 1) {
        netRes += h;
        resN++;
        const p = outPay[i]!;
        if (Number.isNaN(p)) {
          noDataPay += h;
        } else {
          knownN++;
          if (p === 1) {
            netPay += h;
            hphiShPay += h * phi[i]! * (1 - sw[i]!);
          }
        }
      }
    }
  }
  const unknown = resN > 0 && knownN === 0;
  return {
    netRes,
    netPay: unknown ? NaN : netPay,
    hphiShPay: unknown ? NaN : hphiShPay,
    noDataPay,
  };
}

function expectCloseOrNaN(actual: number, expected: number, label = '') {
  if (Number.isNaN(expected)) expect(actual, label).toBeNaN();
  else expect(actual, label).toBeCloseTo(expected, 10);
}

describe('filtros adicionales en cutoffs', () => {
  it('aplica lógica trivaluada de descarte seguro e invariante pay ⊆ res ⊆ sand', () => {
    const vsh = Float64Array.from([0.1, 0.1, 0.6, 0.1, 0.1, 0.1, NaN]);
    const phi = Float64Array.from([0.2, 0.2, 0.2, 0.04, 0.2, 0.2, 0.2]);
    const sw = Float64Array.from([0.3, 0.3, 0.3, 0.3, 0.3, 0.8, 0.3]);
    const rhob = Float64Array.from([2.4, NaN, NaN, NaN, 2.4, 2.4, 1.8]);
    const payMask = Float64Array.from([1, 1, 1, 1, NaN, 0, 1]);

    const extraRules: ExtraCutoffRule[] = [
      { data: rhob, op: 'ge', value: 2.0, stage: 'res' },
      { data: undefined, op: 'eq', value: 1, stage: 'sand' },
      { data: payMask, op: 'eq', value: 1, stage: 'pay' },
    ];
    // Con regla faltante en etapa 'sand':
    // - muestra 2 (Vsh 0.6 > 0.4): descarte seguro -> sand=0, res=0, pay=0
    // - muestra 0..1, 4..5 (Vsh <= 0.4): sand=NaN -> si phi < 0.08 (muestra 3) res=0, pay=0; sino res=NaN, pay=NaN
    const outSand = new Float64Array(vsh.length);
    const outRes = new Float64Array(vsh.length);
    const outPay = new Float64Array(vsh.length);
    const cut: Cutoffs = { vshMax: 0.4, phiMin: 0.08, swMax: 0.6 };

    netFlagsInto(vsh, phi, sw, outRes, outPay, cut, 0, vsh.length, { outSand, extraRules });
    expect(outSand[2]).toBe(0);
    expect(outRes[2]).toBe(0);
    expect(outPay[2]).toBe(0);
    expect(outRes[3]).toBe(0);
    expect(outPay[3]).toBe(0);
    expect(outRes[0]).toBeNaN();
    expect(outPay[0]).toBeNaN();
    expect(evalExtraStageAt(extraRules, 'res', 0)).toBe(1);
    expect(evalExtraStageAt(extraRules, 'res', 1)).toBeNaN();

    // Quitando la regla faltante de sand: probar etapas sand/res/pay completas
    const activeExtra: ExtraCutoffRule[] = [
      { data: rhob, op: 'ge', value: 2.0, stage: 'res' },
      { data: payMask, op: 'eq', value: 1, stage: 'pay' },
    ];
    netFlagsInto(vsh, phi, sw, outRes, outPay, cut, 0, vsh.length, { outSand, extraRules: activeExtra });
    // Muestra 0: pasa todo -> 1/1/1
    expect([outSand[0], outRes[0], outPay[0]]).toEqual([1, 1, 1]);
    // Muestra 1: rhob NaN -> sand=1, res=NaN, pay=NaN
    expect(outSand[1]).toBe(1);
    expect(outRes[1]).toBeNaN();
    expect(outPay[1]).toBeNaN();
    // Muestra 4: res=1, Sw pasa (0.3), pero payMask=NaN -> pay=NaN
    expect([outSand[4], outRes[4]]).toEqual([1, 1]);
    expect(outPay[4]).toBeNaN();
    // Muestra 5: Sw=0.8 > 0.6 y payMask=0 -> descarte seguro en pay -> 0
    expect([outSand[5], outRes[5], outPay[5]]).toEqual([1, 1, 0]);
    // Muestra 6: Vsh=NaN pero rhob=1.8 < 2.0 -> res=0 (descarte seguro), pay=0; netReservoirFlagExtra coincide
    expect(outRes[6]).toBe(0);
    expect(outPay[6]).toBe(0);
    for (let i = 0; i < vsh.length; i++) {
      const rFlag = netReservoirFlagExtra(vsh[i]!, phi[i]!, NaN, cut, activeExtra, i);
      if (Number.isNaN(outRes[i])) expect(rFlag).toBeNaN();
      else expect(rFlag).toBe(outRes[i]);
      if (outPay[i] === 1) expect(outRes[i]).toBe(1);
      if (outRes[i] === 1) expect(outSand[i]).toBe(1);
    }
  });

  it('integra curvas medidas (con conversión canónica), fórmulas, zonas, faltantes/sarta, ciclos y caché incremental en el motor', () => {
    // 1. Conversión canónica: RHOB en kg/m3 ([2400, 1900, ...]) filtrada por >= 2.2 g/cm3
    const rhobKg = curve('RHOB_KG', 'RHOB', [2400, 1900, 2400, 2400, 2400, 2400], 'kg/m3');
    const cali = curve('CALI_RAW', 'CALI', [8.5, 8.5, 8.5, 8.5, 8.5, 14.0], 'in');
    const { well, zones } = makeTestWell([rhobKg, cali]);

    let interp = emptyInterpretation(zones);
    // Fijamos una fórmula que pasa si VSH <= 0.15
    interp = withCurveFormula(registry, well.curves, interp, {
      mnemonic: 'F_MASK',
      expression: 'IF(@VSH <= 0.15, 1, 0)',
      unit: 'unitless',
    });
    const rules: CutoffFilterRule[] = [
      { id: 'cf-rhob', curve: 'm:RHOB_KG', op: 'ge', value: 2.2, enabled: true, stage: 'res' },
      // En z1 exige además F_MASK = 1 (solo muestra 0 con VSH=0.10 pasa, excluye muestra 2 incluso si Sw baja)
      { id: 'cf-z1', curve: 'r:F_MASK', op: 'eq', value: 1, enabled: true, stage: 'pay', zoneId: 'z1' },
    ];
    interp = { ...interp, cutoffFilters: rules };

    const engine = new Engine(registry);
    engine.setWell(toEngineWell(well));
    const run1 = engine.run(interp);
    const netRes1 = activeOutput(run1.outputs, 'NET_RES')!.value as Float64Array;
    const netPay1 = activeOutput(run1.outputs, 'NET_PAY')!.value as Float64Array;
    // Muestra 0 (1000m, z1): rhob=2.4 >= 2.2, F_MASK=1 -> res=1, pay=1
    expect(netRes1[0]).toBe(1);
    expect(netPay1[0]).toBe(1);
    // Muestra 1 (1001m, z1): rhob=1.9 < 2.2 -> res=0, pay=0
    expect(netRes1[1]).toBe(0);
    expect(netPay1[1]).toBe(0);

    // 2. Caché incremental: al cambiar el umbral del filtro, cutoffs y cutoff-sensitivity se recalculan pero F_MASK/aguas arriba se reúsan
    const updatedRules: CutoffFilterRule[] = [
      { id: 'cf-rhob', curve: 'm:RHOB_KG', op: 'ge', value: 1.8, enabled: true, stage: 'res' },
      rules[1]!,
    ];
    const run2 = engine.run({ ...interp, cutoffFilters: updatedRules });
    expect(run2.stats.recomputed).toContain('cutoffs');
    expect(run2.stats.recomputed).toContain('cutoff-sensitivity');
    expect(run2.stats.reused).toContain(formulaModuleId('F_MASK'));
    const netRes2 = activeOutput(run2.outputs, 'NET_RES')!.value as Float64Array;
    // Ahora muestra 1 (Vsh=0.2, Phi=0.22, rhob=1.9 >= 1.8) es reservorio=1, pero F_MASK=0 -> pay=0!
    expect(netRes2[1]).toBe(1);
    expect((activeOutput(run2.outputs, 'NET_PAY')!.value as Float64Array)[1]).toBe(0);

    // 3. Curva oculta por la sarta (toolString): CALI apagada -> aviso + NaN donde otros cortes no descartan
    const caliTool = registry.tools.ownerOf(cali)!;
    let project = addWell(createProject('Sarta'), well, zones);
    project = setCutoffFilters(project, well.id, [
      { id: 'cf-cali', curve: 'm:CALI_RAW', op: 'le', value: 12, enabled: true, stage: 'res' },
    ]);
    project = setToolOn(project, well.id, caliTool.id, false);
    const hiddenRun = engine.run(project.wells[0]!.interpretation);
    expect(hiddenRun.diagnostics.some((d) => d.moduleId === 'cutoffs' && d.message.includes('CALI_RAW'))).toBe(true);
    const hiddenRes = activeOutput(hiddenRun.outputs, 'NET_RES')!.value as Float64Array;
    // Muestra 0 pasa Vsh/Phi pero falta CALI -> NaN; muestra 4 falla Vsh (0.5) -> descarte seguro 0
    expect(hiddenRes[0]).toBeNaN();
    expect(hiddenRes[4]).toBe(0);

    // 4. Detección de ciclos: fórmula que lee @NET_PAY usada como filtro de cutoffs -> ciclo limpio sin throw
    let cyclicInterp = withCurveFormula(registry, well.curves, emptyInterpretation(zones), {
      mnemonic: 'LOOP_FILTER',
      expression: 'IF(@NET_PAY > 0, 1, 0)',
      unit: 'unitless',
    });
    cyclicInterp = {
      ...cyclicInterp,
      cutoffFilters: [{ id: 'cf-loop', curve: 'r:LOOP_FILTER', op: 'eq', value: 1, enabled: true, stage: 'res' }],
    };
    const cyclicRun = engine.run(cyclicInterp);
    expect(cyclicRun.diagnostics.some((d) => d.code === 'cycle')).toBe(true);
  });

  it('mantiene coherencia exacta entre cutoffs, zone-summary, sensibilidad 1D y superficie 2D (incluido payEx = NaN con Sw finita)', () => {
    const vsh = Float64Array.from([0.1, 0.25, 0.35, 0.15, 0.5, 0.2]);
    const phi = Float64Array.from([0.24, 0.14, 0.1, 0.18, 0.22, 0.05]);
    const sw = Float64Array.from([0.25, 0.45, 0.75, 0.35, 0.2, 0.2]);
    const maskRes = Float64Array.from([1, 1, 1, 0, 1, 1]);
    // Muestra 1 y 2 tienen Sw finita (0.45 y 0.75) y payEx = NaN -> en barrido Sw <= t:
    // t < Sw -> NET_PAY=0 (conocida); t >= Sw -> NET_PAY=NaN (va a noDataPay)
    const maskPay = Float64Array.from([1, NaN, NaN, 1, 1, 1]);
    const depth = Float64Array.from([1000, 1001, 1002, 1003, 1004, 1005]);
    const thickness = sampleThickness(depth);
    const cut: Cutoffs = { vshMax: 0.4, phiMin: 0.08, swMax: 0.6 };
    const extraRules: ExtraCutoffRule[] = [
      { data: maskRes, op: 'eq', value: 1, stage: 'res' },
      { data: maskPay, op: 'eq', value: 1, stage: 'pay' },
    ];
    const ranges = [{ start: 0, end: vsh.length }];

    // 1D sweep para las tres variables (especialmente 'sw')
    for (const variable of ['vsh', 'phi', 'sw'] as SweepVariable[]) {
      const grid: SweepGrid = variable === 'phi' ? { min: 0, max: 0.4, steps: 9 } : { min: 0, max: 1, steps: 11 };
      const sweep = cutoffSweep(vsh, phi, sw, thickness, cut, variable, grid, ranges, undefined, extraRules);
      for (let j = 0; j < sweep.thresholds.length; j++) {
        const th = sweep.thresholds[j]!;
        const cAt = {
          ...cut,
          ...(variable === 'vsh' ? { vshMax: th } : variable === 'phi' ? { phiMin: th } : { swMax: th }),
        };
        const ref = bruteForceExtra(vsh, phi, sw, thickness, cAt, extraRules, ranges);
        expectCloseOrNaN(sweep.netRes[j]!, ref.netRes, `1D ${variable}@${th} netRes`);
        expectCloseOrNaN(sweep.netPay[j]!, ref.netPay, `1D ${variable}@${th} netPay`);
        expectCloseOrNaN(sweep.hphiShPay[j]!, ref.hphiShPay, `1D ${variable}@${th} hphiShPay`);
        expectCloseOrNaN(sweep.noDataPay[j]!, ref.noDataPay, `1D ${variable}@${th} noDataPay`);
      }
    }

    // 2D surface para todos los pares (phi-sw, vsh-phi, vsh-sw) vs fuerza bruta celda por celda
    for (const pairId of ['phi-sw', 'vsh-phi', 'vsh-sw'] as SurfacePairId[]) {
      const xGrid: SweepGrid = pairId.startsWith('phi') ? { min: 0, max: 0.4, steps: 9 } : { min: 0, max: 1, steps: 9 };
      const yGrid: SweepGrid = pairId.endsWith('phi') ? { min: 0, max: 0.4, steps: 9 } : { min: 0, max: 1, steps: 9 };
      const surf = cutoffSurface2D(vsh, phi, sw, thickness, cut, pairId, xGrid, yGrid, ranges, undefined, extraRules);
      const [xVar, yVar] = pairId.split('-') as [SweepVariable, SweepVariable];
      for (let jy = 0; jy < surf.ny; jy++) {
        for (let ix = 0; ix < surf.nx; ix++) {
          const xVal = surf.xThresholds[ix]!;
          const yVal = surf.yThresholds[jy]!;
          const cAt = {
            ...cut,
            [xVar === 'vsh' ? 'vshMax' : xVar === 'phi' ? 'phiMin' : 'swMax']: xVal,
            [yVar === 'vsh' ? 'vshMax' : yVar === 'phi' ? 'phiMin' : 'swMax']: yVal,
          };
          const ref = bruteForceExtra(vsh, phi, sw, thickness, cAt, extraRules, ranges);
          const pt = evalCutoffPairPoint(vsh, phi, sw, thickness, cut, pairId, xVal, yVal, ranges, undefined, extraRules);
          const k = jy * surf.nx + ix;
          expectCloseOrNaN(surf.netRes[k]!, ref.netRes, `2D ${pairId}[${ix},${jy}] netRes`);
          expectCloseOrNaN(surf.netPay[k]!, ref.netPay, `2D ${pairId}[${ix},${jy}] netPay`);
          expectCloseOrNaN(surf.hphiShPay[k]!, ref.hphiShPay, `2D ${pairId}[${ix},${jy}] hphiShPay`);
          expectCloseOrNaN(surf.noDataPay[k]!, ref.noDataPay, `2D ${pairId}[${ix},${jy}] noDataPay`);
          expectCloseOrNaN(pt.netPay, ref.netPay, `point ${pairId}[${ix},${jy}] netPay`);
          expectCloseOrNaN(pt.noDataPay, ref.noDataPay, `point ${pairId}[${ix},${jy}] noDataPay`);
        }
      }
    }

    // Coherencia end-to-end en Pozo TP: ZONE_SUMMARY == CUTOFF_SWEEP(current) == buildCutoffSurfaceView == evaluateCutoffScenario
    const { well: tp, zones } = readWellFile(csvText, 'pozo_tp_perfiles.csv');
    let interp = emptyInterpretation(zones);
    const phiKey = paramStorageKey('cutoffs', 'phiCutoff', cutoffsModule.params.phiCutoff);
    interp = {
      ...setParam(addWell(createProject('TP'), tp, zones), tp.id, phiKey, 0.08).wells[0]!.interpretation,
      cutoffFilters: [
        { id: 'tp-rhob', curve: 'r:RHOB', op: 'ge', value: 2.2, enabled: true, stage: 'res' },
        ...(zones[0] ? [{ id: 'tp-wash', curve: 'r:IND_WASHOUT', op: 'eq' as const, value: 0, enabled: true, stage: 'pay' as const, zoneId: zones[0].id }] : []),
      ],
    };
    const eng = new Engine(registry);
    eng.setWell(toEngineWell(tp));
    const run = eng.run(interp);
    const clientRes = toClientResult(tp, interp, run);
    const summaryRows = (activeOutput(run.outputs, 'ZONE_SUMMARY')!.value as ReadonlyTableValue).rows;
    const sweepRows = (activeOutput(run.outputs, 'CUTOFF_SWEEP')!.value as ReadonlyTableValue).rows;
    const viewTotal = buildCutoffSurfaceView({
      well: tp,
      interpretation: interp,
      result: clientRes,
      zoneId: null,
      pairId: 'phi-sw',
      metric: 'netPay',
    })!;
    const scenTotal = evaluateCutoffScenario({
      well: tp,
      interpretation: interp,
      result: clientRes,
      zoneId: null,
      changes: {},
    })!;
    const totSummary = summaryRows.at(-1)!;
    const totSweep = sweepRows.find((r) => r.zone === 'Total' && r.variable === 'phi' && r.current === 1)!;
    expect(Number(totSummary['netPay'])).toBeCloseTo(Number(totSweep['netPay']), 10);
    expect(viewTotal.stability.centerValue).toBeCloseTo(Number(totSummary['netPay']), 10);
    expect(scenTotal.baseline.netPay).toBeCloseTo(Number(totSummary['netPay']), 10);

    if (zones[0]) {
      const z0Summary = summaryRows.find((r) => r.zone === zones[0]!.name)!;
      const z0View = buildCutoffSurfaceView({
        well: tp,
        interpretation: interp,
        result: clientRes,
        zoneId: zones[0]!.id,
        pairId: 'phi-sw',
        metric: 'netPay',
      })!;
      expect(z0View.stability.centerValue).toBeCloseTo(Number(z0Summary['netPay']), 10);
    }
  });

  it('traza en Origen (traceSample) y explica rechazo o sin dato en why-pay (depthAnswer)', () => {
    const rhobKg = curve('RHOB_KG', 'RHOB', [2400, 1950, NaN], 'kg/m3');
    const depth = Float64Array.from([1000, 1001, 1002]);
    const well = createWell({
      id: 'w-why',
      name: 'W-Why',
      depth,
      curves: [
        curve('VSH_W', 'VSH', [0.1, 0.1, 0.1], 'v/v'),
        curve('PHIE_W', 'PHIE', [0.22, 0.22, 0.22], 'v/v'),
        curve('SW_W', 'SW', [0.25, 0.25, 0.25], 'v/v'),
        rhobKg,
      ],
    });
    const zones: Zone[] = [{ id: 'z1', name: 'Z1', top: 1000, base: 1002, color: '#e6b800', kind: 'reservoir' }];
    const interp: Interpretation = {
      ...emptyInterpretation(zones),
      cutoffFilters: [{ id: 'cf1', curve: 'm:RHOB_KG', op: 'ge', value: 2.2, enabled: true, stage: 'res' }],
    };

    const engine = new Engine(registry);
    engine.setWell(toEngineWell(well));
    const run = engine.run(interp);
    const clientRes = toClientResult(well, interp, run);
    const effReg = interpretationRegistry(registry, toEngineWell(well).curves, interp, []).registry;

    // Provenance a 1001m (muestra 1): debe mostrar la entrada cf_0 convertida a g/cm3 (1.95)
    const netPayKey = run.outputs.find((o) => o.port === 'NET_PAY' && o.active)!.key;
    const trace = traceSample(clientRes, effReg, toEngineWell(well).curves, 1, netPayKey);
    if (trace.status !== 'ok') throw new Error(`Trace inesperado: ${trace.status}`);
    const cutoffsLink = trace.links.find((l) => l.moduleId === 'cutoffs')!;
    const cfInput = cutoffsLink.inputs.find((inp) => inp.label === 'RHOB_KG')!;
    expect(cfInput.value).toBeCloseTo(1.95, 6);
    expect(cfInput.unit).toBe('g/cm3');

    const ctx: AssistantContext = {
      zones,
      result: run,
      equations: [],
      commands: [],
      well,
      interpretation: interp,
      clientResult: clientRes,
      registry: effReg,
    };
    const rejectAns = depthAnswer(ctx, { kind: 'depth', depth: 1001, mode: 'why-pay' });
    expect(rejectAns.text).toMatch(/NO es pay/);
    expect(rejectAns.text).toMatch(/RHOB_KG/);
    expect(rejectAns.table?.rows.some((r) => r.cells.some((c) => c.text.includes('Rechaza')))).toBe(true);

    const nanAns = depthAnswer(ctx, { kind: 'depth', depth: 1002, mode: 'why-pay' });
    expect(nanAns.text).toMatch(/sin dato/i);
    expect(nanAns.text).toMatch(/RHOB_KG/);
    expect(nanAns.table?.rows.some((r) => r.cells.some((c) => c.text.includes('Sin dato')))).toBe(true);
  });

  it('poda y clona filtros al editar zonas y valida estrictamente v6/v7 rechazando UFLAG_*, NET_* y formas inválidas', async () => {
    const { well, zones } = makeTestWell([curve('RHOB_C', 'RHOB', [2.4, 2.5, 2.3, 2.4, 2.5, 2.2], 'g/cm3')]);
    let project = addWell(createProject('ZonasPersist'), well, zones);
    project = setCutoffFilters(project, well.id, [
      { id: 'g1', curve: 'r:RHOB', op: 'ge', value: 2.0, enabled: true, stage: 'sand' },
      { id: 'zf1', curve: 'm:GR_C', op: 'between', value: 20, max: 70, enabled: true, stage: 'pay', zoneId: 'z1' },
      { id: 'zf2', curve: 'r:VSH', op: 'le', value: 0.3, enabled: false, stage: 'res', zoneId: 'z2' },
    ]);

    // Partir z1 sin overrides de parámetros: z1b igual debe heredar el filtro de z1 con un nuevo id
    const splitZones: Zone[] = [
      { id: 'z1', name: 'Arena Sup A', top: 1000, base: 1001.5, color: '#e6b800', kind: 'reservoir' },
      { id: 'z1b', name: 'Arena Sup B', top: 1001.5, base: 1002.5, color: '#e6b800', kind: 'reservoir' },
      zones[1]!,
    ];
    const cloned = applyZoneEdit(project, well.id, splitZones, { from: 'z1', to: 'z1b' });
    const afterClone = cloned.wells[0]!.interpretation.cutoffFilters!;
    expect(afterClone.some((r) => r.zoneId === 'z1b' && r.id !== 'zf1' && r.curve === 'm:GR_C' && r.op === 'between')).toBe(true);

    // Eliminar z2 poda sus filtros asociados
    const pruned = setZones(cloned, well.id, splitZones.slice(0, 2));
    expect(pruned.wells[0]!.interpretation.cutoffFilters!.some((r) => r.zoneId === 'z2')).toBe(false);

    // Limpiar todos quita el campo de Interpretation (sin [] ni undefined)
    const cleared = setCutoffFilters(pruned, well.id, []);
    expect('cutoffFilters' in cleared.wells[0]!.interpretation).toBe(false);

    // Roundtrip v6 y v7
    for (const version of [6, 7] as const) {
      const source = version === 7 ? enableProjectInputRevisions(cloned) : cloned;
      const reopened = await deserializeProject(await serializeProject(source, { version }));
      expect(reopened.wells[0]!.interpretation.cutoffFilters).toEqual(afterClone);
    }

    // Sanitización v6 (tolerante) vs v7 (estricta)
    const v6Warns: string[] = [];
    const mixed = [
      { id: 'bad_uflag', curve: 'r:UFLAG_u1', op: 'eq', value: 1, enabled: true, stage: 'res' },
      { id: 'bad_net', curve: 'r:NET_PAY', op: 'eq', value: 1, enabled: true, stage: 'res' },
      { id: 'bad_stage', curve: 'r:RHOB', op: 'ge', value: 2, enabled: true, stage: 'other' },
      { id: 'good', curve: 'r:RHOB', op: 'ge', value: 2.1, enabled: true, stage: 'res' },
    ];
    expect(sanitizeCutoffFilters(mixed, 'v6', (m) => v6Warns.push(m))).toEqual([
      { id: 'good', curve: 'r:RHOB', op: 'ge', value: 2.1, enabled: true, stage: 'res' },
    ]);
    expect(v6Warns.length).toBe(3);

    const v7Warns: string[] = [];
    expect(sanitizeCutoffFilters([], 'v7', (m) => v7Warns.push(m), { strict: true })).toBeUndefined();
    expect(v7Warns.length).toBe(1);
    expect(
      sanitizeCutoffFilters(
        Array.from({ length: MAX_CUTOFF_FILTERS + 1 }, (_, i) => ({
          id: `r${i}`,
          curve: 'r:RHOB',
          op: 'ge',
          value: 2,
          enabled: true,
          stage: 'res',
        })),
        'v7',
        () => {},
        { strict: true },
      ),
    ).toBeUndefined();
  });

  it('soporta d:MD en motor, sensibilidad, superficie 2D, why-pay, búsqueda del Asistente y rechaza d:TVDSS', async () => {
    const { DEPTH_MD_KEY, DEPTH_TVDSS_KEY } = await import('../src/core/plots');
    const { filterSelectAnswer } = await import('../src/app/assistant/resolvers/depthAndFilter');
    const { interpretQuestion } = await import('../src/app/assistant/intents');

    const depth = Float64Array.from([1000, 1001, 1002, 1003, 1004]);
    const rawWell = createWell({
      id: 'w-depth-cut',
      name: 'Pozo Prof Cutoffs',
      depth,
      header: { EKB: { value: 250, unit: 'm' } },
      curves: [
        curve('VSH_D', 'VSH', [0.1, 0.1, 0.1, 0.1, 0.1], 'v/v'),
        curve('PHIE_D', 'PHIE', [0.22, 0.22, 0.22, 0.22, 0.22], 'v/v'),
        curve('SW_D', 'SW', [0.25, 0.25, 0.25, 0.25, 0.25], 'v/v'),
      ],
    });
    const zones: Zone[] = [{ id: 'z1', name: 'Z1', top: 1000, base: 1004, color: '#e6b800', kind: 'reservoir' }];
    const baseInterp = emptyInterpretation(zones);
    const mdInterp: Interpretation = {
      ...baseInterp,
      cutoffFilters: [{ id: 'cf-md', curve: DEPTH_MD_KEY, op: 'between', value: 1001, max: 1003, enabled: true, stage: 'res' }],
    };

    const eng = new Engine(registry);
    eng.setWell(toEngineWell(rawWell));
    eng.run(baseInterp);
    const runMd = eng.run(mdInterp);
    expect(runMd.stats.recomputed).toContain('cutoffs');
    expect(runMd.stats.recomputed).toContain('cutoff-sensitivity');
    expect(runMd.stats.reused).not.toContain('cutoffs');

    const netRes = activeOutput(runMd.outputs, 'NET_RES')!.value as Float64Array;
    const netPay = activeOutput(runMd.outputs, 'NET_PAY')!.value as Float64Array;
    // Muestras 0 (1000m) y 4 (1004m) descartadas por MD; 1..3 (1001..1003m) pasan
    expect(Array.from(netRes)).toEqual([0, 1, 1, 1, 0]);
    expect(Array.from(netPay)).toEqual([0, 1, 1, 1, 0]);

    const clientRes = toClientResult(rawWell, mdInterp, runMd);
    const summaryRows = (activeOutput(runMd.outputs, 'ZONE_SUMMARY')!.value as ReadonlyTableValue).rows;
    const sweepRows = (activeOutput(runMd.outputs, 'CUTOFF_SWEEP')!.value as ReadonlyTableValue).rows;
    const surf = buildCutoffSurfaceView({
      well: rawWell,
      interpretation: mdInterp,
      result: clientRes,
      zoneId: 'z1',
      pairId: 'phi-sw',
      metric: 'netPay',
    })!;
    const scen = evaluateCutoffScenario({
      well: rawWell,
      interpretation: mdInterp,
      result: clientRes,
      zoneId: 'z1',
      changes: {},
    })!;
    const summaryPay = Number(summaryRows.find((r) => r.zone === 'Z1')!['netPay']);
    const sweepPay = Number(sweepRows.find((r) => r.zone === 'Z1' && r.variable === 'phi' && r.current === 1)!['netPay']);
    expect(summaryPay).toBeCloseTo(sweepPay, 10);
    expect(surf.stability.centerValue).toBeCloseTo(summaryPay, 10);
    expect(scen.baseline.netPay).toBeCloseTo(summaryPay, 10);

    // why-pay en 1000 m debe explicar el rechazo por MD
    const effReg = interpretationRegistry(registry, toEngineWell(rawWell).curves, mdInterp, []).registry;
    const ctx: AssistantContext = {
      zones,
      result: runMd,
      equations: [],
      commands: [],
      well: rawWell,
      interpretation: mdInterp,
      clientResult: clientRes,
      registry: effReg,
    };
    const whyAns = depthAnswer(ctx, { kind: 'depth', depth: 1000, mode: 'why-pay' });
    expect(whyAns.text).toMatch(/NO es pay/);
    expect(whyAns.text).toMatch(/MD/);
    expect(whyAns.table?.rows.some((r) => r.cells.some((c) => c.text.includes('Rechaza')))).toBe(true);

    // Asistente filter-select por profundidad MD y TVDSS
    const qMd = interpretQuestion('filtrar donde profundidad entre 1001 y 1003');
    expect(qMd?.kind).toBe('filter-select');
    if (qMd?.kind === 'filter-select') {
      expect(qMd.conditions[0]?.curve).toBe(DEPTH_MD_KEY);
      const ansMd = filterSelectAnswer(ctx, qMd);
      expect(ansMd.text).toMatch(/^3 muestras/);
    }
    const qTvdss = interpretQuestion('mostrame donde tvdss >= 752 m');
    expect(qTvdss?.kind).toBe('filter-select');
    if (qTvdss?.kind === 'filter-select') {
      expect(qTvdss.conditions[0]?.curve).toBe(DEPTH_TVDSS_KEY);
      const ansTv = filterSelectAnswer(ctx, qTvdss);
      expect(ansTv.text).toMatch(/^3 muestras/); // 1002, 1003, 1004 -> TVDSS 752, 753, 754
    }

    // Persistencia v6/v7 para d:MD y rechazo estricto de d:TVDSS
    const v7Warns: string[] = [];
    expect(
      sanitizeCutoffFilters(
        [{ id: 'bad-tvdss', curve: DEPTH_TVDSS_KEY, op: 'ge', value: 500, enabled: true, stage: 'res' }],
        'v7',
        (m) => v7Warns.push(m),
        { strict: true },
      ),
    ).toBeUndefined();
    expect(v7Warns.length).toBeGreaterThan(0);

    const proj = setCutoffFilters(addWell(createProject('CutoffsMD'), rawWell, zones), rawWell.id, mdInterp.cutoffFilters);
    for (const version of [6, 7] as const) {
      const source = version === 7 ? enableProjectInputRevisions(proj) : proj;
      const reopened = await deserializeProject(await serializeProject(source, { version }));
      expect(reopened.wells[0]!.interpretation.cutoffFilters).toEqual(mdInterp.cutoffFilters);
    }
  });
});
