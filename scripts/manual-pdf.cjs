/*
 * Regenera docs/manual/FiubaLog-manual.pdf desde docs/manual/index.html (ADR 0095).
 *
 * Abre el manual en Chromium, carga todas las imágenes (sin carga diferida), las transcodifica en memoria a JPEG de
 * hasta 1440 px de ancho solo para la impresión y genera el PDF A4 con el tema claro. El manual en disco no cambia.
 * Necesita red para las fuentes (Archivo, Inter, JetBrains Mono); sin red usa las de respaldo.
 *
 * Uso: `node scripts/manual-pdf.cjs [salida.pdf]`.
 */
const { chromium } = require('playwright');
const path = require('path');
const { pathToFileURL } = require('url');

const SRC = pathToFileURL(path.resolve('docs/manual/index.html')).href;
const OUT = path.resolve(process.argv[2] || 'docs/manual/FiubaLog-manual.pdf');

(async () => {
  // Permite leer las imágenes file:// desde un canvas sin «contaminarlo» (mismo origen).
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    page.setDefaultTimeout(600000);
    const t0 = Date.now();
    const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s · ${m}`);
    await page.goto(SRC, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    log('manual cargado');
    await page.emulateMedia({ media: 'print', colorScheme: 'light' });
    const n = await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('img')];
      for (const img of imgs) img.loading = 'eager';
      const settle = (img) => (img.complete ? null : Promise.race([new Promise((r) => { img.onload = img.onerror = r; }), new Promise((r) => setTimeout(r, 15000))]));
      await Promise.all(imgs.map(settle));
      let done = 0;
      for (const img of imgs) {
        if (!img.naturalWidth || !/\.webp$/.test(img.getAttribute('src') || '')) continue;
        const scale = Math.min(1, 1440 / img.naturalWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        img.src = c.toDataURL('image/jpeg', 0.82);
        done++;
      }
      await Promise.all(imgs.map(settle));
      await document.fonts.ready;
      return done;
    });
    log(`${n} imágenes en JPEG`);
    await page.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true, tagged: true });
    log(`PDF: ${OUT}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
