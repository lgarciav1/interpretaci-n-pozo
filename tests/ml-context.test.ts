import { describe, expect, it } from 'vitest';
import trainSource from '../tools/ml/train.mjs?raw';
import {
  aggregateByBaseFeature, buildModelFeatureMatrix, CONTEXT_SETS, contextColumns, contextFeatureName, curvesOfFeatures, depthStep,
  featureValidityMask, irregularStepFraction, hasContextFeatures, modelFeatureNames, parseFeatureName, type ContextSpec,
} from '../src/ml/context';
import { buildFeatureMatrix } from '../src/ml/features';
import { predictForest, trainRandomForest, type TrainingMatrix } from '../src/ml/forest';
import { modelImportanceByFeature, predictLithology } from '../src/ml/lithologyModel';
import { permutationImportance } from '../src/ml/importance';
import { mulberry32 } from '../src/ml/rng';

const mean = (meters: number): ContextSpec => ({ kind: 'mean', meters });
const std = (meters: number): ContextSpec => ({ kind: 'std', meters });
const grad = (meters: number): ContextSpec => ({ kind: 'grad', meters });
const ramp = (n: number, step = 1, z0 = 0) => Array.from({ length: n }, (_, i) => z0 + i * step);
const close = (got: ArrayLike<number>, want: number[], digits = 5) => {
  expect(got.length).toBe(want.length);
  want.forEach((w, i) => {
    if (Number.isNaN(w)) expect(got[i], `índice ${i}`).toBeNaN();
    else expect(got[i], `índice ${i}`).toBeCloseTo(w, digits);
  });
};

