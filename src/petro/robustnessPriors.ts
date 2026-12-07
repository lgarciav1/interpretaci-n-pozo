/**
 * INCERTIDUMBRES POR PARÁMETRO para «¿Qué tendría que pasar?» (src/petro/robustness.ts).
 *
 * Tabla indexada por la CLAVE DE ALMACENAMIENTO del parámetro (`paramStorageKey`, src/core/params.ts): la clave a secas
 * para los compartidos (src/modules/sharedParams.ts: `grClean`, `m`, `vshCutoff`…) y `moduloId.clave` para los
 * propios de un módulo (`rw-manual.rwRef`, `phi-density.rhoMa`…). Un test verifica que cada clave exista de verdad en el
 * registro de módulos como parámetro numérico.
 *
 * Cada entrada da:
 *   kind 'abs'  σ está en las unidades del parámetro.
 *   kind 'rel'  σ es una FRACCIÓN del valor base (σ_físico = sigma·|base|); se usa para magnitudes que se mueven en
 *               escala logarítmica o por factor (Rw, Rsh, permeabilidad de corte).
 *   min, max    cotas físicas absolutas (unidades del parámetro): el rango en que el parámetro tiene sentido físico
 *               (no el rango del slider). Las cotas son las de los módulos salvo donde se indica.
 *   note        fundamento del σ y fuente.
 *
 * Qué es y qué no es cada σ. No existe una norma que fije la incertidumbre 1σ de estos parámetros. Cada nota empieza
 * con una de dos etiquetas, con un criterio único:
 *   [Rango publicado]    σ = la mitad del semirrango típico que publica la fuente citada, o sea el rango completo
 *                        ≈ ±2σ (σ = rango/4). El rango y su fuente están en la nota.
 *   [Criterio de práctica]  no hay un rango publicado que se pueda dividir: σ es una dispersión razonable entre
 *                        intérpretes o métodos, dicha como tal en la nota. Es juicio, no medición.
 * Cada nota dice además cuándo conviene cambiarla (un núcleo con datos de laboratorio de m y n, un análisis de agua
 * certificado…). La usuaria puede reemplazarlos en la pantalla; esta tabla es el valor inicial.
 *
 * a (factor de tortuosidad) NO está en la tabla: a y m no son independientes, porque el factor de formación es
 * F = a/φ^m y la búsqueda movería los dos por separado y armaría pares (a, m) que no describen ninguna roca. Se
 * adopta la convención de Archie, a = 1 fijo, y la incertidumbre del factor de formación se carga en m (ver su nota).
 * Si la usuaria cambia a en el módulo, esa es una decisión de modelo, no una incertidumbre explorada aquí.
 *
 * Restricción conjunta (Vsh): grClean < grShale. Las dimensiones del buscador tienen cotas independientes, así que no
 * se aplica como cota dependiente; en su lugar `orderViolations` la verifica en cada punto que evalúa el runtime
 * (`src/core/robustness/run.ts`: un punto que la viola cuenta como «no cambia nada»). Además se puede
 * demostrar que no se alcanza dentro del radio por defecto: con los σ de esta tabla (5 y 10 gAPI) cruzar las líneas
 * base exige moverlas en conjunto una distancia (grShale − grClean)/√(5² + 10²) σ = Δ/11,2 σ, y con las bases de
 * 30 y 120 gAPI son 8,0 σ > R = 4 σ. Con una separación menor que 45 gAPI sí puede alcanzarse: usar `orderViolations`.
 *
 * No están, a propósito, los parámetros cuya incertidumbre no se puede fundamentar con una fuente o un criterio
 * defendible: elecciones de método (percentil de Rwa, espesor mínimo de capa, tolerancias de banderas), factores de
 * ajuste de modelos de permeabilidad o de presión capilar (cada uno depende del ajuste a la corona del pozo),
 * temperaturas y gradiente geotérmico (su σ depende de la corrección de las temperaturas de fondo medidas),
 * Rmf y SP (dependen del encabezado de cada registro) y los parámetros volumétricos (Bo, Bg, área: no son de la
 * interpretación de perfiles).
 *
 * Referencias:
 *   Archie, G. E. (1942). The electrical resistivity log as an aid in determining some reservoir characteristics.
 *     Trans. AIME 146, 54-62.
 *   Winsauer, W. O., Shearin, H. M., Masson, P. H. y Williams, M. (1952). Resistivity of brine-saturated sands in
 *     relation to pore geometry. AAPG Bulletin 36(2), 253-277.
 *   Poupon, A. y Leveaux, J. (1971). Evaluation of water saturation in shaly formations. The Log Analyst 12(4), 3-8.
 *   Asquith, G. y Krygowski, D. (2004). Basic Well Log Analysis, 2.ª ed. AAPG Methods in Exploration 16.
 *   Bassiouni, Z. (1994). Theory, Measurement, and Interpretation of Well Logs. SPE Textbook Series 4.
 *   Wyllie, M. R. J., Gregory, A. R. y Gardner, L. W. (1956). Elastic wave velocities in heterogeneous and porous
 *     media. Geophysics 21(1), 41-70.
 *   Adams, S. J. (2005). Quantifying petrophysical uncertainties. SPE 93125.
 *   Worthington, P. F. y Cosentino, L. (2005). The role of cutoffs in integrated reservoir studies. SPE Reservoir
 *     Evaluation & Engineering 8(4), 276-290.
 *   Moore, W. R., Ma, Y. Z., Urdea, J. y Bratton, T. (2011). Uncertainty analysis in well-log and petrophysical
 *     interpretations. En Ma y La Pointe (eds.), Uncertainty Analysis and Reservoir Modeling, AAPG Memoir 96.
 *   Rider, M. y Kennedy, M. (2011). The Geological Interpretation of Well Logs, 3.ª ed. Rider-French Consulting.
 *   Schlumberger (2009). Log Interpretation Charts.
 */

