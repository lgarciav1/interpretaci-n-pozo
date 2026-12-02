import { describe, expect, it } from 'vitest';
import { emptyDisplay, isEmptyOverride, sanitizeDisplay, type TrackSpec } from '../../src/core/display';
import { defaultRoleCatalog } from '../../src/core/roles';
import { enableProjectInputRevisions } from '../../src/core/state/inputRevisions';
import { addWell, createProject, setCurveDisplay, setRoleDisplay } from '../../src/core/state/project';
import { deserializeProject, serializeProject } from '../../src/core/state/serialize';
import { createWell, type Curve } from '../../src/core/well';
import { AreaSink, fillBetween } from '../../src/viewer/fills';
import { resolveTracks, type ComputedCurve, type DisplayOverrides, type ResolvedTrack } from '../../src/viewer/resolve';
import { fractionArray } from '../../src/viewer/scale';
import { BUILTIN_LAYOUTS } from '../../src/viewer/templates';

function measured(id: string, role: string | null, values: number[], unit?: string): Curve {
  return {
    id,
    mnemonic: id,
    role,
    unit: unit ?? (role ? defaultRoleCatalog.unitOf(role) : 'unitless'),
    data: Float64Array.from(values),
    origin: { kind: 'measured' },
  };
}

function crossoverAreas(t: ResolvedTrack) {
  const fill = t.fills.find((f) => f.kind === 'between')!;
  const fa = fractionArray(fill.a.data, fill.a.axis);
  const fb = fractionArray(fill.b!.data, fill.b!.axis);
  const n = fa.length;
  const y = Float64Array.from({ length: n }, (_, i) => i);
  const aLeft = new AreaSink();
  const bLeft = new AreaSink();
  fillBetween(n, y, fa, fb, aLeft, bLeft, 0, 1);
  return { aLeft: aLeft.area, bLeft: bLeft.area };
}

