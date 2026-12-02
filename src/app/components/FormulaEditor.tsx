import { useId, useMemo, useState } from 'react';
import { withCurveFormula } from '../../core/engine/validateFormula';
import { formulaModuleId, type CurveFormula } from '../../core/formulas';
import { FORMULA_LENGTH, parseFormula, RESERVED_FORMULA_IDENTIFIERS } from '../../petro/formula';
import { defaultDepthSpan, type PlotFilterOp } from '../../core/plots';
import { selectDataCurves } from '../../core/preparation/projection';
import { updateInterpretation, type WellEntry } from '../../core/state/project';
import { isUserFlagRole } from '../../core/userFlags';
import { listUnits, unitLabel, type UnitId } from '../../core/units';
import { registry } from '../../modules';
import { FILTER_OP_LABELS } from '../../plots/filters';
import { Button, Callout, Dialog, Field, IconButton, NumberField, Select, TextField, formatNumber, toast } from '../../ui';
import { formatDepthNumber } from '../../ui/format';
import { computedCurves, computedRoleCatalog } from '../computed';
import { effectiveWell } from '../preparation/data';
import { useProject } from '../store/project';
import { useResults } from '../store/results';
import "./formula-editor.css";

const units = listUnits().map(({ id, label }) => ({ value: id, label: id === 'unitless' ? 'Sin unidad' : label }));

interface FormulaRefOption {
  ref: string;
  label: string;
  unit: UnitId;
  group: string;
}

const HELPER_OPS: readonly { value: PlotFilterOp; label: string }[] = [
  { value: 'gt', label: FILTER_OP_LABELS.gt },
  { value: 'ge', label: FILTER_OP_LABELS.ge },
  { value: 'lt', label: FILTER_OP_LABELS.lt },
  { value: 'le', label: FILTER_OP_LABELS.le },
  { value: 'between', label: FILTER_OP_LABELS.between },
  { value: 'eq', label: FILTER_OP_LABELS.eq },
  { value: 'neq', label: FILTER_OP_LABELS.neq },
];

const numLiteral = (v: number) =>
  !Number.isFinite(v) ? '0' : Math.abs(v) >= 1 ? String(Number(v.toFixed(4))) : String(Number(v.toPrecision(6)));

function buildIfCondition(ref: string, op: PlotFilterOp, value: number, max: number): string {
  const a = numLiteral(Math.min(value, max));
  const b = numLiteral(Math.max(value, max));
  switch (op) {
    case 'gt': return `${ref} > ${numLiteral(value)}`;
    case 'ge': return `${ref} >= ${numLiteral(value)}`;
    case 'lt': return `${ref} < ${numLiteral(value)}`;
    case 'le': return `${ref} <= ${numLiteral(value)}`;
    case 'eq': return `${ref} = ${numLiteral(value)}`;
    case 'neq': return `${ref} != ${numLiteral(value)}`;
    case 'between': return `${ref} >= ${a} AND ${ref} <= ${b}`;
  }
}

