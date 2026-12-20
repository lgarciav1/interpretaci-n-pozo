/**
 * Panel derecho del modo Quick-look con exactamente 3 pestañas:
 * 1. Histogramas con cutoff (HistogramPanel + accesos rápidos GR/Vsh/φe/Sw + barra compacta de cutoffs).
 * 2. Saturación (sw-archie, sw-simandoux, sw-indonesia, r0, bvw-sh, movable-hc + rw-manual).
 * 3. Flags automáticos (4 indicadores automáticos con toggle individual + banderas de cutoffs).
 */
import { useMemo, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { portOf, type AnyModule } from '../../core/module';
import { setModuleEnabled } from '../../core/state/project';
import { layoutZones } from '../../core/well';
import { registry } from '../../modules';
import { SHARED_PARAMS } from '../../modules/sharedParams';
import { cutoffScope, normalizeCutoff, sharedParamValue } from '../../plots/cutoffs';
import { keyForRole, plotCurveOptions, zoneFilter } from '../../plots/data';
import { thicknessOf } from '../../plots/distribution/series';
import { HistogramPanel } from '../../plots/histogram/HistogramPanel';
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  IconButton,
  NumberField,
  SegmentedControl,
  Select,
  StatusDot,
  Switch,
  curveStyle,
  formatNumber,
  useResolvedTheme,
  type Tone,
} from '../../ui';
import { computedCurves, computedRoleCatalog } from '../computed';
import { ModulePanelView } from '../components/ModulePanelView';
import { readablePortName } from '../flow/portLabels';
import { limitInclude, plotIntervalOf, useWorkInterval } from '../interval/store';
import {
  chooseModuleSource,
  commitParamCutoff,
  commitPlotConfig,
  commitPlotParams,
  showHiddenTool,
  useEngineSources,
  usePlotConfig,
  usePlotContext,
} from '../plots/connect';
import { effectiveWell } from '../preparation/data';
import { selectActiveEntry, useProject } from '../store/project';
import { useResults } from '../store/results';
import { useUi } from '../store/ui';
import { toggleQuickLookSwModels } from './actions';
import {
  QUICK_LOOK_CUTOFF_FLAGS,
  QUICK_LOOK_HISTOGRAM_PRESETS,
  QUICK_LOOK_INDICATOR_META,
  QUICK_LOOK_SATURATION_GROUPS,
  QUICK_LOOK_TABS,
  summarizeFlagCurve,
  type QuickLookCutoffKey,
} from './model';
import { useQuickLook } from './store';
import './quickLook.css';

const GLOBAL_SCOPE = '@global';
const fmtNum = (v: number, digits = 2) => (Number.isFinite(v) ? formatNumber(v, { digits }) : '—');

/** Navegación por flechas / Inicio / Fin para un `role="radiogroup"` vertical. */
function handleRadioGroupKeyDown(e: ReactKeyboardEvent<HTMLElement>): void {
  const dir =
    e.key === 'ArrowDown' || e.key === 'ArrowRight'
      ? 1
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
        ? -1
        : e.key === 'Home'
          ? 'home'
          : e.key === 'End'
            ? 'end'
            : null;
  if (dir === null) return;
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'));
  if (radios.length === 0) return;
  const current = radios.findIndex((el) => el === document.activeElement);
  if (current < 0) return;
  const nextIndex =
    dir === 'home'
      ? 0
      : dir === 'end'
        ? radios.length - 1
        : (current + dir + radios.length) % radios.length;
  e.preventDefault();
  const target = radios[nextIndex]!;
  target.focus();
  target.click();
}

function moduleStatusInfo(
  m: AnyModule,
  result: ReturnType<typeof useResults.getState>['result'],
): { tone: Tone; text: string } {
  const n = result?.nodes.find((x) => x.moduleId === m.id);
  if (!n) return { tone: 'neutral', text: 'No corre' };
  if (n.status === 'ok') return { tone: 'ok', text: 'Calculado' };
  if (n.status === 'missing-input') return { tone: 'warn', text: 'Faltan entradas' };
  return { tone: 'error', text: n.status === 'error' ? 'Error' : 'Bloqueado' };
}

