/**
 * Nombres legibles en español para puertos y roles del motor, para evitar identificadores internos (como `ZONE_SUMMARY`
 * o `FLOW_UNITS`) en la interfaz principal. Los ids técnicos siguen visibles solo en Origen y tooltips.
 */

export const PORT_LABELS: Readonly<Record<string, string>> = {
  CALI: 'caliper',
  BS: 'diámetro de trépano',
  TEMP: 'temperatura',
  GR: 'rayos gamma',
  SP: 'potencial espontáneo',
  PEF: 'factor fotoeléctrico',
  RHOB: 'densidad volumétrica',
  DRHO: 'corrección de densidad',
  NPHI: 'porosidad neutrónica',
  DT: 'sónico compresional',
  DTS: 'sónico de corte',
  RT: 'resistividad profunda',
  RM: 'resistividad media',
  RS: 'resistividad somera',
  RXO: 'resistividad de zona lavada',
  CGR: 'GR sin uranio',
  IGR: 'índice de rayos gamma',
  VSH: 'volumen de arcilla',
  PHID: 'porosidad por densidad',
  PHIN: 'porosidad neutrónica corregida',
  PHIS: 'porosidad sónica',
  PHIT: 'porosidad total',
  PHIE: 'porosidad efectiva',
  RW: 'Rw',
  RWA: 'Rwa',
  R0: 'resistividad mojada (R0)',
  SW: 'saturación de agua',
  SXO: 'saturación de zona lavada',
  BVW: 'volumen de agua',
  SH: 'saturación de hidrocarburos',
  PERM: 'permeabilidad',
  DI: 'diámetro de invasión',
  INV_MISFIT: 'desajuste de invasión',
  RHOMAA: 'densidad de matriz aparente',
  FZI: 'indicador de zona de flujo',
  R35: 'radio de garganta R35',
  ROCK_TYPE: 'tipo de roca',
  FLOW_UNITS: 'unidades de flujo',
  SHALE_FLAG: 'bandera de arcilla',
  CLEAN_FRACTION: 'fracción limpia',
  IGR_BY_ZONE: 'IGR por zona',
  NET_RES: 'espesor permeable',
  NET_PAY: 'espesor útil',
  PAY_INTERVALS: 'capas de pay',
  ZONE_SUMMARY: 'sumario por zona',
  OOIP: 'petróleo in situ',
  OGIP: 'gas in situ',
};

/** Pasa la inicial a minúscula en rótulos de frase, sin alterar siglas o símbolos como Rw, FZI o OOIP. */
export function lowerInitial(label: string): string {
  return /^[A-ZÁÉÍÓÚÜÑ][a-záéíóúüñ]/.test(label) ? label.charAt(0).toLocaleLowerCase('es') + label.slice(1) : label;
}

/** Nombre legible para mostrar en barra de flujo y listas de métodos (nunca `UPPER_CASE_CON_GUION`). */
export function readablePortName(port: string, extraLabels?: Readonly<Record<string, string>>): string {
  const custom = extraLabels?.[port];
  if (custom) return custom;
  const known = PORT_LABELS[port];
  if (known) return known;
  if (/^[A-Z0-9]+_[A-Z0-9_]+$/.test(port)) return port.toLowerCase().replace(/_/g, ' ');
  return port;
}
