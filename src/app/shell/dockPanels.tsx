/**
 * PANELES DEL DOCK — la lista de pestañas de la franja inferior del centro: los de la app (una entrada acá) y los que
 * aporten los módulos en `src/modules/<id>/dock.tsx` (`dockPanels: DockPanelDef[]`, descubiertos solos; van antes de
 * «Motor»). `useBadge` es un hook opcional (contador junto al título). Contrato: `src/ui/dockPanel.ts`.
 */
import type { ReactNode } from 'react';
import type { OutputRecord } from '../../core/engine/engine';
import type { TableValue, ZoneScalarValue } from '../../core/module';
import { convert, unitLabel, type UnitId } from '../../core/units';
import { registry } from '../../modules';
import { Badge, DataTable, EmptyState, Section, formatNumber, useFlash } from '../../ui';
import type { DockPanelDef } from '../../ui/dockPanel';
import { selectActiveEntry, useProject } from '../store/project';
import { useResults } from '../store/results';
import { TrendsPanel } from '../trends/TrendsPanel';
import { GlancePanel } from '../glance/GlancePanel';
import { ASSISTANT_PANEL } from '../assistant/dock';
import { DiagnosticsPanel, useUnseenDiagnosticsBadge } from '../diagnostics/DiagnosticsPanel';
import { GLANCE_PANEL_ID } from '../store/ui';
import { ProvenancePanel } from '../provenance/ProvenancePanel';
import { PROVENANCE_PANEL_ID } from '../provenance/store';
import { ViewsPanel } from '../views/ViewsPanel';
import { VIEWS_PANEL_ID } from '../views/store';
import { activeWellViews } from '../../core/state/views';

export type { DockPanelDef } from '../../ui/dockPanel';

function Flash({ value, children }: { value: unknown; children: ReactNode }) {
  const flash = useFlash(value);
  return (
    <span className="ui-flash dock-flash" data-flash={flash}>
      {children}
    </span>
  );
}

const num = (v: unknown, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? formatNumber(v, { digits: d }) : '—');
const unitSuffix = (u: string | undefined) => (u && u !== 'unitless' ? ` (${unitLabel(u)})` : '');

/**
 * Cómo mostrar valores de una unidad: los volúmenes en m³ se pasan a Mm³ o MMm³ según el mayor valor (un OOIP
 * de millones de m³ con tres decimales no se lee); el resto, con decimales según la unidad.
 */
interface Display {
  unit: UnitId | undefined;
  digits: number;
  value(v: unknown): unknown;
}
function displayFor(unit: UnitId | undefined, values: readonly unknown[]): Display {
  if (unit === 'm3') {
    const max = Math.max(0, ...values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.abs(v) : 0)));
    const to: UnitId = max >= 1e9 ? 'MMm3' : 'Mm3';
    return { unit: to, digits: to === 'MMm3' ? 2 : 1, value: (v) => (typeof v === 'number' ? convert(v, 'm3', to) : v) };
  }
  const digits = unit === 'm' || unit === 'mD' || unit === 'Mm3' || unit === '%' ? 1 : unit === 'MMm3' || unit === 'MMbbl' || unit === 'Bcf' || unit === 'km2' ? 2 : 3;
  return { unit, digits, value: (v) => v };
}

interface ZoneRow {
  id: string;
  name: string;
}

/** Valores por zona (salidas `zoneScalar`): una tabla con una fila por zona y una columna por salida. */
function ZoneScalarsTable({ outputs }: { outputs: readonly OutputRecord[] }) {
  const zones = useProject((s) => selectActiveEntry(s)?.interpretation.zones);
  const rows: ZoneRow[] = [...(zones ?? [])].sort((a, b) => a.top - b.top).map((z) => ({ id: z.id, name: z.name }));
  return (
    <Section title="Valores por zona">
      <DataTable<ZoneRow>
        dense
        data-testid="zone-scalars"
        rows={rows}
        rowKey={(r) => r.id}
        empty="No hay zonas definidas."
        columns={[
          { key: 'zone', header: 'Zona', align: 'left', render: (r) => r.name },
          ...outputs.map((o) => {
            const d = displayFor(o.unit, Object.values(o.value as ZoneScalarValue));
            return {
              key: o.key,
              header: `${o.label}${unitSuffix(d.unit)}${o.active ? '' : ' · alternativa'}`,
              title: registry.get(o.moduleId)?.name ?? o.moduleId,
              align: 'num' as const,
              render: (r: ZoneRow) => {
                const v = (o.value as ZoneScalarValue)[r.id];
                return <Flash value={v}>{num(d.value(v), d.digits)}</Flash>;
              },
            };
          }),
        ]}
      />
    </Section>
  );
}

// Una tabla por muestra puede tener decenas de miles de celdas. Animarlas juntas bloquea
// los frames al restaurar/recalcular; las tablas grandes conservan todos sus valores sin destellos.
const MAX_TABLE_FLASH_CELLS = 200;

