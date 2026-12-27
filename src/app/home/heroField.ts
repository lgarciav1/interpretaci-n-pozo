/**
 * Paisaje de Inicio (docs/decisiones/0106): el rayos gamma de un pozo dibujado como un campo de crestas en perspectiva.
 * Cada cresta es un tramo de profundidad (atrás lo somero, adelante lo profundo); su altura es el GR de ese tramo. El
 * color sigue el gradiente térmico de la marca: frío arriba, caliente en profundidad.
 *
 * Puro salvo `drawField`, que solo recibe un contexto 2D: el modelo, la geometría y la búsqueda de la cresta bajo el
 * puntero se prueban sin DOM (tests/home/hero-field.test.ts). Es una visualización, no un cálculo: no toca el motor.
 */

export interface FieldModel {
  /** Crestas de atrás (somero) hacia adelante (profundo); cada una con `cols` valores normalizados 0–1. */
  rows: Float32Array[];
  /** Tope y base de cada cresta, en metros. */
  top: number[];
  base: number[];
  /** GR medio de cada cresta (gAPI), NaN si el tramo no tiene datos. */
  mean: number[];
}

/** Percentil `q` (0–1) de los valores finitos; NaN si no hay ninguno. */
export function percentile(values: ArrayLike<number>, q: number): number {
  const v: number[] = [];
  for (let i = 0; i < values.length; i++) if (Number.isFinite(values[i])) v.push(values[i]!);
  if (!v.length) return NaN;
  v.sort((a, b) => a - b);
  const k = Math.min(v.length - 1, Math.max(0, q * (v.length - 1)));
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  return v[lo]! + (v[hi]! - v[lo]!) * (k - lo);
}

/**
 * Parte la serie en `rows` tramos consecutivos de profundidad y cada tramo en `cols` columnas (promedio de las
 * muestras de la columna). Normaliza con los percentiles 5 y 95 de toda la serie (un pico aislado no aplasta el
 * resto). Las columnas sin datos se interpolan entre las vecinas; un tramo entero sin datos queda plano.
 */
export function buildField(values: ArrayLike<number>, depthTop: number, depthBase: number, rows: number, cols: number): FieldModel {
  const n = values.length;
  const p5 = percentile(values, 0.05);
  const p95 = percentile(values, 0.95);
  const span = p95 - p5 > 1e-9 ? p95 - p5 : 1;
  const out: FieldModel = { rows: [], top: [], base: [], mean: [] };
  for (let r = 0; r < rows; r++) {
    const s0 = Math.floor((r * n) / rows);
    const s1 = Math.max(s0 + 1, Math.floor(((r + 1) * n) / rows));
    const row = new Float32Array(cols);
    const ok = new Uint8Array(cols);
    let sum = 0;
    let cnt = 0;
    for (let c = 0; c < cols; c++) {
      const a = s0 + Math.floor(((s1 - s0) * c) / cols);
      const b = Math.max(a + 1, s0 + Math.floor(((s1 - s0) * (c + 1)) / cols));
      let cs = 0;
      let cc = 0;
      for (let i = a; i < b && i < n; i++) {
        const v = values[i]!;
        if (Number.isFinite(v)) {
          cs += v;
          cc++;
        }
      }
      if (cc) {
        row[c] = Math.min(1, Math.max(0, (cs / cc - p5) / span));
        ok[c] = 1;
        sum += cs;
        cnt += cc;
      }
    }
    fillGaps(row, ok);
    out.rows.push(smooth(row));
    const frac = (i: number) => depthTop + ((depthBase - depthTop) * i) / Math.max(1, n - 1);
    out.top.push(frac(s0));
    out.base.push(frac(Math.min(n - 1, s1 - 1)));
    out.mean.push(cnt ? sum / cnt : NaN);
  }
  return out;
}

/** Suavizado 1-2-1 entre columnas vecinas: quita el serrucho de una muestra sin mover los picos de lugar. */
export function smooth(row: Float32Array): Float32Array {
  const out = new Float32Array(row.length);
  for (let c = 0; c < row.length; c++) {
    const a = row[Math.max(0, c - 1)]!;
    const b = row[Math.min(row.length - 1, c + 1)]!;
    out[c] = 0.25 * a + 0.5 * row[c]! + 0.25 * b;
  }
  return out;
}

