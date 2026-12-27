# Masterplan UI «Instrumento»: auditoría, reparación e innovación

- **Estado:** listo para ejecutar. Cada función se marca `hecha` en la sección 4 al integrarse en `main`.
- **Fecha:** 2026-12-02. **Base:** `main` (`6a63f34`). **Próximo ADR libre:** `0100` (confirmar en `docs/decisiones/`).
- **Ejecución:** sesiones encadenadas con **Orchestrator (Neon)**, con el protocolo de la sección 7, [`CLAUDE.md`](../CLAUDE.md) y [`AGENTS.md`](../AGENTS.md).
- **Evidencia:** capturas en [`docs/capturas/auditoria-ui/`](capturas/auditoria-ui/) (1920 × 1080 y 1366 × 768, claro y oscuro, pozo del TP cargado).
- **Entrega del TP:** diciembre de 2026. La sección 4 marca la línea de corte. Lo que queda debajo se hace solo si sobra tiempo.

---

## 1. Resumen

La interpretación y el visor están a la altura de la industria. Lo que se percibe «aniñado» es la cáscara: un inicio con estética de landing, un acento violeta con píldoras por todos lados, una barra de flujo que parece una checklist gamificada y controles grandes. Además, muchas herramientas quedan escondidas: el layout es el mismo para cargar, interpretar, analizar y defender, los gráficos se apretujan en un panel lateral y unas 22 herramientas viven detrás de un botón «Más».

La dirección es **«Instrumento»**: densa, nítida y con un acento cian filoso, en la línea de un osciloscopio o una terminal moderna. No apunta al gris de los programas legacy ni al pastel actual. El sistema de diseño ya está bien tokenizado, así que la mitad del cambio sale barata.

---

## 2. Auditoría

Gravedad: **A** alta (cambia la percepción o esconde funciones), **M** media, **B** baja.

### 2.1 Tono «aniñado»

| ID | Hallazgo | Grav. | Evidencia | Dónde |
|---|---|---|---|---|
| A1 | El inicio es un hero de marketing: sarta 3D flotante con un resplandor arcoíris difuso, wordmark con degradé violeta-naranja, ícono estilo app de celular y botón píldora grande. Un software de ingeniería abre en un espacio de trabajo o en un selector de proyectos sobrio. | A | `inicio.webp` | `src/app/home/home.css` (`--home-glow-*`, `--home-glow`), `HomeScreen.tsx`, `showcase3d.ts` |
| A2 | Después de cargar el pozo, la app vuelve al inicio y pide otro clic («Entrar al pozo»). Es un paso de más en el recorrido de menos de 5 minutos. | M | `entrar-al-pozo.webp` | `HomeScreen.tsx:486` (`data-testid="home-enter"`) |
| A3 | Acento violeta (`#4f55d8` claro, `#5e64e6` oscuro) y `--radius-full` en 92 lugares: chips, segmentados, filtros y badges quedan como píldoras. El mismo token se usa para círculos (puntos de estado), así que no se puede achicar sin deformarlos. | A | `parametros.webp` | `src/ui/tokens.ts` (`light`, `dark`, `radius`), CSS de `src/ui/components/` |
| A4 | La barra de flujo son 11 pasos con tildes verdes grandes, más «11 calculados · 2 revisados» y una barra de progreso. Se lee como checklist de onboarding. Apenas se carga el pozo, todo queda verde. | A | `visor.webp` | `src/app/shell/FlowBar.tsx`, `src/app/flow/flow.ts` |
| A5 | Escala de controles grande: en el panel de paso cada parámetro ocupa 4 renglones (rótulo, ayuda, «compartido», slider y número). Las filas de curvas de la columna izquierda son altas. Un programa profesional muestra 2 a 3 veces más por pantalla. | M | `parametros.webp` | `src/app/components/ModulePanelView.tsx`, `src/ui/components/fields.css` |

### 2.2 Herramientas que se pierden