export interface ParamPrior {
  kind: 'abs' | 'rel';
  /** σ en unidades del parámetro (kind 'abs') o fracción del valor base (kind 'rel'). */
  sigma: number;
  /** Cota física inferior (unidades del parámetro). */
  min: number;
  /** Cota física superior. */
  max: number;
  label: string;
  note: string;
}

export const PARAM_PRIORS: Record<string, ParamPrior> = {
  // --- Volumen de arcilla (índice de rayos gamma) ---------------------------------------------------------------
  grClean: {
    kind: 'abs',
    sigma: 5,
    min: 0,
    max: 150,
    label: 'GR de arena limpia',
    note: '[Criterio de práctica] La línea base de arena limpia se elige a ojo sobre un histograma o un perfil con la dispersión estadística propia de la herramienta: ±5 gAPI entre intérpretes y entre lecturas razonables de la misma arena. Asquith y Krygowski (2004) y Rider y Kennedy (2011) describen la elección de las líneas base como un juicio del intérprete; no fijan un σ. Conviene ampliarlo si la zona no tiene una arena limpia clara. Debe cumplirse grClean < grShale (ver el encabezado de este archivo).',
  },
  grShale: {
    kind: 'abs',
    sigma: 10,
    min: 20,
    max: 300,
    label: 'GR de arcilla',
    note: '[Criterio de práctica] La línea de arcilla es más variable que la de arena (arcillas radiactivas, intervalos calcáreos, ensanchamientos): ±10 gAPI, el doble que la arena limpia. Mismo fundamento que grClean (juicio del intérprete descrito en Asquith y Krygowski 2004, sin σ normativo). Debe cumplirse grClean < grShale.',
  },

  // --- Porosidad ------------------------------------------------------------------------------------------------
  'phi-density.rhoMa': {
    kind: 'abs',
    sigma: 0.02,
    min: 2,
    max: 3.2,
    label: 'Densidad de la matriz',
    note: '[Rango publicado] Densidad de grano de una arenisca con feldespato y cemento calcáreo: de 2,63 (cuarzo con algo de feldespato) a 2,71 g/cm³ (calcita), ver Schlumberger (2009) y Asquith y Krygowski (2004); el rango completo de 0,08 ≈ ±2σ → σ = 0,02 g/cm³. Si hay corona, la densidad de grano medida es mejor (módulo de calibración con corona).',
  },
  'phi-density.rhoFl': {
    kind: 'abs',
    sigma: 0.05,
    min: 0.6,
    max: 1.3,
    label: 'Densidad del fluido',
    note: '[Criterio de práctica] Filtrado dulce ≈ 1,0 g/cm³ y salado ≈ 1,1 (Schlumberger 2009); en la zona lavada con hidrocarburo residual la densidad aparente baja (≈ 0,8-0,9). No hay un rango publicado único: ±0,05 g/cm³ es una dispersión razonable entre elegir filtrado puro o mezcla con hidrocarburo en la zona investigada.',
  },
  dtMa: {
    kind: 'abs',
    sigma: 1.1,
    min: 38,
    max: 70,
    label: 'Δt de la matriz',
    note: '[Rango publicado] Arenisca consolidada: 51,0-51,3 µs/ft (Schlumberger 2009; Asquith y Krygowski 2004) a 55,5 (Wyllie et al. 1956). El rango entre convenciones de 4,5 µs/ft ≈ ±2σ → σ = 1,1 µs/ft.',
  },
  'phi-sonic-wyllie.dtFl': {
    kind: 'abs',
    sigma: 1,
    min: 150,
    max: 240,
    label: 'Δt del fluido',
    note: '[Rango publicado] Filtrado salado ≈ 185 y dulce 189 µs/ft (Asquith y Krygowski 2004; Schlumberger 2009). El rango de 4 µs/ft ≈ ±2σ → σ = 1 µs/ft.',
  },

  // --- Agua de formación ----------------------------------------------------------------------------------------
  'rw-manual.rwRef': {
    kind: 'rel',
    sigma: 0.2,
    min: 0.005,
    max: 5,
    label: 'Rw',
    note: '[Criterio de práctica] Rw de análisis de agua, catálogo o encabezado frente a la que sale del SP o de Rwa suele diferir entre 10 y 30 % entre métodos en un mismo reservorio (ver Bassiouni 1994; Asquith y Krygowski 2004; Adams 2005 sobre el aporte de Rw a la incertidumbre de Sw): ±20 % del valor base. Es un σ relativo: Rw se mueve en factor, no en suma.',
  },

  // --- Saturación de agua (Archie, Simandoux, Indonesia) ---------------------------------------------------------
  // `a` no está: es colineal con m (F = a/φ^m); se fija a = 1 y la incertidumbre del factor de formación va en m.
  m: {
    kind: 'abs',
    sigma: 0.1,
    min: 1,
    max: 3.5,
    label: 'Exponente de cementación (m)',
    note: '[Rango publicado] Areniscas: 1,8-2,2 (Asquith y Krygowski 2004; Archie 1942 da 1,8-2,0 en areniscas consolidadas y Winsauer et al. 1952, 2,15); rango de 0,4 ≈ ±2σ → σ = 0,1. Con a = 1 fijo (convención de Archie), m absorbe también la incertidumbre del factor de formación F = a/φ^m: por eso `a` no se varía por separado (a y m son colineales y la búsqueda armaría pares (a, m) que no existen en ninguna roca). En carbonatos con porosidad vugular o fracturada la dispersión es mayor: ampliar con datos de corona (factor de formación).',
  },
  n: {
    kind: 'abs',
    sigma: 0.15,
    min: 1,
    max: 4,
    label: 'Exponente de saturación (n)',
    note: '[Criterio de práctica] n ≈ 2 en rocas mojables al agua (Archie 1942); en laboratorio aparecen valores mayores (2,2-2,5 o más) en rocas mojables al petróleo o con arcillas. No hay un rango publicado único: σ = 0,15 es una dispersión razonable de n medido (Worthington y Cosentino 2005 y Moore et al. 2011 tratan n entre las fuentes dominantes de incertidumbre de Sw). Con medidas de laboratorio en el pozo, reemplazar.',
  },
  rsh: {
    kind: 'rel',
    sigma: 0.25,
    min: 0.1,
    max: 100,
    label: 'Resistividad de la arcilla (Rsh)',
    note: '[Criterio de práctica] Se lee de arcillas adyacentes (Poupon y Leveaux 1971; Bassiouni 1994): la dispersión entre arcillas vecinas, ensanchamientos y la elección del intervalo hace que el valor se mueva en factor, no en suma: ±25 % del valor base (σ relativo).',
  },

  // --- Cutoffs (incertidumbre práctica de la elección) -----------------------------------------------------------
  vshCutoff: {
    kind: 'abs',
    sigma: 0.05,
    min: 0,
    max: 1,
    label: 'Vsh máxima',
    note: '[Criterio de práctica] La elección del corte de arcillosidad (típicamente 0,3-0,5 según la zona y el propósito) es un juicio documentado en cada estudio (Worthington y Cosentino 2005: los cortes dependen del uso y no son propiedades de la roca). ±0,05 v/v ≈ ±12 % de 0,4.',
  },
  phiCutoff: {
    kind: 'abs',
    sigma: 0.01,
    min: 0,
    max: 0.4,
    label: 'Porosidad mínima',
    note: '[Criterio de práctica] El corte de porosidad se justifica con la permeabilidad mínima de producción y la relación φ-k de corona (Worthington y Cosentino 2005); ±0,01 v/v (una unidad de porosidad) es la dispersión razonable de esa elección y del ajuste φ-k que la sostiene.',
  },
  swCutoff: {
    kind: 'abs',
    sigma: 0.05,
    min: 0,
    max: 1,
    label: 'Sw máxima',
    note: '[Criterio de práctica] Se elige con la curva de presión capilar o el flujo fraccional (Worthington y Cosentino 2005); ±0,05 v/v ≈ ±8 % de 0,6.',
  },
  permCutoff: {
    kind: 'rel',
    sigma: 0.9,
    min: 0.001,
    max: 1000,
    label: 'Permeabilidad mínima',
    note: '[Criterio de práctica] Los valores usuales dependen del fluido: 0,1 mD para gas y 1 mD para petróleo (los de la ayuda del módulo de cutoffs; Worthington y Cosentino 2005 tratan los cortes como dependientes del fluido y de la aplicación). Entre las dos convenciones hay una década, así que con base 1 mD se toma σ = 0,9·base: 0,1 mD queda a ≈ 1σ por debajo. Un σ relativo menor (p. ej. 0,5) dejaría la alternativa gas/petróleo a casi 2σ y subestimaría esa elección. Con base 0,1 mD el σ es de 0,09 mD. Solo interviene con el corte de permeabilidad activado.',
  },
};

