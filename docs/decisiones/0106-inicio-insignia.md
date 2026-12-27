# 0106 — Inicio insignia: paisaje de rayos gamma, vidrio y titular

Fecha: 2026-12-27. Reemplaza la parte visual de U03 («Inicio sobrio», `docs/masterplan-ui-instrumento.md`): vuelven la
luz ambiente y el color de fondo en Inicio. Se mantienen la entrada directa, todas las acciones y sus `data-testid`.
Código: `src/app/home/heroField.ts` (puro, con tests en `tests/home/hero-field.test.ts`), `src/app/home/HeroField.tsx`,
`src/app/home/heroGamma.ts` (generado por `scripts/hero-gamma.mjs`), `src/app/home/HomeScreen.tsx` y `home.css`.

## Problema

Inicio es lo primero que ve el tribunal y cualquiera que abra el archivo. La versión sobria de U03 resolvía el flujo
(un clic menos al pozo), pero se veía como una tarjeta centrada con mucho vacío: no mostraba qué hace la app ni con
qué datos. El pedido fue una portada de nivel producto, sin perder lo profesional.

## Decisión

### 1. El fondo es un dato, no una decoración

Detrás de todo hay un paisaje de crestas en perspectiva: el GR del pozo partido en 56 tramos de profundidad (atrás lo
somero, adelante lo profundo); la altura de cada cresta es el GR de ese tramo. El color sigue el gradiente térmico de la
marca (frío arriba, caliente en profundidad). Sin pozo cargado se usa el GR del pozo del TP, incrustado en el bundle
(8 KB, un byte por muestra; un test compara contra `datos/pozo_tp_perfiles.csv`). Con un pozo cargado se usa su GR
medido. El pie lo rotula («Paisaje: rayos gamma del pozo del TP, 7.633–8.519 m») y al pasar el puntero se resalta una
cresta con su tramo y su GR medio.

Por qué: un fondo de gradientes genéricos no dice nada del producto; el perfil real sí. Es una visualización, no un
cálculo: no pasa por el motor ni por el proyecto.

### 2. Costo cero en reposo

El lienzo es 2D y se anima solo durante la entrada (1,8 s, de lo profundo a lo somero). Después dibuja un cuadro por
cambio (tamaño, tema, cresta señalada). Con movimiento reducido o la pestaña oculta se dibuja quieto de una vez. Así
siguen valiendo las mediciones de `scripts/qa/inicio.cjs` (cuadros por segundo tras arrastrar, pestaña oculta,
movimiento reducido) y la única vista WebGL sigue siendo la sarta. La luz ambiente respira con CSS (solo `transform` y
opacidad) y se apaga con movimiento reducido.

### 3. Composición

- Titular en dos líneas, una sola palabra con el gradiente de la marca. Bajada de menos de 20 palabras. Una acción
  principal en pastilla.
- El horizonte del paisaje se coloca debajo del bloque de texto: la acción principal siempre queda sobre fondo limpio.
- Accesos secundarios en un panel de vidrio (desenfoque 24 px, borde fino, luz en el canto superior) con ícono, título
  y una línea de qué hace. La sarta 3D flota sola, con foco de luz y sombra de contacto; sus chips van en otro panel.
- Escala de 4 tamaños (titular, 20, 16, 12 px), grilla de 8 px, Inter de la marca (incrustada).
- Vidrio sólido con `prefers-reduced-transparency`, borde marcado con `prefers-contrast: more`.

### 4. Lo que no cambia

Las acciones, sus textos, sus `data-testid`, la escena 3D (`ShowcaseRenderer`), la entrada animada al pozo, Escape,
el bloqueo de Ctrl+Z y la regla de `.home__secondary` en dos columnas.

## Consecuencias

- La ficha de la herramienta pasa abajo a la derecha de la sarta, junto a los chips que la abren (antes tapaba la
  zona donde se arrastra para girar).
- `scripts/qa/inicio.cjs` descarta el aviso de pantalla chica antes de volver a Inicio a 390 px (ese caso fallaba
  desde que existe el aviso).
- Se definen `--home-steel*` del esquema 2D sin WebGL, que nunca estaban definidas (las piezas salían negras).
