/*
 * Color de puntos MDT por movilidad sobre el HTML construido, abierto por file:// sin red: carga el pozo del TP y las
 * presiones de ejemplo (con movilidad, de 0,02 a 1.520 mD/cP), cambia «Color de puntos» a Movilidad y comprueba los puntos coloreados en la pista de presión, la barra de color del
 * panel (décadas, mínima marcada, «sin dato»), la leyenda de la pista, el tooltip con la movilidad y que los
 * gradientes sigan trazados. Después suma las presiones reales del TP (la hoja no trae movilidad) y comprueba que sus
 * puntos queden en gris «sin dato». Toma capturas del panel y del visor.
 *
 * Uso: `npm run build && node scripts/qa/mdt-movilidad.cjs [carpeta]`. QA_TEMA=oscuro cambia el tema y
 * QA_ANCHO=1920 usa 1920 × 1080 (por defecto 1366 × 768).
 * Sale con 1 si falla un control o hay errores de página.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(process.argv[2] || 'docs/capturas/mdt-movilidad');
fs.mkdirSync(OUT, { recursive: true });
const dark = process.env.QA_TEMA === 'oscuro';
const wide = process.env.QA_ANCHO === '1920';
const sfx = (wide ? '-1920' : '') + (dark ? '-oscuro' : '');
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALLA'} ${name}${extra ? ' · ' + extra : ''}`); if (!ok) fails++; };
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Rampa de movilidad (src/modules/mdt/draw.ts, MOBILITY_RAMP) y gris «sin dato».
const RAMP = ['#4f4f9c', '#3e64a0', '#31789e', '#268c97', '#1fa187', '#35b779'];
const MISSING = '#78818b';

/** Píxeles de la pista de presión: cuántos caen en la rampa (por tramo) y cuántos en el gris «sin dato». */
async function trackColors(page, box) {
  return page.evaluate(({ box, ramp, missing }) => {
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const stops = ramp.map(hex);
    const gray = hex(missing);
    // Rampa densa (interpolada como rampColor) para medir distancia al color más cercano.
    const dense = [];
    for (let k = 0; k <= 60; k++) {
      const u = (k / 60) * (stops.length - 1);
      const i = Math.min(stops.length - 2, Math.floor(u));
      const f = u - i;
      dense.push({ t: k / 60, c: stops[i].map((v, j) => v + (stops[i + 1][j] - v) * f) });
    }
    const canvas = document.querySelector('canvas.wv-canvas:not(.wv-canvas--cursor)');
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / rect.width;
    const sy = canvas.height / rect.height;
    const x0 = Math.round((box.x - rect.left) * sx);
    const w = Math.round(box.width * sx);
    const data = canvas.getContext('2d').getImageData(x0, 0, w, canvas.height).data;
    const bins = new Array(6).fill(0);
    let rampPx = 0;
    let grayPx = 0;
    const hits = [];
    for (let p = 0; p < data.length; p += 4) {
      const c = [data[p], data[p + 1], data[p + 2]];
      const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      if (d2(c, gray) < 40) { grayPx++; continue; }
      let best = Infinity;
      let bt = 0;
      for (const s of dense) { const d = d2(c, s.c); if (d < best) { best = d; bt = s.t; } }
      if (best < 30) {
        rampPx++;
        bins[Math.min(5, Math.floor(bt * 6))]++;
        const i = p / 4;
        if (hits.length < 400 && i % 7 === 0) hits.push({ x: rect.left + (x0 + (i % w)) / sx, y: rect.top + Math.floor(i / w) / sy });
      }
    }
    return { rampPx, grayPx, bins, hits };
  }, { box, ramp: RAMP, missing: MISSING });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: wide ? { width: 1920, height: 1080 } : { width: 1366, height: 768 }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light', offline: true });
  const page = await ctx.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
  await page.goto('file://' + path.resolve('dist/index.html') + '?inicio=no');
  await page.waitForTimeout(1200);

  await page.getByRole('button', { name: 'Cargar pozo' }).first().click();
  await page.getByRole('button', { name: /Cargar datos del TP/ }).click();
  await page.getByRole('button', { name: 'Siguiente: control de calidad' }).click();
  await page.getByRole('button', { name: 'Cargar', exact: true }).click();
  await page.getByText('Pozo cargado.').first().waitFor({ timeout: 30000 });

  await page.getByRole('tab', { name: /^MDT/ }).first().click();
  await page.waitForTimeout(500);
  // Presiones de ejemplo: con movilidad (0,02 a 1.520 mD/cP, tres pruebas malas) y gradientes ya trazados.
  await page.getByRole('button', { name: 'Usar presiones de ejemplo' }).click();
  await page.waitForTimeout(1200);
  for (const b of await page.getByRole('button', { name: /^Cerrar/ }).all()) await b.click().catch(() => {});

  const colorSelect = page.getByRole('combobox', { name: 'Color de puntos' });
  check('por defecto, color por fluido', (await colorSelect.inputValue()) === 'fluid');
  const head = page.locator('.wv-head', { hasText: 'Presión' }).first();
  const headBox = await head.boundingBox();
  const body = await page.locator('.wv-body').boundingBox();
  const trackBox = { x: headBox.x + 2, width: headBox.width - 4, y: body.y, height: body.height };
  const before = await trackColors(page, trackBox);

  await colorSelect.selectOption('mobility');
  await page.waitForTimeout(700);
  check('el selector queda en Movilidad', (await colorSelect.inputValue()) === 'mobility');

  // Barra de color del panel.
  const key = page.getByRole('region', { name: 'Escala de color por movilidad' });
  check('barra de color visible', await key.isVisible());
  const keyText = flat(await key.innerText());
  check('ticks en décadas 0,01 … 10.000', ['0,01', '0,1', '1', '10', '100', '1.000', '10.000'].every((t) => keyText.includes(t)), keyText);
  check('movilidad mínima marcada', (await key.locator('.mdt-mobkey__min').count()) === 1 && /mín\. 1/.test(keyText), keyText);
  check('pruebas por debajo de la mínima contadas', /3 pruebas por debajo/.test(keyText), keyText);
  check('entrada «Sin dato» en la barra', /Sin dato/.test(keyText));
  const dots = await page.locator('.mdt-points .mdt-mob .mdt-dot').count();
  check('la tabla muestra el color de cada prueba', dots >= 21, `${dots} puntos`);

  // Leyenda de la pista del visor.
  const legend = flat(await head.locator('.wv-head__color-legend').innerText().catch(() => ''));
  check('leyenda de la pista en décadas y con «Sin dato»', /Movilidad \(mD\/cP\)/.test(legend) && /0,01/.test(legend) && /10\.000/.test(legend) && /Sin dato/.test(legend), legend);

  // Puntos coloreados en la pista de presión.
  const after = await trackColors(page, trackBox);
  const usedBins = after.bins.filter((n) => n > 4).length;
  check('puntos coloreados por movilidad en la pista', after.rampPx > before.rampPx + 150 && usedBins >= 3, `${after.rampPx} px en la rampa (antes ${before.rampPx}) · tramos ${after.bins.join('/')}`);

  // Tooltip: pasar el mouse por los puntos coloreados hasta que aparezca uno con movilidad.
  let tip = '';
  for (const h of after.hits) {
    await page.mouse.move(h.x, h.y);
    await page.waitForTimeout(120);
    tip = await page.locator('.wv-tip').innerText().catch(() => '');
    if (/movilidad [\d,.]+ mD\/cP/.test(tip)) break;
  }
  check('tooltip con la movilidad de la prueba', /movilidad [\d,.]+ mD\/cP/.test(tip), flat(tip).slice(0, 140));
  await page.mouse.move(5, 5);

  // Gradientes y contactos siguen trazados.
  const sideText = flat(await page.locator('.mdt-side').innerText());
  check('gradientes y contactos intactos', /Gas/.test(sideText) && /Agua/.test(sideText) && /(GOC|CGP)/.test(sideText), sideText.slice(0, 120));

  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `pantalla${sfx}.png`) });
  await key.screenshot({ path: path.join(OUT, `barra${sfx}.png`) });
  const pad = 6;
  await page.screenshot({ path: path.join(OUT, `pista${sfx}.png`), clip: { x: Math.max(0, headBox.x - pad - 60), y: Math.max(0, headBox.y - pad), width: headBox.width + 2 * pad + 60, height: Math.min(body.y + body.height, (wide ? 1080 : 768)) - Math.max(0, headBox.y - pad) } });

  // Presiones reales del TP (la hoja no trae movilidad): sus puntos van en gris «sin dato».
  await page.getByRole('button', { name: 'Cargar otra tabla de presiones' }).click();
  await page.getByRole('button', { name: 'Cargar presiones del TP' }).click();
  await page.waitForTimeout(1200);
  for (const b of await page.getByRole('button', { name: /^Cerrar/ }).all()) await b.click().catch(() => {});
  const setSelect = page.getByRole('combobox', { name: 'Conjunto de presiones' });
  const tpId = await setSelect.locator('option', { hasText: 'TP' }).getAttribute('value');
  await setSelect.selectOption(tpId);
  await page.waitForTimeout(500);
  const withTp = await trackColors(page, trackBox);
  check('pruebas del TP sin movilidad en gris', withTp.grayPx > 100, `${withTp.grayPx} px grises · ${withTp.rampPx} px en la rampa`);
  const tpKey = flat(await key.innerText());
  check('la barra cuenta las pruebas sin dato', /Sin dato · 58 pruebas/.test(tpKey), tpKey);
  await page.screenshot({ path: path.join(OUT, `sin-dato${sfx}.png`) });

  // Volver a Fluido deja la barra afuera.
  await colorSelect.selectOption('fluid');
  await page.waitForTimeout(400);
  check('con Fluido no hay barra de movilidad', (await page.getByRole('region', { name: 'Escala de color por movilidad' }).count()) === 0);

  check('sin errores de página', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('sin peticiones externas', external.length === 0, external.slice(0, 2).join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
