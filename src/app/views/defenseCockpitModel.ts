/**
 * Lógica pura de la cabina de defensa (I05): KPIs por zona sobre las bandas del visor a partir de `ZONE_SUMMARY` /
 * `VOLUMETRICS`, geometría vertical alineada al rango visible y pregunta activa del Asistente para la zona en foco.
 */
import { extractSummary, type SummaryRun } from '../../core/state/snapshotCompare';
import type { Zone } from '../../core/well';
import type { ZoneDefense } from '../assistant/defenseZones';
import type { DefenseCard } from '../assistant/types';

export interface DefenseZoneKpi {
  zoneId: string;
  name: string;
  top: number;
  base: number;
  color: string;
  seal: boolean;
  netPay: number | null;
  phiPay: number | null;
  swPay: number | null;
  volume: { label: 'OOIP' | 'OGIP'; value: number; unit: 'MMbbl' | 'Bcf' } | null;
}

export interface DefenseZoneKpiState {
  computing: boolean;
  items: DefenseZoneKpi[];
}

export function buildDefenseZoneKpis(run: SummaryRun | null, zones: readonly Zone[], depth: ArrayLike<number>): DefenseZoneKpiState {
  if (!run) return { computing: true, items: [] };
  const s = extractSummary(run, zones, depth);
  if (s.missing !== null || zones.length === 0) return { computing: false, items: [] };

  const sorted = [...zones].sort((a, b) => a.top - b.top);
  const items: DefenseZoneKpi[] = sorted.map((z) => {
    const row = s.zones.find((sz) => sz.key === z.id);
    const v = row?.values ?? {};
    const ooip = v.ooip !== undefined && Number.isFinite(v.ooip) ? v.ooip : null;
    const ogip = v.ogip !== undefined && Number.isFinite(v.ogip) ? v.ogip : null;
    const volume =
      ooip !== null && ooip > 0
        ? { label: 'OOIP' as const, value: ooip, unit: 'MMbbl' as const }
        : ogip !== null && ogip > 0
          ? { label: 'OGIP' as const, value: ogip, unit: 'Bcf' as const }
          : ooip !== null
            ? { label: 'OOIP' as const, value: ooip, unit: 'MMbbl' as const }
            : ogip !== null
              ? { label: 'OGIP' as const, value: ogip, unit: 'Bcf' as const }
              : null;

    return {
      zoneId: z.id,
      name: z.name,
      top: z.top,
      base: z.base,
      color: z.color,
      seal: z.kind === 'seal',
      netPay: v.netPay !== undefined && Number.isFinite(v.netPay) ? v.netPay : null,
      phiPay: v.phi !== undefined && Number.isFinite(v.phi) ? v.phi : null,
      swPay: v.sw !== undefined && Number.isFinite(v.sw) ? v.sw : null,
      volume,
    };
  });

  return { computing: false, items };
}

/** Determina qué zona está en foco durante la vista de defensa (primero `editingZoneId`, si no la dominante en pantalla). */
export function activeDefenseZoneId(editingZoneId: string | null, visible: { top: number; base: number } | null, zones: readonly Zone[]): string | null {
  if (editingZoneId && zones.some((z) => z.id === editingZoneId)) return editingZoneId;
  if (!visible || !(visible.base > visible.top) || zones.length === 0) return null;

  const span = visible.base - visible.top;
  const mid = (visible.top + visible.base) / 2;
  let bestId: string | null = null;
  let bestOverlap = 0;

  for (const z of zones) {
    const overlap = Math.min(z.base, visible.base) - Math.max(z.top, visible.top);
    if (overlap <= 0) continue;
    if (mid >= z.top && mid <= z.base && overlap / span >= 0.25) return z.id;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestId = z.id;
    }
  }
  return bestId;
}

export interface ZoneBandGeom {
  topPct: number;
  heightPct: number;
  midPct: number;
  visible: boolean;
}

/** Posición vertical porcentual de una banda de zona dentro del tramo visible del visor. */
export function zoneBandGeometry(zone: { top: number; base: number }, visible: { top: number; base: number }): ZoneBandGeom {
  const span = visible.base - visible.top;
  if (!(span > 0)) return { topPct: 0, heightPct: 0, midPct: 0, visible: false };
  const cTop = Math.max(zone.top, visible.top);
  const cBase = Math.min(zone.base, visible.base);
  if (!(cBase > cTop)) return { topPct: 0, heightPct: 0, midPct: 0, visible: false };
  const topPct = ((cTop - visible.top) / span) * 100;
  const heightPct = ((cBase - cTop) / span) * 100;
  return { topPct, heightPct, midPct: topPct + heightPct / 2, visible: true };
}

/**
 * Puro: posiciones verticales (px) de las tarjetas de KPI sin superponerse. Cada tarjeta quiere ir al tope de su banda
 * (`wanted`, en orden de profundidad); si la anterior todavía ocupa ese lugar baja hasta debajo de ella, y si el
 * apilado se pasa del fondo del visor se corre hacia arriba conservando el orden. Con zonas finas las tarjetas quedan
 * apiladas en vez de taparse.
 */
export function stackCardTops(wanted: readonly number[], cardH: number, gap: number, containerH: number): number[] {
  const n = wanted.length;
  if (n === 0) return [];
  const step = cardH + gap;
  const out = wanted.map((w) => Math.max(0, w));
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i]!, out[i - 1]! + step);
  let limit = Math.max(0, containerH - cardH);
  for (let i = n - 1; i >= 0; i--) {
    if (out[i]! > limit) out[i] = limit;
    limit = out[i]! - step;
  }
  for (let i = 0; i < n; i++) out[i] = Math.max(out[i]!, i === 0 ? 0 : out[i - 1]! + step);
  return out;
}

export interface PickedDefenseGroup {
  scopeLabel: string;
  zoneId: string | null;
  cards: DefenseCard[];
}

/** Elige el grupo de preguntas de defensa para la zona activa (o cae a «Todo el pozo»). */
export function pickDefenseQuestion(groups: readonly ZoneDefense[], zoneId: string | null): PickedDefenseGroup | null {
  if (groups.length === 0) return null;
  const match =
    (zoneId ? groups.find((g) => g.zoneId === zoneId) : undefined) ??
    groups.find((g) => g.zoneId === null) ??
    groups[0]!;
  return { scopeLabel: match.name, zoneId: match.zoneId, cards: match.cards };
}
