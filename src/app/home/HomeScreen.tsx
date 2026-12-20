/**
 * Pantalla de Inicio (docs/decisiones/0065): la sarta de perfilaje como pieza exhibida, el nombre del producto, la
 * acción principal y la entrada cinematográfica al pozo. Es una capa sobre el espacio de trabajo, que queda montado e
 * inerte debajo (visor, dock y disposición intactos): al terminar la entrada, el visor ya está listo.
 *
 * - Con pozo activo, la sarta es la del configurador (`useToolStringView`, misma derivación); sin pozo, una
 *   composición de demostración rotulada como tal.
 * - Explorar no cambia nada del proyecto: girar y seleccionar son estado de interfaz.
 * - La escena se monta solo mientras Inicio está a la vista y se libera al cerrarse.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { registry } from '../../modules';
import { BrandMark, BrandName, Button, PRODUCT_NAME, curveStyle, formatNumber, Icon, IconButton, prefersReducedMotion, ThemeToggle, toast, useResolvedTheme, useThemeTokens } from '../../ui';
import { effectiveWell } from '../preparation/data';
import { TrainerStart } from '../trainer/TrainerStart';
import { loadDemoWell } from '../demo/loadDemo';
import { TP_DEFENSE_WELL_ID } from '../demo/ids';
import { pickProjectFile } from '../shell/projectActions';
import { selectActiveEntry, useProject } from '../store/project';
import { useResults } from '../store/results';
import { useUi } from '../store/ui';
import { useViewer } from '../store/viewer';
import { hasWebGL2 } from '../toolString/render3d';
import { AXIAL_COMPRESSION, boreholeDiameter, buildToolStringScene, familyColor, type Pick } from '../toolString/scene';
import { useToolStringView } from '../toolString/select';
import { useToolStringUi } from '../toolString/store';
import { wellColumn } from '../toolString/wellColumn';
import { autosave, formatAgo, sessionTitle, useAutosave } from '../autosave';
import type { SessionMeta } from '../autosave/storage';
import { closeHome, exploreToolString } from './actions';
import { openManual } from '../manual/open';
import { openPresentation } from '../presentation/store';
import { enterQuickLook } from '../quickLook/actions';
import { demoToolString } from './demoString';
import { ShowcaseRenderer } from './showcase3d';
import { Silhouette, SILHOUETTE_RADIAL_EXAGGERATION } from './Silhouette';
import { ENTRY_TIMING, entryKind, useHome, type EntryKind } from './store';
import './home.css';



type GlState = 'ok' | 'unavailable' | 'lost' | 'error';

/** Equipos modestos (o `?escena=simple`): escena sin suavizado y a 1 píxel por píxel CSS. */
function sceneQuality(): 'high' | 'low' {
  if (new URLSearchParams(location.search).get('escena') === 'simple') return 'low';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return cores <= 4 || memory <= 4 || coarse ? 'low' : 'high';
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));


/** Descartar a mano; `discard` no tira, pero un rechazo no debe quedar sin atrapar. */
async function discardSession(id: string): Promise<void> {
  try {
    await autosave()?.discard(id);
  } catch (err) {
    toast({ title: 'No se pudo descartar la sesión', description: err instanceof Error ? err.message : String(err), tone: 'error' });
  }
}

