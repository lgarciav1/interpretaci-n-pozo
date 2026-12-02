/**
 * Filtros adicionales por curva o bandera del motor para el módulo de cutoffs (`Interpretation.cutoffFilters?`).
 *
 * Puro (JSON puro, sin React ni stores): permite restringir Arena neta (`sand`), Reservorio neto (`res`) o Pay neto
 * (`pay`) con condiciones sobre cualquier curva medida o calculada del motor (p. ej. `RHOB > 2,2`, `IND_WASHOUT = 0`),
 * globalmente o por zona. No admite banderas de usuario (`UFLAG_*`) ni salidas propias de cutoffs (`NET_*`).
 */
import type { ReadonlyCurve } from './module';
import { DEPTH_MD_KEY, PLOT_FILTER_OPS, type PlotCurveKey, type PlotFilterOp } from './plots';
import { isUserFlagRole } from './userFlags';

export const CUTOFF_FILTER_STAGES = ['sand', 'res', 'pay'] as const;
export type CutoffFilterStage = (typeof CUTOFF_FILTER_STAGES)[number];

export const MAX_CUTOFF_FILTERS = 16;
export const CUTOFF_OUTPUT_ROLES = new Set<string>(['NET_SAND', 'NET_RES', 'NET_PAY']);

export interface CutoffFilterRule {
  id: string;
  curve: PlotCurveKey;
  op: PlotFilterOp;
  value: number;
  max?: number;
  enabled: boolean;
  stage: CutoffFilterStage;
  zoneId?: string;
}

export interface ResolvedCutoffFilter {
  rule: CutoffFilterRule;
  data: ReadonlyCurve | undefined;
  label: string;
}

export interface SanitizeCutoffFiltersOptions {
  /** En modo estricto (v7), exige lista no vacía y forma canónica sin valores implícitos ni claves extra. */
  strict?: boolean;
}

const ALLOWED_KEYS = new Set(['id', 'curve', 'op', 'value', 'max', 'enabled', 'stage', 'zoneId']);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);

const isValidCurveKey = (v: unknown): v is PlotCurveKey => {
  if (typeof v !== 'string') return false;
  if (v === DEPTH_MD_KEY) return true;
  if (!/^(m|r):.+/.test(v)) return false;
  if (v.startsWith('r:')) {
    const role = v.slice(2);
    if (isUserFlagRole(role) || CUTOFF_OUTPUT_ROLES.has(role)) return false;
  }
  return true;
};

/** Valida y sanea `Interpretation.cutoffFilters` al abrir proyectos v6 (aviso + descarte) o v7 (estricto vía `warn`). */
export function sanitizeCutoffFilters(
  raw: unknown,
  where: string,
  warn: (m: string) => void,
  opts: SanitizeCutoffFiltersOptions = {},
): CutoffFilterRule[] | undefined {
  if (raw === undefined) return undefined;
  const strict = opts.strict === true;
  if (!Array.isArray(raw) || raw.length > MAX_CUTOFF_FILTERS || (strict && raw.length === 0)) {
    warn(`${where}: lista de filtros de cutoffs inválida o excede el límite de ${MAX_CUTOFF_FILTERS}.`);
    return undefined;
  }
  const out: CutoffFilterRule[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (!isPlainObject(item) || Object.keys(item).some((k) => !ALLOWED_KEYS.has(k))) {
      warn(`${where}: regla de filtro de cutoffs con estructura inválida.`);
      continue;
    }
    const rawId = item['id'];
    const curve = item['curve'];
    const op = item['op'];
    const value = item['value'];
    const hasMax = Object.hasOwn(item, 'max');
    const rawMax = item['max'];
    const enabled = item['enabled'];
    const rawStage = item['stage'];
    const hasZone = Object.hasOwn(item, 'zoneId');
    const rawZoneId = item['zoneId'];

    if (typeof rawId !== 'string' || !rawId.trim() || rawId.length > 64 || (strict && rawId !== rawId.trim()) || ids.has(rawId)) {
      warn(`${where}: filtro de cutoffs con id inválido o repetido.`);
      continue;
    }
    if (!isValidCurveKey(curve)) {
      warn(`${where}: filtro '${rawId}' referencia una curva no admitida en cutoffs.`);
      continue;
    }
    if (typeof op !== 'string' || !PLOT_FILTER_OPS.includes(op as PlotFilterOp)) {
      warn(`${where}: filtro '${rawId}' con operador inválido.`);
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      warn(`${where}: filtro '${rawId}' con umbral no numérico.`);
      continue;
    }
    if (typeof enabled !== 'boolean') {
      warn(`${where}: filtro '${rawId}' sin estado booleano.`);
      continue;
    }

    let stage: CutoffFilterStage;
    if (rawStage === undefined && !strict) {
      stage = 'res';
    } else if (typeof rawStage === 'string' && CUTOFF_FILTER_STAGES.includes(rawStage as CutoffFilterStage)) {
      stage = rawStage as CutoffFilterStage;
    } else {
      warn(`${where}: filtro '${rawId}' con etapa de cutoff inválida.`);
      continue;
    }

    let zoneId: string | undefined;
    if (hasZone) {
      if (typeof rawZoneId !== 'string' || !rawZoneId.trim() || (strict && rawZoneId !== rawZoneId.trim())) {
        warn(`${where}: filtro '${rawId}' con zona inválida.`);
        continue;
      }
      zoneId = rawZoneId.trim();
    }

    if (op === 'between') {
      if (!hasMax || typeof rawMax !== 'number' || !Number.isFinite(rawMax)) {
        warn(`${where}: filtro '${rawId}' con rango 'entre' incompleto.`);
        continue;
      }
      if (strict && value > rawMax) {
        warn(`${where}: filtro '${rawId}' tiene mínimo mayor que máximo.`);
        continue;
      }
      ids.add(rawId);
      out.push({
        id: rawId,
        curve,
        op,
        value: Math.min(value, rawMax),
        max: Math.max(value, rawMax),
        enabled,
        stage,
        ...(zoneId !== undefined ? { zoneId } : {}),
      });
    } else {
      if (hasMax) {
        warn(`${where}: filtro '${rawId}' incluye máximo sin ser un rango 'entre'.`);
        continue;
      }
      ids.add(rawId);
      out.push({
        id: rawId,
        curve,
        op: op as PlotFilterOp,
        value,
        enabled,
        stage,
        ...(zoneId !== undefined ? { zoneId } : {}),
      });
    }
  }
  if (out.length === 0) {
    if (strict) warn(`${where}: sin filtros de cutoffs válidos.`);
    return undefined;
  }
  return out;
}