describe('filtros de curva en el visor multipista', () => {
  it('sanea CurveDisplayOverride.filters, trata listas vacías como vacías y persiste en v6/v7', async () => {
    expect(isEmptyOverride({ filters: [] })).toBe(true);
    expect(
      isEmptyOverride({
        filters: [{ id: 'f1', curve: 'r:RHOB', op: 'ge', value: 2.2, enabled: true }],
      }),
    ).toBe(false);

    const warnings: string[] = [];
    const base = emptyDisplay();
    const cleaned = sanitizeDisplay(
      {
        ...base,
        roles: {
          VSH: {
            filters: [
              { id: 'ok', curve: 'r:RHOB', op: 'gt', value: 2.2, enabled: true },
              { id: 'bad', curve: 'invalid', op: 'gt', value: 1, enabled: true },
            ],
          },
          GR: { filters: [] },
        },
        curves: {
          w1: {
            c1: {
              filters: [{ id: 'b1', curve: 'm:c2', op: 'between', value: 1, max: 5, enabled: false }],
            },
          },
        },
      },
      (m) => warnings.push(m),
    );
    expect(cleaned.roles['VSH']?.filters).toEqual([{ id: 'ok', curve: 'r:RHOB', op: 'gt', value: 2.2, enabled: true }]);
    expect(cleaned.roles['GR']).toBeUndefined();
    expect(cleaned.curves['w1']?.['c1']?.filters).toEqual([
      { id: 'b1', curve: 'm:c2', op: 'between', value: 1, max: 5, enabled: false },
    ]);
    expect(warnings.some((w) => w.includes('GR'))).toBe(true);

    const well = createWell({
      id: 'w1',
      name: 'W1',
      depth: Float64Array.from([1000, 1001, 1002]),
      curves: [measured('GR_RAW', 'GR', [30, 60, 90]), measured('RHOB_RAW', 'RHOB', [1.9, 2.3, 2.6])],
    });
    let project = addWell(createProject('VisorFiltros'), well);
    project = setRoleDisplay(project, 'GR', {
      filters: [{ id: 'f1', curve: 'r:RHOB', op: 'ge', value: 2.2, enabled: true }],
    });
    project = setCurveDisplay(project, 'w1', 'RHOB_RAW', {
      filters: [{ id: 'f2', curve: 'm:GR_RAW', op: 'le', value: 80, enabled: true }],
    });

    for (const version of [6, 7] as const) {
      const source = version === 7 ? enableProjectInputRevisions(project) : project;
      const reopened = await deserializeProject(await serializeProject(source, { version }));
      expect(reopened.display.roles['GR']?.filters).toEqual([
        { id: 'f1', curve: 'r:RHOB', op: 'ge', value: 2.2, enabled: true },
      ]);
      expect(reopened.display.curves['w1']?.['RHOB_RAW']?.filters).toEqual([
        { id: 'f2', curve: 'm:GR_RAW', op: 'le', value: 80, enabled: true },
      ]);
    }
  });

  it('filtra curvas medidas y calculadas con conversión a unidad canónica y omite reglas cuya curva falta', () => {
    const depth = Float64Array.from([1000, 1001, 1002, 1003]);
    // RHOB medida en kg/m3 (= 1.9, 2.3, NaN, 2.6 g/cm3)
    const rhob = measured('RHOZ', 'RHOB', [1900, 2300, NaN, 2600], 'kg/m3');
    const gr = measured('GR_1', 'GR', [40, 65, 80, 95]);
    const vsh: ComputedCurve = {
      port: 'VSH',
      moduleId: 'vsh',
      label: 'Vsh',
      unit: 'v/v',
      data: Float64Array.from([0.1, 0.25, 0.4, 0.6]),
      active: true,
    };
    const layout: TrackSpec[] = [
      { id: 't1', kind: 'curves', title: 'P1', curves: [{ select: { role: 'GR' } }, { select: { role: 'VSH' } }] },
    ];

    const tracks = resolveTracks(
      layout,
      { depth, curves: [rhob, gr], computed: [vsh], catalog: defaultRoleCatalog },
      {
        curves: {
          GR_1: {
            filters: [{ id: 'fg', curve: 'm:RHOZ', op: 'ge', value: 2.2, enabled: true }],
          },
        },
        roles: {
          VSH: {
            filters: [
              { id: 'fv', curve: 'r:RHOB', op: 'ge', value: 2.2, enabled: true },
              { id: 'fmiss', curve: 'r:PERM', op: 'gt', value: 1, enabled: true }, // ausente -> se omite
            ],
          },
        },
      },
    );

    const t = tracks[0]!;
    const resolvedGr = t.curves.find((c) => c.key === 'm:GR_1')!;
    const resolvedVsh = t.curves.find((c) => c.role === 'VSH')!;

    expect(resolvedGr.filterSummary).toContain('RHOZ');
    expect(resolvedGr.data[0]).toBeNaN();
    expect(resolvedGr.data[1]).toBe(65);
    expect(resolvedGr.data[2]).toBeNaN();
    expect(resolvedGr.data[3]).toBe(95);

    // La regla faltante (`PERM`) no anula las muestras válidas para `RHOB >= 2.2`
    expect(resolvedVsh.filterSummary).toContain('RHOZ');
    expect(resolvedVsh.filterSummary).not.toContain('PERM');
    expect(resolvedVsh.data[0]).toBeNaN();
    expect(resolvedVsh.data[1]).toBe(0.25);
    expect(resolvedVsh.data[2]).toBeNaN();
    expect(resolvedVsh.data[3]).toBe(0.6);
  });

  it('conserva identidad Float64Array en caché, rango canónico sin filtrar y afecta rellenos', () => {
    const depth = Float64Array.from([1000, 1001, 1002]);
    // Curva sin rango predefinido para comprobar que `fallbackData` conserva min=10, max=90
    const rawNoRole = measured('AUX', null, [10, 50, 90]);
    const rhob = measured('RHOB', 'RHOB', [2.0, 2.3, 2.5]);
    const nphi = measured('NPHI', 'NPHI', [0.3, 0.1, 0.05]);
    const customTrack: TrackSpec = {
      id: 'aux',
      kind: 'curves',
      title: 'Aux',
      curves: [{ select: { curveId: 'AUX' } }],
    };
    const ov: DisplayOverrides = {
      curves: {
        AUX: { filters: [{ id: 'f1', curve: 'r:RHOB', op: 'between', value: 1.9, max: 2.1, enabled: true }] },
      },
    };
    const src = { depth, curves: [rawNoRole, rhob, nphi], computed: [], catalog: defaultRoleCatalog };

    const unfAux = resolveTracks([customTrack], src)[0]!.curves[0]!;
    const t1 = resolveTracks([customTrack], src, ov)[0]!;
    const t2 = resolveTracks([customTrack], src, ov)[0]!;
    expect(t1.curves[0]!.data).toBe(t2.curves[0]!.data);
    expect(Array.from(t1.curves[0]!.data)).toEqual([10, NaN, NaN]);
    expect(t1.curves[0]!.axis.min).toBe(unfAux.axis.min);
    expect(t1.curves[0]!.axis.max).toBe(unfAux.axis.max);
    expect(t1.curves[0]!.axis.max).toBeGreaterThanOrEqual(90);

    // En la plantilla petrofísica, filtrar RHOB reduce el área de cruce densidad–neutrón
    const unfiltered = resolveTracks(BUILTIN_LAYOUTS.petrophysics, src);
    const filtered = resolveTracks(BUILTIN_LAYOUTS.petrophysics, src, {
      roles: {
        RHOB: { filters: [{ id: 'f2', curve: 'm:NPHI', op: 'le', value: 0.15, enabled: true }] },
      },
    });
    const densUnf = unfiltered.find((t) => t.fills.some((f) => f.kind === 'between' && f.a.role === 'RHOB'))!;
    const densFlt = filtered.find((t) => t.id === densUnf.id)!;
    const areaUnf = crossoverAreas(densUnf);
    const areaFlt = crossoverAreas(densFlt);
    expect(areaFlt.aLeft + areaFlt.bLeft).toBeLessThan(areaUnf.aLeft + areaUnf.bLeft);
  });

  it('filtra curvas por profundidad (d:MD y d:TVDSS), omite d:TVDSS sin elevación y persiste v6/v7', async () => {
    const { DEPTH_MD_KEY, DEPTH_TVDSS_KEY } = await import('../../src/core/plots');
    const depth = Float64Array.from([7800, 7812.5, 7825.5, 7840]);
    const tvdss = Float64Array.from([7550, 7562.5, 7575.5, 7590]);
    const gr = measured('GR_D', 'GR', [30, 50, 70, 90]);
    const vsh: ComputedCurve = {
      port: 'VSH',
      moduleId: 'vsh',
      label: 'Vsh',
      unit: 'v/v',
      data: Float64Array.from([0.1, 0.2, 0.3, 0.4]),
      active: true,
    };
    const layout: TrackSpec[] = [
      { id: 'td', kind: 'curves', title: 'Prof', curves: [{ select: { role: 'GR' } }, { select: { role: 'VSH' } }] },
    ];

    const withTvdss = resolveTracks(
      layout,
      { depth, tvdss, curves: [gr], computed: [vsh], catalog: defaultRoleCatalog },
      {
        curves: {
          GR_D: { filters: [{ id: 'fmd', curve: DEPTH_MD_KEY, op: 'between', value: 7812.5, max: 7825.5, enabled: true }] },
        },
        roles: {
          VSH: { filters: [{ id: 'ftv', curve: DEPTH_TVDSS_KEY, op: 'ge', value: 7575.5, enabled: true }] },
        },
      },
    )[0]!;

    const rGr = withTvdss.curves.find((c) => c.key === 'm:GR_D')!;
    const rVsh = withTvdss.curves.find((c) => c.role === 'VSH')!;
    expect(rGr.filterSummary).toBe('MD 7812,5–7825,5 m');
    expect([rGr.data[0], rGr.data[1], rGr.data[2], rGr.data[3]].map((x) => (Number.isNaN(x) ? null : x))).toEqual([null, 50, 70, null]);

    expect(rVsh.filterSummary).toBe('TVDSS ≥ 7575,5 m');
    expect([rVsh.data[0], rVsh.data[1], rVsh.data[2], rVsh.data[3]].map((x) => (Number.isNaN(x) ? null : x))).toEqual([null, null, 0.3, 0.4]);

    // Sin tvdss en ViewerSources, la regla d:TVDSS se omite limpiamente sin anular la curva
    const withoutTvdss = resolveTracks(
      layout,
      { depth, curves: [gr], computed: [vsh], catalog: defaultRoleCatalog },
      { roles: { VSH: { filters: [{ id: 'ftv', curve: DEPTH_TVDSS_KEY, op: 'ge', value: 7575.5, enabled: true }] } } },
    )[0]!;
    const rVshNoTvdss = withoutTvdss.curves.find((c) => c.role === 'VSH')!;
    expect(rVshNoTvdss.filterSummary).toBeUndefined();
    expect(Array.from(rVshNoTvdss.data)).toEqual([0.1, 0.2, 0.3, 0.4]);

    // Persistencia v6/v7
    const w = createWell({ id: 'wd', name: 'WD', depth, curves: [gr] });
    let proj = addWell(createProject('VisorProf'), w);
    proj = setRoleDisplay(proj, 'VSH', { filters: [{ id: 'ftv', curve: DEPTH_TVDSS_KEY, op: 'ge', value: 7575.5, enabled: true }] });
    proj = setCurveDisplay(proj, 'wd', 'GR_D', { filters: [{ id: 'fmd', curve: DEPTH_MD_KEY, op: 'between', value: 7812.5, max: 7825.5, enabled: true }] });
    for (const version of [6, 7] as const) {
      const src = version === 7 ? enableProjectInputRevisions(proj) : proj;
      const reopened = await deserializeProject(await serializeProject(src, { version }));
      expect(reopened.display.roles['VSH']?.filters?.[0]?.curve).toBe(DEPTH_TVDSS_KEY);
      expect(reopened.display.curves['wd']?.['GR_D']?.filters?.[0]?.curve).toBe(DEPTH_MD_KEY);
    }
  });
});
