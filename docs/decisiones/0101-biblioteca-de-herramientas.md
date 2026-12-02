# 0101 — Biblioteca de herramientas y fijado al riel

## Contexto

Con ocho pestañas fijas en el riel lateral y más de veinte herramientas repartidas en el menú desplegable «Más» (`SidePanel.tsx`), gran parte de las utilidades de laboratorio, validación y defensa quedaba escondida sin descripción ni atajos visibles, además de forzar abreviaturas para entrar en la barra vertical.

## Decisión

1. **Biblioteca en el panel lateral.** Se reemplaza el botón y menú «Más» por la pestaña **Biblioteca** (`data-testid="side-more"`, ícono `grid`) en el riel derecho, que abre `sideView: 'library'` con [ToolLibraryPanel.tsx](file:///C:/Users/Usuario/.gemini/antigravity/scratch/interpretaci-n-pozo/src/app/shell/ToolLibraryPanel.tsx) y el buscador instantáneo arriba.
2. **Cuatro grupos estables.** Toda herramienta registrada en `DOCK_PANELS` se agrupa en cuatro secciones ([toolLibrary.ts](file:///C:/Users/Usuario/.gemini/antigravity/scratch/interpretaci-n-pozo/src/app/shell/toolLibrary.ts)):
   - **Obligatorias del TP** (`crossplot`, `histogram`, `mdt`, `core`, `trends`), que quedan siempre fijas en el riel con nombre completo y no se pueden desfijar.
   - **Interpretación y laboratorio** (también es el grupo por defecto para cualquier panel nuevo aportado por un módulo externo sin tocar el núcleo).
   - **Datos y validación** (tablas, avisos, preparación de curvas, calibración, torneo, digitalizador, distribuciones y zonas).
   - **Defensa y consulta** (resumen, asistente, vistas guardadas, origen y monitor del motor).
3. **Descripciones, atajos y recientes.** Cada fila muestra ícono, título, una línea de descripción (priorizando `DockPanelDef.description`, la `description` del módulo en el registro o el catálogo de paneles de la app), el contador/insignia si existe y el atajo de teclado registrado. Al abrir una herramienta desde el riel o la biblioteca, se registra entre las recientes del pozo activo (hasta 6).
4. **Persistencia personal en `localStorage`.** Las herramientas fijadas y las recientes por pozo se guardan bajo `'pozo.ui.tools'` en `localStorage` (envuelto en `try/catch`, con respaldo global `'__default__'`), igual que la disposición de paneles (`pozo.ui.layout`, ADR 0068). No se guardan en `Project` ni en `Display` para conservar intactos los archivos `.pozo.json` y mantener separada la comodidad personal del modelo interpretado.

## Alternativas

- **Guardar las fijadas en `Display` del proyecto:** haría que abrir un archivo ajeno cambie el riel de trabajo de quien revisa o defiende el pozo y exigiría ampliar la serialización del proyecto.
- **Mantener un menú contextual más grande en «Más»:** no resuelve la búsqueda por función, no muestra descripciones ni atajos y sigue escondiendo herramientas de laboratorio debajo de submenús.
