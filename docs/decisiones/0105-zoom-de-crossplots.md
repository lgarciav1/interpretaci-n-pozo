# 0105 — Zoom interactivo en crossplots e histograma

Fecha: 2026-12-08. Sigue a la 0014 (histograma y crossplot), la 0015 (parámetros sobre los gráficos), la 0021
(gráficos conectados) y al editor de rangos de ejes (F11). Código: `src/plots/xy/zoom.ts` (puro, con tests en
`tests/plots/xy-zoom.test.ts`), `src/plots/xy/useXYView.ts` y `src/plots/xy/XYPlot.tsx`.

## Problema

Los ejes del crossplot solo se cambiaban escribiendo límites. Para mirar un grupo de puntos (la esquina de gas del
densidad–neutrón, la recta de agua del Pickett) había que escribir cuatro números y después volver atrás. Las
herramientas modernas hacen zoom con la rueda, con un recuadro y panean arrastrando, sin perder las interacciones
existentes: cutoffs arrastrables, selección por rectángulo o lazo (con Mayús para sumar), manijas de la recta de agua
y del punto de matriz, tooltip, clic sobre un punto.

## Decisión

### 1. El zoom es una VISTA transitoria, no un límite guardado

La vista es una ventana dentro del eje base (el que arma el dueño: automático o con los límites escritos). No va al
proyecto ni a deshacer. El editor de rango la refleja: muestra lo que se ve, con estado «Zoom», y ofrece **Fijar**, que
guarda esa ventana como límites escritos (con su Ctrl+Z, como cualquier límite). Escribir un límite con zoom guarda el
par visible con el cambio y saca el zoom de ese eje.

Por qué: la rueda produce decenas de cambios por segundo; como límites guardados llenarían el historial de deshacer,
marcarían el proyecto como modificado, recalcularían las plantillas (sus líneas se arman sobre el eje base) y
moverían el rango que los demás gráficos y la figura del informe toman como «el» rango del crossplot. Mirar de cerca
es navegar, no interpretar. Lo que sí es una decisión (el rango con que se presenta el gráfico) pasa por «Fijar».

Alternativa descartada: guardar cada zoom como `xRange`/`yRange` agrupando los cambios en una entrada de deshacer.
Resuelve el historial pero no el recálculo de plantillas por cuadro ni el ruido en el proyecto.

### 2. Reglas de la vista

- Todo se calcula en el espacio t del eje (el valor en lineal, log10 en log): en log el zoom es multiplicativo y el
  paneo traslada décadas.
- La vista no sale del eje base: alejar se detiene en la vista completa y el paneo se apoya en los bordes. Así las
  líneas de las plantillas, calculadas sobre el eje base, siempre cubren la vista. Aumento máximo ×1000.
- Una vista igual al eje base es «sin zoom»: el botón «Ver todo» desaparece solo.
- Cada eje tiene una clave (pozo, curva, escala, límites escritos). Si cambia, ese eje vuelve a verse completo; si
  solo cambian los datos (un recálculo que mueve el rango automático), la ventana se acota al eje nuevo.
- La figura que se exporta es lo que se ve (con zoom, la ventana).

### 3. Gestos

| Gesto | Acción | Por qué no choca |
|---|---|---|
| Rueda sobre el área de dibujo | Zoom en X e Y centrado en el cursor (≈1,2× por muesca, como el visor) | Nada usaba la rueda. En los márgenes (rótulos) la rueda sigue desplazando el panel lateral: no queda atrapado |
| Mayús + rueda / Alt + rueda | Solo X / solo Y | Mayús es la convención de «horizontal» de los navegadores (se lee `deltaX` si el navegador lo convierte) |
| Ctrl/⌘ + arrastrar, o botón «Zoom con recuadro» | Recuadro de zoom (un solo uso); clic sin arrastre acerca ×2 en el punto | Arrastrar solo selecciona y Mayús + arrastrar suma: Ctrl no estaba usado. El recuadro tiene prioridad sobre cutoffs y manijas porque es explícito |
| Botón del medio, o Espacio + arrastrar | Paneo (solo con zoom) | Ninguna interacción usaba el botón del medio; Espacio solo se toma con el puntero encima y zoom (si no, conserva su uso: «clic» del punto enfocado) |
| Doble clic en un lugar vacío, «Ver todo», 0 o Esc | Vista completa | Doble clic solo si no hay punto, clase, cutoff ni manija bajo el puntero |
| + / − con el gráfico enfocado | Acercar / alejar al centro (×1,25, como el visor) | Sin uso previo en el gráfico |

Esc y el panel lateral: «Esc vuelve el gráfico al lateral» (`SidePanel.tsx`) solo actúa si nadie usó el Esc
(`defaultPrevented`). El Esc del gráfico ya era escalonado (cancelar arrastre → soltar el punto enfocado → limpiar la
selección); el zoom entra en esa escalera antes de la selección. Con zoom, el primer Esc vuelve a la vista completa y
el siguiente devuelve el gráfico al lateral. No es un choque: es la misma convención de la selección.

La barra de zoom (recuadro, alejar, acercar, «Ver todo») va arriba a la derecha del área de dibujo, aparece al pasar
el puntero o con el foco adentro y queda fija mientras hay zoom.

### 4. Rendimiento

El zoom no toca los datos: cambia el mapeo dato ↔ px y se redibujan las mismas capas. La rueda junta sus eventos en
un cuadro (`requestAnimationFrame`): a lo sumo un redibujo por cuadro aunque el ratón mande más eventos. La nube densa
descarta antes de armar el trazado los puntos que caen fuera del área (con zoom, la mayoría), así que acercar no
encarece el dibujo. Las plantillas no se recalculan (dependen del eje base).

### 5. Consecuencias en lo existente

- Cutoffs fuera de la vista: no se dibuja su manija ni su rótulo pegado al borde (también sin zoom, si el cutoff cae
  fuera del eje). El redondeo al arrastrar y el paso con flechas siguen a la vista: con zoom, el cutoff se ubica más
  fino.
- Manijas (recta de agua, punto de matriz) fuera de la vista: se siguen mostrando en el borde, y al arrastrarlas se
  acotan al eje COMPLETO, no a la vista (`movePointPx` con `bounds`): agarrar la recta de agua con zoom no la hace
  saltar al borde visible.
- Puntos fuera de la vista: no responden al puntero ni dibujan su anillo o tooltip en los márgenes.
- El imán del punto de matriz usa la escala que se ve.

### 6. Histograma

El mismo componente con `zoom="x"`: rueda, recuadro (solo en X), paneo, teclado y doble clic fuera de las clases. La
vista es interna al gráfico (el histograma no tiene editor de rango) y se descarta al cambiar curva o escala. El doble
clic sobre una clase no hace zoom (el clic marca la clase).

## Pendiente

- Gestos táctiles (pellizco) en el crossplot: hoy solo el visor los tiene.
- Los demás gráficos x–y (módulos con `XYPlot`) no tienen zoom: se activa pasando `zoom`, sin tocar el núcleo.
