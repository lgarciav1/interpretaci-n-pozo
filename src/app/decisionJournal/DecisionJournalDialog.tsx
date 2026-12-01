import { useId, useState, type FormEvent } from 'react';
import { saveDecision, type DecisionEntry } from '../../core/state/decisionJournal';
import { makeId, type Snapshot, type WellEntry } from '../../core/state/project';
import { selectionFor, selectionTitle } from '../../plots/link';
import { Badge, Button, Callout, Checkbox, Dialog, Field, Select, TextArea, TextField, formatNumber, parseDecimal } from '../../ui';
import { openCurtain } from '../snapshots/actions';
import { selectActiveEntry, useProject } from '../store/project';
import { useUi } from '../store/ui';
import { useTrendsUi } from '../trends/store';
import type { DecisionReview } from '../../core/state/decisionReview';
import { TOTAL_KEY } from '../../core/state/snapshotCompare';
import { basisFor, useCurrentSummary, useJournalReviews } from './review';
import './decisionJournal.css';

const dateFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
const emptyJournal: DecisionEntry[] = [];
const REVIEW_FILTER = 'review';
const zoneFilterKey = (id?: string) => id === undefined ? 'unassigned' : `zone:${id}`;
const close = () => useUi.getState().set({ decisionJournal: null });

function initialDraft(entry: WellEntry): DecisionEntry {
  const depth = entry.well.depth.values;
  const selection = selectionFor(depth);
  const span = selection?.detail.kind === 'interval' ? selection.detail : selection?.runs.length === 1 ? selection.runs[0] : undefined;
  const top = span ? Math.max(depth[0]!, span.top) : undefined;
  const base = span ? Math.min(depth[depth.length - 1]!, span.base) : undefined;
  const editingZoneId = useUi.getState().editingZoneId;
  const zone = span
    ? entry.interpretation.zones.find(z => top !== undefined && base !== undefined && z.top <= top && z.base >= base)
    : entry.interpretation.zones.find(z => z.id === editingZoneId);
  return {
    id: makeId('decision'),
    createdAt: new Date().toISOString(),
    title: '',
    rationale: '',
    ...(selection ? { evidence: selectionTitle(selection) } : {}),
    ...(top !== undefined && base !== undefined && top <= base ? { top, base } : {}),
    ...(zone ? { zoneId: zone.id, zoneLabel: zone.name.trim() || zone.id } : {}),
  };
}

export function DecisionJournalDialog() {
  const mode = useUi(state => state.decisionJournal);
  const entry = useProject(selectActiveEntry);
  const snapshots = useProject(state => state.project.snapshots);
  if (!entry || !mode) return null;
  const decisionId = typeof mode === 'object' && 'decisionId' in mode ? mode.decisionId : undefined;
  const draft = typeof mode === 'object' && 'draft' in mode ? mode.draft : undefined;
  return (
    <Journal
      key={JSON.stringify([entry.well.id, mode])}
      entry={entry}
      snapshots={snapshots.filter(item => item.wellId === entry.well.id)}
      startNew={mode === 'new'}
      decisionId={decisionId}
      preset={draft}
    />
  );
}

