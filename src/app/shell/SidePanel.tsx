/**
 * Panel lateral derecho (disposición de fábrica, docs/decisiones/0068): UNA columna con dos vistas, el paso del flujo
 * (el inspector) y los paneles (Resumen, Resultados, gráficos de los módulos…), elegidas desde una barra vertical de
 * pestañas con rótulo pegada al borde derecho (las fijas y «Más», docs/decisiones/0069). Plegado, queda solo la barra: cada pestaña lo vuelve a abrir.
 *
 * El inspector y los paneles quedan montados (ocultos) al cambiar de vista: no pierden su estado. Los gráficos pesados
 * solo dibujan a la vista (`panelVisible`).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Button, Icon, IconButton, Tooltip, isTypingTarget, type IconName } from '../../ui';
import { getPlotLink } from '../../plots/link';
import { isLoupeOpen } from '../../viewer/loupe';
import { selectActiveEntry, useProject } from '../store/project';
import { useUi } from '../store/ui';
import { useViewer } from '../store/viewer';
import { useTrendsUi } from '../trends/store';
import { toggleDefense } from '../views/actions';
import { DOCK_PANELS } from './dockPanels';
import { Inspector } from './Inspector';
import { CenterPlotButton, currentPanelId, ExpandableFrame, ExpandButton, PanelBodies, usePanelBadges } from './PanelHost';
import { DEFAULT_PINNED_IDS, REQUIRED_TOOL_IDS } from './toolLibrary';
import { readWellToolPrefs, useToolLibrary } from './toolLibraryStore';
import { ToolLibraryPanel } from './ToolLibraryPanel';

const ID_BASE = 'side';
/** Pestaña del paso del flujo (no es un panel del dock). */
export const STEP_TAB = '__step';
/** Pestaña de la biblioteca de herramientas en el riel. */
export const LIBRARY_TAB = '__library';

interface RailItem {
  id: string;
  title: string;
  /** Rótulo corto bajo el ícono (el título completo va en el tooltip). */
  short: string;
  icon: IconName;
  badge: ReactNode;
}

/**
 * Pestañas fijas de la barra, en este orden (docs/decisiones/0069): el resumen y las tablas, y después los módulos
 * obligatorios. El resto de los paneles (los que aporte cualquier módulo, sin registrarse acá) va al menú «Más»; el que
 * esté abierto se suma a la barra mientras se usa. `short` es el rótulo bajo el ícono cuando el título no entra.
 */
export const RAIL_PINNED: readonly { id: string; short?: string; group: 'summary' | 'required' }[] = [
  { id: 'glance', group: 'summary' },
  { id: 'results', group: 'summary' },
  { id: 'diagnostics', group: 'summary' },
  { id: 'crossplot', group: 'required' },
  { id: 'histogram', group: 'required' },
  { id: 'mdt', group: 'required' },
  { id: 'core', group: 'required' },
  { id: 'trends', group: 'required' },
];

const hasBadge = (b: ReactNode) => b !== null && b !== undefined && b !== false;

