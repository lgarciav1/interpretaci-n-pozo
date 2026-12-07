/**
 * Estado de sesión del panel «¿Qué tendría que pasar?»: últimos análisis por zona, último objetivo buscado y los
 * parámetros que la usuaria destildó. En memoria (sin persistencia): sobrevive a cambiar de pestaña del dock, no a
 * recargar la página. Los resultados nunca tocan la interpretación (docs/decisiones/0104, §5).
 */
import { create } from 'zustand';
import type { EngineContext } from '../../core/engine/context';
import type { Conclusion, RobustnessDim, RobustnessOutcome, ScreenEntry, TargetMetric } from '../../core/robustness/types';

export interface StoredAnalysis {
  jobId: string;
  wellId: string;
  zoneId: string;
  status: 'done' | 'cancelled';
  conclusions: Conclusion[];
  outcomes: RobustnessOutcome[];
  dims: RobustnessDim[];
  screen: ScreenEntry[] | null;
  context: EngineContext | null;
}

export interface StoredTarget {
  jobId: string;
  wellId: string;
  zoneId: string;
  metric: TargetMetric;
  target: number;
  status: 'done' | 'cancelled';
  outcome: RobustnessOutcome | null;
  dims: RobustnessDim[];
  context: EngineContext | null;
}

interface WhatItTakesStore {
  analyses: Readonly<Record<string, StoredAnalysis>>;
  targets: Readonly<Record<string, StoredTarget>>;
  /** Claves destildadas por zona (por defecto, todas tildadas). */
  unchecked: Readonly<Record<string, readonly string[]>>;
  /** Métrica y valor del objetivo por zona (lo que quedó en la barra). */
  draft: Readonly<Record<string, { metric: TargetMetric; target: number }>>;
}

export const zoneKey = (wellId: string, zoneId: string): string => `${wellId}\u0000${zoneId}`;

export const useWhatItTakes = create<WhatItTakesStore>()(() => ({ analyses: {}, targets: {}, unchecked: {}, draft: {} }));

export function saveAnalysis(a: StoredAnalysis): void {
  useWhatItTakes.setState((s) => ({ analyses: { ...s.analyses, [zoneKey(a.wellId, a.zoneId)]: a } }));
}

export function saveTarget(t: StoredTarget): void {
  useWhatItTakes.setState((s) => ({ targets: { ...s.targets, [zoneKey(t.wellId, t.zoneId)]: t } }));
}

export function setUnchecked(key: string, keys: readonly string[]): void {
  useWhatItTakes.setState((s) => ({ unchecked: { ...s.unchecked, [key]: keys } }));
}

export function setDraft(key: string, metric: TargetMetric, target: number): void {
  useWhatItTakes.setState((s) => ({ draft: { ...s.draft, [key]: { metric, target } } }));
}
