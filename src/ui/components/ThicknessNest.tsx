/**
 * Barra de espesores anidados: el total contiene la arena, la arena el permeable y el permeable el útil.
 */
import { fillColor, formatNumber, useThemeTokens } from '../index';
import './ThicknessNest.css';

export interface ThicknessNestProps {
  name: string;
  gross: number | null;
  sand: number | null;
  permeable: number | null;
  useful: number | null;
  /** Color de la zona, si lo hay. */
  color?: string;
}

const m1 = (v: number | null) => formatNumber(v != null && Number.isFinite(v) ? v : null, { digits: 1 });

export function ThicknessNest({ name, gross, sand, permeable, useful, color }: ThicknessNestProps) {
  const theme = useThemeTokens();
  const g = gross != null && gross > 0 ? gross : 0;
  const width = (v: number | null) => (g > 0 && v != null && Number.isFinite(v) ? `${Math.max(0, Math.min(100, (100 * v) / g))}%` : '0%');
  const sandColor = fillColor('sand', theme.name).color;
  const permColor = fillColor('water', theme.name).color;
  const payColor = fillColor('hydrocarbon', theme.name).color;
  return (
    <div className="thick-nest" title={`${name}: total ${m1(gross)} m · arena ${m1(sand)} m · permeable ${m1(permeable)} m · útil ${m1(useful)} m`}>
      <div className="thick-nest__name">
        {color && <span className="thick-nest__swatch" style={{ background: color }} aria-hidden="true" />}
        <span>{name}</span>
      </div>
      <div className="thick-nest__track" aria-hidden="true">
        <span className="thick-nest__bar thick-nest__bar--sand" style={{ width: width(sand), background: sandColor }} />
        <span className="thick-nest__bar thick-nest__bar--perm" style={{ width: width(permeable), background: permColor }} />
        <span className="thick-nest__bar thick-nest__bar--pay" style={{ width: width(useful), background: payColor }} />
      </div>
      <div className="thick-nest__meters num">
        <span>{m1(sand)}</span>
        <span>{m1(permeable)}</span>
        <span>{m1(useful)}</span>
        <span className="thick-nest__of">/ {m1(gross)} m</span>
      </div>
    </div>
  );
}