describe('Contexto en profundidad: valores calculados a mano', () => {
  // Serie 1..7 con paso 1 m; ±2 m → h = 2 muestras. Ventanas recortadas en los bordes.
  const v = [1, 2, 3, 4, 5, 6, 7];
  const z = ramp(7);

  it('media en ±2 m con ventana recortada en los bordes', () => {
    // t=0: (1+2+3)/3; t=1: (1..4)/4; t=2: (1..5)/5; t=3: (2..6)/5; t=4: (3..7)/5; t=5: (4+5+6+7)/4; t=6: (5+6+7)/3
    const [m] = contextColumns(v, [mean(2)], z);
    close(m!, [2, 2.5, 3, 4, 5, 5.5, 6]);
  });

  it('desvío poblacional en ±2 m', () => {
    // t=2 (1..5): var = 2 → √2. t=0 (1,2,3): var = 2/3. t=3 (2..6): √2. t=6 (5,6,7): √(2/3).
    const [s] = contextColumns(v, [std(2)], z);
    close(s!, [Math.sqrt(2 / 3), Math.sqrt(1.25), Math.sqrt(2), Math.sqrt(2), Math.sqrt(2), Math.sqrt(1.25), Math.sqrt(2 / 3)]);
  });

  it('gradiente en 2 m: media de i+1…i+h menos media de i−h…i−1; NaN si falta un lado', () => {
    // t=1: abajo (3+4)/2 = 3,5; arriba solo la muestra 0 (=1) → 2,5. t=2: (4+5)/2 − (1+2)/2 = 3. t=3: (5+6)/2 − (2+3)/2 = 3.
    // t=4: (6+7)/2 − (3+4)/2 = 3. t=5: abajo solo 7; arriba (4+5)/2 = 4,5 → 2,5. t=0 (sin arriba) y t=6 (sin abajo): NaN.
    const [g] = contextColumns(v, [grad(2)], z);
    close(g!, [NaN, 2.5, 3, 3, 3, 2.5, NaN]);
  });

  it('una rampa de pendiente a da gradiente a·(h+1) con ventanas completas, y desvío constante', () => {
    const n = 40;
    const [g, s] = contextColumns(ramp(n).map(t => 5 * t), [grad(3), std(3)], ramp(n));
    // h = 3: media de (t+1..t+3) − media de (t−3..t−1) = 5·(t+2) − 5·(t−2) = 20
    for (let t = 3; t < n - 3; t++) expect(g![t]).toBeCloseTo(20, 4);
    // desvío de 7 valores equiespaciados con paso 5: 5·√((7²−1)/12) = 5·2 = 10
    for (let t = 3; t < n - 3; t++) expect(s![t]).toBeCloseTo(10, 4);
  });

  it('NaN: promedios NaN-aware; ventana sin ningún dato → NaN; gradiente exige datos en ambos lados', () => {
    const w = [1, NaN, 3, NaN, NaN, NaN];
    const [m, s, g] = contextColumns(w, [mean(1), std(1), grad(1)], ramp(6));
    // mean ±1 m (h=1): t0 [1,NaN]→1; t1 [1,NaN,3]→2; t2 [NaN,3,NaN]→3; t3 [3,NaN,NaN]→3; t4 y t5 → NaN
    close(m!, [1, 2, 3, 3, NaN, NaN]);
    // std: t0 una sola muestra → 0; t1 {1,3}: media 2, var 1 → 1; t2 y t3 una sola → 0
    close(s!, [0, 1, 0, 0, NaN, NaN]);
    // grad h=1: t1 abajo=3, arriba=1 → 2; t0 sin arriba → NaN; t2 arriba NaN → NaN; t3 abajo NaN → NaN
    close(g!, [NaN, 2, NaN, NaN, NaN, NaN]);
  });

  it('paso no unitario: h = max(1, round(m / paso)) con paso 0,5 m', () => {
    const z5 = ramp(11, 0.5);
    const sq = Array.from({ length: 11 }, (_, i) => i * i);
    const [m01, m05, m1, m2] = contextColumns(sq, [mean(0.1), mean(0.5), mean(1), mean(2)], z5);
    // t = 5. 0,1 m y 0,5 m → h=1: (16+25+36)/3; 1 m → h=2: (9+16+25+36+49)/5 = 27; 2 m → h=4: (1+4+…+81)/9 = 285/9
    expect(m01![5]).toBeCloseTo(77 / 3, 4);
    expect(m05![5]).toBeCloseTo(77 / 3, 4);
    expect(m1![5]).toBeCloseTo(27, 4);
    expect(m2![5]).toBeCloseTo(285 / 9, 4);
  });

  it('el paso es la MEDIANA: un hueco de muestreo no lo cambia', () => {
    const zg = [0, 0.5, 1, 1.5, 2, 5, 5.5, 6];
    expect(depthStep(zg)).toBeCloseTo(0.5, 10);
    expect(depthStep([0, 1, 2, 4])).toBe(1); // diffs 1,1,2 → mediana 1
    expect(depthStep([0, 1, 3, 4])).toBe(1); // diffs 1,2,1 → mediana 1
    expect(depthStep([0, 1, 3])).toBeCloseTo(1.5, 10); // diffs 1,2 → promedio de los centrales
    expect(depthStep([5])).toBeNaN();
    expect(depthStep([1, 1, 1])).toBeNaN(); // sin diferencias positivas
  });

  it('dos pozos sin mezcla: ventana, paso y bordes por pozo', () => {
    // Pozo A: paso 1 m, 1..6. Pozo B: paso 0,5 m, 10..60. Media ±1 m: A h=1, B h=2.
    const vals = [1, 2, 3, 4, 5, 6, 10, 20, 30, 40, 50, 60];
    const depth = [...ramp(6, 1, 100), ...ramp(6, 0.5, 2000)];
    const wells = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1];
    const [m, g] = contextColumns(vals, [mean(1), grad(1)], depth, wells);
    // A: t0 (1+2)/2; t5 (5+6)/2. B (h=2): t0 (10+20+30)/3; t5 (40+50+60)/3; t2 (10..50)/5
    expect(m![0]).toBeCloseTo(1.5, 5);
    expect(m![5]).toBeCloseTo(5.5, 5);
    expect(m![6]).toBeCloseTo(20, 5);
    expect(m![8]).toBeCloseTo(30, 5);
    expect(m![11]).toBeCloseTo(50, 5);
    // Gradiente en el borde de cada pozo: NaN (no toma datos del pozo vecino).
    expect(g![5]).toBeNaN();
    expect(g![6]).toBeNaN();
    // B h=2 en t=3: abajo (50+60)/2 = 55; arriba (20+30)/2 = 25 → 30
    expect(g![9]).toBeCloseTo(30, 5);
    // Sin wellIds, A y B serían un solo pozo: el resultado en el borde cambiaría (prueba de que se separan).
    const [mAll] = contextColumns(vals, [mean(1)], depth);
    expect(mAll![5]).not.toBeCloseTo(m![5]!, 3);
  });

  it('tramos de una sola muestra o sin paso válido → todo NaN; longitudes distintas → error', () => {
    const [a] = contextColumns([1, 2, 3], [mean(1)], [0, 1, 2], [0, 1, 1]);
    expect(a![0]).toBeNaN(); // pozo de 1 muestra
    expect(a![1]).toBeCloseTo(2.5, 5);
    const [b] = contextColumns([1, 2, 3], [mean(1)], [5, 5, 5]);
    expect(Array.from(b!).every(Number.isNaN)).toBe(true);
    expect(() => contextColumns([1, 2, 3], [mean(1)], [0, 1])).toThrow(/profundidad/);
  });
});

