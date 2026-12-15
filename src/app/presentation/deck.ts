/**
 * El deck de defensa como datos: las 33 diapositivas en orden, con las imágenes resueltas, el número de página puesto
 * y las notas del orador (`<aside>`) separadas del cuerpo. Las diapositivas se guardan tal como salieron del editor
 * (`deck/slides/<id>.html`, legibles) y se transforman acá; las funciones de transformación son puras.
 */
import deckCss from './deck/deck.css?raw';
import deckMeta from './deck/deck.json';
import { DECK_IMAGES } from './images';

export interface Slide {
  id: string;
  /** El `<section>` listo para insertar (sin notas, imágenes resueltas, número de página). */
  html: string;
  /** Notas del orador (HTML del `<aside>`, sin la etiqueta); cadena vacía si la diapositiva no tiene. */
  notes: string;
}

const RAW_SLIDES = import.meta.glob<string>('./deck/slides/*.html', { query: '?raw', import: 'default', eager: true });

/** Diapositivas en las que se ofrece volver a la app (la demo en vivo y el cierre). */
export const EXIT_TO_APP_SLIDES: ReadonlySet<string> = new Set(['demo', 'cierre']);

/** Reemplaza cada `/_blob/<id>` por la URL de la imagen; los ids sin imagen quedan como están (los detecta el test). */
export function resolveBlobs(html: string, images: Readonly<Record<string, string>>): string {
  return html.replace(/\/_blob\/([0-9a-f]{32})/g, (whole, id: string) => images[id] ?? whole);
}

/** Separa las notas del orador (`<aside>…</aside>`) del cuerpo de la diapositiva. */
export function splitNotes(html: string): { body: string; notes: string } {
  const notes: string[] = [];
  const body = html.replace(/<aside\b[^>]*>([\s\S]*?)<\/aside>\s*/gi, (_m, inner: string) => {
    notes.push(inner.trim());
    return '';
  });
  return { body, notes: notes.join('\n') };
}

/** Pone el número de página real en cada `.pg` (el contador CSS del original contaría solo la sección visible). */
export function numberPage(html: string, page: number, total: number): string {
  return html.replace(/<p class="pg"><\/p>/g, `<p class="pg" data-page="${page}" data-total="${total}"></p>`);
}

/** Arma el deck a partir de las diapositivas crudas (por id) y el orden. Falla si falta alguna: mejor enterarse en el test. */
export function buildDeck(raw: Readonly<Record<string, string>>, order: readonly string[], images: Readonly<Record<string, string>>): Slide[] {
  return order.map((id, i) => {
    const source = raw[id];
    if (source === undefined) throw new Error(`Falta la diapositiva '${id}' del deck de defensa.`);
    const { body, notes } = splitNotes(source);
    return { id, html: numberPage(resolveBlobs(body, images), i + 1, order.length), notes };
  });
}

function rawById(files: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    const id = path.split('/').pop()!.replace(/\.html$/, '');
    out[id] = text;
  }
  return out;
}

export const DECK_TITLE: string = deckMeta.title;
export const DECK_CSS: string = deckCss;
export const SLIDES: readonly Slide[] = buildDeck(rawById(RAW_SLIDES), deckMeta.order, DECK_IMAGES);
