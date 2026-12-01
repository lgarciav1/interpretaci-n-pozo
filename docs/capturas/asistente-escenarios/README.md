# Asistente: escenarios y acciones

Capturas a 1366 × 768 con los datos del TP, en tema claro y oscuro.

- Impacto de un escenario (cutoff de Sw en D + Simandoux): [claro](impacto-claro.png) · [oscuro](impacto-oscuro.png)
- Comparación entre dos escenarios: [claro](comparacion-claro.png) · [oscuro](comparacion-oscuro.png)
- Bitácora precargada al confirmar: [claro](bitacora-claro.png) · [oscuro](bitacora-oscuro.png)

Recorrido `scripts/qa/escenarios.cjs` (21 comprobaciones, en los dos temas): simulación de cutoff desde Preguntar, «Comparar como escenario», impacto por zona, cambio de método, tramos reclasificados y resaltado en el perfil, segundo escenario y comparación, confirmación con snapshot previo, bitácora precargada con justificación escrita, y `Ctrl+Z` que deshace primero la decisión y después el escenario con su snapshot en un solo paso. Sin errores de consola ni peticiones externas.

Se ejecutó en Chromium headless abriendo `dist/index.html` directamente por `file://` y sin red. El 1/12/2026 se verificó además la apertura del HTML con doble clic en el navegador de la usuaria, sin servidor.