/** Interpola linealmente las columnas sin dato entre las vecinas válidas (extremos: la más cercana; todo vacío: 0). */
function fillGaps(row: Float32Array, ok: Uint8Array): void {
  let prev = -1;
  for (let c = 0; c <= row.length; c++) {
    if (c < row.length && !ok[c]) continue;
    if (c - prev > 1) {
      const a = prev >= 0 ? row[prev]! : c < row.length ? row[c]! : 0;
      const b = c < row.length ? row[c]! : a;
      for (let k = prev + 1; k < c; k++) row[k] = prev < 0 ? b : a + ((b - a) * (k - prev)) / (c - prev);
    }
    prev = c;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Geometría

export interface FieldFrame {
  width: number;
  height: number;
  /** Altura (px) de la línea del horizonte: la cresta más lejana se apoya ahí. */
  horizon: number;
}

export interface RowGeometry {
  /** Línea de base de la cresta (px). */
  y: number;
  x0: number;
  x1: number;
  /** Altura máxima de la cresta (px). */
  amp: number;
  /** 0 = la más lejana, 1 = la más cercana (perspectiva). */
  near: number;
  /** 0 = el tramo más somero, 1 = el más profundo (color). */
  deep: number;
}

/** Geometría de la cresta `r` de `count`: perspectiva con las lejanas comprimidas contra el horizonte. */
export function rowGeometry(r: number, count: number, f: FieldFrame): RowGeometry {
  const t = count > 1 ? r / (count - 1) : 1;
  const near = Math.pow((r + 1) / count, 1.7);
  const y = f.horizon + (f.height * 1.03 - f.horizon) * near;
  const narrow = f.width < 860;
  const half = f.width * lerp(narrow ? 0.6 : 0.4, narrow ? 0.95 : 0.8, near);
  const cx = f.width * lerp(narrow ? 0.5 : 0.64, 0.5, near);
  const amp = f.height * lerp(0.022, narrow ? 0.12 : 0.15, near);
  return { y, x0: cx - half, x1: cx + half, amp, near, deep: t };
}

/** Cresta cuya línea de base está más cerca de `py` (solo debajo del horizonte); null si no hay ninguna cerca. */
export function rowAt(py: number, count: number, f: FieldFrame): number | null {
  if (py < f.horizon - 4) return null;
  let best = -1;
  let dist = Infinity;
  for (let r = 0; r < count; r++) {
    const d = Math.abs(rowGeometry(r, count, f).y - py);
    if (d < dist) {
      dist = d;
      best = r;
    }
  }
  return best >= 0 && dist < Math.max(18, f.height * 0.03) ? best : null;
}

/** Atenuación de los extremos: las crestas nacen y mueren planas (se leen como un paisaje, no como un gráfico). */
export const taper = (u: number) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.55);

/** Entrada: cuánto se levantó la cresta de cercanía `near` a `ms` del comienzo (0–1). Lo profundo sube primero. */
export function riseAt(near: number, ms: number, total = INTRO_MS): number {
  const delay = (1 - near) * total * 0.5;
  const k = Math.min(1, Math.max(0, (ms - delay) / (total * 0.5)));
  return 1 - Math.pow(1 - k, 3);
}
export const INTRO_MS = 1800;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------------------------
// Dibujo

export interface FieldStyle {
  dark: boolean;
  /** Color del fondo detrás del paisaje (las crestas lo usan para tapar a las de atrás). */
  ground: string;
  /** Gradiente térmico, de frío (somero) a caliente (profundo). */
  heat: readonly string[];
  /** Color de la cresta señalada por el puntero. */
  probe: string;
  font: string;
}

/** Cresta señalada por el puntero y dónde está el puntero (px), para el rótulo. */
export interface FieldProbe {
  row: number;
  x: number;
  y: number;
}

/** Dibuja el paisaje. `rise(r)` (0–1) levanta cada cresta durante la entrada; `probe` resalta una cresta y la rotula. */
export function drawField(ctx: CanvasRenderingContext2D, model: FieldModel, f: FieldFrame, style: FieldStyle, rise: (r: number) => number, probe: FieldProbe | null): void {
  const R = model.rows.length;
  ctx.clearRect(0, 0, f.width, f.height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let r = 0; r < R; r++) {
    const g = rowGeometry(r, R, f);
    const k = rise(r);
    if (k <= 0.001) continue;
    const row = model.rows[r]!;
    const cols = row.length;
    const pts: number[] = new Array(cols * 2);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      pts[c * 2] = g.x0 + (g.x1 - g.x0) * u;
      pts[c * 2 + 1] = g.y - g.amp * k * (0.08 + 0.92 * row[c]!) * taper(u);
    }
    // Relleno con el color del suelo: tapa las crestas de atrás (oclusión), como un relieve.
    ctx.beginPath();
    ctx.moveTo(pts[0]!, f.height + 2);
    for (let c = 0; c < cols; c++) ctx.lineTo(pts[c * 2]!, pts[c * 2 + 1]!);
    ctx.lineTo(pts[(cols - 1) * 2]!, f.height + 2);
    ctx.closePath();
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.ground;
    ctx.fill();
    // Trazo: color por profundidad, más fino y tenue a lo lejos.
    const color = heatAt(style.heat, g.deep);
    const isProbe = probe?.row === r;
    const alpha = (style.dark ? lerp(0.22, 1, g.near) : lerp(0.3, 0.95, g.near)) * k;
    ctx.beginPath();
    for (let c = 0; c < cols; c++) (c ? ctx.lineTo : ctx.moveTo).call(ctx, pts[c * 2]!, pts[c * 2 + 1]!);
    if (style.dark && g.near > 0.35) {
      // Halo suave en las crestas cercanas (sin `shadowBlur`, que es caro): un trazo ancho y tenue debajo.
      ctx.globalAlpha = alpha * 0.16;
      ctx.strokeStyle = isProbe ? style.probe : color;
      ctx.lineWidth = lerp(3, 7, g.near);
      ctx.stroke();
    }
    ctx.globalAlpha = isProbe ? 1 : alpha;
    ctx.strokeStyle = isProbe ? style.probe : color;
    ctx.lineWidth = isProbe ? lerp(1.6, 2.6, g.near) : lerp(0.7, 1.7, g.near);
    ctx.stroke();
  }
  // El rótulo va encima de todo (las crestas de adelante no lo tapan), junto al puntero.
  if (probe) drawProbeLabel(ctx, model, probe, f, style);
  ctx.globalAlpha = 1;
}

