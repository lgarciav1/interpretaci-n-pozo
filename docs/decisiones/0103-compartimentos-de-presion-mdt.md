# 0103 — Detección de compartimentos de presión en MDT

Fecha: 2026-12-06. Sigue a la 0009 (presiones MDT y conjuntos de puntos) y a la 0089 (exceso de presión y EMW; ahí «no se implementa la partición automática de compartimentos»).

## Problema

En la Zona D del pozo del TP (31 pruebas MDT, `7.977–8.121 m`) una única recta de presión contra profundidad da una densidad aparente de `1,69 g/cm³`, no física (por encima de cualquier salmuera). La app hoy solo avisa «Posible compartimentalización» (`APPARENT_DENSITY_COMPARTMENT_LIMIT = 1,25 g/cm³` en `src/petro/pressure.ts`) pero no dice dónde están los sellos ni qué gradiente tiene cada compartimento. Hay dos saltos visibles: `8.070,95 → 8.075,25 m` (+61,6 psi en 4,3 m) y `8.103,13 → 8.114,45 m` (+50,7 psi en 11,3 m). El módulo obligatorio «Presiones MDT» pide gradientes por fluido, densidad de fluido y contactos: sin separar los compartimentos esos gradientes no se pueden leer.

## Decisión

### 1. Modelo

Motor puro `src/petro/pressureCompartments.ts`. Las pruebas se ordenan por profundidad MD (m, estable) y se descartan las no finitas (se devuelven los índices originales para enlazar con la UI). Una lista de **quiebres expresados como profundidades** (m) parte la serie en compartimentos contiguos; un punto con `z > quiebre` va al compartimento de abajo. Cada compartimento es una recta $P = a_j + b_j z$ en uno de dos modos:

- **Gradiente común** (`common`, ANCOVA): $P = a_j + b\,z$; mismo fluido en todos, solo cambia la ordenada. $p = (k+1)+1$ parámetros.
- **Independiente** (`independent`): $P = a_j + b_j\,z$; fluidos distintos por compartimento. $p = 2(k+1)$.

Salidas por compartimento: tope, base, n, índices originales, gradiente (psi/m y psi/ft), su error estándar, densidad (g/cm³) ± error estándar, intercepto, rms y fluido sugerido (`classifyFluidByDensity`, null si no es física). Entre compartimentos vecinos: la profundidad del quiebre $z_s$ (punto medio entre la última prueba de arriba y la primera de abajo) y el salto $\Delta P = \hat P_{j+1}(z_s) - \hat P_j(z_s)$ con su error estándar. Las ecuaciones completas están en la cabecera del archivo y en el módulo Ecuaciones (`MDT_DOCS`); no se muestran en la interfaz.

Errores estándar: $\sigma^2 = \mathrm{RSS}/(n-p)$; en `common`, $\mathrm{SE}(b) = \sigma/\sqrt{\sum_j S_{xx,j}}$; en `independent`, $\mathrm{SE}(b_j) = \sigma_j/\sqrt{S_{xx,j}}$ con $\sigma_j^2 = \mathrm{RSS}_j/(n_j-2)$ (NaN si $n_j \le 2$).

### 2. Selección del número de quiebres

$\mathrm{BIC} = n\ln(\mathrm{RSS}/n) + p\ln n$ (Schwarz 1978). Búsqueda **exhaustiva** del mejor conjunto de $k$ quiebres para $k = 0..3$ (por defecto), solo entre pruebas de profundidad distinta y con al menos 3 pruebas por compartimento (en `independent`, además, al menos dos profundidades distintas). Con sumas prefijas cada combinación cuesta $O(k)$; si la cota $\sum_k \binom{n-(k+1)m+k}{k}$ supera 4·10⁶ combinaciones se reduce `maxBreaks` y se informa (`reducedMaxBreaks`), de modo que no bloquee la interfaz con cientos de pruebas.

**Regla secuencial con umbral:** se parte de $k=0$ y se acepta $k+1$ solo si $\mathrm{BIC}_k - \mathrm{BIC}_{k+1} \ge 10$ (evidencia «muy fuerte», Kass y Raftery 1995); al primer rechazo se detiene, aunque $k+2$ mejorara más (conservadora a propósito). Piso numérico: $\mathrm{RSS}/n \ge (10^{-3}\,\mathrm{psi})^2$ para que los ajustes exactos (datos sintéticos, RSS = 0) den un BIC finito y sin recompensa infinita a modelos más flexibles.

**Quiebres inválidos** (en `fitCompartments`, cuando la usuaria edita los quiebres): se descartan y se informan en `invalidBreaks`. Si un compartimento queda vacío (quiebre fuera del rango de pruebas o dos quiebres sin pruebas entre medio) o, solo en `independent`, degenerado (una prueba o todas a la misma profundidad), se elimina el quiebre que lo limita por arriba (el de abajo si es el primero) y se reevalúa; los duplicados y no finitos también se descartan.

### 3. Rol del motor y de la usuaria

El motor **sugiere**; la usuaria decide. Puede aceptar, mover, agregar o quitar quiebres y el motor reajusta con `fitCompartments`. Persistencia propuesta (la implementa la UI): en `Interpretation.moduleState['mdt']`, un conjunto de quiebres por conjunto de puntos, como profundidades en metros redondeadas al centímetro, más el modo (`common` | `independent`). Guardar profundidades y no índices mantiene los quiebres estables si se agregan, quitan o excluyen pruebas.

