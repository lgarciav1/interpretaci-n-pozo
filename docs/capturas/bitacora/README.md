# Verificación de la bitácora

Capturas de Chromium a 1366 × 768 con el pozo sintético de demostración.

- [Formulario en tema claro](formulario-claro.png)
- [Diario en tema claro](diario-claro.png)
- [Diario en tema oscuro](diario-oscuro.png)

Se comprobó el registro desde un tramo seleccionado con Mayús + arrastre, el filtro por zona, el salto al perfil y la comparación con un snapshot. Se guardó y reabrió el proyecto y se generó un informe con la decisión marcada.

Chromium administrado devolvió `net::ERR_BLOCKED_BY_ADMINISTRATOR` al abrir `file://`. El recorrido se verificó con el mismo `dist/index.html` servido localmente y con las peticiones a otras URL bloqueadas. El recorrido terminó sin errores de página ni peticiones externas.