describe('Nombres de características', () => {
  it('formato BASE@kindM, ida y vuelta y errores', () => {
    expect(parseFeatureName('GR')).toEqual({ base: 'GR', context: null });
    expect(parseFeatureName('GR@mean0.5')).toEqual({ base: 'GR', context: { kind: 'mean', meters: 0.5 } });
    expect(parseFeatureName('LOG_RDEP@grad2')).toEqual({ base: 'LOG_RDEP', context: { kind: 'grad', meters: 2 } });
    expect(parseFeatureName('NPHI@std12.5').context).toEqual({ kind: 'std', meters: 12.5 });
    for (const bad of ['FOO', 'GR@max2', 'GR@mean', 'GR@mean-2', 'GR@mean0', 'FOO@mean2', 'gr@mean2', 'GR@mean2m']) {
      expect(() => parseFeatureName(bad), bad).toThrow();
    }
    for (const spec of CONTEXT_SETS.m3) {
      expect(parseFeatureName(contextFeatureName('RHOB', spec))).toEqual({ base: 'RHOB', context: spec });
    }
  });

  it('el conjunto m3 de un modelo noPe: 5 bases y 25 de contexto en orden estable', () => {
    const base = ['GR', 'RHOB', 'NPHI', 'DTC', 'LOG_RDEP'] as const;
    const names = modelFeatureNames(base, CONTEXT_SETS.m3);
    expect(names.length).toBe(30);
    expect(names.slice(0, 5)).toEqual([...base]);
    expect(names.slice(5, 10)).toEqual(['GR@mean0.5', 'RHOB@mean0.5', 'NPHI@mean0.5', 'DTC@mean0.5', 'LOG_RDEP@mean0.5']);
    expect(names).toContain('GR@mean2');
    expect(names).toContain('GR@std2');
    expect(names).toContain('GR@grad2');
    expect(names).toContain('GR@mean8');
    expect(new Set(names).size).toBe(30);
    expect(modelFeatureNames(base, CONTEXT_SETS.none)).toEqual([...base]);
    expect(hasContextFeatures(names)).toBe(true);
    expect(hasContextFeatures(base)).toBe(false);
    expect(Array.from(featureValidityMask(names))).toEqual([...Array(5).fill(1), ...Array(25).fill(0)]);
    expect(curvesOfFeatures(names)).toEqual(['GR', 'RHOB', 'NPHI', 'DTC', 'RDEP']);
  });

  it('agrega por característica base (importancia por curva)', () => {
    const names = ['GR', 'RHOB', 'GR@std2', 'RHOB@mean2', 'GR@mean8'];
    const agg = aggregateByBaseFeature(names, [0.1, 0.2, 0.3, 0.15, 0.25]);
    expect(agg.map(a => a.feature)).toEqual(['GR', 'RHOB']);
    expect(agg[0]!.value).toBeCloseTo(0.65, 10);
    expect(agg[1]!.value).toBeCloseTo(0.35, 10);
  });
});

