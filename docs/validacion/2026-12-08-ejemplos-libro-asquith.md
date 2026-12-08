# Validación con ejemplos impresos de Asquith y Krygowski (2004)

Fecha: 2026-12-08. Suite: `tests/petro-libro-asquith.test.ts`.

## Qué se cerró

Se añadieron golden tests que reproducen **números publicados** (no solo la fórmula evaluada a mano):

| Fuente | Qué valida en el motor |
|---|---|
| Case Study 5, Table 10.10 (Pictured Cliffs) | IGR→Vsh lineal, φ − Vsh·φsh, φ gas √((φd²+φn²)/2), Archie Swa (a=1), Simandoux Sw (forma 0,4/5 ⇒ a=0,8), BVW |
| Cap. 7, Fig. 7.4 Pickett | R₀(φ=0,10)=4,6 → Rw=0,046; Sw=(R₀/Rt)^(1/2) con R₀=0,80, Rt=40 |
| Cap. 7, Fig. 7.7 Hingle | ρb=2,485 → φ=0,10; R₀=4,1 → Rw=0,041 |
| Cap. 7, Fig. 7.8 (carta K-3) | φ=0,25, Swirr=0,40 → Timur ≈122 mD (carta ≈130 mD, ≤10 %); BVW=0,10 |
| Cap. 2, Fig. 2.2 | Arps Rmf/Rm a Tf; K=60+0,133·T; Rwe desde SSP con Rmfe reconstruido |
| Cap. 4 constantes | Wyllie Δtma=55,5 / Δtf=189 / Δt=100 → φ=1/3 |
| Volumétrico CS5 | 80 acre · 30 ft · φe=0,15 · Sh=0,40 (base en ft³ antes de Bg/Z/RF) |

## Límites (no se declaran validados)

- **Cartas gráficas** (corrección SP de lecho delgado Fig. 2.3, Rwe→Rw Fig. 2.5, lectura visual K-3): solo el tramo algebraico o tolerancia de carta.
- **Case Study 5 y Simandoux:** la tabla lista a=1, m=2, n=2 para Archie; la columna Sw coincide con la forma simplificada 0,4/5 del cap. 7 (a=0,8), no con Simandoux general a=1. El test documenta ambas.
- **Indonesia / Poupon–Leveaux:** Asquith no trae worked example numérico comparable; sigue la suite Python de `petro-saturacion.test.ts`.
- **Passey TOC:** los coeficientes de ec. (3) siguen sin página cotejada en el paper (`passey.ts`).
- **Torneo, Sw–altura del perfil, densidad en derrumbes, MGT sobre el TP:** sin verdad de campo en los datos del curso; siguen exploratorios / bloqueados.

## Cómo reproducir

```sh
npm test -- tests/petro-libro-asquith.test.ts
```

Referencia: Asquith, G. y Krygowski, D. (2004). *Basic Well Log Analysis*, 2.ª ed. AAPG Methods in Exploration 16.
