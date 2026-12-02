/**
 * Registro dinámico y acoplamiento en el motor de `Interpretation.cutoffFilters?`.
 *
 * Puro: no muta el registro base ni el pozo; inyecta las curvas referenciadas por filtros activos
 * (`enabled === true`) como entradas opcionales (`cf_0`, `cf_1`, …) en `cutoffs` y `cutoff-sensitivity`
 * para que el grafo resuelva dependencias, sarta (`toolString`), conversión a unidad canónica y ciclos.
 */
import { sanitizeCutoffFilters, type CutoffFilterRule } from '../cutoffFilters';
import type { Interpretation } from '../interpretation';
import { input, type CurveInputSpec } from '../module';
import { DEPTH_MD_KEY } from '../plots';
import { createRegistry, type Registry } from '../registry';
import { formulaRegistry } from './formulas';
import type { CurveMeta, Diagnostic } from './graph';

export interface CutoffFilterBinding {
  rule: CutoffFilterRule;
  inputKey: string | null;
  label: string;
}

export const CUTOFF_FILTER_MODULE_IDS: ReadonlySet<string> = new Set(['cutoffs', 'cutoff-sensitivity']);

export interface InterpretationRegistryResult {
  registry: Registry;
  expressions: ReadonlyMap<string, string>;
  cutoffFiltersKey: string | null;
  cutoffFilterBindings: readonly CutoffFilterBinding[];
}

export function cutoffFilterRegistry(
  base: Registry,
  allCurves: readonly CurveMeta[],
  interpretation: Interpretation,
  diagnostics: Diagnostic[],
): { registry: Registry; cutoffFiltersKey: string | null; cutoffFilterBindings: readonly CutoffFilterBinding[] } {
  const sanitized = sanitizeCutoffFilters(interpretation.cutoffFilters, 'cutoffs', (message) => {
    diagnostics.push({ level: 'warning', code: 'params', moduleId: 'cutoffs', message });
  });
  const activeRules = sanitized?.filter((r) => r.enabled) ?? [];
  if (activeRules.length === 0) {
    return { registry: base, cutoffFiltersKey: null, cutoffFilterBindings: [] };
  }

  const cutoffFiltersKey = JSON.stringify(activeRules);
  const fallbackRole = base.roles.all()[0]?.id ?? 'VSH';
  const extraInputs: Record<string, CurveInputSpec> = {};
  const keyByCurve = new Map<string, { inputKey: string | null; label: string }>();
  const bindings: CutoffFilterBinding[] = [];
  let nextIdx = 0;

  for (const rule of activeRules) {
    if (rule.curve === DEPTH_MD_KEY) {
      bindings.push({ rule, inputKey: null, label: 'MD' });
      continue;
    }
    let resolved = keyByCurve.get(rule.curve);
    if (!resolved) {
      if (rule.curve.startsWith('m:')) {
        const curveId = rule.curve.slice(2);
        const curve = allCurves.find((c) => c.id === curveId);
        if (!curve) {
          resolved = { inputKey: null, label: curveId };
        } else {
          const inputKey = `cf_${nextIdx++}`;
          const hasKnownRole = !!curve.role && base.roles.has(curve.role);
          const specRole = hasKnownRole ? curve.role! : fallbackRole;
          extraInputs[inputKey] = {
            ...input.optionalCurve(specRole, { label: curve.mnemonic }),
            curveId: curve.id,
            ...(hasKnownRole ? { canonical: true } : {}),
          };
          resolved = { inputKey, label: curve.mnemonic };
        }
      } else {
        const role = rule.curve.slice(2);
        if (!base.roles.has(role)) {
          resolved = { inputKey: null, label: role };
        } else {
          const inputKey = `cf_${nextIdx++}`;
          extraInputs[inputKey] = input.optionalCurve(role, { label: role });
          resolved = { inputKey, label: role };
        }
      }
      keyByCurve.set(rule.curve, resolved);
    }
    bindings.push({ rule, inputKey: resolved.inputKey, label: resolved.label });
  }

  if (Object.keys(extraInputs).length === 0) {
    return { registry: base, cutoffFiltersKey, cutoffFilterBindings: bindings };
  }

  const nextModules = base.modules.map((m) =>
    CUTOFF_FILTER_MODULE_IDS.has(m.id) ? { ...m, inputs: { ...m.inputs, ...extraInputs } } : m,
  );
  const moduleRoleIds = new Set<string>();
  const moduleToolIds = new Set<string>();
  for (const mod of base.modules) {
    for (const r of mod.roles ?? []) moduleRoleIds.add(r.id);
    for (const t of mod.tools ?? []) moduleToolIds.add(t.id);
  }
  const registry = createRegistry(nextModules, {
    baseRoles: base.roles.all().filter((r) => !moduleRoleIds.has(r.id)),
    baseTools: base.tools.all().filter((t) => !moduleToolIds.has(t.id)),
    panels: base.panels,
  });
  return { registry, cutoffFiltersKey, cutoffFilterBindings: bindings };
}

/** Construye el registro efectivo de una interpretación (primero fórmulas, luego filtros de cutoffs). */
export function interpretationRegistry(
  base: Registry,
  allCurves: readonly CurveMeta[],
  interpretation: Interpretation,
  diagnostics: Diagnostic[],
): InterpretationRegistryResult {
  const { registry: withFormulas, expressions } = formulaRegistry(base, allCurves, interpretation, diagnostics);
  const { registry, cutoffFiltersKey, cutoffFilterBindings } = cutoffFilterRegistry(
    withFormulas,
    allCurves,
    interpretation,
    diagnostics,
  );
  return { registry, expressions, cutoffFiltersKey, cutoffFilterBindings };
}
