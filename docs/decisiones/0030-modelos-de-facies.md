# 0030 — Modelos de facies: random forest FORCE 2020 y electrofacies (fase 10b)

- Estado: implementada, pendiente de revisión por un subagente distinto del que la escribió.
- Alcance: `src/ml/` (modelos puros, sin UI), `tools/ml/train.mjs` (entrenamiento offline), modelo embebido en
  `src/ml/model/lithologyModels.ts` (generado), tests `tests/ml-*.test.ts`. La interfaz (pista de litología, panel de
  importancia, selector de k) es la fase 10c y no está hecha.
- Métricas completas y salida cruda del entrenamiento: `0030-modelos-de-facies-metricas.md`. API y flujo de
  reentrenamiento: `src/ml/README.md`.
- **Actualización (contexto en profundidad):** los modelos embebidos se reentrenaron con características de contexto
  (sección «Contexto en profundidad» al final). Las cifras de D7, D8 y D9 son las del modelo vigente (con contexto);
  las del modelo anterior (solo curvas de la muestra) están en la tabla antes/después de esa sección.

## Contexto

El plan (ola 4, función M) pide dos modos de facies porque el pozo del TP no trae facies definidas: (1) un random
forest entrenado con las litologías del dataset público FORCE 2020 (98 pozos del Mar del Norte, 1 170 511 muestras
cada 0,152 m) y aplicado al pozo del TP, y (2) electrofacies sin supervisión sobre el pozo propio. La hipótesis es que
la litología se transfiere entre cuencas porque la respuesta de las herramientas es física; esta fase la implementa y
la mide, y deja dicho dónde no se sostiene.

El build final es un único HTML sin internet: la inferencia usa solo el modelo serializado; el dataset (280 MB) nunca
entra al repo ni al build.

## D1. Clases y etiquetas (corrección respecto del encargo)

El mapa de códigos se verificó contra `starter_notebook.ipynb` (`lithology_keys`) y `test_code.py`
(`lithology_numbers`), y está documentado en `src/ml/lithology.ts`:

| Índice | Código | Clase | Índice | Código | Clase |
|---|---|---|---|---|---|
| 0 | 30000 | Arenisca | 6 | 70032 | Creta (chalk) |
| 1 | 65030 | Arenisca/Lutita | 7 | 88000 | Halita |
| 2 | 65000 | Lutita | 8 | 86000 | Anhidrita |
| 3 | 80000 | Marga | 9 | 99000 | Toba |
| 4 | 74000 | **Dolomía** (no caliza) | 10 | 90000 | Carbón |
| 5 | 70000 | Caliza | 11 | 93000 | Basamento |

El encargo decía «74000 Caliza» y «88000 Evaporita-Halita(?)»: lo correcto es 74000 = Dolomite, 88000 = Halite y
86000 = Anhydrite; solo 70000 es caliza. La matriz de penalización de la competencia (`penalty_matrix.npy`, 12×12,
simétrica, máximo 4) se leyó con NumPy y se copió como constante (`FORCE_PENALTY_MATRIX`); un test verifica sus
propiedades y entradas conocidas. La confianza de la etiqueta es 1 alta, 2 media, 3 baja (starter notebook). Las
etiquetas son interpretación humana de los pozos, no corona: el modelo aprende «cómo interpretó FORCE», con su ruido.

## D2. Características y mapeo FORCE ↔ TP

Solo curvas presentes en ambos conjuntos. Transformación común (`src/ml/features.ts`), igual para entrenar y
predecir:

| Característica | FORCE 2020 | TP | Unidad | Transformación | Rango válido (fuera → NaN) |
|---|---|---|---|---|---|
| GR | GR | GR | gAPI | — | 0–500 |
| RHOB | RHOB | ZDEN | g/cm³ | — | 1,0–3,3 |
| NPHI | NPHI | NPHI | v/v | si el percentil 95 > 1,5 está en % → ÷100 | −0,05–1,0 |
| PEF | PEF | PE | b/e | — (solo variante con PE) | 0–20 |
| DTC | DTC | DT | µs/ft | — | 30–250 |
| LOG_RDEP | RDEP | AT90 | log10(ohm·m) | log10 | 0,03–10 000 ohm·m |

- **Neutrón.** Verificado: en FORCE el NPHI está siempre en v/v (máximo 0,9996, 599 valores negativos pequeños); el TP
  también (mediana 0,206). El percentil 95 (no el máximo) decide el caso «en %» porque el TP tiene 2 picos de 3,3 v/v
  que un criterio por máximo confundiría con porcentaje.
- **Resistividad.** AT90 (inducción de arreglo de 90 in) se toma como análogo de RDEP; no es la misma herramienta, y
  eso es un límite de la transferencia, no un detalle. Se usa en log10 porque el rango de FORCE llega a 2000 ohm·m.
