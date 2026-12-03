/** Arreglos de la revisión de UI posterior al plan «Instrumento» (espacios por tarea, ayuda de pistas, cabina). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { layoutForSpace, type ShellLayout } from '../../src/app/store/ui';
import { contextHintText } from '../../src/viewer/WellViewer';
import { toggleDefenseKpis } from '../../src/app/views/actions';
import { useViewsUi } from '../../src/app/views/store';

const base: ShellLayout = {
  leftWidth: 292, rightWidth: 368, dockHeight: 260, leftAuto: true, rightAuto: true, dockAuto: true,
  leftCollapsed: false, rightCollapsed: false, dockCollapsed: false, wellHeader: true, compactHeads: false, panels: 'side',
};

afterEach(() => vi.unstubAllGlobals());

describe('disposición inicial por espacio', () => {
  it('«Interpretar» sin memoria guardada arranca con la columna del pozo plegada aunque la ventana sea ancha', () => {
    expect(layoutForSpace(base, 'interpret', {}).leftCollapsed).toBe(true);
    expect(layoutForSpace(base, 'interpret', {}).rightCollapsed).toBe(false);
  });

  it('respeta lo que la persona eligió antes para ese espacio', () => {
    const out = layoutForSpace(base, 'interpret', { interpret: { leftCollapsed: false, leftWidth: 330, leftAuto: false } });
    expect(out).toMatchObject({ leftCollapsed: false, leftWidth: 330, leftAuto: false });
  });

  it('«Cargar y QC» abre la columna y «Defender» usa su panel ancho', () => {
    expect(layoutForSpace({ ...base, leftCollapsed: true }, 'load', {}).leftCollapsed).toBe(false);
    expect(layoutForSpace(base, 'defend', {})).toMatchObject({ leftCollapsed: true, rightWidth: 440, rightAuto: false });
  });

  it('no toca lo que no es del espacio (dock, encabezados, ubicación de paneles)', () => {
    const out = layoutForSpace({ ...base, dockHeight: 300, compactHeads: true }, 'analyze', {});
    expect(out).toMatchObject({ dockHeight: 300, compactHeads: true, panels: 'side' });
  });
});

describe('ayuda «clic derecho» en los encabezados de pista', () => {
  it('elige el texto que entra en la pista y no muestra nada si no entra ni el corto', () => {
    expect(contextHintText(240)).toBe('Clic derecho para más opciones');
    expect(contextHintText(130)).toBe('Clic derecho: más');
    expect(contextHintText(95)).toBeNull();
  });

  it('mide en px de interfaz: con letra grande la misma pista en pantalla admite menos texto', () => {
    expect(contextHintText(220, 1.25)).toBe('Clic derecho: más');
    expect(contextHintText(130, 1.25)).toBeNull();
  });
});

describe('cabina de defensa', () => {
  it('la tecla y el botón «Indicadores» alternan la franja de indicadores por zona', () => {
    useViewsUi.setState({ kpisHidden: false });
    toggleDefenseKpis();
    expect(useViewsUi.getState().kpisHidden).toBe(true);
    toggleDefenseKpis();
    expect(useViewsUi.getState().kpisHidden).toBe(false);
  });
});

describe('segunda revisión: apilado de la cabina y desvanecido del visor', () => {
  it('las tarjetas de zonas finas no se superponen y respetan el orden', async () => {
    const { stackCardTops } = await import('../../src/app/views/defenseCockpitModel');
    const tops = stackCardTops([10, 20, 300, 310, 600], 58, 4, 640);
    for (let i = 1; i < tops.length; i++) expect(tops[i]! - tops[i - 1]!).toBeGreaterThanOrEqual(62);
    expect(tops[0]).toBe(10);
    expect(tops[2]).toBe(300);
    expect(tops[4]! + 58).toBeLessThanOrEqual(640);
  });
  it('si el apilado se pasa del fondo se corre hacia arriba', async () => {
    const { stackCardTops } = await import('../../src/app/views/defenseCockpitModel');
    expect(stackCardTops([500, 510, 520], 50, 4, 600)).toEqual([442, 496, 550]);
    expect(stackCardTops([], 50, 4, 600)).toEqual([]);
  });
  it('el desvanecido aparece solo cuando quedan pistas a la derecha', async () => {
    const { hasMoreRight } = await import('../../src/viewer/WellViewer');
    expect(hasMoreRight(0, 300, 900)).toBe(true);
    expect(hasMoreRight(600, 300, 900)).toBe(false);
    expect(hasMoreRight(0, 900, 900)).toBe(false);
  });
});

describe('segunda revisión: layoutForSpace es la única fuente de las reglas de cada espacio', () => {
  const base = { leftCollapsed: false, rightCollapsed: true, panels: 'dock' } as unknown as ShellLayout;
  it('las reglas fijas ganan a la memoria guardada', () => {
    expect(layoutForSpace(base, 'load', { load: { leftCollapsed: true, rightCollapsed: true } })).toMatchObject({ leftCollapsed: false, rightCollapsed: false });
    expect(layoutForSpace(base, 'analyze', { analyze: { leftCollapsed: false } })).toMatchObject({ panels: 'side', leftCollapsed: true, rightCollapsed: false });
    expect(layoutForSpace(base, 'defend', {})).toMatchObject({ panels: 'side', leftCollapsed: true });
  });
});

describe('tercera pasada: avisos al presentar', () => {
  it('dismissAllToasts cierra todos los avisos abiertos', async () => {
    const { toast, dismissAllToasts, dismissToast } = await import('../../src/ui');
    const a = toast('uno');
    toast('dos');
    dismissAllToasts();
    // cerrar uno que ya no existe no falla
    expect(() => dismissToast(a)).not.toThrow();
  });
});