function suggestFilteredMnemonic(targetRef: string, existingNames: ReadonlySet<string>): string {
  const raw = targetRef.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
  const stem = /^[A-Z]/.test(raw) ? raw : `F_${raw || 'CURVA'}`;
  const base = `${stem.slice(0, 24)}_FILT`;
  if (!existingNames.has(base) && !RESERVED_FORMULA_IDENTIFIERS.has(base)) return base;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${stem.slice(0, 22)}_F${i}`;
    if (!existingNames.has(candidate) && !RESERVED_FORMULA_IDENTIFIERS.has(candidate)) return candidate;
  }
  return base;
}

export function FormulaEditor({ entry }: { entry: WellEntry }) {
  const [draft, setDraft] = useState<CurveFormula | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [helperOpen, setHelperOpen] = useState(false);
  const [targetRef, setTargetRef] = useState('');
  const [condRef, setCondRef] = useState('');
  const [condOp, setCondOp] = useState<PlotFilterOp>('gt');
  const [condVal, setCondVal] = useState(0);
  const [condMax, setCondMax] = useState(1);
  const result = useResults((s) => s.result);
  const id = useId();

  const refOptions = useMemo<FormulaRefOption[]>(() => {
    if (!draft) return [];
    const well = effectiveWell(entry.well, result);
    const comp = computedCurves(result, well);
    const catalog = computedRoleCatalog(comp);
    const { eligible } = selectDataCurves(well.curves, entry.interpretation, registry.tools);
    const out: FormulaRefOption[] = [];
    const seenRefs = new Set<string>();

    for (const c of comp) {
      if (!c.active || isUserFlagRole(c.port)) continue;
      if (editing && c.port === draft.mnemonic) continue;
      const ref = `@${c.port}`;
      if (seenRefs.has(ref)) continue;
      seenRefs.add(ref);
      const unit = c.unit ?? catalog.unitOf(c.port);
      const def = catalog.get(c.port);
      const u = unit !== 'unitless' ? ` (${unitLabel(unit)})` : '';
      out.push({ ref, label: `${ref} · ${def?.label ?? c.label}${u}`, unit, group: 'Calculadas / roles' });
    }

    for (const c of eligible) {
      if (!c.role || isUserFlagRole(c.role)) continue;
      const ref = `@${c.role}`;
      if (seenRefs.has(ref)) continue;
      seenRefs.add(ref);
      const def = catalog.get(c.role);
      const unit = def?.unit ?? c.unit;
      const u = unit !== 'unitless' ? ` (${unitLabel(unit)})` : '';
      out.push({ ref, label: `${ref} · ${def?.label ?? c.mnemonic}${u}`, unit, group: 'Calculadas / roles' });
    }

    const counts = new Map<string, number>();
    for (const c of eligible) {
      const k = c.mnemonic.toUpperCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const c of eligible) {
      const ref = c.mnemonic.toUpperCase();
      if ((counts.get(ref) ?? 0) !== 1 || RESERVED_FORMULA_IDENTIFIERS.has(ref) || seenRefs.has(ref)) continue;
      seenRefs.add(ref);
      const u = c.unit !== 'unitless' ? ` (${unitLabel(c.unit)})` : '';
      out.push({ ref, label: `${ref}${u}`, unit: c.unit, group: 'Medidas (unidad guardada)' });
    }
    if (well.depth.values.length > 0) {
      out.push({ ref: '@MD', label: '@MD · Profundidad medida (m)', unit: 'm', group: 'Profundidad' });
    }
    return out;
  }, [draft, editing, entry.well, entry.interpretation, result]);

  const open = (formula?: CurveFormula) => {
    setEditing(!!formula);
    setError('');
    setHelperOpen(false);
    setDraft(formula ?? { mnemonic: '', expression: '', unit: 'unitless' });
  };

  const toggleHelper = () => {
    if (helperOpen) {
      setHelperOpen(false);
      return;
    }
    const curveRefs = refOptions.filter((o) => o.group !== 'Profundidad');
    const first = curveRefs[0]?.ref ?? refOptions[0]?.ref ?? '';
    const second = curveRefs.find((o) => o.ref !== first)?.ref ?? refOptions.find((o) => o.ref !== first)?.ref ?? first;
    setTargetRef((prev) => (refOptions.some((o) => o.ref === prev) ? prev : first));
    setCondRef((prev) => (refOptions.some((o) => o.ref === prev) ? prev : second));
    setHelperOpen(true);
  };

  const handleCondRefChange = (nextRef: string) => {
    setCondRef(nextRef);
    if (nextRef === '@MD') {
      const span = defaultDepthSpan(effectiveWell(entry.well, result).depth.values);
      if (span) {
        setCondOp('between');
        setCondVal(span.lo);
        setCondMax(span.hi);
      }
    }
  };

  const applyFilterHelper = () => {
    if (!draft || !targetRef || !condRef) return;
    const cond = buildIfCondition(condRef, condOp, condVal, condMax);
    const expr = `IF(${cond}, ${targetRef}, NULL)`;
    const targetOpt = refOptions.find((o) => o.ref === targetRef);
    const usedNames = new Set<string>([
      ...entry.well.curves.map((c) => c.mnemonic.toUpperCase()),
      ...(entry.interpretation.formulas ?? []).map((f) => f.mnemonic.toUpperCase()),
      ...registry.roles.all().map((r) => r.id.toUpperCase()),
    ]);
    const nextMnemonic = !editing && !draft.mnemonic.trim() ? suggestFilteredMnemonic(targetRef, usedNames) : draft.mnemonic;
    const nextUnit = targetOpt && units.some((u) => u.value === targetOpt.unit) ? targetOpt.unit : draft.unit;
    setDraft({ ...draft, mnemonic: nextMnemonic, expression: expr, unit: nextUnit });
    setError('');
  };
  const remove = (mnemonic: string) => {
    const remaining = (entry.interpretation.formulas ?? []).filter(f => f.mnemonic !== mnemonic);
    const dependent = remaining.find(f => {
      try {
        return parseFormula(f.expression).references.some(r => r === mnemonic);
      } catch {
        return false;
      }
    });
    if (dependent) {
      toast({ tone: 'error', title: `No se puede borrar ${mnemonic}`, description: `La fórmula ${dependent.mnemonic} depende de ${mnemonic}.` });
      return;
    }
    const modId = formulaModuleId(mnemonic);
    const nextSources = Object.fromEntries(
      Object.entries(entry.interpretation.sources).filter(([, s]) => !((s.kind === 'curve' && s.curveId === mnemonic) || (s.kind === 'module' && s.moduleId === modId))),
    );
    const nextCompare = entry.interpretation.compare.filter(c => c !== modId);
    const nextDisabled = entry.interpretation.disabled.filter(d => d !== modId);
    useProject.getState().commit(`Borrar fórmula ${mnemonic}`, p => updateInterpretation(p, entry.well.id, prev => ({
      ...prev,
      formulas: remaining,
      sources: nextSources,
      compare: nextCompare,
      disabled: nextDisabled,
    })));
    if (draft?.mnemonic === mnemonic) setDraft(null);
  };
  return <>
    <Button size="sm" icon="plus" onClick={() => open()}>Nueva curva por fórmula</Button>
    {entry.interpretation.formulas && entry.interpretation.formulas.length > 0 && (
      <div className="formula-list">
        {entry.interpretation.formulas.map(formula => (
          <div key={formula.mnemonic} className="formula-list__row">
            <Button size="sm" variant="ghost" onClick={() => open(formula)}>Editar {formula.mnemonic}</Button>
            <code className="formula-list__expr">= {formula.expression}</code>
            <IconButton size="sm" icon="trash" label={`Borrar fórmula ${formula.mnemonic}`} onClick={() => remove(formula.mnemonic)} />
          </div>
        ))}
      </div>
    )}
    {draft && <Dialog open onClose={() => setDraft(null)} title={editing ? 'Editar curva por fórmula' : 'Nueva curva por fórmula'} size="sm">
      <form className="formula-editor" onSubmit={event => {
        event.preventDefault();
        const formula = { ...draft, mnemonic: draft.mnemonic.trim().toUpperCase(), expression: draft.expression.trim() };
        try {
          const store = useProject.getState();
          const well = effectiveWell(entry.well, useResults.getState().result);
          if (!editing && entry.interpretation.formulas?.some(f => f.mnemonic === formula.mnemonic)) {
            throw new Error(`Ya existe la curva ${formula.mnemonic}. Elegí otro mnemónico o editá la fórmula existente.`);
          }
          const next = withCurveFormula(registry, well.curves, entry.interpretation, formula);
          store.commit(`Guardar fórmula ${formula.mnemonic}`, p => updateInterpretation(p, entry.well.id, () => next));
          setDraft(null);
        } catch (e) {
          setError((e as Error).message);
        }
      }}>
        <Field label="Mnemónico" htmlFor={`${id}-name`}>
          <TextField id={`${id}-name`} value={draft.mnemonic} onChange={mnemonic => setDraft({ ...draft, mnemonic })} data-autofocus={!editing ? '' : undefined} readOnly={editing} maxLength={32} block />
        </Field>
        <Field
          label="Fórmula"
          htmlFor={`${id}-expression`}
          aside={
            refOptions.length > 0 ? (
              <Button type="button" size="sm" variant="ghost" icon="filter" onClick={toggleHelper} data-testid="formula-filter-helper-toggle">
                {helperOpen ? 'Ocultar filtro' : 'Armar filtro IF(…)'}
              </Button>
            ) : undefined
          }
          hint="Admite +, −, *, /, <, <=, >, >=, =, !=, AND, OR, NOT, IF(cond, sí, no), @MD, NULL, ISNULL, ABS, LOG, EXP, MIN y MAX. Ej.: IF(@MD >= 2500 AND @MD <= 2600, @VSH, NULL)."
        >
          <TextField id={`${id}-expression`} value={draft.expression} onChange={expression => setDraft({ ...draft, expression })} data-autofocus={editing ? '' : undefined} maxLength={FORMULA_LENGTH} block />
        </Field>
        {helperOpen && refOptions.length > 0 && (
          <div className="formula-helper" data-testid="formula-filter-helper">
            <div className="formula-helper__row">
              <Field label="Conservar" htmlFor={`${id}-helper-target`}>
                <Select
                  id={`${id}-helper-target`}
                  size="sm"
                  block
                  value={targetRef}
                  onChange={setTargetRef}
                  groups={(['Calculadas / roles', 'Medidas (unidad guardada)', 'Profundidad'] as const)
                    .map((g) => ({ label: g, options: refOptions.filter((o) => o.group === g).map((o) => ({ value: o.ref, label: o.label })) }))
                    .filter((g) => g.options.length > 0)}
                />
              </Field>
              <Field label="Cuando" htmlFor={`${id}-helper-cond`}>
                <Select
                  id={`${id}-helper-cond`}
                  size="sm"
                  block
                  value={condRef}
                  onChange={handleCondRefChange}
                  groups={(['Profundidad', 'Calculadas / roles', 'Medidas (unidad guardada)'] as const)
                    .map((g) => ({ label: g, options: refOptions.filter((o) => o.group === g).map((o) => ({ value: o.ref, label: o.label })) }))
                    .filter((g) => g.options.length > 0)}
                />
              </Field>
            </div>
            <div className="formula-helper__cond">
              <Select
                size="sm"
                aria-label="Operador del filtro de fórmula"
                value={condOp}
                options={HELPER_OPS}
                onChange={(v) => setCondOp(v as PlotFilterOp)}
              />
              <NumberField
                size="sm"
                aria-label={condOp === 'between' ? 'Mínimo del filtro de fórmula' : 'Valor del filtro de fórmula'}
                min={-1e9}
                max={1e9}
                step={condRef === '@MD' ? 1 : 0.05}
                clampToRange={false}
                value={condVal}
                {...(condRef === '@MD' && condOp !== 'between' ? { unit: 'm' } : {})}
                format={condRef === '@MD' ? formatDepthNumber : (v) => formatNumber(v, { significant: 4 })}
                onChange={setCondVal}
              />
              {condOp === 'between' && (
                <NumberField
                  size="sm"
                  aria-label="Máximo del filtro de fórmula"
                  min={-1e9}
                  max={1e9}
                  step={condRef === '@MD' ? 1 : 0.05}
                  clampToRange={false}
                  value={condMax}
                  {...(condRef === '@MD' ? { unit: 'm' } : {})}
                  format={condRef === '@MD' ? formatDepthNumber : (v) => formatNumber(v, { significant: 4 })}
                  onChange={setCondMax}
                />
              )}
              <Button type="button" size="sm" variant="secondary" onClick={applyFilterHelper} data-testid="formula-filter-helper-apply">
                Aplicar
              </Button>
            </div>
          </div>
        )}
        <Field label="Unidad del resultado" htmlFor={`${id}-unit`}>
          <Select id={`${id}-unit`} value={draft.unit} onChange={unit => setDraft({ ...draft, unit })} options={units} block />
        </Field>
        {error && <Callout tone="error">{error}</Callout>}
        <Button type="submit" variant="primary">Guardar fórmula</Button>
      </form>
    </Dialog>}
  </>;
}

