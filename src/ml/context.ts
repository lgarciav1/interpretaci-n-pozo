/**
 * Características de CONTEXTO EN PROFUNDIDAD para los modelos de facies.
 *
 * Un random forest que clasifica cada muestra solo con sus propios valores ve una litología «punto a punto»: ante
 * una muestra ruidosa o de transición no sabe qué hay arriba y abajo. El contexto agrega a cada característica base
 * (GR, RHOB, NPHI, [PEF], DTC, LOG_RDEP) estadísticos de una ventana de profundidad centrada en la muestra. No usa
 * la profundidad absoluta (no transfiere entre pozos) ni ninguna etiqueta: solo valores de curvas vecinas.
 *
 * FORMATO DE NOMBRES (autodescriptivo; el modelo serializado lleva su propia especificación en `featureNames`):
 *
 *   <BASE>                       característica base de la muestra, p. ej. `GR`, `LOG_RDEP`
 *   <BASE>@mean<m>               media de la característica en ±m metros (ventana centrada, incluye la muestra)
 *   <BASE>@std<m>                desvío estándar poblacional en ±m metros
 *   <BASE>@grad<m>               gradiente: media de las m metros siguientes (i+1…i+h) menos media de las m metros
 *                                anteriores (i−h…i−1); positivo = la curva crece hacia mayor profundidad
 *
 * `m` en metros, tal como lo imprime JavaScript (`0.5`, `2`, `8`). Ejemplos: `GR@mean0.5`, `GR@std2`, `NPHI@grad2`.
 * Los nombres sin `@` son las características base; un modelo viejo (solo nombres base) funciona sin profundidad.
 *
 * REGLAS DE CÁLCULO
 *   - El contexto se calcula sobre la característica YA transformada (`featureValue`: rango físico → NaN, log10 en
 *     la resistividad, neutrón en v/v), nunca sobre la curva cruda.
 *   - Medios de ventana en metros → muestras: h = max(1, round(m / paso)); el paso es la MEDIANA de las diferencias
 *     de profundidad del tramo (por pozo si hay `wellIds`).
 *   - Promedios NaN-aware (sumas acumuladas); la ventana se recorta en los bordes del pozo. Una ventana sin dato
 *     da NaN. El desvío es poblacional: sqrt(max(0, E[x²] − E[x]²)). El gradiente exige datos en ambos lados.
 *   - LIMITACIÓN: supone muestreo (casi) regular y profundidad creciente. Con muestreo muy irregular la ventana en
 *     muestras no equivale a metros (`irregularStepFraction` permite advertirlo). Una profundidad que decrece dentro
 *     de un pozo es un error (lanza): el gradiente cambiaría de signo en silencio.
 *
 * VALIDEZ: la regla «al menos `minValidFeatures` características con dato» cuenta SOLO las columnas base
 * (`featureValidityMask`): una muestra sin curvas propias no se rescata con datos de sus vecinas.
 */

import { buildFeatureMatrix, FEATURES, type CurveKey, type FeatureName, type FeatureOptions, type ModelCurves } from './features.ts';

export type ContextKind = 'mean' | 'std' | 'grad';

export interface ContextSpec {
  kind: ContextKind;
  /** Medio ancho de la ventana (m): ±meters para mean/std; meters a cada lado para grad. */
  meters: number;
}

/**
 * Conjuntos de contexto con nombre. `m3` es el elegido (decisión 0030, sección «Contexto en profundidad»): media en
 * ±0,5, ±2 y ±8 m, desvío en ±2 m y gradiente en 2 m. `none` reproduce el modelo sin contexto.
 */
export const CONTEXT_SETS = {
  none: [] as readonly ContextSpec[],
  m3: [
    { kind: 'mean', meters: 0.5 },
    { kind: 'mean', meters: 2 },
    { kind: 'std', meters: 2 },
    { kind: 'grad', meters: 2 },
    { kind: 'mean', meters: 8 },
  ] as readonly ContextSpec[],
} as const;

export type ContextSetName = keyof typeof CONTEXT_SETS;