function NoWellState({ icon, title, description }: { icon: 'histogram' | 'droplet' | 'activity'; title: string; description: string }) {
  const setUi = useUi((s) => s.set);
  return (
    <div className="ql-panel__empty">
      <EmptyState
        size="sm"
        icon={icon}
        title={title}
        description={description}
        actions={
          <>
            <Button variant="primary" size="sm" icon="upload" onClick={() => setUi({ loadDialog: {} })}>
              Cargar pozo
            </Button>
            <Button size="sm" icon="table" onClick={() => setUi({ loadDialog: { source: 'tp' } })}>
              Usar datos del TP
            </Button>
          </>
        }
      />
    </div>
  );
}

function QuickLookHistogramTab() {
  const ctx = usePlotContext();
  const config = usePlotConfig('histogram');
  const sources = useEngineSources();
  const theme = useResolvedTheme();
  const editingZoneId = useUi((s) => s.editingZoneId);
  const cutoffsOpen = useQuickLook((s) => s.cutoffsOpen);
  const setQl = useQuickLook((s) => s.set);
  const intervalKey = useWorkInterval((s) => {
    const range = plotIntervalOf(s);
    return range ? `${range.top}|${range.base}` : '';
  });

  const cutoffsModule = registry.get('cutoffs') ?? null;

  const options = useMemo(() => (ctx ? plotCurveOptions(ctx) : []), [ctx]);
  const scope = useMemo(
    () => cutoffScope(config?.zones ?? [], ctx?.interpretation.zones ?? []),
    [config?.zones, ctx?.interpretation.zones],
  );
  const currentCurveKey = useMemo(
    () => (!ctx || !config ? null : (config.curve ?? keyForRole(ctx, 'GR') ?? options[0]?.value ?? null)),
    [ctx, config, options],
  );
  const filterInclude = useMemo(() => {
    if (!ctx || !config) return undefined;
    const base = zoneFilter(ctx.well.depth.values, ctx.interpretation.zones, config.zones).include;
    if (!intervalKey) return base;
    const [top, baseDepth] = intervalKey.split('|').map(Number);
    return limitInclude(ctx.well.depth.values, base, { top: top!, base: baseDepth! });
  }, [ctx, config, intervalKey]);
  const thickness = useMemo(() => (ctx ? thicknessOf(ctx.well) : null), [ctx]);
  const cutoffSummaries = useMemo(
    () =>
      QUICK_LOOK_CUTOFF_FLAGS.map((meta) => {
        const data = ctx?.computed.find((c) => c.active && c.port === meta.role)?.data;
        const summary = thickness ? summarizeFlagCurve(thickness, data, filterInclude) : null;
        return { ...meta, summary };
      }),
    [ctx, thickness, filterInclude],
  );

  if (!ctx || !config) {
    return (
      <NoWellState
        icon="histogram"
        title="Cargá un pozo para ver histogramas"
        description="Ajustá cutoffs arrastrando las líneas sobre GR, Vsh, φe y Sw en vivo."
      />
    );
  }

  const params = ctx.interpretation.params;
  const scopeLabel = scope.zoneId ? scope.label.replace(/^Cutoff\s+/i, '') : 'Global';
  const drawerScopeDiffers = cutoffsOpen && editingZoneId !== scope.zoneId;
  const drawerZoneName = editingZoneId
    ? (ctx.interpretation.zones.find((z) => z.id === editingZoneId)?.name ?? null)
    : null;

  const onPresetClick = (preset: (typeof QUICK_LOOK_HISTOGRAM_PRESETS)[number]) => {
    const k = keyForRole(ctx, preset.role);
    if (!k) return;
    if (preset.cutoffKey) {
      commitPlotConfig(
        'histogram',
        { curve: k, cutoffs: { ...config.cutoffs, [k]: true } },
        `Ver histograma y cutoff de ${preset.label}`,
      );
    } else {
      commitPlotConfig('histogram', { curve: k }, `Ver histograma de ${preset.label}`);
    }
  };

  const toggleCutoffsDrawer = () => {
    const next = !cutoffsOpen;
    if (next) useUi.getState().set({ editingZoneId: scope.zoneId });
    setQl({ cutoffsOpen: next });
  };

  const cutoffFields: readonly { key: QuickLookCutoffKey; label: string; digits: number }[] = [
    { key: 'vshCutoff', label: 'Vsh ≤', digits: 2 },
    { key: 'phiCutoff', label: 'φe ≥', digits: 3 },
    { key: 'swCutoff', label: 'Sw ≤', digits: 2 },
  ];

  return (
    <div className="ql-hist" data-testid="ql-histogram-tab">
      <div className="ql-hist-pills" role="group" aria-label="Curvas rápidas con cutoff" data-testid="ql-hist-pills">
        {QUICK_LOOK_HISTOGRAM_PRESETS.map((preset) => {
          const curveKey = keyForRole(ctx, preset.role);
          const selected = curveKey !== null && currentCurveKey === curveKey;
          const badgeText =
            preset.role === 'GR'
              ? `${fmtNum(sharedParamValue(params, 'grClean', scope.zoneId), 0)}–${fmtNum(sharedParamValue(params, 'grShale', scope.zoneId), 0)}`
              : `${preset.op} ${fmtNum(sharedParamValue(params, preset.cutoffKey!, scope.zoneId), preset.cutoffKey === 'phiCutoff' ? 3 : 2)}`;
          return (
            <button
              key={preset.role}
              type="button"
              className="ql-hist-pill"
              disabled={!curveKey}
              aria-pressed={selected}
              data-testid={`ql-hist-preset-${preset.role}`}
              title={
                curveKey
                  ? preset.cutoffKey
                    ? `Mostrar histograma de ${preset.label} con línea de cutoff arrastrable`
                    : 'Mostrar histograma de GR con líneas de arena limpia y arcilla'
                  : `${preset.label} todavía no está disponible en este pozo`
              }
              onClick={() => onPresetClick(preset)}
            >
              <span>{preset.label}</span>
              <span className="ql-hist-pill__value num">{badgeText}</span>
            </button>
          );
        })}
        <span className="shell-spacer" />
        <Button
          size="sm"
          variant={cutoffsOpen ? 'secondary' : 'ghost'}
          icon="filter"
          aria-pressed={cutoffsOpen}
          aria-expanded={cutoffsOpen}
          data-testid="ql-cutoffs-toggle"
          onClick={toggleCutoffsDrawer}
        >
          Más cutoffs
        </Button>
      </div>

      <div className="ql-cutoffs-bar" data-testid="ql-cutoffs-bar">
        <div className="ql-cutoffs-bar__row">
          <span className="ql-cutoffs-bar__scope" title="Mismo alcance que la línea de cutoff del histograma">
            {scopeLabel}
            {intervalKey ? ' · intervalo' : ''}
          </span>
          {cutoffFields.map((field) => {
            const spec = SHARED_PARAMS[field.key];
            const val = sharedParamValue(params, field.key, scope.zoneId);
            return (
              <label key={field.key} className="ql-cutoff-field">
                <span className="ql-cutoff-field__label">{field.label}</span>
                <NumberField
                  size="sm"
                  width={68}
                  aria-label={`${spec.label} (${scopeLabel})`}
                  value={val}
                  min={spec.min}
                  max={spec.max}
                  step={spec.step ?? 0.01}
                  onChange={(next) => commitParamCutoff(field.key, scope.zoneId, normalizeCutoff(field.key, next), 'commit')}
                />
              </label>
            );
          })}
        </div>
        <div className="ql-cutoffs-summary num" aria-live="polite">
          {cutoffSummaries.map((item) => {
            const color = curveStyle(item.role, theme, ctx.catalog).color;
            const valid = item.summary && item.summary.validSamples > 0;
            return (
              <span key={item.role} className="ql-cutoffs-summary__item">
                <span className="ql-cutoffs-summary__dot" style={{ background: color }} aria-hidden="true" />
                <span>{item.label}:</span>
                <strong>{valid ? `${fmtNum(item.summary!.thicknessPct, 0)} %` : '—'}</strong>
                {valid && <span>({fmtNum(item.summary!.flaggedThickness, 1)} m)</span>}
              </span>
            );
          })}
        </div>
      </div>

      {cutoffsOpen && cutoffsModule && (
        <div className="ql-cutoffs-drawer" data-testid="ql-cutoffs-drawer">
          {drawerScopeDiffers && (
            <div className="ql-drawer-scope-note">
              <span>
                Editando {drawerZoneName ? `zona ${drawerZoneName}` : 'Global'} (el histograma muestra {scopeLabel}).
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => useUi.getState().set({ editingZoneId: scope.zoneId })}
              >
                Igualar al histograma
              </Button>
            </div>
          )}
          <ModulePanelView module={cutoffsModule} />
        </div>
      )}

      <div className="ql-hist-body">
        <HistogramPanel
          ctx={ctx}
          config={config}
          onChange={(patch, label) => commitPlotConfig('histogram', patch, label)}
          onParamCutoff={commitParamCutoff}
          onParams={commitPlotParams}
          sources={sources}
          onUseModule={chooseModuleSource}
          onShowTool={showHiddenTool}
        />
      </div>
    </div>
  );
}

