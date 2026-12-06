/**
 * Curvas que el sumario de un tramo necesita, tomadas de las mismas fuentes que el motor.
 */
import type { ClientResult } from '../../core/engine/client';
import type { Interpretation } from '../../core/interpretation';
import type { DepthIntervalInput } from '../../petro/summary';
import type { Well } from '../../core/well';
import { engineInputData } from '../../plots/data';
import { thicknessOf } from '../../plots/distribution/series';
import { computedCurves } from '../computed';
import { effectiveWell } from '../preparation/data';
import { plotContextOf } from '../plots/context';

export function depthIntervalInputOf(well: Well, interpretation: Interpretation, result: ClientResult | null): DepthIntervalInput | null {
  if (!result || result.wellId !== well.id) return null;
  const ew = effectiveWell(well, result);
  const ctx = plotContextOf(ew, interpretation, computedCurves(result, well));
  const get = (port: string) => engineInputData(ctx, result.sources, port) ?? undefined;
  return {
    depth: ew.depth.values,
    thickness: thicknessOf(ew),
    netRes: get('NET_RES'),
    netPay: get('NET_PAY'),
    netSand: get('NET_SAND'),
    phi: get('PHIE'),
    sw: get('SW'),
    vsh: get('VSH'),
    perm: get('PERM'),
  };
}