- **Valores espurios.** El rango físico elimina los picos conocidos de ambos conjuntos (FORCE: GR 1077, PEF 383,
  RHOB 0,72; TP: CAL 1,098 in, NPHI 3,3 v/v, PE > 20) tratándolos como faltantes.
- **Caliper: excluido.** `CALI` está soportado por el featurizador pero no entra a los modelos. En la exploración (14
  grupos de 7 pozos, ver «Exploración») mejoró la penalización 0,957 → 0,932, dentro del ruido (el desvío entre
  grupos es 0,2), y es un proxy de la sección del pozo (diámetro de trépano, profundidad) que no se transfiere a otra
  cuenca; `CALI − BS` no es utilizable porque BS falta en el 42 % de las filas de FORCE. Queda como control de
  calidad, no como entrada.
- **Sin ingeniería de características.** `NPHI − φD` (separación neutrón–densidad) mejoró la penalización 0,888 →
  0,870 en la exploración; se descartó por depender de una matriz asumida (2,65) que en el TP no se conoce y por ser un
  efecto dentro del ruido.
- **Sin profundidad ni coordenadas.** Son identificadores del pozo, no física; el TP (7 633–8 518 m) está fuera de
  todo el rango de FORCE (máximo 5 437 m).

## D3. Faltantes (NaN)

En FORCE faltan muchísimas curvas: NPHI 35 %, PEF 43 %, RHOB 14 %, DTC 7 %, CALI 8 %, RDEP 1 %, GR 0 %; solo el 61 %
de las filas tiene completas las cinco características de la variante sin PE y el 38 % las seis de la variante con PE.

- **Entrenamiento y árbol.** Cada corte aprende hacia qué hijo van los NaN (el que da menor impureza; si el nodo no
  vio NaN en esa característica, hacia el hijo con más filas). No se imputa. Se descartan para entrenar las filas con
  menos de 2 características finitas (no tienen nada que aprender y en inferencia reciben otra regla).
- **Inferencia.** Con menos de 2 características finitas se devuelve la distribución a priori del entrenamiento y
  `valid = 0`; las probabilidades nunca son NaN (testeado). Una curva ausente entera se informa en
  `missingCurves` y se trata como NaN.
- **Riesgo reconocido.** El patrón de faltantes de FORCE depende del pozo y de la época, no de la litología, y un árbol
  puede aprender «sin NPHI → lutita» por ese motivo. No se contrarrestó con aumento de datos (enmascarar al azar). En
  el TP casi no se activa: 144 de 5 810 muestras (2,5 %) tienen algún faltante con PE y 72 (1,2 %) sin PE.
- **Alternativa descartada:** imputación por mediana o por regresión entre curvas; inventa información y esconde que
  la muestra no tenía la curva.

## D4. Con y sin PE: dos modelos

El PE del TP es sospechoso de baritina (decisión 0029: 96 % de las muestras con PE > 4 b/e y ρb < 2,55 g/cm³; mediana
6,4 b/e contra 4,3 en FORCE). Un árbol no puede «ignorar» una característica sin reentrenarse, y un PE distorsionado
empuja a caliza. Se entrenaron dos variantes con la misma configuración: `withPe` (GR, RHOB, NPHI, PEF, DTC, LOG_RDEP)
y `noPe` (sin PEF). `chooseLithologyVariant(curves, 'auto')` aplica la misma regla `detectSuspectPe` de la 0029: sin
curva PE o con PE sospechoso usa `noPe`; en el TP elige `noPe` (fracción 0,96) y devuelve el motivo para mostrarlo.
`'use'` e `'ignore'` fuerzan la variante. Costo: un segundo modelo de 662 KB. Además, el PE casi no aporta fuera de
muestra (ver importancia), así que perder la variante con PE cuesta poco.

## D5. Random forest

Implementación propia (`src/ml/forest.ts`): árboles de clasificación con impureza de Gini, características
cuantizadas en 64 bins por cuantiles (el corte se guarda como un byte; entrenamiento e inferencia cuantizan el valor
en Float32, `Math.fround`, igual que los bordes), muestra con reemplazo por árbol,
`mtry = ⌈√d⌉`. Hiperparámetros del modelo final (todos configurables en `tools/ml/train.mjs`):

