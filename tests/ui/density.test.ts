/** Densidad profesional (U05): objetivos táctiles ≥ 24 px, texto base ≥ 12 px, parámetros en dos renglones y KPIs sin truncamiento. */
import { describe, expect, it } from 'vitest';
import { BASE_TOKENS } from '../../src/ui/tokens';
import { DEFAULT_UI_SCALE } from '../../src/ui/uiScale';
import paramControlTsx from '../../src/app/components/ParamControl.tsx?raw';

const nodeFs = 'node:fs';
const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync: (p: URL, enc: 'utf8') => string };
const readCss = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const fieldsCss = readCss('../../src/ui/components/fields.css');
const shellCss = readCss('../../src/app/shell/shell.css');
const tableCss = readCss('../../src/ui/components/table.css');
const zsumCss = readCss('../../src/modules/zone-summary/panel.css');
const volCss = readCss('../../src/modules/volumetrics/panel.css');
const glanceCss = readCss('../../src/app/glance/glance.css');
const fcapCss = readCss('../../src/modules/flow-capacity/panel.css');

describe('densidad profesional (U05)', () => {
  it('mantiene controles ≥ 24 px, texto base ≥ 12 px y Normal por defecto', () => {
    expect(BASE_TOKENS.size.controlSm).toBeGreaterThanOrEqual(24);
    expect(BASE_TOKENS.text.sm).toBeGreaterThanOrEqual(12);
    expect(BASE_TOKENS.text.md).toBeGreaterThanOrEqual(12);
    expect(DEFAULT_UI_SCALE).toBe('normal');
    expect(fieldsCss).toMatch(/\.ui-field__head\s*\{[^}]*min-height:\s*calc\(24px \* var\(--ui-scale\)\)/);
    expect(fieldsCss).toMatch(/\.ui-slider\s*\{[^}]*height:\s*calc\(24px \* var\(--ui-scale\)\)/);
    expect(shellCss).toMatch(/\.method\s*\{[^}]*min-height:\s*calc\(24px \* var\(--ui-scale\)\)/);
  });

  it('separa la fila de parámetro en dos renglones y compacta espaciados y tablas', () => {
    expect(paramControlTsx).toContain('numberControl');
    expect(paramControlTsx).toContain('<Slider');
    expect(paramControlTsx).toContain('<NumberField');
    // El campo numérico va en `aside` y no junto al slider dentro de `SliderField`.
    expect(paramControlTsx).not.toContain('SliderField');
    expect(shellCss).toMatch(/\.module-panel__params\s*\{[^}]*gap:\s*var\(--space-2-5\)/);
    expect(tableCss).toMatch(/\.ui-table--dense th, \.ui-table--dense td\s*\{[^}]*padding:\s*calc\(3px \* var\(--ui-scale\)\)/);
  });

  it('evita truncamiento con puntos suspensivos en tarjetas KPI', () => {
    for (const css of [zsumCss, volCss, glanceCss, fcapCss]) {
      expect(css).not.toContain('text-overflow: ellipsis');
    }
    expect(zsumCss).toMatch(/\.zsum-kpi__sub\s*\{[^}]*white-space:\s*normal/);
    expect(volCss).toMatch(/\.vol-kpi__sub\s*\{[^}]*white-space:\s*normal/);
    expect(fcapCss).toMatch(/\.fcap-kpi__sub\s*\{[^}]*white-space:\s*normal/);
  });
});
