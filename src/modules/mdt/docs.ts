/**
 * Documentación de Presiones MDT (gradientes, contactos, exceso de presión y EMW) para el módulo Ecuaciones.
 * Las ecuaciones solo se muestran en la pantalla «Ecuaciones», nunca en la interfaz del panel MDT.
 * Ver `docs/decisiones/0089-exceso-de-presion-y-emw-en-mdt.md` y `docs/decisiones/0103-compartimentos-de-presion-mdt.md`.
 */
import type { ModuleDocs } from '../../core/module';

export const MDT_DOCS: ModuleDocs = {
  summary:
    'Interpretación de presiones de formación (MDT/RFT/XPT): ajuste lineal de gradientes por fluido en presión absoluta, detección de contactos (CGP, CAP/FWL, CGA) por intersección de rectas, visualización en Exceso de presión respecto de una columna hidrostática de referencia y en Densidad Equivalente de Lodo (EMW) referida al datum de superficie z = 0. En ausencia de columna TVD o de datum verificado, los cálculos sobre profundidad medida (MD) asumen pozo vertical y datum en superficie; en pozos desviados las densidades y la EMW resultan subestimadas. Una regresión zonal con densidad aparente mayor a 1,25 g/cm³ excede el rango físico de una salmuera continua y sugiere compartimentalización o sobrepresión escalonada.',
  equations: [
    {
      latex: '\\frac{dP}{dz} = \\rho\\,g \\qquad (g = 9{,}80665\\;\\mathrm{m/s^2})',
      description: 'Gradiente hidrostático de una columna continua de fluido: 1 g/cm³ equivale a 9,80665 kPa/m y a 0,43353 psi/ft.',
    },
    {
      latex: 'P_{\\mathrm{ex}}(z) = P(z) - \\bigl[P_0 + \\rho_{\\mathrm{ref}}\\,g\\,(z - z_0)\\bigr]',
      description: 'Exceso de presión respecto de una columna de densidad ρ_ref (g/cm³) con referencia (z₀, P₀). Con P₀ anclado a la primera prueba incluida en z₀ se centra en 0; con z₀ = 0 y P₀ = 0 expresa la sobrepresión sobre la hidrostática desde superficie.',
    },
    {
      latex: '\\frac{dP_{\\mathrm{ex}}}{dz} = (\\rho_{\\mathrm{fluido}} - \\rho_{\\mathrm{ref}})\\,g',
      description: 'Proyección exacta de una recta de fluido al espacio de exceso: si ρ_fluido = ρ_ref la recta se dibuja vertical (pendiente 0) y el corte de dos rectas conserva idéntica profundidad de contacto.',
    },
    {
      latex: '\\rho_{\\mathrm{eq}}(z) = \\frac{P(z)}{g\\,z} \\qquad (z > 0,\\;P \\ge 0,\\;\\text{datum } z = 0)',
      description: 'Densidad equivalente de lodo (EMW) en g/cm³ (con P en kPa y z en m) o en lb/gal (1 g/cm³ = 8,3454 lb/gal; 1 lb/gal = 12/231 ≈ 0,05195 psi/ft, valor exacto de la aproximación de campo 0,052).',
    },
    {
      latex: '\\rho_{\\mathrm{ap}} > 1{,}25\\;\\mathrm{g/cm^3}',
      description: 'Umbral diagnóstico de densidad aparente no física en una regresión zonal: excede una salmuera saturada (0,98–1,20 g/cm³) y sugiere sellos, compartimentalización o sobrepresión escalonada.',
    },
    {
      latex: 'P(z) = a_j + b\\,z \\quad(\\text{común}),\\qquad P(z) = a_j + b_j\\,z \\quad(\\text{independiente}),\\qquad j = \\#\\{z^{*}_i < z\\}',
      description: 'Modelo por tramos de compartimentos de presión: los quiebres z*₁ < … < z*ₖ parten la serie en k + 1 rectas. En «gradiente común» todos los compartimentos comparten la pendiente b (mismo fluido, ANCOVA) y difieren solo en la ordenada a_j; en «independiente» cada uno tiene su propia pendiente b_j. Un punto con z igual al quiebre queda en el compartimento de arriba.',
    },
    {
      latex: 'b = \\frac{\\sum_j S_{xy,j}}{\\sum_j S_{xx,j}},\\quad a_j = \\bar P_j - b\\,\\bar z_j,\\quad \\mathrm{SE}(b) = \\frac{\\sigma}{\\sqrt{\\sum_j S_{xx,j}}},\\quad \\sigma^2 = \\frac{\\mathrm{RSS}}{n-p}',
      description: 'Mínimos cuadrados con gradiente común (S_xx,j y S_xy,j son las sumas centradas en la media de cada compartimento). Parámetros p = (k + 1) + 1. En el modo independiente, b_j = S_xy,j / S_xx,j, SE(b_j) = σ_j/√S_xx,j con σ_j² = RSS_j/(n_j − 2) y p = 2(k + 1). La densidad del fluido es ρ [g/cm³] = b [psi/m] / 1,422334 = b [psi/ft] / 0,4335275 y su error estándar se convierte con la misma constante.',
    },
    {
      latex: '\\Delta P = \\hat P_{j+1}(z_s) - \\hat P_j(z_s),\\qquad z_s = \\tfrac{1}{2}\\bigl(z_{\\mathrm{last},\\,j} + z_{\\mathrm{first},\\,j+1}\\bigr)',
      description: 'Salto de presión entre compartimentos vecinos, evaluado en el punto medio entre la última prueba de arriba y la primera de abajo. Con gradiente común las rectas son paralelas y ΔP = (P̄_{j+1} − P̄_j) − b·(z̄_{j+1} − z̄_j) no depende de z_s; su varianza es σ²·(1/n_j + 1/n_{j+1} + (z̄_{j+1} − z̄_j)²/Σ S_xx). Un ΔP positivo y significativo indica un sello (o sobrepresión escalonada, o supercarga).',
    },
    {
      latex: '\\mathrm{BIC} = n\\,\\ln\\frac{\\mathrm{RSS}}{n} + p\\,\\ln n,\\qquad \\Delta\\mathrm{BIC}_k = \\mathrm{BIC}_{k-1} - \\mathrm{BIC}_{k} \\ge 10',
      description: 'Criterio de información bayesiano (Schwarz) para elegir el número de quiebres. Se acepta un quiebre más solo si mejora el BIC en 10 o más (evidencia «muy fuerte», Kass y Raftery), con regla secuencial desde k = 0: evita sobresegmentar cuando hay curvatura del gradiente en lugar de un salto. RSS/n tiene un piso de (10⁻³ psi)² para que los ajustes exactos den un BIC finito.',
    },
  ],
  references: [
    'Dake, L. P. (1978). Fundamentals of Reservoir Engineering, cap. 1.4. Elsevier.',
    'Bourgoyne, A. T. et al. (1986). Applied Drilling Engineering, SPE Textbook Series Vol. 2, cap. 6.',
    'Mouchet, J. P. y Mitchell, A. (1989). Abnormal Pressures While Drilling. Elf Aquitaine.',
    'Schlumberger (2006). Fundamentals of Formation Testing, cap. 4 (gradientes, contactos y gráficos de exceso de presión).',
    'Schwarz, G. (1978). Estimating the dimension of a model. The Annals of Statistics 6(2), 461-464.',
    'Kass, R. E. y Raftery, A. E. (1995). Bayes factors. Journal of the American Statistical Association 90(430), 773-795.',
    'Draper, N. R. y Smith, H. (1998). Applied Regression Analysis, 3.ª ed., cap. 1 (mínimos cuadrados y errores estándar) y tratamiento de variables indicadoras (ordenadas distintas con pendiente común). Wiley.',
  ],
};