| Parámetro | Valor | Motivo |
|---|---|---|
| Árboles | 48 | más árboles no cambiaron las métricas; limita el tamaño |
| Muestra por árbol | 120 000 filas con reemplazo, con probabilidad ∝ peso | usa todo el dataset a lo largo del bosque |
| Profundidad máxima | 16 | |
| Hoja mínima | 60 filas | 20/40/60 dan métricas equivalentes; 60 cuesta la mitad de tamaño |
| Bins | 64 | |
| Clases guardadas por hoja | 6 (uint8, probabilidad real en 1/255) + «resto» repartido según los a priori | con 3 clases y renormalizando se perdía la masa de las clases raras (log-loss del test oculto 0,794 contra 0,755 con las 12; 387 muestras con p(verdad) = 0 contra 16; Dolomía media 0,0017 contra 0,0051). Con 6 + resto: 0,756, 4 muestras en 0 y Dolomía 0,0049, con 1,36 MB en total (ver «Clases por hoja») |
| Peso de clase | (n_mayoritaria / n_clase)^0,25 | compromiso entre exactitud y F1 macro (ver abajo) |
| Peso de confianza | 1 / 0,5 / 0,25 para confianza 1 / 2 / 3 | neutro en la exploración (0,884 vs 0,888 sin pesos); menos peso al dato menos fiable |
| Semilla | 20201 | todo es determinístico (re-entrenar da los mismos bytes: verificado) |

**Peso de clase.** Sin pesos (potencia 0) la exactitud es máxima pero casi nunca se predicen las clases raras (F1 macro
0,21). Con potencia 1 (balanceo completo) la exactitud cae a 0,49 y la penalización sube a 1,41. Con 0,25 se elige un
compromiso (F1 macro 0,33, penalización 0,89). **Consecuencia:** las probabilidades de salida son las de una muestra
reponderada, no las prevalencias reales; no son probabilidades calibradas. Para usarlas como tales haría falta una
calibración (isotónica) que no se hizo.

**Importancia.** MDI (por impureza) se calcula en el entrenamiento y se guarda en el modelo (`importance`, suma 1).
La importancia por permutación (`permutationImportance`, función pura sobre un `predict`) sobre 14 pozos retenidos
(modelo reentrenado sin ellos, barajado dentro de cada pozo; métrica F1 macro / penalización):

| Variante | GR | RHOB | NPHI | PEF | DTC | LOG_RDEP |
|---|---|---|---|---|---|---|
| noPe, MDI | 0,335 | 0,168 | 0,180 | — | 0,169 | 0,149 |
| noPe, permutación (caída de F1 macro) | 0,073 | 0,080 | 0,049 | — | 0,012 | 0,040 |
| noPe, permutación (aumento de penalización) | 0,303 | 0,102 | 0,178 | — | 0,016 | 0,012 |
| withPe, MDI | 0,316 | 0,149 | 0,157 | 0,083 | 0,159 | 0,136 |
| withPe, permutación (caída de F1 macro) | 0,076 | 0,077 | 0,045 | 0,003 | 0,011 | 0,025 |
| withPe, permutación (aumento de penalización) | 0,285 | 0,101 | 0,178 | 0,003 | −0,006 | −0,015 |

(Modelos con contexto: cada columna del cuadro es la suma de la curva y su contexto en profundidad; la permutación baraja
la curva y todo su contexto juntos. Con los modelos sin contexto: noPe MDI 0,334 / 0,171 / 0,183 / — / 0,179 / 0,134 y
permutación de F1 macro 0,066 / 0,076 / 0,044 / — / 0,028 / 0,041.)

El GR domina y luego densidad y neutrón. El sónico y el PE pesan bastante por MDI y casi nada por permutación fuera
de muestra (con contexto, en withPe barajar el sónico o la resistividad incluso baja un poco la penalización en pozos
retenidos: −0,006 y −0,015, es decir, no aportan fuera de muestra): el sesgo conocido de MDI (reparte a favor de características continuas y correlacionadas). La
importancia por permutación subestima las curvas correlacionadas (RHOB–NPHI–DTC).

## D6. Electrofacies sin supervisión

`clusterElectrofacies(curves, { k, method: 'kmeans' | 'gmm', seed })` (`electrofacies.ts`, `kmeans.ts`, `gmm.ts`):

- Características por defecto: GR, RHOB, NPHI, DTC, LOG_RDEP (sin PE ni caliper); estandarización robusta (mediana y
  (p84 − p16)/2 por característica).
- **k-means** con inicialización k-means++, 5 reinicios con semillas derivadas, desempate al centro de menor índice,
  re-siembra determinística de clusters vacíos. Los NaN se manejan con distancia sobre las dimensiones observadas.
  Pseudo-probabilidad: `p_j ∝ exp(−‖x−c_j‖²/(2σ²))` con σ² la varianza común dentro de los clusters (responsabilidades
  de una mezcla esférica de pesos iguales). **No es una probabilidad calibrada**; ordena la ambigüedad entre clusters.
- **Mezcla gaussiana** (EM, covarianza diagonal) inicializada con k-means, log-sum-exp, piso de varianza 1e-3 en
  unidades estandarizadas, reinicio de componentes colapsados sobre la muestra peor explicada, NaN marginalizados
  exactamente (EM exacto para faltantes al azar). Devuelve responsabilidades, pesos, medias, varianzas, log-verosimilitud
  y BIC. `scanClusterCount` ayuda a elegir k, con una advertencia: las muestras de un perfil están autocorrelacionadas
  (vecinas a 0,15 m casi idénticas), el BIC las trata como independientes y por eso **tiende a sobreestimar k**. Tomar
  el k del BIC como cota superior y preferir el codo o el criterio del intérprete.