describe('Matriz completa de un modelo (base + contexto)', () => {
  it('el contexto se calcula sobre la característica ya transformada: log10 y rango físico', () => {
    const curves = { RDEP: [1, 10, 100, 1000], GR: [50, 1077, 70, 90] };
    const fm = buildModelFeatureMatrix(curves, ['GR', 'LOG_RDEP', 'LOG_RDEP@mean1', 'GR@mean1'], { depth: [0, 1, 2, 3] });
    const col = (j: number) => Array.from({ length: 4 }, (_, i) => fm.X[i * fm.d + j]!);
    close(col(1), [0, 1, 2, 3]);
    // media de log10, no log10 de la media (log10(5,5) = 0,74): (0+1)/2, (0+1+2)/3, (1+2+3)/3, (2+3)/2
    close(col(2), [0.5, 1, 2, 2.5]);
    // GR de 1077 es un pico espurio (> 500) → NaN antes del contexto: no entra al promedio.
    close(col(0), [50, NaN, 70, 90]);
    close(col(3), [50, 60, 80, 80]);
  });

  it('las columnas base de la matriz con contexto coinciden con buildFeatureMatrix', () => {
    const curves = { GR: [60, 80, 100, 55], RHOB: [2.4, 2.5, 2.6, 2.3], NPHI: [20, 25, 30, 18] }; // NPHI en %
    const plain = buildFeatureMatrix(curves, ['GR', 'RHOB', 'NPHI']);
    const names = modelFeatureNames(['GR', 'RHOB', 'NPHI'], CONTEXT_SETS.m3);
    const full = buildModelFeatureMatrix(curves, names, { depth: ramp(4, 0.1524, 7633) });
    expect(full.d).toBe(18);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) expect(full.X[i * 18 + j]).toBe(plain.X[i * 3 + j]);
    expect(full.missingCurves).toEqual([]);
  });

  it('curva ausente: base y contexto NaN y missingCurves la declara', () => {
    const fm = buildModelFeatureMatrix({ GR: [1, 2, 3] }, ['GR', 'DTC', 'GR@mean1', 'DTC@mean1'], { depth: [0, 1, 2] });
    expect(fm.missingCurves).toEqual(['DTC']);
    const dtcCols = [1, 3].map(j => [0, 1, 2].map(i => fm.X[i * 4 + j]!));
    expect(dtcCols.flat().every(Number.isNaN)).toBe(true);
    expect(fm.X[0 * 4 + 2]).toBeCloseTo(1.5, 5);
  });

  it('error en español sin profundidad o con profundidad de otro largo; sin contexto no hace falta', () => {
    expect(() => buildModelFeatureMatrix({ GR: [1, 2, 3] }, ['GR', 'GR@mean2'])).toThrow(/profundidad/);
    expect(() => buildModelFeatureMatrix({ GR: [1, 2, 3] }, ['GR', 'GR@mean2'], { depth: [0, 1] })).toThrow(/profundidad/);
    expect(() => buildModelFeatureMatrix({ GR: [1, 2, 3] }, ['GR'])).not.toThrow();
  });

  it('entrenamiento e inferencia producen la MISMA matriz: concatenar pozos = construir cada uno por separado', () => {
    const rng = mulberry32(11);
    const mk = (n: number, step: number, z0: number) => ({
      depth: ramp(n, step, z0),
      GR: Array.from({ length: n }, () => 40 + 80 * rng()),
      RHOB: Array.from({ length: n }, () => 2.0 + 0.7 * rng()),
      NPHI: Array.from({ length: n }, () => 0.05 + 0.3 * rng()),
      DTC: Array.from({ length: n }, () => 60 + 60 * rng()),
      RDEP: Array.from({ length: n }, () => 0.5 + 50 * rng()),
    });
    const a = mk(300, 0.1524, 7633);
    const b = mk(180, 0.25, 2000);
    const names = modelFeatureNames(['GR', 'RHOB', 'NPHI', 'DTC', 'LOG_RDEP'], CONTEXT_SETS.m3);
    const cat = (k: 'GR' | 'RHOB' | 'NPHI' | 'DTC' | 'RDEP' | 'depth') => [...a[k], ...b[k]];
    // «Entrenamiento»: un solo arreglo con los dos pozos y wellIds.
    const wellIds = [...Array(300).fill(0), ...Array(180).fill(1)];
    const train = buildModelFeatureMatrix(
      { GR: cat('GR'), RHOB: cat('RHOB'), NPHI: cat('NPHI'), DTC: cat('DTC'), RDEP: cat('RDEP') },
      names, { depth: cat('depth'), wellIds, nphiUnit: 'fraction' },
    );
    // «Inferencia»: cada pozo por separado, sin wellIds.
    const infer = (w: typeof a) => buildModelFeatureMatrix(w, names, { depth: w.depth, nphiUnit: 'fraction' });
    const ia = infer(a);
    const ib = infer(b);
    expect(train.n).toBe(480);
    expect(Array.from(train.X)).toEqual([...ia.X, ...ib.X]);
  });

  it('tools/ml/train.mjs usa la función compartida (una sola implementación)', () => {
    const src = trainSource;
    expect(src).toContain('buildModelFeatureMatrix');
    expect(src).not.toMatch(/\bbuildFeatureMatrix\b/);
  });
});

