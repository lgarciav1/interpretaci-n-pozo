# 0098 — Escenarios temporales y confirmación con snapshot desde el Asistente

## Contexto

Antes de adoptar un método, un parámetro o un cutoff, el intérprete necesita ver cuánto cambia el resultado y dónde.
El Asistente ya simulaba cutoffs con el barrido exacto (0094), pero no comparaba métodos ni combinaciones, no
mostraba el cambio de clasificación en el perfil y aplicar un cambio no dejaba registro de por qué se hizo.

## Decisión

La pestaña **Escenarios** del Asistente arma hasta tres escenarios temporales por pozo. Cada escenario es una lista
de cambios sobre la interpretación vigente (`src/core/state/scenarios.ts`):

- **Método:** fuente elegida para un puerto con alternativas (`sources`). Vale para todo el pozo, como en el panel del
  módulo; la comparación puede destacar una zona.
- **Parámetro o cutoff:** valor global o de una zona, según el alcance que declara el esquema. Un parámetro global no
  admite valor por zona.

Los escenarios viven en memoria (`useScenarios`), fuera del proyecto, del historial y del autoguardado. Se descartan
al cambiar de pozo.

**Cálculo.** Cada escenario se calcula completo en el motor aislado de comparación (`snapshotRunner`, 0026), como un
snapshot efímero fijado a la revisión de entradas vigente. El motor principal y su caché no se tocan. La
interpretación del escenario se memoriza por identidad de la vigente y contenido de los cambios, así que volver a la
pestaña no recalcula.

**Impacto** (`src/core/state/scenarioImpact.ts`, puro). Se compara la corrida vigente con la del escenario sin
recalcular ecuaciones:

- Neto pay, Sw media del pay y volumen in situ por zona y total, leídos de `ZONE_SUMMARY` y del volumétrico
  (`extractSummary`/`compareSummaries`).
- Sw media de la zona completa, ponderada por espesor de muestra sobre la curva SW activa. Aísla el efecto de un
  cambio de método del cambio de qué tramo es pay.
- Clase por muestra a partir de `NET_RES` y `NET_PAY`: pay, reservorio sin pay, no reservorio o sin dato. Los tramos
  contiguos con el mismo cambio, dentro de la misma zona, forman un intervalo con tope, base y espesor. El panel los
  lista, lleva el visor a cada uno y puede resaltarlos con la selección enlazada (`'assistant'`).

Como en el sumario, una muestra es pay solo con `NET_RES = 1` y `NET_PAY = 1`, y el total solo cuenta muestras
dentro de alguna zona. Con cutoffs, el espesor que pasa a pay menos el que deja de serlo coincide con la diferencia
de neto pay del sumario, por zona y en el total (tests contra el motor). La Sw del pay sigue la ponderación del
sumario (h·φ); la Sw de la zona se pondera por espesor. Mientras el motor principal calcula, no se piden corridas
aisladas.

**Confirmar.** Una sola receta (`applyScenarioRecipe`) guarda el snapshot «Antes de «nombre»» y aplica los cambios.
Va en un único `commit`, así que `Ctrl+Z` deshace las dos cosas. Si algún cambio ya no aplica (zona borrada, valor
inválido), no se guarda nada. Después se abre la bitácora con un borrador: título, zona, snapshot previo, cambios con
valor anterior y nuevo como evidencia, e impacto calculado de todas las zonas y el total. La zona se asigna solo si
todos los cambios son de esa zona: un método vale para todo el pozo aunque la comparación destaque una. La entrada
guarda además los cambios estructurados en el campo opcional `DecisionEntry.changes`, que se valida al abrir el
proyecto. La siguiente entrega lo usa para detectar decisiones que conviene revisar. La justificación queda vacía y
es obligatoria. La escribe el intérprete.

**Desde Preguntar.** Las simulaciones de cutoffs ofrecen «Comparar como escenario». La gramática reconoce «¿qué pasa
si uso Simandoux en la zona D?» y «escenario con Indonesia»: busca el método entre los candidatos que el motor ofrece
por puerto y propone el escenario sin modificar la interpretación.

## Alternativas

- Guardar los escenarios en el proyecto: los convertiría en un segundo sistema de snapshots. Se descartó: un escenario
  confirmado ya deja snapshot y entrada de bitácora.
- Recalcular el impacto con fórmulas propias (como el barrido de cutoffs): no cubre cambios de método ni de
  parámetros aguas arriba. La corrida completa del motor es la única que garantiza el mismo resultado que se va a
  aplicar.
- Aplicar el método por zona: el contrato de fuentes es por pozo. Cambiarlo afectaría al motor y a todos los paneles.
