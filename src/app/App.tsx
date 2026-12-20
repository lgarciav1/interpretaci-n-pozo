/**
 * Armazón de la app (docs/decisiones/0004-sistema-de-diseno.md, D6):
 * barra superior · flujo guiado · [pozo/curvas/zonas | visor | panel lateral: paso del flujo y paneles] (de fábrica,
 * docs/decisiones/0068) o, con «Paneles abajo», [pozo/curvas/zonas | visor + dock | inspector del paso].
 * Laterales redimensionables y colapsables; el dock se redimensiona en alto.
 *
 * Modo defensa (docs/decisiones/0075): sin barra superior, sin flujo, sin columna del pozo ni rieles; el visor ocupa la
 * pantalla y, si la vista tiene panel, ese panel se ve donde estén los paneles (costado o abajo).
 *
 * Rendimiento: arrastrar un separador NO re-renderiza el armazón. Las medidas se aplican como variables CSS por
 * suscripción al store (useShellVars) y cada separador lee solo su propio valor. El visor (fase 4) se entera del
 * cambio de tamaño por su ResizeObserver.
 */
import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { CommandLayer, IconButton, ResizeHandle, Toaster, useUiScaleFactor } from '../ui';
import './commands';
import { LoadWellDialog } from './components/LoadWellDialog';
import { WellPanel } from './components/WellPanel';
import { QcReportDialog, SnapshotsDialog } from './shell/Dialogs';
import { Dock } from './shell/Dock';
import { FlowBar } from './shell/FlowBar';
import { EquationsDialog } from './ecuaciones/EquationsDialog';
import { DecisionJournalDialog } from './decisionJournal/DecisionJournalDialog';
import { ManualDialog } from './manual/ManualDialog';
import { PresentationRoot } from './presentation/Presentation';
import { ExportDialog } from './export/ExportDialog';
import { Inspector } from './shell/Inspector';
import { TopBar } from './shell/TopBar';
import { SidePanel } from './shell/SidePanel';
import { ViewerSlot } from './shell/ViewerSlot';
import { SmallScreenNotice } from './shell/SmallScreenNotice';
import { TrackBuilderSlot } from './tracks/TrackBuilder';
import { ToolStringPanel } from './toolString/ToolStringPanel';
import { ToolStringView } from './toolString/ToolStringView';
import { HomeRoot } from './home/HomeScreen';
import { useHome } from './home/store';
import { VisibleRangeProbe } from './views/DefenseHud';
import { ViewsDialogs } from './views/ViewsPanel';
import { SelectionActionDialogs } from './selectionActions/SelectionActionDialogs';
import { LAYOUT_LIMITS, shellSize, shellSizeCss, useUi, type ShellLayout, type ShellPart } from './store/ui';
import { ANALYZE_VIEWER_LIMITS } from './shell/taskSpaces';
import { QuickLookPanel } from './quickLook/QuickLookPanel';
import { QuickLookTopBar } from './quickLook/QuickLookTopBar';
import { QUICK_LOOK_PANEL_LIMITS, quickLookPanelCss } from './quickLook/model';
import { useQuickLook, type QuickLookStore } from './quickLook/store';
import './shell/shell.css';

function useShellVars(ref: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const apply = (l: ShellLayout, analyzeWidth: number, ql: Pick<QuickLookStore, 'panelWidth' | 'panelAuto' | 'panelWide'>) => {
      const el = ref.current;
      if (!el) return;
      // Las medidas se guardan en px de Compacto: el CSS las lleva al tamaño de interfaz actual (y a la ventana).
      el.style.setProperty('--shell-left', shellSizeCss('left', l));
      el.style.setProperty('--shell-right', shellSizeCss('right', l));
      el.style.setProperty('--shell-dock', shellSizeCss('dock', l));
      el.style.setProperty('--shell-analyze-viewer', `calc(${analyzeWidth}px * var(--ui-scale, 1))`);
      el.style.setProperty('--shell-quicklook', quickLookPanelCss(ql.panelWidth, ql.panelAuto, ql.panelWide));
    };
    const init = useUi.getState();
    apply(init.layout, init.analyzeViewerWidth, useQuickLook.getState());
    const unsubUi = useUi.subscribe((s, prev) => {
      if (s.layout !== prev.layout || s.analyzeViewerWidth !== prev.analyzeViewerWidth) {
        apply(s.layout, s.analyzeViewerWidth, useQuickLook.getState());
      }
    });
    const unsubQl = useQuickLook.subscribe((s, prev) => {
      if (s.panelWidth !== prev.panelWidth || s.panelAuto !== prev.panelAuto || s.panelWide !== prev.panelWide) {
        const ui = useUi.getState();
        apply(ui.layout, ui.analyzeViewerWidth, s);
      }
    });
    return () => {
      unsubUi();
      unsubQl();
    };
  }, [ref]);
}

/**
 * Inicio (docs/decisiones/0065) es una capa encima: el armazón sigue montado e inerte debajo (no pierde el visor ni la
 * disposición) y en el fundido final ya responde. El atributo se pone por suscripción, sin re-renderizar el armazón.
 */
