/**
 * Compartimentos de presión en MDT: ajuste de presión vs. profundidad por tramos, donde cada compartimento es una
 * recta y dos compartimentos vecinos se separan por un salto de presión (sello). Ver
 * `docs/decisiones/0103-compartimentos-de-presion-mdt.md`.
 *
 * Modelo (z = profundidad en m, P = presión de formación en psi; las pruebas se ordenan por z y los k quiebres
 * z*₁ < … < z*ₖ parten la serie en k + 1 compartimentos contiguos):
 *   modo 'common' (gradiente común, mismo fluido; ANCOVA)   P = a_j + b·z            (j = compartimento)
 *   modo 'independent' (recta propia por compartimento)     P = a_j + b_j·z
 * Un punto pertenece al compartimento j = número de quiebres z*ᵢ con z > z*ᵢ (z == quiebre queda ARRIBA).
 *
 * Mínimos cuadrados con sumas centradas por compartimento (x = z − z̄_j, y = P − P̄_j):
 *   Sxx_j = Σ x²,  Sxy_j = Σ x·y,  Syy_j = Σ y²
 *   independent   b_j = Sxy_j / Sxx_j                       RSS = Σ_j (Syy_j − Sxy_j² / Sxx_j)
 *   common        b = Σ_j Sxy_j / Σ_j Sxx_j                 RSS = Σ_j Syy_j − (Σ_j Sxy_j)² / Σ_j Sxx_j
 *   intercepto    a_j = P̄_j − b_j·z̄_j  (extrapolado a z = 0; para evaluar usar P̄_j + b_j·(z − z̄_j))
 * Densidad del fluido: ρ [g/cm³] = b [psi/m] / PSI_PER_M_PER_G_CM3 (= b [psi/ft] / 0,4335275); gradiente en psi/ft =
 * psi/m · 0,3048.
 *
 * Errores estándar (n = pruebas usadas, p = parámetros):
 *   p = 2·(k + 1) en independent;  p = (k + 1) + 1 = k + 2 en common
 *   common        σ² = RSS / (n − p);  SE(b) = σ / √(Σ_j Sxx_j)
 *   independent   σ_j² = RSS_j / (n_j − 2);  SE(b_j) = σ_j / √Sxx_j   (NaN si n_j ≤ 2)
 *   SE(ρ) = SE(b) / PSI_PER_M_PER_G_CM3
 * Salto de presión entre el compartimento j (arriba) y j + 1 (abajo), evaluado en la profundidad del quiebre z_s
 * = punto medio entre la última prueba de arriba y la primera de abajo:
 *   ΔP = P̂_{j+1}(z_s) − P̂_j(z_s)
 *   common        las rectas son paralelas: ΔP = (P̄_{j+1} − P̄_j) − b·(z̄_{j+1} − z̄_j), independiente de z_s;
 *                 Var(ΔP) = σ²·(1/n_j + 1/n_{j+1} + (z̄_{j+1} − z̄_j)² / Σ_j Sxx_j)   (b es ortogonal a los P̄_j)
 *   independent   Var(ΔP) = Σ_{i ∈ {j, j+1}} σ_i²·(1/n_i + (z_s − z̄_i)² / Sxx_i)   (extrapolación de ambas rectas)
 * Un ΔP significativo y positivo (la presión crece más de lo que explica el gradiente) es la firma de un sello entre
 * compartimentos (o de sobrepresión escalonada, o de supercarga: el motor no las distingue).
 *
 * Selección del número de quiebres (BIC de Schwarz, con errores gaussianos de varianza desconocida):
 *   BIC = n · ln(RSS / n) + p · ln(n)         (menor es mejor)
 * Piso numérico: RSS / n se acota inferiormente por (1e-3 psi)² (resolución típica de un sensor de cuarzo ≈ 0,01 psi),
 * así un ajuste exacto (RSS = 0, datos sintéticos) da un BIC finito y no «premia» infinitamente a modelos más
 * flexibles. Con n = 0 el BIC se informa como 0 (sin datos).
 * Con solo BIC se sobresegmenta cuando hay curvatura (gradiente local creciente, no un salto): cada quiebre extra
 * «explica» un poco de curvatura. Por eso se exige una mejora mínima ΔBIC = BIC(k) − BIC(k + 1) ≥ 10 (evidencia
 * «muy fuerte» en la escala de Kass y Raftery). La selección es SECUENCIAL: se parte de k = 0 y se acepta k + 1 solo si
 * mejora al k aceptado en ≥ minDeltaBic; al primer rechazo se detiene (aunque k + 2 mejorara más: es una regla
 * conservadora a propósito, la usuaria puede subir los quiebres a mano).
 *
 * Búsqueda: para cada k = 0..maxBreaks se evalúan TODAS las combinaciones de k quiebres entre pruebas de profundidad
 * distinta, con al menos `minPoints` pruebas por compartimento (en independent, además, cada compartimento debe tener
 * al menos dos profundidades distintas). Con sumas prefijas cada combinación cuesta O(k); el número de combinaciones
 * es C(n − (k+1)·minPoints + k, k), y si la suma sobre k supera `maxCombos` se reduce maxBreaks automáticamente
 * (y se informa), de modo que nunca bloquea la interfaz.
 *
 * Quiebres inválidos en `fitCompartments` (se descartan y se informan en `invalidBreaks`): se aplican en orden de
 * profundidad y, mientras exista un compartimento vacío (sin pruebas: quiebre por encima de la primera prueba, por
 * debajo de la última o dos quiebres sin pruebas entre medio) o, solo en independent, degenerado (una prueba o todas a
 * la misma profundidad: no define una recta), se elimina el quiebre que lo limita por arriba (el de abajo si es el
 * primero) y se vuelve a evaluar. Los quiebres duplicados o no finitos también se descartan. En common los
 * compartimentos con una sola profundidad son válidos (solo aportan su intercepto).
 *
 * Referencias:
 * - Schlumberger (2006), "Fundamentals of Formation Testing", cap. 4 (gradientes de fluido, compartimentos y sellos
 *   por saltos de presión entre rectas de igual gradiente, gráficos de exceso de presión).
 * - Schwarz, G. (1978), "Estimating the dimension of a model", The Annals of Statistics 6(2):461-464 (criterio BIC).
 * - Kass, R.E. y Raftery, A.E. (1995), "Bayes factors", J. American Statistical Association 90(430):773-795
 *   (ΔBIC > 10 = evidencia «muy fuerte»).
 * - Draper y Smith (1998), "Applied Regression Analysis", 3.ª ed. (mínimos cuadrados, errores estándar y
 *   variables indicadoras: ordenadas distintas con pendiente común, el modelo 'common').
 */
