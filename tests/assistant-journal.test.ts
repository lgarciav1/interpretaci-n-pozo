import { describe, expect, it } from 'vitest';
import { syntheticWell } from '../src/app/demo/syntheticWell';
import { interpretQuestion } from '../src/app/assistant/intents';
import { answerQuestion, type AssistantContext } from '../src/app/assistant/model';
import { emptyInterpretation } from '../src/core/interpretation';
import type { DecisionEntry } from '../src/core/state/decisionJournal';

const { well, zones } = syntheticWell();
const [a, b] = zones;
const makeEntry = (id: string, fields: Partial<DecisionEntry> = {}): DecisionEntry => ({
  id, title: `Rw en ${id}`, createdAt: '2026-11-21T12:00:00.000Z',
  rationale: 'Criterio documentado.', ...fields,
});
const start = b!.top + 2;
const end = b!.top + 4;
const snapshot = { id: 'base', name: 'Referencia inicial', wellId: well.id, createdAt: '2026-11-20T10:00:00.000Z', interpretation: emptyInterpretation(zones) };
const context: AssistantContext = {
  well, zones, commands: [], equations: [], result: null,
  snapshots: [snapshot, { ...snapshot, id: 'externo', wellId: 'otro' }, { ...snapshot, id: 'reciente', name: 'Último' }],
  interpretation: {
    ...emptyInterpretation(zones),
    decisionJournal: [
      makeEntry('a', { zoneId: a!.id, top: a!.top + 1 }),
      makeEntry('b', { zoneId: b!.id, zoneLabel: b!.name, top: start, base: end, snapshotId: 'base', evidence: 'Pickett', impact: 'Pay +2 m', rationale: 'Rw estimado en el tramo acuífero.\nSe excluyó el derrumbe.' }),
      makeEntry('b2', { zoneId: b!.id, top: end + 2 }),
      makeEntry('b3', { zoneId: b!.id }),
      makeEntry('histórica', { zoneId: b!.id, top: start, base: end, title: 'Exponente m', snapshotId: 'externo' }),
      makeEntry('inválida', { zoneId: b!.id, top: start, base: end, createdAt: 'ayer' }),
    ],
  },
  viewerScope: { zoneId: b!.id, interval: { top: start, base: end }, snapshotId: 'base' },
};
const rowIds = (question: string, ctx = context) => answerQuestion(question, ctx).table?.rows.map(row => row.id);

