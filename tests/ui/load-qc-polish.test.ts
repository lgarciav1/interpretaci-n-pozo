/** Pulido de carga y QC (U06): ancho uniforme entre pasos y gravedad sobria en punto y etiqueta de estado. */
import { describe, expect, it } from 'vitest';
import qcTsx from '../../src/app/components/Qc.tsx?raw';
import { QC_STATUS_LABEL } from '../../src/app/components/Qc';

const nodeFs = 'node:fs';
const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync: (p: URL, enc: 'utf8') => string };
const readCss = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const loadWellCss = readCss('../../src/app/components/load-well.css');
const qcCss = readCss('../../src/app/components/qc.css');

describe('pulido de carga y QC (U06)', () => {
  it('fija el ancho del diálogo de carga y reserva el canal de scroll en los 3 pasos', () => {
    expect(loadWellCss).toMatch(/\.lw-dialog\s*\{[^}]*width:\s*min\(calc\(1040px \* var\(--ui-scale\)\)/);
    expect(loadWellCss).toMatch(/\.lw-dialog\s*\{[^}]*max-width:\s*calc\(1040px \* var\(--ui-scale\)\)/);
    expect(loadWellCss).toMatch(/\.lw-dialog \.ui-dialog__body\s*\{[^}]*scrollbar-gutter:\s*stable/);
    expect(loadWellCss).toMatch(/\.lw-dialog \.ui-dialog__body\s*\{[^}]*min-height:\s*calc\(420px \* var\(--ui-scale\)\)/);
  });

  it('muestra la gravedad en el punto y la etiqueta de estado sin teñir observaciones de advertencia', () => {
    expect(qcTsx).toContain('data-status={c.status}');
    expect(QC_STATUS_LABEL).toEqual({ ok: 'Bien', warning: 'Revisar', bad: 'Mala' });
    expect(qcCss).toMatch(/\.qc-status\[data-status='warning'\]\s*\{[^}]*color:\s*var\(--color-warn-text\)/);
    expect(qcCss).toMatch(/\.qc-status\[data-status='bad'\]\s*\{[^}]*color:\s*var\(--color-error-text\)/);
    expect(qcCss).toMatch(/\.qc-reasons li\[data-severity='warning'\]\s*\{\s*color:\s*var\(--color-text\);\s*\}/);
    expect(qcCss).toMatch(/\.qc-reasons li\[data-severity='bad'\]\s*\{\s*color:\s*var\(--color-error-text\);\s*\}/);
  });
});
