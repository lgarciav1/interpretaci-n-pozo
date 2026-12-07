/**
 * Conclusiones por defecto de una zona y pedidos de objetivo (docs/decisiones/0104). Puro.
 *
 * Una conclusión es un dato serializable (tipo + umbral); `conclusionHolds` la convierte en predicado sobre el vector
 * de métricas (`METRIC_KEYS`: pay neto, Sw del pay, φ del pay, h·φ·Sh, reservorio neto, arena neta, espesor total).
 *
 * «Sin dato» no da vuelta nada: si la métrica es NaN (zona sin muestras clasificadas, pay sin Sw, Sw del pay sin pay)
 * la conclusión se considera sostenida. Así la búsqueda no «gana» vaciando la zona de datos.
 */
import { METRIC_INDEX } from './metrics';
import type { Conclusion, ConclusionKind, TargetMetric, TargetRequest } from './types';

/** Debajo de este espesor útil la zona se considera sin pay (m). */
export const NO_PAY_M = 1;
/** Umbral de la conclusión sobre la Sw media del pay (v/v). */
export const SW_PAY_LIMIT = 0.5;

const num = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');

/**
 * Conclusiones por defecto de una zona a partir de sus métricas vigentes:
 * - pay > 1 m: «no cae debajo de la mitad» y «no supera el doble»;
 * - pay ≤ 1 m: «no tiene pay»;
 * - pay > 0 con Sw del pay conocida: «la Sw media del pay es menor (o no menor) que 0,5», según el valor vigente.
 */
export function defaultConclusions(zone: { id: string; name: string }, metrics: readonly number[]): Conclusion[] {
  const pay = metrics[METRIC_INDEX.netPay]!;
  const sw = metrics[METRIC_INDEX.swPay]!;
  const out: Conclusion[] = [];
  const make = (kind: ConclusionKind, threshold: number, baseValue: number, text: string, flipText: string): Conclusion => ({
    id: `${zone.id}:${kind}`,
    zoneId: zone.id,
    kind,
    threshold,
    baseValue,
    text,
    flipText,
  });
  if (!Number.isFinite(pay)) return out;
  if (pay > NO_PAY_M) {
    const half = pay / 2;
    const double = pay * 2;
    out.push(
      make('pay-floor', half, pay, `El espesor útil de la zona ${zone.name} no baja de la mitad (${num(half)} m; hoy ${num(pay)} m).`, `El espesor útil de la zona ${zone.name} baja de ${num(half)} m.`),
      make('pay-ceiling', double, pay, `El espesor útil de la zona ${zone.name} no pasa del doble (${num(double)} m; hoy ${num(pay)} m).`, `El espesor útil de la zona ${zone.name} pasa de ${num(double)} m.`),
    );
  } else {
    out.push(make('no-pay', NO_PAY_M, pay, `La zona ${zone.name} no tiene espesor útil (${num(NO_PAY_M, 0)} m o menos; hoy ${num(pay)} m).`, `La zona ${zone.name} pasa a tener más de ${num(NO_PAY_M, 0)} m de espesor útil.`));
  }
  if (pay > 0 && Number.isFinite(sw)) {
    if (sw < SW_PAY_LIMIT) {
      out.push(make('sw-pay-below', SW_PAY_LIMIT, sw, `La saturación de agua media del espesor útil de la zona ${zone.name} es menor que ${num(SW_PAY_LIMIT)} (hoy ${num(sw, 2)}).`, `La saturación de agua media del espesor útil de la zona ${zone.name} llega a ${num(SW_PAY_LIMIT)} o más.`));
    } else {
      out.push(make('sw-pay-not-below', SW_PAY_LIMIT, sw, `La saturación de agua media del espesor útil de la zona ${zone.name} es ${num(SW_PAY_LIMIT)} o más (hoy ${num(sw, 2)}).`, `La saturación de agua media del espesor útil de la zona ${zone.name} baja de ${num(SW_PAY_LIMIT)}.`));
    }
  }
  return out;
}

/** Predicado de la conclusión sobre el vector de métricas. NaN = sin dato = se sostiene. */
export function conclusionHolds(c: Pick<Conclusion, 'kind' | 'threshold'>, metrics: readonly number[]): boolean {
  const pay = metrics[METRIC_INDEX.netPay]!;
  const sw = metrics[METRIC_INDEX.swPay]!;
  switch (c.kind) {
    case 'pay-floor':
      return Number.isNaN(pay) || pay >= c.threshold;
    case 'pay-ceiling':
      return Number.isNaN(pay) || pay <= c.threshold;
    case 'no-pay':
      return Number.isNaN(pay) || pay <= c.threshold;
    case 'sw-pay-below':
      return Number.isNaN(sw) || sw < c.threshold;
    case 'sw-pay-not-below':
      return Number.isNaN(sw) || sw >= c.threshold;
  }
}

/** Posición en el vector de métricas de la métrica que decide la conclusión. */
export function conclusionMetricIndex(kind: Conclusion['kind']): number {
  return kind === 'sw-pay-below' || kind === 'sw-pay-not-below' ? METRIC_INDEX.swPay : METRIC_INDEX.netPay;
}

/** Predicado como función (lo que recibe `flipSearch`). */
export function conclusionPredicate(c: Pick<Conclusion, 'kind' | 'threshold'>): (metrics: number[]) => boolean {
  return (metrics) => conclusionHolds(c, metrics);
}

/** Métricas que admiten búsqueda de objetivo, con rótulo y unidad para la interfaz. */
export const TARGET_METRICS: Readonly<Record<TargetMetric, { label: string; article: 'el' | 'la'; unit: 'm' | 'v/v'; digits: number }>> = {
  netPay: { label: 'espesor útil', article: 'el', unit: 'm', digits: 1 },
  swPay: { label: 'saturación de agua media del espesor útil', article: 'la', unit: 'v/v', digits: 2 },
  phiPay: { label: 'porosidad media del espesor útil', article: 'la', unit: 'v/v', digits: 3 },
  hphiShPay: { label: 'columna de hidrocarburo (h·φ·Sh)', article: 'la', unit: 'm', digits: 2 },
};

/** Lectura de la métrica objetivo en el vector (lo que recibe `seekTarget`). */
export function targetMetricOf(metric: TargetMetric): (metrics: number[]) => number {
  const i = METRIC_INDEX[metric];
  return (metrics) => metrics[i]!;
}

/** Pedido de objetivo («quiero 30 m de pay en D»). Lanza si el objetivo no es un número finito o no tiene sentido. */
export function targetRequest(zone: { id: string; name: string }, metric: TargetMetric, target: number, metrics: readonly number[]): TargetRequest {
  if (!Number.isFinite(target)) throw new Error('El objetivo tiene que ser un número.');
  if (target < 0) throw new Error('El objetivo no puede ser negativo.');
  if (metric !== 'netPay' && metric !== 'hphiShPay' && target > 1) throw new Error('El objetivo de una fracción tiene que estar entre 0 y 1.');
  const info = TARGET_METRICS[metric];
  const base = metrics[METRIC_INDEX[metric]]!;
  const unit = info.unit === 'm' ? ' m' : '';
  return {
    zoneId: zone.id,
    metric,
    target,
    baseValue: base,
    text: `Llevar ${info.article} ${info.label} de la zona ${zone.name} a ${num(target, info.digits)}${unit} (hoy ${Number.isFinite(base) ? num(base, info.digits) + unit : 'sin dato'}).`,
  };
}