function QuickLookSaturationTab() {
  const entry = useProject(selectActiveEntry);
  const result = useResults((s) => s.result);
  const saturationModuleId = useQuickLook((s) => s.saturationModuleId);
  const showSwModels = useQuickLook((s) => s.showSwModels);
  const setQl = useQuickLook((s) => s.set);

  const groups = useMemo(
    () =>
      QUICK_LOOK_SATURATION_GROUPS.map((g) => ({
        ...g,
        modules: g.moduleIds.map((id) => registry.get(id)).filter((m): m is AnyModule => m !== undefined),
      })),
    [],
  );
  const allModules = useMemo(() => groups.flatMap((g) => g.modules), [groups]);

  if (!entry) {
    return (
      <NoWellState
        icon="droplet"
        title="Cargá un pozo para calcular saturación"
        description="Compará Archie, Simandoux, Indonesia, R0, BVW/Sh, hidrocarburo móvil y Rw."
      />
    );
  }

  const wellResult = result && result.wellId === entry.well.id ? result : null;
  const active = allModules.find((m) => m.id === saturationModuleId) ?? allModules[0];

  return (
    <div className="ql-panel__scroll" data-testid="ql-saturation-tab">
      <div className="ql-sat-actions">
        <Button
          size="sm"
          variant={showSwModels ? 'primary' : 'secondary'}
          icon="compare"
          block
          aria-pressed={showSwModels}
          onClick={toggleQuickLookSwModels}
          data-testid="ql-sw-models-toggle"
        >
          {showSwModels ? 'Ocultar modelos de Sw en el visor' : 'Comparar modelos de Sw en el visor'}
        </Button>
      </div>

      <div
        role="radiogroup"
        aria-label="Módulos de saturación y agua de formación"
        onKeyDown={handleRadioGroupKeyDown}
      >
        {groups.map((group) => (
          <div key={group.id} className="ql-sat-group">
            <div className="ql-sat-group__title ui-overline">{group.label}</div>
            {group.modules.map((m) => {
              const st = moduleStatusInfo(m, wellResult);
              const outs = Object.values(m.outputs).filter((o) => !(o.kind === 'table' && o.hidden));
              const readable = [
                ...new Set(
                  outs.map((o) => {
                    const port = portOf(o);
                    return o.label ?? registry.roles.get(port)?.label ?? readablePortName(port);
                  }),
                ),
              ];
              const feeds = wellResult?.outputs.some((o) => o.moduleId === m.id && o.active);
              const selected = active?.id === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  className="method"
                  data-testid={`ql-sat-module-${m.id}`}
                  title={m.description}
                  onClick={() => setQl({ saturationModuleId: m.id })}
                >
                  <StatusDot tone={st.tone} label={st.text} />
                  <span className="method__name">{m.name}</span>
                  <span className="method__ports">{readable.join(' · ')}</span>
                  {feeds === false && (
                    <Badge tone="neutral" variant="outline">
                      alternativa
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {active && <ModulePanelView key={active.id} module={active} />}
    </div>
  );
}

function QuickLookFlagsTab() {
  const entry = useProject(selectActiveEntry);
  const commit = useProject((s) => s.commit);
  const result = useResults((s) => s.result);
  const histConfig = usePlotConfig('histogram');
  const editingZoneId = useUi((s) => s.editingZoneId);
  const setUi = useUi((s) => s.set);
  const theme = useResolvedTheme();
  const flagModuleId = useQuickLook((s) => s.flagModuleId);
  const setQl = useQuickLook((s) => s.set);

  const wellResult = result && entry && result.wellId === entry.well.id ? result : null;
  const well = useMemo(() => (entry ? effectiveWell(entry.well, wellResult) : null), [entry, wellResult]);
  const computed = useMemo(() => (entry ? computedCurves(wellResult, entry.well) : []), [wellResult, entry]);
  const roleCatalog = useMemo(() => computedRoleCatalog(computed), [computed]);
  const thickness = useMemo(() => (well ? thicknessOf(well) : null), [well]);
  const zoneInclude = useMemo(() => {
    if (!well || !entry || !editingZoneId) return undefined;
    const layout = layoutZones(well.depth.values, entry.interpretation.zones);
    const idx = layout.spans.findIndex((z) => z.id === editingZoneId);
    if (idx < 0) return undefined;
    return (i: number) => layout.zoneIndex[i] === idx;
  }, [well, entry, editingZoneId]);

  const indicatorRows = useMemo(
    () =>
      QUICK_LOOK_INDICATOR_META.map((meta) => {
        const enabled = entry ? !entry.interpretation.disabled.includes(meta.moduleId) : true;
        const node = wellResult?.nodes.find((n) => n.moduleId === meta.moduleId);
        const curve = computed.find((c) => c.port === meta.role && c.active);
        const summary = thickness && curve ? summarizeFlagCurve(thickness, curve.data, zoneInclude) : null;
        const color = curveStyle(meta.role, theme, roleCatalog).color;
        return { ...meta, enabled, node, summary, color };
      }),
    [entry, wellResult, computed, thickness, zoneInclude, theme, roleCatalog],
  );

  const cutoffFlagRows = useMemo(
    () =>
      QUICK_LOOK_CUTOFF_FLAGS.map((meta) => {
        const curve = computed.find((c) => c.port === meta.role && c.active);
        const summary = thickness && curve ? summarizeFlagCurve(thickness, curve.data, zoneInclude) : null;
        const color = curveStyle(meta.role, theme, roleCatalog).color;
        return { ...meta, summary, color };
      }),
    [computed, thickness, zoneInclude, theme, roleCatalog],
  );

  const nmrDeficit = useMemo(() => {
    const curve = computed.find((c) => c.port === 'IND_NMR_DEFICIT' && c.active);
    if (!curve || !thickness) return null;
    return {
      color: curveStyle('IND_NMR_DEFICIT', theme, roleCatalog).color,
      summary: summarizeFlagCurve(thickness, curve.data, zoneInclude),
    };
  }, [computed, thickness, zoneInclude, theme, roleCatalog]);

  if (!entry || !well) {
    return (
      <NoWellState
        icon="activity"
        title="Cargá un pozo para revisar flags"
        description="Activá y calibrá indicadores automáticos de gas, arcilla, carbón y derrumbe, y banderas de cutoffs."
      />
    );
  }

  const zones = entry.interpretation.zones;
  const activeFlagModule = registry.get(flagModuleId) ?? registry.get('ind-gas-crossover') ?? null;

  const openCutoffsInHistogram = () => {
    if (histConfig) {
      const nextZones = editingZoneId && zones.some((z) => z.id === editingZoneId) ? [editingZoneId] : [];
      const curZones = histConfig.zones;
      const differs = curZones.length !== nextZones.length || curZones.some((id, i) => id !== nextZones[i]);
      if (differs) {
        commitPlotConfig('histogram', { zones: nextZones }, 'Filtrar histograma por la zona activa');
      }
    }
    setQl({ tab: 'histogram' });
  };

  return (
    <div className="ql-panel__scroll" data-testid="ql-flags-tab">
      {zones.length > 0 && (
        <div className="ql-flags-scope">
          {zones.length <= 6 ? (
            <SegmentedControl
              aria-label="Alcance de flags y parámetros"
              size="sm"
              block
              wrap
              value={editingZoneId ?? GLOBAL_SCOPE}
              onChange={(v) => setUi({ editingZoneId: v === GLOBAL_SCOPE ? null : v })}
              options={[{ value: GLOBAL_SCOPE, label: 'Global' }, ...zones.map((z) => ({ value: z.id, label: z.name }))]}
            />
          ) : (
            <Select
              aria-label="Alcance de flags y parámetros"
              size="sm"
              block
              value={editingZoneId ?? GLOBAL_SCOPE}
              onChange={(v) => setUi({ editingZoneId: v === GLOBAL_SCOPE ? null : v })}
              options={[{ value: GLOBAL_SCOPE, label: 'Global (todo el pozo)' }, ...zones.map((z) => ({ value: z.id, label: `Zona ${z.name}` }))]}
            />
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="Indicadores automáticos y banderas de cutoffs"
        onKeyDown={handleRadioGroupKeyDown}
      >
        <section className="ql-flags-section" aria-label="Indicadores automáticos">
          <div className="ql-flags-section__head">
            <span className="ui-overline">Indicadores automáticos</span>
          </div>
          <div className="ql-flags-list">
            {indicatorRows.map((row) => {
              const selected = activeFlagModule?.id === row.moduleId;
              let metric = 'Sin datos';
              if (!row.enabled) metric = 'Desactivado';
              else if (row.node?.status === 'missing-input') metric = 'Faltan entradas';
              else if (row.summary && row.summary.validSamples > 0) {
                metric = `${fmtNum(row.summary.flaggedThickness, 1)} m · ${fmtNum(row.summary.thicknessPct, 0)} %`;
              }
              return (
                <div
                  key={row.moduleId}
                  className={`ql-flag-row${selected ? ' is-selected' : ''}${row.enabled ? '' : ' is-off'}`}
                  data-testid={`ql-flag-row-${row.moduleId}`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    className="ql-flag-row__main"
                    onClick={() => setQl({ flagModuleId: row.moduleId })}
                  >
                    <span className="ql-flag-row__swatch" style={{ background: row.color }} aria-hidden="true" />
                    <span className="ql-flag-row__name">{row.label}</span>
                    <span className="ql-flag-row__metric num">{metric}</span>
                  </button>
                  <Switch
                    checked={row.enabled}
                    aria-label={`Activar ${row.label}`}
                    onChange={(on) =>
                      commit(on ? `Activar ${row.label}` : `Desactivar ${row.label}`, (p) =>
                        setModuleEnabled(p, well.id, row.moduleId, on),
                      )
                    }
                  />
                </div>
              );
            })}
            {nmrDeficit && nmrDeficit.summary.validSamples > 0 && (
              <div className="ql-flag-note num">
                <span className="ql-flag-row__swatch" style={{ background: nmrDeficit.color }} aria-hidden="true" />
                <span>Déficit RMN</span>
                <span className="shell-spacer" />
                <span>
                  {fmtNum(nmrDeficit.summary.flaggedThickness, 1)} m · {fmtNum(nmrDeficit.summary.thicknessPct, 0)} %
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="ql-flags-section" aria-label="Banderas de cutoffs">
          <div className="ql-flags-section__head">
            <span className="ui-overline">Banderas de cutoffs</span>
            <Button size="sm" variant="ghost" icon="histogram" onClick={openCutoffsInHistogram}>
              Ver en histogramas
            </Button>
          </div>
          <button
            type="button"
            role="radio"
            aria-checked={activeFlagModule?.id === 'cutoffs'}
            tabIndex={activeFlagModule?.id === 'cutoffs' ? 0 : -1}
            className="ql-flag-cutoffs-card"
            data-testid="ql-flag-cutoffs"
            onClick={() => setQl({ flagModuleId: 'cutoffs' })}
          >
            <div className="ql-flag-cutoffs-card__grid">
              {cutoffFlagRows.map((row) => {
                const valid = row.summary && row.summary.validSamples > 0;
                return (
                  <div key={row.role} className="ql-flag-cutoffs-card__cell">
                    <span className="ql-flag-cutoffs-card__label">
                      <span className="ql-cutoffs-summary__dot" style={{ background: row.color }} aria-hidden="true" />
                      {row.label}
                    </span>
                    <span className="ql-flag-cutoffs-card__val num">
                      {valid ? `${fmtNum(row.summary!.thicknessPct, 0)} %` : '—'}
                    </span>
                    <span className="ql-flag-row__metric num">
                      {valid ? `${fmtNum(row.summary!.flaggedThickness, 1)} m` : 'Sin datos'}
                    </span>
                  </div>
                );
              })}
            </div>
          </button>
        </section>
      </div>

      {activeFlagModule && <ModulePanelView key={activeFlagModule.id} module={activeFlagModule} />}
    </div>
  );
}

export function QuickLookPanel() {
  const tab = useQuickLook((s) => s.tab);
  const panelWide = useQuickLook((s) => s.panelWide);
  const setQl = useQuickLook((s) => s.set);
  const tabDef = QUICK_LOOK_TABS.find((t) => t.id === tab) ?? QUICK_LOOK_TABS[0]!;

  return (
    <aside className="shell-side ql-panel" aria-label="Herramientas Quick-look" data-testid="quick-look-panel">
      <header className="ql-panel__head">
        <Icon name={tabDef.icon} size={15} />
        <h2 className="ql-panel__title">{tabDef.label}</h2>
        <span className="shell-spacer" />
        <IconButton
          icon={panelWide ? 'restore-view' : 'expand-view'}
          label={panelWide ? 'Volver al ancho normal' : 'Ampliar panel'}
          size="sm"
          pressed={panelWide}
          onClick={() => setQl({ panelWide: !panelWide })}
          data-testid="ql-panel-wide"
        />
      </header>
      <div className="ql-panel__body">
        {tab === 'histogram' && <QuickLookHistogramTab />}
        {tab === 'saturation' && <QuickLookSaturationTab />}
        {tab === 'flags' && <QuickLookFlagsTab />}
      </div>
    </aside>
  );
}
