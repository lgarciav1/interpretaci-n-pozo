/*
 * Genera src/app/home/heroGamma.ts: el rayos gamma del pozo del TP (datos/pozo_tp_perfiles.csv) cuantizado a un byte
 * por muestra, para el paisaje de la pantalla de Inicio. Así el fondo de Inicio es dato real desde el primer cuadro,
 * sin esperar a cargar el CSV (650 KB) y sin red.
 *
 * Cuantización: GR en [GR_MIN, GR_MAX] gAPI → 0–254 (paso ≈ 0,8 gAPI); 255 = sin dato.
 * Uso: node scripts/hero-gamma.mjs   (tests/home/heroGamma.test.ts verifica que el archivo coincide con el CSV)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const GR_MIN = 0;
const GR_MAX = 200;

const lines = fs.readFileSync(path.join(ROOT, 'datos/pozo_tp_perfiles.csv'), 'utf8').trim().split(/\r?\n/);
const head = lines[0].split(',');
const iDepth = head.indexOf('DEPTH');
const iGr = head.indexOf('GR');
const rows = lines.slice(1).map((l) => l.split(','));
const bytes = Buffer.alloc(rows.length);
rows.forEach((r, i) => {
  const v = r[iGr] === '' ? NaN : Number(r[iGr]);
  bytes[i] = Number.isFinite(v) ? Math.round((Math.min(GR_MAX, Math.max(GR_MIN, v)) - GR_MIN) / (GR_MAX - GR_MIN) * 254) : 255;
});
const top = Number(rows[0][iDepth]);
const base = Number(rows[rows.length - 1][iDepth]);

const out = `/**
 * Rayos gamma del pozo del TP (datos/pozo_tp_perfiles.csv), un byte por muestra. Generado por
 * scripts/hero-gamma.mjs: no editar a mano. Lo usa el paisaje de Inicio (HeroField) cuando no hay pozo cargado.
 */
export const HERO_GAMMA = {
  source: 'datos/pozo_tp_perfiles.csv',
  top: ${top},
  base: ${base},
  min: ${GR_MIN},
  max: ${GR_MAX},
  samples: ${rows.length},
  data: '${bytes.toString('base64')}',
} as const;

/** Decodifica a gAPI (NaN = sin dato). */
export function heroGammaValues(): Float64Array {
  const bin = atob(HERO_GAMMA.data);
  const out = new Float64Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i);
    out[i] = b === 255 ? NaN : HERO_GAMMA.min + (b / 254) * (HERO_GAMMA.max - HERO_GAMMA.min);
  }
  return out;
}
`;
fs.writeFileSync(path.join(ROOT, 'src/app/home/heroGamma.ts'), out);
console.log(`heroGamma.ts: ${rows.length} muestras, ${top}–${base} m, ${(out.length / 1024).toFixed(1)} KB`);
