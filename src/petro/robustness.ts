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
 *   1. Ejes. Para cada dimensión y signo se rastrea la recta ±eᵢ con una grilla geométrica (razón 1,7 desde 0,25 σ,
 *      hasta min(cota física, R·min(√d, 3))) y se biseca entre el último punto que cumple y el primero que da vuelta
 *      (hasta ≈ 5 % del radio; el pulido final afina a tol). Resulta el intercepto rᵢ del «tornado de cuánto hace
 *      falta». Sin vuelta dentro del alcance, el peso 1/rᵢ se acota por 1/alcance.
 *   2. Combinación. Si la frontera fuera el hiperplano Σ sᵢ·xᵢ/rᵢ = 1 (sᵢ = signo de menor intercepto), el punto de
 *      norma mínima es  xᵢ* = sᵢ·(1/rᵢ) / Σⱼ(1/rⱼ²)  y  r* = (Σⱼ rⱼ⁻²)^(−1/2). Se prueba esa dirección y, si no da vuelta
 *      a radio R, direcciones vecinas (±δ·eᵢ). Se biseca a lo largo de la que da vuelta. Las cotas se aplican
 *      recortando cada componente a [lo, hi] sobre el rayo (la norma crece monótona con el rayo).
 *   3. Si nada dio vuelta: sondeo de esquinas (±1,…,±1)/√d a radio R (todas si d ≤ 6; 64 combinaciones de una
 *      secuencia pseudoaleatoria de semilla fija si d > 6).
 *   4. Refinamiento local por patrones sobre la esfera: se perturba la dirección del mejor punto con ±δ·eᵢ, se
 *      prueba un solo punto justo por debajo del mejor radio y, solo si da vuelta, se acota la frontera (retroceso
 *      exponencial + bisección). Si ninguna perturbación mejora, δ se divide por 2 (de 0,3 hasta 0,04).
 *   5. Pulido del mejor punto sobre su propio rayo hasta tol.
 *
 * GARANTÍAS
 *   - El punto devuelto da vuelta el predicado EXACTO (`holds(metrics) === false`) y está a distancia radial ≤ tol
 *     de un punto de su mismo rayo que cumple la conclusión (si el predicado es monótono sobre el rayo, ≤ tol de la
 *     frontera).
 *   - Para fronteras lineales el radio queda en [r*, r* + ≈ 2·tol] (medido con 60-150 casos aleatorios por tamaño,
 *     2 a 8 dimensiones, σ y signos distintos: error máximo 0,036 σ con tol = 0,02) y con cotas activas (2D exacto).
 *   - Para fronteras no convexas o no monótonas es una búsqueda local con varios arranques: el punto es válido pero
 *     no se garantiza que sea el mínimo global.
 *   - `robust` significa «no se encontró vuelta con radio ≤ maxRadius»: se sondearon los ejes, la dirección
 *     combinada, sus vecinas y las esquinas. Con un predicado booleano no hay gradiente, así que una vuelta cuyo
 *     radio está cerca de maxRadius (≳ 0,85·R con 2-3 parámetros, ≳ 0,75·R con 5-8) puede escaparse y declararse
 *     robusta; con R = 4 σ eso no cambia la clase (robusta desde 2 σ).
 *   - Determinista: dos corridas con la misma entrada dan el mismo resultado.
 *   - Costo medido (frontera lineal aleatoria, mediana / máximo): 2 parámetros 57 / 83 evaluaciones, 3 → 93 / 135,
 *     5 → 160 / 210, 8 → 250 / 390. `budget` (600 por defecto) limita.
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
 * Probabilidad aproximada de que la conclusión se dé vuelta, Φ(−r), para una frontera plana a distancia r (σ) con
 * incertidumbres gaussianas independientes (primer orden, índice de Hasofer y Lind). Orientativa: las fronteras
 * escalonadas y las cotas la alteran. Φ(−1) = 0,159; Φ(−2) = 0,0228; Φ(−3) = 0,00135.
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

