/**
 * Color de puntos MDT por movilidad: escala log en décadas, extremos, «sin dato», leyenda de la pista y render del
 * panel en modo Movilidad (mismos mocks de React/Zustand que `tests/ui/render-smoke.test.ts`).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (importOriginal) => {
  const mod = await importOriginal<typeof import('react')>();
  const useSyncExternalStore = (<T,>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ) => mod.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot ?? getSnapshot)) as typeof mod.useSyncExternalStore;
  return { ...mod, default: { ...mod, useSyncExternalStore }, useSyncExternalStore };
});
vi.mock('zustand', async (importOriginal) => {
  const mod = await importOriginal<typeof import('zustand')>();
  type Api = { getState(): unknown; getInitialState(): unknown };
  const patch = <T extends Api>(api: T): T => {
    api.getInitialState = () => api.getState();
    return api;
  };
  const createStore = ((createState?: unknown) => {
    if (!createState) return (cs: never) => patch((mod.createStore as () => (f: never) => Api)()(cs));
    return patch((mod.createStore as (f: never) => Api)(createState as never));
  }) as typeof mod.createStore;
  const bind = (cs: never) => {
    const api = patch((mod.createStore as (f: never) => Api)(cs));
    const useBound = (selector?: (s: unknown) => unknown) =>
      (mod.useStore as (a: Api, s?: (s: unknown) => unknown) => unknown)(api, selector);
    return Object.assign(useBound, api);
  };
  const create = ((createState?: unknown) => {
    if (!createState) return (cs: never) => bind(cs);
    return bind(createState as never);
  }) as typeof mod.create;
  return { ...mod, create, createStore };
});

import { useProject } from '../src/app/store/project';
import { createPointSet } from '../src/core/pointSets';
import { addPointSet, setPointSetSetting } from '../src/core/state/pointSets';
import { addWell, createProject, getWellEntry, setOverlaySetting, type Project } from '../src/core/state/project';
import { createWell } from '../src/core/well';
import { MdtPanel } from '../src/modules/mdt/dock';
import { MobilityKey } from '../src/modules/mdt/MobilityKey';
import {
  drawdownScale,
  formatMobility,
  isMobilityValue,
  MOBILITY_MISSING_COLOR,
  MOBILITY_RAMP,
  mobilityColor,
  mobilityDecades,
  mobilityDomain,
  mobilityPosition,
  mobilityScale,
  pointColorOf,
  pointValueScale,
  wellMobilityDomain,
} from '../src/modules/mdt/draw';
import { addExample } from '../src/modules/mdt/example';
import { MIN_MOBILITY_SETTING } from '../src/modules/mdt/model';
import { mdtAnalysis } from '../src/modules/mdt/series';
import { tpMdtSet } from '../src/modules/mdt/tp';
import { contrastRatio } from '../src/ui/color';
import { rampColor } from '../src/ui/curves';
import type { ViewerData } from '../src/viewer/overlay';

function projectWithExample(): Project {
  const depth = Float64Array.from({ length: 101 }, (_, i) => 7900 + i * 4);
  const p = addWell(createProject(), createWell({ id: 'w', name: 'Pozo', depth, curves: [], pointSets: [] }));
  return addExample(p, 'w', { set: 'ej', trends: { gas: 'tg', oil: 'to', water: 'tw' } });
}

function dataOf(p: Project): ViewerData {
  const entry = getWellEntry(p, 'w');
  return {
    wellId: 'w',
    depth: entry.well.depth.values,
    zones: [],
    selectedZoneId: null,
    qc: null,
    well: entry.well,
    interpretation: entry.interpretation,
    computed: [],
    ...(p.display.overlays ? { overlaySettings: p.display.overlays } : {}),
  };
}

describe('mdt: escala de color por movilidad', () => {
  it('dominio log en décadas enteras, con la movilidad mínima adentro', () => {
    expect(mobilityDomain([0.02, 85, 1520], [1])).toEqual({ minExp: -2, maxExp: 4 });
    // La mínima (1) estira el dominio hacia abajo aunque todas las pruebas sean buenas.
    expect(mobilityDomain([40, 300], [1])).toEqual({ minExp: 0, maxExp: 3 });
    // Al menos dos décadas, aunque todas las pruebas midan lo mismo.
    expect(mobilityDomain([100, 100])).toEqual({ minExp: 1, maxExp: 3 });
    // Acotado a 0,001–100 000 mD/cP.
    expect(mobilityDomain([1e-6, 1e9])).toEqual({ minExp: -3, maxExp: 5 });
    expect(mobilityDecades({ minExp: -2, maxExp: 1 })).toEqual([0.01, 0.1, 1, 10]);
  });

  it('sin ninguna movilidad válida no hay dominio: todo en gris «sin dato»', () => {
    expect(mobilityDomain([])).toBeNull();
    expect(mobilityDomain([NaN, -3], [1])).toBeNull();
    expect(mobilityColor(50, null)).toBe(MOBILITY_MISSING_COLOR);
  });

  it('la posición es logarítmica y los extremos son los de la rampa', () => {
    const d = { minExp: -2, maxExp: 4 };
    expect(mobilityPosition(0.01, d)).toBe(0);
    expect(mobilityPosition(10_000, d)).toBe(1);
    expect(mobilityPosition(1, d)).toBeCloseTo(2 / 6, 12);
    expect(mobilityPosition(10, d) - mobilityPosition(1, d)).toBeCloseTo(mobilityPosition(1000, d) - mobilityPosition(100, d), 12);
    // Fuera de escala se acota; un cero (prueba seca) cae en el extremo bajo, no en «sin dato».
    expect(mobilityPosition(1e-5, d)).toBe(0);
    expect(mobilityPosition(1e7, d)).toBe(1);
    expect(mobilityColor(0, d)).toBe(rampColor(0, MOBILITY_RAMP));
    expect(mobilityColor(0.01, d)).toBe(rampColor(0, MOBILITY_RAMP));
    expect(mobilityColor(10_000, d)).toBe(rampColor(1, MOBILITY_RAMP));
    expect(mobilityColor(1, d)).not.toBe(mobilityColor(100, d));
  });

  it('sin dato (ausente o no finito) va en gris neutro', () => {
    const d = { minExp: -2, maxExp: 4 };
    expect(mobilityColor(undefined, d)).toBe(MOBILITY_MISSING_COLOR);
    expect(mobilityColor(NaN, d)).toBe(MOBILITY_MISSING_COLOR);
    expect(formatMobility(NaN)).toBe('Sin dato');
    expect([0.01, 0.1, 1, 10, 1000, 10_000].map(formatMobility)).toEqual(['0,01', '0,1', '1', '10', '1.000', '10.000']);
  });

  it('la rampa se lee sobre el fondo de pista claro y oscuro', () => {
    for (const c of MOBILITY_RAMP) {
      expect(contrastRatio(c, '#ffffff')).toBeGreaterThanOrEqual(2.5);
      expect(contrastRatio(c, '#111316')).toBeGreaterThanOrEqual(2.5);
    }
  });

  it('modo Movilidad: leyenda de la pista, colores por punto; Fluido por defecto y Drawdown intacto', () => {
    const base = projectWithExample();
    expect(pointColorOf(undefined)).toBe('fluid');
    expect(pointColorOf({ pointColor: 'otro' })).toBe('fluid');
    expect(mobilityScale(dataOf(base))).toBeNull();
    expect(pointValueScale(dataOf(base), 'psi')).toBeNull();

    const p = setOverlaySetting(base, 'mdt', 'pointColor', 'mobility');
    expect(pointColorOf(p.display.overlays?.['mdt'])).toBe('mobility');
    const scale = mobilityScale(dataOf(p))!;
    expect(scale.domain).toEqual({ minExp: -2, maxExp: 4 });
    expect(scale.legend.title).toBe('Movilidad (mD/cP)');
    expect(scale.legend.minLabel).toBe('0,01');
    expect(scale.legend.maxLabel).toBe('10.000');
    expect(new Set(scale.legend.colors).size).toBe(scale.legend.colors.length);
    expect(scale.legend.missing).toEqual({ label: 'Sin dato', color: MOBILITY_MISSING_COLOR });
    expect(drawdownScale(dataOf(p), 'psi')).toBeNull();

    const entry = getWellEntry(p, 'w');
    const set = entry.well.pointSets[0]!;
    const value = pointValueScale(dataOf(p), 'psi')!;
    expect(value.legend).toEqual(scale.legend);
    expect(value.colorOf(set, 0)).toBe(mobilityColor(640, scale.domain));
    // Los gradientes y contactos no dependen del color elegido.
    const before = getWellEntry(base, 'w');
    expect(mdtAnalysis(entry.well, entry.interpretation)).toBe(mdtAnalysis(before.well, before.interpretation));
  });

  it('las pruebas sin movilidad (presiones del TP) quedan en gris junto a las que sí la traen', () => {
    let p = setOverlaySetting(projectWithExample(), 'mdt', 'pointColor', 'mobility');
    p = addPointSet(p, 'w', tpMdtSet('tp'));
    const entry = getWellEntry(p, 'w');
    const tp = entry.well.pointSets.find((s) => s.id === 'tp')!;
    const value = pointValueScale(dataOf(p), 'psi')!;
    expect(value.colorOf(tp, 0)).toBe(MOBILITY_MISSING_COLOR);
    // Solo el TP: sin dominio y leyenda sin rampa.
    const onlyTp = addPointSet(addWell(createProject(), createWell({ id: 'w', name: 'Pozo', depth: Float64Array.of(7700, 8200), curves: [], pointSets: [] })), 'w', tpMdtSet('tp'));
    const legend = mobilityScale(dataOf(setOverlaySetting(onlyTp, 'mdt', 'pointColor', 'mobility')))!.legend;
    expect(legend.colors).toHaveLength(0);
  });

  it('el dominio acompaña a la movilidad mínima de cada conjunto', () => {
    const set = createPointSet({ id: 's', kind: 'pressure', name: 'S', depth: Float64Array.of(8000, 8010), pointIds: ['a', 'b'], columns: { pressure: { label: 'Presión', unit: 'psi', values: Float64Array.of(5000, 5010) }, mobility: { label: 'Movilidad', unit: 'mD/cP', values: Float64Array.of(50, 800) } } });
    let p = addPointSet(addWell(createProject(), createWell({ id: 'w', name: 'Pozo', depth: Float64Array.of(7900, 8100), curves: [], pointSets: [] })), 'w', set);
    const e1 = getWellEntry(p, 'w');
    expect(wellMobilityDomain(e1.well.pointSets, e1.interpretation)).toEqual({ minExp: 0, maxExp: 3 });
    p = setPointSetSetting(p, 'w', 's', MIN_MOBILITY_SETTING, 0.05);
    const e2 = getWellEntry(p, 'w');
    expect(wellMobilityDomain(e2.well.pointSets, e2.interpretation)).toEqual({ minExp: -2, maxExp: 3 });
  });
});

describe('mdt: movilidad negativa o no finita = sin dato; el cero es una prueba seca', () => {
  const d = { minExp: -2, maxExp: 4 };
  it('validez, color y rótulo', () => {
    expect([0, 0.5, 1e4].every((v) => isMobilityValue(v))).toBe(true);
    expect([-1, -0.01, NaN, Infinity, -Infinity, undefined].some((v) => isMobilityValue(v))).toBe(false);
    expect(mobilityColor(-1, d)).toBe(MOBILITY_MISSING_COLOR);
    expect(mobilityColor(-Infinity, d)).toBe(MOBILITY_MISSING_COLOR);
    expect(mobilityColor(Infinity, d)).toBe(MOBILITY_MISSING_COLOR);
    expect(mobilityColor(0, d)).toBe(rampColor(0, MOBILITY_RAMP));
    expect(formatMobility(-2)).toBe('Sin dato');
    expect(formatMobility(0)).toBe('0');
  });

  it('dominio: los negativos no cuentan; solo ceros da un dominio alrededor de la mínima', () => {
    expect(mobilityDomain([-5, -0.1], [1])).toBeNull();
    expect(mobilityDomain([0, 0], [1])).toEqual({ minExp: -1, maxExp: 1 });
    expect(mobilityDomain([-500, 50, 800], [1])).toEqual({ minExp: 0, maxExp: 3 });
  });

  it('pista, conteo y tabla: el negativo va como sin dato y no «por debajo de la mínima»', () => {
    const set = createPointSet({
      id: 's',
      kind: 'pressure',
      name: 'S',
      depth: Float64Array.of(8000, 8010, 8020, 8030),
      pointIds: ['neg', 'seca', 'buena', 'nan'],
      columns: {
        pressure: { label: 'Presión', unit: 'psi', values: Float64Array.of(5000, 5010, 5020, 5030) },
        mobility: { label: 'Movilidad', unit: 'mD/cP', values: Float64Array.of(-3, 0, 200, NaN) },
      },
    });
    let p = addPointSet(addWell(createProject(), createWell({ id: 'w', name: 'Pozo', depth: Float64Array.of(7900, 8100), curves: [], pointSets: [] })), 'w', set);
    p = setOverlaySetting(p, 'mdt', 'pointColor', 'mobility');
    const s0 = getWellEntry(p, 'w').well.pointSets[0]!;
    const scale = pointValueScale(dataOf(p), 'psi')!;
    expect([0, 1, 2, 3].map((i) => scale.isMissing(s0, i))).toEqual([true, false, false, true]);
    expect(scale.colorOf(s0, 0)).toBe(MOBILITY_MISSING_COLOR);
    expect(scale.colorOf(s0, 1)).toBe(rampColor(0, MOBILITY_RAMP));

    const key = renderToStaticMarkup(createElement(MobilityKey, { set: s0, domain: { minExp: 0, maxExp: 3 }, minMobility: 1 }));
    expect(key).toMatch(/1 prueba(<!-- -->)? por debajo/);
    expect(key).toMatch(/Sin dato<span class="mdt-mobkey__count">· (<!-- -->)?2 pruebas/);
    expect(key).toContain('mdt-dot--missing');

    const prev = useProject.getState().project;
    try {
      useProject.getState().replace(p);
      const html = renderToStaticMarkup(createElement(MdtPanel));
      expect(html).toContain('title="Movilidad inválida (-3): se toma como sin dato"');
      expect(html).not.toMatch(/>-3</);
      expect((html.match(/mdt-dot mdt-dot--missing/g) ?? []).length).toBeGreaterThanOrEqual(3);
    } finally {
      useProject.getState().replace(prev);
    }
  });
});

describe('mdt: panel en modo Movilidad (render)', () => {
  const prev = useProject.getState().project;
  afterEach(() => useProject.getState().replace(prev));

  it('muestra el selector, la barra con décadas, la mínima marcada, «sin dato» y el color en la tabla', () => {
    let p = setOverlaySetting(projectWithExample(), 'mdt', 'pointColor', 'mobility');
    p = addPointSet(p, 'w', tpMdtSet('tp'));
    useProject.getState().replace(p);
    const html = renderToStaticMarkup(createElement(MdtPanel));
    expect(html).toContain('mdt-mobkey');
    expect(html).toContain('Movilidad (mD/cP)');
    expect(html).toContain('escala log');
    for (const tick of ['0,01', '0,1', '1.000', '10.000']) expect(html).toContain(`>${tick}</span>`);
    expect(html).toContain('mdt-mobkey__min');
    expect(html).toMatch(/mín. (<!-- -->)?1/);
    expect(html).toContain('Sin dato');
    expect(html).toContain('<option value="mobility" selected="">Movilidad</option>');
    // Puntos de la tabla con el mismo color que en la pista.
    expect((html.match(/class="mdt-fluid mdt-mob"/g) ?? []).length).toBeGreaterThan(10);

    // Con Fluido (por defecto) no hay barra ni puntos de color en la columna de movilidad.
    useProject.getState().replace(projectWithExample());
    const fluid = renderToStaticMarkup(createElement(MdtPanel));
    expect(fluid).not.toContain('mdt-mobkey');
    expect(fluid).not.toContain('mdt-mob"');
  });
});
