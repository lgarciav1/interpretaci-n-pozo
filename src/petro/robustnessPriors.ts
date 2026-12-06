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
 * Qué es y qué no es cada σ. No existe una norma que fije la incertidumbre 1σ de estos parámetros: son criterios de
 * práctica construidos con los rangos que publica la literatura (la mitad del rango típico ≈ 2σ, salvo que se diga
 * otra cosa) y con la dispersión entre métodos de medirlos. Por eso cada nota dice en qué se apoya y cuándo conviene
 * cambiarla (un núcleo con datos de laboratorio de m y n, un análisis de agua certificado…). La usuaria puede
 * reemplazarlos en la pantalla; esta tabla es el valor inicial.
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
    note: 'La línea base de arena limpia se elige a ojo sobre un histograma o un perfil con dispersión estadística propia de la herramienta; el criterio práctico es ±5 gAPI entre intérpretes y entre lecturas razonables de la misma arena. Asquith y Krygowski (2004) y Rider y Kennedy (2011) describen la elección de las líneas base como un juicio del intérprete; no fijan un σ. Conviene ampliarlo si la zona no tiene una arena limpia clara.',
  },
  grShale: {
    kind: 'abs',
    sigma: 10,
    min: 20,
    max: 300,
    label: 'GR de arcilla',
    note: 'La línea de arcilla es más variable que la de arena (arcillas radiactivas, intervalos calcáreos, ensanchamientos): ±10 gAPI como criterio práctico (el doble que la arena limpia). Mismo fundamento que grClean: juicio del intérprete descrito en Asquith y Krygowski (2004), sin σ normativo.',
  },

  // --- Porosidad ------------------------------------------------------------------------------------------------
  'phi-density.rhoMa': {
    kind: 'abs',
    sigma: 0.02,
    min: 2,
    max: 3.2,
    label: 'Densidad de la matriz',
    note: 'Cuarzo 2,65 g/cm³, calcita 2,71, dolomía 2,87 (Schlumberger 2009; Asquith y Krygowski 2004). En una arenisca real la mezcla de cuarzo, feldespatos, micas y cemento mueve la densidad de grano unas centésimas de g/cm³ (≈ 2,63-2,68 en areniscas habituales): ±0,02 g/cm³ ≈ 1 σ. Si hay corona, la densidad de grano medida es mejor (módulo de calibración con corona).',
  },
  'phi-density.rhoFl': {
    kind: 'abs',
    sigma: 0.05,
    min: 0.6,
    max: 1.3,
    label: 'Densidad del fluido',
    note: 'Filtrado dulce ≈ 1,0 g/cm³ y salado ≈ 1,1 (Schlumberger 2009); en la zona lavada con hidrocarburo residual la densidad aparente baja (≈ 0,8-0,9). ±0,05 g/cm³ cubre la elección entre filtrado y mezcla con hidrocarburo en la zona investigada; es un criterio de práctica, no una medida.',
  },
  dtMa: {
    kind: 'abs',
    sigma: 1.5,
    min: 38,
    max: 70,
    label: 'Δt de la matriz',
    note: 'Arenisca consolidada: 55,5 µs/ft (Wyllie et al. 1956) o 51,0-51,3 (Schlumberger 2009; Asquith y Krygowski 2004): un rango de ≈ 4,5 µs/ft entre convenciones, que se toma como ≈ 3σ → σ = 1,5 µs/ft.',
  },
  'phi-sonic-wyllie.dtFl': {
    kind: 'abs',
    sigma: 3,
    min: 150,
    max: 240,
    label: 'Δt del fluido',
    note: 'Filtrado dulce 189 µs/ft y salado ≈ 185 (Asquith y Krygowski 2004; Schlumberger 2009): la diferencia entre convenciones es ≈ 4-6 µs/ft, que se toma como ≈ 1,5-2σ → σ = 3 µs/ft.',
  },

  // --- Agua de formación ----------------------------------------------------------------------------------------
  'rw-manual.rwRef': {
    kind: 'rel',
    sigma: 0.2,
    min: 0.005,
    max: 5,
    label: 'Rw',
    note: 'Rw de análisis de agua, catálogo o encabezado frente a la que sale del SP o de Rwa suele diferir entre 10 y 30 % entre métodos en un mismo reservorio (criterio de práctica; ver Bassiouni 1994; Asquith y Krygowski 2004; Adams 2005 sobre la contribución de Rw a la incertidumbre de Sw). Se toma ±20 % del valor base. Es un σ relativo: Rw se mueve en factor, no en suma.',
  },

  // --- Saturación de agua (Archie, Simandoux, Indonesia) ---------------------------------------------------------
  a: {
    kind: 'abs',
    sigma: 0.1,
    min: 0.3,
    max: 2.5,
    label: 'Factor de tortuosidad (a)',
    note: 'Archie (1942) toma a = 1; Winsauer et al. (1952), con la fórmula de Humble, a = 0,62 y m = 2,15 para areniscas; Asquith y Krygowski (2004) recopilan a entre 0,62 y 1,0 para areniscas. Medio rango ≈ 0,2 ≈ 2σ → σ = 0,1. Atención: a y m están correlacionados (el mismo F con a menor requiere m mayor), así que variarlos por separado sobreestima la incertidumbre conjunta.',
  },
  m: {
    kind: 'abs',
    sigma: 0.1,
    min: 1,
    max: 3.5,
    label: 'Exponente de cementación (m)',
    note: 'Areniscas: 1,8-2,2 (Asquith y Krygowski 2004; el propio parámetro lo indica); Archie (1942) m ≈ 1,8-2,0 en areniscas consolidadas, Winsauer et al. (1952) 2,15. Se toma ese rango típico como ≈ ±2σ → σ = 0,1. En carbonatos con porosidad vugular o fracturada la dispersión es mayor: ampliar con datos de corona (factor de formación).',
  },
  n: {
    kind: 'abs',
    sigma: 0.15,
    min: 1,
    max: 4,
    label: 'Exponente de saturación (n)',
    note: 'n ≈ 2 en rocas mojables al agua (Archie 1942); valores de laboratorio mayores (2,2-2,5 o más) en rocas mojables al petróleo o con arcillas. σ = 0,15 cubre la dispersión habitual de n medido en laboratorio como criterio de práctica (Worthington y Cosentino 2005 y Moore et al. 2011 tratan n entre las fuentes dominantes de incertidumbre de Sw). Con medidas de laboratorio en el pozo, reemplazar.',
  },
  rsh: {
    kind: 'rel',
    sigma: 0.25,
    min: 0.1,
    max: 100,
    label: 'Resistividad de la arcilla (Rsh)',
    note: 'Se lee de arcillas adyacentes (Poupon y Leveaux 1971; Bassiouni 1994): la dispersión entre arcillas vecinas, ensanchamientos y la elección del intervalo hace que el valor se mueva en factor, no en suma. Criterio de práctica: ±25 % del valor base (σ relativo).',
  },

  // --- Cutoffs (incertidumbre práctica de la elección) -----------------------------------------------------------
  vshCutoff: {
    kind: 'abs',
    sigma: 0.05,
    min: 0,
    max: 1,
    label: 'Vsh máxima',
    note: 'La elección del corte de arcillosidad (típicamente 0,3-0,5 según la zona y el propósito) es un juicio documentado en cada estudio (Worthington y Cosentino 2005: los cortes dependen del uso y no son propiedades de la roca). ±0,05 v/v es la incertidumbre práctica de esa elección (≈ ±12 % de 0,4).',
  },
  phiCutoff: {
    kind: 'abs',
    sigma: 0.01,
    min: 0,
    max: 0.4,
    label: 'Porosidad mínima',
    note: 'El corte de porosidad se justifica con la permeabilidad mínima de producción y la relación φ-k de corona (Worthington y Cosentino 2005); ±0,01 v/v (una unidad de porosidad) es la incertidumbre práctica de esa elección y del ajuste φ-k que la sostiene.',
  },
  swCutoff: {
    kind: 'abs',
    sigma: 0.05,
    min: 0,
    max: 1,
    label: 'Sw máxima',
    note: 'Se elige con la curva de presión capilar o el flujo fraccional (Worthington y Cosentino 2005); ±0,05 v/v es la incertidumbre práctica de esa elección (≈ ±8 % de 0,6).',
  },
  permCutoff: {
    kind: 'rel',
    sigma: 0.5,
    min: 0.001,
    max: 1000,
    label: 'Permeabilidad mínima',
    note: 'El corte de permeabilidad se mueve en factor (0,1 mD para gas y 1 mD para petróleo como valores usuales; Worthington y Cosentino 2005): ±50 % del valor base (σ relativo, equivale a ≈ ±0,2 décadas).',
  },
};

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