## Alternativas descartadas

1. **BIC puro (sin umbral):** sobresegmenta. La parte alta de la Zona D (`7.977–8.071 m`) tiene curvatura (gradiente local creciente), no un salto, y BIC puro agrega quiebres para modelarla (el cuarto quiebre sigue bajando el BIC de 97,3 a 88,8, ΔBIC = 8,5, que el umbral rechaza). El umbral ΔBIC ≥ 10 recorta exactamente en los dos saltos visibles.
2. **PELT / segmentación binaria con penalización:** más rápidos, pero con 20–100 pruebas la búsqueda exhaustiva cuesta milisegundos, es óptima (no aproximada) y permite mostrar el mejor de cada $k$ (`byBreakCount`) para que la usuaria vea cuánto gana cada quiebre. PELT exige además elegir una penalización, que es el mismo grado de libertad que el umbral.
3. **Solo umbral de salto entre pruebas consecutivas (ΔP > X psi):** depende de la separación vertical (un salto de 50 psi en 11 m no es el de 5 psi en 0,3 m), no usa el gradiente del fluido ni da error estándar, y no distingue compartimentos de ruido o supercarga puntual.
4. **Un solo modo (solo gradiente común):** en pozos con columna de gas/petróleo/agua en un mismo compartimento el gradiente no es común; por eso se ofrecen ambos modos.

## Límites

- **MD como TVD:** el motor trabaja con la profundidad que recibe; en pozos desviados los gradientes y las densidades salen subestimados (ver 0089).
- **Supercarga y sobrepresión escalonada:** un salto de presión es compatible con un sello, con supercarga por filtrado de lodo en pruebas de baja movilidad o con sobrepresión escalonada; el motor no las distingue (los datos con `drawdown` alto o permeabilidad baja deben revisarse antes de interpretar un sello).
- **Pocos puntos por compartimento:** con 3 puntos las pendientes de `independent` tienen error estándar enorme (en la Zona D, `±0,105 g/cm³` con 7 puntos) y 2 puntos no dan error estándar. `independent` es más flexible y tiende a pedir más quiebres que `common`; usarlo con criterio.
- La selección es una sugerencia estadística sobre una geometría simplificada (rectas contiguas, saltos instantáneos); la geología (correlación con perfiles, zonas, litología sellante) manda sobre el BIC.
- El BIC cuenta como parámetros solo las rectas, no la posición de los quiebres; un criterio que también los penalizara (Yao 1988, k·ln n adicional) es más estricto. En la Zona D no cambia la decisión: k = 2 sigue aceptado y k = 3 rechazado.
- Los errores estándar de ρ y de los saltos están condicionados a los quiebres ya elegidos por la búsqueda, así que son optimistas: no incluyen la incertidumbre de dónde cae cada quiebre.
- Un quiebre se ubica entre dos pruebas vecinas: su profundidad exacta es incierta en ± la mitad de la separación de las pruebas (hasta ~5,7 m en el segundo quiebre de la Zona D).

## Resultados en el TP (cálculo independiente en Python/numpy con las mismas reglas; verificados en `tests/pressure-compartments.test.ts`)

Zona D, 31 pruebas, gradiente común:

| k | BIC | quiebres (m) |
|---|---|---|
| 0 | 168,77 | — (ρ = 1,687 g/cm³, no física) |
| 1 | 143,38 | 8.070,95 \| 8.075,25 |
| 2 | 97,30 | + 8.103,13 \| 8.114,45 |
| 3 | 88,79 | + 8.025,73 \| 8.042,17 (ΔBIC = 8,5: rechazado) |

Seleccionado k = 2: compartimentos de 12, 12 y 7 pruebas, ρ común = 1,280 ± 0,026 g/cm³, rms 3,85 psi, saltos de +45,7 ± 2,9 y +23,1 ± 2,2 psi.

Separar los compartimentos baja la densidad de 1,69 a 1,28 g/cm³, pero sigue por encima de una salmuera saturada (≤ 1,20 g/cm³). Ese exceso residual viene de la curvatura del compartimento superior (gradiente local de 0,36 a 0,80 psi/ft entre 7.977 y 8.071 m). Es compatible con supercarga, con errores de profundidad o con un gradiente que no es de una sola columna de fluido, y no se interpreta como fluido sin revisar esas pruebas.

Zona D, independiente (máx. 3 quiebres): BIC 168,77 / 129,29 / 95,54 / 74,36; todos los pasos mejoran ≥ 10 y se llega a k = 3 (tope). Con k = 2: ρ = 1,299 ± 0,032, 1,055 ± 0,075 y 0,907 ± 0,105 g/cm³ (no física por la curvatura ya descrita; agua; petróleo con error grande, 7 pruebas en 6 m), saltos +49,6 ± 3,2 y +34,6 ± 2,7 psi en el quiebre. El tercer quiebre (`8.008,94 | 8.025,73`) separa un tramo de 5 pruebas de 0,989 g/cm³ de otro de 1,473 g/cm³: es consistente con la curvatura de la parte alta y no se recomienda aceptarlo sin otra evidencia.

Zona B, 25 pruebas: k = 0 en ambos modos (ρ = 0,951 ± 0,009 g/cm³; ΔBIC del primer quiebre = 8,3 en `common`, 5,8 en `independent`), es decir, sin compartimentos significativos.
