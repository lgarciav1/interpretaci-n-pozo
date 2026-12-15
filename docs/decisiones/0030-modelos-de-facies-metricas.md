# 0030 — Métricas de entrenamiento y validación (generado por tools/ml/train.mjs)

Salida cruda del script de entrenamiento, con la configuración por defecto (48 árboles, muestra de 120 000 filas por
árbol, profundidad 16, hoja mínima 60, 64 bins, 6 clases por hoja más resto repartido, class-power 0,25, pesos de confianza 1/0,5/0,25,
semilla 20201) y **contexto en profundidad `m3`** (media en ±0,5, ±2 y ±8 m, desvío en ±2 m y gradiente en 2 m de cada
característica base: 30 columnas en noPe y 36 en withPe; ver la sección «Contexto en profundidad» de
`0030-modelos-de-facies.md`). La validación usa exactamente la configuración del modelo final y la misma matriz
(contexto calculado por pozo). Tres comandos (ver `src/ml/README.md`): `--final --eval-csv hidden_test.csv`, y
`--cv random,blocks,lowo` una vez por variante. La interpretación está en `0030-modelos-de-facies.md`. Las métricas del
modelo anterior (sin contexto, `--context none`) están resumidas en la tabla antes/después de ese documento.

## A. Modelos finales y evaluación externa

### Modelos finales (árboles 48, muestra/árbol 120000, profundidad 16, hoja mínima 60, bins 64, semilla 20201, contexto m3)

- **withPe** (GR, RHOB, NPHI, PEF, DTC, LOG_RDEP; contexto m3, 36 columnas): entrenamiento 16 s; binario 1143 KB; texto embebido (zlib+base64) 662 KB; 115928 nodos, 57988 hojas; inferencia de 5810 muestras 106 ms.
  Importancia MDI por curva (base + contexto): GR 0.316, RHOB 0.149, NPHI 0.157, PEF 0.083, DTC 0.159, LOG_RDEP 0.136.
  Importancia por permutación por curva (base + contexto juntos) en 14 pozos retenidos (41780 muestras; métrica f1Macro, línea base 0.298; positivo = la curva ayuda; caída de F1 macro): GR 0.076 ± 0.003, RHOB 0.077 ± 0.004, NPHI 0.045 ± 0.003, PEF 0.003 ± 0.001, DTC 0.011 ± 0.004, LOG_RDEP 0.025 ± 0.008.
  Importancia por permutación por curva (base + contexto juntos) en 14 pozos retenidos (41780 muestras; métrica penalty, línea base 0.895; positivo = la curva ayuda; caída = aumento de la penalización): GR 0.285 ± 0.002, RHOB 0.101 ± 0.002, NPHI 0.178 ± 0.002, PEF 0.003 ± 0.002, DTC -0.006 ± 0.003, LOG_RDEP -0.015 ± 0.001.
- **noPe** (GR, RHOB, NPHI, DTC, LOG_RDEP; contexto m3, 30 columnas): entrenamiento 15 s; binario 1142 KB; texto embebido (zlib+base64) 661 KB; 115962 nodos, 58005 hojas; inferencia de 5810 muestras 70 ms.
  Importancia MDI por curva (base + contexto): GR 0.335, RHOB 0.168, NPHI 0.180, DTC 0.169, LOG_RDEP 0.149.
  Importancia por permutación por curva (base + contexto juntos) en 14 pozos retenidos (41780 muestras; métrica f1Macro, línea base 0.294; positivo = la curva ayuda; caída de F1 macro): GR 0.073 ± 0.003, RHOB 0.080 ± 0.004, NPHI 0.049 ± 0.003, DTC 0.012 ± 0.003, LOG_RDEP 0.040 ± 0.008.
  Importancia por permutación por curva (base + contexto juntos) en 14 pozos retenidos (41780 muestras; métrica penalty, línea base 0.879; positivo = la curva ayuda; caída = aumento de la penalización): GR 0.303 ± 0.003, RHOB 0.102 ± 0.003, NPHI 0.178 ± 0.002, DTC 0.016 ± 0.001, LOG_RDEP 0.012 ± 0.002.

### Evaluación externa: test oculto de FORCE 2020 (122397 muestras, 10 pozos que no están en train.csv)

