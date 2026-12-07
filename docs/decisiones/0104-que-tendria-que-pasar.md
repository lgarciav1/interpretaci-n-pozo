# 0104 — «¿Qué tendría que pasar?»: margen de las conclusiones por zona y búsqueda de objetivo

Fecha: 2026-12-06. Sigue a la 0098 (escenarios del Asistente), a la 0026 (motor aislado de snapshots) y a la
incertidumbre existente (tornado y Monte Carlo del módulo `uncertainty`). El buscador numérico y los priors son de
`src/petro/robustness.ts` y `src/petro/robustnessPriors.ts` (contrato abajo); esta decisión cubre el runtime, el
catálogo de parámetros, las conclusiones y el contrato con la interfaz.

## Problema

El tornado dice cuánto se mueve el pay al mover un parámetro por vez; el Monte Carlo, cuánto se dispersa moviendo todos
al azar. Ninguno responde la pregunta que hace la defensa: «¿qué tendría que estar mal para que la zona D deje de tener
pay?». La respuesta útil es la combinación **más plausible** de cambios de parámetros que da vuelta una conclusión,
medida en σ de cada parámetro: si alcanza con 0,8 σ, la conclusión es frágil; si hacen falta 3 σ combinados, es robusta.
La misma maquinaria responde la búsqueda de objetivo: «quiero 30 m de pay en D: ¿qué haría falta?».

## Decisión

### 1. Motor real con objetivo acotado

Cada evaluación corre el motor de producción (`Engine`) con `targetModuleIds: ['zone-summary']`: resuelve el grafo
completo (mismas fuentes elegidas que el motor principal) pero ejecuta solo el Sumario y sus dependencias. Es
incremental por firma de entrada: cambiar un parámetro de la zona D recalcula solo los módulos aguas abajo. Medido en
el TP: la primera corrida tarda ~20 ms y cada evaluación **1–2 ms** (incremental, más una memoria por valores exactos,
porque el buscador vuelve a puntos ya vistos).

El evaluador copia la interpretación, escribe cada valor donde lo indica el esquema (por zona en
`params.zones[zoneId]`, global en `params.global`), corre el motor y devuelve un vector con columnas de la fila de la
zona en `ZONE_SUMMARY` (`METRIC_KEYS`: pay neto, Sw del pay, φ del pay, h·φ·Sh, reservorio neto, arena neta, espesor
total). Un valor igual a la base no se escribe: en la base la interpretación es la misma y la fila coincide bit a bit
con la del motor completo (test).

### 2. Worker dedicado, mismas entradas que el motor principal

El trabajo corre en un Web Worker propio, con su `Engine` (el principal, su caché y su resultado no se tocan). No hay
archivo de worker nuevo: `src/app/engine.worker.ts` despacha por el nombre del worker (`que-tendria-que-pasar`). Un
`?worker&inline` aparte incrustaría otra copia del registro de módulos (medido: **+1,8 MB** en el HTML único); compartido,
el agregado es ~14 KB.

Entradas: el mismo camino que el motor principal y el torneo de modelos (`src/core/tournament/run.ts`). El hilo principal
manda el pozo **original** con la procedencia fijada (`curveProvenance`, que depende de la identidad de los arrays y no
sobrevive a la copia) y el plan de `entryPreparationPlan`; el worker vuelve a planear, exige que el plan coincida
(contexto, estado, originales y artefactos), evalúa la preparación con `MaskEvaluator` y arma el pozo efectivo con
`projectedEngineCurves`, exactamente como `serveEngine`. El motor del worker se reusa entre trabajos mientras no cambie
el dominio de entradas (pozo, revisión, preparación). Cada mensaje lleva el `EngineContext` del plan: la interfaz lo
compara con el del resultado vigente para marcar un análisis desactualizado. Test: con una exclusión de GR activa, la
base del worker coincide con el Sumario del motor principal corrido por el canal real (`createInProcessClient`).

### 3. Catálogo de parámetros activos

