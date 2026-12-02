import { describe, expect, it } from 'vitest';
import profiles from '../datos/pozo_tp_perfiles.csv?raw';
import { applyTpDefenseToProject, TP_DEFENSE_PROJECT_NAME, TP_DEFENSE_WELL_ID } from '../src/app/demo/tpDefense';
import { Engine, toEngineWell } from '../src/core/engine/engine';
import type { TableValue } from '../src/core/module';
import { createProject, getWellEntry } from '../src/core/state/project';
import { deserializeProject, serializeProject } from '../src/core/state/serialize';
import { activeWellViews } from '../src/core/state/views';
import { registry } from '../src/modules';
import { coreSets, kphiSync } from '../src/modules/core/model';
import { kphiTrends } from '../src/modules/core/series';
import { riSaturation, riSets } from '../src/modules/core-calibration/saturation';
import { pressureSets } from '../src/modules/mdt/model';

describe('pozo del TP preconfigurado en modo defensa', () => {
  const { project, well } = applyTpDefenseToProject(createProject(), profiles);
  const entry = getWellEntry(project, TP_DEFENSE_WELL_ID);

  it('carga las zonas, datos de laboratorio del TP y vistas de presentación', () => {
    expect(project.name).toBe(TP_DEFENSE_PROJECT_NAME);
    expect(project.activeWellId).toBe(TP_DEFENSE_WELL_ID);
    expect(entry.interpretation.zones.map((z) => z.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(entry.progress.marks.qc).toBe('done');

    const mdts = pressureSets(well.pointSets);
    expect(mdts).toHaveLength(1);
    expect(mdts[0]!.pointIds).toHaveLength(58);
    expect(project.display.overlays?.mdt?.pointColor).toBe('drawdown');

    const cores = coreSets(well.pointSets);
    expect(cores).toHaveLength(1);
    expect(cores[0]!.pointIds).toHaveLength(151);

    const zoneB = entry.interpretation.zones.find((z) => z.name === 'B')!;
    const trends = kphiTrends(cores[0]!, entry.interpretation);
    expect(trends).toHaveLength(1);
    expect(trends[0]!.spec.model).toBe('power');
    expect(trends[0]!.spec.selection.zoneId).toBe(zoneB.id);
    expect(kphiSync(entry.interpretation, trends[0]!.model, zoneB.id, trends[0]!.trace).state).toBe('synced');

    const ris = riSets(well.pointSets);
    expect(ris).toHaveLength(1);
    expect(ris[0]!.pointIds).toHaveLength(598);
    const riSat = riSaturation(ris[0]!, entry.interpretation.pointSets[ris[0]!.id]);
    expect(riSat).not.toBeNull();
    const riExcluded = riSat!.plugs.filter((p) => !p.included);
    expect(riExcluded).toHaveLength(12);

    const views = activeWellViews(project);
    expect(views).toHaveLength(5);
    expect(views.map((v) => v.panel)).toEqual(['results', 'crossplot', 'mdt', 'core', 'results']);
  });

  it('reproduce exactamente los valores de control del Excel y del sumario', () => {
    const engine = new Engine(registry, { checkInputs: true });
    engine.setWell(toEngineWell(well));
    const result = engine.run(entry.interpretation);

    const curveAt = (moduleId: string, port: string, depth: number, zoneName?: string) => {
      const i = well.depth.values.findIndex((md) => Math.abs(md - depth) < 1e-5);
      expect(i, `MD ${depth}`).toBeGreaterThanOrEqual(0);
      if (zoneName) {
        const z = entry.interpretation.zones.find((item) => item.name === zoneName)!;
        expect(result.segments.find((s) => s.start <= i && i < s.end)?.zoneId).toBe(z.id);
      }
      const output = result.outputs.find((o) => o.moduleId === moduleId && o.port === port);
      expect(output?.active, `${moduleId}:${port}`).toBe(true);
      return (output!.value as Float64Array)[i]!;
    };

    const b608 = 7724.5464;
    expect(curveAt('vsh', 'VSH', b608, 'B')).toBeCloseTo(0.09112, 8);
    expect(curveAt('phie-shale-corrected', 'PHIE', b608, 'B')).toBeCloseTo(0.205168148, 8);
    expect(curveAt('sw-archie', 'SW', b608, 'B')).toBeCloseTo(0.255091027, 8);
    expect(curveAt('perm-core', 'PERM', b608, 'B')).toBeCloseTo(16.169330448, 6);
    expect(curveAt('swi-pc', 'SWI', b608, 'B')).toBeCloseTo(0.029802229, 6);
    for (const port of ['NET_SAND', 'NET_RES', 'NET_PAY']) {
      expect(curveAt('cutoffs', port, b608, 'B')).toBe(1);
    }

    const a8 = 7633.2588;
    expect(curveAt('phie-shale-corrected', 'PHIE', a8, 'A')).toBeCloseTo(0.191435715, 8);
    expect(curveAt('sw-archie', 'SW', a8, 'A')).toBe(1);

    expect(curveAt('ind-washout', 'IND_WASHOUT', 7646.0604, 'A')).toBe(1);
    expect(curveAt('ind-washout', 'IND_WASHOUT', a8, 'A')).toBe(0);

    const summary = result.outputs.find((o) => o.active && o.port === 'ZONE_SUMMARY')?.value as TableValue;
    const rowB = summary.rows.find((r) => r.zone === 'B')!;
    expect(rowB.netSand as number).toBeCloseTo(2.8956, 4);
    expect(rowB.netRes as number).toBeCloseTo(1.0668, 4);
    expect(rowB.netPay as number).toBeCloseTo(0.4572, 4);
    expect(rowB.khPay as number).toBeCloseTo(2.49933, 4);
  });

  it('es idempotente si se invoca más de una vez sobre el mismo proyecto', () => {
    const again = applyTpDefenseToProject(project, profiles);
    expect(again.project.wells).toHaveLength(1);
    expect(again.project.activeWellId).toBe(TP_DEFENSE_WELL_ID);
    expect(again.well.pointSets).toHaveLength(3);
    expect(activeWellViews(again.project)).toHaveLength(5);
  });

  it('sobrevive a guardar y volver a abrir el proyecto sin advertencias', async () => {
    const warnings: string[] = [];
    const saved = await serializeProject(project);
    const restored = await deserializeProject(saved, { onWarning: (m) => warnings.push(m) });

    expect(warnings).toEqual([]);
    expect(restored.activeWellId).toBe(TP_DEFENSE_WELL_ID);
    const restoredEntry = getWellEntry(restored, TP_DEFENSE_WELL_ID);
    expect(restoredEntry.interpretation.sources).toEqual(entry.interpretation.sources);
    expect(restoredEntry.interpretation.params).toEqual(entry.interpretation.params);
    expect(restored.display.overlays).toEqual(project.display.overlays);
    expect(restoredEntry.well.pointSets).toHaveLength(3);
    expect(activeWellViews(restored)).toHaveLength(5);
  });
});
