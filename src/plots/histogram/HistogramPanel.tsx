/**
 * Panel «Histograma» (docs/decisiones/0014, D5): cualquier curva, clases automáticas o a mano, escala log para
 * resistividades (convención del visor por rol), superposición por zona con los colores de zona, normalización a %,
 * acumulada, cutoff arrastrable (real para VSH/PHIE/SW, libre para el resto) y estadísticos en un panel aparte.
 * Pasar sobre una clase marca en el visor los tramos de esas muestras. Con una curva de GR, las líneas de GR limpio y
 * GR de arcilla son los parámetros del módulo `igr`: arrastrarlas recalcula Vsh en vivo (fase 7b, 0015).
 *
 * Presentación: no conoce los stores. Lo conecta `src/modules/histogram/dock.tsx`.
 */
import { useEffect, useMemo, useState } from 'react';
import type { SourceRef } from '../../core/interpretation';
import type { HiddenCurve } from '../../core/toolString';
import { HISTOGRAM_BINS, type HistogramConfig } from '../../core/plots';
import { Button, Checkbox, DataTable, EmptyState, IconButton, NumberField, curveStyle, ensureContrast, fillColor, formatNumber, useThemeTokens } from '../../ui';
import { ControlGroup, CurveSelect, DriverCallout, HiddenCurveState, ScaleControl, SelectionSummary, ZoneFilterChips } from '../controls';
import { PlotFilterBar, PlotFilterControls } from '../FilterControls';
import { evaluatePlotFilters } from '../filters';
import { CUTOFF_PASSES, cutoffParamFor, cutoffScope, guideStep, normalizeCutoff, resolveCutoffLine, type CutoffParamKey } from '../cutoffs';
import { formatParam, grGuides, grSandLimit, grWrite, inactiveDriver, normalizeParam, paramChangeLabel, paramGuideId, paramOfGuide, paramWrite, plotParamValue, plotScope, PLOT_PARAMS, type ParamWrite } from '../params';
import { depthRuns, effectiveScale, hiddenCurveOfKey, keyForRole, plotCurveOptions, resolvePlotCurve, zoneFilter } from '../data';
import { clearPlotSelection, getPlotLink, makeSelection, setPlotLink, setPlotSelection } from '../link';
import { binsMask, sameEdges, toggleBin } from '../selection';
import { usePlotSelection } from '../useLink';
import type { SeriesContext } from '../trend/series';
import { niceRange, type XYAxis } from '../xy/axes';
import { XYPlot, type GuidePhase, type XYBarLayer, type XYGuide, type XYLineLayer } from '../xy/XYPlot';
import { autoRange, binEdges, countBins, cumulativePercent, cutoffSplit, histogramModes, sampleStats, toPercent, type SampleStats } from './histogram';
import { limitInclude, plotIntervalOf, useWorkInterval } from '../../app/interval/store';
import '../plots.css';

export interface HistogramPanelProps {
  ctx: SeriesContext;
  config: HistogramConfig;
  onChange(patch: Partial<HistogramConfig>, label: string): void;
  /** Cutoff real arrastrado (parámetro del módulo de cutoffs en la zona del alcance o global). */
  onParamCutoff(key: CutoffParamKey, zoneId: string | null, value: number, phase: GuidePhase): void;
  /** Parámetros elegidos sobre el gráfico (GR limpio y de arcilla): las escrituras de un movimiento. */
  onParams(label: string, writes: readonly ParamWrite[], phase: GuidePhase): void;
  /** Fuentes activas del motor (avisa si el módulo `igr` no alimenta la cadena); null sin resultado. */
  sources: Readonly<Record<string, SourceRef>> | null;
  /** Usar un módulo como fuente de un puerto («Usar índice de arcilla por GR»). */
  onUseModule(port: string, moduleId: string, label: string): void;
  /** Vuelve a mostrar la herramienta de una curva oculta por la sarta (atajo del estado vacío). */
  onShowTool?(hidden: HiddenCurve): void;
  /** Guardar la selección compartida como bandera 0/1 de usuario (G02). */
  onSaveSelectionFlag?(): void;
  /** Enviar la selección compartida como exclusión QC en Preparación (sugiere la curva graficada). */
  onExcludeSelection?(preferredKeys: readonly (string | null)[]): void;
}

