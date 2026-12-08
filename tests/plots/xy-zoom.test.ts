/**
 * Zoom de los gráficos x–y (docs/decisiones/0105): transformación de la vista en ejes lineales, log e invertidos,
 * centrada en el cursor, con límites (no sale del eje base, aumento máximo) y vuelta a la vista completa.
 */
import { describe, expect, it } from 'vitest';
import { axisFraction, xyMapping, type XYAxis } from '../../src/plots/xy/axes';
import { clampRange, clampView, MAX_ZOOM, panRange, rectView, sameView, viewAxis, wheelFactor, zoomLevel, zoomRange, ZOOM_STEP, type ViewRange } from '../../src/plots/xy/zoom';
import { roundViewLimit } from '../../src/plots/crossplot/AxisRangeEditor';
import { nudgeGuideValue } from '../../src/plots/xy/XYPlot';

const lin: XYAxis = { kind: 'linear', min: -0.15, max: 0.45, label: 'NPHI' };
const log: XYAxis = { kind: 'log', min: 0.1, max: 1000, label: 'Rt' };
const rect = { x: 50, y: 10, width: 600, height: 400 };

/** Píxel donde la vista pone un valor (eje X). */
const pxOf = (a: XYAxis, r: ViewRange | undefined, v: number) => rect.x + axisFraction(viewAxis(a, r), v) * rect.width;

describe('zoom lineal', () => {
  it('acerca alrededor del cursor: el valor bajo el cursor queda en el mismo píxel', () => {
    const anchor = 0.3;
    const before = pxOf(lin, undefined, anchor);
    const r = zoomRange(lin, undefined, 2, anchor)!;
    expect(r[1] - r[0]).toBeCloseTo(0.3, 12);
    expect(pxOf(lin, r, anchor)).toBeCloseTo(before, 9);
    // Otro paso, sobre la vista ya acercada.
    const r2 = zoomRange(lin, r, ZOOM_STEP, anchor)!;
    expect(r2[1] - r2[0]).toBeCloseTo(0.3 / ZOOM_STEP, 12);
    expect(pxOf(lin, r2, anchor)).toBeCloseTo(before, 9);
  });

  it('acercar y alejar el mismo factor vuelve al mismo rango', () => {
    const r = zoomRange(lin, undefined, 4, 0.1)!;
    const back = zoomRange(lin, zoomRange(lin, r, 3, 0.12), 1 / 3, 0.12)!;
    expect(back[0]).toBeCloseTo(r[0], 10);
    expect(back[1]).toBeCloseTo(r[1], 10);
  });

  it('alejar se detiene en la vista completa (undefined) y nunca muestra más que el eje', () => {
    const r = zoomRange(lin, undefined, 2, 0)!;
    expect(zoomRange(lin, r, 0.4, 0)).toBeUndefined();
    expect(zoomRange(lin, undefined, 0.5, 0.2)).toBeUndefined();
  });

  it('cerca de un borde la ventana se corre para entrar en el eje', () => {
    // Ancla en el borde izquierdo y alejar desde una vista corrida: el mínimo no pasa de −0,15.
    const r = clampRange(lin, [-0.15, 0.05])!;
    const out = zoomRange(lin, r, 0.8, -0.15)!;
    expect(out[0]).toBeGreaterThanOrEqual(-0.15);
    expect(out[1] - out[0]).toBeCloseTo(0.25, 10);
  });

  it('respeta el aumento máximo sin correr el ancla', () => {
    const anchor = 0.2;
    const r = zoomRange(lin, undefined, 1e9, anchor)!;
    expect(r[1] - r[0]).toBeCloseTo(0.6 / MAX_ZOOM, 12);
    expect(r[0]).toBeLessThanOrEqual(anchor);
    expect(r[1]).toBeGreaterThanOrEqual(anchor);
    expect(zoomLevel(lin, lin, { x: r })).toBeCloseTo(MAX_ZOOM, 6);
  });

  it('un eje invertido hace zoom en el mismo valor bajo el cursor', () => {
    const rev = { ...lin, reversed: true };
    const before = pxOf(rev, undefined, 0.3);
    const r = zoomRange(rev, undefined, 2.5, 0.3)!;
    expect(pxOf(rev, r, 0.3)).toBeCloseTo(before, 9);
  });
});

