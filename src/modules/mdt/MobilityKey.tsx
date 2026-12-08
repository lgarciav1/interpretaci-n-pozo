/**
 * Barra de color «Movilidad» del panel MDT (color de puntos = Movilidad). Reusa la leyenda compacta del crossplot
 * (`plot-keybar`, color por tercera curva) con lo propio de las pruebas: escala log con ticks en décadas, la movilidad
 * mínima marcada sobre la rampa (por debajo se propone descartar la prueba) y la entrada «Sin dato» en gris.
 * El dominio y los colores son los mismos de la pista del visor (`./draw.ts`).
 */
import { pointNumbers, type PointSet } from '../../core/pointSets';
import { PRESSURE_COLUMNS } from '../../io/pressures';
import { formatNumber } from '../../ui';
import {
  formatMobility,
  isMobilityValue,
  MOBILITY_MISSING_COLOR,
  MOBILITY_RAMP,
  MOBILITY_UNIT,
  mobilityDecades,
  mobilityPosition,
  type MobilityDomain,
} from './draw';
import '../../plots/plots.css';

const pct = (t: number) => `${(t * 100).toFixed(3)}%`;

export function MobilityKey({ set, domain, minMobility }: { set: PointSet; domain: MobilityDomain | null; minMobility: number }) {
  const mob = pointNumbers(set, PRESSURE_COLUMNS.mobility);
  let missing = 0;
  let below = 0;
  for (let i = 0; i < set.depth.length; i++) {
    const v = mob?.[i];
    // Ausente, no finita o negativa: sin dato (un 0 es una prueba seca y cuenta como dato).
    if (!isMobilityValue(v)) missing++;
    else if (v < minMobility) below++;
  }
  const n = set.depth.length;
  const pruebas = (k: number) => `${formatNumber(k, { digits: 0 })} ${k === 1 ? 'prueba' : 'pruebas'}`;
  return (
    <div className="mdt-subbar mdt-mobkey" role="region" aria-label="Escala de color por movilidad">
      {domain ? (
        <div className="plot-keybar" aria-label={`Color por movilidad (${MOBILITY_UNIT}), escala log`}>
          <span className="plot-keybar__title">Movilidad ({MOBILITY_UNIT})</span>
          <span className="mdt-mobkey__scale">
            <span className="plot-keybar__ramp mdt-mobkey__ramp" style={{ background: `linear-gradient(to right, ${MOBILITY_RAMP.join(', ')})` }} />
            {mobilityDecades(domain).map((v) => (
              <span key={v} className="mdt-mobkey__tick num" style={{ left: pct(mobilityPosition(v, domain)) }}>
                {formatMobility(v)}
              </span>
            ))}
            <span
              className="mdt-mobkey__min"
              style={{ left: pct(mobilityPosition(minMobility, domain)) }}
              title={`Movilidad mínima: ${formatMobility(minMobility)} ${MOBILITY_UNIT}`}
              aria-hidden="true"
            />
          </span>
          <span className="plot-muted">escala log</span>
          <span className="mdt-mobkey__item" title="Por debajo de la movilidad mínima se propone descartar la prueba: la presión puede no estar estabilizada">
            <i className="mdt-mobkey__min-swatch" aria-hidden="true" />
            mín. {formatMobility(minMobility)}
            {below > 0 && <span className="mdt-mobkey__count">· {pruebas(below)} por debajo</span>}
          </span>
          <span className="mdt-mobkey__item">
            <span className="mdt-dot mdt-dot--missing" style={{ color: MOBILITY_MISSING_COLOR }} aria-hidden="true" />
            Sin dato
            {missing > 0 && <span className="mdt-mobkey__count">· {pruebas(missing)}</span>}
          </span>
        </div>
      ) : (
        <div className="plot-keybar">
          <span className="mdt-mobkey__item">
            <span className="mdt-dot mdt-dot--missing" style={{ color: MOBILITY_MISSING_COLOR }} aria-hidden="true" />
            Sin dato
          </span>
          <span className="plot-muted">
            {n > 0 ? 'Estas pruebas no traen movilidad: los puntos quedan en gris.' : 'Sin pruebas.'}
          </span>
        </div>
      )}
    </div>
  );
}