/**
 * Restricciones de orden entre parámetros (cotas dependientes que el buscador no puede expresar, porque cada
 * dimensión tiene cotas independientes). Devuelve las violadas dado un valor por clave de almacenamiento; las claves
 * ausentes no se evalúan. Hoy: grClean < grShale (si no, Vsh no está definido). Ver el encabezado de este archivo.
 */
export function orderViolations(values: Readonly<Record<string, number>>): string[] {
  const out: string[] = [];
  const c = values.grClean;
  const sh = values.grShale;
  if (c !== undefined && sh !== undefined && !(c < sh)) out.push('grClean debe ser menor que grShale');
  return out;
}

/**
 * σ y cotas físicas de un parámetro dado su valor base, o `null` si no hay prior defendible para esa clave (o el
 * valor base no permite fijar σ). Para 'rel', σ = sigma·|base|; las cotas son siempre absolutas.
 */
export function priorFor(key: string, base: number): { sigma: number; min: number; max: number } | null {
  const p = Object.prototype.hasOwnProperty.call(PARAM_PRIORS, key) ? PARAM_PRIORS[key] : undefined;
  if (!p || !Number.isFinite(base)) return null;
  const sigma = p.kind === 'rel' ? p.sigma * Math.abs(base) : p.sigma;
  if (!(sigma > 0) || !Number.isFinite(sigma)) return null;
  return { sigma, min: p.min, max: p.max };
}