`robustnessCatalog` (puro) recorre hacia atrás, desde `zone-summary`, las entradas **usadas** de la corrida vigente
(`NodeReport.inputs`, solo nodos `ok`): un método alternativo que no es la fuente elegida no aporta parámetros. De cada
módulo toma los parámetros numéricos (una vez por clave de almacenamiento), con el valor que recibió `compute` en la
zona (`NodeReport.params.byZone`), el rótulo y la unidad del esquema, el alcance (zona o global) y el prior de
`priorFor`. Las cotas de búsqueda son la intersección de las del prior y las del esquema (ampliadas para incluir la
base). Lo que no entra queda listado con motivo (`no-prior`, `not-numeric`, `degenerate`, `no-metric`). En la zona D
del TP entran 13 parámetros: GR limpia y de arcilla, densidad de matriz y de fluido, Δt de matriz y de fluido, Rw, m, n
y los cuatro cutoffs (Vsh, φ, Sw, k). Quedan afuera sin prior `a` (a propósito: es colineal con m, ver
`robustnessPriors.ts`), el offset del neutrón, el Cp del sónico, la temperatura de Rw, el gradiente térmico y la Swirr
de Timur: si se les agrega prior, entran solos.

**`no-metric`.** Las entradas `vsh` y `k` del Sumario solo alimentan columnas fuera de `METRIC_KEYS` (Vsh, k y kh del
pay). Un módulo que llega al Sumario únicamente por ellas (p. ej. perm-core por la entrada opcional PERM, cuando el
corte de k no la usa) no puede mover ninguna métrica: sus parámetros se excluyen con ese motivo aunque la criba esté
apagada (`SUMMARY_NON_METRIC_INPUTS` en `catalog.ts`; si el módulo también llega por otra entrada, entra). **Riesgo
anotado:** perm-core resuelve sus coeficientes con `resolveParams` propio, y la rama legada de `readScopedModel`
(`src/modules/perm-core/params.ts`) completa un override de zona con un solo coeficiente heredando el otro del global.
Si algún día se agrega un prior a `perm-core.kphiA`/`kphiB` y perm-core alimenta el corte de k, el catálogo leería la
base efectiva bien (viene de `NodeReport.params`), pero escribir un solo coeficiente en la zona activa esa rama legada
y el otro deja de seguir al método elegido: habría que mover el par completo o excluirlos.

Antes de buscar, una **criba** prueba cada parámetro a ±2 σ y deja afuera los que no mueven ninguna métrica de la zona
(en D quedan 10 de 13: los Δt del sónico, porque la porosidad elegida no lo usa, y el corte de permeabilidad, que está
apagado). Cuesta 2 evaluaciones por parámetro y achica la dimensión del buscador.

Antes de cada trabajo el worker verifica que las bases del catálogo sean los valores efectivos de la interpretación
recibida (`staleDims`); si no, rechaza el trabajo («de → a» mentiría).

**Fallas del motor.** El evaluador nunca convierte un error en un resultado silencioso:

- Si el motor falla en la base (excepción o Sumario sin la fila de la zona), o si la métrica base no coincide con el
  `baseValue` de la conclusión u objetivo (tolerancia relativa 10⁻⁶; NaN donde la interfaz vio un número cuenta como
  falla), el trabajo termina en **error** explícito. Nunca sale «robusta» calculada sobre NaN.
- Durante la búsqueda, un punto que rompe la cadena devuelve NaN (no da vuelta nada) pero se cuenta: cada resultado
  trae `incompleteEvaluations` (puntos con error del motor o con la métrica de la conclusión en NaN donde la base
  tenía valor). Si superan el 5 % de las evaluaciones (`INCOMPLETE_LIMIT`), el resultado lleva `incomplete: true` y un
  `warning`, y `robustness` solo conserva «frágil» (una vuelta real ya hallada); si no, queda en null. Una región sin
  dato puede esconder una vuelta más cercana. Lo mismo pasa, aunque sean menos del 5 %, si algún punto sin dato cae
  dentro del radio informado (o de `maxRadius` cuando no se halló vuelta): ese margen no está comprobado. Sw y φ del
  pay en NaN con pay nulo no son fallas (la combinación eliminó el pay) y no cuentan.
