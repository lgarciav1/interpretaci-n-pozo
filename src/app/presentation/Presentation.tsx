/**
 * Modo Presentación: el deck de defensa (33 diapositivas HTML de 1920 × 1080) a pantalla completa dentro de la app,
 * sin conexión y sin pozo cargado.
 *
 * - El CSS del deck vive en un shadow root: no toca el resto de la app y la app no toca el deck.
 * - El lienzo se escala para entrar en la ventana (franjas con el fondo del tema oscuro).
 * - Cada cambio de diapositiva monta un nodo nuevo (`key`): las animaciones de entrada vuelven a correr. La anterior
 *   queda debajo mientras la nueva aparece con un fundido, y después se desmonta.
 * - Teclado (keys.ts): → Espacio AvPág clic siguiente; ← RePág anterior; Inicio/Fin; Esc salir; F pantalla completa;
 *   N notas del orador.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton, prefersReducedMotion } from '../../ui';
import { DECK_CSS, EXIT_TO_APP_SLIDES, SLIDES } from './deck';
import { ensureDeckFonts } from './fonts';
import { deckActionForKey } from './keys';
import { closePresentation, usePresentation } from './store';
import './presentation.css';

const W = 1920;
const H = 1080;
/** Duración del fundido entre diapositivas (igual que en PLAYER_CSS). */
const CROSSFADE_MS = 450;
/** Inactividad del puntero tras la que se ocultan los controles y el cursor. */
const IDLE_MS = 2200;

// Capas del reproductor dentro del shadow root (el CSS del deck no sabe de ellas).
const PLAYER_CSS = `
:host { display: block; width: ${W}px; height: ${H}px; background: #ffffff; }
.deck-layer { position: absolute; inset: 0; }
.deck-layer.is-entering { animation: deckLayerIn ${CROSSFADE_MS}ms cubic-bezier(0.2, 0, 0, 1) both; }
@keyframes deckLayerIn { from { opacity: 0; } }
`;

interface Layer {
  key: number;
  index: number;
}

let layerSeq = 0;

function toggleFullscreen(): void {
  if (typeof document === 'undefined') return;
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => undefined);
  } else {
    // El documento entero: al pasar a la app con «Ir a la app» la pantalla completa sigue.
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
}

/**
 * Teclado: un único listener en captura sobre `window`, registrado al cargar el módulo. Los atajos globales de la app
 * (modo defensa, visor, gráficos) se registran en captura más tarde, al montarse; como los listeners del mismo nodo
 * corren en orden de registro, este va primero y con `stopImmediatePropagation` ninguno ve la tecla mientras la
 * presentación está abierta.
 */
function onDeckKey(e: KeyboardEvent): void {
  const s = usePresentation.getState();
  if (!s.open) return;
  if (e.isComposing) return;
  const action = deckActionForKey(e, s.index, SLIDES.length);
  // Tab y el resto: nada de la app debajo debe reaccionar.
  const swallow = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  if (!action) {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key !== 'Tab') e.stopImmediatePropagation();
    return;
  }
  // Enter / Espacio sobre un botón de los controles lo activan (no avanzan).
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.closest('button, a, input, select, textarea')) {
    e.stopImmediatePropagation();
    return;
  }
  swallow();
  if (action.kind === 'go') s.set({ index: action.index });
  else if (action.kind === 'exit') closePresentation();
  else if (action.kind === 'fullscreen') toggleFullscreen();
  else s.set({ notes: !s.notes });
}
if (typeof window !== 'undefined') window.addEventListener('keydown', onDeckKey, true);

/** Raíz que se monta siempre (App): no renderiza nada hasta que se abre la presentación. */
export function PresentationRoot() {
  const open = usePresentation((s) => s.open);
  return open ? <Presentation /> : null;
}