const GRID_START = 0.25;
const GRID_RATIO = 1.7;
const EPS = 1e-12;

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
  holds: (metrics: number[]) => boolean,
  opts: RobustOptions,
  preMetrics?: number[],
): RobustResult {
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
  const st: { best: Best | null; baseMetrics: number[] | null } = { best: null, baseMetrics: preMetrics ?? null };
  if (preMetrics) evals = 1;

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

  /**
   * Prueba un solo punto sobre el rayo `u`, un poco por debajo del mejor radio (o en R si no hay mejor). Si da vuelta,
   * acota la frontera (con retroceso exponencial si `backoff`, o bisección desde el origen) y devuelve true.
   */
  function tryImprove(u: number[], backoff: boolean): boolean {
    const ray = makeRay(u);
    const top = Math.min(st.best ? st.best.radius - tol / 2 : R, ray.nMax);
    if (!(top > tol / 2)) return false;
    if (!ev(pointAtRadius(ray, top))) return false;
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
    bisect(ray, loR, hiR);
    return true;
  }

  function unit(v: number[]): number[] | null {
    const n = norm(v);
    return n > EPS ? v.map((c) => c / n) : null;
  }

  try {
    // Base
    if (!st.baseMetrics) {
      if (opts.shouldStop?.()) throw new StopSignal('cancelled');
      if (evals >= budget) throw new StopSignal('budget');
      evals++;
      st.baseMetrics = evaluate(baseValues.slice());
      opts.onProgress?.({ evaluations: evals, bestRadius: Infinity });
    }
    if (!holds(st.baseMetrics)) return finish('already');
    if (d === 0) return finish('robust');

    // 1. Ejes
    const Lext = R * Math.min(Math.sqrt(d), 3);
    // peso 1/r de cada lado: r = intercepto; sin vuelta dentro del alcance, r = alcance (cota superior del peso real);
    // 0 si el lado está cerrado por la cota física
    const weight: [number, number][] = dims.map(() => [0, 0]); // [signo +, signo −]
    for (let i = 0; i < d; i++) {
      for (const s of [1, -1] as const) {
        const cap = s > 0 ? hi[i]! : -lo[i]!;
        if (cap <= EPS) continue;
        const u = new Array<number>(d).fill(0);
        u[i] = s;
        const limit = st.best ? Math.min(Lext, 2.5 * st.best.radius) : Lext;
        const { r, reach, capped } = scanRay(u, limit, d >= 2);
        weight[i]![s > 0 ? 0 : 1] = r < Infinity ? 1 / r : capped ? 0 : 1 / reach;
      }
    }

    // 2. Combinación con la regla del punto lineal
    if (d >= 2) {
      const dir = dims.map((_, i) => {
        const [wp, wn] = weight[i]!;
        return wp >= wn ? wp : -wn;
      });
      const u0 = dir.filter((c) => c !== 0).length >= 2 ? unit(dir) : null;
      if (u0) {
        tryImprove(u0, false);
        // sin vuelta en esa dirección: se tantean direcciones vecinas a radio R (la dirección puede estar sesgada
        // porque los interceptos lejanos se acotaron por el alcance explorado)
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
    }

    // 3. Esquinas, si nada dio vuelta
    if (!st.best && d >= 2) {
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

    // 4. Refinamiento local por patrones
    if (st.best && d >= 2) {
      let delta = 0.3;
      while (delta >= 0.04) {
        let improved = false;
        for (let i = 0; i < d; i++) {
          for (const s of [1, -1] as const) {
            const b = st.best;
            if (!b) break;
            const u0 = b.x.map((c) => c / b.radius);
            u0[i] = u0[i]! + s * delta;
            const u = unit(u0);
            if (u && tryImprove(u, true)) improved = true;
          }
        }
        if (!improved) delta /= 2;
      }
    }
    // 5. Pulido: el mejor punto queda a ≤ tol de la frontera sobre su propio rayo
    if (st.best && d >= 2) {
      const u = unit(st.best.x.slice());
      if (u) tryImprove(u, true);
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
  return search(evaluate, dims, holds, opts);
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
  const baseMetrics = evaluate(dims.map((d) => d.base));
  const m0 = metric(baseMetrics);
  const up = !(target < m0);
  const holds = up ? (m: number[]) => !(metric(m) >= target) : (m: number[]) => !(metric(m) <= target);
  return search(evaluate, dims, holds, opts, baseMetrics);
}
