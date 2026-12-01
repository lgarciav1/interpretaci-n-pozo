# 0099 — Revisión de decisiones y defensa por zona

## Contexto

La bitácora (0096) guarda por qué se tomó cada decisión, pero no con qué estado del pozo. Si después cambian los
datos, una zona, un método o un parámetro, la decisión puede quedar desactualizada sin que nadie lo note. Para la
defensa oral hace falta saber qué decisiones siguen valiendo, mostrar la evidencia original frente al resultado actual
y llevar todo eso al informe.

## Decisión

**Referencia al decidir.** Al registrar una decisión se guarda `DecisionEntry.basis`
(`src/core/state/decisionReview.ts`), un campo opcional y validado al abrir el proyecto. Contiene:

- la revisión de datos de entrada;
- la zona con su tope y su base;
- las fuentes elegidas explícitamente;
- los parámetros explícitos, globales y de la zona;
- el sumario de la zona o del total, solo si el cálculo vigente es del pozo y el motor no está ocupado.

Al editar una decisión se conserva su referencia original. «Marcar como revisada» la vuelve a tomar y registra
`reviewedAt`. Un escenario confirmado (0098) guarda además el antes y el después por zona y total
(`DecisionEntry.outcome`).

**Revisión.** `reviewDecision` compara la referencia con el estado actual. Una decisión conviene revisarla cuando:

- cambió la revisión de datos de entrada;
- la zona se movió o ya no existe;
- un cambio adoptado (`changes`, 0098) ya no rige;
- cambió un método;
- cambió el valor efectivo de un parámetro de su ámbito: la zona de la decisión o el global. Los cambios en otra zona
  no cuentan.
- el sumario se movió más que un umbral: 0,5 m o 5 % en espesores; 0,01 en φe; 0,02 en Sw y Vsh; 5 % en volúmenes.

Un cambio adoptado que dejó de regir se informa una sola vez y no se repite como parámetro. Después de «Marcar como
revisada», la comparación usa la referencia nueva y ya no el valor adoptado original. Si falta el sumario vigente
(el motor calcula o el sumario está desactivado), el estado es «esperando el cálculo»: la decisión no se da por
vigente y no se puede tomar la referencia. Si la zona fue borrada, solo se informa que ya no existe, y la decisión
pasa al grupo «Todo el pozo» de Defensa. Una decisión anterior a esta entrega no tiene referencia: se controla por
sus cambios adoptados y ofrece «Tomar referencia ahora». Al cambiar la zona de una decisión se vuelve a tomar la
referencia. Si al registrar la decisión de un escenario el cálculo todavía no terminó, el sumario de la referencia se
toma del «después» del escenario.

Al abrir un archivo, una referencia o un antes/después inválidos se quitan sin descartar la decisión, y las métricas
desconocidas se ignoran: así un proyecto guardado por una versión posterior sigue abriendo.

**Dónde se ve.**

- **Bitácora:** estado (Revisar, Vigente o Sin referencia), motivos y tabla «Al decidir / Ahora». Tiene un filtro
  «Para revisar».
- **Asistente:** «¿Qué decisiones tengo que revisar?», también por zona, con acceso a cada entrada.
- **Defensa:** se agrega un selector de ámbito. Están los puntos críticos del pozo (0094), un grupo «Todo el pozo»
  (métodos elegidos y su respaldo en la bitácora, decisiones sin zona a revisar) y un grupo por zona con estas
  preguntas: pay o falta de pay, cutoffs efectivos y su origen (propio, global o de fábrica) con su respaldo,
  parámetros propios, volumen y decisiones a revisar.
- **Informe de defensa:** abre el informe con las preguntas de defensa activadas, las figuras del perfil por zona,
  el sumario y las limitaciones. Cada decisión marcada lleva su estado, la tabla «Al decidir / Al generar el informe»
  y, si viene de un escenario, el antes y el después. Las decisiones marcadas que quedaron desactualizadas se suman a
  «Advertencias y limitaciones». Sin la opción, el informe no cambia.

Los textos son deterministas y citan su fuente. No se usa ningún modelo de lenguaje ni red (0083).

## Alternativas

- Recalcular la decisión desde su snapshot: el snapshot es una referencia elegida por el intérprete, no el estado al
  decidir, y correr el motor por cada entrada sería caro. La referencia liviana alcanza para detectar cambios y
  mostrar la evidencia original.
- Guardar todos los parámetros efectivos: multiplicaría el tamaño de cada entrada. Se guardan los explícitos; los
  de fábrica se resuelven con el registro al comparar.
