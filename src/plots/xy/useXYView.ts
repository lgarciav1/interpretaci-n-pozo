/**
 * Estado de la vista con zoom de un gráfico x–y (docs/decisiones/0105-zoom-de-crossplots.md). Transitorio: vive en
 * el componente, no en el proyecto ni en deshacer.
 *
 * Cada eje tiene una CLAVE (la curva, la escala, los límites escritos…): mientras la clave no cambia, el zoom de ese
 * eje se conserva y se acota al eje base de ahora (si los datos recalculados mueven el rango automático, la ventana
 * se corre para entrar); cuando cambia (otra curva, límites escritos, otra escala), ese eje vuelve a verse completo.
 * Se deriva en el render: no hay efectos que sincronizar.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import type { XYAxis } from './axes';
import { clampView, normalizeView, type XYView } from './zoom';

interface Stored {
  xKey: string;
  yKey: string;
  view: XYView | null;
}

export function useXYView(xAxis: XYAxis | null, yAxis: XYAxis | null, xKey: string, yKey: string): [XYView | null, (v: XYView | null) => void] {
  const [stored, setStored] = useState<Stored>({ xKey, yKey, view: null });
  const keys = useRef({ xKey, yKey });
  keys.current = { xKey, yKey };
  let raw = stored.view;
  if (stored.xKey !== xKey || stored.yKey !== yKey) {
    // Cambió la clave de un eje: ese eje se olvida (no vuelve si la clave vuelve, p. ej. con deshacer o al regresar a
    // la curva). Ajuste de estado durante el render, el patrón de React para «estado que depende de una prop».
    const v = stored.view;
    raw = v ? normalizeView({ ...(stored.xKey === xKey && v.x ? { x: v.x } : {}), ...(stored.yKey === yKey && v.y ? { y: v.y } : {}) }) : null;
    setStored({ xKey, yKey, view: raw });
  }
  const xMin = xAxis?.min;
  const xMax = xAxis?.max;
  const yMin = yAxis?.min;
  const yMax = yAxis?.max;
  const view = useMemo(
    () => (xAxis && yAxis ? clampView(xAxis, yAxis, raw) : null),
    // Los ejes por valor: un dueño que arma el eje en cada render no tiene que descartar la vista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [raw, xAxis?.kind, xMin, xMax, yAxis?.kind, yMin, yMax],
  );
  const set = useCallback((v: XYView | null) => setStored({ ...keys.current, view: normalizeView(v) }), []);
  return [view, set];
}

/** Clave de un eje para `useXYView`: lo que, si cambia, hace que ese eje vuelva a verse completo. */
export const axisViewKey = (a: XYAxis | null, ...extra: unknown[]): string => (a ? JSON.stringify([a.kind, a.label, a.unit ?? '', ...extra]) : '');
