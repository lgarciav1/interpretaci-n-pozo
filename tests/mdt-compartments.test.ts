/**
 * Compartimentos de presión MDT en la interfaz (src/modules/mdt/compartments.ts, CompartmentsSection.tsx y la
 * superposición): estado guardado, recetas, pruebas incluidas por alcance, sugerencia sobre la zona D del TP y humo
 * de render del panel.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Algunos stores omiten `getServerSnapshot`: en Node se usa `getSnapshot` (mismo patrón que tests/ui/render-smoke).
vi.mock('react', async (importOriginal) => {
  const mod = await importOriginal<typeof import('react')>();
  const useSyncExternalStore = (<T,>(subscribe: (cb: () => void) => () => void, getSnapshot: () => T, getServerSnapshot?: () => T) =>
    mod.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot ?? getSnapshot)) as typeof mod.useSyncExternalStore;
  return { ...mod, default: { ...mod, useSyncExternalStore }, useSyncExternalStore };
});

import type { Interpretation, JsonValue } from '../src/core/interpretation';
import { addPointSet } from '../src/core/state/pointSets';
import { addWell, createProject, getWellEntry, setModuleState, type Project } from '../src/core/state/project';
import { createWell } from '../src/core/well';
import {
  ALL_SCOPE,
  acceptBreaksRecipe,
  addBreakRecipe,
  clearBreaksRecipe,
  compartmentScopes,
  defaultCompartmentScope,
  encodeCompartmentsState,
  includedScopeSamples,
  readCompartmentsState,
  removeBreakRecipe,
  resolveCompartments,
  sanitizeBreakKeys,
  setCompartmentModeRecipe,
  setCompartmentScopeRecipe,
  setCompartmentsVisibleRecipe,
  splitCandidates,
} from '../src/modules/mdt/compartments';
import { CompartmentsSection } from '../src/modules/mdt/CompartmentsSection';
import { parseMdtAxisSettings, resolveExcessRef, summarizeMdtZones } from '../src/modules/mdt/model';
import { mdtTrackState, overlays, viewerCompartments } from '../src/modules/mdt/overlay';
import { THEMES } from '../src/ui/tokens';
import type { OverlayHitFrame, OverlayTrack } from '../src/viewer/overlay';
import { TP_MDT_ZONE_COLUMN, tpMdtSet } from '../src/modules/mdt/tp';

const SET_ID = 'tp';
const ZONE_D = 'origin:D';
const B1 = (8070.9546 + 8075.2493) / 2; // 8073,10
const B2 = (8103.1293 + 8114.4466) / 2; // 8108,79

function tpProject(): Project {
  const depth = Float64Array.from({ length: 200 }, (_, i) => 7700 + i * 2.5);
  const p = addWell(createProject(), createWell({ id: 'w', name: 'Pozo', depth, curves: [] }));
  return addPointSet(p, 'w', tpMdtSet(SET_ID));
}

const interpOf = (p: Project) => getWellEntry(p, 'w').interpretation;
const setOf = (p: Project) => getWellEntry(p, 'w').well.pointSets[0]!;
const withMdtState = (v: JsonValue | undefined): Pick<Interpretation, 'moduleState'> => (v === undefined ? {} : { moduleState: { mdt: v } });

describe('compartimentos MDT: estado guardado', () => {
  it('sin estado (proyectos viejos) da el de por defecto y codifica a nada', () => {
    const s = readCompartmentsState({});
    expect(s).toEqual({ showOnViewer: true, sets: {} });
    expect(encodeCompartmentsState(s)).toBeUndefined();
  });

  it('JSON corrupto se ignora sin fallar', () => {
    for (const bad of ['x', 3, null, [], { compartments: [1, 2] }, { compartments: { sets: 'no' } }, { compartments: { sets: { a: 4, b: { scopes: [] } } } }] as JsonValue[]) {
      expect(() => readCompartmentsState(withMdtState(bad))).not.toThrow();
    }
    const s = readCompartmentsState(
      withMdtState({
        compartments: {
          show: 'sí',
          sets: { tp: { scope: 7, scopes: { 'origin:D': { mode: 'raro', breaks: ['8108.788', 'basura', 8073.1019, '8073.10', null] }, '': { mode: 'common' } } } },
        },
      }),
    );
    expect(s.showOnViewer).toBe(true);
    expect(s.sets['tp']!.scope).toBeNull();
    expect(s.sets['tp']!.scopes['origin:D']).toEqual({ mode: 'common', breaks: ['8073.10', '8108.79'] });
    expect(Object.keys(s.sets['tp']!.scopes)).toEqual(['origin:D']);
  });

  it('saneo de claves: al cm, sin duplicados, ordenadas', () => {
    expect(sanitizeBreakKeys(['8108.788', '8073.1019', '8073.10', '', 'x', NaN, 8000])).toEqual(['8000.00', '8073.10', '8108.79']);
  });

  it('codificación idempotente y JSON puro', () => {
    const raw = { compartments: { show: false, sets: { tp: { scope: 'origin:D', scopes: { 'origin:D': { mode: 'independent', breaks: ['8108.79', '8073.10'] }, all: { mode: 'common' } } } } } };
    const once = encodeCompartmentsState(readCompartmentsState(withMdtState(raw)));
    const twice = encodeCompartmentsState(readCompartmentsState(withMdtState({ compartments: once! })));
    expect(twice).toEqual(once);
    expect(once).toEqual({ show: false, sets: { tp: { scope: 'origin:D', scopes: { 'origin:D': { mode: 'independent', breaks: ['8073.10', '8108.79'] } } } } });
    expect(JSON.parse(JSON.stringify(once))).toEqual(once);
  });

  it('conserva las otras claves de moduleState.mdt', () => {
    const p0 = setModuleState(tpProject(), 'w', 'mdt', { otra: 1 });
    const p1 = acceptBreaksRecipe(p0, 'w', SET_ID, ZONE_D, 'common', [B1]);
    expect((interpOf(p1).moduleState!['mdt'] as Record<string, JsonValue>)['otra']).toBe(1);
    const p2 = clearBreaksRecipe(p1, 'w', SET_ID, ZONE_D);
    // borrar deja el alcance elegido (los quiebres se fueron) y conserva lo ajeno
    expect(interpOf(p2).moduleState!['mdt']).toEqual({ otra: 1, compartments: { sets: { tp: { scope: ZONE_D } } } });
  });
});

describe('compartimentos MDT: recetas', () => {
  it('aceptar, quitar y agregar quiebre: un único cambio de proyecto cada una', () => {
    const p0 = tpProject();
    const p1 = acceptBreaksRecipe(p0, 'w', SET_ID, ZONE_D, 'common', [B1, B2]);
    expect(p1).not.toBe(p0);
    expect(readCompartmentsState(interpOf(p1)).sets[SET_ID]!.scopes[ZONE_D]).toEqual({ mode: 'common', breaks: ['8073.10', '8108.79'] });
    // repetir la misma receta no cambia nada (no agrega un paso de deshacer vacío)
    expect(acceptBreaksRecipe(p1, 'w', SET_ID, ZONE_D, 'common', [B2, B1])).toBe(p1);

    const p2 = removeBreakRecipe(p1, 'w', SET_ID, ZONE_D, B1);
    expect(p2).not.toBe(p1);
    expect(readCompartmentsState(interpOf(p2)).sets[SET_ID]!.scopes[ZONE_D]!.breaks).toEqual(['8108.79']);

    const p3 = addBreakRecipe(p2, 'w', SET_ID, ZONE_D, 8073.1019);
    expect(readCompartmentsState(interpOf(p3)).sets[SET_ID]!.scopes[ZONE_D]!.breaks).toEqual(['8073.10', '8108.79']);
    expect(addBreakRecipe(p3, 'w', SET_ID, ZONE_D, 8073.1)).toBe(p3);
    // el resto del proyecto no cambia
    expect(getWellEntry(p3, 'w').well).toBe(getWellEntry(p0, 'w').well);
  });

  it('sin quiebres guardados, quitar o agregar parte de la sugerencia visible', () => {
    const p0 = tpProject();
    const p1 = removeBreakRecipe(p0, 'w', SET_ID, ZONE_D, B2, [B1, B2]);
    expect(readCompartmentsState(interpOf(p1)).sets[SET_ID]!.scopes[ZONE_D]!.breaks).toEqual(['8073.10']);
    const p2 = addBreakRecipe(p0, 'w', SET_ID, ZONE_D, 8017.33, [B1, B2]);
    expect(readCompartmentsState(interpOf(p2)).sets[SET_ID]!.scopes[ZONE_D]!.breaks).toEqual(['8017.33', '8073.10', '8108.79']);
  });

  it('modo, alcance, visibilidad y borrar', () => {
    let p = tpProject();
    p = setCompartmentModeRecipe(p, 'w', SET_ID, ZONE_D, 'independent');
    p = setCompartmentScopeRecipe(p, 'w', SET_ID, ZONE_D);
    p = setCompartmentsVisibleRecipe(p, 'w', false);
    let s = readCompartmentsState(interpOf(p));
    expect(s.showOnViewer).toBe(false);
    expect(s.sets[SET_ID]).toEqual({ scope: ZONE_D, scopes: { [ZONE_D]: { mode: 'independent', breaks: null } } });
    p = acceptBreaksRecipe(p, 'w', SET_ID, ZONE_D, 'independent', [B1]);
    p = clearBreaksRecipe(p, 'w', SET_ID, ZONE_D);
    s = readCompartmentsState(interpOf(p));
    expect(s.sets[SET_ID]!.scopes[ZONE_D]).toEqual({ mode: 'independent', breaks: null });
  });
});

describe('compartimentos MDT: pruebas y sugerencia sobre el TP', () => {
  it('las pruebas incluidas de la zona D son 31', () => {
    const p = tpProject();
    const z = includedScopeSamples(setOf(p), undefined, [], ZONE_D, TP_MDT_ZONE_COLUMN);
    expect(z.z.length).toBe(31);
    expect(z.p.length).toBe(31);
    expect(z.ids[0]).toBe('MDT-28');
    expect(includedScopeSamples(setOf(p), undefined, [], ALL_SCOPE, TP_MDT_ZONE_COLUMN).ids).toHaveLength(58);
  });

  it('el alcance por defecto es la primera zona con alerta (D) y la sugerencia da 8073,1 y 8108,8 m', () => {
    const p = tpProject();
    const scopes = compartmentScopes(setOf(p), undefined, [], TP_MDT_ZONE_COLUMN);
    expect(scopes.map((s) => s.key)).toEqual([ALL_SCOPE, 'origin:B', 'origin:C', ZONE_D]);
    expect(defaultCompartmentScope(scopes)).toBe(ZONE_D);
    const r = resolveCompartments(setOf(p), undefined, [], readCompartmentsState(interpOf(p)), TP_MDT_ZONE_COLUMN)!;
    expect(r.scope.key).toBe(ZONE_D);
    expect(r.status).toBe('suggested');
    expect(r.fit.breaksM).toHaveLength(2);
    expect(r.fit.breaksM[0]).toBeCloseTo(8073.1, 1);
    expect(r.fit.breaksM[1]).toBeCloseTo(8108.8, 1);
    expect(r.fit.jumps[0]!.deltaPsi).toBeCloseTo(45.7, 1);
    expect(r.fit.jumps[1]!.deltaPsi).toBeCloseTo(23.1, 1);
    expect(r.single.compartments[0]!.densityGPerCm3).toBeCloseTo(1.69, 2);
    expect(r.suggestion.atMaxBreaks).toBe(false);
  });

  it('quiebres aceptados al cm reproducen el ajuste sugerido', () => {
    const p = acceptBreaksRecipe(tpProject(), 'w', SET_ID, ZONE_D, 'common', [B1, B2]);
    const r = resolveCompartments(setOf(p), undefined, [], readCompartmentsState(interpOf(p)), TP_MDT_ZONE_COLUMN)!;
    expect(r.status).toBe('saved');
    expect(r.fit.compartments.map((c) => c.n)).toEqual([12, 12, 7]);
    expect(r.fit.common!.densityGPerCm3).toBeCloseTo(1.28, 2);
  });

  it('en modo por compartimento avisa que llegó al máximo de quiebres', () => {
    const p = setCompartmentModeRecipe(tpProject(), 'w', SET_ID, ZONE_D, 'independent');
    const r = resolveCompartments(setOf(p), undefined, [], readCompartmentsState(interpOf(p)), TP_MDT_ZONE_COLUMN)!;
    expect(r.suggestion.selectedK).toBe(3);
    expect(r.suggestion.atMaxBreaks).toBe(true);
  });

  it('huecos para partir: entre pruebas de distinta profundidad, de arriba hacia abajo', () => {
    const p = tpProject();
    const r = resolveCompartments(setOf(p), undefined, [], readCompartmentsState(interpOf(p)), TP_MDT_ZONE_COLUMN)!;
    const k = splitCandidates(r.fit, 0, r.samples);
    expect(k).toHaveLength(11); // 12 pruebas a 12 profundidades distintas
    expect(k[0]!.topM).toBeCloseTo(7977.25, 2);
    expect(k.every((c, i) => i === 0 || c.depthM > k[i - 1]!.depthM)).toBe(true);
    expect(k.some((c) => c.exists)).toBe(false);
  });

  it('la superposición dibuja la sugerencia y respeta «Ver en el visor»', () => {
    const p = tpProject();
    const data = { well: getWellEntry(p, 'w').well, interpretation: interpOf(p) };
    expect(viewerCompartments(data)).toHaveLength(1);
    const hidden = setCompartmentsVisibleRecipe(p, 'w', false);
    expect(viewerCompartments({ well: getWellEntry(hidden, 'w').well, interpretation: interpOf(hidden) })).toHaveLength(0);
  });

  it('el resumen por zonas no cambió al extraer el agrupado', () => {
    const p = tpProject();
    const rep = summarizeMdtZones(setOf(p), undefined, [], { originZoneColumn: TP_MDT_ZONE_COLUMN });
    expect(rep.zones.map((z) => [z.key, z.n])).toEqual([['origin:B', 25], ['origin:C', 2], ['origin:D', 31]]);
    expect(rep.zones[2]!.apparentDensityGCm3).toBeCloseTo(1.687, 3);
    expect(rep.hasCompartmentAlert).toBe(true);
  });
});

describe('compartimentos MDT: humo de render', () => {
  it('el panel muestra la sugerencia, las filas, los saltos y el botón de aceptar', () => {
    const p = tpProject();
    const set = setOf(p);
    const interp = interpOf(p);
    const axis = parseMdtAxisSettings(undefined);
    const excessResolved = resolveExcessRef([set], interp.pointSets, axis, null);
    const html = renderToStaticMarkup(createElement(CompartmentsSection, { set, wellId: 'w', interp, axis, excessResolved }));
    expect(html).toContain('data-testid="mdt-compartments"');
    expect(html).toContain('data-testid="mdt-compartments-scope"');
    expect(html).toContain('data-testid="mdt-compartments-accept"');
    expect(html.match(/data-testid="mdt-compartment-row"/g)).toHaveLength(3);
    expect(html.match(/data-testid="mdt-compartment-jump"/g)).toHaveLength(2);
    expect(html).toContain('Sugerida');
    expect(html).toContain('8073,1 m');
    expect(html).toContain('+45,7');
  });
});

describe('compartimentos MDT: alcance guardado', () => {
  it('cada receta fija el alcance sobre el que actúa (el visible)', () => {
    const p1 = acceptBreaksRecipe(tpProject(), 'w', SET_ID, ZONE_D, 'common', [B1, B2]);
    expect(readCompartmentsState(interpOf(p1)).sets[SET_ID]!.scope).toBe(ZONE_D);
    const p2 = acceptBreaksRecipe(p1, 'w', SET_ID, ALL_SCOPE, 'common', [B1]);
    expect(readCompartmentsState(interpOf(p2)).sets[SET_ID]!.scope).toBe(ALL_SCOPE);
    const p3 = setCompartmentModeRecipe(tpProject(), 'w', SET_ID, 'origin:B', 'independent');
    expect(readCompartmentsState(interpOf(p3)).sets[SET_ID]!.scope).toBe('origin:B');
  });

  it('si el alcance guardado desaparece (aparecen zonas interpretadas), cae al primero con quiebres guardados y avisa', () => {
    const p = acceptBreaksRecipe(acceptBreaksRecipe(tpProject(), 'w', SET_ID, ALL_SCOPE, 'common', [7950]), 'w', SET_ID, ZONE_D, 'common', [B1, B2]);
    const state = readCompartmentsState(interpOf(p));
    // Sin zonas interpretadas: se ve la zona D guardada, sin aviso.
    const before = resolveCompartments(setOf(p), undefined, [], state, TP_MDT_ZONE_COLUMN)!;
    expect(before.scope.key).toBe(ZONE_D);
    expect(before.notice).toBeNull();
    // Con una zona interpretada que cubre D, `origin:D` ya no existe: se muestran los quiebres de «Todo el conjunto».
    const zones = [{ id: 'z2', name: 'D', top: 7970, base: 8125 }];
    const after = resolveCompartments(setOf(p), undefined, zones, state, TP_MDT_ZONE_COLUMN)!;
    expect(after.scope.key).toBe(ALL_SCOPE);
    expect(after.status).toBe('saved');
    expect(after.fit.breaksM).toEqual([7950]);
    expect(after.notice).toMatch(/ya no está disponible/);
    // Sin otros quiebres guardados: el alcance por defecto, con el mismo aviso.
    const only = readCompartmentsState(interpOf(acceptBreaksRecipe(tpProject(), 'w', SET_ID, ZONE_D, 'common', [B1, B2])));
    const fallback = resolveCompartments(setOf(p), undefined, zones, only, TP_MDT_ZONE_COLUMN)!;
    expect(fallback.scope.key).toBe('interpreted:z2');
    expect(fallback.status).toBe('suggested');
    expect(fallback.notice).not.toBeNull();
    // Actuar sobre el alcance visible (aceptar la sugerencia) lo deja guardado y el aviso se va.
    const fixed = readCompartmentsState(interpOf(acceptBreaksRecipe(tpProject(), 'w', SET_ID, 'interpreted:z2', 'common', [B1, B2])));
    const merged = { ...only, sets: { [SET_ID]: { ...fixed.sets[SET_ID]!, scopes: { ...only.sets[SET_ID]!.scopes, ...fixed.sets[SET_ID]!.scopes } } } };
    const settled = resolveCompartments(setOf(p), undefined, zones, merged, TP_MDT_ZONE_COLUMN)!;
    expect(settled.scope.key).toBe('interpreted:z2');
    expect(settled.notice).toBeNull();
  });
});

describe('compartimentos MDT: puntero sobre el salto', () => {
  it('el rótulo y el escalón del salto responden con su tooltip (sin depender de un dibujo previo)', () => {
    const p = acceptBreaksRecipe(tpProject(), 'w', SET_ID, ZONE_D, 'common', [B1, B2]);
    const well = getWellEntry(p, 'w').well;
    const interpretation = interpOf(p);
    const ts = mdtTrackState(well.pointSets, interpretation, undefined)!;
    const sc = ts.scale as { min: number; max: number };
    const t: OverlayTrack = {
      id: 'mdt',
      kind: 'overlay',
      overlayId: 'mdt',
      title: 'Presión',
      x: 300,
      width: 160,
      curves: [],
      scale: null,
      unit: 'psi',
      hasRole: () => false,
      xOf: (_k, v) => ((v - sc.min) / (sc.max - sc.min)) * 160,
      valueOf: (_k, x) => sc.min + (x / 160) * (sc.max - sc.min),
    };
    const top = 8050;
    const frame: OverlayHitFrame = {
      purpose: 'interactive',
      theme: THEMES.light,
      viewport: { top, base: 8130, pxPerM: 10, height: 800, yOf: (d) => (d - top) * 10, depthOf: (y) => top + y / 10 },
      tracks: [t],
      data: { wellId: 'w', depth: well.depth.values, zones: [], selectedZoneId: null, qc: null, well, interpretation, computed: [] },
      invalidate: () => {},
    };
    const main = overlays.find((o) => o.id === 'mdt')!;
    const hitAt = (x: number, depth: number) => main.hit!({ ...frame, tracks: [{ ...t }] }, { x, y: frame.viewport.yOf(depth), depth, track: t });
    // Barrido horizontal a la profundidad del primer quiebre: algún x cae en el rótulo o el escalón.
    const labels = new Set<string>();
    for (let x = t.x; x <= t.x + t.width; x += 2) {
      const h = hitAt(x, 8073.1);
      if (h?.label.startsWith('Salto entre compartimentos')) labels.add(h.label);
    }
    expect(labels.size).toBe(1);
    const [label] = [...labels];
    expect(label).toContain('+45,7 ± 2,9 psi');
    expect(label).toContain('quiebre aceptado');
    // Lejos de los quiebres no hay salto.
    for (let x = t.x; x <= t.x + t.width; x += 4) expect(hitAt(x, 8090)?.label.startsWith('Salto') ?? false).toBe(false);
  });
});