- **Orden canónico** de clusters (lexicográfico por el centro, con el GR primero): el cluster 0 es el de menor GR en
  cualquier semilla.
- Las etiquetas no son litologías: son grupos de respuesta parecida que el intérprete nombra.

## D7. Validación

`src/ml/validation.ts`. Dos esquemas sin fuga, ambos con exactitud, F1 macro, matriz de confusión por clase y
penalización de la competencia:

1. **Bloques de profundidad por pozo** (`depthBlockFolds`): bloques contiguos de 200 m por pozo repartidos entre 5 folds
   (round-robin con desfase propio de cada pozo), con **buffer de 30 m**: ninguna muestra de entrenamiento queda a menos
   de 30 m de un bloque de prueba del mismo pozo. Propiedades testeadas: los conjuntos de prueba particionan las
   muestras, train y test nunca se solapan, el buffer se respeta, cada bloque entero cae en un solo fold.
2. **Leave-one-well-out** (`leaveOneWellOutFolds`): 98 folds, uno por pozo. Es el esquema que se parece a aplicar el
   modelo a un pozo nuevo.

Además se corrió una partición **al azar** (5 folds) solo para medir cuánto infla. Toda la validación usa la
configuración del modelo final, y los pesos de clase de cada fold se calculan solo con sus filas de entrenamiento
(`crossValidate` además falla si una muestra aparece en train y test). **Sesgo optimista leve:** los 98 pozos de los bloques y del leave-one-well-out son los mismos con los que se
exploraron y eligieron los hiperparámetros (peso de clase, hoja mínima, características); el test oculto no se usó para
los hiperparámetros del bosque, pero sí para elegir el conjunto de contexto `m3` entre tres candidatos (sección
«Contexto en profundidad»), así que tampoco es del todo ciego. Cifras reales (agrupadas sobre todas las
muestras de prueba; ver el archivo de métricas para la media por fold, el desvío y la matriz de confusión):

| Esquema | Variante | Exactitud | F1 macro | Penalización FORCE (puntuación) |
|---|---|---|---|---|
| Al azar (5 folds) | noPe | 0,797 | 0,584 | 0,536 (−0,536) |
| Al azar (5 folds) | withPe | 0,806 | 0,596 | 0,513 (−0,513) |
| Bloques de profundidad (5 folds, 200 m, buffer 30 m) | noPe | 0,747 | 0,433 | 0,667 (−0,667) |
| Bloques de profundidad (5 folds, 200 m, buffer 30 m) | withPe | 0,756 | 0,449 | 0,648 (−0,648) |
| Leave-one-well-out (98 pozos) | noPe | 0,695 | 0,354 | 0,813 (−0,813) |
| Leave-one-well-out (98 pozos) | withPe | 0,694 | 0,364 | 0,820 (−0,820) |
| Test oculto oficial de FORCE (10 pozos ajenos a train.csv, 122 397 muestras) | noPe | 0,755 | 0,456 | 0,638 (−0,638) |
| Test oculto oficial de FORCE | withPe | 0,765 | 0,487 | 0,607 (−0,607) |

- La partición al azar infla respecto de los bloques: +0,05 de exactitud, +0,15 de F1 macro y −0,13 de penalización
  (más optimista; con contexto infla más, porque las muestras vecinas de una partición al azar comparten ventana). Un test sintético muestra el mecanismo: con litología constante por tramo y sin relación entre
  tramos, el azar da > 0,85 y los bloques < 0,6 (el valor sin información sería 1/3).
- Leave-one-well-out es peor que los bloques (los pozos nuevos son más difíciles) y **muy variable entre pozos**: el
  desvío de la penalización por pozo es 0,39 (media por pozo 0,80). El número agrupado esconde pozos con 1,0 o más.
- Solo con las muestras de confianza 1 todo mejora (LOWO noPe: exactitud 0,725, penalización 0,727): parte del error
  es ruido de la etiqueta.
- Por clase (LOWO noPe): lutita F1 0,83, arenisca 0,65, halita 0,60, anhidrita 0,58, caliza 0,55, carbón 0,53.
  **Arenisca/lutita (0,18), marga (0,22), creta (0,13), toba (0,01), dolomía (0,00) y basamento (0,00) no se
  distinguen** fuera de muestra (las mismas seis clases que antes del contexto: `LOW_SKILL_CLASSES` no cambia): son clases con soporte escaso o definidas por
  contexto que cuatro-cinco curvas no capturan.
