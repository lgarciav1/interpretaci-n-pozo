/**
 * Pestaña Escenarios del Asistente (docs/decisiones/0098). Combina métodos, parámetros y cutoffs por zona en
 * escenarios temporales, los calcula en el motor aislado y los compara con la interpretación vigente: Sw, neto pay,
 * volumen y tramos donde cambia la clasificación. Confirmar guarda un snapshot previo, aplica el escenario en un solo
 * paso de deshacer y abre la bitácora precargada para que el intérprete escriba la justificación.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ClientResult } from '../../../core/engine/client';
import type { SourceRef } from '../../../core/interpretation';
import type { ParamSpec, ParamValue } from '../../../core/params';
import { paramScope } from '../../../core/params';
import type { DecisionEntry } from '../../../core/state/decisionJournal';
import { makeId, type WellEntry } from '../../../core/state/project';
import { CLASS_LABEL, describeScenarioImpact, scenarioImpact, scenarioOutcome, type ScenarioImpact, type ZoneImpact } from '../../../core/state/scenarioImpact';
import type { CompareCell } from '../../../core/state/snapshotCompare';
import {
  applyScenarioRecipe,
  changeIdentity,
  changeProblems,
  CUTOFF_PARAM_KEYS,
  describeChange,
  effectiveChanges,
  effectiveParam,
  isCutoffKey,
  scenarioZoneIds,
  type ScenarioChange,
} from '../../../core/state/scenarios';
import { registry } from '../../../modules';
import { makeSelection, setPlotSelection } from '../../../plots/link';
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  Field,
  formatNumber,
  IconButton,
  NumberField,
  SegmentedControl,
  Select,
  Spinner,
  Switch,
  TextField,
  toast,
} from '../../../ui';
import { selectActiveEntry, useProject } from '../../store/project';
import { useUi } from '../../store/ui';
import { useTrendsUi } from '../../trends/store';
import { MAX_SCENARIOS, useScenarios, type ScenarioDraft } from './store';
import { useCurrentRun, useScenarioRun, type ScenarioRun } from './useScenarioRun';

const ALL = '#all';

/** Signo tipográfico y coma decimal. */
function signed(v: number, digits: number): string {
  const s = formatNumber(Math.abs(v), { digits });
  if (s === formatNumber(0, { digits })) return s;
  return `${v > 0 ? '+' : '−'}${s}`;
}

function Delta({ cell, digits, pct, unit = '' }: { cell: CompareCell; digits: number; pct?: boolean; unit?: string }) {
  if (cell.a === null && cell.b === null) return <span className="scn-cell__muted">—</span>;
  if (cell.a === null || cell.b === null) {
    return (
      <span className="scn-cell num">
        <span>{formatNumber(cell.a, { digits })} → {formatNumber(cell.b, { digits })}</span>
        <span className="scn-cell__delta">{cell.a === null ? 'sin dato antes' : 'sin dato después'}</span>
      </span>
    );
  }
  if (cell.sign === 0) {
    return (
      <span className="scn-cell num" title="Sin cambio">
        <span>{formatNumber(cell.b, { digits })}</span>
        <span className="scn-cell__delta">=</span>
      </span>
    );
  }
  const dir = cell.sign === 1 ? ' is-up' : ' is-down';
  return (
    <span className="scn-cell num">
      <span>
        {formatNumber(cell.a, { digits })} → {formatNumber(cell.b, { digits })}
        {unit}
      </span>
      <span className={`scn-cell__delta${dir}`}>
        {signed(cell.delta ?? 0, digits)}
        {pct && cell.pct !== null && ` (${signed(cell.pct, 1)} %)`}
      </span>
    </span>
  );
}