function ResultsPanel() {
  const result = useResults((s) => s.result);
  const tables = result?.outputs.filter((o) => o.kind === 'table' && !o.hidden) ?? [];
  const scalars = result?.outputs.filter((o) => o.kind === 'scalar') ?? [];
  const readyScalars = scalars.filter((s) => typeof s.value === 'number' && Number.isFinite(s.value));
  const pendingScalars = scalars.filter((s) => typeof s.value !== 'number' || !Number.isFinite(s.value));
  const pendingModules = [...new Set(pendingScalars.map((s) => registry.get(s.moduleId)?.name ?? s.moduleId))];
  const zoneScalars = result?.outputs.filter((o) => o.kind === 'zoneScalar') ?? [];
  if (tables.length === 0 && scalars.length === 0 && zoneScalars.length === 0) {
    return <EmptyState size="sm" icon="table" title="Todavía no hay resultados" description="Abrí un paso con módulos y ajustá sus parámetros: las tablas y los valores calculados aparecen acá." />;
  }
  return (
    <div className="dock-results">
      {readyScalars.length > 0 && (
        <div className="stat-grid">
          {readyScalars.map((s) => {
            const d = displayFor(s.unit, [s.value]);
            return (
            <div key={s.key} className={`stat${s.active ? '' : ' is-alternative'}`}>
              <div className="stat__label">{s.label}</div>
              <div className="stat__value num">
                <Flash value={s.value}>{num(d.value(s.value), d.digits)}</Flash>
                {d.unit && d.unit !== 'unitless' && <span className="stat__unit">{unitLabel(d.unit)}</span>}
              </div>
              <div className="stat__source">
                {registry.get(s.moduleId)?.name ?? s.moduleId}
                {!s.active && (
                  <Badge tone="info" variant="outline">
                    alternativa
                  </Badge>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}
      {pendingScalars.length > 0 && (
        <p className="dock-results__pending">
          Sin calcular todavía ({pendingScalars.length}): {pendingModules.join(', ')}.
        </p>
      )}
      {zoneScalars.length > 0 && <ZoneScalarsTable outputs={zoneScalars} />}
      {tables.map((t) => {
        const spec = Object.values(registry.get(t.moduleId)!.outputs).find((s) => s.kind === 'table' && s.port === t.port);
        const columns = spec?.kind === 'table' ? spec.columns : [];
        const rows = (t.value as TableValue).rows;
        const flashCells = rows.length * columns.filter((c) => c.kind !== 'text').length <= MAX_TABLE_FLASH_CELLS;
        const totalRow = (r: Record<string, unknown>) => ({ 'data-total': r[columns[0]?.key ?? ''] === 'Total' ? '' : undefined });
        return (
          <Section
            key={t.key}
            title={t.label}
            meta={
              <>
                {registry.get(t.moduleId)?.name}
                {!t.active && (
                  <>
                    {' '}
                    <Badge tone="info" variant="outline">
                      alternativa
                    </Badge>
                  </>
                )}
              </>
            }
          >
            <DataTable
              dense
              data-testid={`table-${t.port}`}
              rows={rows}
              rowKey={(_, i) => String(i)}
              className="dock-table"
              rowProps={totalRow}
              columns={columns.map((c) => ({
                key: c.key,
                header: `${c.label}${unitSuffix(c.unit)}`,
                align: c.kind === 'text' ? 'left' : 'num',
                render: (r: Record<string, unknown>) => {
                  if (c.kind === 'text') return String(r[c.key] ?? '');
                  // Conteos (enteros sin unidad) sin decimales: «599», no «599,000».
                  const v = r[c.key];
                  const d = !c.unit && typeof v === 'number' && Number.isInteger(v) ? 0 : displayFor(c.unit, []).digits;
                  return flashCells ? <Flash value={v}>{num(v, d)}</Flash> : <span className="dock-flash">{num(v, d)}</span>;
                },
              }))}
            />
          </Section>
        );
      })}
    </div>
  );
}

function EnginePanel() {
  const { result, busy, error, mode } = useResults();
  return (
    <div className="dock-pad">
      <dl className="kv kv--wide" data-testid="engine-stats">
        <dt>Ejecución</dt>
        <dd data-testid="engine-mode">{mode === 'worker' ? 'Web Worker' : mode === 'in-process' ? 'hilo principal (sin worker)' : '—'}</dd>
        <dt>Estado</dt>
        <dd>{busy ? 'calculando…' : error ? 'con error' : 'listo'}</dd>
        <dt>Cálculo n.º</dt>
        <dd className="num" data-testid="engine-seq">
          {result?.seq ?? '—'}
        </dd>
        <dt>Tiempo en el motor</dt>
        <dd className="num" data-testid="engine-ms">
          {result ? `${result.stats.ms.toFixed(2)} ms` : '—'}
        </dd>
        <dt>Ida y vuelta</dt>
        <dd className="num">{result ? `${result.roundTripMs.toFixed(1)} ms` : '—'}</dd>
        <dt>Recalculados</dt>
        <dd data-testid="engine-recomputed">{result ? result.stats.recomputed.join(', ') || 'ninguno (caché)' : '—'}</dd>
        <dt>Reusados</dt>
        <dd>{result ? result.stats.reused.join(', ') || '—' : '—'}</dd>
        <dt>Pedidos coalescidos</dt>
        <dd className="num">{result?.coalesced ?? 0}</dd>
      </dl>
    </div>
  );
}

const found = import.meta.glob<{ dockPanels?: DockPanelDef[] }>('../../modules/*/dock.tsx', { eager: true });

/** Paneles de los módulos (válidos y sin ids repetidos con los de la app ni entre sí). */
export function collectDockPanels(files: Record<string, { dockPanels?: DockPanelDef[] }>, reserved: readonly string[]): DockPanelDef[] {
  const ids = new Set(reserved);
  const out: DockPanelDef[] = [];
  for (const [path, mod] of Object.entries(files)) {
    if (!Array.isArray(mod.dockPanels)) {
      console.warn(`${path} no exporta 'dockPanels' (DockPanelDef[]); se ignora.`);
      continue;
    }
    for (const p of mod.dockPanels) {
      if (!p || typeof p.id !== 'string' || typeof p.title !== 'string' || typeof p.component !== 'function') {
        console.warn(`${path}: panel del dock inválido (falta id, título o componente); se ignora.`);
        continue;
      }
      if (ids.has(p.id)) {
        console.warn(`${path}: el panel del dock '${p.id}' está repetido; se ignora.`);
        continue;
      }
      ids.add(p.id);
      out.push(p);
    }
  }
  return out;
}

const APP_PANELS: readonly DockPanelDef[] = [
  // Primera: el resumen de un vistazo de la zona elegida (docs/decisiones/0068).
  {
    id: GLANCE_PANEL_ID,
    title: 'Resumen',
    icon: 'sigma',
    description: 'Síntesis petrofísica rápida de la zona o del pozo.',
    keywords: ['vistazo', 'sintesis', 'zona'],
    component: GlancePanel,
  },
  {
    id: 'results',
    title: 'Tablas',
    icon: 'table',
    description: 'Tablas de salida y valores escalares por zona y del pozo.',
    keywords: ['resultados', 'tablas', 'valores', 'escalares'],
    component: ResultsPanel,
    useBadge: () => useResults((s) => s.result?.outputs.filter((o) => o.kind !== 'curve' && !o.hidden).length || null),
  },
  {
    id: 'diagnostics',
    title: 'Avisos',
    icon: 'warning',
    description: 'Errores, advertencias y mensajes de cálculo por paso y zona.',
    keywords: ['diagnosticos', 'alertas', 'errores', 'advertencias'],
    component: DiagnosticsPanel,
    // Solo los no vistos (docs/decisiones/0072).
    useBadge: useUnseenDiagnosticsBadge,
  },
  // «¿De dónde sale este número?»: la cadena de una muestra (docs/decisiones/0074). Se abre desde el menú del perfil.
  {
    id: PROVENANCE_PANEL_ID,
    title: 'Origen',
    icon: 'lineage',
    description: 'Trazabilidad completa de fórmulas, entradas y parámetros de una muestra.',
    keywords: ['procedencia', 'traza', 'de donde sale'],
    component: ProvenancePanel,
  },
  {
    id: 'trends',
    title: 'Tendencias',
    icon: 'trend',
    description: 'Rectas de tendencia, regresiones y envolventes sobre tramos del perfil.',
    keywords: ['tendencias', 'compactacion', 'lineas'],
    component: TrendsPanel,
    useBadge: () => useProject((s) => selectActiveEntry(s)?.interpretation.trends.length || null),
  },
  // Vistas guardadas y modo defensa (docs/decisiones/0075).
  {
    id: VIEWS_PANEL_ID,
    title: 'Vistas',
    icon: 'views',
    description: 'Vistas guardadas de tramos y modo de presentación para defensa.',
    keywords: ['defensa', 'presentacion', 'encuadres'],
    component: ViewsPanel,
    useBadge: () => useProject((s) => activeWellViews(s.project).length || null),
  },
];
const ENGINE_PANEL: DockPanelDef = {
  id: 'engine',
  title: 'Motor',
  icon: 'cpu',
  description: 'Estado del trabajador de cálculo, caché y tiempos por corrida.',
  keywords: ['rendimiento', 'worker', 'calculo'],
  component: EnginePanel,
};

export const DOCK_PANELS: readonly DockPanelDef[] = [...APP_PANELS, ...collectDockPanels(found, [...APP_PANELS, ASSISTANT_PANEL, ENGINE_PANEL].map((p) => p.id)), ASSISTANT_PANEL, ENGINE_PANEL];