- Restricciones conjuntas de los priors (`orderViolations`: grClean < grShale). Un punto que las viola no es una
  interpretación posible: el evaluador devuelve las métricas base («no cambia nada»), así que la búsqueda nunca lo
  elige como vuelta, y no cuenta como incompleto.

### 4. Conclusiones por defecto

Por zona (`defaultConclusions`), a partir de las métricas vigentes:

- pay > 1 m: «el espesor útil no baja de la mitad» y «no pasa del doble»;
- pay ≤ 1 m: «la zona no tiene espesor útil (1 m o menos)»;
- pay > 0 con Sw del pay conocida: «la Sw media del espesor útil es menor que 0,5» (o «0,5 o más», según el valor).

Son datos serializables (tipo + umbral + textos); `conclusionHolds` arma el predicado igual en la interfaz y en el
worker. **«Sin dato» no da vuelta nada:** una métrica NaN cuenta como conclusión sostenida, para que la búsqueda no
«gane» vaciando la zona de datos. Objetivo (`targetRequest`): pay neto, Sw del pay, φ del pay o h·φ·Sh, con un valor.

### 5. Aplicación solo vía escenario

Un resultado nunca toca la interpretación real. `movesOf` lo traduce a movimientos (clave, rótulo, zona o global,
de → a, Δσ, participación) y `scenarioChangesOf` a cambios de escenario (0098), que «Abrir como escenario»
(`openOutcomeAsScenario`) abre en el Asistente: se calcula en el motor aislado y se aplica solo si la usuaria confirma
(snapshot previo y bitácora). Los valores van exactos: redondear podría dejar el punto del lado que no da vuelta.
Verificación cruzada en los tests: los cambios aplicados con `applyScenarioChanges` y corridos en el motor completo dan
vuelta la conclusión y reproducen las métricas del buscador.

## Alternativas descartadas

- **Modelo reducido aparte** (reimplementar Vsh → φ → Sw → cutoffs → sumario en una función rápida): unas 10 veces más
  rápido por evaluación, pero duplica la petrofísica, ignora métodos elegidos, fórmulas, filtros de cutoffs y la
  preparación, y su «actual» no coincidiría con el Sumario. Con 1–2 ms por evaluación el motor real alcanza.
- **Correr las búsquedas en el motor principal o en el de snapshots:** competirían con el arrastre de sliders y con la
  comparación de escenarios, y su protocolo (un pedido completo por corrida, con transferencias) cuesta un orden de
  magnitud más por evaluación.
- **Gradientes o derivadas numéricas:** el pay es escalonado (cambia de a 0,1524 m); el buscador trabaja con el
  predicado exacto (ver `src/petro/robustness.ts`).
- **Cancelación con `SharedArrayBuffer`:** exige aislamiento de origen cruzado, que un HTML abierto con doble clic no
  tiene. Se cancela entre conclusiones y, si el worker no confirma a tiempo, se reemplaza.
- **Aplicar el resultado directo a la interpretación:** sin comparación ni snapshot; el escenario ya resuelve eso.

## Límites

- Los σ son **priors operativos** (`robustnessPriors.ts`), no incertidumbres medidas del pozo: el margen dice cuán lejos
  está la vuelta en esa escala, no una probabilidad calibrada.
- Los parámetros se tratan como **independientes** (norma euclídea en σ). Correlaciones reales (a con m, GR limpia con
  GR de arcilla) cambiarían la combinación más plausible.
- La búsqueda es **local**, determinista y sin garantía de mínimo global; «robusta» significa «no se encontró vuelta
  dentro de `maxRadius` (4 σ por defecto)». La criba a ±2 σ puede descartar un parámetro que solo actúa más lejos.
