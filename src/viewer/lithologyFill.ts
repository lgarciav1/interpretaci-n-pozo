/**
 * Diferencia GR − corte de arena, muestra a muestra, para el relleno `lithology`.
 * Negativa = lado limpio (arena); positiva = lado sucio (arcilla). El corte es el de Vsh
 * expresado en gAPI, con los parámetros de la zona que contiene la muestra (si no, los globales).
 */
import type { ParamState } from '../core/params';
import { SHARED_PARAMS } from '../modules/sharedParams';
import { grSandLimit, storedParamValue } from '../plots/params';
import type { ViewerZone } from './overlay';

const EMPTY_PARAMS: ParamState = { global: {}, zones: {} };

export function grLithologyDiff(
  gr: ArrayLike<number>,
  depth: ArrayLike<number>,
  zones: readonly ViewerZone[],
  params: ParamState | null | undefined,
  out: Float64Array,
): void {
  const state = params ?? EMPTY_PARAMS;
  const ordered = zones.length > 1 ? [...zones].sort((a, b) => a.top - b.top) : zones;
  const limits = new Map<string, number>();
  const limitOf = (zoneId: string | null): number => {
    const key = zoneId ?? '';
    const hit = limits.get(key);
    if (hit !== undefined) return hit;
    const clean = storedParamValue(state, 'grClean', SHARED_PARAMS.grClean, zoneId) as number;
    const shale = storedParamValue(state, 'grShale', SHARED_PARAMS.grShale, zoneId) as number;
    const vsh = storedParamValue(state, 'vshCutoff', SHARED_PARAMS.vshCutoff, zoneId) as number;
    const limit = grSandLimit(clean, shale, vsh);
    limits.set(key, limit);
    return limit;
  };
  let zi = 0;
  const n = Math.min(gr.length, depth.length, out.length);
  for (let i = 0; i < n; i++) {
    const d = depth[i]!;
    const g = gr[i]!;
    while (zi < ordered.length && ordered[zi]!.base <= d) zi++;
    const z = zi < ordered.length && d >= ordered[zi]!.top && d < ordered[zi]!.base ? ordered[zi]! : null;
    const limit = limitOf(z ? z.id : null);
    out[i] = g === g && limit === limit ? g - limit : NaN;
  }
}
