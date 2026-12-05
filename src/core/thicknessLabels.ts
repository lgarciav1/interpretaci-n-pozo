/**
 * Etiquetas de interfaz para los espesores anidados del sumario:
 * total → arena → permeable → útil (antes bruto / arena neta / reservorio neto / pay neto).
 * Los identificadores internos (`gross`, `netSand`, `netRes`, `netPay`, `NET_*`) no cambian.
 */
export const THICKNESS_LABEL = {
  gross: 'Espesor total',
  netSand: 'Espesor de Arena',
  netRes: 'Espesor permeable',
  netPay: 'Espesor útil',
} as const;

/** Encabezados cortos para tablas angostas del inspector. */
export const THICKNESS_SHORT = {
  gross: 'Total',
  netSand: 'Arena',
  netRes: 'Permeable',
  netPay: 'Útil',
} as const;

/** Relación neto/bruto referida a cada espesor. */
export const NTG_LABEL = {
  sand: 'N/G arena',
  res: 'N/G permeable',
  pay: 'N/G útil',
} as const;

/** Nombre corto de las banderas NET_* en filtros y leyendas. */
export const NET_FLAG_LABEL = {
  NET_SAND: 'Arena',
  NET_RES: 'Permeable',
  NET_PAY: 'Útil',
} as const;
