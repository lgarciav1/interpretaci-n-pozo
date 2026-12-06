import { describe, expect, it } from 'vitest';
import { sanitizeTrend } from '../src/core/trends';
import { limitInclude, plotIntervalOf } from '../src/app/interval/store';
import { histogramModes } from '../src/plots/histogram/histogram';
import { grSandLimit } from '../src/plots/params';
import { evaluateTrend } from '../src/plots/trend/compute';
import type { ResolvedSeries } from '../src/plots/trend/series';
import { psiPerMFromDensity } from '../src/petro/pressure';
import { fluidSlopePerMetre, manualAtSlope } from '../src/modules/mdt/slope';

describe('GR limpio y sucio sobre el histograma', () => {
  it('encuentra los dos picos y no inventa extremos si hay uno solo', () => {
    const clean = Array.from({ length: 80 }, (_, i) => 28 + (i % 7));
    const shale = Array.from({ length: 80 }, (_, i) => 118 + (i % 7));
    const modes = histogramModes(Float64Array.from([...clean, ...shale]));
    expect(modes).not.toBeNull();
    expect(modes!.clean).toBeLessThan(50);
    expect(modes!.shale).toBeGreaterThan(100);
    expect(modes!.shale - modes!.clean).toBeGreaterThan(5);
    expect(histogramModes(Float64Array.from({ length: 40 }, () => 40))).toBeNull();
  });

  it('el corte de arena cae entre GR limpio y GR arcilla', () => {
    expect(grSandLimit(30, 120, 0.4)).toBeCloseTo(66);
    expect(grSandLimit(120, 30, 0.4)).toBeNaN();
  });
});

describe('pendiente de fluido en MDT', () => {
  it('fija la pendiente y deja la presión del medio del tramo', () => {
    const slope = fluidSlopePerMetre(1.05, 'psi');
    expect(slope).toBeCloseTo(psiPerMFromDensity(1.05));
    const span: [number, number] = [8000, 8100];
    const manual = manualAtSlope(span, (x) => 5000 + 2 * (x - 8050), slope!);
    expect(manual).not.toBeNull();
    const mid = 8050;
    const yMid = manual![0].y + slope! * (mid - manual![0].x);
    expect(yMid).toBeCloseTo(5000);
    expect((manual![1].y - manual![0].y) / (manual![1].x - manual![0].x)).toBeCloseTo(slope!);
  });

  it('una tendencia manual con pendiente fija no usa el segundo punto guardado', () => {
    const series: ResolvedSeries = {
      ref: { provider: 'mdt', key: 's' },
      label: 'P',
      x: Float64Array.from([1000, 1010, 1020]),
      y: Float64Array.from([5000, 5100, 5200]),
      xUnit: 'm',
      yUnit: 'psi',
      xScale: 'linear',
      yScale: 'linear',
      xIsDepth: true,
      pointKey: (i) => String(i),
    };
    const result = evaluateTrend(
      {
        id: 't',
        name: 'Agua',
        visible: true,
        series: series.ref,
        model: 'linear',
        mode: 'manual',
        selection: { excluded: [], top: 1000, base: 1020 },
        manual: [
          { x: 1000, y: 5000 },
          { x: 1020, y: 9000 },
        ],
        pinnedSlope: 1.5,
        extend: false,
      },
      series,
      [],
    );
    expect(result.coeffs?.b).toBeCloseTo(1.5);
    expect(result.coeffs?.a).toBeCloseTo(5000 - 1.5 * 1000);
  });

  it('guarda la pendiente fija al abrir el proyecto', () => {
    const spec = sanitizeTrend(
      {
        id: 't',
        name: 'Agua',
        visible: true,
        series: { provider: 'mdt', key: 's' },
        model: 'linear',
        mode: 'manual',
        selection: { excluded: [] },
        manual: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        pinnedSlope: 0.8,
        extend: false,
      },
      'test',
      () => {},
    );
    expect(spec?.pinnedSlope).toBe(0.8);
  });
});

describe('intervalo de trabajo', () => {
  it('limita las muestras solo cuando el tramo está prendido', () => {
    const depth = Float64Array.from([10, 20, 30, 40]);
    const all = () => true;
    expect(plotIntervalOf({ top: 15, base: 35, limitPlots: true })).toEqual({ top: 15, base: 35 });
    expect(plotIntervalOf({ top: 15, base: 35, limitPlots: false })).toBeNull();
    const include = limitInclude(depth, all, { top: 15, base: 35 });
    expect([0, 1, 2, 3].filter(include)).toEqual([1, 2]);
  });
});
