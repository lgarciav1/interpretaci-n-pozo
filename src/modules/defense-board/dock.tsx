/**
 * Tablero de defensa: espesores, histograma de GR, ley k–φ, contactos MDT y la figura, en un solo panel.
 */
import { useMemo } from 'react';
import { commitPlotConfig } from '../../app/plots/connect';
import { depthIntervalInputOf } from '../../app/interval/curves';
import { IntervalControls } from '../../app/interval/IntervalControls';
import { useWorkInterval } from '../../app/interval/store';
import { selectActiveEntry, useProject } from '../../app/store/project';
import { useResults } from '../../app/store/results';
import { useUi } from '../../app/store/ui';
import { plotConfig } from '../../core/state/plots';
import type { TableCell, TableValue } from '../../core/module';
import { CORE_DOCK_ID } from '../core/model';
import { effectivePermCoreModel } from '../perm-core/params';
import { HISTOGRAM_DOCK_ID } from '../histogram/dock';
import { CONTACT_LABEL, type ContactKind } from '../mdt/model';
import { mdtAnalysis } from '../mdt/series';
import { summarizeDepthInterval } from '../../petro/summary';
import { isPowerPermModel } from '../../petro/permeability';
import { THICKNESS_SHORT } from '../../core/thicknessLabels';
import { Button, EmptyState, formatNumber } from '../../ui';
import { ThicknessNest } from '../../ui/components/ThicknessNest';
import type { DockPanelDef } from '../../ui/dockPanel';
import './dock.css';

const num = (c: TableCell | undefined): number | null => (typeof c === 'number' && Number.isFinite(c) ? c : null);

function lawText(where: string, model: ReturnType<typeof effectivePermCoreModel>['model']): string {
  if (isPowerPermModel(model)) {
    return `${where}: potencial de corona · logaritmo del factor ${formatNumber(model.a, { digits: 2 })} · exponente ${formatNumber(model.b, { digits: 2 })}`;
  }
  return `${where}: exponencial de corona · a ${formatNumber(model.a, { digits: 2 })} · b ${formatNumber(model.b, { digits: 2 })}`;
}
const m1 = (v: number | null) => formatNumber(v, { digits: 1 });