describe('Validez con contexto y compatibilidad con modelos sin contexto', () => {
  /** Modelo pequeño con reglas conocidas: clase por GR (columna 0) y RHOB (columna 1); contexto en las columnas 2 y 3. */
  function tinyModel(featureNames: string[], mask?: ArrayLike<number>) {
    const rng = mulberry32(5);
    const n = 3000;
    const d = featureNames.length;
    const X = new Float32Array(n * d);
    const y = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < d; j++) X[i * d + j] = rng();
      y[i] = X[i * d]! < 0.5 ? 0 : 1;
    }
    const data: TrainingMatrix = { X, n, d, featureNames, y, classCodes: [30000, 65000] };
    return trainRandomForest(data, { nTrees: 8, maxDepth: 6, minSamplesLeaf: 10, sampleSize: 2000, seed: 3, ...(mask ? { validityMask: mask } : {}) });
  }

  it('modelo sin contexto: predice igual sin profundidad y no la exige', () => {
    const model = tinyModel(['GR', 'RHOB']);
    const curves = { GR: [0.1, 0.9, 0.2], RHOB: [2.4, 2.5, 2.6] };
    const direct = predictForest(model, buildFeatureMatrix(curves, ['GR', 'RHOB']).X, 3);
    const viaApi = predictLithology(model, curves);
    expect(Array.from(viaApi.probabilities)).toEqual(Array.from(direct.probabilities));
    expect(Array.from(viaApi.valid)).toEqual(Array.from(direct.valid));
    expect(viaApi.featureNames).toEqual(['GR', 'RHOB']);
  });

  it('modelo con contexto sin profundidad: error claro en español', () => {
    const names = ['GR', 'RHOB', 'GR@mean2', 'RHOB@mean2'];
    const model = tinyModel(names, featureValidityMask(names));
    expect(() => predictLithology(model, { GR: [1, 2, 3], RHOB: [2.4, 2.5, 2.6] })).toThrow(/profundidad/);
    expect(() => predictLithology(model, { GR: [1, 2, 3], RHOB: [2.4, 2.5, 2.6] }, { depth: [0, 1, 2] })).not.toThrow();
  });

  it('regla de validez: cuentan solo las columnas base, aunque el contexto tenga datos', () => {
    const names = ['GR', 'RHOB', 'GR@mean2', 'RHOB@mean2'];
    const model = tinyModel(names, featureValidityMask(names));
    // Muestra 0: solo GR (1 base válida) → a priori, valid 0, aunque el contexto de RHOB (vecinas) tenga datos.
    // Muestra 1: GR y RHOB propios (2 bases) → valid 1.
    const curves = { GR: [60, 70, 80, NaN], RHOB: [NaN, 2.4, 2.5, 2.6] };
    const r = predictLithology(model, curves, { depth: [0, 1, 2, 3] });
    // i=0: GR sí, RHOB no → 1 base. i=1,2: 2 bases. i=3: RHOB sí, GR no → 1 base.
    expect(Array.from(r.valid)).toEqual([0, 1, 1, 0]);
    const K = 2;
    for (const i of [0, 3]) {
      expect(Array.from(r.probabilities.subarray(i * K, (i + 1) * K))).toEqual(Array.from(model.classPriors));
    }
    // Contrafactual: si el contexto contara (máscara por defecto), las muestras 0 y 3 serían válidas.
    const fm = buildModelFeatureMatrix(curves, names, { depth: [0, 1, 2, 3] });
    const counting = predictForest(model, fm.X, fm.n);
    expect(Array.from(counting.valid)).toEqual([1, 1, 1, 1]);
    const masked = predictForest(model, fm.X, fm.n, { validityMask: fm.validityMask });
    expect(Array.from(masked.valid)).toEqual([0, 1, 1, 0]);
  });

  it('validityMask en el entrenamiento descarta las filas con menos de 2 bases válidas', () => {
    const names = ['GR', 'RHOB', 'GR@mean2'];
    const n = 400;
    const X = new Float32Array(n * 3);
    const y = new Int16Array(n);
    const rng = mulberry32(2);
    for (let i = 0; i < n; i++) {
      const sparse = i % 2 === 0; // solo GR y contexto: 1 base válida
      X[i * 3] = rng();
      X[i * 3 + 1] = sparse ? NaN : rng();
      X[i * 3 + 2] = rng();
      y[i] = X[i * 3]! < 0.5 ? 0 : 1;
    }
    const data: TrainingMatrix = { X, n, d: 3, featureNames: names, y, classCodes: [0, 1] };
    const o = { nTrees: 2, maxDepth: 4, minSamplesLeaf: 5, seed: 1 };
    const withMask = trainRandomForest(data, { ...o, validityMask: featureValidityMask(names) });
    const without = trainRandomForest(data, o);
    expect(withMask.meta.nTrainRows).toBe(200);
    expect(without.meta.nTrainRows).toBe(400);
    expect(() => trainRandomForest(data, { ...o, validityMask: [1, 1] })).toThrow(/validityMask/);
  });

  it('importancia agregada por curva: una fila por base, suma 1', () => {
    const names = ['GR', 'RHOB', 'GR@mean2', 'RHOB@std2'];
    const model = tinyModel(names, featureValidityMask(names));
    const agg = modelImportanceByFeature(model);
    expect(agg.map(a => a.feature).sort()).toEqual(['GR', 'RHOB']);
    expect(agg.reduce((s, a) => s + a.importance, 0)).toBeCloseTo(1, 4);
    expect(agg[0]!.importance).toBeGreaterThanOrEqual(agg[1]!.importance);
    const j = (n: string) => model.featureNames.indexOf(n);
    const gr = agg.find(a => a.feature === 'GR')!.importance;
    expect(gr).toBeCloseTo(model.importance[j('GR')]! + model.importance[j('GR@mean2')]!, 5);
  });
});

