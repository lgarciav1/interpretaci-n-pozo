/**
 * Lienzo del paisaje de Inicio (heroField.ts, docs/decisiones/0106). Detrás de todo y sin capturar el puntero.
 *
 * - Bucle solo durante la entrada (1,8 s); después, un cuadro por cambio (tamaño, tema, cresta bajo el puntero).
 *   Nada con la pestaña oculta ni con movimiento reducido (se dibuja quieto de una vez).
 * - El horizonte queda justo debajo del bloque de texto (`anchor`): la acción principal siempre está sobre el cielo
 *   limpio, nunca encima de las crestas.
 * - Al pasar el puntero sobre el paisaje (no sobre paneles ni botones) se resalta la cresta y se rotula su tramo.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { BASE_TOKENS } from '../../ui';
import { buildField, drawField, INTRO_MS, riseAt, rowAt, rowGeometry, type FieldFrame, type FieldProbe, type FieldStyle } from './heroField';

/** Color del suelo del paisaje; el mismo que `--home-ground` en home.css (las crestas lo usan para ocluir). */
export const HERO_GROUND = { dark: '#07080d', light: '#f7f7fa' } as const;
/** Gradiente térmico en claro: los tonos de la marca, más profundos para leerse sobre blanco. */
const HEAT_LIGHT = ['#7479ee', '#4d52d3', '#b2417f', '#e2702a'] as const;
export const HERO_ROWS = 56;
const ROWS = HERO_ROWS;
const COLS = 180;

export interface HeroFieldProps {
  values: Float64Array;
  top: number;
  base: number;
  theme: 'light' | 'dark';
  accent: string;
  /** Inicio en reposo (no entrando ni saliendo): solo entonces responde al puntero. */
  active: boolean;
  reducedMotion: () => boolean;
  /** Bloque de texto principal: el horizonte va debajo de él. */
  anchor: RefObject<HTMLElement | null>;
}

export function HeroField({ values, top, base, theme, accent, active, reducedMotion, anchor }: HeroFieldProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const model = useMemo(() => buildField(values, top, base, ROWS, COLS), [values, top, base]);
  const style = useMemo<FieldStyle>(
    () => ({
      dark: theme === 'dark',
      ground: HERO_GROUND[theme],
      heat: theme === 'dark' ? [BASE_TOKENS.brand.thermal1, BASE_TOKENS.brand.thermal2, BASE_TOKENS.brand.thermal3, BASE_TOKENS.brand.thermal4] : HEAT_LIGHT,
      probe: accent,
      font: `'fiubaLog Inter', ${BASE_TOKENS.font.sans}`,
    }),
    [theme, accent],
  );
  const activeRef = useRef(active);
  activeRef.current = active;
  /** Estado que sobrevive a cambios de tema y de pozo: la entrada se ve una sola vez por montaje. */
  const life = useRef({ start: -1, done: false });

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    let frame: FieldFrame = { width: 1, height: 1, horizon: 1 };
    let probe: FieldProbe | null = null;
    let raf = 0;
    const L = life.current;

    const measure = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const a = anchor.current?.getBoundingClientRect();
      const wanted = w < 860 ? h * 0.62 : a ? a.bottom + 48 : h * 0.5;
      frame = { width: w, height: h, horizon: Math.min(h * 0.68, Math.max(h * 0.42, wanted)) };
    };
    const rise = (now: number) => (r: number) => (L.done ? 1 : riseAt(rowGeometry(r, ROWS, frame).near, now - L.start));
    const paint = (now: number) => drawField(ctx, model, frame, style, rise(now), probe);

    const tick = (now: number) => {
      raf = 0;
      if (L.start < 0) L.start = now;
      paint(now);
      if (now - L.start >= INTRO_MS) L.done = true;
      else raf = requestAnimationFrame(tick);
    };
    /** Un cuadro (coalescido) fuera de la entrada. */
    const once = () => {
      if (raf) return;
      raf = requestAnimationFrame((now) => {
        raf = 0;
        paint(now);
      });
    };

    measure();
    if (reducedMotion() || document.hidden) L.done = true;
    if (L.done) paint(performance.now());
    else raf = requestAnimationFrame(tick);

    const onResize = () => {
      measure();
      if (L.done) once();
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
    if (anchor.current) ro?.observe(anchor.current);
    window.addEventListener('resize', onResize);

    const setProbe = (p: FieldProbe | null) => {
      if (!p && !probe) return;
      probe = p;
      if (L.done) once();
    };
    const onMove = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!activeRef.current || e.pointerType === 'touch' || t?.closest('.home__glass, button, a, input, [role="dialog"], [role="menu"]')) return setProbe(null);
      const row = rowAt(e.clientY, ROWS, frame);
      setProbe(row === null ? null : { row, x: e.clientX, y: e.clientY });
    };
    const onLeave = () => setProbe(null);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);

    // Pestaña oculta a mitad de la entrada: termina en el acto (al volver se ve quieta, sin bucle pendiente).
    const onVisibility = () => {
      if (!document.hidden) return;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (!L.done) {
        L.done = true;
        paint(performance.now());
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      // Si se vuelve a montar a mitad de la entrada (cambio de tema o de pozo), la entrada sigue desde donde iba.
    };
  }, [model, style, reducedMotion, anchor]);

  // Al dejar el reposo (entrada al pozo), la cresta señalada se apaga sola en el próximo movimiento; el lienzo se
  // desvanece por CSS.
  return <canvas ref={ref} className="home__field" aria-hidden="true" data-testid="home-field" />;
}
