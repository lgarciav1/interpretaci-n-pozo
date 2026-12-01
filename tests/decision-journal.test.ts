import { describe, expect, it, vi } from 'vitest';
import { sameEngineInputs } from '../src/core/interpretation';
import { sanitizeDecisionJournal, saveDecision, type DecisionEntry } from '../src/core/state/decisionJournal';
import { enableProjectInputRevisions } from '../src/core/state/inputRevisions';
import { addWell, createProject, getWellEntry, updateInterpretation } from '../src/core/state/project';
import { deserializeProject, serializeProject } from '../src/core/state/serialize';
import { createSnapshot, restoreSnapshot } from '../src/core/state/snapshots';
import { createWell } from '../src/core/well';

const entry: DecisionEntry = {
  id: 'rw', createdAt: '2026-12-01T12:00:00.000Z', title: 'Adoptar Rw de Pickett',
  rationale: 'Ajuste en un tramo acuífero', top: 1000, base: 1001, includeInReport: true,
};
const well = createWell({ id: 'w', name: 'Pozo', depth: Float64Array.of(1000, 1001, 1002), curves: [] });
const interpretation = (p: ReturnType<typeof createProject>) => getWellEntry(p, well.id).interpretation;

describe('Bitácora de decisiones', () => {
  it.each([6, 7] as const)('persiste en v%s y mantiene las decisiones al restaurar un snapshot', async version => {
    const initial = addWell(createProject(), well);
    const project = version === 7 ? enableProjectInputRevisions(initial) : initial;
    const before = saveDecision(project, well.id, entry);
    const baseline = createSnapshot(before, well.id, 'Antes');
    const after = { ...entry, impact: 'Se reduce el net pay', snapshotId: baseline.snapshot.id, snapshotLabel: baseline.snapshot.name };
    const saved = saveDecision(baseline.project, well.id, after);
    expect(sameEngineInputs(interpretation(project), interpretation(saved))).toBe(true);

    const json = await serializeProject(saved);
    expect(JSON.parse(json).version).toBe(version);
    const reopened = await deserializeProject(json);
    expect(interpretation(reopened).decisionJournal).toEqual([after]);
    expect(reopened.snapshots[0]?.interpretation.decisionJournal).toEqual([entry]);
    expect(interpretation(restoreSnapshot(reopened, baseline.snapshot.id)).decisionJournal).toEqual([after]);
  });

  it('permite marcar evidencia histórica fuera del rango de la revisión activa', () => {
    const historical = { ...entry, top: 998, base: 999, includeInReport: false };
    const project = updateInterpretation(addWell(createProject(), well), well.id, current => ({
      ...current, decisionJournal: [historical],
    }));
    const marked = { ...historical, includeInReport: true };
    expect(interpretation(saveDecision(project, well.id, marked)).decisionJournal).toEqual([marked]);
  });

  it('rechaza intervalos fuera del pozo y entradas importadas inválidas o duplicadas', () => {
    const project = addWell(createProject(), well);
    expect(() => saveDecision(project, well.id, { ...entry, top: 999 })).toThrow(/dentro del pozo/);
    const warn = vi.fn();
    expect(sanitizeDecisionJournal([entry, entry, { ...entry, id: 'bad', base: 999 }], 'Pozo', warn)).toEqual([entry]);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
