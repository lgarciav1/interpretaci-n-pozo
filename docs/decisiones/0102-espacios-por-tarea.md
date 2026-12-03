# ADR 0102 — Espacios por tarea (`taskSpaces`)

## Contexto

La interfaz ya distingue dos **espacios de trabajo de dominio** (`workspace` en `src/core/workspaces.ts`: `petrophysics` y `geology`), que seleccionan qué flujo guiado y qué plantillas de pistas se muestran. Sin embargo, dentro de un mismo dominio la disposición física del armazón (qué paneles quedan abiertos, qué ancho ocupa el visor y qué panel está al frente) responde al **momento de trabajo**:

1. **Cargar y QC (`load`)**: columna de curvas abierta, visor y control de calidad.
2. **Interpretar (`interpret`, por defecto)**: visor ancho, panel del paso activo a la derecha y columna de curvas plegada (se abre con un clic y la elección queda guardada para este espacio).
3. **Analizar (`analyze`)**: gráfico principal (crossplot, histograma, MDT, corona, distribuciones, tendencias) ocupando el centro grande, con el visor angosto como pista de referencia enlazada.
4. **Defender (`defend`)**: sumario, Asistente (pestaña Defensa) y vistas guardadas junto al visor a la izquierda.

## Decisión

1. **Ejes ortogonales:** `workspace` (`petrophysics` | `geology`) define el dominio científico del flujo y las pistas; `taskSpace` (`load` | `interpret` | `analyze` | `defend`) es una preferencia de interfaz y disposición ortogonal al dominio.
2. **Persistencia personal:** los anchos y estados recordados por cada espacio se guardan en `localStorage` bajo la clave `pozo.ui.taskSpaces` (con `try/catch`), nunca dentro del archivo `.pozo.json` del proyecto.
3. **Sin desmontar ni recalcular:** `<ViewerSlot />` y `<SidePanel />` conservan su lugar en el árbol React entre los cuatro espacios. Cambiar de disposición ajusta atributos y variables CSS sin desmontar canvas ni disparar corridas del motor.
4. **Transiciones del flujo:** abrir pasos de calidad o preparación pasa automáticamente a `Cargar y QC`; abrir `Sumario` pasa a `Defender`; cambiar desde `Analizar` hacia un paso de interpretación vuelve a `Interpretar`.
5. **Atajos globales:** `Alt+1` (`Cargar y QC`), `Alt+2` (`Interpretar`), `Alt+3` (`Analizar`) y `Alt+4` (`Defender`), accesibles también desde el selector de la barra superior y desde la paleta de comandos.
6. **Arranque (revisión del 3 de diciembre de 2026):** la app abre en `Interpretar` y aplica desde el inicio la memoria guardada de ese espacio o, si no hay, su valor de fábrica (`layoutForSpace` en `src/app/store/ui.ts`). Antes, la columna del pozo seguía la regla de ancho de ventana y el primer cambio de espacio guardaba esa disposición como la de `Interpretar`, que nunca plegaba la columna.
