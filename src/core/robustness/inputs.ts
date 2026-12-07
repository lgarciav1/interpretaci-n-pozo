/**
 * Entradas del motor de «¿Qué tendría que pasar?» (docs/decisiones/0104). Puro.
 *
 * Mismo camino que el motor principal (`engineBridge` + `serveEngine`) y que el torneo de modelos
 * (`src/core/tournament/run.ts`): se manda el pozo ORIGINAL con su procedencia fijada en el hilo principal y el plan de
 * preparación de `entryPreparationPlan`; del otro lado se vuelve a planear, se exige que el plan coincida (contexto,
 * estado, originales y artefactos) y se evalúa la preparación con `MaskEvaluator` + `projectedEngineCurves`. Así las
 * curvas que ve el Sumario del worker son exactamente las del motor principal, con o sin preparación.
 */
import { curveProvenance, sameContext } from '../engine/context';
import { toEngineWell, type EngineWell } from '../engine/engine';
import type { Interpretation } from '../interpretation';
import { MaskEvaluator } from '../preparation/evaluate';
import { planPreparation, projectedEngineCurves, type PreparationPlan } from '../preparation/plan';
import type { Registry } from '../registry';
import { entryPreparationPlan } from '../state/preparation';
import { getWellEntry, type Project } from '../state/project';

export interface RobustnessInputs {
  /** Pozo original (sin preparar) con la procedencia de cada curva fijada en el hilo principal. */
  well: EngineWell;
  interpretation: Interpretation;
  /** Plan de preparación del pozo (`entryPreparationPlan`); su `context` identifica el cálculo del motor principal. */
  preparation: PreparationPlan;
}

/** Entradas de un pozo del proyecto, igual que las arma el motor principal. */
export function robustnessInputs(project: Project, wellId: string, registry: Registry): RobustnessInputs {
  const entry = getWellEntry(project, wellId);
  const preparation = entryPreparationPlan(project, entry, registry);
  const raw = toEngineWell(entry.well);
  // La procedencia por defecto depende de la identidad del array, que no sobrevive al structured clone: se fija acá.
  const well = { ...raw, curves: raw.curves.map((c) => ({ ...c, provenance: curveProvenance(c, preparation.context.depthKey) })) };
  return { well, interpretation: entry.interpretation, preparation };
}

/** Clave del dominio de entradas (pozo, revisión, profundidad, preparación): si no cambia, el motor se reusa. */
export function inputsDomainKey(inputs: RobustnessInputs): string {
  const c = inputs.preparation.context;
  return JSON.stringify([c.wellId, c.inputRevisionId, c.depthKey, c.preparationKey, inputs.preparation.stateKey, inputs.preparation.originalKey]);
}

/** Verifica el plan contra las entradas (como el torneo y `serveEngine`). Lanza si no corresponde. */
export function validateInputs(inputs: RobustnessInputs, registry: Registry): PreparationPlan {
  const { well, interpretation, preparation } = inputs;
  const plan = planPreparation(well, interpretation, preparation.context.inputRevisionId, registry, preparation.bindings, preparation.context.depthKey);
  if (
    !sameContext(plan.context, preparation.context) ||
    plan.stateKey !== preparation.stateKey ||
    plan.originalKey !== preparation.originalKey ||
    JSON.stringify(plan.artifacts) !== JSON.stringify(preparation.artifacts)
  ) {
    throw new Error('Las entradas del análisis no corresponden a las del motor principal.');
  }
  return plan;
}

/** Pozo efectivo (originales + curvas preparadas), el mismo que usa el motor principal. */
export async function projectInputs(inputs: RobustnessInputs, registry: Registry, evaluator = new MaskEvaluator(), cancelled: () => boolean = () => false): Promise<EngineWell> {
  const plan = validateInputs(inputs, registry);
  if (!plan.artifacts.length) return inputs.well;
  const payloads = await evaluator.evaluate(inputs.well, plan, cancelled);
  return { ...inputs.well, curves: projectedEngineCurves(inputs.well, plan, payloads) };
}
