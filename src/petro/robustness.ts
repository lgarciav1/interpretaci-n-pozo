/**
 * ¿QUÉ TENDRÍA QUE PASAR? — búsqueda del cambio más plausible que da vuelta una conclusión de interpretación.
 *
 * Motor puro (sin UI, sin estado, sin acceso al motor de la app): trabaja sobre una caja negra SÍNCRONA
 *   evaluate(values) → metrics
 * donde `values` son los valores físicos de los parámetros de interpretación (en el orden de `dims`) y `metrics` las
 * métricas del Sumario por zona (pay neto, Sw, φ, h·φ·Sh…). Las métricas son funciones ESCALONADAS de los parámetros
 * (el pay neto cambia de a muestras de 0,1524 m), así que no hay derivadas: todo se hace con el predicado exacto.
 *
 * PROBLEMA (norma mínima en unidades de incertidumbre)
 *   x_i = (θ_i − θ_i⁰) / σ_i                       desplazamiento de cada parámetro en σ
 *   x* = argmin ‖x‖₂   sujeto a   ¬C(θ(x)),   lo_i ≤ x_i ≤ hi_i       (lo_i = (min_i − θ_i⁰)/σ_i, hi_i = (max_i − θ_i⁰)/σ_i)
 *   r* = ‖x*‖₂  es el «margen» de la conclusión C, en σ. Cuanto mayor, más robusta; es el radio de robustez del
 *   análisis info-gap (Ben-Haim 2006) con un conjunto de incertidumbre elipsoidal U(α) = {θ : ‖x(θ)‖ ≤ α}.
 *   Con priors gaussianos independientes, Φ(−r*) aproxima la probabilidad de que la conclusión se dé vuelta cuando la
 *   frontera es plana (índice de confiabilidad de Hasofer y Lind 1974; ver `flipProbability`).
 *
 * MÉTODO (determinista, sin Math.random; todas las evaluaciones pasan por el predicado exacto)
 *   1. Ejes. Para cada dimensión y signo se rastrea la recta ±eᵢ con una grilla geométrica (0,5; 1; 2; 4… σ, hasta
 *      min(cota física, R·min(√d, 2))) y se biseca entre el último punto que cumple y el primero que da vuelta
 *      (hasta ≈ 5 % del radio; el pulido final afina a tol). Resulta el intercepto rᵢ del «tornado de cuánto hace
 *      falta». Sin vuelta dentro del alcance, el peso 1/rᵢ se acota por 1/alcance.
 *   2. Combinación. Si la frontera fuera el hiperplano Σ sᵢ·xᵢ/rᵢ = 1 (sᵢ = signo de menor intercepto), el punto de
 *      norma mínima es  xᵢ* = sᵢ·(1/rᵢ) / Σⱼ(1/rⱼ²)  y  r* = (Σⱼ rⱼ⁻²)^(−1/2). Se prueba esa dirección y la de
 *      LLENADO POR AGUA con cotas (xᵢ = min(capᵢ, λ·|wᵢ|), que respeta las cotas físicas; los ejes que se cierran en
 *      su cota sin dar vuelta entran con peso 1/cota) a radio R, o sea un poco por encima del 0,9·R que pide el
 *      criterio de «robusta»; si no dan vuelta, direcciones vecinas (±δ·eᵢ).
 *   3. Abanico determinista de direcciones (72 en 2D, 60 en 3D o más: círculo, espiral de Fibonacci o gaussianas de
 *      semilla fija) con UN solo chequeo cada una justo por debajo del mejor radio (o a R). Encuentra regiones de
 *      vuelta que ningún eje toca (esquinas, uniones de semiplanos). Límite: una región acotada también en el
 *      sentido radial (un «parche» más angosto que la distancia al mejor radio) puede no tocarse con un punto.
 *   4. Si nada dio vuelta: sondeo de esquinas (±1,…,±1)/√d a radio R (todas si d ≤ 6; 64 combinaciones de una
 *      secuencia pseudoaleatoria de semilla fija si d > 6).
 *   5. Refinamiento local por patrones desde el mejor punto y, con otra dirección, desde los 1 o 2 mejores ejes:
 *      se perturba la dirección con ±δ·eᵢ, se prueba un solo punto justo por debajo del radio actual y, solo si da
 *      vuelta, se acota la frontera (retroceso exponencial + bisección). Si ninguna perturbación mejora, δ se divide
 *      por 2 (de 0,3 hasta 0,04).
 *   6. Pulido del mejor punto sobre su propio rayo hasta tol.
 *
 * GARANTÍAS (qué sí y qué no)
 *   - El punto devuelto da vuelta el predicado EXACTO (`holds(metrics) === false`) y está a distancia radial ≤ tol
 *     de un punto de su mismo rayo que cumple la conclusión (si el predicado es monótono sobre el rayo, ≤ tol de la
 *     frontera).
 *   - El radio es una COTA SUPERIOR de r* (la distancia mínima real a la región de vuelta), no el mínimo global:
 *     cuando la frontera no es lineal o es escalonada puede quedar por encima. Es exacto salvo tolerancia para
 *     fronteras lineales SIN cotas activas: radio en [r*, r* + ≈ 2·tol] (60-120 casos aleatorios por tamaño, 2 a 8
 *     dimensiones, σ y signos distintos: error máximo 0,026 σ con tol = 0,02). Con varias cotas físicas activas el
 *     error puede ser mayor: en 2D sigue exacto, pero con 4-8 dimensiones una revisión independiente (48 000 casos)
 *     halló 13 por encima de 0,06 σ y un máximo de 0,34 σ (r* = 2,44, radio 2,78); con uniones de semiplanos en 4-8
 *     dimensiones, hasta 0,9 σ en casos aislados. Contra una grilla
 *     fina en 2D con un contador de pay escalonado, el error medido fue ≤ 0,02 σ; con regiones en esquina o
 *     uniones de semiplanos que ningún eje toca, ≤ 0,1 σ (tests).
 *   - `robust` significa «no se encontró vuelta con radio ≤ maxRadius». Con un predicado booleano no hay gradiente y
 *     la detección cerca de R no está garantizada: en fronteras lineales con cotas anchas el método encontró todas
 *     las vueltas hasta ≈ 0,85·R con 2-3 parámetros y hasta ≈ 0,75·R (3 σ con R = 4) con 6-8 (a partir de ahí se
 *     pierden varias). Si las cotas físicas cierran todos los ejes antes de que alguno dé vuelta solo (hay que
 *     combinarlos sin información previa), pueden perderse vueltas desde ≈ 0,6·R (2,3 σ con 6-8 parámetros). Con
 *     R = 4 σ nada de esto cambia la clase (robusta desde 2 σ) salvo en ese caso límite.
 *   - Determinista: dos corridas con la misma entrada dan el mismo resultado.
 *   - Costo medido (frontera lineal aleatoria, mediana / máximo): 2 parámetros 135 / 225 evaluaciones, 3 → 165 / 300,
 *     6 → 270 / 390, 8 → 345 / 510. `budget` (600 por defecto) limita; con 8 parámetros y cotas muy cerradas
 *     puede agotarse y el resultado vuelve como `budget` con el mejor parcial.
 *   - Restricción conjunta grClean < grShale (Vsh): ver `robustnessPriors.ts`; el motor no conoce las claves.
 *
 * Unidades: las que use quien llama (el motor es agnóstico). σ, min, max y base en las mismas unidades físicas.
 *
 * Referencias: Ben-Haim, Y. (2006). Info-Gap Decision Theory, 2.ª ed., Academic Press. Hasofer, A. M. y Lind, N. C.
 * (1974). Exact and invariant second-moment code format. J. Eng. Mech. Div. ASCE 100(EM1), 111–121.
 */