| ID | Hallazgo | Grav. | Evidencia | Dónde |
|---|---|---|---|---|
| B1 | **Un solo layout para todo.** La columna izquierda de curvas medidas (~330 px) queda fija aunque solo sirve al cargar y en QC. Sumario, Histograma, Crossplot y Coherencia se apretujan en el panel derecho (300–760 px). A 1366 × 768 el histograma mide unos 250 px de lado. | A | `sumario.webp`, `histograma-1366.webp` | `src/app/App.tsx`, `src/app/store/ui.ts` (`LAYOUT_LIMITS`, `AUTO_CAP`), `src/app/shell/PanelHost.tsx` |
| B2 | **El riel derecho esconde la mitad de la app.** Hay 8 íconos fijos con rótulos abreviados («Histogr.», «Tend.»). Unas 22 herramientas viven en «Más»: Saturación por altura, SCAL, Agua de formación, Perfil radial, Tipos de roca, Torneo, Calibración, Distribuciones, Origen, Vistas, MICP, Asistente, Motor… Las de defensa y laboratorio no se ven. | A | `menu-mas.webp` | `src/app/shell/SidePanel.tsx` (`RAIL_PINNED`, `MORE_GROUP_*`, `buildMoreMenu`, `shortOf`) |
| B3 | **Los nombres no coinciden entre la barra, el riel y la paleta.** Calidad ↔ «Revisar calidad», Arcilla ↔ «Volumen de arcilla», MDT ↔ «Presiones MDT». «Tablas» (id `results`) no aparece al buscar «tablas» en Ctrl+K. | M | — | `src/app/flow/flow.ts`, `src/app/shell/SidePanel.tsx`, `src/app/shell/dockPanels.tsx`, comandos de paneles |
| B4 | Acciones potentes que solo están en el clic derecho del visor y en Ctrl+K: «¿De dónde sale este número?», Medir, Crear tope, Calcular tramo, Exportar lo visible. Nada en pantalla indica que existen. | M | `menu-contextual.webp` | `src/viewer/contextMenu.ts`, `src/app/shell/ViewerSlot.tsx` |
| B5 | Jerga del sistema en la interfaz: «Disponible: ZONE_SUMMARY.», y en la lista de métodos los ids de puerto (`FLOW_UNITS · PAY_INTERVALS…`). CLAUDE.md pide nombrar las cosas como las reconoce la usuaria. | M | `sumario.webp` | `src/app/flow/flow.ts:178`, `src/app/shell/Inspector.tsx:355` |

### 2.3 Pulido

| ID | Hallazgo | Grav. | Dónde |
|---|---|---|---|
| C1 | El diálogo de carga cambia de ancho entre pasos (angosto en Archivo, ancho en Columnas y QC) y salta. | B | `src/app/components/LoadWellDialog.tsx` |
| C2 | En QC todas las observaciones van en color de advertencia: un muro de texto ámbar. La gravedad debería ir en el marcador, no en todo el texto. | B | `src/app/components/Qc.tsx` |
| C3 | Las tarjetas KPI truncan el texto secundario («de 885,4 m br…», «φ 0,141 · Sw 0…»). | B | tarjetas del Sumario (`src/modules/zone-summary/`) |

### 2.4 Lo que está bien (no tocar)

- **Visor multipista en canvas:** densidad, escala log en resistividad, rellenos, sombreado de zonas y grilla de profundidad. Los colores de curva siguen las convenciones de la industria y **no cambian** en este plan.
- **Modo oscuro:** coherente en toda la app.
- **Sistema de diseño:** 615 usos de tokens de texto contra 4 literales, 344 usos de tokens de radio, casi sin colores sueltos en CSS. Un cambio de token se propaga solo.
- Crossplot coloreado por zona, parámetros por zona, diálogo de QC, Ecuaciones y Asistente.

---

## 3. Dirección visual «Instrumento»

**Principios.**
1. Los datos mandan y el cromo se calla. La interfaz enmarca el perfil, no compite con él.
2. Un solo acento, filoso. El color semántico (OK, advertencia, error, info) es independiente y no cambia.
3. Formas nítidas: radios chicos en rectángulos y círculos solo donde hay un círculo de verdad.
4. Densidad profesional sin apretujar: menos aire vertical y la misma legibilidad (contraste AA).
5. Nada de gris legacy: el carácter sale del acento, del contraste y de la precisión tipográfica, no de decoración.

**Acento (reemplaza al violeta).** El cian no choca con los colores de estado y se distingue del azul de info. El ámbar y el lima se descartaron porque se confunden con las advertencias.

| Token | Claro | Oscuro |
|---|---|---|
| `accent` | `#0a7f8b` | `#22c9cf` |
| `accentHover` | `#087884` | `#3ad6db` |
| `accentActive` | `#086e79` | `#1eb5bb` |
| `accentSoft` | `#e1f4f5` | `rgba(34, 201, 207, 0.14)` |
| `accentSoftHover` | `#cfeced` | `rgba(34, 201, 207, 0.22)` |
| `accentBorder` | `#95d6da` | `rgba(52, 214, 219, 0.42)` |
| `accentText` | `#087884` | `#5fe2e6` |
| `textOnAccent` | `#ffffff` (sin cambio) | `#06292b` |
| `focus` | `#0a8390` | `#3ad6db` |
| `selection` | `rgba(10, 127, 139, 0.16)` | `rgba(34, 201, 207, 0.28)` |
| `borderStrong` | sin cambio | `#3c434c` |

