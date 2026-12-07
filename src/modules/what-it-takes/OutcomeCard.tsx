/**
 * Tarjeta de un resultado de «¿Qué tendría que pasar?»: el texto de la conclusión (u objetivo), el medidor de margen
 * de 0 a 4 σ con sus tres bandas, los cambios principales que la dan vuelta y «Abrir como escenario».
 * Sin ecuaciones ni probabilidades: solo distancia en σ y valores «de → a».
 */
import { useState } from 'react';
import type { RobustnessClass, RobustnessDim, RobustnessOutcome } from '../../core/robustness/types';
import { openOutcomeAsScenario } from '../../app/robustness/setup';
import { useUi } from '../../app/store/ui';
import { Badge, Button, Spinner, toast } from '../../ui';
import {
  CLASS_LABEL,
  CLASS_TONE,
  GAUGE_BANDS,
  GAUGE_MAX_SIGMA,
  SIGMA_HELP,
  TARGET_CLASS_LABEL,
  displayClass,
  gaugePosition,
  gaugeRadius,
  marginText,
  outcomeState,
  sigmaText,
  topMoves,
} from './present';

/** Medidor de margen: tres bandas (frágil, moderada, robusta) y un marcador en el radio. */
export function MarginGauge({ radius, cls, partial = false }: { radius: number; cls: RobustnessClass | null; partial?: boolean }) {
  const pos = gaugePosition(radius);
  const label = pos ? `Margen ${partial ? 'de a lo sumo ' : ''}${sigmaText(radius)}${cls ? `, ${CLASS_LABEL[cls]}` : ''}${partial ? ' (cota superior: se agotó la búsqueda)' : ''}` : 'Sin margen';
  return (
    <div className="wit-gauge" data-testid="robustness-gauge" data-class={cls ?? undefined} role="img" aria-label={label} title={SIGMA_HELP}>
      <div className="wit-gauge__track">
        {GAUGE_BANDS.map((b) => (
          <span
            key={b.cls}
            className={`wit-gauge__band wit-gauge__band--${b.cls}${cls === b.cls ? ' is-current' : ''}`}
            style={{ left: `${(b.from / GAUGE_MAX_SIGMA) * 100}%`, width: `${((b.to - b.from) / GAUGE_MAX_SIGMA) * 100}%` }}
          />
        ))}
        {pos && (
          <span className={`wit-gauge__marker${pos.beyond ? ' is-beyond' : ''}${partial ? ' is-partial' : ''}`} style={{ left: `${pos.frac * 100}%` }} aria-hidden="true" />
        )}
      </div>
      <div className="wit-gauge__ticks num" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((t) => (
          <span key={t} style={{ left: `${(t / GAUGE_MAX_SIGMA) * 100}%` }}>
            {t === GAUGE_MAX_SIGMA ? `${t} σ` : t}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface OutcomeCardProps {
  /** Texto de la conclusión o del objetivo. */
  text: string;
  outcome: RobustnessOutcome | null;
  /** Búsqueda en curso de esta tarjeta (null: en espera o terminada). */
  running?: { evaluations: number } | null;
  /** Se canceló antes de llegar a esta tarjeta. */
  skipped?: boolean;
  dims: readonly RobustnessDim[];
  wellId: string;
  zoneId: string;
  zoneName: string;
  /** Desactualizada: los valores «de» ya no son los vigentes. */
  stale?: boolean;
  kind: 'conclusion' | 'target';
}

export function OutcomeCard({ text, outcome, running, skipped, dims, wellId, zoneId, zoneName, stale, kind }: OutcomeCardProps) {
  const [opened, setOpened] = useState(false);
  const state = outcome ? outcomeState(outcome) : null;
  const cls = outcome ? displayClass(outcome) : null;
  const moves = outcome && state?.showMoves ? topMoves(outcome.moves, dims) : null;
  const globalMove = moves?.shown.some((m) => m.global) ?? false;

  const open = () => {
    if (!outcome) return;
    const id = openOutcomeAsScenario(wellId, zoneId, zoneName, outcome);
    if (id === null) {
      toast({ title: 'Ya hay tres escenarios abiertos', description: 'Descartá uno en el Asistente para abrir este.', tone: 'info' });
      return;
    }
    setOpened(true);
    toast({ title: 'Escenario abierto', description: 'Se calcula aparte: la interpretación no cambia hasta que lo apliques.', tone: 'ok' });
  };
  const showInAssistant = () => {
    useUi.getState().openPanel('assistant');
    // El Asistente toma el pedido de modo una vez montado.
    setTimeout(() => {
      const cur = useUi.getState().assistantModeRequest;
      useUi.setState({ assistantModeRequest: { mode: 'scenarios', seq: (cur?.seq ?? 0) + 1 } });
    }, 60);
  };

  const status = outcome ? state!.kind : running ? 'running' : skipped ? 'cancelled' : 'waiting';

  return (
    <li className={`wit-card${cls ? ` wit-card--${cls}` : ''}${stale ? ' is-stale' : ''}`} data-testid="robustness-card" data-status={status} data-kind={kind}>
      <p className="wit-card__text">{text}</p>

      {!outcome && (
        <p className="wit-card__wait">
          {running ? (
            <>
              <Spinner size={12} /> Buscando la combinación más cercana… <span className="num">{running.evaluations}</span> pruebas
            </>
          ) : skipped ? (
            'Cancelado antes de llegar a esta conclusión.'
          ) : (
            'En espera.'
          )}
        </p>
      )}

      {outcome && state && (
        <>
          {state.showGauge && (
            <div className="wit-card__margin">
              <MarginGauge radius={gaugeRadius(outcome)} cls={cls} partial={outcome.result.status === 'budget'} />
              <div className="wit-card__figure" title={SIGMA_HELP}>
                <span className="wit-card__sigma num">{marginText(outcome)}</span>
                {cls && (
                  <Badge tone={kind === 'target' ? 'neutral' : CLASS_TONE[cls]} variant="soft">
                    {kind === 'target' ? TARGET_CLASS_LABEL[cls] : CLASS_LABEL[cls]}
                  </Badge>
                )}
              </div>
            </div>
          )}
          {state.title && (state.kind !== 'robust' || !state.showGauge) && <p className={`wit-card__state wit-card__state--${state.kind}`}>{state.title}</p>}
          {state.note && <p className="wit-card__note">{state.note}</p>}

          {moves && moves.shown.length > 0 && (
            <div className="wit-moves">
              <p className="wit-moves__head">{kind === 'target' ? 'Para llegar haría falta:' : 'Para darla vuelta haría falta:'}</p>
              <ul className="wit-moves__list">
                {moves.shown.map((m) => (
                  <li key={m.key} className="wit-move">
                    <span className="wit-move__label" title={m.label}>
                      {m.label}
                      {m.global && (
                        <Badge tone="warn" variant="outline" title="Parámetro de todo el pozo: cambiarlo afecta a todas las zonas">
                          pozo
                        </Badge>
                      )}
                    </span>
                    <span className="wit-move__change num">{m.change}</span>
                    <span className="wit-move__sigma num">{m.sigma}</span>
                    <span className="wit-move__share" title={`Participación en el cambio: ${Math.round(m.share * 100)} %`} aria-hidden="true">
                      <span style={{ width: `${Math.max(3, m.share * 100)}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
              {moves.rest > 0 && (
                <p className="wit-moves__rest">
                  y {moves.rest} {moves.rest === 1 ? 'cambio menor' : 'cambios menores'}
                </p>
              )}
              {globalMove && <p className="wit-card__note">Incluye un parámetro de todo el pozo: el cambio no queda solo en la zona {zoneName}.</p>}
              <div className="wit-card__actions">
                {opened ? (
                  <Button size="sm" variant="ghost" icon="compare" onClick={showInAssistant}>
                    Ver en el Asistente
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" icon="compare" onClick={open} disabled={stale} data-testid="robustness-open-scenario" title={stale ? 'El análisis está desactualizado: volvé a analizar' : 'Comparar este cambio como escenario, sin tocar la interpretación'}>
                    Abrir como escenario
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </li>
  );
}
