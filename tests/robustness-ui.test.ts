/** Presentación de «¿Qué tendría que pasar?» (docs/decisiones/0104): helpers puros del panel. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zoneMarginText, zoneMarginTitle } from '../src/app/views/zoneMargins';
import { createDeferredSearch } from '../src/modules/what-it-takes/deferredSearch';
import type { ParamMove, RobustnessOutcome, RobustResult } from '../src/core/robustness/types';
import {
  EXCLUDED_REASON,
  GAUGE_MAX_SIGMA,
  fixedCondition,
  displayClass,
  gaugePosition,
  marginText,
  moveDigits,
  moveView,
  outcomeState,
  pickDefaultZone,
  roundToStep,
  sigmaText,
  summaryText,
  targetDomain,
  topMoves,
  weakestOutcome,
  zoneMarginOf,
} from '../src/modules/what-it-takes/present';

const result = (status: RobustResult['status'], radius: number): RobustResult => ({ status, radius, x: [], values: [], metrics: null, contributions: [], evaluations: 10 });
const move = (key: string, from: number, to: number, deltaSigma: number, share: number, extra: Partial<ParamMove> = {}): ParamMove => ({
  key,
  label: key,
  unit: null,
  scope: 'zone',
  zoneId: 'd',
  from,
  to,
  deltaSigma,
  share,
  ...extra,
});
const conclusion = { id: 'd:pay-floor', zoneId: 'd', kind: 'pay-floor' as const, threshold: 10, baseValue: 20, text: 't', flipText: 'f' };
const outcome = (status: RobustResult['status'], radius: number, extra: Partial<RobustnessOutcome> = {}): RobustnessOutcome => ({
  index: 0,
  conclusion,
  target: null,
  result: result(status, radius),
  robustness: status === 'flipped' ? (radius < 1 ? 'fragile' : radius < 2 ? 'moderate' : 'robust') : status === 'robust' ? 'robust' : null,
  moves: status === 'flipped' || status === 'budget' ? [move('m', 2, 2.13, 1.3, 0.8)] : [],
  ms: 1,
  ...extra,
});

describe('formato de los cambios', () => {
  it('usa los decimales del paso del esquema', () => {
    expect(moveView(move('m', 2, 2.13, 1.3, 0.8), 0.01).change).toBe('2,00 → 2,13');
    expect(moveView(move('m', 2, 2.13, 1.3, 0.8), 0.01).sigma).toBe('+1,3 σ');
    expect(moveView(move('vsh', 0.4, 0.35, -0.5, 0.2), 0.01).sigma).toBe('−0,5 σ');
  });
  it('agrega decimales si «de» y «a» quedarían iguales', () => {
    expect(moveDigits(2, 2.003, 0.01)).toBe(3);
    expect(moveView(move('m', 2, 2.003, 0.1, 0.1), 0.01).change).toBe('2,000 → 2,003');
  });
  it('agrega la unidad al final', () => {
    expect(moveView(move('grClean', 30, 36.4, 1.1, 0.5, { unit: 'gAPI' as never }), 1).change).toMatch(/^30 → 36 \S+/);
  });
  it('marca los parámetros globales', () => {
    expect(moveView(move('k', 1, 2, 1, 1, { zoneId: null, scope: 'global' }), 0.1).global).toBe(true);
  });
  it('ordena por participación y resume el resto', () => {
    const moves = [move('a1', 0, 1, 1, 0.1), move('a2', 0, 1, 1, 0.4), move('a3', 0, 1, 1, 0.2), move('a4', 0, 1, 1, 0.15), move('a5', 0, 1, 1, 0.15)];
    const { shown, rest } = topMoves(moves, []);
    expect(shown.map((m) => m.key)).toEqual(['a2', 'a3', 'a4', 'a5']);
    expect(rest).toBe(1);
  });
  it('redondea al paso para mostrar', () => {
    expect(roundToStep(2.1349, 0.01)).toBe(2.13);
    expect(roundToStep(36.4, 5)).toBe(35);
    expect(roundToStep(1.234, undefined)).toBe(1.234);
  });
});

describe('medidor de margen', () => {
  it('lleva el radio a la escala de 0 a 4 σ', () => {
    expect(gaugePosition(0)).toEqual({ frac: 0, beyond: false });
    expect(gaugePosition(1.4)!.frac).toBeCloseTo(0.35);
    expect(gaugePosition(6)).toEqual({ frac: 1, beyond: true });
    expect(gaugePosition(Infinity)).toEqual({ frac: 1, beyond: true });
    expect(gaugePosition(NaN)).toBeNull();
  });
  it('escribe la cifra', () => {
    expect(sigmaText(1.43)).toBe('1,4 σ');
    expect(marginText(outcome('robust', Infinity))).toBe(`más de ${GAUGE_MAX_SIGMA} σ`);
    expect(marginText(outcome('budget', 1.8))).toBe('≤ 1,8 σ');
    const m = { radius: 1.43, robustness: 'moderate' as const, upperBound: false, condition: null };
    expect(zoneMarginText(m)).toBe('Margen 1,4 σ');
    expect(zoneMarginText({ ...m, radius: Infinity, robustness: 'robust' })).toBe('Margen > 4 σ');
    expect(zoneMarginText({ ...m, radius: 0.8, robustness: 'fragile', upperBound: true })).toBe('Margen ≤ 0,8 σ');
    expect(zoneMarginText({ ...m, radius: NaN, robustness: null })).toBe('Margen sin dato');
    expect(zoneMarginText({ ...m, condition: 'con cortes fijos' })).toBe('Margen 1,4 σ*');
    expect(zoneMarginTitle({ ...m, condition: 'con cortes fijos' }, 'D', true)).toMatch(/con cortes fijos.*desactualizado/);
  });
});

describe('estados', () => {
  it('distingue vuelta, robusta, ya no se cumple, presupuesto y cancelado', () => {
    expect(outcomeState(outcome('flipped', 1.4)).kind).toBe('flipped');
    const robust = outcomeState(outcome('robust', Infinity));
    expect(robust.kind).toBe('robust');
    expect(robust.note).toMatch(/hasta 4 σ/);
    expect(outcomeState(outcome('already', 0)).title).toBe('Ya no se cumple');
    const budget = outcomeState(outcome('budget', 1.8));
    expect(budget.title).toBe('Presupuesto agotado');
    expect(budget.showMoves).toBe(true);
    expect(outcomeState(outcome('cancelled', NaN)).title).toBe('Cancelado');
  });
  it('en objetivos habla de alcanzar, no de dar vuelta', () => {
    const target = { zoneId: 'd', metric: 'netPay' as const, target: 30, baseValue: 22, text: 'x' };
    expect(outcomeState(outcome('robust', Infinity, { target, conclusion: null })).title).toBe('No se alcanza');
    expect(outcomeState(outcome('already', 0, { target, conclusion: null })).title).toBe('Ya está ahí');
    expect(displayClass(outcome('flipped', 1.05, { target, conclusion: null, robustness: null }))).toBe('moderate');
  });
  it('un resultado incompleto nunca se muestra como robusto', () => {
    const o = outcome('robust', Infinity, { incomplete: true, warning: 'Fallaron 12 de 300 evaluaciones.' });
    const st = outcomeState(o);
    expect(st.kind).toBe('unreliable');
    expect(st.title).toBe('Sin dato confiable');
    expect(st.note).toBe('Fallaron 12 de 300 evaluaciones.');
    expect(displayClass(o)).toBeNull();
    expect(weakestOutcome([o])).toBeNull();
    expect(summaryText('D', [o])).toBe('D: 1 conclusión · 1 sin dato confiable');
  });
  it('resume la más frágil', () => {
    const list = [outcome('flipped', 1.88), outcome('flipped', 1.43), outcome('flipped', 1.96)];
    expect(summaryText('D', list)).toBe('D: 3 conclusiones · la más frágil, 1,4 σ (moderada)');
    expect(summaryText('D', [outcome('robust', Infinity)])).toBe('D: 1 conclusión · la más frágil, más de 4 σ (robusta)');
  });
  it('tiene texto para cada motivo de exclusión', () => {
    for (const r of ['no-prior', 'not-numeric', 'degenerate', 'no-metric'] as const) expect(EXCLUDED_REASON[r]).toBeTruthy();
  });
});

describe('objetivo y zona por defecto', () => {
  it('el pay neto va de 0 al doble de hoy, sin pasar del espesor total de la zona', () => {
    const metrics = [22, 0.3, 0.2, 3, 30, 40, 55];
    expect(targetDomain('netPay', metrics)).toEqual({ min: 0, max: 44 });
    expect(targetDomain('netPay', [22, 0.3, 0.2, 3, 30, 40, 30])).toEqual({ min: 0, max: 30 });
    expect(targetDomain('swPay', metrics)).toEqual({ min: 0, max: 1 });
  });
  it('elige la zona editada, la que llena el visor o la de más pay', () => {
    const zones = [
      { id: 'a', top: 0, base: 100 },
      { id: 'd', top: 100, base: 200 },
    ];
    const pay = (id: string) => (id === 'd' ? 20 : 5);
    expect(pickDefaultZone(zones, pay, 'a', null)).toBe('a');
    expect(pickDefaultZone(zones, pay, null, { top: 10, base: 90 })).toBe('a');
    expect(pickDefaultZone(zones, pay, null, { top: 0, base: 200 })).toBe('d');
    expect(pickDefaultZone([], pay, null, null)).toBeNull();
  });
});

describe('presupuesto agotado (el radio es una cota superior)', () => {
  it('muestra «≤» en el resumen y no inventa clase', () => {
    const budgetModerate = outcome('budget', 1.8, { robustness: null });
    expect(displayClass(budgetModerate)).toBeNull();
    // La cota 1,8 σ es menor que 1,9 σ: la zona tiene a lo sumo 1,8 σ, sin clase.
    expect(weakestOutcome([budgetModerate, outcome('flipped', 1.9)])!.result.radius).toBe(1.8);
    expect(summaryText('D', [budgetModerate, outcome('flipped', 1.9)])).toBe('D: 2 conclusiones · la más frágil, ≤ 1,8 σ');
    expect(zoneMarginOf([budgetModerate, outcome('flipped', 1.9)])).toEqual({ radius: 1.8, robustness: null, upperBound: true });
    expect(zoneMarginText({ radius: 1.8, robustness: null, upperBound: true, condition: null })).toBe('Margen ≤ 1,8 σ');
    const budgetFragile = outcome('budget', 0.7, { robustness: 'fragile' });
    expect(summaryText('D', [budgetFragile, outcome('flipped', 1.9)])).toBe('D: 2 conclusiones · la más frágil, ≤ 0,7 σ (frágil)');
    expect(zoneMarginOf([budgetFragile])).toEqual({ radius: 0.7, robustness: 'fragile', upperBound: true });
  });
  it('en un objetivo con presupuesto agotado no hay clase', () => {
    const target = { zoneId: 'd', metric: 'netPay' as const, target: 30, baseValue: 22, text: 'x' };
    expect(displayClass(outcome('budget', 1.2, { target, conclusion: null, robustness: null }))).toBeNull();
  });
});

describe('margen para la Cabina', () => {
  it('sin «más frágil» válida no publica nada (el chip viejo se borra)', () => {
    expect(zoneMarginOf([outcome('already', 0)])).toBeNull();
    expect(zoneMarginOf([])).toBeNull();
  });
  it('una robusta y otra con presupuesto agotado (cota 2,5 σ): nunca «> 4 σ»', () => {
    const list = [outcome('robust', Infinity), outcome('budget', 2.5, { robustness: null })];
    expect(zoneMarginText({ ...zoneMarginOf(list)!, condition: null })).toBe('Margen ≤ 2,5 σ');
    expect(summaryText('D', list)).toBe('D: 2 conclusiones · la más frágil, ≤ 2,5 σ');
  });
  it('presupuesto agotado sin vuelta hallada: margen desconocido, «sin dato»', () => {
    const list = [outcome('robust', Infinity), outcome('budget', Infinity, { robustness: null })];
    expect(zoneMarginText({ ...zoneMarginOf(list)!, condition: null })).toBe('Margen sin dato');
    expect(summaryText('D', list)).toBe('D: 2 conclusiones · la más frágil con dato, más de 4 σ (robusta) · 1 sin dato confiable');
  });
  it('con una conclusión sin dato confiable dice «sin dato», nunca «> 4 σ»', () => {
    const m = zoneMarginOf([outcome('robust', Infinity), outcome('robust', Infinity, { incomplete: true, warning: 'A 2,0 σ el motor no dio dato.' })]);
    expect(m!.robustness).toBeNull();
    expect(zoneMarginText({ ...m!, condition: null })).toBe('Margen sin dato');
  });
  it('marca el análisis condicional', () => {
    expect(fixedCondition([], ['vshCutoff'])).toBeNull();
    expect(fixedCondition(['vshCutoff', 'phiCutoff'], ['phiCutoff', 'vshCutoff'])).toBe('con cortes fijos');
    expect(fixedCondition(['m'], ['vshCutoff'])).toBe('con 1 parámetro fijo');
    expect(fixedCondition(['m', 'vshCutoff'], ['vshCutoff'])).toBe('con 2 parámetros fijos');
  });
});

describe('búsqueda diferida del objetivo (flechas)', () => {
  afterEach(() => vi.useRealTimers());
  const setup = (cur: { key: string; busy: boolean }) => {
    vi.useFakeTimers();
    const calls: [string, number][] = [];
    const d = createDeferredSearch(700, (k, v) => calls.push([k, v]), () => cur);
    return { d, calls, cur };
  };
  it('busca una sola vez, con el último valor, tras la pausa', () => {
    const { d, calls } = setup({ key: 'D', busy: false });
    d.schedule('D', 30);
    vi.advanceTimersByTime(300);
    d.schedule('D', 30.5);
    vi.advanceTimersByTime(699);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual([['D', 30.5]]);
    expect(d.pending()).toBe(false);
  });
  it('flecha y después Enter (o Buscar, Analizar, cambiar métrica): la acción explícita cancela la diferida', () => {
    const { d, calls } = setup({ key: 'D', busy: false });
    d.schedule('D', 30);
    d.cancel();
    vi.advanceTimersByTime(2000);
    expect(calls).toEqual([]);
  });
  it('flecha y cambio de zona: no busca en la zona vieja', () => {
    const { d, calls, cur } = setup({ key: 'D', busy: false });
    d.schedule('D', 30);
    cur.key = 'E';
    vi.advanceTimersByTime(700);
    expect(calls).toEqual([]);
  });
  it('flecha y después «Analizar»: no cancela el análisis en curso', () => {
    const { d, calls, cur } = setup({ key: 'D', busy: false });
    d.schedule('D', 30);
    cur.busy = true;
    vi.advanceTimersByTime(700);
    expect(calls).toEqual([]);
  });
});