**Contraste medido (WCAG 2.1).** Texto blanco sobre `accent` claro: 4,75:1; sobre `accentActive`: 5,97:1. `accentText` claro sobre `surface`: 5,21:1. Texto `#06292b` sobre `accent` oscuro: 7,59:1 (con `#3ad6db`, 8,69:1; con `#1eb5bb`, 6,16:1). `accentText` oscuro sobre `surface`: 11,76:1. `focus` oscuro sobre `surface`: 10,30:1. Por eso en oscuro **el texto sobre el acento es oscuro y no blanco**: blanco sobre `#22c9cf` da 2,03:1 y no cumple. `textOnAccent` se usa en 12 reglas CSS, en `src/modules/preparation/draw.ts` y en `src/modules/cutoff-sensitivity/panel.tsx`, que ya elige el color de mayor contraste. Revisar esos usos en U01. La marca (logo, `--brand-thermal*`) no cambia en este plan.

**Radios.** `xs 3 · sm 4 · md 6 · lg 8 · xl 10` (hoy `4 · 6 · 8 · 12 · 16`). Se agrega `--radius-pill: 6px` para chips, badges, segmentados y filtros. `--radius-full` (999) queda **solo** para círculos: puntos de estado, avatares y tiradores de slider.

**Tipografía.** Se mantiene la familia del sistema (la app tiene que funcionar sin internet; no se cargan fuentes web). Los números van con `tabular-nums`. Los rótulos de sección en mayúsculas pequeñas pasan a usar el stack monoespaciado que ya existe (`--font-mono`).

**Antes y después** (solo tokens, inyectados sobre la app real): `propuesta-saturacion-oscuro.webp` y `propuesta-crossplot-claro.webp`. Esas capturas usan el tono preliminar `#0c8f9c` con texto blanco; los valores finales son los de la tabla, ajustados para cumplir contraste.

---

## 4. Cola de ejecución

Tamaño: **C** chico, **M** mediano, **G** grande. Rol según la tabla de `CLAUDE.md` (en Neon son roles, no modelos).

| Orden | ID | Función | Resuelve | Tam. | Rol autor | ADR | Estado |
|---|---|---|---|---|---|---|---|
| 1 | U01 | Tokens «Instrumento» y `--radius-pill` | A3 | M | arquitecto | sí | hecha ([ADR 0100](decisiones/0100-instrumento-tokens-ui.md)) |
| 2 | U02 | Barra de flujo sobria | A4 | M | desarrollador-ui | no | hecha |
| 3 | U03 | Inicio sobrio y entrada directa | A1, A2 | M | desarrollador-ui | no | hecha |
| 4 | U04 | Nombres coherentes y sin jerga | B3, B5 | C | desarrollador-ui | no | hecha |
| 5 | I01 | Biblioteca de herramientas (reemplaza «Más») | B2 | M | desarrollador-ui | sí | hecha ([ADR 0101](decisiones/0101-biblioteca-de-herramientas.md)) |
| — | — | **Línea de corte para la entrega** | — | — | — | — | — |
| 6 | U05 | Densidad profesional | A5, C3 | M | arquitecto | no | hecha |
| 7 | I02 | Espacios por tarea (layouts) | B1 | G | arquitecto | sí | hecha ([ADR 0102](decisiones/0102-espacios-por-tarea.md)) |
| 8 | I03 | Gráficos al centro | B1 | M | arquitecto | no | hecha |
| 9 | I04 | Acciones del visor a la vista | B4 | M | desarrollador-ui | no | hecha |
| 10 | U06 | Pulido de carga y QC | C1, C2 | C | desarrollador-ui | no | hecha |
| 11 | I05 | Cabina de defensa | defensa oral | M | arquitecto | no | hecha |

Dentro de la cola el orden es el de la tabla: U01 cambia los tokens que heredan todas las demás. Si una función compite con un módulo obligatorio del profesor, gana el módulo (CLAUDE.md).

---

## 5. Fichas de reparación

### U01 — Tokens «Instrumento» y `--radius-pill`
- **Qué hace:** aplica la sección 3 en el sistema de diseño. Cambia el acento en `light` y `dark`, la escala de radios y `borderStrong` oscuro, y agrega el token `radius.pill`. Revisa los 92 usos de `var(--radius-full)`: los que dibujan una píldora (chips, badges, segmentados, filtros, botones redondeados) pasan a `var(--radius-pill)`; los que dibujan un círculo quedan en `--radius-full`.
- **ADR (`0100`):** dirección «Instrumento». Incluir los valores, el criterio píldora/círculo, el contraste medido de cada par texto/fondo nuevo y la decisión de no cargar fuentes web.
- **Mapa confirmado:**
  - `src/ui/tokens.ts`: `BASE_TOKENS.radius`, objetos `light` y `dark` (`color.accent*`, `focus`, `selection`, `borderStrong`). Los `ViewerColors`/`SceneColors` del canvas **no se tocan**.
  - Usos de `--radius-full` por archivo (los más cargados): `src/viewer/viewer.css` (9), `src/plots/distribution/distribution.css` (9), `src/app/shell/shell.css` (8), `src/app/home/home.css` (4), `src/app/views/views.css` (4), `src/modules/digitizer/ui/digitizer.css` (4), `src/modules/invasion-step/radial.css` (4), `src/ui/components/{fields,feedback,colorpicker,choice}.css`. Listado completo: `grep -rn "radius-full" src --include=*.css`.
  - Literales de color que quedan fuera de los tokens: `src/app/home/home.css` (13), `src/modules/core-calibration/dock.tsx` (3) y `src/plots/crossplot/CrossplotPanel.tsx` (2). Revisar si alguno es violeta del acento.
  - Tests que leen tokens: `grep -rln "tokens" tests/`.
