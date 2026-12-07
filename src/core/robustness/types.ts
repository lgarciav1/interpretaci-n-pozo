/**
 * «¿Qué tendría que pasar?» (docs/decisiones/0104): tipos compartidos por el catálogo, las conclusiones, el runtime del
 * worker y la interfaz. Puro: sin React, sin stores, sin navegador.
 *
 * El buscador (`src/petro/robustness.ts`) es un contrato externo: acá se repite su forma estructural para que el núcleo
 * no dependa de su implementación (el worker le inyecta la real; los tests pueden inyectar otra).
 */
import type { ParamScope } from '../params';
import type { UnitId } from '../units';

// ---------------------------------------------------------------------------------------------------------------
// Contrato del buscador (mismo shape que src/petro/robustness.ts)

export interface RobustDim {
  key: string;
  base: number;
  sigma: number;
  min: number;
  max: number;
}

export interface RobustOptions {
  maxRadius?: number;
  tol?: number;
  budget?: number;
  onProgress?: (p: { evaluations: number; bestRadius: number }) => void;
  shouldStop?: () => boolean;
}

export type RobustStatus = 'flipped' | 'robust' | 'already' | 'budget' | 'cancelled';

export interface RobustResult {
  status: RobustStatus;
  radius: number;
  x: number[];
  values: number[];
  metrics: number[] | null;
  contributions: { key: string; deltaSigma: number; share: number }[];
  evaluations: number;
}

export type RobustnessClass = 'fragile' | 'moderate' | 'robust';

/** Lo que el runtime necesita del buscador. Lo cumple el módulo `src/petro/robustness.ts`. */
export interface RobustnessSearch {
  flipSearch(evaluate: (values: number[]) => number[], dims: RobustDim[], holds: (metrics: number[]) => boolean, opts?: RobustOptions): RobustResult;
  seekTarget(evaluate: (values: number[]) => number[], dims: RobustDim[], metric: (metrics: number[]) => number, target: number, opts?: RobustOptions): RobustResult;
  robustnessClass(radius: number): RobustnessClass;
}

/** Prior operativo de un parámetro por clave de almacenamiento (lo cumple `priorFor` de `robustnessPriors.ts`). */
export type PriorLookup = (key: string, base: number) => { sigma: number; min: number; max: number } | null;

// ---------------------------------------------------------------------------------------------------------------
// Catálogo

/**
 * Parámetro numérico que afecta al Sumario de una zona, listo para buscar. Es serializable (viaja al worker tal cual).
 * `key` es la clave de almacenamiento (`paramStorageKey`): la misma que usan `interpretation.params`, los escenarios y
 * los priors.
 */
export interface RobustnessDim extends RobustDim {
  /** Rótulo del esquema del módulo («Exponente de cementación (m)»). */
  label: string;
  unit: UnitId | null;
  /** 'zone': el valor se escribe en `params.zones[zoneId]`; 'global': cambia todo el pozo. */
  scope: ParamScope;
  /** Módulos activos de la cadena del Sumario que leen el parámetro (ids). */
  moduleIds: string[];
  /** Nombre del primer módulo que lo lee (para agrupar en la interfaz). */
  moduleName: string;
  /** Paso del control del esquema (redondeo opcional para mostrar). */
  step?: number;
}

export interface ExcludedParam {
  key: string;
  label: string;
  moduleIds: string[];
  /**
   * no-prior: sin σ definido · not-numeric: enum o casilla · degenerate: sin valor utilizable en la zona ·
   * no-metric: su módulo solo llega al Sumario por columnas que no están en `METRIC_KEYS` (Vsh o k del pay), así que no
   * puede dar vuelta ninguna conclusión ni mover un objetivo.
   */
  reason: 'no-prior' | 'not-numeric' | 'degenerate' | 'no-metric';
}