describe('Asistente con bitácora y alcance del visor', () => {
  it('reconoce memoria y tramo sin desplazar la gramática previa', () => {
    expect(interpretQuestion('¿Qué decidí en la zona B?')).toEqual({ kind: 'journal', zone: 'b' });
    expect(interpretQuestion('¿Por qué adopté este Rw?')).toEqual({ kind: 'journal', query: 'rw' });
    expect(interpretQuestion('Mostrame la bitácora')).toEqual({ kind: 'journal' });
    expect(interpretQuestion('¿Qué hay en este tramo?')).toEqual({ kind: 'local-reading' });
    expect(interpretQuestion('¿Cómo funciona Rw?')).toEqual({ kind: 'method', query: 'rw' });
    expect(interpretQuestion('¿Por qué a 7950 m no es pay?')).toMatchObject({ kind: 'depth', mode: 'why-pay' });
  });

  it('prioriza la zona explícita, y después el ámbito al preguntar', () => {
    expect(rowIds('Mostrame la bitácora')).toEqual(['b', 'histórica']);
    expect(rowIds('¿Por qué adopté este Rw?')).toEqual(['b']);
    expect(rowIds(`¿Qué decidí en la zona ${a!.name}?`)).toEqual(['a']);
    expect(rowIds('Mostrame la bitácora de todo el pozo')).toEqual(['a', 'b', 'b2', 'b3', 'histórica']);
    expect(answerQuestion('Mostrame la bitácora de todo el pozo', context).text).not.toContain('Referencia inicial');
    expect(answerQuestion(`¿Qué decidí en la zona ${a!.name}?`, context).text).not.toContain('Referencia inicial');
  });

  it('incluye las decisiones de zona sin MD solo si el ámbito abarca la zona completa', () => {
    const viewerScope = { zoneId: b!.id, interval: { top: b!.top, base: b!.base } };
    expect(rowIds('Mostrame la bitácora', { ...context, viewerScope })).toContain('b3');
    expect(rowIds('Mostrame la bitácora')).not.toContain('b3');
  });

  it('mantiene el tema al repreguntar en otra zona o en todo el pozo', () => {
    const previousIntent = answerQuestion('¿Por qué adopté este Rw?', context).intent;
    expect(rowIds(`¿Y en la zona ${a!.name}?`, { ...context, previousIntent })).toEqual(['a']);
    expect(rowIds('¿Y en todo el pozo?', { ...context, previousIntent })).toEqual(['a', 'b', 'b2', 'b3']);
  });

  it('cita y conserva el motivo completo, y solo habilita snapshots del mismo pozo', () => {
    const answer = answerQuestion('Mostrame la bitácora', context);
    expect(answer.text).toContain('Referencia inicial');
    expect(answer.sources.every(source => source.startsWith('Bitácora ·'))).toBe(true);
    expect(answer.copyText).toContain('Rw estimado en el tramo acuífero.\nSe excluyó el derrumbe.');
    expect(answer.copyText).toContain('Pickett');
    expect(answer.copyText).toContain('Pay +2 m');
    expect(answer.table?.rows[0]?.action).toMatchObject({ kind: 'journal', decisionId: 'b' });
    expect(answer.actions.filter(action => action.kind === 'curtain').map(action => action.snapshotId)).toEqual(['base']);
    expect(answer.actions).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'depth', top: start, base: end })]));
  });

  it('usa el snapshot de referencia al comparar cambios sin un nombre explícito', () => {
    expect(answerQuestion('¿Qué cambié?', context).text).toContain('la referencia activa («Referencia inicial»)');
    expect(answerQuestion('Diferencias vs snapshot Último', context).text).toContain('el snapshot «Último»');
    const archived = answerQuestion('¿Qué cambié?', { ...context, snapshots: context.snapshots?.filter(item => item.id !== 'base') });
    expect(archived.text).toContain('ya no está disponible');
    expect(archived.actions).toEqual([{ kind: 'snapshots', label: 'Abrir Snapshots' }]);
  });

  it('localiza diagnósticos por MD y no trae avisos generales u otros intervalos', () => {
    const result: AssistantContext['result'] = {
      outputs: [], sources: {}, diagnostics: [
        { code: 'module-warning', level: 'warning', depth: start + 1, message: 'Derrumbe puntual.' },
        { code: 'module-warning', level: 'warning', depth: start - 1, message: 'Fuera del tramo.' },
        { code: 'module-warning', level: 'warning', message: 'Aviso general.' },
        { code: 'module-warning', level: 'warning', zoneId: b!.id, message: 'Aviso de toda la zona.' },
      ],
    };
    const answer = answerQuestion('¿Qué está pasando acá?', { ...context, result });
    expect(answer.text).toContain('Derrumbe puntual');
    expect(answer.text).not.toContain('Fuera del tramo');
    expect(answer.text).not.toContain('Aviso general');
    expect(answer.text).not.toContain('Aviso de toda la zona');
    const wholeZone = answerQuestion('¿Qué está pasando acá?', {
      ...context, result, viewerScope: { zoneId: b!.id, interval: { top: b!.top, base: b!.base } },
    });
    expect(wholeZone.text).toContain('Aviso de toda la zona');
    expect(answer.actions[0]).toMatchObject({ kind: 'depth', top: start, base: end });
  });

  it('si no hay lectura agregada, distingue la muestra puntual del tramo', () => {
    expect(answerQuestion('¿Qué hay en este tramo?', context).text).toContain('solo a esa muestra');
    expect(answerQuestion('¿Qué hay en este tramo?', { ...context, viewerScope: undefined }).text).toContain('Elegí un tramo');
  });
});