function DefenseDock() {
  const entry = useProject(selectActiveEntry);
  const result = useResults((s) => s.result);
  const top = useWorkInterval((s) => s.top);
  const base = useWorkInterval((s) => s.base);
  const well = entry?.well;
  const interpretation = entry?.interpretation;
  const rows = useMemo(() => {
    const out = result?.outputs.find((o) => o.moduleId === 'zone-summary' && o.port === 'ZONE_SUMMARY');
    return (out?.value as TableValue | undefined)?.rows ?? [];
  }, [result]);
  const interval = useMemo(() => {
    if (!well || !interpretation || top == null || base == null) return null;
    const input = depthIntervalInputOf(well, interpretation, result);
    if (!input) return null;
    return summarizeDepthInterval(input, top, base);
  }, [well, interpretation, result, top, base]);
  const contacts = useMemo(() => (well && interpretation ? mdtAnalysis(well, interpretation).contacts : []), [well, interpretation]);
  const permLines = useMemo(() => {
    if (!interpretation) return [];
    const local = interpretation.zones.flatMap((z) => {
      const fit = effectivePermCoreModel(interpretation.params, z.id);
      return fit.origin === 'local' ? [lawText(`Zona ${z.name}`, fit.model)] : [];
    });
    if (local.length > 0) return local;
    const global = effectivePermCoreModel(interpretation.params, null);
    return [lawText(global.origin === 'default' ? 'Sin ley aplicada' : 'Global', global.model)];
  }, [interpretation]);

  if (!entry) return <EmptyState size="sm" icon="book" title="Sin pozo" description="Cargá un pozo para armar la defensa." />;

  const openHistogram = () => {
    const project = useProject.getState().project;
    const wellId = project.activeWellId;
    if (wellId && !plotConfig(project, wellId, 'histogram').byZone) {
      commitPlotConfig('histogram', { byZone: true }, 'Superponer zonas en el histograma');
    }
    useUi.getState().openPanel(HISTOGRAM_DOCK_ID);
  };

  return (
    <div className="defense" data-testid="defense-board">
      <header className="defense__head">
        <h2>Tablero de defensa</h2>
        <Button size="sm" variant="secondary" icon="download" onClick={() => useUi.getState().set({ exportOpen: true })}>
          Exportar figura
        </Button>
      </header>

      <section className="defense__block" aria-label="Intervalo de trabajo">
        <h3>Intervalo de trabajo</h3>
        <IntervalControls />
        {interval && (
          <ThicknessNest
            name="Intervalo"
            gross={interval.gross}
            sand={Number.isFinite(interval.netSand) ? interval.netSand : null}
            permeable={interval.hasNetRes ? interval.netRes : null}
            useful={interval.hasNetPay ? interval.netPay : null}
          />
        )}
      </section>

      <section className="defense__block" aria-label="Espesores">
        <h3>Espesores</h3>
        <p className="defense__legend">
          {THICKNESS_SHORT.netSand} · {THICKNESS_SHORT.netRes} · {THICKNESS_SHORT.netPay} / {THICKNESS_SHORT.gross}
        </p>
        {rows.length === 0 ? (
          <p className="defense__empty">Todavía no hay sumario. Completá arcilla, porosidad, Sw y los cortes.</p>
        ) : (
          <div className="defense__nests">
            {rows.map((r, i) => {
              const name = String(r.zone ?? '');
              const zone = interpretation?.zones.find((z) => z.name === name);
              return (
                <ThicknessNest
                  key={`${name}-${i}`}
                  name={name}
                  color={zone?.color}
                  gross={num(r.gross)}
                  sand={num(r.netSand)}
                  permeable={num(r.netRes)}
                  useful={num(r.netPay)}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="defense__block" aria-label="GR y corona">
        <h3>GR y ley k–φ</h3>
        <div className="defense__actions">
          <Button size="sm" variant="secondary" icon="histogram" onClick={openHistogram}>
            Histograma de GR
          </Button>
          <Button size="sm" variant="secondary" icon="layers" onClick={() => useUi.getState().openPanel(CORE_DOCK_ID)}>
            Corona
          </Button>
        </div>
        {permLines.map((line) => (
          <p key={line} className="defense__note">
            {line}
          </p>
        ))}
      </section>

      <section className="defense__block" aria-label="Contactos MDT">
        <h3>Contactos</h3>
        {contacts.length === 0 ? (
          <p className="defense__empty">Todavía no hay un contacto. Trazá dos gradientes en Presiones MDT.</p>
        ) : (
          <ul className="defense__contacts">
            {contacts.map((c) => (
              <li key={`${c.upper.id}|${c.lower.id}`}>
                <ContactLine kind={c.kind} depth={c.depth} />
              </li>
            ))}
          </ul>
        )}
        <Button size="sm" variant="ghost" icon="trend" onClick={() => useUi.getState().openPanel('mdt')}>
          Presiones MDT
        </Button>
      </section>
    </div>
  );
}

function ContactLine({ kind, depth }: { kind: ContactKind; depth: number | null }) {
  return (
    <span className="defense__contact">
      <strong>{kind}</strong>
      <span>{depth != null ? `${m1(depth)} m` : 'sin corte'}</span>
      <span className="defense__contact-long">{CONTACT_LABEL[kind].long}</span>
    </span>
  );
}

export const dockPanels: DockPanelDef[] = [
  {
    id: 'defense',
    title: 'Tablero',
    icon: 'book',
    description: 'Espesores, GR, ley k–φ, contactos y la figura, para defender la interpretación.',
    keywords: ['defensa', 'espesor', 'owc', 'histograma', 'contacto'],
    component: DefenseDock,
  },
];
