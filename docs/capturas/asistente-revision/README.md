# Asistente: revisión de decisiones y defensa

Capturas a 1366 × 768 con los datos del TP, en tema claro y oscuro.

- Bitácora con la decisión a revisar, sus motivos y la evidencia original frente al resultado actual: [claro](bitacora-claro.png) · [oscuro](bitacora-oscuro.png)
- Defensa de la zona D: cutoffs, decisión a revisar, pay y volumen: [claro](defensa-zona-claro.png) · [oscuro](defensa-zona-oscuro.png)
- Informe de defensa con la decisión marcada y su estado: [claro](informe-claro.png) · [oscuro](informe-oscuro.png)

Recorrido `scripts/qa/revision-defensa.cjs` (19 comprobaciones, en los dos temas). Se registra una decisión en D marcada para el informe y luego se cambia el cutoff de Sw de D desde el Asistente. Se verifica que «¿Qué decisiones tengo que revisar?» la detecte, que la bitácora muestre el motivo y la tabla «Al decidir / Ahora», y que Defensa por zona incluya la pregunta. «Generar informe de defensa» incluye la decisión con su estado, «al decidir / al generar», las preguntas por zona, figuras por zona y la limitación correspondiente. Por último, «Marcar como revisada» la deja vigente. Sin errores de consola ni peticiones externas.

Se ejecutó en Chromium headless abriendo `dist/index.html` por `file://` y sin red. El 1/12/2026 se verificó además la apertura del HTML con doble clic en el navegador de la usuaria, sin servidor.