- Costo: cientos de evaluaciones por conclusión. En el TP, zona D, 3 conclusiones (buscador revisado del 2026-12-07):
  1083 corridas del motor en ~1,8 s (piso del pay: 1,41 σ, 426 evaluaciones, 0,59 s; techo: 1,93 σ, 0,59 s; Sw del
  pay: 2,05 σ, 0,56 s; criba incluida). Objetivo «30 m en D»: 1,04 σ, 432 evaluaciones, 0,62 s.
- Un parámetro global movido para la zona D cambia todo el pozo; la interfaz tiene que avisarlo (`scope`, `zoneId`
  null). En el TP hoy ningún global tiene prior (los de temperatura), así que todo se escribe en la zona.
- Una conclusión en curso no se interrumpe dentro del worker (`shouldStop` no cambia durante la búsqueda síncrona). El
  worker atiende `cancel` y un `run` nuevo entre la criba y la búsqueda y entre conclusiones (cede al bucle de eventos
  en cada paso). La interfaz ve «cancelado» en el acto; el cliente espera la confirmación `DEFAULT_CANCEL_GRACE_MS`
  (1,5 s, más que una conclusión del TP) y recién entonces termina el worker y reenvía el trabajo vigente a uno nuevo.
  Reiniciar cuesta poco: el código del worker (1,8 MB) compila y arma el registro en ~30 ms en frío (medido en Node con
  el bundle de `dist/`), más el arranque del hilo, la copia de las entradas, `setWell`, la preparación y la primera
  corrida (~20 ms en el TP) y rehacer la criba (~40 ms): del orden de 0,1–0,2 s (en el navegador no se midió).
  Alternativa mejor descartada sin tocar el buscador: un evaluador que lance una excepción de «cancelado» al consultar
  un reloj o una bandera no sirve, porque la bandera no cambia sin ceder el hilo; solo `SharedArrayBuffer` + `Atomics`
  lo permitiría, y no está disponible en un HTML abierto con doble clic.
- Un cliente único: cada `useRobustnessJob` cancela (a mano o al desmontar) solo el último trabajo que lanzó él
  (`cancel(jobId)`); lanzar un trabajo nuevo sí reemplaza al de cualquier panel (un trabajo a la vez).
- Un mensaje desconocido del worker (p. ej. un `resync` del motor si el nombre del worker no coincidiera) o un
  `postMessage` que falla pasan el trabajo a error; nunca queda colgado en «running».

## Contrato para la interfaz

- Armado (`src/app/robustness/setup.ts`): `zoneRobustnessSetup(entry, result, zoneId)` → `{ catalog, metrics,
  conclusions }` o null si el resultado no es el vigente; `conclusionsJob(setup, conclusions?, options?, keys?)` y
  `targetJob(setup, metric, target, options?, keys?)` → `RobustnessJobSpec`; `openOutcomeAsScenario(wellId, zoneId,
  zoneName, outcome)`.
- Ejecución (`src/app/robustness/useRobustnessJob.ts`): `useRobustnessJob()` → `{ state, stale, run(spec), cancel() }`
  sobre el pozo activo; `robustnessClient` (`run(project, wellId, spec)`, `subscribe`, `getState`, `cancel(jobId?)`).
- Estado: `idle` o `{ status: running | done | cancelled | error, jobId, spec, context, base, screen, activeKeys,
  progress, outcomes[], result, error }`. Cada `RobustnessOutcome` trae `result` (`RobustResult` del buscador, con
  `values`/`x` sobre todas las dimensiones), `robustness` (`fragile | moderate | robust`, null para objetivos, si ya
  no se cumplía o si el resultado es incompleto), `moves` ordenados por participación y, opcionales,
  `incompleteEvaluations`, `incomplete` y `warning` (mostrar el aviso junto al margen).
- `ExcludedParam.reason` suma `no-metric` (ver §3).
- Núcleo puro (`src/core/robustness/`): tipos, métricas, catálogo, conclusiones, runtime (`runRobustnessJob`) y
  servidor del worker (`serveRobustness`).
