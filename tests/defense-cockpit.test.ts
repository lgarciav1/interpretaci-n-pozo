/** Cabina de defensa (I05): KPIs sobre el visor desde ZONE_SUMMARY vigente, estado calculando y pregunta activa por zona. */
import { describe, expect, it } from 'vitest';
import { syntheticWell } from '../src/app/demo/syntheticWell';
import { buildZoneDefense } from '../src/app/assistant/defenseZones';
import type { AssistantContext } from '../src/app/assistant/types';
import { activeDefenseZoneId, buildDefenseZoneKpis, pickDefenseQuestion, zoneBandGeometry } from '../src/app/views/defenseCockpitModel';
import { computeOnce, toEngineWell } from '../src/core/engine/engine';
import { emptyInterpretation } from '../src/core/interpretation';
import type { TableValue } from '../src/core/module';
import { registry } from '../src/modules';

describe('cabina de defensa (I05)', () => {
  const { well, zones } = syntheticWell();
  const interp = { ...emptyInterpretation(), zones };
  const run = computeOnce(registry, toEngineWell(well), interp);
  const summaryTable = run.outputs.find((o) => o.moduleId === 'zone-summary' && o.port === 'ZONE_SUMMARY')?.value as TableValue | undefined;

  it('muestra calculando cuando el resultado vigente es null (sin mostrar datos viejos)', () => {
    const res = buildDefenseZoneKpis(null, zones, well.depth.values);
    expect(res.computing).toBe(true);
    expect(res.items).toEqual([]);
  });

  it('lee netPay, φ del pay y Sw del pay exactamente de ZONE_SUMMARY del motor', () => {
    const res = buildDefenseZoneKpis(run, zones, well.depth.values);
    expect(res.computing).toBe(false);
    expect(res.items).toHaveLength(zones.length);
    expect(summaryTable).toBeDefined();

    const finiteOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const sorted = [...zones].sort((a, b) => a.top - b.top);
    res.items.forEach((item, i) => {
      const z = sorted[i]!;
      const row = summaryTable!.rows[i]!;
      expect(item.zoneId).toBe(z.id);
      expect(item.name).toBe(String(row['zone']));
      expect(item.netPay).toBe(finiteOrNull(row['netPay']));
      expect(item.phiPay).toBe(finiteOrNull(row['phiPay']));
      expect(item.swPay).toBe(finiteOrNull(row['swPay']));
    });
    expect(res.items.some((x) => (x.netPay ?? 0) > 0 && x.phiPay !== null && x.swPay !== null)).toBe(true);
  });

  it('alinea la posición vertical al tramo visible y selecciona la zona y su pregunta de defensa', () => {
    const zTarget = zones[1]!;
    const geom = zoneBandGeometry(zTarget, { top: zTarget.top - 10, base: zTarget.base + 10 });
    expect(geom.visible).toBe(true);
    expect(geom.midPct).toBeCloseTo(50, 1);

    const off = zoneBandGeometry(zones[0]!, { top: zTarget.top + 100, base: zTarget.base + 150 });
    expect(off.visible).toBe(false);

    expect(activeDefenseZoneId(zTarget.id, { top: zones[0]!.top, base: zones.at(-1)!.base }, zones)).toBe(zTarget.id);
    expect(activeDefenseZoneId(null, { top: zTarget.top, base: zTarget.base }, zones)).toBe(zTarget.id);

    const ctx: AssistantContext = {
      zones,
      result: run,
      well,
      rawWell: well,
      interpretation: interp,
      registry,
      equations: [],
      commands: [],
    };
    const groups = buildZoneDefense(ctx);
    const picked = pickDefenseQuestion(groups, zTarget.id);
    expect(picked?.zoneId).toBe(zTarget.id);
    expect(picked?.scopeLabel).toBe(`Zona ${zTarget.name}`);
    expect(picked?.cards.length).toBeGreaterThan(0);
  });
});
