/**
 * API de alto nivel para litología: curvas → probabilidades por clase, clase ganadora y confianza.
 *
 * Es la parte que consume la interfaz (fase 10c). No importa nada de React ni del DOM.
 */

import { argmaxRows, predictForest, type ForestModel, type PredictOptions } from './forest.ts';
import { type CurveKey, type FeatureName, type ModelCurves } from './features.ts';
import { aggregateByBaseFeature, buildModelFeatureMatrix, type ModelFeatureOptions } from './context.ts';
import { LITHOLOGY_CLASSES, type LithologyClass } from './lithology.ts';

export interface LithologyPrediction {
  n: number;
  nClasses: number;
  /** Clases del modelo, en el orden de las columnas de `probabilities`. */
  classes: LithologyClass[];
  /** Índice (en `classes`) de la clase ganadora de cada muestra. */
  classIndex: Int16Array;
  /** Código FORCE 2020 de la clase ganadora de cada muestra. */
  classCode: Int32Array;
  /** Probabilidades n × nClasses fila a fila (cada fila suma 1; nunca NaN). */
  probabilities: Float32Array;
  /** Probabilidad de la clase ganadora. */
  confidence: Float32Array;
  /** 1 si la muestra tuvo suficientes características con dato; 0 si se devolvió la distribución a priori. */
  valid: Uint8Array;
  /** Curvas que el modelo necesita y no se proporcionaron. */
  missingCurves: CurveKey[];
  /** Columnas del modelo, en orden: bases (`GR`) y, si las hay, contexto en profundidad (`GR@std2`; ver `context.ts`). */
  featureNames: string[];
}

export interface LithologyPredictOptions extends ModelFeatureOptions {
  /**
   * Mínimo de características BASE con dato para predecir con el bosque (por defecto 2). El contexto en profundidad
   * no cuenta: una muestra sin curvas propias recibe la distribución a priori aunque sus vecinas tengan datos.
   * `depth` (heredada de `ModelFeatureOptions`) es obligatoria si el modelo tiene características de contexto.
   */
  minValidFeatures?: number;
}

/** Clases de un modelo de litología, resueltas por código (un código desconocido se nombra «Clase <código>»). */
export function modelClasses(model: ForestModel): LithologyClass[] {
  return Array.from(model.classCodes, (code, index) => {
    const known = LITHOLOGY_CLASSES.find(c => c.code === code);
    return known ? { ...known, index } : { index, code, name: `Class ${code}`, label: `Clase ${code}` };
  });
}

/**
 * Predice la litología de cada muestra. `curves` lleva las curvas en las unidades documentadas en `features.ts`
 * (resistividad en ohm·m, sin log; neutrón en v/v o %, se detecta). Las curvas que el modelo necesita y faltan se
 * tratan como sin dato; la lista se devuelve en `missingCurves`. Las muestras sin datos suficientes reciben la
 * distribución a priori del entrenamiento y `valid = 0`. Si el modelo tiene contexto en profundidad (nombres con `@`),
 * `opts.depth` (m, creciente, mismo largo que las curvas) es obligatoria; con `opts.wellIds` el contexto se calcula por
 * pozo. Un modelo sin contexto no la necesita.
 */
export function predictLithology(model: ForestModel, curves: ModelCurves, opts: LithologyPredictOptions = {}): LithologyPrediction {
  const featureNames = model.featureNames;
  const fm = buildModelFeatureMatrix(curves, featureNames, opts);
  const predOpts: PredictOptions = { validityMask: fm.validityMask };
  if (opts.minValidFeatures !== undefined) predOpts.minValidFeatures = opts.minValidFeatures;
  const pred = predictForest(model, fm.X, fm.n, predOpts);
  const K = model.classCodes.length;
  const { classIndex, confidence } = argmaxRows(pred.probabilities, fm.n, K);
  const classCode = new Int32Array(fm.n);
  for (let i = 0; i < fm.n; i++) classCode[i] = model.classCodes[classIndex[i]!]!;
  return {
    n: fm.n,
    nClasses: K,
    classes: modelClasses(model),
    classIndex,
    classCode,
    probabilities: pred.probabilities,
    confidence,
    valid: pred.valid,
    missingCurves: fm.missingCurves,
    featureNames,
  };
}

/** Importancia por impureza (MDI) del modelo, por columna (suma 1), ordenada de mayor a menor. */
export function modelImportance(model: ForestModel): { feature: string; importance: number }[] {
  return model.featureNames
    .map((feature, j) => ({ feature, importance: model.importance[j]! }))
    .sort((a, b) => b.importance - a.importance);
}

/**
 * Importancia MDI agregada por CURVA: las columnas de contexto (`GR@mean2`, `GR@std2`…) se suman a su característica
 * base (`GR`). Una fila por característica base, suma 1, ordenada de mayor a menor. En un modelo sin contexto coincide
 * con `modelImportance`.
 */
export function modelImportanceByFeature(model: ForestModel): { feature: FeatureName; importance: number }[] {
  return aggregateByBaseFeature(model.featureNames, model.importance)
    .map(({ feature, value }) => ({ feature, importance: value }))
    .sort((a, b) => b.importance - a.importance);
}