function drawProbeLabel(ctx: CanvasRenderingContext2D, model: FieldModel, probe: FieldProbe, f: FieldFrame, style: FieldStyle): void {
  const fmt = (v: number) => Math.round(v).toLocaleString('es-AR');
  const r = probe.row;
  const depth = `${fmt(model.top[r]!)}–${fmt(model.base[r]!)} m`;
  const mean = model.mean[r]!;
  const gr = Number.isFinite(mean) ? `GR medio ${fmt(mean)} gAPI` : 'Sin datos de GR';
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `600 12px ${style.font}`;
  const w1 = ctx.measureText(depth).width;
  ctx.font = `500 12px ${style.font}`;
  const w2 = ctx.measureText(gr).width;
  const w = Math.max(w1, w2) + 24;
  const h = 48;
  // A la derecha y arriba del puntero; si no entra, del otro lado.
  let x = probe.x + 16;
  if (x + w > f.width - 8) x = probe.x - 16 - w;
  const y = Math.max(8, probe.y - h - 12);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fillStyle = style.dark ? 'rgba(18, 20, 31, 0.86)' : 'rgba(255, 255, 255, 0.9)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = style.dark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(20, 22, 40, 0.08)';
  ctx.stroke();
  ctx.font = `600 12px ${style.font}`;
  ctx.fillStyle = style.probe;
  ctx.fillText(depth, x + 12, y + 20);
  ctx.font = `500 12px ${style.font}`;
  ctx.fillStyle = style.dark ? 'rgba(236, 238, 245, 0.78)' : 'rgba(29, 29, 31, 0.66)';
  ctx.fillText(gr, x + 12, y + 37);
}

/** Color del gradiente `stops` (repartidos 0, .42, .75, 1 como la marca) en `t` 0–1. */
export function heatAt(stops: readonly string[], t: number): string {
  const pos = stops.length === 4 ? [0, 0.42, 0.75, 1] : stops.map((_, i) => i / Math.max(1, stops.length - 1));
  const x = Math.min(1, Math.max(0, t));
  let i = 0;
  while (i < pos.length - 2 && x > pos[i + 1]!) i++;
  const k = (x - pos[i]!) / Math.max(1e-9, pos[i + 1]! - pos[i]!);
  const a = hex(stops[i]!);
  const b = hex(stops[i + 1]!);
  return `rgb(${Math.round(lerp(a[0], b[0], k))},${Math.round(lerp(a[1], b[1], k))},${Math.round(lerp(a[2], b[2], k))})`;
}
function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
