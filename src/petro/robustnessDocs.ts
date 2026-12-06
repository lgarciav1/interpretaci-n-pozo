/**
 * Documentación de «¿Qué tendría que pasar?» (búsqueda de la vuelta de una conclusión) para el módulo Ecuaciones.
 * Las ecuaciones solo se muestran en la pantalla «Ecuaciones», nunca en la interfaz del panel.
 * Implementación: `src/petro/robustness.ts`; incertidumbres por parámetro: `src/petro/robustnessPriors.ts`.
 */
import type { ModuleDocs } from '../core/module';

export const ROBUSTNESS_DOCS: ModuleDocs = {
  summary:
    'Para cada conclusión de una zona (por ejemplo, «el pay neto no cae debajo de la mitad») se busca la combinación de parámetros de interpretación MÁS PLAUSIBLE que la da vuelta. Cada parámetro se mide en unidades de su incertidumbre (σ) y la distancia euclídea del punto de vuelta al valor actual es el «margen» de la conclusión: menor que 1 σ es frágil, entre 1 y 2 σ moderada y desde 2 σ robusta. La búsqueda de objetivo («quiero 30 m de pay») usa el mismo método y devuelve el cambio más plausible que lo logra. Las métricas del Sumario son escalonadas (cambian de a muestras), por lo que no hay derivadas: la búsqueda trabaja solo con el predicado exacto, bisecando a lo largo de los ejes de cada parámetro, de la dirección combinada que sale de los interceptos y de un refinamiento local por patrones. Con σ razonables y sin correlaciones entre parámetros, el margen es una medida de fragilidad comparativa; no es un intervalo de confianza ni reemplaza una simulación de Monte Carlo.',
  equations: [
    {
      latex: 'x_i = \\frac{\\theta_i - \\theta_i^{0}}{\\sigma_i},\\qquad \\ell_i = \\frac{\\theta_i^{\\min} - \\theta_i^{0}}{\\sigma_i} \\;\\le\\; x_i \\;\\le\\; \\frac{\\theta_i^{\\max} - \\theta_i^{0}}{\\sigma_i} = u_i',
      description:
        'Normalización por incertidumbre: x_i es el desplazamiento del parámetro i en σ (θ⁰ es el valor actual y σ_i la incertidumbre 1σ en las unidades físicas del parámetro). Las cotas físicas (θ_min, θ_max) se convierten a σ y pueden ser asimétricas: una cota cercana limita el lado en que ese parámetro puede moverse.',
    },
    {
      latex: 'r^{*} = \\min_{x}\\;\\lVert x \\rVert_2 \\quad\\text{sujeto a}\\quad \\neg C\\bigl(\\theta(x)\\bigr),\\;\\; \\ell \\le x \\le u',
      description:
        'Problema de norma mínima: C es la conclusión (un predicado sobre las métricas del Sumario). r* es el margen, en σ, de la conclusión. Es el radio de robustez del análisis info-gap (Ben-Haim 2006) con un conjunto de incertidumbre elipsoidal {θ : ‖x(θ)‖ ≤ α}: la conclusión se mantiene para todo desplazamiento de tamaño menor que r*.',
    },
    {
      latex: 'x_i^{*} = \\frac{s_i / r_i}{\\sum_{j} r_j^{-2}},\\qquad r^{*} = \\Bigl(\\sum_{j} r_j^{-2}\\Bigr)^{-1/2}',
      description:
        'Regla del punto lineal: r_i es el intercepto del parámetro i (cuánto hace falta moverlo SOLO a él, en σ, para dar vuelta la conclusión) y s_i = ±1 el signo del lado de menor intercepto. Si la frontera fuera el hiperplano Σ s_i x_i / r_i = 1, este punto es el de norma mínima; con interceptos iguales a r entre d parámetros resulta r*= r/√d. Se usa como dirección de búsqueda y se biseca el predicado exacto a lo largo de ella; el refinamiento local corrige la no linealidad y las cotas activas (donde una componente queda fija en su cota y las demás completan el cambio).',
    },
    {
      latex: 'q_i = \\frac{x_i^{2}}{\\lVert x \\rVert^{2}},\\qquad \\sum_i q_i = 1',
      description:
        'Aporte de cada parámetro a la vuelta: la fracción del cuadrado de la distancia que le corresponde. Ordena los parámetros por cuánto hay que moverlos en la combinación más plausible, no por su sensibilidad individual.',
    },
    {
      latex: '\\text{margen}\\; r^{*}\\;\\longrightarrow\\;\\begin{cases}\\text{fr\\\'agil} & r^{*} < 1\\\\ \\text{moderada} & 1 \\le r^{*} < 2\\\\ \\text{robusta} & r^{*} \\ge 2\\end{cases}',
      description:
        'Clasificación operativa. Con incertidumbres gaussianas independientes, 1 σ deja fuera ≈ 68 % de la incertidumbre de un parámetro y 2 σ ≈ 95 %: una conclusión que se da vuelta con menos de 1 σ lo hace dentro del rango habitual de la interpretación. Son umbrales de trabajo, no un criterio normativo. Sin vuelta dentro del radio máximo (4 σ por defecto) la conclusión se declara robusta.',
    },
    {
      latex: 'P_{\\mathrm{vuelta}} \\approx \\Phi(-r^{*}) = \\tfrac{1}{2}\\,\\mathrm{erfc}\\!\\left(\\frac{r^{*}}{\\sqrt{2}}\\right)',
      description:
        'Probabilidad aproximada de que la conclusión se dé vuelta si los parámetros son gaussianos independientes y la frontera es un hiperplano a distancia r* (índice de confiabilidad de Hasofer y Lind, método FORM). Φ(−1) = 0,159; Φ(−2) = 0,0228; Φ(−3) = 0,00135. Es orientativa: las fronteras escalonadas, las cotas físicas y las correlaciones entre parámetros (por ejemplo a y m) la modifican.',
    },
    {
      latex: 'x^{*} = \\arg\\min_{x}\\;\\lVert x \\rVert_2 \\quad\\text{sujeto a}\\quad M\\bigl(\\theta(x)\\bigr) \\ge M^{\\mathrm{obj}}\\;\\;(\\text{o } \\le \\text{ si } M^{\\mathrm{obj}} < M^{0})',
      description:
        'Búsqueda de objetivo: M es una métrica del Sumario (pay neto, Sw, φ, h·φ·Sh…), M⁰ su valor actual y M_obj el valor pedido. El sentido de la desigualdad lo fija la comparación entre el objetivo y el valor actual. Es la misma búsqueda de norma mínima con la conclusión «M no llega al objetivo».',
    },
  ],
  references: [
    'Ben-Haim, Y. (2006). Info-Gap Decision Theory: Decisions under Severe Uncertainty, 2.ª ed. Academic Press (radio de robustez ante un modelo de incertidumbre acotado).',
    'Hasofer, A. M. y Lind, N. C. (1974). Exact and invariant second-moment code format. Journal of the Engineering Mechanics Division, ASCE 100(EM1), 111-121 (punto de diseño: de menor distancia a la frontera en el espacio normalizado).',
    'Moore, W. R., Ma, Y. Z., Urdea, J. y Bratton, T. (2011). Uncertainty analysis in well-log and petrophysical interpretations. En Ma, Y. Z. y La Pointe, P. R. (eds.), Uncertainty Analysis and Reservoir Modeling, AAPG Memoir 96.',
    'Adams, S. J. (2005). Quantifying petrophysical uncertainties. SPE 93125, SPE Asia Pacific Oil and Gas Conference and Exhibition.',
    'Worthington, P. F. y Cosentino, L. (2005). The role of cutoffs in integrated reservoir studies. SPE Reservoir Evaluation & Engineering 8(4), 276-290.',
  ],
  notes:
    'Las incertidumbres σ de cada parámetro y sus cotas físicas están tabuladas con su fundamento en robustnessPriors.ts: son criterios de práctica documentados, ajustables por la usuaria, no valores universales. El método no supone correlaciones entre parámetros (a y m, por ejemplo, covarían en la práctica): un par correlacionado puede dar un margen menor que el informado si se mueven juntos. La búsqueda es determinista y local con varios arranques: el punto devuelto da vuelta la conclusión de forma exacta y está a una tolerancia (0,02 σ) de la frontera sobre su rayo, pero para fronteras escalonadas o no convexas no se garantiza que sea el mínimo global.',
};
