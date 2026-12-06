/**
 * Controles del intervalo de trabajo: no crea una zona. «Tomar lo visible» copia el tramo que muestra el visor.
 */
import { Button, Checkbox, NumberField, formatNumber } from '../../ui';
import { useViewer } from '../store/viewer';
import { useWorkInterval } from './store';
import './interval.css';

const m1 = (v: number) => formatNumber(v, { digits: 1 });

export function IntervalControls() {
  const top = useWorkInterval((s) => s.top);
  const base = useWorkInterval((s) => s.base);
  const limitPlots = useWorkInterval((s) => s.limitPlots);
  const setRange = useWorkInterval((s) => s.setRange);
  const setEdge = useWorkInterval((s) => s.setEdge);
  const clear = useWorkInterval((s) => s.clear);
  const setLimitPlots = useWorkInterval((s) => s.setLimitPlots);
  const visible = useViewer((s) => s.visible);
  const ready = top != null && base != null && Math.max(top, base) > Math.min(top, base);
  return (
    <div className="work-interval" data-testid="work-interval">
      <div className="work-interval__row">
        <NumberField
          size="sm"
          width={88}
          aria-label="Tope del intervalo de trabajo"
          value={top ?? Number.NaN}
          min={0}
          max={20000}
          step={0.1}
          clampToRange={false}
          onCommit={(v) => setEdge('top', v)}
        />
        <span className="work-interval__sep">a</span>
        <NumberField
          size="sm"
          width={88}
          aria-label="Base del intervalo de trabajo"
          value={base ?? Number.NaN}
          min={0}
          max={20000}
          step={0.1}
          clampToRange={false}
          onCommit={(v) => setEdge('base', v)}
        />
        <span className="work-interval__unit">m</span>
      </div>
      <div className="work-interval__row">
        <Button size="sm" variant="secondary" disabled={!visible} onClick={() => visible && setRange(visible.top, visible.base)}>
          Tomar lo visible
        </Button>
        <Button size="sm" variant="ghost" disabled={top == null && base == null} onClick={() => clear()}>
          Quitar
        </Button>
      </div>
      <Checkbox checked={limitPlots} onChange={setLimitPlots} label="Limitar histograma y crossplot" description={ready ? `Ahora ${m1(Math.min(top!, base!))}–${m1(Math.max(top!, base!))} m` : 'Sin intervalo, los gráficos usan las zonas'} />
      <p className="work-interval__hint">No es una zona: los topes de interpretación quedan como están. En el visor se arrastran las dos líneas del tramo.</p>
    </div>
  );
}