/** Puro: reparte los paneles entre el riel (fijados + el abierto si no está fijado) y la biblioteca. */
export function splitRail<T extends { id: string }>(
  panels: readonly T[],
  current: string | null,
  pinnedIds: readonly string[] = DEFAULT_PINNED_IDS,
): { pinned: T[]; extra: T | null; more: T[] } {
  const byId = new Map(panels.map((p) => [p.id, p]));
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const id of pinnedIds) {
    if (!seen.has(id) && byId.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  for (const req of REQUIRED_TOOL_IDS) {
    if (!seen.has(req) && byId.has(req)) {
      seen.add(req);
      orderedIds.push(req);
    }
  }
  const pinned = orderedIds.map((id) => byId.get(id)!);
  const more = panels.filter((p) => !seen.has(p.id));
  return { pinned, extra: more.find((p) => p.id === current) ?? null, more };
}

/**
 * Barra vertical de pestañas (role="tablist", flechas arriba/abajo, Inicio/Fin) con ícono y rótulo; al final, la
 * pestaña de Biblioteca de herramientas y, al pie, disposición y plegado.
 */
function Rail({ items, value, collapsed, onSelect }: { items: readonly (RailItem & { sep?: boolean; testId?: string })[]; value: string; collapsed: boolean; onSelect(id: string): void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const setLayout = useUi((s) => s.setLayout);
  return (
    <nav className="side-rail" aria-label="Vistas del panel lateral">
      <div role="tablist" aria-orientation="vertical" aria-label="Paso, herramientas y biblioteca" className="side-rail__tabs">
        {items.map((t, i) => {
          const selected = !collapsed && t.id === value;
          return (
            <Tooltip key={t.id} content={hasBadge(t.badge) ? <>{t.title} ({t.badge})</> : t.title} placement="left" describe={false}>
              <button
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`${ID_BASE}-tab-${t.id}`}
                aria-selected={selected}
                aria-controls={collapsed ? undefined : `${ID_BASE}-panel-${t.id}`}
                aria-label={t.title}
                tabIndex={t.id === value ? 0 : -1}
                className={`side-rail__tab${t.sep ? ' side-rail__tab--sep' : ''}`}
                data-testid={t.testId ?? `side-tab-${t.id}`}
                onClick={() => onSelect(t.id)}
                onKeyDown={(e) => {
                  const n = items.length;
                  const j = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
                  if (j < 0) return;
                  e.preventDefault();
                  refs.current[j]?.focus();
                  onSelect(items[j]!.id);
                }}
              >
                <Icon name={t.icon} size={16} />
                <span className="side-rail__label" aria-hidden="true">{t.short}</span>
                {hasBadge(t.badge) && <span className="side-rail__badge num">{t.badge}</span>}
              </button>
            </Tooltip>
          );
        })}
      </div>
      <div className="side-rail__foot">
        <IconButton icon="panel-bottom" label="Mover los paneles abajo del perfil" size="sm" data-testid="panels-to-bottom" onClick={() => useUi.getState().placePanels('bottom')} />
        <IconButton
          icon="panel-right"
          label={collapsed ? 'Mostrar el panel lateral' : 'Plegar el panel lateral'}
          size="sm"
          data-testid="side-collapse"
          aria-expanded={!collapsed}
          onClick={() => setLayout({ rightCollapsed: !collapsed })}
        />
      </div>
    </nav>
  );
}

export function SidePanel() {
  const view = useUi((s) => s.sideView);
  const tab = useUi((s) => s.dockTab);
  const taskSpace = useUi((s) => s.taskSpace);
  const presenting = useUi((s) => s.presenting);
  const panelExpanded = useUi((s) => s.panelExpanded);
  const collapsed = useUi((s) => s.readingMode || s.layout.rightCollapsed);
  const wellId = useProject((s) => selectActiveEntry(s)?.well.id ?? null);

  // Esc devuelve un gráfico centrado (`Analizar`) al panel lateral cuando no lo usa un diálogo, menú o selección activa.
  useEffect(() => {
    if (taskSpace !== 'analyze' || presenting || panelExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (isTypingTarget(e.target as HTMLElement | null) || document.querySelector('[role="dialog"], [role="menu"]')) return;
      if (getPlotLink().selection) return;
      if (isLoupeOpen() || useViewer.getState().dragging) return;
      const st = useUi.getState();
      if (st.zoneMarking || st.trackBuilder || useTrendsUi.getState().tool) return;
      if (st.closeCenteredPlot()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [taskSpace, presenting, panelExpanded]);
  const toolVersion = useToolLibrary((s) => s.version);
  const recordRecent = useToolLibrary((s) => s.recordRecent);
  const prefs = readWellToolPrefs(wellId, toolVersion);

  const badges = usePanelBadges();
  const current = currentPanelId(tab);
  const panel = DOCK_PANELS.find((p) => p.id === current)!;
  const all: RailItem[] = DOCK_PANELS.map((p, i) => ({ id: p.id, title: p.title, short: RAIL_PINNED.find((r) => r.id === p.id)?.short ?? p.title, icon: p.icon, badge: badges[i] }));
  const { pinned, extra } = splitRail(all, view === 'panels' ? current : null, prefs.pinned);
  const requiredSet = new Set<string>(REQUIRED_TOOL_IDS);
  const firstRequiredId = pinned.find((p) => requiredSet.has(p.id))?.id;
  const items: (RailItem & { sep?: boolean; testId?: string })[] = [
    { id: STEP_TAB, title: 'Paso del flujo: parámetros del paso abierto', short: 'Paso', icon: 'sliders', badge: null },
    ...pinned.map((p, i) => ({ ...p, sep: i === 0 || p.id === firstRequiredId })),
    ...(extra ? [{ ...extra, sep: true }] : []),
    { id: LIBRARY_TAB, title: 'Biblioteca de herramientas: buscar y fijar paneles', short: 'Biblioteca', icon: 'grid', badge: null, sep: true, testId: 'side-more' },
  ];
  const value = view === 'step' ? STEP_TAB : view === 'library' ? LIBRARY_TAB : current;

  const select = (id: string) => {
    const ui = useUi.getState();
    if (id === STEP_TAB) ui.set({ sideView: 'step' });
    else if (id === LIBRARY_TAB) ui.set({ sideView: 'library', panelExpanded: false });
    else {
      recordRecent(wellId, id);
      ui.set({ dockTab: id, sideView: 'panels' });
    }
    if (collapsed) ui.setLayout({ rightCollapsed: false });
  };

  const openDefendTab = (id: 'glance' | 'assistant' | 'views' | 'defense') => {
    recordRecent(wellId, id);
    const cur = useUi.getState();
    cur.set({
      dockTab: id,
      sideView: 'panels',
      ...(id === 'assistant' ? { assistantModeRequest: { mode: 'defense', seq: (cur.assistantModeRequest?.seq ?? 0) + 1 } } : {}),
    });
  };

  return (
    <aside className={`shell-side shell-side--right shell-side--panels${collapsed ? ' is-collapsed' : ''}`} aria-label="Paso del flujo y paneles" data-testid="side-panel">
      {!collapsed && (
        <div className="side-views">
          {taskSpace === 'defend' && !presenting && (
            <div className="side-defend-strip" data-testid="defend-strip" role="group" aria-label="Accesos de defensa">
              <Button size="sm" variant={view === 'panels' && current === 'defense' ? 'secondary' : 'ghost'} icon="book" onClick={() => openDefendTab('defense')}>
                Tablero
              </Button>
              <Button size="sm" variant={view === 'panels' && current === 'glance' ? 'secondary' : 'ghost'} icon="sigma" onClick={() => openDefendTab('glance')}>
                Resumen
              </Button>
              <Button size="sm" variant={view === 'panels' && current === 'assistant' ? 'secondary' : 'ghost'} icon="help" onClick={() => openDefendTab('assistant')}>
                Defensa
              </Button>
              <Button size="sm" variant={view === 'panels' && current === 'views' ? 'secondary' : 'ghost'} icon="views" onClick={() => openDefendTab('views')}>
                Vistas
              </Button>
              <span className="shell-spacer" />
              <Button size="sm" variant="primary" icon="present" disabled={!wellId} onClick={toggleDefense}>
                Presentar
              </Button>
            </div>
          )}
          <div className="side-view" role="tabpanel" id={`${ID_BASE}-panel-${STEP_TAB}`} aria-labelledby={`${ID_BASE}-tab-${STEP_TAB}`} hidden={view !== 'step'}>
            {taskSpace === 'analyze' && !presenting && (
              <div className="side-center-bar" data-testid="step-center-bar">
                <span className="side-center-bar__label">Gráfico al centro junto al visor</span>
                <Button size="sm" variant="secondary" icon="restore-view" data-testid="step-center-close" onClick={() => useUi.getState().closeCenteredPlot()}>
                  Volver al lateral <kbd className="ui-kbd">Esc</kbd>
                </Button>
              </div>
            )}
            <div className="shell-side__scroll">
              <Inspector />
            </div>
          </div>
          <div className="side-view" role="tabpanel" id={`${ID_BASE}-panel-${LIBRARY_TAB}`} aria-labelledby={`${ID_BASE}-tab-${LIBRARY_TAB}`} hidden={view !== 'library'}>
            <ToolLibraryPanel />
          </div>
          <ExpandableFrame className="side-panels" label={panel.title} hidden={view !== 'panels'}>
            <div className="side-panels__inner">
              <header className="side-panels__head">
                <Icon name={panel.icon} size={15} />
                <h2 className="side-panels__title">{panel.title}</h2>
                <span className="shell-spacer" />
                <CenterPlotButton panelId={current} />
                <ExpandButton />
              </header>
              <PanelBodies idBase={ID_BASE} current={current} />
            </div>
          </ExpandableFrame>
        </div>
      )}
      <Rail items={items} value={value} collapsed={collapsed} onSelect={select} />
    </aside>
  );
}
