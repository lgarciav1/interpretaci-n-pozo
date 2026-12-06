/**
 * Vector de métricas de una zona, leído de la tabla `ZONE_SUMMARY` del motor (docs/decisiones/0104).
 *
 * El buscador trabaja con un `number[]`; este archivo fija qué columna del Sumario ocupa cada posición. Una celda
 * vacía (`null`, «sin dato») se lee como NaN.
 */
import { activeOutput, type OutputRecord } from '../engine/engine';
import type { ReadonlyTableValue, TableCell } from '../module';
import type { Zone } from '../well';

/** Columnas del Sumario en el orden del vector de métricas. */
export const METRIC_KEYS = ['netPay', 'swPay', 'phiPay', 'hphiShPay', 'netRes', 'netSand', 'gross'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** Posición de cada columna en el vector. */
export const METRIC_INDEX: Readonly<Record<MetricKey, number>> = Object.freeze(
  Object.fromEntries(METRIC_KEYS.map((k, i) => [k, i])) as Record<MetricKey, number>,
);

const cellNumber = (c: TableCell | undefined): number => (typeof c === 'number' && Number.isFinite(c) ? c : NaN);

/**
 * Fila del Sumario de una zona. La tabla nombra las filas por nombre de zona; si dos zonas comparten nombre se
 * desempata por el tope.
 */
export function summaryRowFor(table: ReadonlyTableValue, zone: Pick<Zone, 'name' | 'top'>): Readonly<Record<string, TableCell>> | null {
  const rows = table.rows.filter((r) => r.zone === zone.name);
  if (rows.length <= 1) return rows[0] ?? null;
  return rows.find((r) => typeof r.top === 'number' && Math.abs(r.top - zone.top) < 1e-6) ?? rows[0]!;
}

export function metricsFromRow(row: Readonly<Record<string, TableCell>>): number[] {
  return METRIC_KEYS.map((k) => cellNumber(row[k]));
}

/** Tabla del Sumario activa en un conjunto de salidas del motor (null si el Sumario no corrió). */
export function summaryTable(outputs: readonly OutputRecord[]): ReadonlyTableValue | null {
  const out = activeOutput(outputs, 'ZONE_SUMMARY');
  const v = out?.value as ReadonlyTableValue | undefined;
  return v && Array.isArray(v.rows) ? v : null;
}

/** Métricas de una zona a partir de las salidas del motor; null si no hay Sumario o la zona no tiene fila. */
export function zoneMetrics(outputs: readonly OutputRecord[], zone: Pick<Zone, 'name' | 'top'>): number[] | null {
  const table = summaryTable(outputs);
  const row = table ? summaryRowFor(table, zone) : null;
  return row ? metricsFromRow(row) : null;
}