export interface RobustDim {
  /** Clave del parámetro (opaca para el motor). */
  key: string;
  /** Valor actual (unidades físicas). */
  base: number;
  /** Incertidumbre 1σ en unidades físicas (> 0). */
  sigma: number;
  /** Cota física inferior (unidades físicas). */
  min: number;
  /** Cota física superior. */
  max: number;
}

export interface RobustOptions {
  /** Radio máximo en σ; más allá se declara «robusta». Por defecto 4. */
  maxRadius?: number;
  /** Tolerancia de la frontera en σ. Por defecto 0,02. */
  tol?: number;
  /** Máximo de evaluaciones. Por defecto 600. */
  budget?: number;
  /** Progreso: se llama después de cada evaluación. */
  onProgress?: (p: { evaluations: number; bestRadius: number }) => void;
  /** Cancelación cooperativa: se consulta antes de cada evaluación. */
  shouldStop?: () => boolean;
}

export interface RobustResult {
  /**
   * flipped: se encontró un punto que da vuelta la conclusión; robust: no se da vuelta dentro de maxRadius y de las
   * cotas; already: la conclusión no se cumple en la base; budget/cancelled: mejor resultado parcial.
   */
  status: 'flipped' | 'robust' | 'already' | 'budget' | 'cancelled';
  /** ‖x‖₂ en σ del punto encontrado (Infinity si no hay punto: robust, o parcial sin vuelta). 0 si `already`. */
  radius: number;
  /** Desplazamiento por dimensión, en σ (ceros si no hay punto). */
  x: number[];
  /** Valores físicos en ese punto (la base si no hay punto). */
  values: number[];
  /** Métricas evaluadas en ese punto (las de la base si no hay punto; null si se canceló antes de evaluar la base). */
  metrics: number[] | null;
  /** share = xᵢ²/‖x‖², ordenado de mayor a menor. Vacío si no hay punto. */
  contributions: { key: string; deltaSigma: number; share: number }[];
  evaluations: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Clasificación

/** Umbrales operativos del margen, en σ. */
export const ROBUSTNESS_THRESHOLDS = { fragile: 1, robust: 2 } as const;

/**
 * Clasifica el margen (radio de la vuelta, en σ).
 *   r < 1  → 'fragile'   (un cambio dentro de la incertidumbre habitual de un solo parámetro la da vuelta)
 *   1 ≤ r < 2 → 'moderate'
 *   r ≥ 2  → 'robust'    (hace falta salirse del ≈ 95 % de la incertidumbre de un parámetro, o varios a la vez)
 * `Infinity` es robusta. NaN y valores negativos se tratan como frágiles (no se puede afirmar robustez).
 */
export function robustnessClass(radius: number): 'fragile' | 'moderate' | 'robust' {
  if (!(radius >= ROBUSTNESS_THRESHOLDS.fragile)) return 'fragile';
  if (radius < ROBUSTNESS_THRESHOLDS.robust) return 'moderate';
  return 'robust';
}

/**
 * Índice COMPARATIVO Φ(−r) ∈ [0, 0,5]: la probabilidad de que la conclusión se dé vuelta SOLO bajo supuestos que no
 * se cumplen en la práctica (frontera plana a distancia r, parámetros gaussianos independientes con los σ dados,
 * una única región de vuelta). NO es la probabilidad real de que cambie la conclusión: los σ son criterios de
 * práctica, puede haber varias regiones de vuelta, las cotas y los escalones alteran la frontera y no se consideran
 * correlaciones (a y m, Rw y temperatura…). Sirve para ordenar conclusiones entre sí (primer orden, índice de
 * confiabilidad de Hasofer y Lind). Φ(−1) = 0,159; Φ(−2) = 0,0228; Φ(−3) = 0,00135.
 * Se usa erfc de Abramowitz y Stegun 7.1.26 (error absoluto < 1,5·10⁻⁷).
 */
export function flipProbability(radius: number): number {
  if (!(radius >= 0)) return Number.NaN;
  if (radius === Infinity) return 0;
  const z = radius / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-z * z);
  return erfc / 2;
}

