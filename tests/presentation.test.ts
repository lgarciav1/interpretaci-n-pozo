import { describe, expect, it } from 'vitest';
import deckMeta from '../src/app/presentation/deck/deck.json';
import { buildDeck, EXIT_TO_APP_SLIDES, numberPage, resolveBlobs, SLIDES, splitNotes } from '../src/app/presentation/deck';
import { DECK_IMAGES } from '../src/app/presentation/images';
import { deckActionForKey } from '../src/app/presentation/keys';
import { commands } from '../src/app/presentation/commands';
import { closePresentation, usePresentation } from '../src/app/presentation/store';

// Vitest no procesa CSS (los `?raw` de .css llegan vacíos): el CSS del deck se lee del disco, como en tests/ui/density.
const nodeFs = 'node:fs';
const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync: (p: URL, enc: 'utf8') => string };
const DECK_CSS_SOURCE = fs.readFileSync(new URL('../src/app/presentation/deck/deck.css', import.meta.url), 'utf8');

describe('deck de la defensa', () => {
  it('carga las 33 diapositivas en el orden del deck', () => {
    expect(SLIDES).toHaveLength(33);
    expect(SLIDES.map((s) => s.id)).toEqual(deckMeta.order);
    expect(SLIDES[0]!.id).toBe('cover');
    expect(SLIDES[32]!.id).toBe('cierre');
    for (const s of SLIDES) expect(s.html).toMatch(new RegExp(`^<section id="${s.id}"`));
  });

  it('no deja ningún /_blob/ sin resolver y cada imagen existe', () => {
    for (const s of SLIDES) expect(s.html, s.id).not.toContain('/_blob/');
    const used = new Set<string>();
    for (const s of SLIDES) for (const m of s.html.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/g)) used.add(m[1]!);
    expect(used.size).toBe(Object.keys(DECK_IMAGES).length);
    for (const url of used) expect(Object.values(DECK_IMAGES)).toContain(url);
  });

  it('separa las notas del orador del cuerpo', () => {
    for (const s of SLIDES) {
      expect(s.html, s.id).not.toMatch(/<aside/i);
      expect(s.notes.length, s.id).toBeGreaterThan(0);
    }
    expect(SLIDES.find((s) => s.id === 'cierre')!.notes).toContain('tablero de defensa');
  });

  it('pone el número de página real (no el contador CSS)', () => {
    const visor = SLIDES.findIndex((s) => s.id === 'visor');
    expect(SLIDES[visor]!.html).toContain(`<p class="pg" data-page="${visor + 1}" data-total="33"></p>`);
    expect(DECK_CSS_SOURCE).toContain('attr(data-page)');
    expect(DECK_CSS_SOURCE).not.toContain('counter(page)');
  });

  it('el CSS no pide nada a la red y no declara la familia "Inter" de la app', () => {
    const rules = DECK_CSS_SOURCE.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/https?:\/\//);
    expect(rules).not.toMatch(/@import|@font-face/);
    expect(rules).not.toMatch(/(^|[\s,}])body\s*\{/);
    expect(rules).toContain(':host');
  });

  it('ofrece volver a la app en la demo y el cierre', () => {
    expect([...EXIT_TO_APP_SLIDES].sort()).toEqual(['cierre', 'demo']);
    for (const id of EXIT_TO_APP_SLIDES) expect(deckMeta.order).toContain(id);
  });

  it('funciones puras: blobs, notas, página y faltantes', () => {
    expect(resolveBlobs('<img src="/_blob/0123456789abcdef0123456789abcdef">', { '0123456789abcdef0123456789abcdef': 'data:x' })).toBe('<img src="data:x">');
    expect(resolveBlobs('<img src="/_blob/ffffffffffffffffffffffffffffffff">', {})).toContain('/_blob/');
    expect(splitNotes('<section>a<aside>nota</aside>\n</section>')).toEqual({ body: '<section>a</section>', notes: 'nota' });
    expect(numberPage('<p class="pg"></p>', 4, 9)).toBe('<p class="pg" data-page="4" data-total="9"></p>');
    expect(() => buildDeck({}, ['falta'], {})).toThrow(/falta/);
  });
});

describe('teclado de la presentación', () => {
  const total = 33;
  it('avanza y retrocede sin salirse de los extremos', () => {
    for (const key of ['ArrowRight', ' ', 'PageDown', 'ArrowDown']) expect(deckActionForKey({ key }, 3, total)).toEqual({ kind: 'go', index: 4 });
    for (const key of ['ArrowLeft', 'PageUp', 'ArrowUp']) expect(deckActionForKey({ key }, 3, total)).toEqual({ kind: 'go', index: 2 });
    expect(deckActionForKey({ key: 'ArrowRight' }, 32, total)).toEqual({ kind: 'go', index: 32 });
    expect(deckActionForKey({ key: 'ArrowLeft' }, 0, total)).toEqual({ kind: 'go', index: 0 });
    expect(deckActionForKey({ key: 'Home' }, 20, total)).toEqual({ kind: 'go', index: 0 });
    expect(deckActionForKey({ key: 'End' }, 2, total)).toEqual({ kind: 'go', index: 32 });
  });

  it('Esc sale, F pantalla completa, N notas; con modificadores no hace nada', () => {
    expect(deckActionForKey({ key: 'Escape' }, 5, total)).toEqual({ kind: 'exit' });
    expect(deckActionForKey({ key: 'f' }, 5, total)).toEqual({ kind: 'fullscreen' });
    expect(deckActionForKey({ key: 'N' }, 5, total)).toEqual({ kind: 'notes' });
    expect(deckActionForKey({ key: 'f', ctrlKey: true }, 5, total)).toBeNull();
    expect(deckActionForKey({ key: 'ArrowRight', metaKey: true }, 5, total)).toBeNull();
    expect(deckActionForKey({ key: 'x' }, 5, total)).toBeNull();
  });
});

describe('acceso a la presentación', () => {
  it('la paleta la abre sin pozo cargado y desaparece mientras está abierta', () => {
    closePresentation();
    const list = typeof commands === 'function' ? commands() : commands;
    const open = list.find((c) => c.id === 'presentation:open');
    expect(open).toBeDefined();
    open!.run?.();
    expect(usePresentation.getState().open).toBe(true);
    expect((typeof commands === 'function' ? commands() : commands).length).toBe(0);
    closePresentation();
    expect(usePresentation.getState().open).toBe(false);
  });
});