function Presentation() {
  const index = usePresentation((s) => s.index);
  const notesOpen = usePresentation((s) => s.notes);
  const setState = usePresentation((s) => s.set);
  const total = SLIDES.length;
  const current = SLIDES[Math.min(index, total - 1)]!;

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const [scale, setScale] = useState(1);
  const [layers, setLayers] = useState<Layer[]>(() => [{ key: ++layerSeq, index }]);
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);

  const go = useCallback((i: number) => setState({ index: Math.min(total - 1, Math.max(0, i)) }), [setState, total]);

  // Shadow root (una sola vez por nodo: StrictMode vuelve a correr el efecto con el mismo elemento).
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setShadow(host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
  }, []);

  useEffect(() => {
    void ensureDeckFonts();
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  // Escala: el lienzo entero entra en la ventana.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setScale(Math.min(r.width / W, r.height / H));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cambio de diapositiva: capa nueva encima de la anterior, que se desmonta al terminar el fundido.
  useEffect(() => {
    setLayers((ls) => {
      const top = ls[ls.length - 1];
      if (top && top.index === index) return ls;
      const next = { key: ++layerSeq, index };
      return top && !prefersReducedMotion() ? [top, next] : [next];
    });
    const t = window.setTimeout(() => setLayers((ls) => (ls.length > 1 ? ls.slice(-1) : ls)), CROSSFADE_MS + 50);
    return () => window.clearTimeout(t);
  }, [index]);

  // Foco: se guarda el elemento que abrió la presentación (para devolvérselo al cerrar) y no se deja salir del diálogo.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const keepFocus = (e: FocusEvent) => {
      const root = rootRef.current;
      if (root && e.target instanceof Node && !root.contains(e.target)) root.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', keepFocus);
    return () => {
      document.removeEventListener('focusin', keepFocus);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Movimiento reducido: las animaciones SMIL (<animate>) de las diapositivas no responden al CSS; se dejan en su
  // estado final.
  useEffect(() => {
    if (!shadow || !prefersReducedMotion()) return;
    for (const svg of Array.from(shadow.querySelectorAll('svg'))) {
      try {
        svg.pauseAnimations();
        svg.setCurrentTime(3600);
      } catch {
        /* SVG sin línea de tiempo: nada que hacer */
      }
    }
  }, [shadow, layers]);

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Controles y cursor: visibles al mover el puntero, se ocultan solos.
  const idleTimer = useRef<number | undefined>(undefined);
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleTimer.current);
  }, [wake]);

  const onStageClick = (e: ReactMouseEvent) => {
    if (e.button !== 0) return;
    go(usePresentation.getState().index + 1);
  };

  const showExit = EXIT_TO_APP_SLIDES.has(current.id);

  return (
    <div
      ref={rootRef}
      className={`deck-player${idle ? ' is-idle' : ''}`}
      data-theme="dark"
      role="dialog"
      aria-modal="true"
      aria-label="Presentación de la defensa"
      aria-roledescription="presentación"
      tabIndex={-1}
      onMouseMove={wake}
      data-testid="presentation"
    >
      <div ref={viewportRef} className="deck-player__viewport" onClick={onStageClick}>
        <div className="deck-player__stage" style={{ width: W * scale, height: H * scale }}>
          <div ref={hostRef} className="deck-player__host" style={{ transform: `scale(${scale})` }} />
          {showExit && (
            <div className="deck-player__exit" data-theme="light">
              <Button
                variant="primary"
                size="lg"
                iconRight="arrow-right"
                onClick={(e) => {
                  e.stopPropagation();
                  closePresentation();
                }}
                data-testid="presentation-exit-to-app"
              >
                Ir a la app
              </Button>
            </div>
          )}
        </div>
      </div>

      <p className="deck-player__live" aria-live="polite">
        Diapositiva {index + 1} de {total}
      </p>

      {notesOpen && (
        <aside className="deck-player__notes" aria-label="Notas del orador" data-testid="presentation-notes">
          <p className="deck-player__notes-head ui-overline">
            Notas · <span className="num">{index + 1} / {total}</span>
          </p>
          {current.notes ? (
            <div className="deck-player__notes-body" dangerouslySetInnerHTML={{ __html: current.notes }} />
          ) : (
            <p className="deck-player__notes-body deck-player__notes-empty">Sin notas en esta diapositiva.</p>
          )}
        </aside>
      )}

      <div className="deck-player__hud" role="toolbar" aria-label="Controles de la presentación">
        <IconButton icon="chevron-left" label="Anterior (←)" tooltip={false} title="Anterior (←)" onClick={() => go(index - 1)} disabled={index === 0} />
        <span className="deck-player__count num" data-testid="presentation-count">
          {index + 1} / {total}
        </span>
        <IconButton icon="chevron-right" label="Siguiente (→)" tooltip={false} title="Siguiente (→)" onClick={() => go(index + 1)} disabled={index === total - 1} />
        <span className="deck-player__sep" aria-hidden="true" />
        <IconButton icon="pen" label="Notas del orador (N)" tooltip={false} title="Notas del orador (N)" pressed={notesOpen} onClick={() => setState({ notes: !notesOpen })} />
        <IconButton
          icon={fullscreen ? 'restore-view' : 'expand-view'}
          label={fullscreen ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)'}
          tooltip={false}
          title={fullscreen ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)'}
          onClick={toggleFullscreen}
        />
        <IconButton icon="x" label="Salir de la presentación (Esc)" tooltip={false} title="Salir de la presentación (Esc)" onClick={closePresentation} data-testid="presentation-close" />
      </div>

      {shadow &&
        createPortal(
          <>
            <style>{DECK_CSS + PLAYER_CSS}</style>
            {layers.map((l, i) => (
              <div
                key={l.key}
                className={`deck-layer${i > 0 ? ' is-entering' : ''}`}
                data-slide={SLIDES[l.index]!.id}
                dangerouslySetInnerHTML={{ __html: SLIDES[l.index]!.html }}
              />
            ))}
          </>,
          shadow,
        )}
    </div>
  );
}