const NAME_RE = /^([A-Z][A-Z0-9_]*)@(mean|std|grad)(\d+(?:\.\d+)?)$/;

/** Nombre de la característica de contexto de `base` con la especificación `spec` (ej. `GR@std2`). */
export function contextFeatureName(base: FeatureName, spec: ContextSpec): string {
  return `${base}@${spec.kind}${spec.meters}`;
}

export interface ParsedFeatureName {
  base: FeatureName;
  /** null = característica base. */
  context: ContextSpec | null;
}

/** Interpreta un nombre de característica de un modelo. Lanza un error en español si no es válido. */
export function parseFeatureName(name: string): ParsedFeatureName {
  const at = name.indexOf('@');
  if (at < 0) {
    if (!Object.hasOwn(FEATURES, name)) throw new Error(`Característica desconocida «${name}».`);
    return { base: name as FeatureName, context: null };
  }
  const m = NAME_RE.exec(name);
  if (!m || !Object.hasOwn(FEATURES, m[1]!)) throw new Error(`Nombre de característica de contexto inválido «${name}» (formato esperado: BASE@mean2, BASE@std2, BASE@grad2).`);
  const meters = Number(m[3]);
  if (!(meters > 0)) throw new Error(`La ventana de «${name}» debe ser mayor que 0 m.`);
  return { base: m[1] as FeatureName, context: { kind: m[2] as ContextKind, meters } };
}

/** Nombres de un modelo: primero las bases, después el contexto (una columna por especificación y por base). */
export function modelFeatureNames(baseNames: readonly FeatureName[], specs: readonly ContextSpec[]): string[] {
  const out: string[] = [...baseNames];
  for (const spec of specs) for (const b of baseNames) out.push(contextFeatureName(b, spec));
  return out;
}

/** True si el modelo tiene alguna característica de contexto (y por lo tanto necesita la profundidad). */
export function hasContextFeatures(featureNames: readonly string[]): boolean {
  return featureNames.some(n => n.includes('@'));
}

/** 1 para las columnas base, 0 para las de contexto: define qué columnas cuentan para la validez de una muestra. */
export function featureValidityMask(featureNames: readonly string[]): Uint8Array {
  return Uint8Array.from(featureNames, n => (n.includes('@') ? 0 : 1));
}

/** Curvas de entrada que necesita un conjunto de características (sin repetir, en orden de aparición). */
export function curvesOfFeatures(featureNames: readonly string[]): CurveKey[] {
  const out: CurveKey[] = [];
  for (const n of featureNames) {
    const c = FEATURES[parseFeatureName(n).base].curve;
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

/**
 * Suma una magnitud por columna (p. ej. la importancia MDI) sobre la característica base de la que deriva, de modo
 * que `GR`, `GR@mean2`, `GR@std2`… aporten a una sola fila `GR`. Orden de primera aparición en `featureNames`.
 */
export function aggregateByBaseFeature(featureNames: readonly string[], values: ArrayLike<number>): { feature: FeatureName; value: number }[] {
  const sums = new Map<FeatureName, number>();
  featureNames.forEach((n, j) => {
    const b = parseFeatureName(n).base;
    sums.set(b, (sums.get(b) ?? 0) + values[j]!);
  });
  return Array.from(sums, ([feature, value]) => ({ feature, value }));
}

// ---------------------------------------------------------------------------------------------------------------

/** Mediana de las diferencias de profundidad finitas y positivas de [a, b); NaN si no hay ninguna. */
export function depthStep(depth: ArrayLike<number>, a = 0, b = depth.length): number {
  const diffs: number[] = [];
  for (let i = a + 1; i < b; i++) {
    const dz = Math.abs(depth[i]! - depth[i - 1]!);
    if (Number.isFinite(dz) && dz > 0) diffs.push(dz);
  }
  if (diffs.length === 0) return NaN;
  diffs.sort((p, q) => p - q);
  const mid = diffs.length >> 1;
  return diffs.length % 2 === 1 ? diffs[mid]! : (diffs[mid - 1]! + diffs[mid]!) / 2;
}

/**
 * Fracción de los pasos de profundidad (finitos y positivos) que se apartan más de `tolerance` (relativa) del paso
 * mediano de [a, b). 0 = muestreo regular; NaN si no hay pasos. Con muestreo irregular la ventana en muestras del
 * contexto deja de equivaler a metros: sirve para advertirlo.
 */
export function irregularStepFraction(depth: ArrayLike<number>, tolerance = 0.1, a = 0, b = depth.length): number {
  const step = depthStep(depth, a, b);
  if (!(step > 0)) return NaN;
  let total = 0;
  let off = 0;
  for (let i = a + 1; i < b; i++) {
    const dz = Math.abs(depth[i]! - depth[i - 1]!);
    if (!(Number.isFinite(dz) && dz > 0)) continue;
    total++;
    if (Math.abs(dz - step) > tolerance * step) off++;
  }
  return total > 0 ? off / total : NaN;
}

/** Tramos contiguos [inicio, fin) de igual `wellIds` (o un único tramo si no hay). */
function wellSegments(n: number, wellIds?: ArrayLike<number>): [number, number][] {
  if (!wellIds) return n > 0 ? [[0, n]] : [];
  if (wellIds.length !== n) throw new Error(`wellIds tiene ${wellIds.length} valores; se esperaban ${n}.`);
  const segs: [number, number][] = [];
  let s = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || wellIds[i] !== wellIds[s]) {
      segs.push([s, i]);
      s = i;
    }
  }
  return segs;
}

