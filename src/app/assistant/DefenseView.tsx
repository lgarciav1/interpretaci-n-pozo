/**
 * Pestaña «Defensa» del Asistente: puntos críticos del pozo (0094), preguntas por zona y decisiones a revisar (0099),
 * y el paso al informe de defensa (decisiones marcadas, figuras por zona, antes y después y limitaciones).
 */
import { useMemo, useState } from 'react';
import { Badge, Button, EmptyState, Select } from '../../ui';
import { useUi } from '../store/ui';
import { formatDefenseForCopy } from './defense';
import { buildZoneDefense, contextJournal, contextReviews } from './defenseZones';
import type { Action, AssistantContext, DefenseCard } from './types';

const SEV_BADGE: Readonly<Record<DefenseCard['severity'], { label: string; tone: 'error' | 'warn' | 'info' }>> = {
  error: { label: 'Crítico', tone: 'error' },
  warn: { label: 'Atención', tone: 'warn' },
  info: { label: 'Revisar', tone: 'info' },
};

const CRITICAL = '#critical';
const WELL = '#well';

export function DefenseView({ context, criticalCards, wellName, presenting, onAction, onCopy }: {
  context: AssistantContext;
  criticalCards: readonly DefenseCard[];
  wellName?: string;
  presenting: boolean;
  onAction(action: Action): void;
  onCopy(text: string): void;
}) {
  const [scope, setScope] = useState(CRITICAL);
  const reviews = useMemo(() => contextReviews(context), [context]);
  const groups = useMemo(() => buildZoneDefense(context, reviews), [context, reviews]);
  const journal = useMemo(() => contextJournal(context), [context]);
  const group = groups.find((g) => (g.zoneId ?? WELL) === scope);
  const current = scope !== CRITICAL && group ? group : null;
  const cards = current ? current.cards : criticalCards;
  const errors = cards.filter((c) => c.severity === 'error').length;
  const warns = cards.filter((c) => c.severity === 'warn').length;
  const marked = journal.filter((d) => d.includeInReport);
  const markedReview = marked.filter((d) => reviews.find((r) => r.id === d.id)?.status === 'review').length;
  const withOutcome = marked.filter((d) => d.outcome?.length || d.basis?.summary).length;
  const toReview = reviews.filter((r) => r.status === 'review').length;

  return (
    <div className="assistant__defense" data-testid="assistant-defense">
      <div className="assistant__defense-scope">
        <Select
          aria-label="Ámbito de la defensa"
          size="sm"
          block
          value={current ? scope : CRITICAL}
          onChange={setScope}
          options={[
            { value: CRITICAL, label: `Puntos críticos del pozo (${criticalCards.length})` },
            ...groups.map((g) => ({ value: g.zoneId ?? WELL, label: `${g.name} (${g.cards.length})` })),
          ]}
        />
        {toReview > 0 && (
          <Button size="sm" variant="ghost" disabled={presenting} onClick={() => onAction({ kind: 'ask', question: '¿Qué decisiones tengo que revisar?', label: 'Decisiones a revisar' })}>
            {toReview} {toReview === 1 ? 'decisión' : 'decisiones'} a revisar
          </Button>
        )}
      </div>
      <div className="assistant__defense-bar">
        <div className="assistant__defense-badges">
          {errors > 0 && <Badge tone="error">{errors} crítico(s)</Badge>}
          {warns > 0 && <Badge tone="warn">{warns} atención</Badge>}
          {cards.length > 0 && errors === 0 && warns === 0 && <Badge tone="ok">Sin alertas críticas</Badge>}
        </div>
        {cards.length > 0 && (
          <Button size="sm" variant="secondary" icon="copy" onClick={() => onCopy(formatDefenseForCopy(cards, current ? `${wellName ?? ''} · ${current.name}` : wellName))}>
            Copiar guía
          </Button>
        )}
      </div>

      {cards.length === 0 ? (
        <EmptyState
          size="sm"
          icon="check-circle"
          title="Sin puntos críticos detectados"
          description="Calculá el pozo o cargá MDT, MICP o corona para generar preguntas específicas. Elegí una zona para ver sus preguntas."
        />
      ) : (
        <div className="assistant__defense-list" key={scope}>
          {cards.map((card, idx) => {
            const badge = SEV_BADGE[card.severity];
            return (
              <details key={card.id} className={`assistant__card is-${card.severity}`} open={idx === 0}>
                <summary className="assistant__card-sum">
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                  <span className="assistant__card-topic">{card.topic}</span>
                  <span className="assistant__card-q">{card.question}</span>
                </summary>
                <div className="assistant__card-body">
                  <p className="assistant__card-ans">{card.summary}</p>
                  {card.evidence.length > 0 && <p className="assistant__card-ev">{card.evidence.join(' · ')}</p>}
                  <small className="assistant__card-src">Fuente · {card.sources.map((src) => src.replace(/ · G0\d$/, '')).join(' · ')}</small>
                  {card.actions.length > 0 && (
                    <div className="assistant__actions">
                      {card.actions.map((action, ai) => (
                        <Button key={`${card.id}-act-${ai}`} size="sm" variant="secondary" disabled={presenting} onClick={() => onAction(action)}>
                          {action.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      )}

      <section className="assistant__report" aria-label="Informe de defensa">
        <strong>Llevar al informe</strong>
        <ul>
          <li>{marked.length === 0 ? 'Ninguna decisión marcada para el informe.' : `${marked.length === 1 ? '1 decisión marcada' : `${marked.length} decisiones marcadas`}${markedReview ? `, ${markedReview} para revisar` : ''}.`}</li>
          {marked.length > 0 && <li>{withOutcome === 0 ? 'Ninguna tiene resultados registrados al decidir.' : `${withOutcome === marked.length ? 'Todas' : withOutcome} con resultados al decidir o antes y después.`}</li>}
          <li>Figuras del perfil por zona, preguntas por zona y limitaciones.</li>
        </ul>
        <div className="assistant__actions">
          <Button size="sm" variant="secondary" disabled={presenting} onClick={() => onAction({ kind: 'journal', label: 'Abrir la bitácora' })}>
            Marcar decisiones
          </Button>
          <Button size="sm" variant="primary" disabled={presenting} data-testid="defense-report" onClick={() => useUi.getState().set({ exportOpen: true, reportPreset: 'defense' })}>
            Generar informe de defensa
          </Button>
        </div>
      </section>
    </div>
  );
}
