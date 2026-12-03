/** Barra flotante de acciones del visor (I04): ubicación sin tapar la curva y armado de las 6 acciones. */
import { describe, expect, it } from 'vitest';
import { buildFloatingActions, placeFloatingBar } from '../../src/viewer/floatingActions';

describe('barra flotante de acciones del visor (I04)', () => {
  it('coloca la barra al costado de la curva sin taparla y rebota a la izquierda si falta ancho', () => {
    const bounds = { left: 0, width: 600, height: 500 };
    const bar = { width: 260, height: 32 };

    // Con lugar a la derecha, se ubica a la derecha del punto x + gap sin tapar x.
    const right = placeFloatingBar({ x: 180, yTop: 120, yBase: 160 }, bar, bounds);
    expect(right.x).toBeGreaterThanOrEqual(180 + 16);
    expect(right.y).toBeGreaterThanOrEqual(8);
    expect(right.y).toBeLessThanOrEqual(500 - 32 - 8);

    // Pegada al borde derecho, rebota a la izquierda de anchor.x.
    const bounced = placeFloatingBar({ x: 520, yTop: 480, yBase: 495 }, bar, bounds);
    expect(bounced.x + bar.width).toBeLessThanOrEqual(520 - 16);
    expect(bounced.x).toBeGreaterThanOrEqual(8);
    expect(bounced.y).toBe(500 - 32 - 8);
  });

  it('arma las 6 acciones contextuales y respeta las capacidades', () => {
    const pinned = buildFloatingActions(
      { kind: 'pinned', key: 'p:archie:SW:1020', depth: 1020, traceKey: 'archie:SW', curveName: 'Sw Archie', x: 200 },
      { hasOrigin: true, canNote: true, canTop: true, canDecision: true, canExport: true },
    );
    expect(pinned.map((a) => a.id)).toEqual(['measure', 'origin', 'note', 'top', 'decision', 'export']);
    expect(pinned.every((a) => !a.disabled)).toBe(true);

    const sel = buildFloatingActions(
      { kind: 'selection', key: 's:1010:1030:20', top: 1010, base: 1030, count: 20, x: 120 },
      { hasOrigin: false, canNote: true, canTop: false, canDecision: true, canExport: true },
    );
    expect(sel.find((a) => a.id === 'origin')?.disabled).toBe(true);
    expect(sel.find((a) => a.id === 'top')?.disabled).toBe(true);
    expect(sel.find((a) => a.id === 'decision')?.disabled).toBe(false);
    expect(sel.find((a) => a.id === 'export')?.disabled).toBe(false);

    const meas = buildFloatingActions(
      { kind: 'measurement', key: 'm:1010:1025', top: 1010, base: 1025, x: 120 },
      { hasOrigin: true, canNote: true, canTop: true, canDecision: true, canExport: true },
    );
    expect(meas.find((a) => a.id === 'measure')?.label).toBe('Medir otro');
  });
});