- **Límites:** no cambia colores de curvas, de zonas ni del visor en canvas. No cambia colores semánticos ni la marca.
- **Terminado cuando:** no queda ningún violeta del acento en la interfaz (búsqueda de `#4f55d8`, `#5e64e6`, `#a5aaff` y `rgba(110, 118, 255` sin resultados fuera del ADR); los puntos de estado siguen redondos; un test recalcula con `contrastRatio` (`src/ui/color.ts`) los pares de la sección 3 y falla por debajo de 4,5:1 en texto y de 3:1 en el anillo de foco, en los dos temas; capturas antes/después de inicio, visor con panel de parámetros, crossplot y diálogo de carga, en claro y oscuro a 1366 × 768.

### U02 — Barra de flujo sobria
- **Qué hace:** reemplaza los 11 círculos verdes por un stepper compacto que distingue tres estados sin pintar todo de verde. **Calculado con valores de fábrica** es un marcador neutro (contorno). **Revisado** (F08) usa el acento. **Con avisos** lleva un punto de advertencia. El paso activo queda subrayado con el acento. El contador pasa a texto secundario chico («4 de 11 revisados») y la barra de progreso mide revisados, no calculados.
- **Mapa confirmado:** `src/app/shell/FlowBar.tsx` (72 líneas: `counter`, `counterLong`, tooltip «Calculado con valores de fábrica…»), `src/app/flow/flow.ts` (`evaluateStep`, estados), `src/app/flow/useFlow.ts`, estilos del flujo en `src/app/shell/shell.css`. Semántica de «revisado»: `docs/decisiones/0073-estado-revisado.md`.
- **Límites:** no cambia la lógica de F08 ni qué cuenta como revisado. Los nombres de los pasos se ajustan en U04, no acá.
- **Terminado cuando:** al cargar el TP ningún paso de módulo se ve «completo» en verde; mover un slider de Cutoffs cambia solo ese paso a revisado; el estado se distingue sin color (forma del marcador) para daltonismo; `tests/flow.test.ts` sigue en verde; capturas 1366 y 1920 en claro y oscuro.

### U03 — Inicio sobrio y entrada directa
- **Qué hace:** el inicio pasa a ser un punto de partida de trabajo. Se quitan los resplandores (`--home-glow*`), la sarta 3D queda más chica y en segundo plano (o detrás de «Explorar sarta»), y lo principal es una columna densa con «Cargar pozo», «Abrir proyecto», «Recuperar sesión», «Datos del TP» y el manual. Al terminar de cargar un pozo (o al abrir un proyecto) se entra **directo** al espacio de trabajo, sin la pantalla intermedia «Entrar al pozo».
- **Mapa confirmado:** `src/app/home/home.css` (variables `--home-glow-1..3` en líneas ~18–42 y `--home-glow` desde la ~57), `src/app/home/HomeScreen.tsx` (650 líneas; `enter()` y botón `home-enter` en la ~486), `src/app/home/showcase3d.ts`, `src/app/home/actions.ts`. Recuperar sesión (F01): `docs/decisiones/0071-autoguardado.md`.
- **Límites:** la marca fiubaLog se mantiene. La sarta 3D no se borra: es un módulo de la ola 5. Los scripts de `scripts/qa/*.cjs` usan `home-enter`: actualizarlos (o mantener el testid en un camino equivalente) en el mismo PR. **Reemplazado en lo visual por la `docs/decisiones/0106-inicio-insignia.md`** (fondo con luz y paisaje de GR, vidrio): se conserva la entrada directa y todas las acciones.
- **Terminado cuando:** de abrir la app a ver el perfil del TP hay un clic menos; el inicio no tiene degradados de color de fondo; los recorridos de `scripts/qa/` que tocan el inicio pasan; capturas en los dos temas a 1366 y 1920.