/**
 * Columnas de contexto de UNA serie ya transformada: una `Float32Array` por especificación de `specs`, mismo largo
 * que `values`. Por tramo de `wellIds` (sin mezclar pozos; los pozos deben estar contiguos en el arreglo). Un tramo de
 * menos de 2 muestras, o sin paso de profundidad válido, queda en NaN.
 */
export function contextColumns(
  values: ArrayLike<number>,
  specs: readonly ContextSpec[],
  depth: ArrayLike<number>,
  wellIds?: ArrayLike<number>,
): Float32Array[] {
  const n = values.length;
  if (depth.length !== n) throw new Error(`La profundidad tiene ${depth.length} valores y la curva ${n}.`);
  const cols = specs.map(() => new Float32Array(n).fill(NaN));
  for (const [a, b] of wellSegments(n, wellIds)) {
    const len = b - a;
    if (len < 2) continue;
    // Profundidad decreciente dentro de un pozo: el gradiente cambiaría de signo y las ventanas no serían de vecinas
    // en profundidad. Se rechaza en vez de dar un resultado silenciosamente distinto del entrenamiento.
    let prev = NaN;
    for (let i = a; i < b; i++) {
      const z = depth[i]!;
      if (!Number.isFinite(z)) continue;
      if (z < prev) throw new Error(`La profundidad debe ser creciente dentro de cada pozo para el contexto en profundidad (muestra ${i}: ${prev} → ${z}).`);
      prev = z;
    }
    const step = depthStep(depth, a, b);
    if (!(step > 0)) continue;
    // Sumas acumuladas (índice 0 = vacío) de la suma, la suma de cuadrados y la cuenta de valores finitos.
    const S = new Float64Array(len + 1);
    const Q = new Float64Array(len + 1);
    const C = new Float64Array(len + 1);
    for (let t = 0; t < len; t++) {
      const v = values[a + t]!;
      const ok = Number.isFinite(v);
      S[t + 1] = S[t]! + (ok ? v : 0);
      Q[t + 1] = Q[t]! + (ok ? v * v : 0);
      C[t + 1] = C[t]! + (ok ? 1 : 0);
    }
    // Media (o NaN) de la ventana de muestras [l, r) recortada al tramo.
    const mean = (l: number, r: number): number => {
      const lo = Math.max(0, l);
      const hi = Math.min(len, r);
      const c = C[hi]! - C[lo]!;
      return c > 0 ? (S[hi]! - S[lo]!) / c : NaN;
    };
    specs.forEach((spec, si) => {
      const col = cols[si]!;
      const h = Math.max(1, Math.round(spec.meters / step));
      for (let t = 0; t < len; t++) {
        let out: number;
        if (spec.kind === 'grad') {
          out = mean(t + 1, t + h + 1) - mean(t - h, t); // NaN si falta cualquiera de los dos lados
        } else {
          const lo = Math.max(0, t - h);
          const hi = Math.min(len, t + h + 1);
          const c = C[hi]! - C[lo]!;
          if (!(c > 0)) continue;
          const m1 = (S[hi]! - S[lo]!) / c;
          out = spec.kind === 'mean' ? m1 : Math.sqrt(Math.max(0, (Q[hi]! - Q[lo]!) / c - m1 * m1));
        }
        col[a + t] = out;
      }
    });
  }
  return cols;
}