- El test oculto oficial (10 pozos de la misma región de FORCE) da −0,61/−0,64 (sin contexto daba −0,65/−0,67); no es una medida de transferencia a otra
  cuenca. Se informa como referencia de que la implementación funciona: la puntuación es de calidad media, no una
  réplica de los mejores equipos de la competencia.
- El PE aporta poco: con contexto, en LOWO la penalización es 0,813 (noPe) contra 0,820 (withPe): el PE ya no mejora
  fuera de muestra (en bloques y en el test oculto sí: 0,667 → 0,648 y 0,638 → 0,607). Antes del contexto: 0,871 → 0,862.
- **Verificación independiente del puntaje.** Las predicciones de los modelos embebidos sobre el test oculto se
  reevaluaron fuera del código TypeScript, con NumPy y la fórmula de `test_code.py` (−media de `A[verdad, predicción]`
  con el `penalty_matrix.npy` original): −0,638 (noPe) y −0,607 (withPe), exactitud 0,755 y 0,765 (repetido con los
  modelos con contexto, prediciendo pozo por pozo con `predictLithology` y `depth`, como la app); coinciden con las
  cifras del motor de métricas, lo que además confirma que entrenamiento e inferencia arman la misma matriz. Con los
  modelos sin contexto daba −0,674 y −0,651. La constante TypeScript de la matriz es idéntica elemento a elemento al `.npy`.

## D8. Tamaño y tiempos

| | withPe | noPe |
|---|---|---|
| Columnas (base + contexto) | 36 (6 + 30) | 30 (5 + 25) |
| Árboles / nodos / hojas | 48 / 115 928 / 57 988 | 48 / 115 962 / 58 005 |
| Binario | 1143 KB | 1142 KB |
| Texto embebido (zlib + base64) | 662 KB | 661 KB |
| Entrenamiento (Node 22, 4 núcleos compartidos, una sola hebra) | 16 s | 15 s |
| Decodificar el modelo | 51 ms | 38 ms |
| Inferencia de las 5 810 muestras del TP, con el contexto (mediana caliente) | 58 ms | 51 ms |
| — de ello, armar la matriz base + contexto | 8 ms | 7 ms |

Los dos modelos suman 1,32 MB de texto (objetivo ≤ 1,5 MB; un test lo verifica). Importar solo el barril `src/ml/index.ts` (sin `embedded.ts`) pesa 11 KB: el modelo no se arrastra al hilo
principal; se importa desde `src/ml/embedded.ts` únicamente en el Worker. Un bundle de Vite en formato IIFE
con toda la API más los modelos pesa 1,38 MB y se ejecutó en un contexto sin DOM, `Buffer` ni `btoa`. El
entrenamiento completo (lectura del CSV de 280 MB y armado del contexto incluidos) tarda unos 40 s; la validación
leave-one-well-out, unos 30 min por variante (con contexto el bosque prueba más columnas por nodo). El tamaño no crece
con el contexto: el modelo tiene menos hojas (≈ 58 000 contra 61 000).

## D9. Resultado sobre el pozo del TP (solo forma, no «verdad»)

El test de humo del modelo embebido verifica: 5 810 muestras, probabilidades que suman 1 (± 1e-5) y sin NaN, índices de
clase en rango, confianza = probabilidad máxima ≥ 1/12, ≥ 5 700 muestras válidas, tamaño del modelo y que el PE se
descarte en modo automático. No verifica que las litologías sean correctas: no hay verdad de terreno. A título
informativo, el modelo sin PE (con contexto) da en el TP arenisca 52,3 %, lutita 36,7 %, arenisca/lutita 9,1 %,
caliza 1,3 % y marga 0,7 %; probabilidad media de la ganadora 0,53. Sin contexto daba arenisca 46,7 %, lutita 37,8 %,
arenisca/lutita 12,0 %, caliza 2,2 % y marga 1,3 % (probabilidad 0,56). Es una observación de consistencia, no una
validación; la mejora medida en el TP está en la sección «Contexto en profundidad».

## D10. Límites de la transferencia de cuenca

La hipótesis del plan («la respuesta física se transfiere») se sostiene a medias:

- **Profundidad.** El TP está entre 7 633 y 8 518 m; en FORCE solo el 1,5 % de las muestras pasa de 4 500 m (9 pozos) y
  ninguna de 5 437 m. A esa profundidad la compactación y la cementación cambian densidad, sónico y neutrón de una
  misma litología. El modelo extrapola.
- **Distribuciones.** Más del 97 % de los valores del TP caen dentro del rango p1–p99 de FORCE en cada curva (NPHI 2,4 %
  fuera, RDEP 1 %), así que no hay extrapolación grosera en una curva por separado; sí puede haberla en la combinación.
- **Herramientas y calibración.** FORCE mezcla décadas y proveedores; el TP tiene una resistividad de inducción
  (AT90) que no es RDEP. El PE del TP está contaminado (baritina).