function useHomeCover(ref: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const apply = (phase: string) => {
      const el = ref.current;
      if (!el) return;
      const covered = phase === 'open' || phase === 'entering';
      el.inert = covered;
      if (covered) el.setAttribute('aria-hidden', 'true');
      else el.removeAttribute('aria-hidden');
    };
    apply(useHome.getState().phase);
    return useHome.subscribe((s, prev) => {
      if (s.phase !== prev.phase) apply(s.phase);
    });
  }, [ref]);
}

const subscribeResize = (fn: () => void) => {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
};
/** Ventana como texto estable (useSyncExternalStore compara por identidad). */
const windowKey = () => `${window.innerWidth}x${window.innerHeight}`;

type HandleKind = ShellPart;

const HANDLES: Record<HandleKind, { key: 'leftWidth' | 'rightWidth' | 'dockHeight'; auto: 'leftAuto' | 'rightAuto' | 'dockAuto'; collapse: 'leftCollapsed' | 'rightCollapsed' | 'dockCollapsed'; label: string; invert: boolean }> = {
  left: { key: 'leftWidth', auto: 'leftAuto', collapse: 'leftCollapsed', label: 'Ancho de la columna del pozo', invert: false },
  right: { key: 'rightWidth', auto: 'rightAuto', collapse: 'rightCollapsed', label: 'Ancho del panel derecho', invert: true },
  dock: { key: 'dockHeight', auto: 'dockAuto', collapse: 'dockCollapsed', label: 'Alto de los paneles', invert: true },
};

/**
 * Separador que solo se re-renderiza a sí mismo al arrastrar. El store guarda px de Compacto; el separador trabaja en
 * px de pantalla (× factor del tamaño de interfaz), así cambiar el tamaño agranda los paneles en proporción.
 */
function ShellHandle({ kind }: { kind: HandleKind }) {
  const h = HANDLES[kind];
  const value = useUi((s) => s.layout[h.key]);
  const auto = useUi((s) => s.layout[h.auto]);
  const setLayout = useUi((s) => s.setLayout);
  const f = useUiScaleFactor();
  // Medida automática: el separador parte de lo que se ve (con el tope por ventana).
  const [vw, vh] = useSyncExternalStore(subscribeResize, windowKey, windowKey).split('x').map(Number) as [number, number];
  const shown = shellSize(kind, { ...useUi.getState().layout, [h.key]: value, [h.auto]: auto }, f, { width: vw, height: vh });
  return (
    <ResizeHandle
      orientation={kind === 'dock' ? 'horizontal' : 'vertical'}
      label={h.label}
      value={Math.round(shown)}
      min={Math.round(LAYOUT_LIMITS[kind].min * f)}
      max={Math.round(LAYOUT_LIMITS[kind].max * f)}
      invert={h.invert}
      onChange={(v) => setLayout({ [h.key]: Math.round((v / f) * 10) / 10, [h.auto]: false })}
      onToggle={() => setLayout({ [h.collapse]: true })}
    />
  );
}

function AnalyzeHandle() {
  const value = useUi((s) => s.analyzeViewerWidth);
  const setAnalyzeViewerWidth = useUi((s) => s.setAnalyzeViewerWidth);
  const f = useUiScaleFactor();
  return (
    <ResizeHandle
      orientation="vertical"
      label="Ancho del visor de referencia"
      value={Math.round(value * f)}
      min={Math.round(ANALYZE_VIEWER_LIMITS.min * f)}
      max={Math.round(ANALYZE_VIEWER_LIMITS.max * f)}
      invert={false}
      onChange={(v) => setAnalyzeViewerWidth(Math.round((v / f) * 10) / 10)}
      onToggle={() => useUi.getState().setLayout({ rightCollapsed: true })}
    />
  );
}

function QuickLookHandle() {
  const width = useQuickLook((s) => s.panelWidth);
  const auto = useQuickLook((s) => s.panelAuto);
  const wide = useQuickLook((s) => s.panelWide);
  const setQl = useQuickLook((s) => s.set);
  const f = useUiScaleFactor();
  const [vw] = useSyncExternalStore(subscribeResize, windowKey, windowKey).split('x').map(Number) as [number, number];
  const shown = wide
    ? Math.min(QUICK_LOOK_PANEL_LIMITS.wide * f, vw * 0.62)
    : auto
      ? Math.min(width * f, vw * 0.46)
      : Math.min(width * f, vw * 0.7);
  return (
    <ResizeHandle
      orientation="vertical"
      label="Ancho del panel Quick-look"
      value={Math.round(shown)}
      min={Math.round(QUICK_LOOK_PANEL_LIMITS.min * f)}
      max={Math.round(QUICK_LOOK_PANEL_LIMITS.max * f)}
      invert
      onChange={(v) => setQl({ panelWidth: v / f, panelAuto: false, panelWide: false })}
      onToggle={() => setQl({ panelWide: !wide })}
    />
  );
}

function Rail({ side, onExpand }: { side: 'left' | 'right'; onExpand: () => void }) {
  return (
    <div className={`shell-rail shell-rail--${side}`}>
      <IconButton icon={side === 'left' ? 'panel-left' : 'panel-right'} label={side === 'left' ? 'Mostrar datos del pozo' : 'Mostrar el panel del paso'} onClick={onExpand} />
    </div>
  );
}