describe('Importancia por permutación por grupos de columnas (por curva)', () => {
  it('las columnas de un grupo se barajan juntas: una relación entre ellas sobrevive; por separado no', () => {
    // col0 = col1 (curva y su derivada); col2 = ruido. El «modelo» responde 1 si col0 == col1 y no mira col2.
    const n = 300;
    const rng = mulberry32(8);
    const X = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      X[i * 3] = X[i * 3 + 1] = rng();
      X[i * 3 + 2] = rng();
    }
    const truth = new Int16Array(n).fill(1);
    const predict = (M: Float32Array, m: number) => Int16Array.from({ length: m }, (_, i) => (M[i * 3] === M[i * 3 + 1] ? 1 : 0));
    const base = { X, n, d: 3, truth, nClasses: 2, predict, metric: 'accuracy' as const, repeats: 3, seed: 1 };
    const sep = permutationImportance({ ...base, featureNames: ['a', 'a_ctx', 'ruido'] });
    expect(sep.importance[0]!).toBeGreaterThan(0.9); // barajar solo col0 rompe la igualdad
    const grouped = permutationImportance({ ...base, columnGroups: [{ name: 'a', columns: [0, 1] }, { name: 'ruido', columns: [2] }] });
    expect(grouped.featureNames).toEqual(['a', 'ruido']);
    expect(grouped.importance.length).toBe(2);
    expect(grouped.importance[0]!).toBeCloseTo(0, 10); // el grupo se baraja con la misma permutación
    expect(grouped.importance[1]!).toBeCloseTo(0, 10);
  });
});