- **Etiquetas.** Interpretación humana de FORCE (Mar del Norte: lutitas de gran espesor, carbonatos, evaporitas), con
  clases (halita, anhidrita, creta, toba, carbón, basamento) que probablemente no existen en el TP. La salida debe
  leerse como «a qué se parece según FORCE», con la probabilidad delante, y no como una litología medida. Las clases
  que el modelo no distingue (D7) no deberían mostrarse como si fueran fiables.
- **Qué mide cada número.** LOWO y los bloques miden generalización dentro de la cuenca de FORCE; ninguno mide la
  transferencia al TP. La única forma de medirla es comparar con corona o con la interpretación de la cátedra del TP.
  Pendiente.

## Exploración de hiperparámetros (datos de apoyo)

Realizada con 24 árboles, muestra de 60 000 filas por árbol y 14 grupos de 7 pozos en leave-group-out (salvo las dos
últimas filas, con 48 árboles y muestra de 120 000, como el modelo final); no es el esquema final, solo orientó las
decisiones. Variante sin PE; exactitud / F1 macro / penalización en leave-group-out:

| Prueba | Exactitud | F1 macro | Penalización |
|---|---|---|---|
| class-power 0 | 0,684 | 0,207 | 0,863 |
| class-power 0,25 | 0,667 | 0,330 | 0,888 |
| class-power 0,5 | 0,639 | 0,324 | 0,957 |
| class-power 1 | 0,486 | 0,275 | 1,413 |
| class-power 0,5 + CALI | 0,647 | 0,337 | 0,932 |
| class-power 0,25 + NPHI − φD(2,65) | 0,674 | 0,341 | 0,870 |
| mtry 2 / 3 / 4 (class-power 0,5) | 0,645 / 0,639 / 0,635 | 0,325 / 0,324 / 0,322 | 0,939 / 0,957 / 0,965 |
| pesos de confianza 1/0,5/0,25 · 1/1/1 · 1/0,25/0,1 (hoja 100) | 0,672 · 0,670 · 0,673 | 0,274 · 0,282 · 0,281 | 0,884 · 0,888 · 0,881 |
| hoja mínima 20 / 40 / 60 (48 árboles, muestra 120 000) | 0,665 / 0,668 / 0,669 | 0,325 / 0,328 / 0,326 | 0,896 / 0,887 / 0,886 |
| clases por hoja 3 / 12, renormalizando (hoja 40) | 0,668 / 0,668 | 0,328 / 0,328 | 0,887 / 0,888 |

Las diferencias menores que ≈ 0,03 de penalización están dentro del ruido (desvío entre grupos ≈ 0,2).

## Clases por hoja (corrección tras la revisión)

La exactitud y la penalización no dependen de cuántas clases se guardan (el argmax no cambia), pero las probabilidades
sí. Medido sobre el test oculto (modelo sin PE, floor 1e-6 para la log-loss; mismos árboles, solo cambia el
almacenamiento de las hojas):

| Almacenamiento | Log-loss | Muestras con p(verdad) = 0 | Dolomía, p media | Texto de los dos modelos |
|---|---|---|---|---|
| 3 clases, renormalizadas (versión anterior) | 0,794 | 387 | 0,0017 | 0,91 MB |
| 3 clases + resto repartido | 0,773 | 0 | 0,0023 | 0,99 MB |
| 4 clases + resto | 0,762 | 0 | 0,0032 | 1,15 MB |
| **6 clases + resto (elegida)** | **0,756** | 4 | 0,0049 | **1,36 MB** |
| 12 clases (exacto) | 0,755 | 16 | 0,0051 | 1,51 MB |

(withPe: 0,756 → 0,738 con 6 clases + resto.) Cada hoja guarda la probabilidad real de sus 6 clases más probables;
la masa restante se reparte al predecir entre las demás clases según los a priori del entrenamiento. Con 12 clases el
promedio de hojas es exacto (test); con 6 + resto la diferencia es ≈ 0,0003 de log-loss y el modelo queda por debajo del
presupuesto de 1,5 MB.

## Contexto en profundidad (características de vecindad)

### Qué es y por qué

El modelo original clasificaba cada muestra solo con sus propios valores (GR, RHOB, NPHI, [PEF], DTC, log10 RDEP): una
litología «punto a punto». Un intérprete no lee así: mira qué hay arriba y abajo, y la etiqueta de FORCE es una
interpretación humana de tramos. El contexto agrega a **cada** característica base estadísticos de una ventana de
profundidad centrada en la muestra, calculados sobre la característica ya transformada (rango físico → NaN, log10 en la
resistividad, neutrón en v/v). Solo usa valores de curvas vecinas: nunca etiquetas ni la profundidad absoluta (que no
transfiere al TP, a 7 600 m, cuando FORCE casi no pasa de 4 500 m).