// ---------------------------------------------------------------------------------------------------------------
// Motor

class StopSignal extends Error {
  constructor(readonly reason: 'budget' | 'cancelled') {
    super(reason);
  }
}

interface Best {
  radius: number;
  x: number[];
  metrics: number[];
}

interface Ray {
  u: number[];
  /** Parámetro t en el que todas las componentes con movimiento quedan saturadas en su cota. */
  tSat: number;
  /** Norma máxima alcanzable sobre el rayo (la del punto saturado). */
  nMax: number;
}

const GRID_START = 0.5;
const GRID_RATIO = 2;
const EPS = 1e-12;

function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

function norm(x: readonly number[]): number {
  let s = 0;
  for (const v of x) s += v * v;
  return Math.sqrt(s);
}

/** PRNG de semilla fija (mulberry32) para el sondeo de esquinas con muchas dimensiones. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function search(
  evaluate: (values: number[]) => number[],
  dims: readonly RobustDim[],
  holdsOf: (baseMetrics: number[]) => (metrics: number[]) => boolean,
  opts: RobustOptions,
): RobustResult {
  let holds: (metrics: number[]) => boolean = () => true;
  const R = opts.maxRadius ?? 4;
  const tol = opts.tol ?? 0.02;
  const budget = opts.budget ?? 600;
  if (!(R > 0) || !Number.isFinite(R)) throw new RangeError('maxRadius debe ser un número positivo y finito.');
  if (!(tol > 0) || !Number.isFinite(tol)) throw new RangeError('tol debe ser un número positivo y finito.');
  if (!(budget >= 1)) throw new RangeError('budget debe ser al menos 1.');

  const d = dims.length;
  const reach = 3 * R; // ninguna búsqueda sale de ±3R: acota las dimensiones sin cota física
  const lo: number[] = [];
  const hi: number[] = [];
  dims.forEach((dim, i) => {
    if (!(dim.sigma > 0) || !Number.isFinite(dim.sigma) || !Number.isFinite(dim.base)) {
      throw new RangeError(`Dimensión '${dim.key}' (#${i}): sigma debe ser > 0 y base finita.`);
    }
    lo.push(Math.max(-reach, Math.min(0, (dim.min - dim.base) / dim.sigma)));
    hi.push(Math.min(reach, Math.max(0, (dim.max - dim.base) / dim.sigma)));
  });
  const baseValues = dims.map((dim) => dim.base);

  function valuesOf(x: readonly number[]): number[] {
    return dims.map((dim, i) => {
      const xi = x[i]!;
      if (xi === 0) return dim.base;
      let v = dim.base + dim.sigma * xi;
      if (v > dim.max && dim.base <= dim.max) v = dim.max; // solo corrige redondeo, no mueve una base fuera de cotas
      if (v < dim.min && dim.base >= dim.min) v = dim.min;
      return v;
    });
  }

  let evals = 0;
  const st: { best: Best | null; baseMetrics: number[] | null } = { best: null, baseMetrics: null };

  function ev(x: number[]): boolean {
    if (opts.shouldStop?.()) throw new StopSignal('cancelled');
    if (evals >= budget) throw new StopSignal('budget');
    evals++;
    const metrics = evaluate(valuesOf(x));
    const flipped = !holds(metrics);
    if (flipped) {
      const r = norm(x);
      if (r <= R && (!st.best || r < st.best.radius)) st.best = { radius: r, x: x.slice(), metrics };
    }
    opts.onProgress?.({ evaluations: evals, bestRadius: st.best ? st.best.radius : Infinity });
    return flipped;
  }

  function finish(status: RobustResult['status']): RobustResult {
    const b = st.best;
    if (!b) {
      return {
        status,
        radius: status === 'already' ? 0 : Infinity,
        x: new Array<number>(d).fill(0),
        values: baseValues.slice(),
        metrics: st.baseMetrics,
        contributions: [],
        evaluations: evals,
      };
    }
    const r2 = b.radius * b.radius;
    const contributions = dims
      .map((dim, i) => ({ key: dim.key, deltaSigma: b.x[i]!, share: r2 > 0 ? (b.x[i]! * b.x[i]!) / r2 : 0, i }))
      .sort((p, q) => q.share - p.share || p.i - q.i)
      .map(({ key, deltaSigma, share }) => ({ key, deltaSigma, share }));
    return { status, radius: b.radius, x: b.x.slice(), values: valuesOf(b.x), metrics: b.metrics, contributions, evaluations: evals };
  }

  // --- Rayos recortados por las cotas ---------------------------------------------------------------------------
  function clampAt(u: readonly number[], t: number): number[] {
    return u.map((ui, i) => Math.min(hi[i]!, Math.max(lo[i]!, t * ui)));
  }
  function makeRay(u: number[]): Ray {
    let tSat = 0;
    for (let i = 0; i < d; i++) {
      const ui = u[i]!;
      if (Math.abs(ui) <= EPS) continue;
      const cap = ui > 0 ? hi[i]! : -lo[i]!;
      tSat = Math.max(tSat, cap / Math.abs(ui));
    }
    return { u, tSat, nMax: norm(clampAt(u, tSat)) };
  }
  /** Punto del rayo con norma `rho` (o el punto saturado si `rho` supera la norma máxima alcanzable). */
  function pointAtRadius(ray: Ray, rho: number): number[] {
    if (rho >= ray.nMax) return clampAt(ray.u, ray.tSat);
    const direct = clampAt(ray.u, rho);
    if (norm(direct) >= rho - 1e-13) return direct; // ninguna cota activa
    let a = rho;
    let b = ray.tSat;
    for (let k = 0; k < 60; k++) {
      const mid = (a + b) / 2;
      if (norm(clampAt(ray.u, mid)) < rho) a = mid;
      else b = mid;
    }
    return clampAt(ray.u, b);
  }

  /** loR cumple la conclusión, hiR la da vuelta (sobre el mismo rayo): reduce el intervalo a ≤ tol. Devuelve hiR. */
  function bisect(ray: Ray, loR: number, hiR: number, relTol = 0): number {
    while (hiR - loR > Math.max(tol, relTol * hiR)) {
      const mid = (loR + hiR) / 2;
      if (ev(pointAtRadius(ray, mid))) hiR = mid;
      else loR = mid;
    }
    return hiR;
  }

  function grid(limit: number): number[] {
    const g: number[] = [];
    if (!(limit > EPS)) return g;
    for (let v = GRID_START; v < limit - 1e-9; v *= GRID_RATIO) g.push(v);
    g.push(limit);
    return g;
  }

  /**
   * Rastrea un rayo desde el origen hasta `limit` (σ). Devuelve el radio de la vuelta (tras bisecar; con `coarse` solo
   * hasta ≈ 5 % del radio, porque después se pule el mejor punto) o Infinity si no da vuelta, junto con el alcance
   * explorado (la cota física del rayo si se la alcanzó, si no `limit`).
   */
  function scanRay(u: number[], limit: number, coarse: boolean): { r: number; reach: number; capped: boolean } {
    const ray = makeRay(u);
    const top = Math.min(limit, ray.nMax);
    let prev = 0;
    for (const g of grid(top)) {
      if (ev(pointAtRadius(ray, g))) return { r: bisect(ray, prev, g, coarse ? 0.05 : 0), reach: g, capped: false };
      prev = g;
    }
    return { r: Infinity, reach: top, capped: ray.nMax <= limit };
  }

  interface Pt {
    radius: number;
    x: number[];
  }

  /**
   * Prueba un solo punto sobre el rayo `u`, un poco por debajo de `ref` (el mejor radio, o R si no hay mejor). Si da
   * vuelta, acota la frontera (con retroceso exponencial si `backoff`, o bisección desde el origen) y devuelve el
   * punto hallado; si no, null.
   */
  function tryImprove(u: number[], backoff: boolean, ref?: Pt): Pt | null {
    const ray = makeRay(u);
    const cur = ref ? ref.radius : st.best ? st.best.radius : Infinity;
    const top = Math.min(Number.isFinite(cur) ? cur - tol / 2 : R, ray.nMax);
    if (!(top > tol / 2)) return null;
    if (!ev(pointAtRadius(ray, top))) return null;
    let hiR = top;
    let loR = 0;
    if (backoff) {
      let step = tol;
      for (;;) {
        const cand = hiR - step;
        if (cand <= 0) break;
        if (ev(pointAtRadius(ray, cand))) {
          hiR = cand;
          step *= 2;
        } else {
          loR = cand;
          break;
        }
      }
    }
    hiR = bisect(ray, loR, hiR);
    const x = pointAtRadius(ray, hiR);
    return { radius: norm(x), x };
  }

  function unit(v: number[]): number[] | null {
    const n = norm(v);
    return n > EPS ? v.map((c) => c / n) : null;
  }

  /**
   * Dirección de mínima norma de la frontera lineal ajustada a los pesos (1/rᵢ con signo) con las cotas: llenado por
   * agua xᵢ = min(capᵢ, λ·|wᵢ|) con Σ|wᵢ|·xᵢ = 1, que se toma como dirección del rayo recortado.
   */
  function waterFillingDirection(w: number[]): number[] | null {
    const cap = w.map((wi, i) => (wi >= 0 ? hi[i]! : -lo[i]!));
    const aw = w.map(Math.abs);
    if (!aw.some((v, i) => v > EPS && cap[i]! > EPS)) return null;
    const total = (lam: number) => aw.reduce((sum, wi, i) => sum + wi * Math.min(cap[i]!, lam * wi), 0);
    let a = 0;
    let b = 1;
    while (total(b) < 1 && b < 1e12) b *= 2;
    if (total(b) < 1) return unit(w.map((wi, i) => Math.min(cap[i]!, 1e6 * Math.abs(wi)) * Math.sign(wi)));
    for (let k = 0; k < 80; k++) {
      const mid = (a + b) / 2;
      if (total(mid) < 1) a = mid;
      else b = mid;
    }
    return unit(w.map((wi, i) => Math.sign(wi) * Math.min(cap[i]!, b * Math.abs(wi))));
  }

  /** Abanico determinista de `count` direcciones sobre la esfera: círculo (2D), espiral de Fibonacci (3D), gaussianas de semilla fija (≥ 4D). */
  function fan(): number[][] {
    if (d === 2) {
      const n = 72;
      return Array.from({ length: n }, (_, k) => [Math.cos((2 * Math.PI * (k + 0.5)) / n), Math.sin((2 * Math.PI * (k + 0.5)) / n)]);
    }
    if (d === 3) {
      const n = 60;
      const golden = Math.PI * (3 - Math.sqrt(5));
      return Array.from({ length: n }, (_, k) => {
        const z = 1 - (2 * (k + 0.5)) / n;
        const rr = Math.sqrt(1 - z * z);
        return [rr * Math.cos(golden * k), rr * Math.sin(golden * k), z];
      });
    }
    const rnd = mulberry32(20261206);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    return Array.from({ length: 60 }, () => unit(Array.from({ length: d }, gauss)) ?? new Array<number>(d).fill(0));
  }

  /** Refinamiento local por patrones desde `start`: perturba la dirección con ±δ·eᵢ y acepta mejoras. */
  function refine(start: Pt, secondary: boolean): void {
    const cur: Pt = { radius: start.radius, x: start.x.slice() };
    let delta = 0.3;
    while (delta >= 0.04) {
      // un arranque secundario que tras el primer barrido sigue claramente por encima del mejor no promete: se abandona
      if (secondary && delta < 0.3 && st.best) {
        if (cur.radius > 1.15 * st.best.radius) return;
        if (dot(cur.x, st.best.x) / (cur.radius * st.best.radius) > 0.995) return; // ya cayó en la misma cuenca
      }
      let improved = false;
      for (let i = 0; i < d; i++) {
        for (const s of [1, -1] as const) {
          const u0 = cur.x.map((c) => c / cur.radius);
          u0[i] = u0[i]! + s * delta;
          const u = unit(u0);
          const hit = u ? tryImprove(u, true, cur) : null;
          if (hit) {
            cur.radius = hit.radius;
            cur.x = hit.x;
            improved = true;
          }
        }
      }
      if (!improved) delta /= 2;
    }
  }

  try {
    // Base
    {
      if (opts.shouldStop?.()) throw new StopSignal('cancelled');
      if (evals >= budget) throw new StopSignal('budget');
      evals++;
      st.baseMetrics = evaluate(baseValues.slice());
      holds = holdsOf(st.baseMetrics);
      opts.onProgress?.({ evaluations: evals, bestRadius: Infinity });
    }
    if (!holds(st.baseMetrics)) return finish('already');
    if (d === 0) return finish('robust');

    // 1. Ejes
    const Lext = R * Math.min(Math.sqrt(d), 2);
    // peso 1/r de cada lado: r = intercepto; sin vuelta dentro del alcance, r = alcance (cota superior del peso real);
    // `capped`: el lado se cierra en la cota física antes de dar vuelta (peso real desconocido, ≤ 1/cota)
    const weight: [number, number][] = dims.map(() => [0, 0]); // [signo +, signo −], con alcance
    const weightCapped: [number, number][] = dims.map(() => [0, 0]); // ídem, con los lados cerrados por cota en 1/cota
    const axisPts: Pt[] = [];
    for (let i = 0; i < d; i++) {
      for (const s of [1, -1] as const) {
        const cap = s > 0 ? hi[i]! : -lo[i]!;
        if (cap <= EPS) continue;
        const u = new Array<number>(d).fill(0);
        u[i] = s;
        const limit = st.best ? Math.min(Lext, 2.5 * st.best.radius) : Lext;
        const { r, reach, capped } = scanRay(u, limit, d >= 2);
        const k = s > 0 ? 0 : 1;
        weight[i]![k] = r < Infinity ? 1 / r : capped ? 0 : 1 / reach;
        weightCapped[i]![k] = r < Infinity ? 1 / r : 1 / reach;
        if (r <= R) {
          const x = new Array<number>(d).fill(0);
          x[i] = s * r;
          axisPts.push({ radius: r, x });
        }
      }
    }

    if (d >= 2) {
      // 2. Combinación con la regla del punto lineal y su versión con cotas (llenado por agua)
      const signed = (w: [number, number][]) => dims.map((_, i) => (w[i]![0] >= w[i]![1] ? w[i]![0] : -w[i]![1]));
      const dirA = signed(weight);
      const dirB = signed(weightCapped);
      const u0 = dirA.filter((c) => c !== 0).length >= 2 ? unit(dirA) : null;
      if (u0) tryImprove(u0, false);
      const uWf = waterFillingDirection(dirB);
      if (uWf) tryImprove(uWf, false);
      if (u0 && !st.best) {
        // sin vuelta: direcciones vecinas a radio R (la dirección puede estar sesgada porque los interceptos lejanos
        // se acotaron por el alcance explorado)
        for (const delta of [0.25, 0.5, 0.12]) {
          for (let i = 0; i < d && !st.best; i++) {
            for (const s of [1, -1] as const) {
              const v = u0.slice();
              v[i] = v[i]! + s * delta;
              const u = unit(v);
              if (u) tryImprove(u, false);
            }
          }
        }
      }

      // 3. Abanico de direcciones: un solo chequeo cada una justo por debajo del mejor radio (o a R)
      for (const u of fan()) tryImprove(u, false);

      // 4. Esquinas, si nada dio vuelta
      if (!st.best) {
        const seen = new Set<string>();
        const corners: number[][] = [];
        const push = (signs: number[]) => {
          const v = signs.map((s, i) => ((s > 0 ? hi[i]! : -lo[i]!) > EPS ? s : 0));
          const key = v.join(',');
          const u = unit(v);
          if (u && !seen.has(key)) {
            seen.add(key);
            corners.push(u);
          }
        };
        if (d <= 6) {
          for (let mask = 0; mask < 1 << d; mask++) push(dims.map((_, i) => (mask & (1 << i) ? -1 : 1)));
        } else {
          const rnd = mulberry32(20260901);
          for (let k = 0; k < 64; k++) push(dims.map(() => (rnd() < 0.5 ? -1 : 1)));
        }
        for (const u of corners) tryImprove(u, false);
      }

      // 5. Refinamiento local por patrones: desde el mejor punto y desde los mejores ejes que apunten a otra zona
      if (st.best) {
        const starts: Pt[] = [{ radius: st.best.radius, x: st.best.x.slice() }];
        const bestRadius0 = st.best.radius;
        for (const ax of axisPts.sort((p, q) => p.radius - q.radius)) {
          if (starts.length >= (d <= 3 ? 3 : 2) || ax.radius > 1.6 * bestRadius0) break;
          const far = starts.every((p) => dot(p.x, ax.x) / (p.radius * ax.radius) < 0.97);
          if (far) starts.push(ax);
        }
        starts.forEach((start, k) => refine(start, k > 0));
      }

      // 6. Pulido: el mejor punto queda a ≤ tol de la frontera sobre su propio rayo
      if (st.best) {
        const u = unit(st.best.x.slice());
        if (u) tryImprove(u, true);
      }
    }
    return finish(st.best ? 'flipped' : 'robust');
  } catch (e) {
    if (e instanceof StopSignal) return finish(e.reason);
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// API pública

/**
 * Busca la combinación de parámetros de menor norma (en σ) que da vuelta una conclusión.
 *
 * @param evaluate  caja negra síncrona: valores físicos (orden de `dims`) → métricas.
 * @param dims      parámetros: base, σ, cotas físicas.
 * @param holds     predicado de la conclusión sobre las métricas; true = la conclusión se cumple.
 * @param opts      maxRadius (σ, por defecto 4), tol (σ, 0,02), budget (600), onProgress, shouldStop.
 */
export function flipSearch(
  evaluate: (values: number[]) => number[],
  dims: RobustDim[],
  holds: (metrics: number[]) => boolean,
  opts: RobustOptions = {},
): RobustResult {
  return search(evaluate, dims, () => holds, opts);
}

/**
 * Búsqueda de objetivo: el cambio más plausible (mínima norma en σ) que lleva `metric` a `target`.
 *   - target > métrica en la base: busca metric(values) ≥ target.
 *   - target < métrica en la base: busca metric(values) ≤ target.
 *   - target = métrica en la base (o métrica no definida en la base y ya se cumple): status 'already', radio 0.
 * Una métrica NaN no alcanza el objetivo. Si la métrica base es NaN se busca llegar por arriba (≥ target).
 * 'robust' aquí significa «el objetivo no se alcanza dentro de maxRadius y de las cotas físicas».
 */
export function seekTarget(
  evaluate: (values: number[]) => number[],
  dims: RobustDim[],
  metric: (metrics: number[]) => number,
  target: number,
  opts: RobustOptions = {},
): RobustResult {
  // La base se evalúa dentro de la búsqueda (con shouldStop, presupuesto y onProgress, y contada una sola vez).
  return search(
    evaluate,
    dims,
    (baseMetrics) => {
      const up = !(target < metric(baseMetrics));
      return up ? (m: number[]) => !(metric(m) >= target) : (m: number[]) => !(metric(m) <= target);
    },
    opts,
  );
}
