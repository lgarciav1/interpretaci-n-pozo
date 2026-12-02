/**
 * Barra de acciones flotante del visor (I04): acciones contextuales visibles ante una selección, un tramo medido
 * o el cursor fijo sobre una curva calculada, y cálculo puro de su ubicación junto al tramo sin tapar la curva.
 */
import type { IconName } from '../ui/components/Icon';
import { clamp } from '../ui/scale';

export type ViewerActionTrigger =
  | { kind: 'measurement'; key: string; top: number; base: number; x: number }
  | { kind: 'selection'; key: string; top: number; base: number; count: number; x: number }
  | { kind: 'pinned'; key: string; depth: number; traceKey: string; curveName: string; x: number };

export type FloatingActionId = 'measure' | 'origin' | 'note' | 'top' | 'decision' | 'export';

export interface FloatingActionCaps {
  hasOrigin: boolean;
  canNote: boolean;
  canTop: boolean;
  canDecision: boolean;
  canExport: boolean;
}

export interface FloatingActionItem {
  id: FloatingActionId;
  label: string;
  icon: IconName;
  disabled: boolean;
  title: string;
}

export function buildFloatingActions(trigger: ViewerActionTrigger, caps: FloatingActionCaps): FloatingActionItem[] {
  return [
    {
      id: 'measure',
      label: trigger.kind === 'measurement' ? 'Medir otro' : 'Medir',
      icon: 'ruler',
      disabled: false,
      title: 'Medir un intervalo sobre el perfil (arrastrá)',
    },
    {
      id: 'origin',
      label: '¿De dónde sale?',
      icon: 'lineage',
      disabled: !caps.hasOrigin,
      title: caps.hasOrigin
        ? trigger.kind === 'pinned'
          ? `Cadena de ${trigger.curveName} con fórmulas, fuentes y parámetros`
          : 'Cadena de cálculo de una curva calculada en este tramo'
        : 'Elegí o hacé clic sobre una curva calculada para ver su cadena',
    },
    {
      id: 'note',
      label: 'Nota',
      icon: 'pen',
      disabled: !caps.canNote,
      title: trigger.kind === 'pinned' ? 'Agregar nota de profundidad' : 'Crear nota en el tramo',
    },
    {
      id: 'top',
      label: 'Crear tope',
      icon: 'zone-add',
      disabled: !caps.canTop,
      title: 'Crear un tope de zona en esta profundidad',
    },
    {
      id: 'decision',
      label: 'Registrar decisión',
      icon: 'book',
      disabled: !caps.canDecision,
      title: 'Registrar una decisión en la bitácora',
    },
    {
      id: 'export',
      label: 'Exportar tramo',
      icon: 'download',
      disabled: !caps.canExport,
      title: 'Exportar el tramo como figura PNG',
    },
  ];
}

export interface FloatingAnchor {
  x: number;
  yTop: number;
  yBase: number;
}

export interface FloatingBounds {
  left: number;
  width: number;
  height: number;
}

/**
 * Ubica la barra al costado de `anchor.x` para no tapar la curva bajo el puntero/cursor; si no entra a la derecha,
 * rebota a la izquierda y queda acotada al área visible del visor.
 */
export function placeFloatingBar(
  anchor: FloatingAnchor,
  bar: { width: number; height: number },
  bounds: FloatingBounds,
  gap = 16,
  margin = 8,
): { x: number; y: number } {
  const minX = bounds.left + margin;
  const maxX = Math.max(minX, bounds.left + bounds.width - bar.width - margin);
  const rightX = anchor.x + gap;
  const leftX = anchor.x - bar.width - gap;
  const x = rightX <= maxX ? Math.max(minX, rightX) : leftX >= minX ? Math.min(maxX, leftX) : clamp(rightX, minX, maxX);

  const clampedTop = clamp(anchor.yTop, 0, bounds.height);
  const clampedBase = clamp(anchor.yBase, 0, bounds.height);
  const midY = (clampedTop + clampedBase) / 2;
  const maxY = Math.max(margin, bounds.height - bar.height - margin);
  const y = clamp(Math.round(midY - bar.height / 2), margin, maxY);

  return { x: Math.round(x), y };
}
