# 0097 — Contexto del visor y consultas a la bitácora desde el Asistente

La primera entrega del Asistente de interpretación conecta las preguntas con las decisiones escritas por el intérprete. Las consultas muestran su justificación y fuentes, y permiten abrir una entrada específica, volver a su intervalo o ver el snapshot asociado.

El alcance se elige entre el pozo completo y el contexto del visor. El visor aporta una selección continua, la zona activa o el tramo visible, en ese orden. Un snapshot abierto en la cortina sirve de referencia. Cada consulta conserva el contexto con el que se envió durante la sesión, incluso si después se navega a otro tramo. Las preguntas con zona explícita pueden consultar esa zona.

La bitácora se lee de la interpretación activa y los cálculos siguen en el motor. Esta entrega usa el parser y las acciones deterministas que ya funcionan sin conexión.