### U04 — Nombres coherentes y sin jerga
- **Qué hace:** un mismo concepto tiene un mismo nombre en la barra de flujo, el riel, el título del panel y la paleta. Por ejemplo, «Calidad» en todos lados, con «revisar calidad» como palabra clave de búsqueda. Los rótulos abreviados («Histogr.», «Tend.») dejan de existir porque el riel cambia en I01, o como mínimo se muestran completos en el tooltip y en la paleta. Los textos con ids de puerto se reemplazan por nombres legibles: «Disponible: ZONE_SUMMARY» pasa a «Listo: sumario por zona». Los ids quedan solo en el panel Origen y en tooltips técnicos.
- **Mapa confirmado:** `src/app/flow/flow.ts:178` (texto «Disponible: …»), `src/app/shell/Inspector.tsx:355` (`method__ports`), `src/app/shell/SidePanel.tsx` (`RAIL_PINNED.short`, `shortOf`), títulos de paneles en `src/app/shell/dockPanels.tsx` y en los `dock.tsx` de cada módulo, comandos `Abrir la pestaña …` / `Ir al paso …` (generados a partir de esos títulos).
- **Límites:** no se renombran ids internos ni puertos del motor: solo textos visibles y `keywords` de comandos.
- **Terminado cuando:** buscar en Ctrl+K cualquier rótulo visible de la barra o el riel («calidad», «arcilla», «tablas», «mdt», «tendencias») encuentra su comando; ningún texto principal de la interfaz muestra un id en mayúsculas con guion bajo; test que recorre los rótulos del riel y de la barra y verifica que cada uno tenga un comando que lo encuentre.

### U05 — Densidad profesional
- **Qué hace:** sube la información por pantalla sin perder legibilidad. La fila de parámetro pasa a dos renglones (rótulo, valor y «compartido» en uno; slider abajo). Las filas de tablas y listas bajan de alto. Se reduce el padding de paneles y cabeceras. Las tarjetas KPI muestran el dato completo (ajuste de texto o tooltip en vez de puntos suspensivos).
- **Mapa confirmado:** `src/ui/tokens.ts` (`space`, `size`; tamaños de interfaz en `UI_SCALES`), `src/ui/components/fields.css` (`SliderField`, `NumberField`), `src/app/components/ModulePanelView.tsx` (sección Parámetros), `src/ui/components/DataTable.tsx` y su CSS, tarjetas del sumario. Tamaño de interfaz y encabezados compactos: `docs/decisiones/0013-tamano-de-interfaz.md` y `0069`.
- **Límites:** objetivos táctiles de al menos 24 px en controles; texto base no menor a 12 px; el tamaño «Normal» de interfaz sigue disponible.
- **Terminado cuando:** a 1366 × 768 los tres parámetros de Archie entran sin desplazamiento en el panel de Saturación; ningún texto de KPI se trunca; capturas antes/después.

### U06 — Pulido de carga y QC
- **Qué hace:** el diálogo de carga tiene el mismo ancho en los tres pasos. En QC, la gravedad va en el punto y en la etiqueta de estado, y el texto de cada observación queda en color de texto normal (salvo «Mala»).
- **Mapa confirmado:** `src/app/components/LoadWellDialog.tsx`, `src/app/components/Qc.tsx`, `src/ui/components/Dialog.tsx` (prop `size`).
- **Terminado cuando:** pasar de Archivo a Columnas a QC no mueve los bordes del diálogo; la tabla de QC sigue indicando la gravedad sin depender solo del color; capturas.

---

## 6. Fichas de innovación

Estas funciones son las que hacen que la app se sienta más moderna que el software de la industria sin abandonar sus convenciones de lectura.

### I01 — Biblioteca de herramientas (reemplaza «Más»)
- **Qué hace:** el botón «Más» del riel pasa a abrir una **biblioteca** en el panel lateral: herramientas agrupadas («Obligatorias del TP», «Interpretación y laboratorio», «Datos y validación», «Defensa y consulta»), cada una con su ícono, una línea de para qué sirve, su atajo si tiene y un buscador arriba. Cada herramienta se puede **fijar** al riel, y las fijadas y las usadas recientemente se recuerdan por pozo. Los obligatorios del profesor (Crossplot, Histograma, MDT, Corona, Tendencias) quedan siempre fijos y con el nombre completo.
- **ADR:** dónde se guardan las fijadas (preferencia del usuario en `localStorage`, como la disposición del armazón, o en `Display` del proyecto). Recomendado: `localStorage`, porque es comodidad personal y no interpretación.
- **Mapa confirmado:** `src/app/shell/SidePanel.tsx` (`RAIL_PINNED`, `splitRail`, `MORE_GROUP_INTERP`, `MORE_GROUP_DATA`, `buildMoreMenu`), `src/app/shell/dockPanels.tsx` (`DOCK_PANELS`), `src/app/store/ui.ts` (persistencia de layout en `localStorage`, clave `pozo.ui.layout`), registro de paneles de módulos en `src/app/modulePanels.ts`. Descripciones cortas: tomarlas de la `description` de cada módulo.
- **Límites:** extensibilidad intacta (un módulo nuevo aparece en la biblioteca sin tocar el núcleo, como hoy en «Más»).
- **Terminado cuando:** cada herramienta de «Más» se encuentra en 2 clics o escribiendo su nombre en la biblioteca; fijar o quitar una herramienta cambia el riel y sobrevive a recargar la página; un módulo de prueba registrado aparece solo; capturas.