/** Opciones de parámetros (sin cutoffs) de los módulos que corrieron, agrupadas por módulo. */
function paramGroups(result: ClientResult | null) {
  const ran = new Set(result?.nodes.filter((n) => n.status === 'ok').map((n) => n.moduleId) ?? []);
  const groups = new Map<string, { label: string; options: { value: string; label: string }[] }>();
  for (const [key, { spec, moduleIds }] of registry.paramSpecs) {
    if (isCutoffKey(key)) continue;
    const moduleId = moduleIds.find((id) => ran.has(id));
    if (!moduleId) continue;
    const label = registry.get(moduleId)?.name ?? moduleId;
    const group = groups.get(moduleId) ?? { label, options: [] };
    group.options.push({ value: key, label: spec.label });
    groups.set(moduleId, group);
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

function sourceKey(ref: SourceRef | undefined): string {
  return !ref ? '' : ref.kind === 'curve' ? `curve:${ref.curveId}` : `module:${ref.moduleId}`;
}

function sourceName(ref: SourceRef): string {
  return ref.kind === 'curve' ? `Curva medida ${ref.curveId}` : (registry.get(ref.moduleId)?.name ?? ref.moduleId);
}

type EditorKind = 'cutoff' | 'param' | 'method';

function ChangeEditor({ entry, result, scenario }: { entry: WellEntry; result: ClientResult | null; scenario: ScenarioDraft }) {
  const [open, setOpen] = useState(scenario.changes.length === 0);
  if (!open) {
    return (
      <div>
        <Button size="sm" variant="secondary" icon="plus" onClick={() => setOpen(true)}>
          Agregar cambio
        </Button>
      </div>
    );
  }
  return <ChangeForm entry={entry} result={result} scenario={scenario} onDone={scenario.changes.length > 0 ? () => setOpen(false) : undefined} />;
}

function ChangeForm({ entry, result, scenario, onDone }: { entry: WellEntry; result: ClientResult | null; scenario: ScenarioDraft; onDone?: () => void }) {
  const zones = entry.interpretation.zones;
  const [kind, setKind] = useState<EditorKind>('cutoff');
  const [key, setKey] = useState<string>('swCutoff');
  const [zoneId, setZoneId] = useState<string>(scenario.focusZoneId ?? ALL);
  const [value, setValue] = useState<ParamValue | null>(null);
  const [port, setPort] = useState('');
  const [source, setSource] = useState('');

  const groups = useMemo(() => paramGroups(result), [result]);
  const ports = useMemo(
    () => Object.entries(result?.candidates ?? {}).filter(([, list]) => list.length > 1).map(([p]) => p).sort(),
    [result],
  );
  const spec: ParamSpec | undefined = kind === 'method' ? undefined : registry.paramSpecs.get(key)?.spec;
  const zoned = spec ? paramScope(spec) === 'zone' : false;
  const zone = zoned && zoneId !== ALL ? zoneId : null;
  const current = spec ? effectiveParam(entry.interpretation, key, zone, registry) : undefined;
  const shown = value ?? current ?? (spec?.default as ParamValue | undefined);

  // Al cambiar de parámetro o de zona se parte del valor vigente.
  useEffect(() => setValue(null), [key, zone, kind]);
  useEffect(() => {
    if (kind === 'cutoff' && !isCutoffKey(key)) setKey('swCutoff');
    if (kind === 'param' && (isCutoffKey(key) || !registry.paramSpecs.has(key))) setKey(groups[0]?.options[0]?.value ?? '');
  }, [kind, key, groups]);
  const activePort = port && ports.includes(port) ? port : (ports[0] ?? '');
  const candidates = result?.candidates[activePort] ?? [];
  const currentSource = result?.sources[activePort];
  const chosenSource = source && candidates.some((c) => sourceKey(c) === source) ? source : (candidates.find((c) => sourceKey(c) !== sourceKey(currentSource)) ? sourceKey(candidates.find((c) => sourceKey(c) !== sourceKey(currentSource))) : '');

  const add = () => {
    let change: ScenarioChange | null = null;
    if (kind === 'method') {
      const ref = candidates.find((c) => sourceKey(c) === chosenSource);
      if (activePort && ref) change = { kind: 'source', port: activePort, source: ref };
    } else if (spec && shown !== undefined) {
      change = { kind: 'param', key, zoneId: zone, value: shown };
    }
    if (!change) return;
    const problems = changeProblems(change, entry.interpretation, registry);
    if (problems.length) {
      toast({ title: 'No se puede agregar el cambio', description: problems[0], tone: 'warn' });
      return;
    }
    useScenarios.getState().upsert(scenario.id, change);
    onDone?.();
  };

  const zoneOptions = [{ value: ALL, label: 'Todo el pozo' }, ...zones.map((z) => ({ value: z.id, label: `Zona ${z.name}` }))];
  const cutoffOptions = CUTOFF_PARAM_KEYS.map((k) => ({ value: k, label: registry.paramSpecs.get(k)?.spec.label ?? k }));

  return (
    <div className="scn-editor" aria-label="Agregar un cambio al escenario" role="group">
      <SegmentedControl<EditorKind>
        size="sm"
        block
        aria-label="Tipo de cambio"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'cutoff', label: 'Cutoff' },
          { value: 'param', label: 'Parámetro' },
          { value: 'method', label: 'Método', disabled: ports.length === 0 },
        ]}
      />
      {kind === 'method' ? (
        <div className="scn-editor__row">
          <Field label="Curva" htmlFor="scn-port">
            <Select id="scn-port" size="sm" block value={activePort} onChange={(v) => { setPort(v); setSource(''); }} options={ports.map((p) => ({ value: p, label: p }))} />
          </Field>
          <Field label="Método" htmlFor="scn-source">
            <Select
              id="scn-source"
              size="sm"
              block
              value={chosenSource}
              onChange={setSource}
              options={candidates.map((c) => ({ value: sourceKey(c), label: `${sourceName(c)}${sourceKey(c) === sourceKey(currentSource) ? ' (vigente)' : ''}` }))}
            />
          </Field>
        </div>
      ) : (
        <div className="scn-editor__row">
          <Field label={kind === 'cutoff' ? 'Cutoff' : 'Parámetro'} htmlFor="scn-key">
            {kind === 'cutoff' ? (
              <Select id="scn-key" size="sm" block value={key} onChange={setKey} options={cutoffOptions} />
            ) : (
              <Select id="scn-key" size="sm" block value={key} onChange={setKey} groups={groups} />
            )}
          </Field>
          <Field label="Ámbito" htmlFor="scn-zone">
            <Select id="scn-zone" size="sm" block value={zoned ? zoneId : ALL} disabled={!zoned} onChange={setZoneId} options={zoned ? zoneOptions : [{ value: ALL, label: 'Todo el pozo' }]} />
          </Field>
          <Field label="Valor" htmlFor="scn-value" hint={current !== undefined ? `Vigente: ${typeof current === 'number' ? formatNumber(current, { significant: 4 }) : typeof current === 'boolean' ? (current ? 'sí' : 'no') : (spec?.type === 'enum' ? spec.options.find((o) => o.value === current)?.label ?? current : current)}` : undefined}>
            {spec?.type === 'number' ? (
              <NumberField
                id="scn-value"
                size="sm"
                value={typeof shown === 'number' ? shown : spec.default}
                onChange={setValue}
                min={spec.min}
                max={spec.max}
                {...(spec.step !== undefined ? { step: spec.step } : {})}
                {...(spec.scale ? { scale: spec.scale } : {})}
                unit={spec.unit && spec.unit !== 'unitless' ? spec.unit : undefined}
              />
            ) : spec?.type === 'enum' ? (
              <Select id="scn-value" size="sm" block value={String(shown)} onChange={setValue} options={spec.options} />
            ) : spec?.type === 'boolean' ? (
              <Switch checked={shown === true} onChange={setValue} label={shown ? 'Sí' : 'No'} />
            ) : (
              <span className="scn-cell__muted">—</span>
            )}
          </Field>
        </div>
      )}
      <div className="scn-editor__actions">
        <Button size="sm" icon="plus" onClick={add} disabled={kind === 'method' ? !chosenSource : !spec}>
          Agregar al escenario
        </Button>
        {onDone && (
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancelar
          </Button>
        )}
      </div>
    </div>
  );
}