describe('zoom log (multiplicativo)', () => {
  it('2× alrededor de 10 en [0,1, 1000] lleva a la mitad de las décadas, con 10 en el mismo lugar', () => {
    const before = pxOf(log, undefined, 10);
    const r = zoomRange(log, undefined, 2, 10)!;
    expect(Math.log10(r[1]) - Math.log10(r[0])).toBeCloseTo(2, 10);
    expect(pxOf(log, r, 10)).toBeCloseTo(before, 9);
    // 10 está a la mitad de las décadas (−1…3): la ventana queda simétrica en décadas, [1, 100].
    expect(r[0]).toBeCloseTo(1, 9);
    expect(r[1]).toBeCloseTo(100, 9);
    // Con el ancla en 1 (a 1/4), las décadas se reparten 1:3 → [10^−0,5, 10^1,5].
    const q = zoomRange(log, undefined, 2, 1)!;
    expect(q[0]).toBeCloseTo(10 ** -0.5, 9);
    expect(q[1]).toBeCloseTo(10 ** 1.5, 6);
  });

  it('el paneo traslada décadas (un factor), sin salir del eje', () => {
    const r = zoomRange(log, undefined, 4, 10)!; // 1 década
    // Arrastrar de 10 a 1 (el contenido se corre hacia la izquierda): la ventana sube una década.
    const p = panRange(log, r, 10, 1)!;
    expect(p[1] / p[0]).toBeCloseTo(r[1] / r[0], 9);
    expect(p[0]).toBeCloseTo(r[0] * 10, 9);
    // Contra el borde se apoya sin achicarse.
    const far = panRange(log, r, 10, 1e-6)!;
    expect(far[1]).toBeCloseTo(1000, 9);
    expect(far[1] / far[0]).toBeCloseTo(r[1] / r[0], 9);
  });

  it('valores no positivos no rompen: el ancla cae al centro', () => {
    const r = zoomRange(log, undefined, 2, -5)!;
    expect(Math.log10(r[0]) + Math.log10(r[1])).toBeCloseTo(Math.log10(0.1) + Math.log10(1000), 9);
  });
});