/** Proyecto, pozos y hace cuánto se guardó la sesión que ofrece «Seguir donde quedaste», con la acción de descartarla. */
function ResumeDetail({ session, disabled }: { session: SessionMeta; disabled: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);
  const at = Date.parse(session.savedAt);
  const { title, wells } = sessionTitle(session);
  return (
    <div className="home__resume" aria-label="Sesión guardada en este navegador">
      <span className="home__resume-name">
        <Icon name={wells === null ? 'well' : 'folder'} size={14} />
        <span className="home__resume-text">{title}</span>
      </span>
      <span className="home__resume-detail">
        {wells !== null && (
          <>
            <Icon name="well" size={12} />
            <span className="home__resume-text">{wells}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="num home__resume-ago" title={new Date(at).toLocaleString('es-AR')}>
          guardado {formatAgo(at, now)}
        </span>
      </span>
      <button type="button" className="home__resume-discard" onClick={() => void discardSession(session.id)} disabled={disabled} data-testid="home-resume-discard">
        Descartar
      </button>
    </div>
  );
}

/** Inicio montado solo cuando está a la vista. */
export function HomeRoot() {
  const phase = useHome((s) => s.phase);
  return phase === 'closed' ? null : <HomeScreen />;
}

function HomeScreen() {
  const phase = useHome((s) => s.phase);
  const via = useHome((s) => s.via);
  const entry = useProject(selectActiveEntry);
  const projectName = useProject((s) => s.project.name);
  const sessions = useAutosave((s) => s.sessions);
  const restoring = useAutosave((s) => s.restoring);
  const view = useToolStringView();
  const theme = useResolvedTheme();
  const tokens = useThemeTokens();
  const selectedId = useToolStringUi((s) => s.selectedId);
  const setTs = useToolStringUi((s) => s.set);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [gl, setGl] = useState<GlState>(() => (hasWebGL2() ? 'ok' : 'unavailable'));
  const [interacted, setInteracted] = useState(false);
  const [fadeMs, setFadeMs] = useState(0);
  const [loadingDefense, setLoadingDefense] = useState(false);
  /** Entrada elegida (completa, breve, reducida, saltada): solo para leerla en el DOM (`data-entry`, pruebas). */
  const [entryShown, setEntryShown] = useState<EntryKind | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  /** Caja libre para la sarta dentro del escenario (sin el rótulo ni las herramientas): el renderizador encuadra acá. */
  const frameRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const rendererRef = useRef<ShowcaseRenderer | null>(null);

  // ── Escena: la sarta del pozo activo o la composición de demostración ─────────────────────────────────────────
  const demo = !entry || !view;
  const demoEntries = useMemo(() => demoToolString(registry.tools), []);
  const entries = view?.resolved.entries ?? demoEntries;
  const mode = view?.resolved.mode ?? 'data';
  const curves = entry?.well.curves;
  const borehole = useMemo(() => boreholeDiameter(curves ?? []), [curves]);
  const result = useResults((s) => s.result);
  const well = entry ? effectiveWell(entry.well, result) : undefined;
  const column = useMemo(() => wellColumn(well, result), [well, result]);
  const visible = useViewer((s) => s.visible);
  const center = visible ? (visible.top + visible.base) / 2 : column ? (column.top + column.base) / 2 : 0;
  const desc = useMemo(
    () =>
      entries.length
        ? buildToolStringScene({
            entries,
            mode,
            borehole,
            selectedId,
            hoverId,
            colors: tokens.scene,
            accent: tokens.color.accent,
            curveColor: (role) => curveStyle(role, theme, registry.roles).color,
            theme,
            formation: column ? { column, center } : null,
          })
        : null,
    [entries, mode, borehole, selectedId, hoverId, tokens, theme, column, center],
  );
  const ready = !!desc;

  // La selección desaparece si la herramienta no está en esta sarta.
  useEffect(() => {
    if (selectedId && !entries.some((e) => e.tool.id === selectedId)) setTs({ selectedId: null });
  }, [selectedId, entries, setTs]);

  // El escenario se encuadra mediante ResizeObserver sobre frameRef (sin sombras decorativas de piso).

  // ── Renderizador: uno por montaje, liberado al cerrar o si se pierde el contexto ─────────────────────────────
  useEffect(() => {
    const host = hostRef.current;
    if (!host || gl !== 'ok' || !ready) return;
    let r: ShowcaseRenderer;
    try {
      r = new ShowcaseRenderer(
        host,
        {
          onHover(pick: Pick | null, at) {
            const id = pick && 'toolId' in pick ? pick.toolId : null;
            setHoverId(id);
            setTip(pick && at ? { text: 'fixed' in pick ? pick.fixed : (registry.tools.get(pick.toolId)?.name ?? pick.toolId), x: at.x, y: at.y } : null);
          },
          onPick(pick) {
            const id = pick && 'toolId' in pick ? pick.toolId : null;
            useToolStringUi.getState().set({ selectedId: id });
          },
          onInteract: () => setInteracted(true),
          onContextLost: () => setGl('lost'),
        },
        prefersReducedMotion,
        {
          quality: sceneQuality(),
          frame: () => {
            const h = host.getBoundingClientRect();
            const s = frameRef.current?.getBoundingClientRect() ?? h;
            return { x: s.left - h.left, y: s.top - h.top, w: Math.max(1, s.width), h: Math.max(1, s.height) };
          },
        },
      );
    } catch (e) {
      // Si falló a mitad del constructor, el lienzo ya tiene contexto: se libera acá.
      host.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      console.warn('Inicio: no se pudo iniciar la vista 3D', e);
      setGl('error');
      return;
    }
    rendererRef.current = r;
    const ro = new ResizeObserver(() => r.reframe());
    if (frameRef.current) ro.observe(frameRef.current);
    return () => {
      ro.disconnect();
      rendererRef.current = null;
      // Se detiene y se oculta ya, y se libera apenas después: liberar el contexto WebGL bloquea el hilo (con
      // SwiftShader, ~1,2 s entre `forceContextLoss` y sacar el lienzo) y así el espacio de trabajo se pinta antes. Con
      // el contexto perdido no hay nada caro: se libera en el acto.
      r.stop();
      if (r.contextLost()) r.dispose();
      else setTimeout(() => r.dispose(), 120);
    };
  }, [gl, ready]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !desc) return;
    r.setScene(desc, tokens.scene.bg);
  }, [desc, tokens, gl]);

  useEffect(() => {
    rendererRef.current?.setTheme(theme);
  }, [theme, gl, ready]);

  // Giro automático en reposo (no con movimiento reducido ni después del primer gesto: lo decide el renderizador). Se
  // reevalúa si cambia la preferencia de movimiento con Inicio abierto.
  useEffect(() => {
    const apply = () => rendererRef.current?.setSpinning(phase === 'open');
    apply();
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    mq?.addEventListener('change', apply);
    return () => mq?.removeEventListener('change', apply);
  }, [phase, gl, ready]);

  // Una sola vista 3D a la vez: si algo abre el configurador (la paleta de comandos, por ejemplo), Inicio se cierra.
  useEffect(
    () =>
      useUi.subscribe((s, prev) => {
        if (s.toolStringOpen && !prev.toolStringOpen) closeHome();
      }),
    [],
  );

  // Al volver desde el espacio de trabajo, el foco va a la acción principal (al arrancar, el orden natural).
  useEffect(() => {
    if (via === 'return') primaryRef.current?.focus({ preventScroll: true });
  }, [via]);

  // ── Entrada al pozo ──────────────────────────────────────────────────────────────────────────────────────────
  const leave = useCallback((ms: number) => {
    if (ms <= 0) {
      closeHome();
      return;
    }
    setFadeMs(ms);
    useHome.getState().set({ phase: 'leaving' });
    setTimeout(() => {
      if (useHome.getState().phase === 'leaving') closeHome();
    }, ms);
  }, []);

  const enter = useCallback(
    async (forced?: EntryKind) => {
      const home = useHome.getState();
      if (home.phase !== 'open' || !selectActiveEntry(useProject.getState())) return;
      const kind = forced ?? entryKind({ reducedMotion: prefersReducedMotion(), fullEntrySeen: home.fullEntrySeen, hasScene: !!rendererRef.current });
      home.set({ phase: 'entering', fullEntrySeen: home.fullEntrySeen || kind === 'full' });
      setEntryShown(kind);
      const t = ENTRY_TIMING[kind];
      setTip(null);
      if (t.camera && rendererRef.current) {
        try {
          // Tope de seguridad: si la escena no avanza (contexto perdido, cuadros que no llegan), se entra igual.
          await Promise.race([rendererRef.current.enter(useToolStringUi.getState().selectedId, t.camera), sleep(t.camera + 1500)]);
        } catch (e) {
          console.warn('Inicio: la entrada al pozo falló; se entra sin animación', e);
        }
      }
      if (useHome.getState().phase !== 'entering') return; // saltada
      leave(t.fade);
    },
    [leave],
  );

  const skip = useCallback(() => {
    rendererRef.current?.finish();
    closeHome();
  }, []);

  const openDefense = useCallback(async () => {
    if (useHome.getState().phase !== 'open' || loadingDefense) return;
    setLoadingDefense(true);
    try {
      const { loadTpDefenseWell } = await import('../demo/loadTpDefense');
      await loadTpDefenseWell();
    } catch (err) {
      toast({
        title: 'No se pudo abrir el modo defensa',
        description: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setLoadingDefense(false);
    }
  }, [loadingDefense]);

  // Teclado en captura, antes que los atajos del espacio de trabajo (que escuchan en `window` aunque esté inerte):
  // Escape es de Inicio (salta la entrada; en reposo cierra la ficha o entra directo) y deshacer/rehacer no corren a
  // ciegas sobre un proyecto que no se ve. Los diálogos y menús abiertos encima manejan sus teclas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return;
      const p = useHome.getState().phase;
      if (p === 'closed') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key !== 'Escape') return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t?.closest('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (p === 'entering' || p === 'leaving') skip();
      else if (p === 'open') {
        if (useToolStringUi.getState().selectedId) useToolStringUi.getState().set({ selectedId: null });
        else if (selectActiveEntry(useProject.getState())) void enter('skip');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enter, skip]);

  useEffect(() => () => setTs({ hoverId: null }), [setTs]);

  // ── Teclado sobre la escena ────────────────────────────────────────────────────────────────────────────────────
  const onStageKey = (e: ReactKeyboardEvent) => {
    const r = rendererRef.current;
    if (!r || phase !== 'open') return;
    const step = Math.PI / 24;
    const map: Record<string, () => void> = {
      ArrowLeft: () => r.orbit(-step, 0),
      ArrowRight: () => r.orbit(step, 0),
      ArrowUp: () => r.orbit(0, -step),
      ArrowDown: () => r.orbit(0, step),
    };
    const fn = map[e.key];
    if (fn && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      r.setSpinning(false);
      setInteracted(true);
      fn();
    }
  };

  // ── Seguir donde quedaste (docs/decisiones/0071) ──────────────────────────────────────────────────────────────
  // Solo sin pozo (al arrancar): con un pozo cargado, recuperar pisaría el trabajo actual.
  const resume: SessionMeta | undefined = entry ? undefined : sessions[0];
  const others = entry ? [] : sessions.slice(1, 3);
  // Recuperar sesión entra directo al espacio de trabajo sin pantalla intermedia.
  const restore = useCallback(async (id: string) => {
    try {
      const ok = await autosave()?.restore(id);
      if (ok) closeHome();
    } catch (err) {
      // `restore` avisa sus propios errores; esto es la red de seguridad (nada queda como rechazo sin atrapar).
      console.warn('Inicio: no se pudo recuperar la sesión', err);
      toast({ title: 'No se pudo recuperar la sesión', description: err instanceof Error ? err.message : String(err), tone: 'error' });
    }
  }, []);

  // ── Textos ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const selected = selectedId ? entries.find((e) => e.tool.id === selectedId) : undefined;
  const toolCount = entries.length;
  const depth = entry?.well.depth.values;
  const fmtDepth = (v: number) => formatNumber(v, { digits: 0 });
  const interval = depth && depth.length ? `${fmtDepth(depth[0]!)}–${fmtDepth(depth[depth.length - 1]!)} m` : '';
  const measuredCount = entry?.well.curves.filter((c) => c.origin.kind === 'measured').length ?? 0;
  const busy = phase !== 'open' || loadingDefense;
  const glNote =
    gl === 'unavailable'
      ? 'Este navegador no puede dibujar en 3D (WebGL 2 no está disponible): se muestra un esquema.'
      : gl === 'lost'
        ? 'La vista 3D se detuvo (el navegador liberó la placa de video): se muestra un esquema.'
        : gl === 'error'
          ? 'No se pudo iniciar la vista 3D: se muestra un esquema.'
          : '';
  const caption = demo ? 'Sarta triple combo' : `Sarta de ${entry.well.name}`;
  const captionDetail = demo
    ? 'Armada con el catálogo · no corresponde a ningún pozo cargado'
    : `${toolCount} ${toolCount === 1 ? 'herramienta' : 'herramientas'} · ${mode === 'planning' ? 'sarta planificada' : 'derivada de las curvas del pozo, como en el configurador'}`;
  const scaleNote =
    gl === 'ok'
      ? `Diámetros a escala real · largos comprimidos ${AXIAL_COMPRESSION}:1`
      : `Esquema 2D · diámetros exagerados ×${SILHOUETTE_RADIAL_EXAGGERATION} · largos comprimidos ${AXIAL_COMPRESSION}:1`;

  const curvesOf = (e: NonNullable<typeof selected>): string[] => {
    if (!entry || !e.curveIds.length) return [];
    const byId = new Map(entry.well.curves.map((c) => [c.id, c]));
    return e.curveIds.map((id) => byId.get(id)?.mnemonic ?? id);
  };

  return (
    <div
      className={['home', `is-${phase}`, via === 'return' && phase === 'open' ? 'is-returning' : '', interacted ? 'is-interacted' : ''].filter(Boolean).join(' ')}
      style={{ ['--home-fade' as string]: `${fadeMs}ms` }}
      role="region"
      aria-label="Inicio"
      data-testid="home"
      data-phase={phase}
      data-entry={entryShown ?? undefined}
    >
      <div className="home__backdrop" aria-hidden="true" />
      <div className="home__grid" aria-hidden="true" />
      {gl === 'ok' ? (
        <div ref={hostRef} className={`home__scene${tip ? ' is-hovering' : ''}`} aria-hidden="true" data-testid="home-scene">
          {tip && (
            <div className="home__tip" style={{ transform: `translate(${tip.x + 14}px, ${tip.y + 12}px)` }}>
              {tip.text}
            </div>
          )}
        </div>
      ) : null}

      <div className="home__layout" onScroll={() => rendererRef.current?.reframe()}>
        <header className="home__top">
          <div className="home__lockup">
            <span className="home__emblem" aria-hidden="true">
              <BrandMark size={38} />
            </span>
            <div className="home__brand-text">
              <h1 id="home-title" className="home__title" aria-label={PRODUCT_NAME}>
                <BrandName />
              </h1>
              <p className="home__subtitle ui-overline">Interpretación petrofísica · FIUBA</p>
            </div>
          </div>
          <ThemeToggle />
        </header>

        <section className="home__copy" aria-labelledby="home-title">
          <p className="home__lead">Del perfil medido al sumario petrofísico y la volumetría, sin conexión en el navegador.</p>

          {entry ? (
            <dl className="home__well" aria-label="Pozo activo">
              <div className="home__well-head">
                <dt>Pozo activo</dt>
                <dd className="home__well-name">
                  <Icon name="well" size={14} /> {entry.well.name}
                </dd>
              </div>
              <div>
                <dt>Proyecto</dt>
                <dd>{projectName}</dd>
              </div>
              {interval && (
                <div>
                  <dt>Intervalo</dt>
                  <dd className="num">{interval}</dd>
                </div>
              )}
              <div>
                <dt>Curvas medidas</dt>
                <dd className="num">{measuredCount}</dd>
              </div>
            </dl>
          ) : (
            <p className="home__empty">
              {sessions.length
                ? 'Hay una sesión autoguardada en este navegador. Retomala o abrí otro pozo para empezar a interpretar.'
                : 'Cargá un pozo (Excel, LAS o CSV), usá los datos del TP o abrí un proyecto guardado.'}
            </p>
          )}

          <div className="home__actions">
            {entry ? (
              <Button ref={primaryRef} variant="primary" size="md" icon="arrow-right" onClick={() => void enter('skip')} disabled={busy} data-testid="home-enter">
                Volver al pozo
              </Button>
            ) : resume ? (
              <>
                <Button ref={primaryRef} variant="primary" size="md" icon="history" onClick={() => void restore(resume.id)} loading={restoring} disabled={busy} data-testid="home-resume">
                  Seguir donde quedaste
                </Button>
                <ResumeDetail session={resume} disabled={busy || restoring} />
              </>
            ) : (
              <Button ref={primaryRef} variant="primary" size="md" icon="upload" onClick={() => useUi.getState().set({ loadDialog: {} })} disabled={busy} data-testid="home-load">
                Cargar pozo
              </Button>
            )}
            <div className="home__secondary">
              {(entry || resume) && (
                <Button variant="secondary" size="sm" icon="upload" onClick={() => useUi.getState().set({ loadDialog: {} })} disabled={busy} data-testid="home-load">
                  {entry ? 'Cargar otro pozo' : 'Cargar pozo'}
                </Button>
              )}
              <Button variant="secondary" size="sm" icon="table" onClick={() => useUi.getState().set({ loadDialog: { source: 'tp' } })} disabled={busy} data-testid="home-tp">
                Datos del TP
              </Button>
              {entry?.well.id !== TP_DEFENSE_WELL_ID && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="present"
                  loading={loadingDefense}
                  onClick={() => void openDefense()}
                  disabled={busy || loadingDefense}
                  data-testid="home-defense"
                  title="Carga el pozo del TP ya configurado con los parámetros del Excel, MDT, corona y vistas de presentación"
                >
                  Modo defensa
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon="bolt"
                onClick={() => enterQuickLook()}
                disabled={busy}
                data-testid="home-quick-look"
                title="Abre una vista rápida con el visor, histogramas con cutoff, saturación y flags automáticos"
              >
                Quick-look
              </Button>
              <Button variant="secondary" size="sm" icon="folder" onClick={pickProjectFile} disabled={busy}>
                Abrir proyecto
              </Button>
              {entry ? (
                <Button variant="secondary" size="sm" icon="tool-string" onClick={exploreToolString} disabled={busy} data-testid="home-explore">
                  Explorar sarta
                </Button>
              ) : (
                <Button variant="secondary" size="sm" icon="play" onClick={loadDemoWell} disabled={busy} data-testid="home-demo">
                  Ver demostración
                </Button>
              )}
            </div>
            <div className="home__aux">
              <TrainerStart disabled={busy} />
              <Button variant="ghost" size="sm" icon="book" onClick={() => openManual()} disabled={busy} data-testid="home-manual">
                Manual de uso
              </Button>
              <Button variant="ghost" size="sm" icon="present" onClick={() => openPresentation()} disabled={busy} data-testid="home-presentation" title="Las diapositivas de la defensa, a pantalla completa">
                Presentación
              </Button>
            </div>
            {!entry && others.length > 0 && (
              <div className="home__sessions" data-testid="home-sessions">
                <p className="home__sessions-title">Otras sesiones en este navegador</p>
                <ul>
                  {others.map((m) => {
                    const { title, wells } = sessionTitle(m);
                    return (
                      <li key={m.id} className="home__session">
                        <button type="button" className="home__session-open" onClick={() => void restore(m.id)} disabled={busy || restoring} data-testid="home-session-open">
                          <span className="home__session-name">{title}</span>
                          <span className="home__session-detail">
                            {wells !== null && `${wells} · `}
                            <span className="num">{formatAgo(Date.parse(m.savedAt), Date.now())}</span>
                          </span>
                        </button>
                        <IconButton icon="trash" size="sm" label={`Descartar la sesión «${title}»`} onClick={() => void discardSession(m.id)} disabled={busy || restoring} data-testid="home-session-discard" />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </section>

        <section className="home__stage" ref={stageRef} aria-label="Sarta de perfilaje" data-testid="home-stage">
          <div className="home__stage-head">
            <span className="ui-overline">Referencia de sarta</span>
            <Button variant="ghost" size="sm" icon="tool-string" onClick={exploreToolString} disabled={busy}>
              Explorar sarta
            </Button>
          </div>
          <div
            ref={frameRef}
            className="home__frame"
            tabIndex={gl === 'ok' ? 0 : -1}
            role="img"
            aria-roledescription={gl === 'ok' ? 'vista 3D' : 'esquema'}
            aria-label={`${caption}: ${toolCount} herramientas. ${gl === 'ok' ? 'Flechas: girar. ' : ''}Para elegir una herramienta usá la lista de abajo.`}
            onKeyDown={onStageKey}
          >
            {gl !== 'ok' && desc && <Silhouette desc={desc} selectedId={selectedId} onSelect={(id) => setTs({ selectedId: id })} />}
          </div>

          {selected && (
            <aside className="home-card" aria-label={`Ficha breve: ${selected.tool.name}`} data-testid="home-card">
              <div className="home-card__head">
                <span className="home-card__swatch" style={{ ['--sw' as string]: familyColor(selected.tool.family, tokens.scene) }} aria-hidden="true" />
                <div className="home-card__titles">
                  <span className="home-card__short">{selected.tool.short}</span>
                  <h2 className="home-card__name">{selected.tool.name}</h2>
                </div>
                <IconButton icon="x" size="sm" label="Cerrar la ficha (Esc)" onClick={() => setTs({ selectedId: null })} />
              </div>
              <p className="home-card__desc">{selected.tool.description}</p>
              <div className="home-card__curves">
                <span className="home-card__label">{entry && selected.curveIds.length ? 'Curvas en este pozo' : 'Curvas que registra'}</span>
                <ul>
                  {(entry && selected.curveIds.length ? curvesOf(selected) : selected.tool.roles).map((c) => (
                    <li key={c} className="num">
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
              {entry && (
                <button type="button" className="home-card__more" onClick={exploreToolString}>
                  Ficha completa en el configurador <Icon name="arrow-right" size={12} />
                </button>
              )}
            </aside>
          )}

          <div className="home__caption">
            <p className="home__caption-title">
              {demo && <span className="home__badge">Demostración</span>}
              {caption}
            </p>
            <p className="home__caption-detail">{captionDetail}</p>
            <ul className="home__chips" aria-label="Herramientas de la sarta, de arriba hacia abajo">
              {entries.map((e) => (
                <li key={e.tool.id}>
                  <button
                    type="button"
                    className={`home__chip${e.tool.id === selectedId ? ' is-selected' : ''}${e.on ? '' : ' is-off'}`}
                    style={{ ['--chip' as string]: familyColor(e.tool.family, tokens.scene) }}
                    aria-pressed={e.tool.id === selectedId}
                    title={e.on ? e.tool.name : `${e.tool.name} (apagada en la sarta)`}
                    onClick={() => setTs({ selectedId: e.tool.id === selectedId ? null : e.tool.id })}
                    onMouseEnter={() => setHoverId(e.tool.id)}
                    onMouseLeave={() => setHoverId(null)}
                    disabled={busy}
                  >
                    {e.tool.short}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <footer className="home__foot">
          <span className="home__hint">
            {glNote ? (
              <>
                <Icon name="info" size={12} /> {glNote}
              </>
            ) : (
              <>
                <Icon name="info" size={12} /> Arrastrá sobre la sarta para girar · clic en una herramienta para ver qué mide
              </>
            )}
          </span>
          <span className="home__scale">{scaleNote}</span>
        </footer>
      </div>

      {(phase === 'entering' || phase === 'leaving') && (
        <button type="button" className="home__skip" onClick={skip} data-testid="home-skip" autoFocus>
          Saltar animación <kbd>Esc</kbd>
        </button>
      )}
      <p className="home__entering-note" aria-live="polite">
        {phase === 'entering' ? (column && !demo ? 'Corte conceptual del pozo: capas derivadas de los perfiles' : 'Corte conceptual del pozo') : ''}
      </p>
    </div>
  );
}