export interface RobustnessCatalog {
  zoneId: string;
  zoneName: string;
  /** Parámetros con prior, en el orden de la cadena (aguas arriba primero). */
  dims: RobustnessDim[];
  /** Parámetros de los módulos activos que no entran en la búsqueda, con el motivo. */
  excluded: ExcludedParam[];
  /** Ids de los módulos activos ancestros de `zone-summary` (incluido). */
  moduleIds: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Conclusiones y objetivos

/**
 * Conclusión serializable. El predicado no viaja como función: lo arma `conclusionHolds` a partir de estos datos, del
 * mismo modo en la interfaz y en el worker.
 */
export type ConclusionKind = 'pay-floor' | 'pay-ceiling' | 'no-pay' | 'sw-pay-below' | 'sw-pay-not-below';

export interface Conclusion {
  /** Estable dentro de la zona (`${zoneId}:${kind}`). */
  id: string;
  zoneId: string;
  kind: ConclusionKind;
  /** Umbral en la unidad de la métrica (m para pay, v/v para Sw). */
  threshold: number;
  /** Valor de la métrica en la interpretación vigente (para el texto y para comprobar que hoy se cumple). */
  baseValue: number;
  /** Frase para la interfaz, en español llano. */
  text: string;
  /** Frase de lo que significaría darla vuelta («el pay cae debajo de 22,4 m»). */
  flipText: string;
}

/** Métricas que se pueden pedir como objetivo. */
export type TargetMetric = 'netPay' | 'swPay' | 'phiPay' | 'hphiShPay';

export interface TargetRequest {
  zoneId: string;
  metric: TargetMetric;
  target: number;
  baseValue: number;
  text: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Trabajos

export interface RobustnessRunOptions {
  maxRadius?: number;
  tol?: number;
  /** Evaluaciones máximas por conclusión (u objetivo). */
  budget?: number;
  /**
   * Antes de buscar, prueba cada parámetro a ±2σ y deja afuera los que no mueven ninguna métrica de la zona (p. ej. el
   * corte de permeabilidad con el corte apagado). Cuesta 2 evaluaciones por parámetro. Por defecto true.
   */
  screen?: boolean;
}

export type RobustnessTask = { kind: 'conclusions'; conclusions: Conclusion[] } | { kind: 'target'; request: TargetRequest };

/** Trabajo que la interfaz pide (sin datos del pozo: esos los agrega el cliente). */
export interface RobustnessJobSpec {
  zoneId: string;
  dims: RobustnessDim[];
  task: RobustnessTask;
  options?: RobustnessRunOptions;
}

export interface RobustnessJob extends RobustnessJobSpec {
  id: string;
}

/** Resultado de un parámetro en la criba previa. */
export interface ScreenEntry {
  key: string;
  /** false: no movió ninguna métrica a ±2σ y no entró en la búsqueda. */
  active: boolean;
  /** Cambio de pay neto de la zona (m) entre −2σ y +2σ (signo: + si el pay sube al subir el parámetro). */
  paySwing: number;
}

/** Resultado de una conclusión o del objetivo. */
export interface RobustnessOutcome {
  /** Índice dentro de `task.conclusions` (0 para el objetivo). */
  index: number;
  conclusion: Conclusion | null;
  target: TargetRequest | null;
  result: RobustResult;
  /** Clase del margen; null si no aplica (ya no se cumplía, se canceló o no se llegó al objetivo). */
  robustness: RobustnessClass | null;
  /** Parámetros que se movieron (de → a), con la dimensión completa: listos para mostrar o abrir como escenario. */
  moves: ParamMove[];
  ms: number;
  /**
   * Evaluaciones de esta búsqueda sin dato (la métrica de la conclusión u objetivo salió NaN donde la base tenía valor)
   * o en las que el motor falló. Opcional por compatibilidad; el runtime siempre lo llena.
   */
  incompleteEvaluations?: number;
  /**
   * true si las evaluaciones incompletas superan `INCOMPLETE_LIMIT` (5 %) o si alguna cae dentro del radio informado
   * (o del radio máximo, cuando no se halló vuelta): una región sin dato puede esconder una vuelta más cercana, así que
   * `robustness` solo conserva «frágil» (una vuelta real ya hallada) y si no queda en null. Sw y φ del pay NaN con pay
   * nulo no cuentan como incompletos.
   */
  incomplete?: true;
  /** Aviso en español para mostrar junto al resultado (solo cuando `incomplete`). */
  warning?: string;
}

export interface ParamMove {
  key: string;
  label: string;
  unit: UnitId | null;
  scope: ParamScope;
  /** Zona donde se escribe (null = global, afecta a todo el pozo). */
  zoneId: string | null;
  from: number;
  to: number;
  deltaSigma: number;
  share: number;
}
