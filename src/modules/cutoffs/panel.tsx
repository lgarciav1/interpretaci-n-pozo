/**
 * Panel a medida de `cutoffs` (`mode: 'append'`): debajo de los cortes estándar de Vsh, φ, Sw y k permite
 * agregar filtros condicionales por curva o bandera del motor en las etapas Arena, Reservorio o Pay,
 * de alcance global o por zona.
 */
import { useMemo } from 'react';
import { computedCurves, computedRoleCatalog } from '../../app/computed';
import { plotContextOf } from '../../app/plots/context';
import { effectiveWell } from '../../app/preparation/data';
import { selectActiveEntry, useProject } from '../../app/store/project';
import {
  CUTOFF_OUTPUT_ROLES,
  MAX_CUTOFF_FILTERS,
  type CutoffFilterRule,
  type CutoffFilterStage,
} from '../../core/cutoffFilters';
import { DEPTH_MD_KEY, DEPTH_TVDSS_KEY, evalFilterRule3Val, isDepthFilterKey, type PlotFilterOp } from '../../core/plots';
import { makeId, setCutoffFilters } from '../../core/state/project';
import { isUserFlagRole } from '../../core/userFlags';
import { layoutZones } from '../../core/well';
import { CurveSelect } from '../../plots/controls';
import {
  hiddenCurveOfKey,
  keyForRole,
  resolvePlotCurve,
  type PlotCurve,
} from '../../plots/data';
import {
  FILTER_OP_LABELS,
  defaultFilterRule,
  filterCurveOptions,
  isFlagCurve,
} from '../../plots/filters';
import { Button, Checkbox, Chip, IconButton, NumberField, SegmentedControl, Select, formatNumber } from '../../ui';
import { formatDepthNumber } from '../../ui/format';
import type { ModulePanel, ModulePanelProps } from '../../ui/modulePanel';
import './panel.css';

const GLOBAL_SCOPE = '@global';

const STAGE_OPTIONS: readonly { value: CutoffFilterStage; label: string; title: string }[] = [
  { value: 'sand', label: 'Arena', title: 'Restringe espesor de Arena, permeable y útil' },
  { value: 'res', label: 'Permeable', title: 'Restringe espesor permeable y útil' },
  { value: 'pay', label: 'Útil', title: 'Restringe solo el espesor útil' },
];

const OP_OPTIONS: readonly { value: PlotFilterOp; label: string }[] = [
  { value: 'le', label: FILTER_OP_LABELS.le },
  { value: 'lt', label: FILTER_OP_LABELS.lt },
  { value: 'ge', label: FILTER_OP_LABELS.ge },
  { value: 'gt', label: FILTER_OP_LABELS.gt },
  { value: 'between', label: FILTER_OP_LABELS.between },
  { value: 'eq', label: FILTER_OP_LABELS.eq },
  { value: 'neq', label: FILTER_OP_LABELS.neq },
];

const FLAG_OPTIONS = [
  { value: 'yes' as const, label: 'Sí (= 1)', title: 'Incluir solo muestras donde la bandera es 1' },
  { value: 'no' as const, label: 'No (= 0)', title: 'Incluir solo muestras donde la bandera es 0' },
];

const fmtInput = (v: number) => formatNumber(v, { significant: 4 });

function fieldRange(curve: PlotCurve | null, value: number): { min: number; max: number; step: number } {
  if (curve?.typical && curve.typical.max > curve.typical.min) {
    const span = curve.typical.max - curve.typical.min;
    const raw = span / 100;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1e-6, Math.round(raw / mag) * mag);
    return { min: curve.typical.min, max: curve.typical.max, step };
  }
  const mag = Math.abs(value) > 0 ? 10 ** Math.floor(Math.log10(Math.abs(value)) - 1) : 0.01;
  return { min: -1e9, max: 1e9, step: Math.max(1e-4, mag) };
}

interface CutoffPreset {
  id: string;
  label: string;
  title: string;
  curve: string;
  op: PlotFilterOp;
  value: number;
  stage: CutoffFilterStage;
}

