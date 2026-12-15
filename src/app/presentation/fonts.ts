/**
 * Inter incrustada para el deck (Inter variable de @fontsource-variable/inter, woff2, eje de peso 100–900). Solo los
 * subconjuntos que usan las diapositivas: latín, latín extendido y griego (φ, σ, Δ, Ω). En el build cada archivo queda
 * como data: URL dentro del HTML único: ningún pedido a la red.
 *
 * Se registra con la API FontFace bajo un nombre propio ('fiubaLog Inter') y recién al abrir la presentación: la pila
 * sans de la app nombra "Inter", y declarar esa familia cambiaría la tipografía del resto de la interfaz.
 */
import latin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2';
import latinExt from '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2';
import greek from '@fontsource-variable/inter/files/inter-greek-wght-normal.woff2';

export const DECK_FONT_FAMILY = 'fiubaLog Inter';

// Rangos de los CSS de @fontsource-variable/inter (wght.css).
const FACES: readonly { url: string; unicodeRange: string }[] = [
  {
    url: latin,
    unicodeRange:
      'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  },
  {
    url: latinExt,
    unicodeRange:
      'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF',
  },
  { url: greek, unicodeRange: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF' },
];

let registered: Promise<void> | null = null;

/** Registra (una sola vez) las caras de Inter del deck. Resuelve cuando están cargadas; nunca rechaza. */
export function ensureDeckFonts(): Promise<void> {
  if (registered) return registered;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
    registered = Promise.resolve();
    return registered;
  }
  const faces = FACES.map((f) => {
    const face = new FontFace(DECK_FONT_FAMILY, `url(${JSON.stringify(f.url)}) format('woff2')`, {
      weight: '100 900',
      style: 'normal',
      display: 'block',
      unicodeRange: f.unicodeRange,
    });
    document.fonts.add(face);
    return face.load().catch(() => face);
  });
  registered = Promise.all(faces).then(() => undefined);
  return registered;
}
