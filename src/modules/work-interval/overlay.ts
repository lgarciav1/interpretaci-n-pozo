/**
 * Banda del intervalo de trabajo sobre el visor. No es una zona: arrastrar una línea mueve solo ese borde.
 */
import type { ViewerOverlay } from '../../viewer/overlay';
import { useWorkInterval } from '../../app/interval/store';

const HIT_PX = 7;

function edges(): { top: number | null; base: number | null } {
  const s = useWorkInterval.getState();
  return { top: s.top, base: s.base };
}

export const overlays: ViewerOverlay[] = [
  {
    id: 'work-interval',
    label: 'Intervalo de trabajo',
    layer: 'over',
    order: 40,
    subscribe(invalidate) {
      return useWorkInterval.subscribe(() => invalidate());
    },
    draw(frame) {
      const { top, base } = edges();
      if (top == null && base == null) return;
      const { ctx, viewport, tracks, theme } = frame;
      if (tracks.length === 0) return;
      const left = tracks[0]!.x;
      const last = tracks[tracks.length - 1]!;
      const right = last.x + last.width;
      const y = (d: number) => viewport.yOf(d);
      ctx.save();
      if (top != null && base != null) {
        const y0 = y(top);
        const y1 = y(base);
        ctx.fillStyle = theme.color.accentSoft;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(left, Math.min(y0, y1), right - left, Math.abs(y1 - y0));
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = theme.color.accent;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      for (const d of [top, base]) {
        if (d == null) continue;
        const yy = y(d);
        ctx.beginPath();
        ctx.moveTo(left, yy);
        ctx.lineTo(right, yy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const labelAt = top ?? base;
      if (labelAt != null) {
        ctx.fillStyle = theme.color.accent;
        ctx.font = `${11 * (frame.uiScale ?? 1)}px sans-serif`;
        ctx.textBaseline = 'bottom';
        ctx.fillText('Intervalo', left + 4, y(labelAt) - 2);
      }
      ctx.restore();
    },
    hit(frame, p) {
      const { top, base } = edges();
      const y = frame.viewport.yOf;
      const near = (d: number | null) => d != null && Math.abs(p.y - y(d)) <= HIT_PX;
      const which: 'top' | 'base' | null = near(top) ? 'top' : near(base) ? 'base' : null;
      if (!which) return null;
      const depth = which === 'top' ? top! : base!;
      return {
        key: `work-interval-${which}`,
        label: `${which === 'top' ? 'Tope' : 'Base'} del intervalo · ${depth.toFixed(1)} m · arrastrá`,
        cursor: 'ns-resize',
        drag: {
          cursor: 'ns-resize',
          move(q) {
            useWorkInterval.getState().setEdge(which, q.depth);
          },
          end(q) {
            useWorkInterval.getState().setEdge(which, q.depth);
          },
        },
      };
    },
  },
];
