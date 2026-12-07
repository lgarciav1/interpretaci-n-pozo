/**
 * Panel «¿Qué tendría que pasar?» (docs/decisiones/0104). Para cada conclusión de una zona busca la combinación de
 * parámetros más plausible que la daría vuelta y mide esa distancia en σ (la incertidumbre típica de cada parámetro).
 * También busca objetivos: se arrastra el marcador al valor deseado y la app devuelve los parámetros.
 *
 * El trabajo corre en el worker dedicado (`useRobustnessJob`); los resultados quedan en un store de sesión por zona
 * (`./store`) y el margen de la conclusión más frágil se publica para la Cabina de defensa (`app/views/zoneMargins`).
 * Nada toca la interpretación: «Abrir como escenario» la compara aparte en el Asistente.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { sameContext } from '../../core/engine/context';
import { zoneMetrics } from '../../core/robustness/metrics';
import type { RobustnessDim, TargetMetric } from '../../core/robustness/types';
import { conclusionsJob, targetJob, zoneRobustnessSetup, type ZoneRobustnessSetup } from '../../app/robustness/setup';
import { robustnessClient, useRobustnessJob } from '../../app/robustness/useRobustnessJob';
import { entryContext } from '../../app/preparation/data';
import { selectActiveEntry, useProject } from '../../app/store/project';
import { useResults } from '../../app/store/results';
import { useUi } from '../../app/store/ui';
import { useViewer } from '../../app/store/viewer';
import { clearZoneMargin, publishZoneMargin, useZoneMargins } from '../../app/views/zoneMargins';
import { registry } from '..';
import { Badge, Button, Callout, Checkbox, EmptyState, IconButton, NumberField, Popover, Section, Select, Spinner } from '../../ui';
import { createDeferredSearch, type DeferredSearch } from './deferredSearch';
import { OutcomeCard } from './OutcomeCard';
import {
  EXCLUDED_REASON,
  SIGMA_HELP,
  TARGET_VIEWS,
  clampTo,
  defaultTarget,
  dimDetail,
  metricValue,
  pickDefaultZone,
  summaryText,
  targetDomain,
  targetView,
  fixedCondition,
  weakestOutcome,
  zoneMarginOf,
} from './present';
import { saveAnalysis, saveTarget, setDraft, setUnchecked, useWhatItTakes, zoneKey } from './store';
import { TargetBar } from './TargetBar';
import './what-it-takes.css';

export const WHAT_IT_TAKES_PANEL_ID = 'what-it-takes';

const KEY_SEARCH_DELAY_MS = 700;

export function WhatItTakesPanel() {
  const entry = useProject(selectActiveEntry);
  const result = useResults((s) => s.result);
  const editingZoneId = useUi((s) => s.editingZoneId);
  const visible = useViewer((s) => s.visible);
  const focus = useZoneMargins((s) => s.focus);
  const analyses = useWhatItTakes((s) => s.analyses);
  const targets = useWhatItTakes((s) => s.targets);
  const uncheckedMap = useWhatItTakes((s) => s.unchecked);
  const drafts = useWhatItTakes((s) => s.draft);
  const job = useRobustnessJob();
  const { state } = job;
  const [chosenZone, setChosenZone] = useState<string | null>(null);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [sigmaHelp, setSigmaHelp] = useState(false);
  const sigmaRef = useRef<HTMLButtonElement>(null);
  /** Lo vigente en el último render, para la búsqueda diferida (no usar valores de un render viejo). */
  const latest = useRef<{ key: string; search: (v: number) => void }>({ key: '', search: () => {} });
  const deferred = useRef<DeferredSearch | null>(null);
  deferred.current ??= createDeferredSearch(
    KEY_SEARCH_DELAY_MS,
    (_key, v) => latest.current.search(v),
    () => {
      const st = robustnessClient.getState();
      return { key: latest.current.key, busy: st.status === 'running' && st.spec.task.kind === 'conclusions' };
    },
  );
  /** Condición (parámetros fijos) con la que se lanzó cada análisis, para el chip de la Cabina. */
  const jobConditions = useRef(new Map<string, string | null>());

  const wellId = entry?.well.id ?? null;
  const zones = useMemo(() => [...(entry?.interpretation.zones ?? [])].sort((a, b) => a.top - b.top), [entry?.interpretation.zones]);

  // Pedido de la Cabina («Margen 1,4 σ» → abrir en esa zona).
  const focusSeq = useRef(focus?.seq ?? 0);
  useEffect(() => {
    if (focus && focus.seq !== focusSeq.current) {
      focusSeq.current = focus.seq;
      if (focus.wellId === wellId) setChosenZone(focus.zoneId);
    }
  }, [focus, wellId]);
  // Al montar con un pedido pendiente reciente (el chip abre el panel y pide la zona en el mismo gesto).
  useEffect(() => {
    const f = useZoneMargins.getState().focus;
    if (f && f.wellId === wellId) setChosenZone(f.zoneId);
  }, [wellId]);

  const fallbackZone = useMemo(() => {
    if (!entry) return null;
    const outputs = result && result.wellId === entry.well.id ? result.outputs : [];
    const payOf = (id: string) => {
      const z = zones.find((x) => x.id === id);
      const m = z ? zoneMetrics(outputs, z) : null;
      return m ? m[0]! : NaN;
    };
    return pickDefaultZone(zones, payOf, editingZoneId, visible);
    // La ventana del visor solo cuenta al abrir: no saltar de zona mientras se navega el perfil.
  }, [entry?.well.id, result, zones, editingZoneId]);
  const zoneId = chosenZone && zones.some((z) => z.id === chosenZone) ? chosenZone : fallbackZone;
  const zone = zones.find((z) => z.id === zoneId) ?? null;
  const zKey = wellId && zoneId ? zoneKey(wellId, zoneId) : '';

  const setup: ZoneRobustnessSetup | null = useMemo(() => {
    if (!entry || !zoneId) return null;
    try {
      return zoneRobustnessSetup(entry, result, zoneId);
    } catch {
      return null;
    }
  }, [entry, result, zoneId]);

  const unchecked = useMemo(() => new Set(uncheckedMap[zKey] ?? []), [uncheckedMap, zKey]);
  const keys = setup && unchecked.size > 0 ? setup.catalog.dims.filter((d) => !unchecked.has(d.key)).map((d) => d.key) : undefined;
  const nActive = setup ? setup.catalog.dims.length - setup.catalog.dims.filter((d) => unchecked.has(d.key)).length : 0;

  // Guardar los trabajos terminados (o cancelados) en la sesión; publicar el margen para la Cabina.
  const savedJob = useRef<string | null>(null);
  useEffect(() => {
    if (state.status !== 'done' && state.status !== 'cancelled') return;
    if (savedJob.current === state.jobId) return;
    savedJob.current = state.jobId;
    const { spec } = state;
    if (spec.task.kind === 'conclusions') {
      saveAnalysis({ jobId: state.jobId, wellId: state.wellId, zoneId: spec.zoneId, status: state.status, conclusions: spec.task.conclusions, outcomes: state.outcomes, dims: spec.dims, screen: state.screen, context: state.context });
      // El chip de la Cabina refleja siempre el último análisis: sin «más frágil» válida (o cancelado), se borra.
      const margin = state.status === 'done' ? zoneMarginOf(state.outcomes) : null;
      if (margin) publishZoneMargin({ wellId: state.wellId, zoneId: spec.zoneId, ...margin, condition: jobConditions.current.get(state.jobId) ?? null, context: state.context, panelId: WHAT_IT_TAKES_PANEL_ID });
      else clearZoneMargin(state.wellId, spec.zoneId);
    } else {
      const r = spec.task.request;
      saveTarget({ jobId: state.jobId, wellId: state.wellId, zoneId: spec.zoneId, metric: r.metric, target: r.target, status: state.status, outcome: state.outcomes[0] ?? null, dims: spec.dims, context: state.context });
    }
  }, [state]);

  // Cambiar de zona o de pozo descarta la búsqueda diferida pendiente; desmontar, también.
  useEffect(() => deferred.current?.cancel(), [zKey]);
  useEffect(() => () => deferred.current?.cancel(), []);

  // Objetivo: métrica y valor (por zona, en la sesión).
  const draft = drafts[zKey];
  const metric: TargetMetric = draft?.metric ?? 'netPay';
  const metrics = setup?.metrics ?? null;
  const domain = metrics ? targetDomain(metric, metrics) : { min: 0, max: 1 };
  const targetValue = draft ? clampTo(draft.target, domain.min, domain.max) : metrics ? defaultTarget(metric, metrics) : 0;

  if (!entry) return <EmptyState size="sm" icon="sigma" title="Sin pozo" description="Cargá un pozo para ver qué tendría que pasar para cambiar cada conclusión." />;
  if (zones.length === 0 || !zone || !zoneId || !wellId) return <EmptyState size="sm" icon="sigma" title="Sin zonas" description="Definí zonas: las conclusiones se analizan por zona." />;

  const running = state.status === 'running';
  const runningHere = running && state.wellId === wellId && state.spec.zoneId === zoneId;
  const runningKind = running ? state.spec.task.kind : null;
  const ctx = setup ? entryContext(entry) : null;
  const isStale = (c: Parameters<typeof sameContext>[0] | null) => !c || !ctx || !sameContext(c, ctx);

  const stored = analyses[zKey] ?? null;
  const liveAnalysis = runningHere && runningKind === 'conclusions' && state.spec.task.kind === 'conclusions' ? state : null;
  // En vivo también: si la interpretación cambia mientras corre, el «de → a» parte de una base vieja.
  const analysisStale = liveAnalysis ? job.stale || isStale(liveAnalysis.context) : stored ? isStale(stored.context) : false;
  const storedTarget = targets[zKey] ?? null;
  const liveTarget = runningHere && runningKind === 'target' ? state : null;
  const targetStale = liveTarget ? job.stale || isStale(liveTarget.context) : storedTarget ? isStale(storedTarget.context) : false;
  const jobError = state.status === 'error' && state.wellId === wellId && state.spec.zoneId === zoneId ? state.error : null;

  const cutoffKeys = setup ? setup.catalog.dims.filter((d) => d.moduleIds.some((id) => registry.get(id)?.category === 'cutoffs')).map((d) => d.key) : [];
  const cutoffsFixed = cutoffKeys.length > 0 && cutoffKeys.every((k) => unchecked.has(k));
  const analyze = () => {
    deferred.current?.cancel();
    if (!setup) return;
    const fixed = setup.catalog.dims.filter((d) => unchecked.has(d.key)).map((d) => d.key);
    const id = job.run(conclusionsJob(setup, undefined, undefined, keys));
    if (id) jobConditions.current.set(id, fixedCondition(fixed, cutoffKeys));
  };
  const search = (v: number, m: TargetMetric = metric) => {
    deferred.current?.cancel();
    if (!setup) return;
    if (running && runningKind === 'conclusions') return;
    try {
      const spec = targetJob(setup, m, v, undefined, keys);
      setTargetError(null);
      job.run(spec);
    } catch (e) {
      setTargetError(e instanceof Error ? e.message : String(e));
    }
  };
  const changeTarget = (v: number) => setDraft(zKey, metric, v);
  latest.current = { key: zKey, search: (v) => search(v) };
  const keySearch = (v: number) => deferred.current?.schedule(zKey, v);
  const changeMetric = (m: TargetMetric) => {
    deferred.current?.cancel();
    if (!metrics) return;
    setDraft(zKey, m, defaultTarget(m, metrics));
  };
  const toggleDim = (key: string, on: boolean) => {
    const next = new Set(unchecked);
    if (on) next.delete(key);
    else next.add(key);
    setUnchecked(zKey, [...next]);
  };
  // Tarjetas de conclusiones: en vivo mientras corre, o las guardadas.
  const conclusions = liveAnalysis && liveAnalysis.spec.task.kind === 'conclusions' ? liveAnalysis.spec.task.conclusions : stored?.conclusions ?? [];
  const outcomes = liveAnalysis ? liveAnalysis.outcomes : stored?.outcomes ?? [];
  const dimsForCards: readonly RobustnessDim[] = liveAnalysis ? liveAnalysis.spec.dims : stored?.dims ?? [];
  const finished = !liveAnalysis && stored !== null;
  const screen = liveAnalysis?.screen ?? stored?.screen ?? null;
  const inactive = new Set((screen ?? []).filter((s) => !s.active).map((s) => s.key));
  const weak = finished && stored?.status === 'done' ? weakestOutcome(outcomes) : null;

  const progress = liveAnalysis
    ? { done: liveAnalysis.outcomes.length, total: conclusions.length, evaluations: liveAnalysis.progress?.evaluations ?? 0 }
    : null;

  return (
    <div className="wit" data-testid="robustness-panel">
      <div className="wit-bar">
        <label className="wit-bar__zone">
          <span>Zona</span>
          <Select
            size="sm"
            aria-label="Zona a analizar"
            data-testid="robustness-zone"
            value={zoneId}
            options={zones.map((z) => ({ value: z.id, label: z.name }))}
            onChange={(id) => setChosenZone(id)}
          />
        </label>
        {running ? (
          <Button size="sm" variant="secondary" icon="x" onClick={() => job.cancel()} data-testid="robustness-cancel">
            Cancelar
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon="play" onClick={analyze} disabled={!setup || nActive === 0} data-testid="robustness-analyze" title={!setup ? 'Esperando el cálculo vigente del pozo' : undefined}>
            {stored ? 'Volver a analizar' : 'Analizar'}
          </Button>
        )}
        <IconButton
          ref={sigmaRef}
          icon="help"
          size="sm"
          className="wit-bar__help"
          label="¿Qué es σ?"
          aria-expanded={sigmaHelp}
          pressed={sigmaHelp}
          onClick={() => setSigmaHelp((o) => !o)}
          data-testid="robustness-sigma-help"
        />
        <Popover open={sigmaHelp} anchorRef={sigmaRef} onClose={() => setSigmaHelp(false)} label="Qué es σ" width={300} align="end">
          <div className="wit-help">
            <p>{SIGMA_HELP}</p>
            <p>Menos de 1 σ: frágil · de 1 a 2 σ: moderada · más de 2 σ: robusta.</p>
          </div>
        </Popover>
      </div>

      {progress && (
        <div className="wit-progress" role="status" aria-live="polite">
          <div className="wit-progress__bar">
            <span style={{ width: `${((progress.done + 0.5) / Math.max(1, progress.total)) * 100}%` }} />
          </div>
          <span className="wit-progress__text num">
            {state.status === 'running' && !state.base ? 'Preparando el motor y descartando parámetros que no mueven la zona…' : `Conclusión ${Math.min(progress.done + 1, progress.total)} de ${progress.total} · ${progress.evaluations} pruebas`}
          </span>
        </div>
      )}

      <div className="wit-body">
        {!setup && (
          <p className="wit-wait">
            <Spinner size={12} /> Esperando el cálculo vigente del pozo…
          </p>
        )}

        {jobError && (
          <Callout tone="error" title="No se pudo analizar">
            {jobError}
          </Callout>
        )}

        {analysisStale && (
          <Callout tone="warn" title="Desactualizado" actions={<Button size="sm" variant="secondary" icon="refresh" onClick={analyze} disabled={!setup}>Volver a analizar</Button>}>
            La interpretación cambió desde este análisis: los valores de partida ya no son los vigentes.
          </Callout>
        )}

        <Section title="Conclusiones" meta={conclusions.length > 0 ? undefined : 'Por zona'}>
          {finished && stored?.status === 'done' && (
            <p className={`wit-summary${weak?.robustness ? ` wit-summary--${weak.robustness}` : ''}`} data-testid="robustness-summary">
              {summaryText(zone.name, outcomes)}
            </p>
          )}
          {conclusions.length === 0 ? (
            <p className="wit-empty">
              {setup && setup.conclusions.length === 0
                ? 'La zona no tiene conclusiones para analizar (sin datos de espesor útil).'
                : `Analizá la zona ${zone.name} para ver cuánto habría que equivocarse para cambiar cada conclusión.`}
              {setup && setup.conclusions.length > 0 && (
                <span className="wit-empty__list">
                  {setup.conclusions.map((c) => (
                    <span key={c.id}>{c.text}</span>
                  ))}
                </span>
              )}
            </p>
          ) : (
            <ol className="wit-cards">
              {conclusions.map((c, i) => (
                <OutcomeCard
                  key={c.id}
                  kind="conclusion"
                  text={c.text}
                  outcome={outcomes.find((o) => o.index === i) ?? null}
                  running={liveAnalysis && i === liveAnalysis.outcomes.length ? { evaluations: liveAnalysis.progress?.evaluations ?? 0 } : null}
                  skipped={stored?.status === 'cancelled' && !liveAnalysis}
                  dims={dimsForCards}
                  wellId={wellId}
                  zoneId={zoneId}
                  zoneName={zone.name}
                  stale={analysisStale}
                />
              ))}
            </ol>
          )}
        </Section>

        <Section title="Buscar un objetivo" meta="Arrastrá el marcador al valor que querés">
          <div className="wit-target" data-testid="robustness-target">
            <div className="wit-target__controls">
<label className="wit-bar__zone">
                <span>Métrica</span>
                <Select
                  size="sm"
                  aria-label="Métrica del objetivo"
                  data-testid="robustness-target-metric"
                  value={metric}
                  options={TARGET_VIEWS.map((v) => ({ value: v.metric, label: v.short }))}
                  onChange={(m) => changeMetric(m as TargetMetric)}
                />
              </label>
            </div>
            {metrics && (
              <TargetBar
                metric={metric}
                base={metricValue(metrics, metric)}
                value={targetValue}
                domain={domain}
                disabled={running && runningKind === 'conclusions'}
                onChange={changeTarget}
                onRelease={(v) => search(v)}
                onKeyChange={keySearch}
              />
            )}
            <div className="wit-target__row">
              <NumberField
                size="sm"
                aria-label={`Objetivo de ${targetView(metric).short}`}
                value={targetValue}
                min={domain.min}
                max={domain.max}
                step={targetView(metric).step / 5}
                unit={targetView(metric).unit || undefined}
                width={84}
                onChange={(v) => changeTarget(v)}
                data-testid="robustness-target-input"
              />
              <Button size="sm" variant="secondary" icon="search" onClick={() => search(targetValue)} disabled={!setup || (running && runningKind === 'conclusions')} data-testid="robustness-target-search">
                Buscar
              </Button>
              {liveTarget && (
                <span className="wit-target__busy num">
                  <Spinner size={12} /> {liveTarget.progress?.evaluations ?? 0} pruebas
                </span>
              )}
            </div>
            {targetError && <p className="wit-target__error">{targetError}</p>}
            {targetStale && <p className="wit-card__note">Este resultado es de una interpretación anterior.</p>}
            {(liveTarget || storedTarget) && (
              <ol className="wit-cards">
                <OutcomeCard
                  kind="target"
                  text={liveTarget && liveTarget.spec.task.kind === 'target' ? liveTarget.spec.task.request.text : storedTarget?.outcome?.target?.text ?? ''}
                  outcome={liveTarget ? null : storedTarget?.outcome ?? null}
                  running={liveTarget ? { evaluations: liveTarget.progress?.evaluations ?? 0 } : null}
                  skipped={!liveTarget && storedTarget?.status === 'cancelled'}
                  dims={liveTarget ? liveTarget.spec.dims : storedTarget?.dims ?? []}
                  wellId={wellId}
                  zoneId={zoneId}
                  zoneName={zone.name}
                  stale={targetStale}
                />
              </ol>
            )}
          </div>
        </Section>

        {setup && (
          <Section
            title="Parámetros que se consideran"
            meta={`${nActive} de ${setup.catalog.dims.length}`}
            collapsible
            defaultOpen={false}
            data-testid="robustness-params"
          >
            <p className="wit-params__intro">
              Destildá los que quieras dejar fijos (por ejemplo, para preguntar qué haría falta sin tocar los cortes).
              {cutoffKeys.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const next = new Set(unchecked);
                    for (const k of cutoffKeys) (cutoffsFixed ? next.delete(k) : next.add(k));
                    setUnchecked(zKey, [...next]);
                  }}
                >
                  {cutoffsFixed ? 'Soltar los cortes' : 'Dejar fijos los cortes'}
                </Button>
              )}
            </p>
            <ul className="wit-params">
              {setup.catalog.dims.map((d) => (
                <li key={d.key} className={`wit-param${inactive.has(d.key) ? ' is-inactive' : ''}`}>
                  <Checkbox
                    checked={!unchecked.has(d.key)}
                    onChange={(on) => toggleDim(d.key, on)}
                    label={
                      <span className="wit-param__label">
                        {d.label}
                        {d.scope === 'global' && (
                          <Badge tone="warn" variant="outline" title="Parámetro de todo el pozo">
                            pozo
                          </Badge>
                        )}
                        {inactive.has(d.key) && (
                          <Badge tone="neutral" variant="outline" title="Probado a ±2 σ, no cambió ninguna métrica de la zona: no entró en la búsqueda">
                            no mueve la zona
                          </Badge>
                        )}
                      </span>
                    }
                    description={<span className="num">{dimDetail(d)}</span>}
                  />
                </li>
              ))}
            </ul>
            {setup.catalog.excluded.length > 0 && (
              <>
                <p className="wit-params__subhead">Quedan afuera</p>
                <ul className="wit-excluded">
                  {setup.catalog.excluded.map((x, _i, all) => (
                    <li key={x.key}>
                      <span>
                        {x.label}
                        {/* Rótulos repetidos («Método»): se aclara de qué módulo es cada uno. */}
                        {all.some((y) => y !== x && y.label === x.label) && x.moduleIds.length > 0 && (
                          <span className="wit-excluded__module"> · {x.moduleIds.map((id) => registry.get(id)?.name ?? id).join(', ')}</span>
                        )}
                      </span>
                      <span className="wit-excluded__why">{EXCLUDED_REASON[x.reason]}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
