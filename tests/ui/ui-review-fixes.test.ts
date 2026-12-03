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
