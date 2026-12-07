/**
 * Márgenes por zona de la sesión (docs/decisiones/0104): lo publica el panel «¿Qué tendría que pasar?» al terminar un
 * análisis y lo lee la Cabina de defensa para el chip «Margen 1,4 σ». En memoria, sin persistencia: un análisis vale
 * para la interpretación con la que se hizo (`context`), y la Cabina lo marca desactualizado si cambió.
 *
 * Vive en la app (no en el módulo) para que la Cabina no dependa de un módulo concreto: el módulo escribe acá y
 * registra el panel que abre el chip (`panelId`).
 */
import { create } from 'zustand';
import type { EngineContext } from '../../core/engine/context';
import type { RobustnessClass } from '../../core/robustness/types';

export interface ZoneMargin {
  wellId: string;
  zoneId: string;
  /**
   * Margen de la conclusión más frágil, en σ (`Infinity`: ninguna se da vuelta dentro del radio máximo). NaN si alguna
   * conclusión quedó sin dato confiable: entonces no se afirma ningún margen.
   */
  radius: number;
  /** null: sin dato confiable. */
  robustness: RobustnessClass | null;
  /** El radio es una cota superior (se agotó el presupuesto de evaluaciones): «≤ x σ». */
  upperBound: boolean;
  /** Condición del análisis si se dejaron parámetros fijos («con cortes fijos», «con 3 parámetros fijos»); null: todos. */
  condition: string | null;
  /** Contexto del motor con el que se calculó (para marcarlo desactualizado). */
  context: EngineContext | null;
  /** Panel del dock que muestra el análisis. */
  panelId: string;
}

interface ZoneMarginsStore {
  byKey: Readonly<Record<string, ZoneMargin>>;
  /** Pedido de abrir el panel en una zona (lo consume el panel). `seq` distingue pedidos repetidos. */
  focus: { wellId: string; zoneId: string; seq: number } | null;
}

export const zoneMarginKey = (wellId: string, zoneId: string): string => `${wellId}\u0000${zoneId}`;

export const useZoneMargins = create<ZoneMarginsStore>()(() => ({ byKey: {}, focus: null }));

const sigma1 = (v: number): string => v.toFixed(1).replace('.', ',');

/** Texto del chip: «Margen 1,4 σ», «Margen ≤ 1,8 σ», «Margen > 4 σ» o «Margen sin dato»; «*» si es condicional. */
export function zoneMarginText(m: Pick<ZoneMargin, 'radius' | 'robustness' | 'upperBound' | 'condition'>): string {
  const mark = m.condition ? '*' : '';
  if (Number.isNaN(m.radius) || (!m.robustness && !m.upperBound)) return `Margen sin dato${mark}`;
  if (m.radius === Infinity) return `Margen > 4 σ${mark}`;
  return `Margen ${m.upperBound ? '≤ ' : ''}${sigma1(m.radius)} σ${mark}`;
}

/** Tooltip del chip, con la clase, la condición y si está desactualizado. */
export function zoneMarginTitle(m: Pick<ZoneMargin, 'radius' | 'robustness' | 'upperBound' | 'condition'>, zoneName: string, stale: boolean): string {
  const cls = m.robustness === 'fragile' ? 'frágil' : m.robustness === 'moderate' ? 'moderada' : m.robustness === 'robust' ? 'robusta' : null;
  const known = !Number.isNaN(m.radius) && (cls !== null || m.upperBound);
  const head = known
    ? `Conclusión más frágil de la zona ${zoneName}: ${zoneMarginText({ ...m, condition: null }).replace('Margen ', '')}${cls ? ` (${cls})` : ''}${m.upperBound ? ', cota superior: se agotó la búsqueda' : ''}`
    : `Zona ${zoneName}: alguna conclusión quedó sin dato confiable`;
  return `${head}${m.condition ? ` · * análisis ${m.condition}` : ''}${stale ? ' · desactualizado' : ''}. Abrir «¿Qué tendría que pasar?»`;
}

export function publishZoneMargin(margin: ZoneMargin): void {
  const key = zoneMarginKey(margin.wellId, margin.zoneId);
  useZoneMargins.setState((s) => ({ byKey: { ...s.byKey, [key]: margin } }));
}

export function clearZoneMargin(wellId: string, zoneId: string): void {
  const key = zoneMarginKey(wellId, zoneId);
  useZoneMargins.setState((s) => {
    if (!(key in s.byKey)) return s;
    const next = { ...s.byKey };
    delete next[key];
    return { byKey: next };
  });
}

/** Pide abrir el análisis de una zona (el panel lo toma al montarse o en vivo). */
export function requestZoneMarginFocus(wellId: string, zoneId: string): void {
  useZoneMargins.setState((s) => ({ focus: { wellId, zoneId, seq: (s.focus?.seq ?? 0) + 1 } }));
}
