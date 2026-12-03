# Revisión de UI posterior al plan «Instrumento»

Capturas del 3 de diciembre de 2026 con el pozo del TP, en el HTML autocontenido. Cada par muestra el mismo estado antes y después del PR de revisión ([masterplan, sección 9](../../masterplan-ui-instrumento.md)).

| Pantalla | Antes | Después |
|---|---|---|
| Inicio (1920) | `inicio-antes.webp` | `inicio-despues.webp` · oscuro: `inicio-oscuro.webp` |
| Interpretar recién cargado (1920) | `interpretar-antes.webp` | `interpretar-despues.webp` |
| Analizar (1920) | `analizar-antes.webp` | `analizar-despues.webp` |
| Cabina de defensa (1920) | `cabina-antes.webp` | `cabina-despues.webp` · sin indicadores: `cabina-sin-indicadores.webp` |
| Cabina de defensa (1366, columna de zonas) | — | `cabina-1366-despues.webp` · oscuro (1920): `cabina-oscuro.webp` |
| Encabezados de pista (1366, dos renglones por curva) | — | `encabezados-1366.webp` |
| Defender con el visor angosto (1366) | — | `defender-1366.webp` |
| Barra superior en notebook (1366) | `barra-1366-antes.webp` | `barra-1366-despues.webp` |

Recorrido en Chromium por `file://` y sin red: cero errores de consola. Auditoría axe (WCAG 2 A/AA) de inicio, visor y los ocho paneles laterales, en claro y oscuro: sin violaciones. Sin desbordamiento horizontal a 1280, 1366, 1536 y 1920 px.
