import { useEffect, useId, useState } from 'react';
import { Button, Field, IconButton, NumberField } from '../../ui';
import { scaleEditStep, validateScale, type ScaleErrors } from '../../viewer/curveEdit';
import type { XYAxis } from '../xy/axes';

interface AxisRangeEditorProps {
  /** Eje que se ve: con zoom, la ventana de la vista (docs/decisiones/0105). */
  axis: XYAxis;
  name: 'X' | 'Y';
  stored?: [number, number];
  /**
   * El eje tiene zoom (vista transitoria): los campos muestran lo que se ve y «Fijar» lo guarda como límites escritos.
   * Escribir un límite también guarda el par visible y saca el zoom de ese eje.
   */
  zoomed?: boolean;
  depth: Float64Array;
  onChange(range: [number, number] | undefined): void;
}

const formatLimit = (value: number) => String(value).replace('.', ',');

/**
 * Límite de una vista con zoom redondeado para mostrar y fijar: lineal, a 1/200 del rango visible; log, 4 cifras.
 * Sin esto la rueda deja límites como 0,123456789012.
 */
export function roundViewLimit(value: number, min: number, max: number, kind: XYAxis['kind']): number {
  if (!Number.isFinite(value)) return value;
  if (kind === 'log') return +value.toPrecision(4);
  const span = Math.abs(max - min);
  if (!(span > 0) || !Number.isFinite(span)) return value;
  const decimals = Math.max(0, Math.min(12, Math.ceil(-Math.log10(span / 200))));
  return +value.toFixed(decimals);
}

export function AxisRangeEditor({ axis: seen, name, stored, zoomed = false, depth, onChange }: AxisRangeEditorProps) {
  const id = useId();
  const axis = zoomed ? { ...seen, min: roundViewLimit(seen.min, seen.min, seen.max, seen.kind), max: roundViewLimit(seen.max, seen.min, seen.max, seen.kind) } : seen;
  const fixed = stored?.[0] === axis.min && stored?.[1] === axis.max;
  const status = fixed ? 'Fijo' : 'Automático';
  const span = axis.max - axis.min;
  const log = axis.kind === 'log';
  const [errors, setErrors] = useState<ScaleErrors | null>(null);
  useEffect(() => setErrors(null), [depth, axis.min, axis.max, stored]);

  const change = (limit: 'min' | 'max', value: number | null) => {
    const next = { min: axis.min, max: axis.max, scale: axis.kind, [limit]: value ?? NaN };
    const invalid = validateScale(next);
    setErrors(invalid);
    if (!invalid && value !== axis[limit]) onChange([next.min, next.max]);
  };

  return (
    <div className="plot-axis-editor">
      <div className="plot-row plot-axis-editor__head">
        <span className="plot-row__label" data-testid={`axis-range-status-${name.toLowerCase()}`}>
          {zoomed ? `Zoom en ${name}` : `Rango ${name} · ${status}`}
        </span>
        {zoomed && <IconButton size="sm" icon="pin" label={`Fijar el rango del zoom en ${name}`} onClick={() => onChange([axis.min, axis.max])} />}
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Volver a rango automático en ${name}`}
          disabled={!stored}
          onClick={() => {
            setErrors(null);
            onChange(undefined);
          }}
        >
          Restablecer
        </Button>
      </div>
      <div className="plot-axis-limits">
        {(['min', 'max'] as const).map((limit) => {
          const label = limit === 'min' ? 'Mínimo' : 'Máximo';
          const inputId = `${id}-${limit}`;
          const errorId = `${inputId}-error`;
          return (
            <Field key={limit} label={label} htmlFor={inputId} error={errors?.[limit] && <span id={errorId} role="alert">{errors[limit]}</span>}>
              <NumberField
                id={inputId}
                size="sm"
                aria-label={`${label} del eje ${name}`}
                aria-describedby={errors?.[limit] ? errorId : undefined}
                aria-invalid={Boolean(errors?.[limit])}
                value={axis[limit]}
                min={log ? Math.max(Number.MIN_VALUE, axis.min / 10) : Math.max(-Number.MAX_VALUE, axis.min - span)}
                max={log ? Math.min(Number.MAX_VALUE, axis.max * 10) : Math.min(Number.MAX_VALUE, axis.max + span)}
                step={log ? undefined : scaleEditStep(axis.min, axis.max)}
                scale={axis.kind}
                unit={axis.unit}
                clampToRange={false}
                format={formatLimit}
                onCommit={(value) => change(limit, value)}
              />
            </Field>
          );
        })}
      </div>
    </div>
  );
}