function Journal({ entry, snapshots, startNew, decisionId, preset }: { entry: WellEntry; snapshots: Snapshot[]; startNew: boolean; decisionId?: string; preset?: DecisionEntry }) {
  const [filter, setFilter] = useState('');
  const [focusedId, setFocusedId] = useState(decisionId);
  const [draft, setDraft] = useState<DecisionEntry | null>(() => preset ? { ...preset } : startNew ? initialDraft(entry) : null);
  const [error, setError] = useState('');
  const journal = entry.interpretation.decisionJournal ?? emptyJournal;
  const zones = entry.interpretation.zones;
  const zoneOptions = new Map(zones.map(zone => [zone.id, zone.name.trim() || zone.id]));
  for (const item of journal) {
    if (item.zoneId && !zoneOptions.has(item.zoneId)) zoneOptions.set(item.zoneId, item.zoneLabel ?? item.zoneId);
  }

  const summary = useCurrentSummary(entry);
  const reviews = new Map(useJournalReviews(entry).map(review => [review.id, review]));
  const update = (decision: DecisionEntry, label: string) =>
    useProject.getState().commit(label, project => saveDecision(project, entry.well.id, decision));
  /** Vuelve a tomar la referencia con el estado actual (tras revisar la decisión). */
  const rebase = (item: DecisionEntry) =>
    update({ ...item, basis: basisFor(entry, item.zoneId, summary), reviewedAt: new Date().toISOString() }, item.basis ? 'Marcar decisión como revisada' : 'Tomar referencia de la decisión');
  /** Referencia de una decisión nueva o que cambió de zona; sin sumario vigente, la siembra el «después» del escenario. */
  const withBasis = (decision: DecisionEntry): DecisionEntry => {
    const basis = basisFor(entry, decision.zoneId, summary);
    if (!basis.summary && decision.outcome?.length) {
      const row = decision.outcome.find(r => r.key === decision.zoneId) ?? decision.outcome.find(r => r.key === TOTAL_KEY);
      if (row && Object.keys(row.after).length) basis.summary = { ...row.after };
    }
    return { ...decision, basis };
  };
  const edit = (decision: DecisionEntry | null) => {
    setError('');
    setDraft(decision);
  };
  const entries = journal.filter(item => focusedId ? item.id === focusedId : !filter || (filter === REVIEW_FILTER ? reviews.get(item.id)?.status === 'review' : zoneFilterKey(item.zoneId) === filter))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const depth = entry.well.depth.values;
  const isEditing = journal.some(item => item.id === draft?.id);
  const reviewCount = journal.filter(item => reviews.get(item.id)?.status === 'review').length;

  return (
    <Dialog
      open
      onClose={close}
      title="Bitácora de decisiones"
      description={entry.well.name}
      size="lg"
      footer={<>
        <Button onClick={close}>Cerrar</Button>
        {draft ? <>
          <Button onClick={() => edit(null)}>Cancelar edición</Button>
          <Button variant="primary" type="submit" form="journal-entry-form">Guardar decisión</Button>
        </> : <Button variant="primary" icon="plus" onClick={() => edit(initialDraft(entry))}>Registrar decisión</Button>}
      </>}
    >
      {draft ? (
        <DecisionForm
          key={draft.id}
          decision={draft}
          zones={zoneOptions}
          snapshots={snapshots}
          error={error}
          onSave={decision => {
            try {
              // La referencia se toma al registrar; al editar se conserva la original.
              // Si cambió la zona, la referencia de la zona anterior ya no sirve.
              const previous = journal.find(item => item.id === decision.id);
              const needsBasis = isEditing ? !!previous?.basis && previous.zoneId !== decision.zoneId : !decision.basis;
              update(needsBasis ? withBasis(decision) : decision, isEditing ? 'Editar decisión' : 'Registrar decisión');
              setFilter('');
              if (!isEditing) setFocusedId(undefined);
              edit(null);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause));
            }
          }}
        />
      ) : (
        <div className="decision-journal">
          {focusedId ? (
            <div><Button size="sm" autoFocus data-autofocus onClick={() => setFocusedId(undefined)}>Ver todas las decisiones</Button></div>
          ) : <Field label="Filtrar por zona" htmlFor="journal-zone-filter">
            <Select id="journal-zone-filter" value={filter} onChange={setFilter} autoFocus data-autofocus options={[
              { value: '', label: 'Todas las zonas' },
              ...(reviewCount ? [{ value: REVIEW_FILTER, label: `Para revisar (${reviewCount})` }] : []),
              { value: zoneFilterKey(), label: 'Sin zona' },
              ...Array.from(zoneOptions, ([id, label]) => ({ value: zoneFilterKey(id), label })),
            ]} />
          </Field>}
          {entries.length === 0 ? <p className="decision-journal__meta">{focusedId ? 'La decisión ya no está disponible.' : filter ? 'No hay decisiones para este filtro.' : 'Todavía no registraste decisiones para este pozo.'}</p> : (
            <ol className="decision-journal__timeline" aria-label="Decisiones registradas">
              {entries.map(item => {
                const snapshot = snapshots.find(candidate => candidate.id === item.snapshotId);
                const zone = zones.find(candidate => candidate.id === item.zoneId);
                const top = item.top ?? zone?.top;
                const base = item.base ?? (item.top !== undefined ? item.top : zone?.base);
                const canLocate = top !== undefined && base !== undefined && top <= depth[depth.length - 1]! && base >= depth[0]!;
                return (
                  <li key={item.id} className="decision-journal__entry">
                    <div className="decision-journal__meta">
                      <time dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))}</time>
                      {item.zoneLabel && <span>{item.zoneLabel}</span>}
                      {item.top !== undefined && <span>{formatNumber(item.top, { digits: 2 })}{item.base !== undefined && item.base !== item.top ? `–${formatNumber(item.base, { digits: 2 })}` : ''} m MD</span>}
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.rationale}</p>
                    {item.evidence && <p><strong>Evidencia</strong> {item.evidence}</p>}
                    {item.impact && <p><strong>Impacto</strong> {item.impact}</p>}
                    {item.snapshotLabel && <p><strong>Snapshot</strong> {item.snapshotLabel}{snapshot ? '' : ' (ya no está disponible)'}</p>}
                    {reviews.get(item.id) && <ReviewBlock review={reviews.get(item.id)!} reviewedAt={item.reviewedAt} canRebase={summary !== null} onRebase={() => rebase(item)} />}
                    <div className="decision-journal__actions">
                      <Button size="sm" onClick={() => edit(item)}>Editar</Button>
                      {canLocate && <Button size="sm" onClick={() => {
                        close();
                        useUi.getState().set({ toolStringOpen: false });
                        useTrendsUi.getState().requestRange(top, base);
                      }}>Ir al perfil</Button>}
                      {snapshot && <Button size="sm" onClick={() => {
                        close();
                        useUi.getState().set({ toolStringOpen: false });
                        openCurtain(snapshot.id);
                      }}>Comparar con snapshot</Button>}
                      <Checkbox checked={item.includeInReport ?? false} onChange={includeInReport => update({ ...item, includeInReport }, 'Marcar decisión para el informe')} label="Incluir en el informe" />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </Dialog>
  );
}

function DecisionForm({ decision, zones, snapshots, error, onSave }: {
  decision: DecisionEntry;
  zones: Map<string, string>;
  snapshots: Snapshot[];
  error: string;
  onSave(decision: DecisionEntry): void;
}) {
  const id = useId();
  const presetTitle = !!decision.title;
  const [values, setValues] = useState({
    title: decision.title, rationale: decision.rationale, zoneId: decision.zoneId ?? '',
    top: decision.top?.toString() ?? '', base: decision.base?.toString() ?? '',
    snapshotId: decision.snapshotId ?? '', evidence: decision.evidence ?? '', impact: decision.impact ?? '',
  });
  const set = (key: keyof typeof values) => (value: string) => setValues(previous => ({ ...previous, [key]: value }));
  const snapshotOptions = snapshots.map(snapshot => ({ value: snapshot.id, label: snapshot.name }));
  if (decision.snapshotId && !snapshots.some(snapshot => snapshot.id === decision.snapshotId)) {
    snapshotOptions.push({ value: decision.snapshotId, label: decision.snapshotLabel ?? decision.snapshotId });
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { title, rationale, zoneId, snapshotId, evidence, impact } = values;
    const snapshot = snapshots.find(item => item.id === snapshotId);
    const top = values.top.trim();
    const base = values.base.trim();
    onSave({
      id: decision.id, createdAt: decision.createdAt,
      title: title.trim(), rationale: rationale.trim(),
      ...(zoneId ? { zoneId, zoneLabel: (zoneId === decision.zoneId ? decision.zoneLabel : undefined) ?? zones.get(zoneId) ?? zoneId } : {}),
      ...(top ? { top: parseDecimal(top) ?? NaN } : {}),
      ...(base ? { base: parseDecimal(base) ?? NaN } : {}),
      ...(snapshotId ? { snapshotId, snapshotLabel: (snapshotId === decision.snapshotId ? decision.snapshotLabel : undefined) ?? (snapshot?.name.trim() || snapshotId) } : {}),
      ...(evidence.trim() ? { evidence: evidence.trim() } : {}),
      ...(impact.trim() ? { impact: impact.trim() } : {}),
      ...(decision.includeInReport !== undefined ? { includeInReport: decision.includeInReport } : {}),
      ...(decision.changes ? { changes: decision.changes } : {}),
      ...(decision.basis ? { basis: decision.basis } : {}),
      ...(decision.outcome ? { outcome: decision.outcome } : {}),
      ...(decision.reviewedAt ? { reviewedAt: decision.reviewedAt } : {}),
    });
  };

  return (
    <form className="decision-journal" id="journal-entry-form" onSubmit={submit} aria-label="Registrar decisión">
      <Field label="Decisión" htmlFor={`${id}-title`}>
        <TextField id={`${id}-title`} autoFocus={!presetTitle} data-autofocus={presetTitle ? undefined : true} required value={values.title} onChange={set('title')} block />
      </Field>
      <Field label="Justificación" htmlFor={`${id}-rationale`} hint={presetTitle && !decision.rationale ? 'Completá por qué adoptás este cambio; los valores y el impacto ya están cargados.' : undefined}>
        <TextArea id={`${id}-rationale`} autoFocus={presetTitle} data-autofocus={presetTitle ? true : undefined} required rows={3} value={values.rationale} onChange={set('rationale')} block />
      </Field>
      <div className="decision-journal__fields">
        <Field label="Zona" htmlFor={`${id}-zone`}>
          <Select id={`${id}-zone`} value={values.zoneId} onChange={set('zoneId')} block options={[
            { value: '', label: 'Sin zona' }, ...Array.from(zones, ([value, label]) => ({ value, label })),
          ]} />
        </Field>
        <Field label="Snapshot de referencia" htmlFor={`${id}-snapshot`}>
          <Select id={`${id}-snapshot`} value={values.snapshotId} onChange={set('snapshotId')} block options={[
            { value: '', label: 'Sin snapshot' }, ...snapshotOptions,
          ]} />
        </Field>
        <Field label="Profundidad o tope (m MD)" htmlFor={`${id}-top`}>
          <TextField id={`${id}-top`} inputMode="decimal" value={values.top} onChange={set('top')} block />
        </Field>
        <Field label="Base opcional (m MD)" htmlFor={`${id}-base`}>
          <TextField id={`${id}-base`} inputMode="decimal" value={values.base} onChange={set('base')} block />
        </Field>
        <Field label="Evidencia" htmlFor={`${id}-evidence`}>
          <TextArea id={`${id}-evidence`} rows={2} value={values.evidence} onChange={set('evidence')} block />
        </Field>
        <Field label="Impacto observado" htmlFor={`${id}-impact`}>
          <TextArea id={`${id}-impact`} rows={2} value={values.impact} onChange={set('impact')} block />
        </Field>
      </div>
      {error && <Callout tone="error">{error}</Callout>}
    </form>
  );
}

/** Estado de revisión de una decisión: motivos y evidencia original frente al resultado actual (0099). */
function ReviewBlock({ review, reviewedAt, canRebase, onRebase }: { review: DecisionReview; reviewedAt?: string; canRebase: boolean; onRebase(): void }) {
  const waitHint = canRebase ? undefined : 'Esperá a que termine el cálculo para tomar la referencia con el resultado vigente.';
  if (review.status === 'unknown') {
    return (
      <div className="decision-journal__review is-unknown">
        <p>Sin referencia registrada: no se puede saber si cambió algo desde que se decidió.</p>
        <div><Button size="sm" variant="secondary" disabled={!canRebase} title={waitHint} onClick={onRebase}>Tomar referencia ahora</Button></div>
      </div>
    );
  }
  if (review.status === 'pending') {
    return <p className="decision-journal__review is-unknown" role="status">Sin sumario vigente para comparar el resultado: esperá a que termine el cálculo o activá el sumario por zona.</p>;
  }
  return (
    <div className={`decision-journal__review is-${review.status}`} role="group" aria-label={review.status === 'review' ? 'Conviene revisar esta decisión' : 'Decisión vigente'}>
      <p>
        <Badge tone={review.status === 'review' ? 'warn' : 'ok'}>{review.status === 'review' ? 'Revisar' : 'Vigente'}</Badge>{' '}
        {review.status === 'review' ? 'Cambió algo desde que se decidió.' : 'Nada relevante cambió desde que se decidió.'}
        {reviewedAt && <span className="decision-journal__meta"> · Revisada el {dateFormat.format(new Date(reviewedAt))}</span>}
      </p>
      {review.reasons.length > 0 && <ul>{review.reasons.map((reason, i) => <li key={i}>{reason.text}</li>)}</ul>}
      {review.metrics.length > 0 && (
        <table className="decision-journal__metrics">
          <caption>Evidencia original y resultado actual</caption>
          <thead><tr><th scope="col">Métrica</th><th scope="col">Al decidir</th><th scope="col">Ahora</th></tr></thead>
          <tbody>
            {review.metrics.map(m => (
              <tr key={m.id} className={m.drifted ? 'is-drifted' : undefined}>
                <th scope="row">{m.label} <small>{m.unit}</small></th>
                <td className="num">{formatNumber(m.then, { digits: m.digits })}</td>
                <td className="num">{formatNumber(m.now, { digits: m.digits })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {review.status === 'review' && <div><Button size="sm" variant="secondary" disabled={!canRebase} title={waitHint} onClick={onRebase}>Marcar como revisada</Button></div>}
    </div>
  );
}