### Conjunto elegido (`m3`)

Cinco columnas por característica base (`src/ml/context.ts`, `CONTEXT_SETS.m3`):

| Columna | Definición | Ventana |
|---|---|---|
| `X@mean0.5` | media | ±0,5 m |
| `X@mean2` | media | ±2 m |
| `X@std2` | desvío estándar poblacional | ±2 m |
| `X@grad2` | media de las muestras (i+1…i+h) menos media de (i−h…i−1); positivo = crece hacia abajo | 2 m a cada lado |
| `X@mean8` | media | ±8 m |

Con 5 bases (noPe) son 30 columnas; con 6 (withPe), 36. Elegido entre tres configuraciones en un experimento previo
sobre la variante sin PE (`m1`: media y desvío en ±1 m; `m2`: m1 + gradiente en 1 m + media en ±5 m; `m3`): `m3` fue la
mejor en bloques de profundidad y en el test oculto, con el mismo tamaño de modelo.

### Reglas de cálculo y formato de nombres

- **Nombres autodescriptivos:** `BASE` (característica base) o `BASE@<tipo><metros>`, con tipo `mean`, `std` o `grad` y
  los metros como los imprime JavaScript: `GR@mean0.5`, `GR@std2`, `LOG_RDEP@grad2`. Quedan en `model.featureNames` y
  la inferencia los interpreta (`parseFeatureName`): el modelo serializado lleva su propia especificación. Un modelo
  con solo nombres base funciona exactamente igual que antes y no pide profundidad.
- **Ventana:** h = max(1, round(metros / paso)) muestras; el paso es la mediana de las diferencias de profundidad del
  pozo (por pozo en el entrenamiento; todo el pozo en la app). Promedios que ignoran NaN con sumas acumuladas; la
  ventana se recorta en los bordes; sin datos en la ventana (o en un lado del gradiente) → NaN; desvío
  √(máx(0, E[x²] − E[x]²)).
- **Una sola implementación:** `buildModelFeatureMatrix(curves, featureNames, { depth, wellIds?, nphiUnit })` arma base +
  contexto, por pozo si hay `wellIds`. La usan `tools/ml/train.mjs` (entrenamiento, validación y test oculto) y
  `predictLithology` (la app). Un test comprueba que concatenar pozos con `wellIds` da la misma matriz que construir
  cada uno por separado, y que el script no tiene otra construcción.
- **Validez:** la regla «al menos 2 características con dato» cuenta **solo las columnas base**
  (`featureValidityMask`, opción `validityMask` de `predictForest` y de `trainRandomForest`). Una muestra con menos de
  dos curvas propias sigue recibiendo la distribución a priori y `valid = 0`, aunque sus vecinas tengan datos: el
  contexto no inventa información donde la herramienta no midió. El entrenamiento descarta las mismas filas.
- **Importancia:** el panel suma las columnas de cada curva (`GR` + `GR@…`), así que sigue mostrando una fila por curva
  (`modelImportanceByFeature`). La importancia por permutación del reporte baraja por curva (base y contexto juntos,
  `columnGroups` en `permutationImportance`).
- **Orden de filas:** el contexto exige filas contiguas por pozo y crecientes en profundidad; `train.csv` y
  `hidden_test.csv` ya lo están (el script las ordena si no).

### Resultado: antes y después

Agrupado sobre todas las muestras de prueba (misma configuración, misma semilla; «antes» = `--context none`, que
reproduce el modelo anterior árbol por árbol; «después» = `m3`, los modelos embebidos actuales):

| Esquema | Variante | Antes: exactitud / F1 macro / penalización | Después: exactitud / F1 macro / penalización |
|---|---|---|---|
| Test oculto (10 pozos) | noPe | 0,745 / 0,436 / 0,674 | **0,755 / 0,456 / 0,638** |
| Test oculto (10 pozos) | withPe | 0,754 / 0,449 / 0,651 | **0,765 / 0,487 / 0,607** |
| Bloques de profundidad | noPe | 0,728 / 0,416 / 0,723 | **0,747 / 0,433 / 0,667** |
| Bloques de profundidad | withPe | 0,741 / 0,433 / 0,692 | **0,756 / 0,449 / 0,648** |
| Leave-one-well-out (98 pozos) | noPe | 0,676 / 0,351 / 0,871 | **0,695 / 0,354 / 0,813** |
| Leave-one-well-out (98 pozos) | withPe | 0,681 / 0,359 / 0,862 | **0,694 / 0,364 / 0,820** |
| Al azar (5 folds) | noPe | 0,769 / 0,528 / 0,613 | 0,797 / 0,584 / 0,536 |
| Al azar (5 folds) | withPe | 0,782 / 0,549 / 0,578 | 0,806 / 0,596 / 0,513 |

