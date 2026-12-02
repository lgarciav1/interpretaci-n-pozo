# 0100 — Dirección visual «Instrumento» y tokens de interfaz

## Contexto

La auditoría de interfaz (`docs/masterplan-ui-instrumento.md`) identificó que el visor multipista y los módulos de cálculo ya tienen rigor de industria, pero el armazón transmite un tono «aniñado» por el acento violeta y el uso indiscriminado de `--radius-full` en chips, filtros, botones y etiquetas (`92` usos mezclados entre píldoras y círculos reales). Además, como la aplicación se distribuye en un único `dist/index.html` sin acceso a internet, todo ajuste visual y tipográfico debe resolverse en los tokens sin cargar recursos externos.

## Decisión

**Dirección visual «Instrumento».** Se adopta una estética densa y nítida enfocada en que los datos manden y el cromo enmarque sin competir:

- Un solo acento cian filoso reemplaza al violeta en ambos temas, manteniendo intactos los colores semánticos (`ok`, `warn`, `error`, `info`), la marca (`--brand-*`) y toda la paleta del perfil en canvas (curvas, escala logarítmica, rellenos, zonas, grilla y fondo de pista).
- Se actualizan también los tokens de interacción que compartían el violeta del acento: `viewer.cursor`, `viewer.selection` y `scene.outline`.
- Tipografía sin fuentes web externas: se mantiene la pila nativa del sistema y el stack monoespaciado `--font-mono`, aplicando este último a los rótulos de sección en mayúsculas pequeñas (`.ui-overline`, `.ui-section__heading`/`.ui-section__toggle`, `.ui-cmd__group` y `.ui-menu__label`).

**Valores de tokens (`src/ui/tokens.ts`).**

| Token | Claro | Oscuro |
|---|---|---|
| `accent` | `#0a7f8b` | `#22c9cf` |
| `accentHover` | `#087884` | `#3ad6db` |
| `accentActive` | `#086e79` | `#1eb5bb` |
| `accentSoft` | `#e1f4f5` | `rgba(34, 201, 207, 0.14)` |
| `accentSoftHover` | `#cfeced` | `rgba(34, 201, 207, 0.22)` |
| `accentBorder` | `#95d6da` | `rgba(52, 214, 219, 0.42)` |
| `accentText` | `#087884` | `#5fe2e6` |
| `textOnAccent` | `#ffffff` | `#06292b` |
| `focus` | `#0a8390` | `#3ad6db` |
| `selection` | `rgba(10, 127, 139, 0.16)` | `rgba(34, 201, 207, 0.28)` |
| `borderStrong` | `#c9ced5` | `#3c434c` |
| `viewer.cursor` | `#0a7f8b` | `#3ad6db` |
| `viewer.selection` | `rgba(10, 127, 139, 0.12)` | `rgba(34, 201, 207, 0.18)` |
| `scene.outline` | `#0a7f8b` | `#3ad6db` |

**Contrastes WCAG 2.1 medidos (`src/ui/color.ts`).** En modo oscuro `#22c9cf` tiene luminancia alta y el texto blanco da `2,03:1` (no cumple AA), por lo que `textOnAccent` pasa a `#06292b`:

- Claro: `#ffffff` sobre `accent #0a7f8b` = `4,75:1`; sobre `accentHover #087884` = `5,21:1`; sobre `accentActive #086e79` = `5,97:1`; `accentText #087884` sobre `surface #ffffff` = `5,21:1` y sobre `bg #f3f4f6` = `4,74:1`; `focus #0a8390` sobre `surface #ffffff` = `4,51:1`.
- Oscuro: `#06292b` sobre `accent #22c9cf` = `7,59:1`; sobre `accentHover #3ad6db` = `8,69:1`; sobre `accentActive #1eb5bb` = `6,16:1`; `accentText #5fe2e6` sobre `surface #131518` = `11,76:1` y sobre `bg #0b0c0f` = `12,67:1`; `focus #3ad6db` sobre `surface #131518` = `10,30:1`.
- Ajustes derivados de `textOnAccent` oscuro: la marca de verificación del selector de color (`.ui-color__check`) queda en `#ffffff` porque se dibuja sobre muestras arbitrarias (a menudo oscuras); el indicador de carga del botón primario (`.ui-btn--primary .ui-spinner`) y el deslizador activo del interruptor (`.ui-switch__input:checked + .ui-switch__track .ui-switch__thumb`) toman `var(--color-text-on-accent)`.

**Escala de radios y criterio píldora vs. círculo.**

- `BASE_TOKENS.radius` pasa de `{ xs: 4, sm: 6, md: 8, lg: 12, xl: 16, full: 999 }` a `{ xs: 3, sm: 4, md: 6, lg: 8, xl: 10, pill: 6, full: 999 }`.
- `--radius-pill` (`6px`) se aplica a chips, badges, etiquetas, contadores rectangulares, botones redondeados y barras HUD (`38` usos en CSS).
- `--radius-full` (`999px`) se reserva exclusivamente para círculos reales (`width === height`, puntos de estado, muestras circulares, tiradores), pistas delgadas de `2–6 px` y el carril del interruptor (`ui-switch__track`).

## Alternativas

- Mantener `#ffffff` como `textOnAccent` en modo oscuro con un cian más oscuro para cumplir `4,5:1`: reduciría la nitidez del acento sobre superficies `#131518` y se apartaría de la referencia aprobada. Elegir `#06292b` conserva el cian vivo y supera `6:1` en todos los estados.
- Reducir `--radius-full` directamente o dejarlo en píldoras: deformaría o volvería cuadrados a los puntos de estado, muestras y tiradores circulares; separar `--radius-pill` permite controlar ambas geometrías por separado.
- Cargar una fuente web externa (p. ej. Inter o JetBrains Mono): incumple el requisito de HTML único sin internet y aumenta el tamaño del bundle sin mejora funcional.