describe('paneo, recuadro y límites', () => {
  it('el paneo lineal conserva el ancho y sin zoom no hace nada', () => {
    const r = zoomRange(lin, undefined, 3, 0.15)!;
    const p = panRange(lin, r, 0.2, 0.1)!;
    expect(p[1] - p[0]).toBeCloseTo(r[1] - r[0], 12);
    expect(p[0]).toBeCloseTo(r[0] + 0.1, 12);
    expect(panRange(lin, undefined, 0.2, 0.1)).toBeUndefined();
  });

  it('el paneo con el mapeo del comienzo deja el valor agarrado bajo el puntero', () => {
    const yAx: XYAxis = { kind: 'linear', min: 1.9, max: 2.9, label: 'RHOB', reversed: false };
    const v0 = { x: zoomRange(lin, undefined, 2, 0.1)!, y: zoomRange(yAx, undefined, 2, 2.4)! };
    const m0 = xyMapping(viewAxis(lin, v0.x), viewAxis(yAx, v0.y), rect);
    const p0 = { x: 300, y: 200 };
    const p1 = { x: 360, y: 150 };
    const grabbed = { x: m0.xInv(p0.x), y: m0.yInv(p0.y) };
    const x = panRange(lin, v0.x, m0.xInv(p0.x), m0.xInv(p1.x))!;
    const y = panRange(yAx, v0.y, m0.yInv(p0.y), m0.yInv(p1.y))!;
    const m1 = xyMapping(viewAxis(lin, x), viewAxis(yAx, y), rect);
    expect(m1.x(grabbed.x)).toBeCloseTo(p1.x, 6);
    expect(m1.y(grabbed.y)).toBeCloseTo(p1.y, 6);
  });

  it('el recuadro se ordena, se acota al eje y puede conservar un eje', () => {
    const v = rectView(lin, log, null, [0.3, 0.1], [500, 5])!;
    expect(v.x).toEqual([0.1, 0.3]);
    expect(v.y).toEqual([5, 500]);
    const out = rectView(lin, log, null, [-0.2, 0.1], null)!;
    expect(out.x![0]).toBe(-0.15);
    expect(out.x![1]).toBeCloseTo(0.15, 12);
    expect(out.y).toBeUndefined();
    // Solo X (histograma): la Y de la vista actual queda.
    expect(rectView(lin, log, { y: [1, 10] }, [0, 0.2], null)).toEqual({ x: [0, 0.2], y: [1, 10] });
    // Un recuadro que cubre todo = vista completa.
    expect(rectView(lin, log, null, [-0.2, 0.5], [0.01, 1e4])).toBeNull();
  });

  it('acotar la vista a un eje base nuevo: se corre, se descarta o conserva la referencia', () => {
    const v = { x: [0.3, 0.5] as const };
    const moved = clampView({ ...lin, max: 0.4 }, log, v)!;
    expect(moved.x![1]).toBe(0.4);
    expect(moved.x![1] - moved.x![0]).toBeCloseTo(0.2, 12);
    expect(clampView({ ...lin, min: 0.3, max: 0.5 }, log, v)).toBeNull();
    const same = { x: [0, 0.2] as const };
    expect(clampView(lin, log, same)).toBe(same);
    expect(sameView(null, undefined)).toBe(true);
    expect(sameView({ x: [1, 2] }, { x: [1, 2] })).toBe(true);
    expect(sameView({ x: [1, 2] }, { y: [1, 2] })).toBe(false);
  });

  it('vuelta a la vista completa: rango igual al eje o vista vacía = sin zoom', () => {
    expect(clampRange(lin, [lin.min, lin.max])).toBeUndefined();
    expect(clampRange(log, [log.min, log.max])).toBeUndefined();
    expect(clampView(lin, log, {})).toBeNull();
    expect(viewAxis(lin, undefined)).toBe(lin);
    expect(zoomLevel(lin, log, null)).toBe(1);
  });

  it('la rueda acerca hacia arriba y aleja hacia abajo, ≈1,2× por muesca', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1.15);
    expect(wheelFactor(-100)).toBeLessThan(1.25);
    expect(wheelFactor(100) * wheelFactor(-100)).toBeCloseTo(1, 12);
  });
});

describe('límites mostrados en el editor con zoom', () => {
  it('redondea a 1/200 del rango visible (lineal) y a 4 cifras (log)', () => {
    expect(roundViewLimit(0.123456789012, 0.1, 0.2, 'linear')).toBe(0.1235);
    expect(roundViewLimit(2412.34567, 2000, 3000, 'linear')).toBe(2412);
    expect(roundViewLimit(2412.34567, 2400, 2420, 'linear')).toBe(2412.3);
    expect(roundViewLimit(31.6227766, 3, 300, 'log')).toBe(31.62);
  });
});

describe('cutoff con el teclado y zoom', () => {
  const base: XYAxis = { kind: 'linear', min: 0, max: 100, label: 'GR' };
  const view = viewAxis(base, [40, 60]);
  it('el paso sigue a la vista (1 % de 20 = 0,2) y no frena en el borde visible', () => {
    expect(nudgeGuideValue(view, 50, 1, base)).toBeCloseTo(50.2, 9);
    // En el borde de la vista sigue avanzando (antes quedaba en 60).
    expect(nudgeGuideValue(view, 60, 10, base)).toBeCloseTo(62, 9);
    // Acotado al eje completo.
    expect(nudgeGuideValue(view, 99.9, 10, base)).toBe(100);
    expect(nudgeGuideValue(view, 0.1, -10, base)).toBe(0);
  });
  it('en log, el paso es un factor de la vista y el tope es el eje completo', () => {
    const v = viewAxis(log, [1, 10]);
    expect(nudgeGuideValue(v, 10, 1, log)).toBeCloseTo(10 ** 1.01, 1);
    expect(nudgeGuideValue(v, 999, 50, log)).toBe(1000);
  });
});