### I02 — Espacios por tarea
- **Qué hace:** el armazón cambia de disposición según lo que se está haciendo. Hay cuatro espacios con un selector en la barra superior y atajos `Alt+1…4`:
  1. **Cargar y QC:** columna de curvas abierta, visor y QC.
  2. **Interpretar** (por defecto): visor ancho, panel de paso a la derecha y columna de curvas plegada.
  3. **Analizar:** crossplot o histograma ocupan el centro grande, con el visor angosto como pista de referencia; la selección enlazada sigue funcionando.
  4. **Defender:** sumario, Asistente (pestaña Defensa) y vistas guardadas, con el visor a la izquierda.
  Cada espacio recuerda sus anchos. El flujo de pasos lleva solo al espacio que corresponde (Calidad → Cargar y QC; Sumario → Defender).
- **ADR:** relación con los espacios Petrofísica/Geología que ya existen (`src/core/workspaces.ts`). Propuesta: son ejes distintos, el espacio de dominio (Petrofísica/Geología) y la disposición (Cargar, Interpretar, Analizar, Defender); persistencia de anchos por disposición en `localStorage`.
- **Mapa confirmado:** `src/app/App.tsx` (armazón de tres zonas), `src/app/store/ui.ts` (`ShellLayout`, `shellSize`, `LAYOUT_LIMITS`, `panels: 'side' | 'bottom'`), `src/app/shell/PanelHost.tsx`, `src/app/shell/SidePanel.tsx`, `src/app/shell/TopBar.tsx`. Decisiones previas del armazón: `docs/decisiones/0068` y `0069`.
- **Límites:** ningún panel deja de estar disponible en ningún espacio: cambia la disposición por defecto, no el acceso. El visor no se desmonta al cambiar de espacio (se conserva su estado y la caché del canvas).
- **Terminado cuando:** en «Analizar» el crossplot mide al menos 900 × 700 px a 1920 × 1080 y 600 × 500 a 1366 × 768; cambiar de espacio no recalcula el motor (`__snapshotRuns` y el contador del motor sin cambios); recorrido Playwright que pasa por los cuatro espacios; capturas.

### I03 — Gráficos al centro
- **Qué hace:** cualquier gráfico del panel lateral (Crossplot, Histograma, Pickett del Resumen, Lorenz, MDT, superficie 2D de cutoffs) tiene un botón «Abrir al centro» que lo muestra en el área principal, con el visor como pista lateral, sin salir del espacio actual. `Esc` lo devuelve al lateral. Si I02 ya está integrada, este botón lleva al espacio «Analizar».
- **Mapa confirmado:** `src/plots/` (`crossplot/CrossplotPanel.tsx`, `histogram/`, `xy/XYPlot.tsx`, `link.ts` para la selección enlazada), botón de expandir que ya existe en el encabezado de los paneles (`PanelHost.tsx`), `src/app/shell/ViewerSlot.tsx`.
- **Terminado cuando:** un lazo en el crossplot al centro sigue resaltando las muestras en el visor lateral; el gráfico se redibuja nítido al cambiar de tamaño; capturas.

### I04 — Acciones del visor a la vista
- **Qué hace:** cuando hay una selección, un tramo medido o el cursor fijo sobre una curva calculada, aparece una **barra de acciones flotante** pegada al tramo: Medir, ¿De dónde sale?, Nota, Crear tope, Registrar decisión y Exportar tramo. Son las mismas acciones del menú contextual, ahora visibles. Al pasar el puntero por el encabezado de una pista aparece una pista discreta: «Clic derecho para más opciones».
- **Mapa confirmado:** `src/viewer/contextMenu.ts` (acciones y `Measurement`), `src/viewer/overlays/measure.ts`, `src/app/selectionActions/` (acciones de selección que ya existen), `src/app/shell/ViewerSlot.tsx`.
- **Límites:** la barra no tapa la curva bajo el cursor (se ubica al costado del tramo) y se cierra con `Esc`; en modo presentación no aparece.
- **Terminado cuando:** las acciones del menú contextual también se pueden ejecutar desde la barra sin clic derecho; funciona con teclado (Tab y Enter); capturas.