function useImpact(entry: WellEntry, current: ScenarioRun, run: ScenarioRun | null): { impact: ScenarioImpact | null; problem: string | null } {
  return useMemo(() => {
    if (current.status !== 'ready' || run?.status !== 'ready') return { impact: null, problem: null };
    if (current.well.depth.values.length !== run.well.depth.values.length) {
      return { impact: null, problem: 'El escenario usa otro índice de profundidad que la interpretación vigente.' };
    }
    return {
      impact: scenarioImpact({
        depth: current.well.depth.values,
        zones: entry.interpretation.zones,
        wellCurves: current.well.curves,
        before: current.result,
        after: run.result,
      }),
      problem: null,
    };
  }, [entry.interpretation.zones, current, run]);
}

function volumeCell(z: ZoneImpact, impact: ScenarioImpact): { cell: CompareCell; unit: string } | null {
  if (impact.hasOil && (z.ooip.a || z.ooip.b)) return { cell: z.ooip, unit: ' MMbbl' };
  if (impact.hasGas) return { cell: z.ogip, unit: ' Bcf' };
  if (impact.hasOil) return { cell: z.ooip, unit: ' MMbbl' };
  return null;
}

function ImpactView({ depth, scenario, impact }: { depth: Float64Array; scenario: ScenarioDraft; impact: ScenarioImpact }) {
  const presenting = useUi((s) => s.presenting);
  const focus = scenario.focusZoneId;
  const zoneRows = focus ? impact.zones.filter((z) => z.key === focus) : impact.zones;
  const rows = [...zoneRows, ...(impact.total && !focus ? [impact.total] : [])];
  const runs = impact.runs.filter((r) => !focus || r.zoneId === focus);
  const shownRuns = runs.slice(0, 12);
  const volume = impact.hasOil || impact.hasGas;

  const highlight = () => {
    const mask = new Uint8Array(impact.mask.length);
    for (const r of runs) mask.fill(1, r.start, r.end);
    const sel = makeSelection('assistant', depth, mask, { kind: 'filter', label: `Cambia la clasificación · ${scenario.name}` });
    if (!sel || !runs.length) {
      toast({ title: 'La clasificación no cambia', tone: 'info' });
      return;
    }
    setPlotSelection(sel);
    goTo(runs[0]!.top, runs[runs.length - 1]!.base);
    toast({ title: `${runs.length} tramo(s) resaltados`, description: 'Cambia la clasificación en el perfil.', tone: 'ok' });
  };

  return (
    <>
      <div className="assistant__table-wrap">
        <table className="assistant__table scn-table" data-testid="scenario-impact">
          <caption className="assistant__table-caption">Vigente → escenario, y debajo la diferencia</caption>
          <thead>
            <tr>
              <th scope="col">Zona</th>
              <th scope="col" className="is-num">Espesor útil (m)</th>
              <th scope="col" className="is-num" title="Media del pay ponderada por volumen poral (h·φ), como el sumario">Sw pay</th>
              <th scope="col" className="is-num" title="Media de toda la zona ponderada por espesor, sobre las muestras con dato">Sw zona</th>
              {volume && <th scope="col" className="is-num">{impact.hasOil ? 'Petróleo' : 'Gas'} in situ</th>}
              <th scope="col" className="is-num">Reclasif. (m)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((z) => {
              const vol = volumeCell(z, impact);
              const pick = () => !z.total && useScenarios.getState().setFocus(scenario.id, focus === z.key ? null : z.key);
              return (
                <tr
                  key={z.key}
                  className={z.total ? 'is-total' : 'is-clickable'}
                  tabIndex={z.total ? undefined : 0}
                  aria-label={z.total ? undefined : focus === z.key ? `Ver todas las zonas` : `Destacar la zona ${z.name}`}
                  onClick={z.total ? undefined : pick}
                  onKeyDown={z.total ? undefined : (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}
                >
                  <td>{z.total ? 'Total' : z.name}</td>
                  <td className="is-num"><Delta cell={z.netPay} digits={1} pct /></td>
                  <td className="is-num"><Delta cell={z.swPay} digits={3} /></td>
                  <td className="is-num"><Delta cell={z.swZone} digits={3} /></td>
                  {volume && <td className="is-num">{vol ? <Delta cell={vol.cell} digits={2} pct /> : '—'}</td>}
                  <td className="is-num">
                    <span className="scn-cell num">
                      <span>{formatNumber(z.changed, { digits: 1 })}</span>
                      {(z.payGained > 0 || z.payLost > 0) && (
                        <span className="scn-cell__delta">
                          {z.payGained > 0 && <span className="is-up">+{formatNumber(z.payGained, { digits: 1 })} pay</span>}
                          {z.payGained > 0 && z.payLost > 0 && ' '}
                          {z.payLost > 0 && <span className="is-down">−{formatNumber(z.payLost, { digits: 1 })} pay</span>}
                        </span>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {impact.missing && <Callout tone="warn">{impact.missing}</Callout>}
      <div className="scn-runs">
        <div className="scn-runs__head">
          <strong>Dónde cambia la clasificación</strong>
          <Button size="sm" variant="secondary" disabled={presenting || runs.length === 0} onClick={highlight}>
            Resaltar en el perfil
          </Button>
        </div>
        {runs.length === 0 ? (
          <p className="scn-muted">Ninguna muestra cambia de clase{focus ? ' en esta zona' : ''}.</p>
        ) : (
          <ul className="scn-runs__list" aria-label="Tramos que cambian de clase">
            {shownRuns.map((r) => (
              <li key={`${r.start}-${r.from}-${r.to}`}>
                <button type="button" className="scn-run" disabled={presenting} onClick={() => goTo(r.top, r.base)} aria-label={`Ir a ${formatNumber(r.top, { digits: 1 })}–${formatNumber(r.base, { digits: 1 })} m MD`}>
                  <span className="num">{formatNumber(r.top, { digits: 1 })}–{formatNumber(r.base, { digits: 1 })} m</span>
                  <span className="scn-run__class">
                    {CLASS_LABEL[r.from]} → <Badge tone={r.to === 'pay' ? 'ok' : r.from === 'pay' ? 'warn' : 'neutral'}>{CLASS_LABEL[r.to]}</Badge>
                  </span>
                  <span className="num scn-muted">{formatNumber(r.thickness, { digits: 1 })} m{focus ? '' : ` · ${r.zoneName}`}</span>
                </button>
              </li>
            ))}
            {runs.length > shownRuns.length && <li className="scn-muted">y {runs.length - shownRuns.length} tramo(s) más</li>}
          </ul>
        )}
      </div>
    </>
  );
}

function goTo(top: number, base: number) {
  const ui = useUi.getState();
  if (ui.workspace !== 'petrophysics') ui.set({ workspace: 'petrophysics', activeModuleId: null, activeStepId: null });
  if (ui.toolStringOpen) ui.set({ toolStringOpen: false });
  const pad = Math.max(2, (base - top) * 0.25);
  useTrendsUi.getState().requestRange(top - pad, base + pad);
}

/** Fila de la comparación entre escenarios: corre su propio escenario (en caché si ya se calculó). */
function CompareRow({ entry, scenario, current, zoneKey, active }: { entry: WellEntry; scenario: ScenarioDraft; current: ScenarioRun; zoneKey: string | null; active: boolean }) {
  const project = useProject((s) => s.project);
  const run = useScenarioRun(entry, scenario, project);
  const { impact, problem } = useImpact(entry, current, run);
  const row = impact ? (zoneKey ? impact.zones.find((z) => z.key === zoneKey) : impact.total ?? impact.zones[0]) : undefined;
  const vol = row && impact ? volumeCell(row, impact) : null;
  return (
    <tr className={active ? 'is-current is-clickable' : 'is-clickable'} tabIndex={0} aria-label={`Ver ${scenario.name}`} onClick={() => useScenarios.getState().select(scenario.id)} onKeyDown={(e) => { if (e.key === 'Enter') useScenarios.getState().select(scenario.id); }}>
      <td>{scenario.name}</td>
      {!scenario.changes.length ? (
        <td colSpan={4} className="scn-muted">Sin cambios</td>
      ) : problem || run?.status === 'error' ? (
        <td colSpan={4} className="scn-muted">{problem ?? (run?.status === 'error' ? run.message : '')}</td>
      ) : !row ? (
        <td colSpan={4}><Spinner size={12} /></td>
      ) : (
        <>
          <td className="is-num"><Delta cell={row.netPay} digits={1} pct /></td>
          <td className="is-num"><Delta cell={row.swZone} digits={3} /></td>
          <td className="is-num">{vol ? <Delta cell={vol.cell} digits={2} pct /> : '—'}</td>
          <td className="is-num num">{formatNumber(row.changed, { digits: 1 })}</td>
        </>
      )}
    </tr>
  );
}

export function ScenariosPanel({ entry }: { entry: WellEntry }) {
  const wellId = entry.well.id;
  const { scenarios, activeId, wellId: storeWell } = useScenarios();
  const project = useProject((s) => s.project);
  const presenting = useUi((s) => s.presenting);
  const list = storeWell === wellId ? scenarios : [];
  const scenario = list.find((s) => s.id === activeId) ?? list[0] ?? null;
  const current = useCurrentRun(entry);
  const result = current.status === 'ready' ? current.result : null;
  const run = useScenarioRun(entry, scenario, project);
  const { impact, problem } = useImpact(entry, current, run);
  const zones = entry.interpretation.zones;
  const ctx = { interpretation: entry.interpretation, registry, ...(result ? { currentSources: result.sources } : {}) };
  const pending = scenario ? effectiveChanges(entry.interpretation, scenario.changes, registry, result?.sources) : [];
  const focusZone = scenario?.focusZoneId ? zones.find((z) => z.id === scenario.focusZoneId) : undefined;

  const confirm = () => {
    if (!scenario || !impact) return;
    const name = scenario.name.trim() || 'Escenario sin nombre';
    const applied = { ...scenario, name };
    const evidence = scenario.changes.map((c) => describeChange(c, ctx)).join('\n');
    // Impacto completo (todas las zonas y el total): un método vale para todo el pozo aunque se destaque una zona.
    const impactText = describeScenarioImpact(impact);
    const outcome = scenarioOutcome(impact);
    const snapshotId = makeId('snap');
    const createdAt = new Date().toISOString();
    try {
      useProject.getState().commit(`Aplicar escenario «${name}»`, (p) => applyScenarioRecipe(p, wellId, applied, { registry, snapshotId, createdAt }).project);
    } catch (err) {
      toast({ title: 'No se pudo aplicar el escenario', description: err instanceof Error ? err.message : String(err), tone: 'error' });
      return;
    }
    const snapshot = useProject.getState().project.snapshots.find((s) => s.id === snapshotId);
    if (!snapshot) return;
    const zoneIds = scenarioZoneIds(scenario.changes);
    // Solo se asigna zona si todos los cambios son de esa zona.
    const zone = zoneIds?.length === 1 ? zones.find((z) => z.id === zoneIds[0]) : undefined;
    const draft: DecisionEntry = {
      id: makeId('decision'),
      createdAt,
      title: `Aplicar escenario «${name}»`,
      rationale: '',
      ...(zone ? { zoneId: zone.id, zoneLabel: zone.name.trim() || zone.id } : {}),
      snapshotId: snapshot.id,
      snapshotLabel: snapshot.name,
      evidence,
      impact: impactText,
      changes: scenario.changes.map((c) => ({ ...c })),
      ...(outcome.length ? { outcome } : {}),
    };
    useScenarios.getState().remove(scenario.id);
    useUi.getState().set({ decisionJournal: { draft } });
    toast({ title: 'Escenario aplicado', description: `Se guardó «${snapshot.name}». Podés deshacerlo con Ctrl+Z.`, tone: 'ok' });
  };

  const newScenario = () => useScenarios.getState().add(wellId, { focusZoneId: useUi.getState().editingZoneId ?? null });

  return (
    <div className="scn" data-testid="assistant-scenarios">
      <div className="scn__tabs" role="tablist" aria-label="Escenarios">
        {list.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === scenario?.id} className={`assistant__hist-chip${s.id === scenario?.id ? ' is-current' : ''}`} onClick={() => useScenarios.getState().select(s.id)}>
            {s.name}
          </button>
        ))}
        <Button size="sm" variant="ghost" icon="plus" disabled={list.length >= MAX_SCENARIOS} onClick={newScenario} title={list.length >= MAX_SCENARIOS ? `Hasta ${MAX_SCENARIOS} escenarios a la vez` : undefined}>
          Nuevo escenario
        </Button>
      </div>

      {!scenario ? (
        <EmptyState
          size="sm"
          icon="layers"
          title="Sin escenarios"
          description="Creá un escenario para comparar métodos, parámetros y cutoffs por zona sin modificar la interpretación."
          actions={<Button size="sm" variant="primary" icon="plus" onClick={newScenario}>Crear escenario</Button>}
        />
      ) : (
        <>
          <div className="scn__head">
            <TextField aria-label="Nombre del escenario" size="sm" block value={scenario.name} maxLength={80} onChange={(v) => useScenarios.getState().rename(scenario.id, v)} />
            <Select
              aria-label="Zona destacada"
              size="sm"
              value={scenario.focusZoneId ?? ALL}
              onChange={(v) => useScenarios.getState().setFocus(scenario.id, v === ALL ? null : v)}
              options={[{ value: ALL, label: 'Todas las zonas' }, ...zones.map((z) => ({ value: z.id, label: `Zona ${z.name}` }))]}
            />
            <IconButton icon="trash" size="sm" label={`Descartar ${scenario.name}`} onClick={() => useScenarios.getState().remove(scenario.id)} />
          </div>

          <section className="scn__block" aria-label="Cambios del escenario">
            {scenario.changes.length === 0 ? (
              <p className="scn-muted">Agregá al menos un cambio. El escenario se calcula aparte y la interpretación vigente no cambia.</p>
            ) : (
              <ul className="scn-changes">
                {scenario.changes.map((c) => {
                  const id = changeIdentity(c);
                  const stale = !pending.some((p) => changeIdentity(p) === id);
                  return (
                    <li key={id}>
                      <Badge tone="neutral" variant="outline">{c.kind === 'source' ? 'Método' : isCutoffKey(c.key) ? 'Cutoff' : 'Parámetro'}</Badge>
                      <span className="scn-changes__text">{describeChange(c, ctx)}{stale && <span className="scn-muted"> · igual al vigente</span>}</span>
                      <IconButton icon="x" size="sm" label="Quitar el cambio" onClick={() => useScenarios.getState().removeChange(scenario.id, id)} />
                    </li>
                  );
                })}
              </ul>
            )}
            <ChangeEditor key={scenario.id} entry={entry} result={result} scenario={scenario} />
          </section>

          {scenario.changes.length > 0 && (
            <section className="scn__block" aria-label="Impacto del escenario">
              <div className="scn-runs__head">
                <strong>Impacto frente a la interpretación vigente{focusZone ? ` · zona ${focusZone.name}` : ''}</strong>
                {(current.status === 'pending' || run?.status === 'pending') && (
                  <span className="scn-muted" role="status"><Spinner size={12} /> Calculando…</span>
                )}
              </div>
              {problem || run?.status === 'error' || current.status === 'error' ? (
                <Callout tone="warn" title="No se puede comparar">{problem ?? (run?.status === 'error' ? run.message : current.status === 'error' ? current.message : '')}</Callout>
              ) : impact ? (
                <ImpactView depth={current.status === 'ready' ? current.well.depth.values : entry.well.depth.values} scenario={scenario} impact={impact} />
              ) : null}
            </section>
          )}

          {list.length > 1 && (
            <section className="scn__block" aria-label="Comparación entre escenarios">
              <strong>Comparar escenarios · {focusZone ? `zona ${focusZone.name}` : 'total'}</strong>
              <div className="assistant__table-wrap">
                <table className="assistant__table scn-table">
                  <thead>
                    <tr>
                      <th scope="col">Escenario</th>
                      <th scope="col" className="is-num">Espesor útil (m)</th>
                      <th scope="col" className="is-num">Sw zona</th>
                      <th scope="col" className="is-num">Volumen</th>
                      <th scope="col" className="is-num">Reclasif. (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <CompareRow key={s.id} entry={entry} scenario={s} current={current} zoneKey={focusZone?.id ?? null} active={s.id === scenario.id} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="scn__foot">
            <small className="scn-muted">
              Confirmar guarda un snapshot del estado previo, aplica los cambios en un solo paso (Ctrl+Z) y abre la bitácora con los valores y el impacto.
            </small>
            <Button variant="primary" size="sm" disabled={presenting || !impact || pending.length === 0} onClick={confirm} data-testid="scenario-confirm">
              Confirmar escenario
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** Entrada para el dock: el pozo activo. */
export function ActiveScenariosPanel() {
  const entry = useProject(selectActiveEntry);
  return entry ? <ScenariosPanel entry={entry} /> : null;
}