export function App() {
  const ref = useRef<HTMLDivElement>(null);
  useShellVars(ref);
  const readingMode = useUi((s) => s.readingMode);
  const presenting = useUi((s) => s.presenting);
  const quickLook = useUi((s) => s.quickLook);
  const taskSpace = useUi((s) => s.taskSpace);
  const leftCollapsed = useUi((s) => s.readingMode || s.layout.leftCollapsed);
  const rightCollapsed = useUi((s) => s.readingMode || s.layout.rightCollapsed);
  const dockCollapsed = useUi((s) => s.readingMode || s.layout.dockCollapsed);
  // Paneles al costado (de fábrica) o abajo (docs/decisiones/0068).
  const side = useUi((s) => s.layout.panels === 'side');
  const setLayout = useUi((s) => s.setLayout);
  const loadDialog = useUi((s) => s.loadDialog);
  const setUi = useUi((s) => s.set);
  // «Armar pistas»: el catálogo ocupa la columna izquierda (no le quita ancho al perfil). docs/decisiones/0016.
  const building = useUi((s) => s.trackBuilder);
  // Sarta (docs/decisiones/0033): la lista ocupa la columna izquierda y la vista 3D tapa el centro (visor y dock
  // siguen montados debajo, inertes, para no perder la profundidad, el zoom ni la pestaña del dock).
  const toolStringOpen = useUi((s) => s.toolStringOpen);
  useHomeCover(ref);

  return (
    <>
    <div className={`shell${readingMode ? ' is-reading' : ''}${presenting ? ' is-presenting' : ''}${quickLook ? ' is-quick-look' : ''}`} ref={ref}>
      {!presenting && (quickLook ? <QuickLookTopBar /> : <TopBar />)}
      {!readingMode && !presenting && !quickLook && <FlowBar />}
      <div className="shell-main" data-task-space={presenting || quickLook ? undefined : taskSpace}>
        {presenting || quickLook ? null : toolStringOpen ? (
          <>
            <aside className="shell-side shell-side--left shell-side--builder" aria-label="Sarta de perfilaje">
              <ToolStringPanel />
            </aside>
            <ShellHandle kind="left" />
          </>
        ) : building ? (
          <>
            <aside className="shell-side shell-side--left shell-side--builder" aria-label="Armar pistas">
              <TrackBuilderSlot />
            </aside>
            <ShellHandle kind="left" />
          </>
        ) : leftCollapsed ? (
          <Rail side="left" onExpand={() => setLayout({ leftCollapsed: false })} />
        ) : (
          <>
            <aside className="shell-side shell-side--left" aria-label="Pozo, curvas y zonas">
              <div className="shell-side__head">
                <span className="ui-overline">Datos del pozo</span>
                <IconButton icon="panel-left" label="Ocultar columna" size="sm" onClick={() => setLayout({ leftCollapsed: true })} />
              </div>
              <div className="shell-side__scroll">
                <WellPanel />
              </div>
            </aside>
            <ShellHandle kind="left" />
          </>
        )}

        <main className="shell-center">
          <div className={`shell-center__content${toolStringOpen && !quickLook ? ' is-covered' : ''}`} inert={toolStringOpen && !quickLook}>
            <ViewerSlot />
            {!quickLook && !side && !dockCollapsed && <ShellHandle kind="dock" />}
            {!quickLook && !side && !(presenting && dockCollapsed) && <Dock />}
          </div>
          {toolStringOpen && !quickLook && (
            <div className="shell-stage__cover">
              <ToolStringView />
            </div>
          )}
        </main>

        {quickLook ? (
          <>
            <QuickLookHandle />
            <QuickLookPanel />
          </>
        ) : side ? (
          presenting && rightCollapsed ? null : (
            <>
              {!rightCollapsed && (taskSpace === 'analyze' && !presenting ? <AnalyzeHandle /> : <ShellHandle kind="right" />)}
              <SidePanel />
            </>
          )
        ) : presenting ? null : rightCollapsed ? (
          <Rail side="right" onExpand={() => setLayout({ rightCollapsed: false })} />
        ) : (
          <>
            <ShellHandle kind="right" />
            <aside className="shell-side shell-side--right" aria-label="Paso del flujo y módulo activo">
              <div className="shell-side__scroll">
                <Inspector />
              </div>
            </aside>
          </>
        )}
      </div>

      {loadDialog && <LoadWellDialog onClose={() => setUi({ loadDialog: null })} {...(loadDialog.source ? { initialSource: loadDialog.source } : {})} />}
      <SnapshotsDialog />
      <DecisionJournalDialog />
      <ExportDialog />
      <QcReportDialog />
      <EquationsDialog />
      <ViewsDialogs />
      <SelectionActionDialogs />
      <VisibleRangeProbe />
      <CommandLayer />
      <Toaster />
    </div>
    <SmallScreenNotice shellRef={ref} />
    <HomeRoot />
    <ManualDialog />
    <PresentationRoot />
    </>
  );
}