### I05 — Cabina de defensa
- **Qué hace:** extiende el modo defensa (F07) con una franja de KPI por zona **sobre las bandas de zona del visor**: neto pay, Sw y φ del pay y volumen, leídos del sumario vigente y alineados a cada zona. Al recorrer las vistas (`←` `→`), la franja destaca la zona de la vista y muestra al costado la pregunta de defensa de esa zona (Asistente, pestaña Defensa). Sirve para presentar el pozo en la defensa oral desde la propia app.
- **Mapa confirmado:** `src/app/views/` (vistas guardadas y modo defensa, `docs/decisiones/0075-vistas-guardadas.md`), `src/app/assistant/defenseZones.ts` (`buildZoneDefense`), `src/core/state/snapshotCompare.ts` (`extractSummary`), overlays del visor en `src/viewer/overlays/`.
- **Límites:** solo lectura: no cambia la interpretación. Las cifras salen del sumario vigente; si el motor está calculando, la franja muestra «calculando» y no un valor viejo.
- **Terminado cuando:** las cifras de la franja coinciden con `ZONE_SUMMARY` (test); el modo defensa sigue saliendo con `Esc`; capturas a pantalla completa en los dos temas.

---

## 7. Protocolo para Neon

### 7.1 Reglas invariables
1. **Una función = una rama (`feat/<id>-<slug>`) + un PR + squash merge a `main`.** Cada commit compila y pasa los tests. Autor Git: `Lucas <lgarciav@fi.uba.ar>`.
2. **Los módulos obligatorios ganan.** Si una función compite con uno de los seis módulos del profesor, se posterga.
3. **Sin internet.** El build sigue siendo un único `dist/index.html` que abre con doble clic. No se cargan fuentes, íconos ni librerías por red.
4. **El visor no cambia de lectura.** Los colores de curva, la escala log de resistividad, los rellenos y el sombreado de zonas siguen las convenciones de la industria. Este plan cambia el armazón, no el perfil.
5. **Compatibilidad de proyecto.** Todo campo nuevo en `Project`, `Interpretation` o `Display` es opcional y JSON puro. Las preferencias personales (fijadas, anchos) van en `localStorage` con `try/catch`.
6. **Textos de interfaz, commits y PR en español; identificadores en inglés.** Las ecuaciones solo en Ecuaciones.
7. **Revisión independiente obligatoria:** un subagente distinto del autor revisa cada PR. En U01, I01 e I02 (heredadas por el resto) revisa el rol `arquitecto`.

### 7.2 Entorno (Windows, Antigravity)
- Repo: `C:\Users\Usuario\.gemini\antigravity\scratch\interpretaci-n-pozo`.
- En cada comando de Node, anteponé:
  ```powershell
  Set-Location "C:\Users\Usuario\.gemini\antigravity\scratch\interpretaci-n-pozo"
  $env:PATH = "C:\Program Files\nodejs;$env:APPDATA\npm;$env:PATH"
  ```
- Usá siempre `npm.cmd` y `npx.cmd`.

### 7.3 Pasos de cada sesión
1. **Rama limpia:** `git status -s` vacío, `git checkout main`, `git pull --ff-only`, `git checkout -b feat/<id>-<slug>`.
2. **Leé solo lo necesario:** `CLAUDE.md`, la sección 3 de este documento (líneas 60–94), tu ficha y esta sección 7. No leas `docs/arquitectura.md` entero; cada ficha trae su mapa de código. Líneas de cada ficha: `U01` 120–130 · `U02` 131–136 · `U03` 137–142 · `U04` 143–148 · `U05` 149–154 · `U06` 155–161 · `I01` 166–172 · `I02` 173–184 · `I03` 185–189 · `I04` 190–195 · `I05` 196–203. Si editás este documento por encima de la línea 204, actualizá este índice.
3. **ADR antes del código** si la ficha lo pide (próximo número libre en `docs/decisiones/`).
4. **Implementá** con los componentes y tokens de `src/ui/`. No agregues colores ni radios literales: si falta un token, se agrega a `tokens.ts`.
5. **Tests:** durante el desarrollo, solo los afectados (`npx.cmd vitest run tests/<archivo>.test.ts`). Al cierre, una sola vez y en secuencia: `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`.
6. **Capturas antes y después** en `docs/capturas/<id>/`, a 1366 × 768 y 1920 × 1080, en claro y oscuro, con el pozo del TP cargado. Los scripts de `scripts/qa/*.cjs` muestran cómo cargar el TP y navegar con la paleta (`Ctrl+K`). Abrí `dist/index.html` por `file://`; si la política del navegador lo bloquea, registralo en el PR y verificá con el HTML servido localmente y sin red (`AGENTS.md`). Eso no reemplaza la prueba con doble clic.
7. **Revisión independiente:** el revisor mira el diff y las capturas, mide el contraste de los pares de color nuevos y confirma que el visor no cambió. Se corrige y el mismo revisor verifica.
8. **Cierre:** marcá tu fila como `hecha` en la sección 4 (con enlace al PR y al ADR), commit, `git push -u origin HEAD`, PR con cambios, verificaciones y límites, squash merge y `git checkout main && git pull --ff-only`.