| Variante | Exactitud | F1 macro | Penalización FORCE (puntuación = −penalización) | Exactitud (confianza 1) | Penalización (confianza 1) |
|---|---|---|---|---|---|
| withPe | 0.765 | 0.487 | 0.607 | 0.813 | 0.489 |
| noPe | 0.755 | 0.456 | 0.638 | 0.795 | 0.541 |

## B. Validación cruzada, variante sin PE

### Validación cruzada (árboles 48, muestra/árbol 120000, profundidad 16, hoja mínima 60, class-power 0.25)
Bloques de 200 m, buffer 30 m, 5 folds; leave-one-well-out con 1 pozo(s) por fold.

#### random · noPe (5 folds, 71 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.797 | 0.797 ± 0.001 | 0.824 |
| F1 macro | 0.584 | 0.584 ± 0.003 | 0.605 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.536 | 0.536 ± 0.003 | 0.464 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.747 | 0.766 | 0.756 |
| Arenisca/Lutita | 150455 | 0.595 | 0.391 | 0.471 |
| Lutita | 720803 | 0.839 | 0.941 | 0.887 |
| Marga | 33329 | 0.634 | 0.418 | 0.504 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.728 | 0.612 | 0.665 |
| Creta | 10513 | 0.891 | 0.591 | 0.711 |
| Halita | 8213 | 0.964 | 0.994 | 0.979 |
| Anhidrita | 1085 | 0.709 | 0.835 | 0.767 |
| Toba | 15245 | 0.944 | 0.060 | 0.113 |
| Carbón | 3820 | 0.732 | 0.547 | 0.626 |
| Basamento | 103 | 0.480 | 0.592 | 0.530 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 129335  12192  23750    425      0   2814      7     61    163      0    139     51
  19772  58767  69941    925      0    937      0      0      5     11     91      6
  12841  21513 678108   4616      0   2947     45    196     12      3    517      5
   2081   2509  11832  13929      0   2812    163      0      0      2      1      0
    379     90    988     43      0    141      0      0     46      0      0      1
   5179   2202  11771   1969      0  34479    549      0    119     38     14      0
    753     20    290     14      0   3220   6216      0      0      0      0      0
     19      0      1      0      0      0      0   8165     25      0      3      0
     94      5     15      0      0     18      0     44    906      0      0      3
   1929   1475  10866     48      0     10      0      0      0    917      0      0
    648     46   1026      5      0      3      0      4      0      0   2088      0
     20      5     14      0      0      1      0      0      2      0      0     61
```

#### blocks · noPe (5 folds, 80 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.747 | 0.747 ± 0.015 | 0.775 |
| F1 macro | 0.433 | 0.445 ± 0.043 | 0.441 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.667 | 0.667 ± 0.048 | 0.594 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.672 | 0.720 | 0.695 |
| Arenisca/Lutita | 150455 | 0.445 | 0.259 | 0.328 |
| Lutita | 720803 | 0.809 | 0.921 | 0.862 |
| Marga | 33329 | 0.413 | 0.243 | 0.306 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.661 | 0.518 | 0.581 |
| Creta | 10513 | 0.429 | 0.240 | 0.308 |
| Halita | 8213 | 0.967 | 0.991 | 0.979 |
| Anhidrita | 1085 | 0.698 | 0.515 | 0.593 |
| Toba | 15245 | 0.789 | 0.005 | 0.010 |
| Carbón | 3820 | 0.664 | 0.442 | 0.531 |
| Basamento | 103 | 0.000 | 0.000 | 0.000 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 121640  11618  31309    688      0   3019    362     60    131      0     92     18
  24169  39017  83382   2708      0   1040     39      0      0      7     93      0
  17441  30430 663845   5746      0   2478     40    163      3      0    653      4
   3070   2588  15809   8109      0   3691     62      0      0      0      0      0
    361    106    962     31      0    194      1      0     29      0      4      0
   7969   2014  12120   2334      0  29187   2640      0     32     13     11      0
   2783    181    602      3      0   4422   2522      0      0      0      0      0
     52      0      1      0      0      0      4   8139     17      0      0      0
    159      4     15      5      0     84    199     59    559      0      0      1
   2494   1665  10998      1      0     12      0      0      0     75      0      0
    855     54   1209      9      0      3      3      0      0      0   1687      0
     34     24     15      0      0      0      0      0     30      0      0      0
```