function CutoffsFilterBody(props: ModulePanelProps & { entry: NonNullable<ReturnType<typeof selectActiveEntry>> }) {
  const { entry, interpretation, zoneId, result } = props;
  const commit = useProject((s) => s.commit);
  const well = useMemo(() => effectiveWell(entry.well, result), [entry.well, result]);
  const wellId = well.id;
  const computed = useMemo(() => computedCurves(result, entry.well), [result, entry.well]);
  const catalog = useMemo(() => computedRoleCatalog(computed), [computed]);
  const plotCtx = useMemo(
    () => ({ ...plotContextOf(well, interpretation, computed), catalog }),
    [well, interpretation, computed, catalog],
  );
  const zonesLayout = useMemo(() => layoutZones(well.depth.values, interpretation.zones), [well.depth.values, interpretation.zones]);

  const options = useMemo(
    () =>
      filterCurveOptions(plotCtx).filter((o) => {
        if (o.value === DEPTH_TVDSS_KEY) return false;
        if (!o.value.startsWith('r:')) return true;
        const role = o.value.slice(2);
        return !isUserFlagRole(role) && !CUTOFF_OUTPUT_ROLES.has(role);
      }),
    [plotCtx],
  );

  const presets = useMemo<CutoffPreset[]>(() => {
    const list: CutoffPreset[] = [];
    const washKey = options.find((o) => o.value === 'r:IND_WASHOUT')?.value ?? keyForRole(plotCtx, 'IND_WASHOUT');
    if (washKey) {
      list.push({
        id: 'noWashout',
        label: 'Sin derrumbe',
        title: 'Exigir IND_WASHOUT = 0 en el espesor permeable',
        curve: washKey,
        op: 'eq',
        value: 0,
        stage: 'res',
      });
    }
    const rhobKey = options.find((o) => o.value === 'r:RHOB')?.value ?? keyForRole(plotCtx, 'RHOB');
    if (rhobKey) {
      list.push({
        id: 'noCoal',
        label: 'Sin carbón',
        title: 'Exigir RHOB ≥ 2,0 g/cm³ en el espesor permeable',
        curve: rhobKey,
        op: 'ge',
        value: 2.0,
        stage: 'res',
      });
    }
    return list;
  }, [options, plotCtx]);

  const rules = interpretation.cutoffFilters ?? [];
  const update = (next: CutoffFilterRule[] | undefined, label: string) =>
    commit(label, (p) => setCutoffFilters(p, wellId, next));

  const scopeMatches = (r: CutoffFilterRule, targetZoneId: string | null) =>
    (r.zoneId ?? null) === targetZoneId;

  const findActivePreset = (p: CutoffPreset) =>
    rules.find(
      (r) =>
        r.enabled &&
        r.curve === p.curve &&
        r.op === p.op &&
        r.value === p.value &&
        r.stage === p.stage &&
        scopeMatches(r, zoneId),
    );

  const togglePreset = (p: CutoffPreset) => {
    const existing = findActivePreset(p);
    if (existing) {
      const next = rules.filter((r) => r.id !== existing.id);
      update(next.length ? next : undefined, `Quitar filtro ${p.label} de cutoffs`);
      return;
    }
    if (rules.length >= MAX_CUTOFF_FILTERS) return;
    const rule: CutoffFilterRule = {
      id: makeId('cf'),
      curve: p.curve,
      op: p.op,
      value: p.value,
      enabled: true,
      stage: p.stage,
      ...(zoneId !== null ? { zoneId } : {}),
    };
    update([...rules, rule], `Filtrar cutoffs por ${p.label}`);
  };

  const addRule = () => {
    if (options.length === 0 || rules.length >= MAX_CUTOFF_FILTERS) return;
    const preferred =
      options.find((o) => o.value === 'r:RHOB')?.value ??
      options.find((o) => o.value === 'r:CALI')?.value ??
      options[0]!.value;
    const id = makeId('cf');
    const base = defaultFilterRule(plotCtx, preferred, id);
    const rule: CutoffFilterRule = {
      ...base,
      stage: 'res',
      ...(zoneId !== null ? { zoneId } : {}),
    };
    update([...rules, rule], 'Agregar filtro adicional a cutoffs');
  };

  const addDepthRule = () => {
    if (!options.some((o) => o.value === DEPTH_MD_KEY) || rules.length >= MAX_CUTOFF_FILTERS) return;
    const id = makeId('cf');
    const base = defaultFilterRule(plotCtx, DEPTH_MD_KEY, id);
    const rule: CutoffFilterRule = {
      ...base,
      stage: 'res',
      ...(zoneId !== null ? { zoneId } : {}),
    };
    update([...rules, rule], 'Filtrar cutoffs por profundidad');
  };

  const replaceRule = (id: string, nextRule: CutoffFilterRule, label: string) => {
    update(
      rules.map((r) => (r.id === id ? nextRule : r)),
      label,
    );
  };

  const removeRule = (id: string) => {
    const next = rules.filter((r) => r.id !== id);
    update(next.length ? next : undefined, 'Quitar filtro adicional de cutoffs');
  };

  const countSamplesInScope = (curve: PlotCurve, rule: CutoffFilterRule): { passed: number; total: number; missing: number } => {
    let start = 0;
    let end = well.depth.values.length;
    if (rule.zoneId !== undefined) {
      const span = zonesLayout.spans.find((s) => s.id === rule.zoneId);
      if (!span) return { passed: 0, total: 0, missing: 0 };
      start = span.start;
      end = span.end;
    }
    let passed = 0;
    let missing = 0;
    const total = Math.max(0, end - start);
    for (let i = start; i < end; i++) {
      const ev = evalFilterRule3Val(curve.data[i]!, rule);
      if (ev === 1) passed++;
      else if (Number.isNaN(ev)) missing++;
    }
    return { passed, total, missing };
  };

  const scopeOptions = useMemo(
    () => [
      { value: GLOBAL_SCOPE, label: 'Alcance: Global (todo el pozo)' },
      ...interpretation.zones.map((z) => ({ value: z.id, label: `Zona: ${z.name}` })),
    ],
    [interpretation.zones],
  );

  return (
    <div className="cutoffs-filters" data-testid="cutoffs-filter-panel">
      <div className="cutoffs-filters__head">
        <span className="cutoffs-filters__title">Filtros adicionales por curva</span>
        {rules.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => update(undefined, 'Limpiar filtros adicionales de cutoffs')}>
            Limpiar
          </Button>
        )}
      </div>

      {presets.length > 0 && (
        <div className="cutoffs-filters__chips" role="group" aria-label="Atajos de filtro de cutoffs">
          {presets.map((p) => (
            <Chip
              key={p.id}
              selected={!!findActivePreset(p)}
              title={p.title}
              onClick={() => togglePreset(p)}
            >
              {p.label}
            </Chip>
          ))}
        </div>
      )}

      {rules.length > 0 && (
        <div className="cutoffs-filters__list" data-testid="cutoffs-filter-list">
          {rules.map((rule) => {
            const curve = resolvePlotCurve(plotCtx, rule.curve);
            const hidden = curve ? null : hiddenCurveOfKey(plotCtx, rule.curve);
            const isFlag = isFlagCurve(plotCtx, rule.curve);
            const range = fieldRange(curve, rule.value);
            const fmtVal = isDepthFilterKey(rule.curve) ? formatDepthNumber : fmtInput;
            const flagChoice = (rule.op === 'eq' && rule.value === 1) || (rule.op === 'neq' && rule.value === 0) ? 'yes' : 'no';
            const unit = curve?.unitText || undefined;
            const counts = curve ? countSamplesInScope(curve, rule) : null;
            const hasScopeSelect = interpretation.zones.length > 0 || rule.zoneId !== undefined;
            const missingZone = rule.zoneId !== undefined && !interpretation.zones.some((z) => z.id === rule.zoneId);

            return (
              <div
                key={rule.id}
                className={`cutoffs-filter-card${rule.enabled ? '' : ' is-off'}`}
                data-testid="cutoffs-filter-rule"
              >
                <div className="cutoffs-filter-card__head">
                  <Checkbox
                    checked={rule.enabled}
                    aria-label={rule.enabled ? 'Desactivar filtro adicional' : 'Activar filtro adicional'}
                    onChange={(enabled) =>
                      replaceRule(rule.id, { ...rule, enabled }, enabled ? 'Activar filtro de cutoffs' : 'Desactivar filtro de cutoffs')
                    }
                  />
                  <CurveSelect
                    label="Curva del filtro de cutoffs"
                    value={rule.curve}
                    options={options}
                    hidden={hidden}
                    onChange={(curveKey) => {
                      const nextBase = defaultFilterRule(plotCtx, curveKey, rule.id);
                      const nextRule: CutoffFilterRule = {
                        ...nextBase,
                        enabled: rule.enabled,
                        stage: rule.stage,
                        ...(rule.zoneId !== undefined ? { zoneId: rule.zoneId } : {}),
                      };
                      replaceRule(rule.id, nextRule, 'Cambiar curva de filtro de cutoffs');
                    }}
                  />
                  <IconButton
                    size="sm"
                    icon="trash"
                    label="Quitar filtro adicional"
                    onClick={() => removeRule(rule.id)}
                  />
                </div>

                <div className="cutoffs-filter-card__meta">
                  <SegmentedControl
                    size="sm"
                    block
                    aria-label="Etapa del filtro"
                    value={rule.stage}
                    options={STAGE_OPTIONS}
                    onChange={(stage) => replaceRule(rule.id, { ...rule, stage }, 'Cambiar etapa del filtro de cutoffs')}
                  />
                  {hasScopeSelect && (
                    <Select
                      size="sm"
                      block
                      aria-label="Alcance del filtro"
                      value={rule.zoneId ?? GLOBAL_SCOPE}
                      options={[
                        ...scopeOptions,
                        ...(missingZone ? [{ value: rule.zoneId!, label: `Zona ausente (${rule.zoneId})`, disabled: true }] : []),
                      ]}
                      onChange={(val) => {
                        const { zoneId: _prev, ...rest } = rule;
                        replaceRule(
                          rule.id,
                          val === GLOBAL_SCOPE ? rest : { ...rest, zoneId: val },
                          'Cambiar alcance del filtro de cutoffs',
                        );
                      }}
                    />
                  )}
                </div>

                {isFlag ? (
                  <div className="cutoffs-filter-card__cond">
                    <SegmentedControl
                      size="sm"
                      block
                      aria-label={`Condición de ${curve?.short ?? rule.curve}`}
                      value={flagChoice}
                      options={FLAG_OPTIONS}
                      onChange={(v) =>
                        replaceRule(
                          rule.id,
                          {
                            id: rule.id,
                            curve: rule.curve,
                            op: 'eq',
                            value: v === 'yes' ? 1 : 0,
                            enabled: rule.enabled,
                            stage: rule.stage,
                            ...(rule.zoneId !== undefined ? { zoneId: rule.zoneId } : {}),
                          },
                          'Cambiar condición del filtro de cutoffs',
                        )
                      }
                    />
                  </div>
                ) : (
                  <div className={`cutoffs-filter-card__cond${rule.op === 'between' ? ' is-between' : ''}`}>
                    <Select
                      size="sm"
                      aria-label="Operador del filtro de cutoffs"
                      value={rule.op}
                      options={OP_OPTIONS}
                      className="cutoffs-filter-card__op"
                      onChange={(v) => {
                        const op = v as PlotFilterOp;
                        if (op === 'between') {
                          const hi = curve?.typical && curve.typical.max > rule.value ? curve.typical.max : rule.value + range.step * 10;
                          replaceRule(rule.id, { ...rule, op, max: Number(hi.toPrecision(3)) }, 'Cambiar operador de filtro de cutoffs');
                        } else {
                          const { max: _drop, ...rest } = rule;
                          replaceRule(rule.id, { ...rest, op }, 'Cambiar operador de filtro de cutoffs');
                        }
                      }}
                    />
                    <NumberField
                      size="sm"
                      min={range.min}
                      max={range.max}
                      step={range.step}
                      clampToRange={false}
                      value={rule.value}
                      unit={rule.op === 'between' ? undefined : unit}
                      format={fmtVal}
                      aria-label={rule.op === 'between' ? 'Mínimo del filtro' : 'Valor del filtro'}
                      onChange={(v) => replaceRule(rule.id, { ...rule, value: v }, 'Cambiar umbral de filtro de cutoffs')}
                    />
                    {rule.op === 'between' && (
                      <>
                        <span className="cutoffs-filter-card__sep" aria-hidden="true">
                          –
                        </span>
                        <NumberField
                          size="sm"
                          min={range.min}
                          max={range.max}
                          step={range.step}
                          clampToRange={false}
                          value={rule.max ?? rule.value}
                          unit={unit}
                          format={fmtVal}
                          aria-label="Máximo del filtro"
                          onChange={(v) => replaceRule(rule.id, { ...rule, max: v }, 'Cambiar máximo de filtro de cutoffs')}
                        />
                      </>
                    )}
                  </div>
                )}

                {hidden ? (
                  <p className="cutoffs-filters__warn">
                    Oculta por la sarta ({hidden.mnemonic}): sin dato en las muestras no descartadas por otros cortes.
                  </p>
                ) : !curve ? (
                  <p className="cutoffs-filters__warn">
                    Curva no disponible en este pozo: sin dato en las muestras no descartadas por otros cortes.
                  </p>
                ) : counts ? (
                  <p className="cutoffs-filters__note num">
                    Pasan {formatNumber(counts.passed, { digits: 0 })} de {formatNumber(counts.total, { digits: 0 })} muestras
                    {counts.missing > 0 ? ` (${formatNumber(counts.missing, { digits: 0 })} sin dato)` : ''}.
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="cutoffs-filters__actions">
        <Button
          size="sm"
          icon="plus"
          disabled={options.length === 0 || rules.length >= MAX_CUTOFF_FILTERS}
          onClick={addRule}
        >
          Agregar filtro
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon="plus"
          disabled={!options.some((o) => o.value === DEPTH_MD_KEY) || rules.length >= MAX_CUTOFF_FILTERS}
          onClick={addDepthRule}
        >
          Por profundidad
        </Button>
      </div>

      <p className="cutoffs-filters__note">
        Se admiten profundidad medida (MD), curvas medidas, calculadas y por fórmula en su unidad canónica. Las salidas propias de
        cutoffs (NET_SAND, NET_RES, NET_PAY) y las banderas de usuario se excluyen para evitar referencias circulares.
      </p>
    </div>
  );
}

export function CutoffsFilterPanel(props: ModulePanelProps) {
  const entry = useProject(selectActiveEntry);
  if (!entry) return null;
  return <CutoffsFilterBody {...props} entry={entry} />;
}

export const panel: ModulePanel = {
  moduleId: 'cutoffs',
  component: CutoffsFilterPanel,
  mode: 'append',
};
