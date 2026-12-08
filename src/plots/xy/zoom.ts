/**
 * Zoom de los gráficos x–y (docs/decisiones/0105-zoom-de-crossplots.md). Puro y testeado: la VISTA es una ventana
 * dentro del eje base (el que arma el dueño con sus límites automáticos o escritos). Cambiar la vista no toca los
 * datos: solo el mapeo dato ↔ px con que se dibujan las mismas capas.
 *
 * Todo se calcula en el espacio «t» del eje: el valor en lineal, log10(valor) en log. Así el zoom en log es
 * multiplicativo (acercar 2× alrededor de 10 lleva [1, 100] a [≈3,2, ≈31,6]) y el paneo traslada décadas.
 *
 * Reglas comunes:
 * - La vista nunca sale del eje base (no se ve «más que todo»): al alejar se detiene en la vista completa y el paneo
 *   corre la ventana sin pasarse de los bordes. Por eso las líneas de las plantillas, calculadas sobre el eje base,
 *   siguen cubriendo toda la vista.
 * - Aumento máximo `MAX_ZOOM` (la ventana más chica es 1/MAX_ZOOM del eje base en t).
 * - Una vista igual al eje base es «sin zoom» (`undefined`): «Ver todo» y el botón desaparecen solos.
 */
import type { XYAxis } from './axes';

/** Rango visible de un eje (en datos, min < max). */
export type ViewRange = readonly [number, number];

/** Vista con zoom: rango visible por eje; un eje ausente se ve completo. */
export interface XYView {
  x?: ViewRange;
  y?: ViewRange;
}

/** Factor de las teclas + / − y de los botones Acercar / Alejar (el mismo del visor de perfiles). */
export const ZOOM_STEP = 1.25;
/** Sensibilidad de la rueda: factor = exp(−deltaY · WHEEL_ZOOM); una muesca (100 px) ≈ 1,2× (como el visor). */
export const WHEEL_ZOOM = 0.0018;
/** Aumento máximo respecto del eje base. */
export const MAX_ZOOM = 1000;
/** Tolerancia relativa (en t) para considerar que una vista es el eje completo. */
const FULL_EPS = 1e-9;

const toT = (a: Pick<XYAxis, 'kind'>, v: number): number => (a.kind === 'log' ? (v > 0 ? Math.log10(v) : NaN) : v);
const fromT = (a: Pick<XYAxis, 'kind'>, t: number): number => (a.kind === 'log' ? 10 ** t : t);
/** Redondeo que limpia el ruido de punto flotante sin cambiar el valor visible. */
const clean = (v: number) => +v.toPrecision(12);

/** Extremos del eje base en t, ordenados. */
function baseT(base: XYAxis): [number, number] {
  const a = toT(base, base.min);
  const b = toT(base, base.max);
  return a <= b ? [a, b] : [b, a];
}

/** Eje que se dibuja: el base con el rango de la vista (o el base tal cual, sin vista). */
export function viewAxis(base: XYAxis, range: ViewRange | undefined): XYAxis {
  if (!range) return base;
  return { ...base, min: range[0], max: range[1] };
}

/**
 * Rango acotado al eje base: misma ventana corrida para que entre, achicada si es más grande que el eje, agrandada si
 * pasa del aumento máximo. `undefined` si cubre el eje completo o no es válido.
 */
export function clampRange(base: XYAxis, range: ViewRange | undefined): ViewRange | undefined {
  if (!range) return undefined;
  const [lo, hi] = baseT(base);
  const full = hi - lo;
  let a = toT(base, Math.min(range[0], range[1]));
  let b = toT(base, Math.max(range[0], range[1]));
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(full > 0)) return undefined;
  let span = b - a;
  if (span >= full * (1 - FULL_EPS)) return undefined;
  const minSpan = full / MAX_ZOOM;
  if (span < minSpan) {
    const mid = (a + b) / 2;
    span = minSpan;
    a = mid - span / 2;
    b = mid + span / 2;
  }
  if (a < lo) {
    b += lo - a;
    a = lo;
  }
  if (b > hi) {
    a -= b - hi;
    b = hi;
  }
  a = Math.max(lo, a);
  return [clean(fromT(base, a)), clean(fromT(base, b))];
}

/**
 * Zoom de un eje alrededor de `anchor` (el valor bajo el cursor, que queda en el mismo lugar de la pantalla).
 * `factor` > 1 acerca, < 1 aleja. Devuelve el rango nuevo ya acotado (`undefined` = vista completa).
 */