(Penalización: menor es mejor; la puntuación de la competencia es su opuesto.) La mejora es consistente en los seis
esquemas honestos y en las dos variantes; es mayor en la penalización (−0,04 a −0,06) que en la exactitud (+0,01 a
+0,02) y casi nula en el F1 macro de leave-one-well-out (0,351 → 0,354 y 0,359 → 0,364): un pozo nuevo trae sus propios
niveles de curva y el contexto no los corrige, y las clases raras siguen sin distinguirse. La partición al azar sube
más porque las muestras vecinas de una partición al azar comparten ventana (cuenta como inflado, no como mejora). Las
métricas con y sin contexto salen del mismo código; el detalle de los modelos vigentes está en
`0030-modelos-de-facies-metricas.md`.

En el pozo del TP (modelo noPe, sin verdad de terreno salvo la corona):

- Los plugs de corona clasificados como arenisca pasaron del 83 % al 91 % (experimento previo con la misma
  configuración; no se repitió con el modelo final).
- Los cambios de clase por cada 100 m bajaron de 91 a 51 con los modelos embebidos finales (92 → 53 en el
  experimento): la columna deja de «parpadear» entre clases vecinas.
- La probabilidad media de la ganadora baja de 0,56 a 0,53: el contexto suaviza y el bosque está menos seguro en las
  transiciones. Las probabilidades siguen sin estar calibradas.

### Límites

- **Muestreo regular y profundidad creciente.** La ventana se define en muestras (h = metros / paso mediano): con
  muestreo muy irregular, o con la profundidad desordenada, no equivale a metros. El pozo del TP (0,1524 m constante) y
  FORCE cumplen. Sin profundidad, o con la profundidad decreciente dentro de un pozo, la predicción lanza un error en
  vez de caer en silencio al modelo sin contexto o invertir el signo del gradiente; con muestreo irregular (más del 5 %
  de los pasos a más de un 10 % del paso mediano) el módulo de facies lo advierte.
- **Tramos cortos.** En un pozo de pocas decenas de metros la ventana de ±8 m queda casi siempre recortada.
- **Espesor de las capas.** Las ventanas de ±2 a ±8 m promedian capas más finas (intercalaciones arenisca/lutita): el
  contexto ayuda a las litologías de espesor métrico y puede suavizar de más las laminadas. Arenisca/lutita sigue sin
  distinguirse (F1 0,18 en leave-one-well-out).
- **No mide transferencia.** Todas las cifras son de la cuenca de FORCE (D10). La mejora en el TP (91 % de los plugs como
  arenisca, 91 → 51 cambios por 100 m) es evidencia de consistencia, no de exactitud: la corona es parcial.
- **Sesgo optimista leve**, como en D7: la configuración `m3` se eligió con la validación de bloques y el test oculto del
  experimento previo; los hiperparámetros del bosque no se tocaron.

## Alternativas descartadas

- **Dependencia externa** (xgboost/ONNX/WASM): prohibida por la restricción de cero dependencias y de un solo HTML.
- **Un solo modelo con PE enmascarado:** un árbol entrenado con PE lo usa cuando está; enmascararlo en inferencia lo
  degrada de forma impredecible. Dos modelos son más claros.
- **Todo el dataset en el build:** 280 MB, descartado por la restricción de tamaño.
- **Normalización por pozo** (z-score de cada curva dentro del pozo): ayuda entre pozos de FORCE pero cambia el
  significado de las curvas en un pozo cuya litología no es la media de FORCE (el TP es casi todo siliciclástico).
- **Partición al azar:** infla (D7).
- **Profundidad absoluta como característica:** no transfiere al TP (7 600 m contra un máximo de 5 437 m en FORCE).

## Abierto para la 10c y para después

1. **Hecho en la 10c (0031):** pista de litología con probabilidad apilada, panel de importancia (MDI almacenada) y
   selector de k de electrofacies con `scanClusterCount`, todo calculado en el Web Worker. La permutación bajo demanda
   quedó fuera (sin verdad de terreno del TP; ver 0031, D5).
2. **Hecho en la 10c (0031):** aviso `variantReason` y advertencia de transferencia de cuenca en los avisos del módulo,
   en el panel y en el tooltip de la pista.
3. **Hecho en la 10c (0031):** las clases que el modelo no distingue (F1 < 0,25 en leave-one-well-out) se atenúan en la
   pista y se rotulan «poco distinguible»; no se agrupan.
4. Calibración de probabilidades (isotónica por clase) si se quieren mostrar como probabilidades reales.
5. Medir la transferencia con datos del TP (corona o interpretación de la cátedra) cuando existan.
6. Más variantes de entrenamiento (p. ej. solo siliciclásticos) si la cátedra confirma que el TP lo es.
7. Una vez integrado, ajustar la inversión mineral y las zonas con las litologías sugeridas, no al revés.