### 7.4 Cuándo frenar sin mergear
- Una verificación obligatoria falla y no se resuelve sin relajar tests o umbrales.
- El cambio altera la lectura del perfil (colores de curva, escalas, rellenos) o rompe un módulo obligatorio.
- Una decisión de diseño no está cubierta por este documento y cambia lo que ve la usuaria. En ese caso, preguntale con capturas de las opciones.

---

## 8. Riesgos

- **Tiempo:** la entrega es en diciembre. La línea de corte (U01–U04 e I01) da el mayor cambio de percepción con el menor riesgo. I02 es la de más impacto, pero también la más grande: arrancarla solo con la cola anterior integrada.
- **Regresiones visuales:** U01 toca 92 usos de radio. El revisor compara capturas de las pantallas de la sección 2 antes y después.
- **Recorridos automáticos:** U03 e I02 cambian la navegación que usan `scripts/qa/*.cjs`. Actualizá los scripts en el mismo PR.
- **Contraste:** los valores de la sección 3 ya están medidos; si U01 los ajusta, el test de contraste tiene que seguir en verde.

---

## 9. Revisión posterior (3 de diciembre de 2026)

Con las 11 fichas integradas se repitió el recorrido de la sección 2 a 1920 × 1080 y 1366 × 768, en claro y oscuro. La interfaz pasó de «aniñada» a una herramienta sobria y con carácter, sin errores de consola. Quedaron siete detalles, resueltos en el PR de revisión. Las capturas están en [`docs/capturas/revision-ui-instrumento/`](capturas/revision-ui-instrumento/).

| Hallazgo | Arreglo |
|---|---|
| «Interpretar» no plegaba la columna del pozo al entrar | Se aplica la memoria del espacio al iniciar (`layoutForSpace`, ADR 0102 punto 6) |
| Ayuda «Clic derecho…» recortada; leyenda de Banderas cortada; nombre del pozo en «p…» en la barra del visor | Texto de la ayuda según el ancho de la pista; nombres de Banderas alineados a la izquierda y partidos; herramientas del visor a ícono desde 80 em |
| Inicio con la tarjeta flotando abajo y sin jerarquía | Tarjeta y sarta con el mismo alto y bordes; la frase principal como titular; accesos secundarios al pie |
| En 1366 los selectores de dominio y de tarea quedaban solo con íconos | Primero se ocultan el nombre del proyecto y «Inicio»; los rótulos de los espacios se mantienen hasta 88 em; una línea separa dominio de tarea |
| Tarjetas de la cabina sobre el GR y la resistividad | Tarjetas compactas (2 × 2), translúcidas y en el tope de cada zona; botón «Indicadores» y tecla «I» para ocultarlas |
| En Analizar los controles separaban el gráfico del visor; la pista angosta se cortaba a la mitad | Orden visor · gráfico · controles; el borde del visor angosto se desvanece |

### 9.1 Segunda vuelta (mismo día)

| Detalle | Solución |
|---|---|
| Encabezados de pista de 232 px a 1366 × 768 (42 % del visor) | Curvas en dos renglones (mnemónico y unidad; «mínimo —— máximo» con la muestra del trazo en medio); interruptores de banda «φ±»/«Sw±» en columna junto al título. Quedan en 197 px a 1366 y 1920 |
| La cabina tapaba pistas | Columna propia de zonas a la izquierda de las pistas: tarjetas centradas en su zona, apiladas sin taparse, banda real de la zona en el borde y línea guía. La pregunta de defensa va arriba de la columna, a la altura de los encabezados; el detalle se abre con «Ver detalle». Con «Indicadores» apagado la columna se libera |
| Nombre del pozo cortado en la barra a 1366 | Mínimo de 16 ch para el pozo |
| Avisos visibles al entrar al modo defensa | Se cierran al entrar a la presentación |

### 9.2 Tercera vuelta: cabina y revisión del resto

| Detalle | Solución |
|---|---|
| La barra de la presentación tapaba la parte baja del perfil | Pasa a una fila propia arriba de las pistas, en el lugar de la ficha del pozo |
| Con la columna de zonas, a 1366 la última pista quedaba fuera | Ancho mínimo de pista de 80 px en la cabina: entran las 11 |
| El visor «desplazaba» aunque todas las pistas entraran | Los botones de teclado de los elementos editables no ocupan lugar sin foco |
| Nombre del pozo pisado por el selector de dominio a 1366 | El breadcrumb no se encoge por debajo del pozo; a ≤ 96 em, botones de ícono más chicos y sin separadores |
| Visor angosto de «Defender» y «Cargar»: «5 zo», «ENCA», «poz.» | La ficha oculta datos enteros por ancho; el contador de zonas cede y la plantilla queda en ícono |
| Contraste: rótulos tenues a 2,9:1 (claro) y 3,8:1 (oscuro) | `textSubtle` a #69717c y #7d8590 (≥ 4,5:1, con test); tablas desplazables enfocables con teclado. axe: cero violaciones WCAG AA |