export function zoomRange(base: XYAxis, current: ViewRange | undefined, factor: number, anchor: number): ViewRange | undefined {
  if (!(factor > 0) || !Number.isFinite(factor)) return current;
  const [lo, hi] = baseT(base);
  const cur = current ? [toT(base, current[0]), toT(base, current[1])] : [lo, hi];
  const a0 = Math.min(cur[0]!, cur[1]!);
  const b0 = Math.max(cur[0]!, cur[1]!);
  let ta = toT(base, anchor);
  if (!Number.isFinite(ta)) ta = (a0 + b0) / 2;
  ta = Math.min(b0, Math.max(a0, ta));
  const full = hi - lo;
  // El aumento máximo se respeta acá (no en `clampRange`) para que el ancla no se corra al llegar al tope.
  const span = Math.max(full / MAX_ZOOM, (b0 - a0) / factor);
  const k = span / (b0 - a0);
  const a = ta - (ta - a0) * k;
  const b = ta + (b0 - ta) * k;
  return clampRange(base, [fromT(base, a), fromT(base, b)]);
}

/**
 * Paneo: corre la ventana para que el valor que estaba bajo el puntero al empezar (`from`) quede bajo el puntero ahora
 * (`to`, el valor que el mapeo DEL COMIENZO pone bajo el puntero actual). Sin zoom no hay nada que correr.
 */
export function panRange(base: XYAxis, start: ViewRange | undefined, from: number, to: number): ViewRange | undefined {
  if (!start) return undefined;
  const d = toT(base, from) - toT(base, to);
  if (!Number.isFinite(d)) return start;
  const a = toT(base, start[0]) + d;
  const b = toT(base, start[1]) + d;
  const [lo, hi] = baseT(base);
  // Contra un borde la ventana se apoya ahí sin achicarse.
  const shift = a < lo ? lo - a : b > hi ? hi - b : 0;
  return clampRange(base, [fromT(base, a + shift), fromT(base, b + shift)]);
}

/**
 * Vista de un recuadro de zoom: rango nuevo (en datos, en cualquier orden) por eje, o null para conservar el de la
 * vista actual en ese eje (un recuadro muy finito en un eje acerca solo el otro; el histograma solo cambia X).
 */
export function rectView(xBase: XYAxis, yBase: XYAxis, current: XYView | null, xr: ViewRange | null, yr: ViewRange | null): XYView | null {
  const x = xr ? clampRange(xBase, [Math.min(xr[0], xr[1]), Math.max(xr[0], xr[1])]) : current?.x;
  const y = yr ? clampRange(yBase, [Math.min(yr[0], yr[1]), Math.max(yr[0], yr[1])]) : current?.y;
  return normalizeView({ ...(x ? { x } : {}), ...(y ? { y } : {}) });
}

/** Vista vacía → null (sin zoom). */
export function normalizeView(v: XYView | null | undefined): XYView | null {
  if (!v || (!v.x && !v.y)) return null;
  return { ...(v.x ? { x: v.x } : {}), ...(v.y ? { y: v.y } : {}) };
}

/** Vista acotada a los ejes base de ahora (los datos o los límites pueden haber cambiado desde que se eligió). */
export function clampView(xBase: XYAxis, yBase: XYAxis, v: XYView | null | undefined): XYView | null {
  if (!v) return null;
  const x = clampRange(xBase, v.x);
  const y = clampRange(yBase, v.y);
  const out = normalizeView({ ...(x ? { x } : {}), ...(y ? { y } : {}) });
  // Sin cambios, la misma referencia: la vista entra en dependencias de dibujo.
  return out && sameView(out, v) ? v : out;
}

export const sameView = (a: XYView | null | undefined, b: XYView | null | undefined): boolean => sameRange(a?.x, b?.x) && sameRange(a?.y, b?.y);

function sameRange(a: ViewRange | undefined, b: ViewRange | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a[0] === b[0] && a[1] === b[1];
}

/** Aumento de la vista respecto del eje base (1 = completo), el mayor de los dos ejes. */
export function zoomLevel(xBase: XYAxis, yBase: XYAxis, v: XYView | null | undefined): number {
  const one = (base: XYAxis, r: ViewRange | undefined) => {
    if (!r) return 1;
    const [lo, hi] = baseT(base);
    const s = toT(base, r[1]) - toT(base, r[0]);
    return s > 0 ? (hi - lo) / s : 1;
  };
  return Math.max(one(xBase, v?.x), one(yBase, v?.y));
}

/** Factor de zoom de un evento de rueda (deltaY ya en px): hacia arriba (delta < 0) acerca. */
export const wheelFactor = (deltaPx: number): number => Math.exp(-deltaPx * WHEEL_ZOOM);