import {
  PSI_PER_M_PER_G_CM3,
  classifyFluidByDensity,
  type FluidKind,
  type FluidSuggestion,
} from './pressure';

export type CompartmentMode = 'common' | 'independent';

/** Metros por pie. */
const M_PER_FT = 0.3048;
/** Piso de RSS/n para el BIC: (1e-3 psi)². Ver la cabecera. */
export const COMPARTMENT_BIC_MSE_FLOOR = 1e-6;
/** Mejora mínima de BIC para aceptar un quiebre más (evidencia «muy fuerte», Kass y Raftery 1995). */
export const DEFAULT_MIN_DELTA_BIC = 10;
/** Quiebres máximos por defecto en la búsqueda. */
export const DEFAULT_MAX_BREAKS = 3;
/** Pruebas mínimas por compartimento por defecto. */
export const DEFAULT_MIN_POINTS = 3;
/** Tope de combinaciones evaluadas (suma sobre k) antes de reducir maxBreaks. */
export const DEFAULT_MAX_COMBOS = 4e6;

export interface Compartment {
  /** Posición del compartimento de arriba hacia abajo (0 = el más somero). */
  index: number;
  /** Profundidad (m) de la primera y la última prueba del compartimento. */
  topM: number;
  baseM: number;
  n: number;
  /** Índices en los arrays de entrada originales, ordenados por profundidad (estable). */
  indices: number[];
  /** Gradiente de presión (psi/m y psi/ft) y su error estándar; NaN si no está definido (ver cabecera). */
  gradientPsiPerM: number;
  gradientPsiPerFt: number;
  gradientSePsiPerM: number;
  gradientSePsiPerFt: number;
  /** Densidad del fluido (g/cm³) y su error estándar. */
  densityGPerCm3: number;
  densitySeGPerCm3: number;
  /** Intercepto P(z = 0) de la recta (psi). Para evaluar usar `compartmentPressureAt`. */
  interceptPsi: number;
  /** Centroide (z̄, P̄) del compartimento: la recta pasa por él. */
  zMeanM: number;
  pMeanPsi: number;
  /** √(RSS_j / n_j) del compartimento (psi). */
  rmsPsi: number;
  /** Fluido sugerido por la densidad (null si no es física) y el detalle de `classifyFluidByDensity`. */
  fluid: FluidKind | null;
  fluidSuggestion: FluidSuggestion;
}