#### lowo · noPe (98 folds, 1668 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.695 | 0.697 ± 0.144 | 0.725 |
| F1 macro | 0.354 | 0.377 ± 0.104 | 0.394 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.813 | 0.799 ± 0.386 | 0.727 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.604 | 0.706 | 0.651 |
| Arenisca/Lutita | 150455 | 0.244 | 0.137 | 0.175 |
| Lutita | 720803 | 0.784 | 0.876 | 0.827 |
| Marga | 33329 | 0.270 | 0.178 | 0.215 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.579 | 0.516 | 0.546 |
| Creta | 10513 | 0.225 | 0.087 | 0.126 |
| Halita | 8213 | 0.976 | 0.430 | 0.597 |
| Anhidrita | 1085 | 0.719 | 0.480 | 0.576 |
| Toba | 15245 | 0.848 | 0.004 | 0.009 |
| Carbón | 3820 | 0.635 | 0.451 | 0.527 |
| Basamento | 103 | 0.000 | 0.000 | 0.000 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 119217   9984  34276    724      0   3558    836     41    142      0    148     11
  26944  20560  97685   4125      0   1032      0      0      2      6    101      0
  30573  47204 631406   8590      0   2250     65      1      1      0    713      0
   3280   2592  17765   5934      0   3676     80      0      0      0      2      0
    454     79    959     42      0    122      0      0     29      0      3      0
   9289   1867  11380   2523      0  29089   2116      2     28      6     20      0
   2960    212    594      4      0   5824    919      0      0      0      0      0
    284      0      0      0      0   4350     46   3528      2      0      3      0
    146      5     15      5      0    332     17     44    521      0      0      0
   3227   1526  10416      0      0      9      0      0      0     67      0      0
    874     44   1169      4      0      6      0      0      0      0   1723      0
     64     24     14      0      0      1      0      0      0      0      0      0
```

## C. Validación cruzada, variante con PE

### Validación cruzada (árboles 48, muestra/árbol 120000, profundidad 16, hoja mínima 60, class-power 0.25)
Bloques de 200 m, buffer 30 m, 5 folds; leave-one-well-out con 1 pozo(s) por fold.

#### random · withPe (5 folds, 76 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.806 | 0.806 ± 0.001 | 0.833 |
| F1 macro | 0.596 | 0.597 ± 0.004 | 0.627 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.513 | 0.513 ± 0.003 | 0.440 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.754 | 0.780 | 0.767 |
| Arenisca/Lutita | 150455 | 0.627 | 0.414 | 0.499 |
| Lutita | 720803 | 0.844 | 0.945 | 0.891 |
| Marga | 33329 | 0.665 | 0.446 | 0.534 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.754 | 0.620 | 0.680 |
| Creta | 10513 | 0.904 | 0.677 | 0.774 |
| Halita | 8213 | 0.967 | 0.994 | 0.980 |
| Anhidrita | 1085 | 0.765 | 0.797 | 0.781 |
| Toba | 15245 | 0.971 | 0.035 | 0.067 |
| Carbón | 3820 | 0.749 | 0.526 | 0.618 |
| Basamento | 103 | 0.545 | 0.583 | 0.563 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 131759  11666  22440    313      0   2360     44     53    159      0    116     27
  19170  62331  67525    657      0    671      0      0      2      0     93      6
  12280  19311 680846   4620      0   3038     43    183     13      4    457      8
   1965   2522  10984  14870      0   2780    207      0      0      1      0      0
    398     81   1001     38      0    102     14      0     49      0      0      5
   5113   2172  11812   1847      0  34901    451      0      6     11      7      0
    683     11    308     15      0   2381   7115      0      0      0      0      0
     20      0      2      0      0      0      0   8160     30      0      1      0
     88      6     17      0      0     69      0     36    865      0      0      4
   2507   1219  10971      8      0      8      0      0      0    532      0      0
    666     50   1081      5      0      3      0      5      0      0   2010      0
     17      6     14      0      0      0      0      0      6      0      0     60
```