export interface ModelFeatureOptions extends FeatureOptions {
  /** Profundidad (m), creciente y del mismo largo que las curvas. Obligatoria si el modelo tiene contexto. */
  depth?: ArrayLike<number>;
  /** Pozo de cada muestra (pozos contiguos). Sin él, todo el arreglo es un solo pozo. */
  wellIds?: ArrayLike<number>;
}

export interface ModelFeatureMatrix {
  /** Matriz fila a fila (n × d), Float32; NaN = sin dato. Columnas en el orden de `featureNames`. */
  X: Float32Array;
  n: number;
  d: number;
  featureNames: string[];
  /** Curvas pedidas que no se proporcionaron (sus columnas, base y contexto, son NaN). */
  missingCurves: CurveKey[];
  /** 1 = columna base (cuenta para la validez), 0 = contexto. Ver `featureValidityMask`. */
  validityMask: Uint8Array;
}

/**
 * Matriz completa de un modelo: características base más contexto, en el orden de `featureNames` (que puede mezclar
 * ambos). UNA sola implementación para el entrenamiento (`tools/ml/train.mjs`) y la inferencia (`predictLithology`).
 * Con `wellIds` el contexto se calcula por pozo, con el paso de profundidad de cada uno.
 */
export function buildModelFeatureMatrix(
  curves: ModelCurves,
  featureNames: readonly string[],
  opts: ModelFeatureOptions = {},
): ModelFeatureMatrix {
  const parsed = featureNames.map(parseFeatureName);
  const bases: FeatureName[] = [];
  for (const p of parsed) if (!bases.includes(p.base)) bases.push(p.base);
  const fm = buildFeatureMatrix(curves, bases, opts);
  const { n } = fm;
  const d = featureNames.length;
  const needsDepth = parsed.some(p => p.context);
  if (needsDepth) {
    if (!opts.depth) throw new Error('El modelo usa características de contexto en profundidad: hace falta la curva de profundidad (opción `depth`).');
    if (n > 0 && opts.depth.length !== n) throw new Error(`La profundidad tiene ${opts.depth.length} valores y las curvas ${n}.`);
  }
  const X = new Float32Array(n * d).fill(NaN);
  // Columnas de contexto: una pasada por base, con todas las especificaciones pedidas de esa base.
  for (let bi = 0; bi < bases.length; bi++) {
    const outCols: number[] = [];
    const specs: ContextSpec[] = [];
    parsed.forEach((p, j) => {
      if (p.base !== bases[bi]) return;
      if (p.context) {
        outCols.push(j);
        specs.push(p.context);
      } else {
        for (let i = 0; i < n; i++) X[i * d + j] = fm.X[i * fm.d + bi]!;
      }
    });
    if (specs.length === 0 || n === 0) continue;
    const series = new Float64Array(n);
    for (let i = 0; i < n; i++) series[i] = fm.X[i * fm.d + bi]!;
    const cols = contextColumns(series, specs, opts.depth!, opts.wellIds);
    cols.forEach((col, q) => {
      const j = outCols[q]!;
      for (let i = 0; i < n; i++) X[i * d + j] = col[i]!;
    });
  }
  return { X, n, d, featureNames: [...featureNames], missingCurves: fm.missingCurves, validityMask: featureValidityMask(featureNames) };
}