describe('Contexto en profundidad: robustez (revisión)', () => {
  it('profundidad decreciente dentro de un pozo: error en español (el gradiente cambiaría de signo en silencio)', () => {
    expect(() => contextColumns([1, 2, 3, 4], [grad(1)], [3, 2, 1, 0])).toThrow(/creciente/);
    expect(() => buildModelFeatureMatrix({ GR: [1, 2, 3] }, ['GR', 'GR@grad1'], { depth: [0, 2, 1] })).toThrow(/creciente/);
    // Entre pozos la profundidad puede «volver atrás» (cada pozo empieza de nuevo); repetida o NaN no es decreciente.
    expect(() => contextColumns([1, 2, 3, 4], [mean(1)], [10, 11, 0, 1], [0, 0, 1, 1])).not.toThrow();
    expect(() => contextColumns([1, 2, 3, 4], [mean(1)], [0, 1, 1, 2])).not.toThrow();
    expect(() => contextColumns([1, 2, 3, 4], [mean(1)], [0, NaN, 2, 3])).not.toThrow();
  });

  it('irregularStepFraction: 0 con paso regular, fracción de pasos fuera de ±10 % del mediano', () => {
    expect(irregularStepFraction(ramp(100, 0.1524, 7633))).toBe(0);
    // 9 pasos de 1 m y 1 hueco de 5 m: 1 de 10 pasos irregular.
    expect(irregularStepFraction([...ramp(10, 1), 14])).toBeCloseTo(0.1, 10);
    expect(irregularStepFraction([5])).toBeNaN();
  });

  it('desvío con sumas acumuladas: sin cancelación apreciable tras miles de muestras de amplitud alta', () => {
    // 30 000 muestras de GR ~ 100–400 y al final un tramo constante: el desvío exacto es 0. El error de E[x²] − E[x]²
    // crece con la suma acumulada; tiene que quedar muy por debajo del primer borde del bosque (~1 API en GR@std2).
    const rng = mulberry32(21);
    const n = 30000;
    const v = Array.from({ length: n }, (_, i) => (i < n - 50 ? 100 + 300 * rng() : 123.4));
    const [s, m] = contextColumns(v, [std(2), mean(2)], ramp(n, 0.1524));
    expect(s![n - 20]!).toBeLessThan(1e-3);
    expect(m![n - 20]!).toBeCloseTo(123.4, 3);
  });
});