export interface PressureJump {
  /** Compartimento de arriba (`index`); el de abajo es `aboveIndex + 1`. */
  aboveIndex: number;
  /** Punto medio entre la última prueba de arriba y la primera de abajo (m). */
  depthM: number;
  /** P̂_abajo(z_s) − P̂_arriba(z_s) en psi. */
  deltaPsi: number;
  /** Error estándar de ΔP (psi); NaN si no se puede estimar (n ≤ p, o n_j ≤ 2 en independent). */
  deltaSePsi: number;
}

export interface InvalidBreak {
  depthM: number;
  reason: 'not-finite' | 'duplicate' | 'empty-compartment' | 'degenerate-compartment';
}

export interface CommonGradient {
  gradientPsiPerM: number;
  gradientPsiPerFt: number;
  gradientSePsiPerM: number;
  gradientSePsiPerFt: number;
  densityGPerCm3: number;
  densitySeGPerCm3: number;
  fluid: FluidKind | null;
  fluidSuggestion: FluidSuggestion;
}

export interface CompartmentFit {
  mode: CompartmentMode;
  /** Quiebres válidos usados (m), ascendentes, tal como se pidieron (z == quiebre queda arriba). */
  breaksM: number[];
  /** Quiebres pedidos que se descartaron, con el motivo. */
  invalidBreaks: InvalidBreak[];
  compartments: Compartment[];
  /** Un salto por cada par de compartimentos vecinos (compartments.length − 1). */
  jumps: PressureJump[];
  /** Gradiente compartido (solo en 'common' con ≥ 1 compartimento; null en independent). */
  common: CommonGradient | null;
  /** Suma de cuadrados de residuos (psi²). */
  rss: number;
  /** √(RSS / n) (psi). */
  rmsPsi: number;
  /** √(RSS / (n − p)) (psi); NaN si n ≤ p. */
  sigmaPsi: number;
  /** Parámetros del modelo p (ver cabecera). */
  nParams: number;
  bic: number;
  /** Pruebas usadas. */
  n: number;
  /** Índices originales descartados por z o P no finitos. */
  discardedIndices: number[];
}

export interface BreakCountResult {
  k: number;
  fit: CompartmentFit;
  bic: number;
}

export interface SuggestOptions {
  mode: CompartmentMode;
  /** Quiebres máximos a probar (por defecto 3). */
  maxBreaks?: number;
  /** Pruebas mínimas por compartimento (por defecto 3, mínimo 2). */
  minPoints?: number;
  /** Mejora mínima de BIC para aceptar un quiebre más (por defecto 10). */
  minDeltaBic?: number;
  /** Tope de combinaciones evaluadas antes de reducir maxBreaks (por defecto 4e6). */
  maxCombos?: number;
}