const fmt = (v: number) => formatNumber(v, { significant: 3 });
/** Id de la serie de la selección compartida. */
const SEL_ID = '__selection';

interface Series {
  id: string;
  name: string;
  color: string;
  include: (i: number) => boolean;
  stats: SampleStats;
}

export function HistogramPanel({ ctx, config, onChange, onParamCutoff, onParams, sources, onUseModule, onShowTool, onSaveSelectionFlag, onExcludeSelection }: HistogramPanelProps) {
  const theme = useThemeTokens();
  const [preview, setPreview] = useState<{ id: string; value: number } | null>(null);
  // Rango del eje congelado mientras se arrastra una línea de GR (si no, el eje que la incluye crecería con ella).
  const [frozenX, setFrozenX] = useState<[number, number] | null>(null);
  const options = useMemo(() => plotCurveOptions(ctx), [ctx]);
  const key = config.curve ?? keyForRole(ctx, 'GR') ?? options[0]?.value ?? null;
  const curve = useMemo(() => resolvePlotCurve(ctx, key), [ctx, key]);
  // Curva elegida que la sarta oculta (0032): estado vacío con el motivo; la elección se conserva.
  const hidden = curve ? null : hiddenCurveOfKey(ctx, key);
  const scale = effectiveScale(config.scale, curve);
  const depth = ctx.well.depth.values;
  const zones = ctx.interpretation.zones;
  const filter = useMemo(() => zoneFilter(depth, zones, config.zones), [depth, zones, config.zones]);
  const intervalKey = useWorkInterval((s) => {
    const range = plotIntervalOf(s);
    return range ? `${range.top}|${range.base}` : '';
  });
  const sampleFilter = useMemo(() => {
    const base = evaluatePlotFilters(ctx, config.filters, filter.include, fmt);
    if (!intervalKey) return base;
    const [a, b] = intervalKey.split('|').map(Number);
    return { ...base, include: limitInclude(depth, base.include, { top: a!, base: b! }) };
  }, [ctx, config.filters, filter, intervalKey, depth]);

  // Al desmontarse o cambiar de curva, el visor deja de marcar la clase.
  useEffect(() => () => setPlotLink({ hoverRuns: null }), []);
  // Selección compartida (0021): su distribución se superpone y sus estadísticos van en una fila aparte.
  const selection = usePlotSelection(depth);

  const model = useMemo(() => {
    if (!curve) return null;
    const data = curve.data;
    const range = autoRange(data, scale, sampleFilter.include, config.bins);
    if (!range) return { curve, empty: true as const };
    const edges = binEdges(range.lo, range.hi, range.bins, scale);
    const curveColor = curveStyle(curve.role, theme.name, ctx.catalog).color;
    const series: Series[] = [];
    const zoneIdx = filter.zoneIndex;
    if (config.byZone && filter.shown.length > 0) {
      filter.zones.forEach((z, j) => {
        if (!filter.shown.includes(z)) return;
        const include = (i: number) => zoneIdx[i] === j && sampleFilter.include(i);
        const stats = sampleStats(data, scale, include);
        if (stats.n > 0) series.push({ id: z.id, name: `Zona ${z.name}`, color: z.color, include, stats });
      });
    } else {
      series.push({ id: 'all', name: filter.selected.length ? 'Zonas filtradas' : 'Todo el pozo', color: curveColor, include: sampleFilter.include, stats: sampleStats(data, scale, sampleFilter.include) });
    }
    // La selección (de cualquier fuente) dentro del filtro de zonas y curvas: una serie más, superpuesta, con el acento.
    const selMask = selection?.mask;
    if (selMask) {
      const include = (i: number) => selMask[i] === 1 && sampleFilter.include(i);
      const stats = sampleStats(data, scale, include);
      series.push({ id: SEL_ID, name: 'Selección', color: theme.color.accent, include, stats });
    }
    const counts = series.map((s) => countBins(data, edges, scale, s.include));
    const values = counts.map((c) => (config.normalize ? toPercent(c.counts, c.n + c.below + c.above) : c.counts));
    let max = 0;
    for (const v of values) for (const x of v) if (x > max) max = x;
    const yr = niceRange([[0, max * 1.06]], 'linear', { zero: true, pad: 0 }) ?? { min: 0, max: 1 };
    const overlay = series.length > 1;
    const bars: XYBarLayer[] = series.map((s, k) => ({ id: s.id, name: s.name, edges, values: values[k]!, color: s.color, fillAlpha: s.id === SEL_ID ? 0.4 : overlay ? 0.16 : 0.42 }));
    const lines: XYLineLayer[] = config.cumulative
      ? series.map((s, k) => ({ id: `cum-${s.id}`, name: overlay ? undefined : 'Acumulada', x: Float64Array.from(edges.slice(1)), y: cumulativePercent(counts[k]!), color: s.color, width: 1.75, dash: [5, 3], y2: true }))
      : [];
    const total = series.filter((s) => s.id !== SEL_ID).length > 1 ? sampleStats(data, scale, sampleFilter.include) : null;
    const outside = counts.reduce((a, c) => a + c.below + c.above, 0);
    return { curve, empty: false as const, edges, bins: range.bins, series, counts, values, bars, lines, yMax: yr.max, total, outside };
  }, [curve, scale, filter, sampleFilter, config.bins, config.byZone, config.normalize, config.cumulative, theme.name, theme.color.accent, ctx.catalog, selection]);

  const isGr = curve?.role === 'GR';
  const modes = useMemo(() => (isGr && curve ? histogramModes(curve.data, sampleFilter.include) : null), [isGr, curve, sampleFilter]);

  if (options.length === 0) return <EmptyState size="sm" icon="histogram" title="Sin curvas" description={ctx.hidden?.size ? 'La sarta oculta todas las curvas del pozo: prendé herramientas en la sarta.' : 'El pozo no tiene curvas para graficar.'} />;

  const scope = cutoffScope(config.zones, zones);
  const line = curve ? resolveCutoffLine('x', curve, config.cutoffs, ctx.interpretation.params, scope, preview) : null;
  const param = cutoffParamFor(curve?.role ?? null);

  // GR limpio y GR de arcilla (parámetros del módulo igr) sobre un histograma de GR.
  const params = ctx.interpretation.params;
  const grScope = plotScope(config.zones, zones, PLOT_PARAMS.grClean.spec);
  const grIdle = isGr ? inactiveDriver(sources, 'IGR', 'igr') : null;
  const grClean = plotParamValue(params, PLOT_PARAMS.grClean, grScope.zoneId);
  const grShale = plotParamValue(params, PLOT_PARAMS.grShale, grScope.zoneId);
  const vshCut = plotParamValue(params, PLOT_PARAMS.vshCutoff, grScope.zoneId);
  const sandAt = grSandLimit(grClean, grShale, vshCut);

  let xRange: [number, number] | null = model && !model.empty ? [model.edges[0]!, model.edges[model.edges.length - 1]!] : null;
  if (xRange && isGr) {
    // El eje incluye las dos líneas (con un margen) para que siempre se puedan agarrar.
    const pad = 0.03 * (xRange[1] - xRange[0]);
    const extra = Number.isFinite(sandAt) ? sandAt : grShale;
    xRange = frozenX ?? [Math.min(xRange[0], grClean - pad, extra - pad), Math.max(xRange[1], grShale + pad, extra + pad)];
  }
  const xAxis: XYAxis | null = xRange && curve ? { kind: scale, min: xRange[0], max: xRange[1], label: curve.short, unit: curve.unitText || undefined } : null;
  const yAxis: XYAxis = { kind: 'linear', min: 0, max: model && !model.empty ? model.yMax : 1, label: config.normalize ? 'Frecuencia' : 'Muestras', ...(config.normalize ? { unit: '%' } : {}) };

  const passSide = line?.param ? CUTOFF_PASSES[line.param] : null;
  const split = line && curve ? cutoffSplit(curve.data, line.value, sampleFilter.include, passSide === 'above' ? 'above' : 'below') : null;
  const bg = theme.viewer.trackBg;
  const grLines = isGr && xAxis ? grGuides(params, grScope, { clean: ensureContrast(fillColor('sand', theme.name).color, bg, 3), shale: ensureContrast(fillColor('shale', theme.name).color, bg, 3) }, !grIdle) : [];
  const sandGuide: XYGuide | null = isGr && xAxis && Number.isFinite(sandAt)
    ? {
        id: paramGuideId('vshCutoff'),
        axis: 'x',
        value: sandAt,
        color: theme.color.text,
        dash: [2, 3],
        width: 1.5,
        label: `Corte de arena · ${formatParam(PLOT_PARAMS.vshCutoff, vshCut)}`,
        removable: false,
        ...(!grIdle ? { draggable: true as const, step: 1 } : {}),
      }
    : null;
  const guides: XYGuide[] = [
    ...grLines,
    ...(sandGuide ? [sandGuide] : []),
    ...(line
    ? [
        {
          id: line.id,
          axis: 'x' as const,
          value: line.value,
          // Corte de k desactivado (0054): gris punteado; arrastrarlo lo activa.
          color: line.inactive ? theme.color.textSubtle : line.param ? theme.color.error : theme.color.accent,
          dash: line.param && !line.inactive ? [] : [6, 4],
          width: 1.75,
          draggable: true,
          ...guideStep(line.param),
          label: `${line.title} · ${fmt(line.value)}`,
          ...(line.inactive
            ? { detail: 'Arrastrá para activar el corte' }
            : split && split.n > 0
            ? { detail: passSide ? `Pasa ${formatNumber(passSide === 'below' ? split.below : split.above, { digits: 0 })} % de las muestras` : `${formatNumber(split.below, { digits: 0 })} % ≤ · ${formatNumber(split.above, { digits: 0 })} % >` }
            : {}),
        },
      ]
    : []),
  ];

  const onGuide = (id: string, value: number, phase: GuidePhase) => {
    const gp = paramOfGuide(id);
    if (gp === 'grClean' || gp === 'grShale') {
      setFrozenX(phase === 'preview' && xAxis ? [xAxis.min, xAxis.max] : null);
      const w = grWrite(gp, value, params, grScope);
      onParams(paramChangeLabel(PLOT_PARAMS[gp]), w ? [w] : [], phase);
      return;
    }
    if (gp === 'vshCutoff') {
      const span = grShale - grClean;
      const vsh = span > 0 ? normalizeParam(PLOT_PARAMS.vshCutoff.spec, (value - grClean) / span) : NaN;
      const w = Number.isFinite(vsh) ? paramWrite(PLOT_PARAMS.vshCutoff, vsh, grScope) : null;
      onParams(paramChangeLabel(PLOT_PARAMS.vshCutoff), w ? [w] : [], phase);
      return;
    }
    if (!line || id !== line.id) return;
    if (line.param) {
      const v = normalizeCutoff(line.param, value);
      setPreview(phase === 'preview' ? { id, value: v } : null);
      onParamCutoff(line.param, line.zoneId, phase === 'cancel' ? value : v, phase);
      return;
    }
    if (phase === 'preview') setPreview({ id, value });
    else {
      setPreview(null);
      if (phase === 'commit') onChange({ cutoffs: { ...config.cutoffs, [line.curveKey]: value } }, 'Mover cutoff libre');
    }
  };
  const addCutoff = () => {
    if (!curve || !model || model.empty) return;
    const median = model.total?.p50 ?? model.series[0]?.stats.p50 ?? NaN;
    onChange({ cutoffs: { ...config.cutoffs, [curve.key]: param ? true : +median.toPrecision(3) } }, param ? 'Mostrar cutoff en el histograma' : 'Agregar cutoff libre');
  };
  const removeCutoff = () => {
    if (!curve) return;
    const { [curve.key]: _gone, ...rest } = config.cutoffs;
    onChange({ cutoffs: rest }, 'Quitar cutoff del histograma');
  };

  const barLabel = (j: number) => {
    if (!model || model.empty) return '';
    const head = `${fmt(model.edges[j]!)}–${fmt(model.edges[j + 1]!)}${curve?.unitText ? ` ${curve.unitText}` : ''}`;
    const rows = model.series.map((s, k) => `${model.series.length > 1 ? `${s.name}: ` : ''}${config.normalize ? `${formatNumber(model.values[k]![j]!, { digits: 1 })} %` : `${model.counts[k]!.counts[j]} muestras`}`);
    return [head, ...rows, 'Clic: seleccionar · Mayús + clic: sumar o quitar'].join('\n');
  };
  const onBarHover = (j: number | null) => {
    if (j === null || !model || model.empty || !curve) {
      setPlotLink({ hoverRuns: null });
      return;
    }
    const lo = model.edges[j]!;
    const hi = model.edges[j + 1]!;
    const last = j === model.edges.length - 2;
    const d = curve.data;
    setPlotLink({ hoverRuns: depthRuns(depth, (i) => sampleFilter.include(i) && d[i]! >= lo && (last ? d[i]! <= hi : d[i]! < hi)) });
  };

  /**
   * Clic en una clase: sus muestras (dentro del filtro de zonas y curvas) pasan a ser LA selección. Mayús + clic suma la clase o la
   * quita si ya estaba (mientras la selección sea de este histograma, con las mismas clases).
   */
  const onBarClick = (j: number, additive: boolean) => {
    if (!model || model.empty || !curve) return;
    const prev = selection?.detail.kind === 'bins' && selection.detail.curve === curve.key && sameEdges(selection.detail.edges, model.edges) ? selection.detail.bins : null;
    const bins = additive && prev ? toggleBin(prev, j) : [j];
    if (bins.length === 0) {
      clearPlotSelection();
      return;
    }
    const mask = binsMask(curve.data, model.edges, bins, sampleFilter.include);
    setPlotSelection(makeSelection('histogram', depth, mask, { kind: 'bins', curve: curve.key, curveLabel: curve.short, edges: Array.from(model.edges), bins }));
  };
  const markedBins = model && !model.empty && curve && selection?.detail.kind === 'bins' && selection.detail.curve === curve.key && sameEdges(selection.detail.edges, model.edges) ? selection.detail.bins : null;

  const statsRows = model && !model.empty ? [...model.series.map((s) => ({ id: s.id, name: s.name, color: s.color, st: s.stats })), ...(model.total ? [{ id: 'total', name: 'Total', color: '', st: model.total }] : [])] : [];
  const geometric = scale === 'log';

  return (
    <div className="plot-host">
      <div className="plot-panel" data-testid="histogram-panel">
        <div className="plot-panel__side">
          <div className="plot-panel__controls">
            <ControlGroup title="Curva">
              <CurveSelect label="Curva del histograma" value={key} options={options} hidden={hidden} onChange={(v) => onChange({ curve: v }, 'Cambiar la curva del histograma')} />
              <div className="plot-row">
                <span className="plot-row__label">Escala</span>
                <ScaleControl label="Escala del eje x" value={config.scale} onChange={(v) => onChange({ scale: v }, 'Cambiar la escala del histograma')} />
              </div>
              <div className="plot-row">
                <span className="plot-row__label">Clases</span>
                <NumberField
                  size="sm"
                  width={64}
                  aria-label="Cantidad de clases"
                  value={config.bins ?? (model && !model.empty ? model.bins : 20)}
                  min={HISTOGRAM_BINS.min}
                  max={HISTOGRAM_BINS.max}
                  step={1}
                  onChange={(v) => onChange({ bins: Math.round(v) }, 'Cambiar las clases del histograma')}
                />
                {config.bins === null ? (
                  <span className="plot-muted" title="Freedman–Diaconis: el ancho de clase sigue a la dispersión y a la cantidad de muestras">
                    auto
                  </span>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => onChange({ bins: null }, 'Clases automáticas')}>
                    Auto
                  </Button>
                )}
              </div>
            </ControlGroup>
            {isGr && (
              <ControlGroup title="Arcilla">
                <dl className="plot-params" data-testid="histogram-gr-params">
                  <dt>
                    <span className="plot-swatch" style={{ ['--swatch' as string]: grLines[0]?.color }} aria-hidden="true" />
                    GR limpio
                  </dt>
                  <dd>{formatParam(PLOT_PARAMS.grClean, grClean)}</dd>
                  <dt>
                    <span className="plot-swatch" style={{ ['--swatch' as string]: grLines[1]?.color }} aria-hidden="true" />
                    GR arcilla
                  </dt>
                  <dd>{formatParam(PLOT_PARAMS.grShale, grShale)}</dd>
                </dl>
                {grIdle ? (
                  <DriverCallout title="El índice de arcilla no sale de este GR" action="Usar índice de arcilla por GR" onAction={() => onUseModule('IGR', 'igr', 'Usar índice de arcilla por GR')}>
                    Mover las líneas no cambiaría Vsh.
                  </DriverCallout>
                ) : (
                  <p className="plot-hint">Arrastrá las líneas (o usá las flechas en su manija): Vsh se recalcula en vivo. La línea punteada es el corte de arena. Valores {grScope.zoneId ? `de la ${grScope.text}` : 'globales'}.</p>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!modes}
                  title={modes ? `GR limpio ${fmt(modes.clean)} · GR arcilla ${fmt(modes.shale)}` : 'Hacen falta dos picos separados en este histograma'}
                  onClick={() => {
                    if (!modes) return;
                    const writes = [grWrite('grClean', modes.clean, params, grScope), grWrite('grShale', modes.shale, params, grScope)].filter((w): w is ParamWrite => w !== null);
                    onParams('Poner GR limpio y arcilla en los picos', writes, 'commit');
                  }}
                >
                  Usar los dos picos
                </Button>
                {intervalKey && <p className="plot-hint">Solo el intervalo de trabajo. Se quita en el sumario o en el tablero.</p>}
              </ControlGroup>
            )}
            <ControlGroup title="Zonas">
              <ZoneFilterChips zones={filter.zones} selected={filter.selected} onChange={(ids) => onChange({ zones: ids }, 'Filtrar el histograma por zona')} />
              <Checkbox checked={config.byZone} onChange={(on) => onChange({ byZone: on }, on ? 'Superponer zonas' : 'Juntar zonas')} label="Un histograma por zona" />
              <Checkbox checked={config.normalize} onChange={(on) => onChange({ normalize: on }, on ? 'Normalizar a %' : 'Mostrar muestras')} label="Normalizar a %" description="Compara zonas de distinto espesor" />
              <Checkbox checked={config.cumulative} onChange={(on) => onChange({ cumulative: on }, on ? 'Mostrar acumulada' : 'Ocultar acumulada')} label="Curva acumulada" />
            </ControlGroup>
            <PlotFilterControls ctx={ctx} rules={config.filters} evaluated={sampleFilter} onChange={(filters, label) => onChange({ filters }, label)} />
            <ControlGroup title="Cutoff">
              {line ? (
                <div className="plot-row">
                  <span className={`plot-cut-swatch${line.param && !line.inactive ? ' is-real' : ''}`} aria-hidden="true" />
                  <span className="plot-row__label num">
                    {line.title} · {fmt(line.value)}
                  </span>
                  <IconButton size="sm" icon="trash" label="Quitar el cutoff del histograma" onClick={removeCutoff} />
                </div>
              ) : (
                <Button size="sm" icon="plus" disabled={!model || model.empty} onClick={addCutoff}>
                  {param ? 'Mostrar el cutoff' : 'Agregar cutoff libre'}
                </Button>
              )}
              <p className="plot-hint">
                {line?.inactive
                  ? 'El corte de permeabilidad está desactivado: arrastrar la línea lo activa y recalcula el reservorio y el pay. Con una sola zona filtrada, solo en esa zona.'
                  : param
                  ? `Es el cutoff del módulo de cutoffs: arrastrarlo recalcula el pay. Con una sola zona filtrada cambia el de esa zona.`
                  : 'Línea libre: no cambia la petrofísica. Arrastrala o movela con las flechas desde su manija.'}
              </p>
            </ControlGroup>
          </div>
          <aside className="plot-panel__aside" aria-label="Estadísticos">
            {selection ? (
              <SelectionSummary
                selection={selection}
                onClear={clearPlotSelection}
                {...(onSaveSelectionFlag ? { onSaveFlag: onSaveSelectionFlag } : {})}
                {...(onExcludeSelection ? { onExcludePreparation: () => onExcludeSelection([key]) } : {})}
              />
            ) : (
              <p className="plot-hint">Clic en una clase marca sus tramos en el visor y sus puntos en el crossplot (Mayús suma o quita). En el visor, Mayús + arrastre marca un tramo.</p>
            )}
            <div className="plot-group__title">Estadísticos{curve?.unitText ? ` (${curve.unitText})` : ''}</div>
            <DataTable
              dense
              data-testid="histogram-stats"
              rows={statsRows}
              rowKey={(r) => r.id}
              empty="Sin muestras en el filtro."
              columns={[
                {
                  key: 'name',
                  header: 'Serie',
                  render: (r) => (
                    <span className="plot-series">
                      {r.color && <span className="plot-dot" style={{ background: r.color }} aria-hidden="true" />}
                      {r.name}
                    </span>
                  ),
                },
                { key: 'n', header: 'n', align: 'num', render: (r) => formatNumber(r.st.n, { digits: 0 }) },
                { key: 'mean', header: geometric ? 'Media g.' : 'Media', title: geometric ? 'Media geométrica (escala log)' : 'Media aritmética', align: 'num', render: (r) => fmt(r.st.mean) },
                { key: 'p10', header: 'Pctl 10', title: 'Percentil 10: el 10 % de las muestras queda por debajo (no es el P10 de reservas)', align: 'num', render: (r) => fmt(r.st.p10) },
                { key: 'p50', header: 'Pctl 50', title: 'Mediana', align: 'num', render: (r) => fmt(r.st.p50) },
                { key: 'p90', header: 'Pctl 90', title: 'Percentil 90: el 90 % de las muestras queda por debajo', align: 'num', render: (r) => fmt(r.st.p90) },
              ]}
            />
            {model && !model.empty && model.outside > 0 && <p className="plot-hint">{formatNumber(model.outside, { digits: 0 })} muestras fuera del rango graficado (percentiles 0,5–99,5).</p>}
          </aside>
        </div>
        <div className="plot-panel__main">
          <PlotFilterBar evaluated={sampleFilter} onClear={() => onChange({ filters: undefined }, 'Limpiar filtros del histograma')} />
          {hidden ? (
            <HiddenCurveState hidden={hidden} icon="histogram" {...(onShowTool ? { onShowTool } : {})} />
          ) : !curve ? (
            <EmptyState size="sm" icon="histogram" title="Elegí una curva" description="La curva elegida ya no está en el pozo o todavía se está calculando." />
          ) : !xAxis || !model || model.empty ? (
            <EmptyState size="sm" icon="histogram" title="Sin datos para graficar" description={sampleFilter.activeCount > 0 ? 'Ninguna muestra cumple los filtros activos.' : 'La curva no tiene valores en las zonas elegidas.'} />
          ) : (
            <XYPlot
              height="fill"
              className="plot-panel__plot"
              data-testid="histogram-plot"
              figureId="histograma"
              figureTitle={sampleFilter.summary ? `Histograma de ${curve.short} (${sampleFilter.summary})` : `Histograma de ${curve.short}`}
              ariaLabel={`Histograma de ${curve.label}${model.series.length > 1 ? ', una serie por zona' : ''}`}
              x={xAxis}
              y={yAxis}
              {...(config.cumulative ? { y2: { kind: 'linear' as const, min: 0, max: 100, label: 'Acumulada', unit: '%' } } : {})}
              bars={model.bars}
              lines={model.lines}
              guides={guides}
              zoom="x"
              onGuideChange={onGuide}
              onGuideRemove={(id) => !paramOfGuide(id) && removeCutoff()}
              onBarHover={onBarHover}
              barLabel={barLabel}
              onBarClick={onBarClick}
              markedBins={markedBins}
              onEscape={() => {
                if (!getPlotLink().selection) return false;
                clearPlotSelection();
                return true;
              }}
            />
          )}
          {model && !model.empty && model.series.length > 1 && (
            <ul className="plot-keybar" aria-label="Series">
              {model.series.map((s) => (
                <li key={s.id}>
                  <span className="plot-dot" style={{ background: s.color }} aria-hidden="true" />
                  {s.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
