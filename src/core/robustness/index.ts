/** «¿Qué tendría que pasar?» (docs/decisiones/0104): API pura del núcleo. */
export * from './types';
export { METRIC_KEYS, METRIC_INDEX, type MetricKey, metricsFromRow, summaryRowFor, summaryTable, zoneMetrics } from './metrics';
export { robustnessCatalog, staleDims, summaryAncestors, toSearchDims, touchesWholeWell, SUMMARY_MODULE_ID, SUMMARY_NON_METRIC_INPUTS } from './catalog';
export { conclusionHolds, conclusionMetricIndex, conclusionPredicate, defaultConclusions, targetMetricOf, targetRequest, NO_PAY_M, SW_PAY_LIMIT, TARGET_METRICS } from './conclusions';
export { robustnessInputs, inputsDomainKey, validateInputs, projectInputs, type RobustnessInputs } from './inputs';
export { applyDimValues, INCOMPLETE_LIMIT, movesOf, RobustnessSession, robustnessSteps, runRobustnessJob, screenDims, SCREEN_SIGMAS, type RobustnessEvent, type RobustnessHooks, type RobustnessJobResult, type ZoneEvaluator } from './run';
export { scenarioChangesOf, canOpenAsScenario, scenarioNameOf, changesTouchWholeWell } from './changes';
export { serveRobustness, PROGRESS_INTERVAL_MS, type FromRobustness, type ToRobustness } from './serve';