export interface CompartmentSuggestion {
  /** Ajuste del k seleccionado. */
  best: CompartmentFit;
  selectedK: number;
  /** Mejor ajuste de cada k factible (0..maxBreaksSearched), en orden creciente de k. */
  byBreakCount: BreakCountResult[];
  maxBreaksRequested: number;
  /** maxBreaks efectivamente buscado (≤ el pedido). */
  maxBreaksSearched: number;
  /** true si se redujo maxBreaks para respetar `maxCombos`. */
  reducedMaxBreaks: boolean;
  /** Combinaciones de quiebres evaluadas en total. */
  combosEvaluated: number;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Preparación de datos                                                                                          */
/* ------------------------------------------------------------------------------------------------------------- */

interface Sorted {
  z: Float64Array;
  p: Float64Array;
  /** Índice original de cada punto ordenado. */
  orig: Int32Array;
  discarded: number[];
}

function prepare(z: ArrayLike<number>, p: ArrayLike<number>): Sorted {
  const len = Math.min(z.length, p.length);
  const keep: number[] = [];
  const discarded: number[] = [];
  for (let i = 0; i < len; i++) {
    if (Number.isFinite(z[i]) && Number.isFinite(p[i])) keep.push(i);
    else discarded.push(i);
  }
  // Si los largos difieren, la cola sin pareja también se informa como descartada.
  for (let i = len; i < Math.max(z.length, p.length); i++) discarded.push(i);
  keep.sort((a, b) => z[a]! - z[b]! || a - b); // estable: empates por índice original
  const n = keep.length;
  const zs = new Float64Array(n);
  const ps = new Float64Array(n);
  const orig = new Int32Array(n);
  for (let j = 0; j < n; j++) {
    zs[j] = z[keep[j]!]!;
    ps[j] = p[keep[j]!]!;
    orig[j] = keep[j]!;
  }
  return { z: zs, p: ps, orig, discarded };
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Ajuste con quiebres dados                                                                                     */
/* ------------------------------------------------------------------------------------------------------------- */

/** Límites [a, b) de los compartimentos de la serie ordenada para quiebres ascendentes. */
function segmentBounds(z: Float64Array, breaks: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let a = 0;
  for (const br of breaks) {
    let b = a;
    while (b < z.length && z[b]! <= br) b++;
    out.push([a, b]);
    a = b;
  }
  out.push([a, z.length]);
  return out;
}

function bicOf(rss: number, n: number, nParams: number): number {
  if (n <= 0) return 0;
  const mse = Math.max(rss / n, COMPARTMENT_BIC_MSE_FLOOR);
  return n * Math.log(mse) + nParams * Math.log(n);
}

interface SegStat {
  a: number;
  b: number;
  n: number;
  zMean: number;
  pMean: number;
  sxx: number;
  sxy: number;
  syy: number;
}

function segStat(s: Sorted, a: number, b: number): SegStat {
  const m = b - a;
  let sz = 0;
  let sp = 0;
  for (let i = a; i < b; i++) {
    sz += s.z[i]!;
    sp += s.p[i]!;
  }
  const zMean = m > 0 ? sz / m : NaN;
  const pMean = m > 0 ? sp / m : NaN;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = a; i < b; i++) {
    const dx = s.z[i]! - zMean;
    const dy = s.p[i]! - pMean;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  return { a, b, n: m, zMean, pMean, sxx, sxy, syy };
}

function fitSorted(s: Sorted, breaksIn: readonly number[], mode: CompartmentMode): CompartmentFit {
  const invalid: InvalidBreak[] = [];
  // 1) quiebres finitos, ordenados, sin duplicados
  const sortedBreaks: number[] = [];
  for (const br of [...breaksIn].sort((x, y) => x - y)) {
    if (!Number.isFinite(br)) invalid.push({ depthM: br, reason: 'not-finite' });
    else if (sortedBreaks.length > 0 && sortedBreaks[sortedBreaks.length - 1] === br) invalid.push({ depthM: br, reason: 'duplicate' });
    else sortedBreaks.push(br);
  }
  // 2) descartar quiebres que dejan compartimentos vacíos o degenerados (regla en la cabecera)
  const breaks = sortedBreaks;
  let bounds = segmentBounds(s.z, breaks);
  while (breaks.length > 0) {
    let bad = -1;
    let reason: InvalidBreak['reason'] = 'empty-compartment';
    for (let j = 0; j < bounds.length; j++) {
      const [a, b] = bounds[j]!;
      if (b === a) {
        bad = j;
        reason = 'empty-compartment';
        break;
      }
      if (mode === 'independent' && s.z[b - 1] === s.z[a]) {
        bad = j;
        reason = 'degenerate-compartment';
        break;
      }
    }
    if (bad < 0) break;
    const drop = bad > 0 ? bad - 1 : 0;
    invalid.push({ depthM: breaks[drop]!, reason });
    breaks.splice(drop, 1);
    bounds = segmentBounds(s.z, breaks);
  }

  const n = s.z.length;
  const stats = bounds.filter(([a, b]) => b > a).map(([a, b]) => segStat(s, a, b));
  const nC = stats.length;
  const nParams = n === 0 ? 0 : mode === 'common' ? nC + 1 : 2 * nC;

  // pendientes
  let sxxW = 0;
  let sxyW = 0;
  for (const g of stats) {
    sxxW += g.sxx;
    sxyW += g.sxy;
  }
  const commonSlope = sxxW > 0 ? sxyW / sxxW : NaN;
  const slopes = stats.map((g) => (mode === 'common' ? commonSlope : g.sxx > 0 ? g.sxy / g.sxx : NaN));

  // residuos por compartimento (segundo recorrido: RSS ≥ 0 por construcción)
  const rssJ = stats.map((g, j) => {
    const b = slopes[j]!;
    let r = 0;
    for (let i = g.a; i < g.b; i++) {
      const res = s.p[i]! - g.pMean - (Number.isFinite(b) ? b * (s.z[i]! - g.zMean) : 0);
      r += res * res;
    }
    return r;
  });
  const rss = rssJ.reduce((acc, v) => acc + v, 0);
  const dof = n - nParams;
  const sigma2 = dof > 0 ? rss / dof : NaN;

  const commonSe = mode === 'common' && sxxW > 0 ? Math.sqrt(sigma2 / sxxW) : NaN;

  const compartments: Compartment[] = stats.map((g, j) => {
    const slope = slopes[j]!;
    let se = commonSe;
    if (mode === 'independent') se = g.n > 2 && g.sxx > 0 ? Math.sqrt(rssJ[j]! / (g.n - 2) / g.sxx) : NaN;
    const density = slope / PSI_PER_M_PER_G_CM3;
    const fluidSuggestion = classifyFluidByDensity(density);
    const indices: number[] = [];
    for (let i = g.a; i < g.b; i++) indices.push(s.orig[i]!);
    return {
      index: j,
      topM: s.z[g.a]!,
      baseM: s.z[g.b - 1]!,
      n: g.n,
      indices,
      gradientPsiPerM: slope,
      gradientPsiPerFt: slope * M_PER_FT,
      gradientSePsiPerM: se,
      gradientSePsiPerFt: se * M_PER_FT,
      densityGPerCm3: density,
      densitySeGPerCm3: se / PSI_PER_M_PER_G_CM3,
      interceptPsi: g.pMean - slope * g.zMean,
      zMeanM: g.zMean,
      pMeanPsi: g.pMean,
      rmsPsi: Math.sqrt(rssJ[j]! / g.n),
      fluid: fluidSuggestion.fluid,
      fluidSuggestion,
    };
  });

  const jumps: PressureJump[] = [];
  for (let j = 0; j + 1 < stats.length; j++) {
    const up = stats[j]!;
    const dn = stats[j + 1]!;
    const zs = (s.z[up.b - 1]! + s.z[dn.a]!) / 2;
    let delta: number;
    let se: number;
    if (mode === 'common') {
      const dz = dn.zMean - up.zMean;
      delta = dn.pMean - up.pMean - commonSlope * dz;
      se = sxxW > 0 ? Math.sqrt(sigma2 * (1 / up.n + 1 / dn.n + (dz * dz) / sxxW)) : NaN;
    } else {
      const bu = slopes[j]!;
      const bd = slopes[j + 1]!;
      delta = dn.pMean + bd * (zs - dn.zMean) - (up.pMean + bu * (zs - up.zMean));
      const variance = (g: SegStat, k: number): number =>
        g.n > 2 && g.sxx > 0 ? (rssJ[k]! / (g.n - 2)) * (1 / g.n + ((zs - g.zMean) * (zs - g.zMean)) / g.sxx) : NaN;
      se = Math.sqrt(variance(up, j) + variance(dn, j + 1));
    }
    jumps.push({ aboveIndex: j, depthM: zs, deltaPsi: delta, deltaSePsi: se });
  }

  let common: CommonGradient | null = null;
  if (mode === 'common' && nC > 0) {
    const sug = classifyFluidByDensity(commonSlope / PSI_PER_M_PER_G_CM3);
    common = {
      gradientPsiPerM: commonSlope,
      gradientPsiPerFt: commonSlope * M_PER_FT,
      gradientSePsiPerM: commonSe,
      gradientSePsiPerFt: commonSe * M_PER_FT,
      densityGPerCm3: commonSlope / PSI_PER_M_PER_G_CM3,
      densitySeGPerCm3: commonSe / PSI_PER_M_PER_G_CM3,
      fluid: sug.fluid,
      fluidSuggestion: sug,
    };
  }

  return {
    mode,
    breaksM: breaks,
    invalidBreaks: invalid,
    compartments,
    jumps,
    common,
    rss,
    rmsPsi: n > 0 ? Math.sqrt(rss / n) : 0,
    sigmaPsi: dof > 0 ? Math.sqrt(sigma2) : NaN,
    nParams,
    bic: bicOf(rss, n, nParams),
    n,
    discardedIndices: s.discarded,
  };
}

/**
 * Ajusta compartimentos con quiebres dados (profundidades en m). Ordena por profundidad (estable), descarta pruebas con
 * z o P no finitos y devuelve el ajuste completo (ver `CompartmentFit`). Una profundidad de quiebre asigna a «abajo»
 * los puntos con z > quiebre. Los quiebres inválidos se descartan y se informan (regla en la cabecera del archivo).
 */
export function fitCompartments(
  z: ArrayLike<number>,
  p: ArrayLike<number>,
  breakDepthsM: readonly number[],
  mode: CompartmentMode,
): CompartmentFit {
  return fitSorted(prepare(z, p), breakDepthsM, mode);
}

/** Presión (psi) de la recta del compartimento a la profundidad z (m): P̄ + b·(z − z̄). NaN si la pendiente no está definida. */
export function compartmentPressureAt(c: Pick<Compartment, 'pMeanPsi' | 'zMeanM' | 'gradientPsiPerM'>, zM: number): number {
  return c.pMeanPsi + c.gradientPsiPerM * (zM - c.zMeanM);
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Búsqueda exhaustiva                                                                                           */
/* ------------------------------------------------------------------------------------------------------------- */

/** Número de formas de elegir k quiebres con ≥ m puntos por compartimento (cota superior de las combinaciones válidas). */
function comboBound(n: number, k: number, m: number): number {
  const top = n - (k + 1) * m + k;
  if (top < k) return 0;
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (top - k + i)) / i;
  return c;
}

interface SearchResult {
  /** Posición (índice ordenado del primer punto del compartimento de abajo) de cada quiebre. */
  positions: number[];
  rss: number;
}

/**
 * Mejor conjunto de k quiebres para k = 0..kMax por sumas prefijas. Devuelve por k el mejor o null si no hay
 * combinación válida, y el total de combinaciones evaluadas.
 */
function searchBreaks(
  s: Sorted,
  kMax: number,
  minPoints: number,
  mode: CompartmentMode,
): { best: Array<SearchResult | null>; evaluated: number } {
  const n = s.z.length;
  // centrado global para estabilidad numérica de las sumas prefijas
  let zm = 0;
  let pm = 0;
  for (let i = 0; i < n; i++) {
    zm += s.z[i]!;
    pm += s.p[i]!;
  }
  zm /= Math.max(n, 1);
  pm /= Math.max(n, 1);
  const SX = new Float64Array(n + 1);
  const SY = new Float64Array(n + 1);
  const SXX = new Float64Array(n + 1);
  const SXY = new Float64Array(n + 1);
  const SYY = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const x = s.z[i]! - zm;
    const y = s.p[i]! - pm;
    SX[i + 1] = SX[i]! + x;
    SY[i + 1] = SY[i]! + y;
    SXX[i + 1] = SXX[i]! + x * x;
    SXY[i + 1] = SXY[i]! + x * y;
    SYY[i + 1] = SYY[i]! + y * y;
  }
  const cand: number[] = [];
  for (let j = 1; j < n; j++) if (s.z[j]! > s.z[j - 1]!) cand.push(j);

  const best: Array<SearchResult | null> = new Array(kMax + 1).fill(null);
  let evaluated = 0;

  // estadísticos centrados del tramo [a, b) a partir de las sumas prefijas
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  const seg = (a: number, b: number): void => {
    const m = b - a;
    const sx = SX[b]! - SX[a]!;
    const sy = SY[b]! - SY[a]!;
    sxx = SXX[b]! - SXX[a]! - (sx * sx) / m;
    sxy = SXY[b]! - SXY[a]! - (sx * sy) / m;
    syy = SYY[b]! - SYY[a]! - (sy * sy) / m;
  };

  const chosen: number[] = [];
  const finish = (k: number, rss: number): void => {
    evaluated++;
    const cur = best[k];
    if (cur === null || rss < cur.rss) best[k] = { positions: chosen.slice(), rss };
  };

  // acc1/acc2/acc3: common → (Σ Sxx, Σ Sxy, Σ Syy); independent → acc1 = Σ RSS_j
  const rec = (k: number, start: number, left: number, acc1: number, acc2: number, acc3: number): void => {
    if (left === 0) {
      // último compartimento [start, n)
      if (n - start < minPoints) return;
      if (mode === 'independent' && !(s.z[n - 1]! > s.z[start]!)) return;
      seg(start, n);
      if (mode === 'common') {
        const tx = acc1 + sxx;
        const ty = acc2 + sxy;
        const tz = acc3 + syy;
        finish(k, Math.max(0, tx > 0 ? tz - (ty * ty) / tx : tz));
      } else {
        finish(k, Math.max(0, acc1 + (sxx > 0 ? syy - (sxy * sxy) / sxx : syy)));
      }
      return;
    }
    for (const c of cand) {
      if (c - start < minPoints) continue;
      if (c > n - minPoints * left) break;
      if (mode === 'independent' && !(s.z[c - 1]! > s.z[start]!)) continue;
      seg(start, c);
      chosen.push(c);
      if (mode === 'common') rec(k, c, left - 1, acc1 + sxx, acc2 + sxy, acc3 + syy);
      else rec(k, c, left - 1, acc1 + Math.max(0, sxx > 0 ? syy - (sxy * sxy) / sxx : syy), 0, 0);
      chosen.pop();
    }
  };

  for (let k = 0; k <= kMax; k++) {
    if (n < (k + 1) * minPoints) break;
    rec(k, 0, k, 0, 0, 0);
  }
  return { best, evaluated };
}

/**
 * Sugiere compartimentos: busca el mejor conjunto de k = 0..maxBreaks quiebres (exhaustivo, sumas prefijas) y elige k
 * por BIC con la regla secuencial ΔBIC ≥ minDeltaBic (ver la cabecera). Los quiebres sugeridos son el punto medio entre
 * pruebas vecinas de profundidad distinta; la usuaria puede editarlos y reajustar con `fitCompartments`.
 * Con menos de 2·minPoints pruebas válidas devuelve k = 0 sin error.
 */
export function suggestCompartments(
  z: ArrayLike<number>,
  p: ArrayLike<number>,
  opts: SuggestOptions,
): CompartmentSuggestion {
  const mode = opts.mode;
  const orDefault = (v: number | undefined, d: number) => (v === undefined || Number.isNaN(v) ? d : v);
  const minPoints = Math.max(2, Math.floor(orDefault(opts.minPoints, DEFAULT_MIN_POINTS)));
  const requested = Math.max(0, Math.floor(orDefault(opts.maxBreaks, DEFAULT_MAX_BREAKS)));
  const minDeltaBic = orDefault(opts.minDeltaBic, DEFAULT_MIN_DELTA_BIC);
  const maxCombos = orDefault(opts.maxCombos, DEFAULT_MAX_COMBOS);
  const s = prepare(z, p);
  const n = s.z.length;

  // k máximo factible por tamaño y por tope de combinaciones (cota C(n − (k+1)·m + k, k), sumada sobre k)
  let kMax = 0;
  let total = 1;
  for (let k = 1; k <= requested; k++) {
    if (n < (k + 1) * minPoints) break;
    total += comboBound(n, k, minPoints);
    if (total > maxCombos) break;
    kMax = k;
  }
  const feasibleCap = Math.min(requested, Math.max(0, Math.floor(n / minPoints) - 1));
  const reduced = kMax < feasibleCap;

  const { best, evaluated } = searchBreaks(s, kMax, minPoints, mode);

  const byBreakCount: BreakCountResult[] = [];
  for (let k = 0; k <= kMax; k++) {
    const r = best[k];
    if (!r) break;
    const breaks = r.positions.map((j) => {
      const lo = s.z[j - 1]!;
      const hi = s.z[j]!;
      const mid = (lo + hi) / 2;
      return mid >= hi || mid <= lo ? lo : mid; // dos profundidades adyacentes en coma flotante
    });
    const fit = fitSorted(s, breaks, mode);
    byBreakCount.push({ k, fit, bic: fit.bic });
  }
  if (byBreakCount.length === 0) {
    // menos de minPoints pruebas: un único compartimento con lo que haya
    const fit0 = fitSorted(s, [], mode);
    byBreakCount.push({ k: 0, fit: fit0, bic: fit0.bic });
  }

  let sel = 0;
  while (sel + 1 < byBreakCount.length && byBreakCount[sel]!.bic - byBreakCount[sel + 1]!.bic >= minDeltaBic) sel++;

  return {
    best: byBreakCount[sel]!.fit,
    selectedK: byBreakCount[sel]!.k,
    byBreakCount,
    maxBreaksRequested: requested,
    maxBreaksSearched: kMax,
    reducedMaxBreaks: reduced,
    combosEvaluated: evaluated,
  };
}
