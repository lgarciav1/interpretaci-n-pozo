/**
 * Barra del objetivo: muestra el valor de hoy y un marcador arrastrable con el objetivo. Se elige el resultado sobre
 * el gráfico y la app devuelve los parámetros. Teclado: flechas (Mayús ×10), Inicio/Fin; Enter busca.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { TargetMetric } from '../../core/robustness/types';
import { clampTo, domainFrac, snap, targetValueText, targetView } from './present';

export interface TargetBarProps {
  metric: TargetMetric;
  base: number;
  value: number;
  domain: { min: number; max: number };
  disabled?: boolean;
  onChange(v: number): void;
  /** Al soltar el marcador (o Enter): lanzar la búsqueda. */
  onRelease(v: number): void;
  /** Al cambiar con flechas (la búsqueda se lanza con una pausa). */
  onKeyChange?(v: number): void;
}

export function TargetBar({ metric, base, value, domain, disabled, onChange, onRelease, onKeyChange }: TargetBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const tv = targetView(metric);
  const baseOk = Number.isFinite(base);
  const fBase = baseOk ? domainFrac(base, domain) : 0;
  const fVal = domainFrac(value, domain);
  const lo = Math.min(fBase, fVal);
  const hi = Math.max(fBase, fVal);

  const valueAt = (clientX: number): number => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return value;
    const f = clampTo((clientX - r.left) / r.width, 0, 1);
    return clampTo(snap(domain.min + f * (domain.max - domain.min), tv.step / 5), domain.min, domain.max);
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onChange(valueAt(e.clientX));
    (e.currentTarget.querySelector('[role=slider]') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    onChange(valueAt(e.clientX));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    const v = valueAt(e.clientX);
    onChange(v);
    onRelease(v);
  };
  const onKey = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return;
    const big = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + tv.step * big;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - tv.step * big;
    else if (e.key === 'Home') next = domain.min;
    else if (e.key === 'End') next = domain.max;
    else if (e.key === 'Enter') {
      e.preventDefault();
      onRelease(value);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    const v = clampTo(snap(next, tv.step), domain.min, domain.max);
    onChange(v);
    onKeyChange?.(v);
  };

  return (
    <div className={`wit-tbar${dragging ? ' is-dragging' : ''}${disabled ? ' is-disabled' : ''}`}>
      <div className="wit-tbar__labels num" aria-hidden="true">
        <span className="wit-tbar__today">
          Hoy <strong>{targetValueText(metric, base)}</strong>
        </span>
        <span className="wit-tbar__arrow">→</span>
        <span className="wit-tbar__goal">
          Objetivo <strong>{targetValueText(metric, value)}</strong>
        </span>
      </div>
      <div ref={trackRef} className="wit-tbar__track" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDragging(false)} data-testid="robustness-target-track">
        <span className="wit-tbar__rail" />
        {baseOk && <span className="wit-tbar__span" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />}
        {baseOk && <span className="wit-tbar__base" style={{ left: `${fBase * 100}%` }} title={`Hoy: ${targetValueText(metric, base)}`} />}
        <span
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={`Objetivo de ${tv.short}`}
          aria-valuemin={domain.min}
          aria-valuemax={domain.max}
          aria-valuenow={value}
          aria-valuetext={targetValueText(metric, value)}
          aria-disabled={disabled || undefined}
          className="wit-tbar__thumb"
          style={{ left: `${fVal * 100}%` }}
          onKeyDown={onKey}
          data-testid="robustness-target-thumb"
        />
      </div>
      <div className="wit-tbar__scale num" aria-hidden="true">
        <span>{targetValueText(metric, domain.min)}</span>
        <span>{targetValueText(metric, domain.max)}</span>
      </div>
    </div>
  );
}