#### blocks · withPe (5 folds, 90 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.756 | 0.756 ± 0.014 | 0.784 |
| F1 macro | 0.449 | 0.464 ± 0.035 | 0.460 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.648 | 0.648 ± 0.043 | 0.573 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.679 | 0.724 | 0.701 |
| Arenisca/Lutita | 150455 | 0.472 | 0.280 | 0.351 |
| Lutita | 720803 | 0.811 | 0.926 | 0.865 |
| Marga | 33329 | 0.462 | 0.245 | 0.320 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.715 | 0.543 | 0.617 |
| Creta | 10513 | 0.583 | 0.330 | 0.422 |
| Halita | 8213 | 0.974 | 0.990 | 0.982 |
| Anhidrita | 1085 | 0.731 | 0.510 | 0.600 |
| Toba | 15245 | 0.906 | 0.004 | 0.008 |
| Carbón | 3820 | 0.676 | 0.426 | 0.523 |
| Basamento | 103 | 0.000 | 0.000 | 0.000 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 122360  11373  31384    650      0   2504    476      5     94      1     73     17
  23098  42127  81857   2345      0    848     85      0      0      0     95      0
  16144  29503 667766   4304      0   2300     23    155      5      0    599      4
   2920   2979  15711   8171      0   3384    164      0      0      0      0      0
    421     76   1010     18      0    112     10      0     40      0      1      0
   7783   1981  12312   2167      0  30572   1471      0     19      5     10      0
   3409    112    547      6      0   2969   3470      0      0      0      0      0
     51      0     13      0      0      0      4   8127     16      0      2      0
    150     11     15      5      0     46    245     58    553      0      0      2
   2930   1083  11160      7      0      7      0      0      0     58      0      0
    867     66   1252      8      0      0      0      0      0      0   1627      0
     34     24     15      0      0      0      0      0     30      0      0      0
```

#### lowo · withPe (98 folds, 1766 s)

| Métrica | Todas las muestras (agrupado) | Media de folds ± desvío | Solo confianza 1 |
|---|---|---|---|
| Exactitud | 0.694 | 0.697 ± 0.142 | 0.724 |
| F1 macro | 0.364 | 0.368 ± 0.106 | 0.412 |
| Penalización FORCE (menor es mejor; puntuación = −penalización) | 0.820 | 0.805 ± 0.396 | 0.736 |

| Clase | Soporte | Precisión | Recall | F1 |
|---|---|---|---|---|
| Arenisca | 168937 | 0.593 | 0.703 | 0.643 |
| Arenisca/Lutita | 150455 | 0.235 | 0.131 | 0.168 |
| Lutita | 720803 | 0.781 | 0.875 | 0.825 |
| Marga | 33329 | 0.248 | 0.156 | 0.191 |
| Dolomía | 1688 | 0.000 | 0.000 | 0.000 |
| Caliza | 56320 | 0.630 | 0.533 | 0.577 |
| Creta | 10513 | 0.477 | 0.184 | 0.266 |
| Halita | 8213 | 0.979 | 0.464 | 0.630 |
| Anhidrita | 1085 | 0.703 | 0.456 | 0.553 |
| Toba | 15245 | 0.897 | 0.002 | 0.005 |
| Carbón | 3820 | 0.647 | 0.422 | 0.511 |
| Basamento | 103 | 0.000 | 0.000 | 0.000 |

Matriz de confusión (filas = verdad, columnas = predicción; orden de clases como arriba):

```
 118691  10711  35191    752      0   2678    585     27    148      0    153      1
  26846  19656  98899   4313      0    625     21      0      0      0     94      1
  32386  46305 630455   8465      0   2464     89      5     12      0    622      0
   3438   3332  17565   5196      0   3648    150      0      0      0      0      0
    534     84    910     31      0     97      4      0     27      0      1      0
   9048   2002  11801   2204      0  30001   1231      1     18      4      9      1
   3947    244    581     14      0   3793   1934      0      0      0      0      0
    436      0      0      0      0   3936     24   3813      4      0      0      0
    162     14     16      5      0    331     13     49    495      0      0      0
   3547   1330  10322      2      0      9      0      0      0     35      0      0
    915     61   1224      5      0      3      0      0      0      0   1612      0
     57     30     16      0      0      0      0      0      0      0      0      0
```
