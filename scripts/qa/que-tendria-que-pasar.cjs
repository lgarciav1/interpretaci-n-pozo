/*
 * «¿Qué tendría que pasar?» (docs/decisiones/0104) sobre el HTML construido, abierto por file:// sin red: carga el TP,
 * abre el panel desde la biblioteca, analiza la zona D (3 tarjetas con margen y cambios), arrastra el marcador del
 * objetivo a ≈ 30 m de pay, abre el resultado como escenario y toma capturas.
 *
 * Uso: `npm run build && node scripts/qa/que-tendria-que-pasar.cjs [carpeta]`. QA_TEMA=oscuro cambia el tema y
 * QA_ANCHO=1920 usa 1920 × 1080 (por defecto 1366 × 768). Sale con 1 si falla un control o hay errores de página.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(process.argv[2] || 'docs/capturas/que-tendria-que-pasar');
fs.mkdirSync(OUT, { recursive: true });
const dark = process.env.QA_TEMA === 'oscuro';
const wide = process.env.QA_ANCHO === '1920';
const sfx = (wide ? '-1920' : '') + (dark ? '-oscuro' : '');
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALLA'} ${name}${extra ? ' · ' + extra : ''}`); if (!ok) fails++; };
/** Captura de un elemento recortada a la ventana (el panel lateral desplaza su contenido). */
async function shot(page, loc, name) {
  const b = await loc.boundingBox();
  const vp = page.viewportSize();
  if (!b) return;
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  await page.screenshot({ path: name, clip: { x, y, width: Math.min(b.x + b.width, vp.width) - x, height: Math.min(b.y + b.height, vp.height) - y } });
}
/** Cierra los avisos emergentes para que no tapen las capturas. */
async function closeToasts(page) {
  for (const b of await page.getByRole('button', { name: 'Cerrar aviso', exact: true }).all()) await b.click().catch(() => {});
  await page.waitForTimeout(250);
}
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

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
  await page.waitForTimeout(800);

  // Abrir desde la biblioteca de herramientas.
  await page.getByTestId('side-more').first().click();
  await page.getByTestId('tool-library-search').fill('abogado del diablo');
  await page.getByTestId('tool-row-what-it-takes').locator('.tool-lib__open').click();
  const panel = page.getByTestId('robustness-panel');
  await panel.waitFor({ timeout: 10000 });
  for (const b of await page.getByRole('button', { name: /^Cerrar aviso/ }).all()) await b.click().catch(() => {});

  // Zona D.
  const zoneSel = page.getByTestId('robustness-zone');
  const dValue = await zoneSel.locator('option', { hasText: /^D$/ }).first().getAttribute('value');
  await zoneSel.selectOption(dValue);
  await page.getByTestId('robustness-analyze').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid=robustness-analyze]')?.hasAttribute('disabled'), null, { timeout: 30000 });
  const t0 = Date.now();
  await page.getByTestId('robustness-analyze').click();
  await page.waitForTimeout(250);
  await shot(page, panel, path.join(OUT, `panel-analizando${sfx}.png`));
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('[data-testid=robustness-card][data-kind=conclusion]')];
    return cards.length >= 3 && cards.every((c) => !['running', 'waiting'].includes(c.getAttribute('data-status')));
  }, null, { timeout: 60000 });
  const ms = Date.now() - t0;
  const cards = page.locator('[data-testid=robustness-card][data-kind=conclusion]');
  const n = await cards.count();
  check('tres tarjetas de conclusión', n === 3, `${n} tarjetas · ${ms} ms`);
  let withGauge = 0;
  let withMoves = 0;
  for (let i = 0; i < n; i++) {
    const c = cards.nth(i);
    if (await c.getByTestId('robustness-gauge').count()) withGauge++;
    if (await c.locator('.wit-move').count()) withMoves++;
    console.log('   ', flat(await c.innerText()).slice(0, 220));
  }
  check('cada tarjeta tiene medidor de margen', withGauge === n, `${withGauge}/${n}`);
  check('cada tarjeta tiene cambios', withMoves === n, `${withMoves}/${n}`);
  const summary = flat(await page.getByTestId('robustness-summary').innerText().catch(() => ''));
  check('resumen con la más frágil', /^D: 3 conclusiones · la más frágil, \d+,\d σ/.test(summary), summary);
  const allText = flat(await panel.innerText());
  check('no muestra probabilidades', !/probabilidad|%\s*de\s*vuelta/i.test(allText));
  await page.getByTestId('robustness-zone').scrollIntoViewIfNeeded();
  await shot(page, panel, path.join(OUT, `panel-conclusiones${sfx}.png`));

  // Objetivo: arrastrar el marcador a ≈ 30 m de pay.
  const target = page.getByTestId('robustness-target');
  await target.scrollIntoViewIfNeeded();
  const track = page.getByTestId('robustness-target-track');
  const box = await track.boundingBox();
  const max = Number(await page.getByTestId('robustness-target-thumb').getAttribute('aria-valuemax'));
  const thumb = await page.getByTestId('robustness-target-thumb').boundingBox();
  const x = box.x + (30 / max) * box.width;
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(x - 20, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(x, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const now = Number(await page.getByTestId('robustness-target-thumb').getAttribute('aria-valuenow'));
  check('marcador en ≈ 30 m', Math.abs(now - 30) <= 0.6, `${now} m (escala hasta ${max} m)`);
  const tcard = page.locator('[data-testid=robustness-card][data-kind=target]');
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid=robustness-card][data-kind=target]');
    return c && !['running', 'waiting'].includes(c.getAttribute('data-status'));
  }, null, { timeout: 30000 });
  const tText = flat(await tcard.innerText());
  check('resultado del objetivo con margen y cambios', (await tcard.getByTestId('robustness-gauge').count()) === 1 && (await tcard.locator('.wit-move').count()) > 0, tText.slice(0, 200));
  // Teclado: una flecha mueve el marcador un paso.
  await page.getByTestId('robustness-target-thumb').focus();
  await page.keyboard.press('ArrowRight');
  const after = Number(await page.getByTestId('robustness-target-thumb').getAttribute('aria-valuenow'));
  check('flecha mueve el objetivo', Math.abs(after - now - 0.5) < 0.26, `${now} → ${after}`);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(1600);
  await target.scrollIntoViewIfNeeded();
  await shot(page, target, path.join(OUT, `objetivo-30m${sfx}.png`));

  // Abrir como escenario (la primera conclusión).
  await cards.first().getByTestId('robustness-open-scenario').click();
  await page.waitForTimeout(400);
  const toastText = flat(await page.locator('.ui-toast, [role=status]').allInnerTexts().catch(() => []));
  check('escenario abierto', (await cards.first().getByRole('button', { name: 'Ver en el Asistente' }).count()) === 1, toastText.match(/Escenario abierto[^.]*/)?.[0] || toastText.slice(0, 80));
  await closeToasts(page);
  await shot(page, cards.first(), path.join(OUT, `escenario-abierto${sfx}.png`));

  // Ayuda de σ: botón con foco y ventana emergente.
  await page.getByTestId('robustness-sigma-help').scrollIntoViewIfNeeded();
  await page.getByTestId('robustness-sigma-help').focus();
  await page.keyboard.press('Enter');
  const help = page.getByRole('dialog', { name: 'Qué es σ' });
  check('ayuda de σ accesible con teclado', await help.isVisible().catch(() => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Parámetros considerados.
  const params = page.getByTestId('robustness-params');
  const toggle = params.getByRole('button').first();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await page.waitForTimeout(200);
  const nParams = await page.locator('.wit-param').count();
  check('lista de parámetros', nParams > 3, `${nParams} parámetros`);
  // Ventana alta solo para esta captura: la sección entera, sin recorte.
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.width, height: 2000 });
  await page.waitForTimeout(400);
  await params.scrollIntoViewIfNeeded();
  await closeToasts(page);
  await shot(page, params, path.join(OUT, `parametros${sfx}.png`));
  await page.setViewportSize(vp);
  await page.waitForTimeout(400);
  await page.getByTestId('robustness-zone').scrollIntoViewIfNeeded();
  await closeToasts(page);
  await page.screenshot({ path: path.join(OUT, `pantalla${sfx}.png`) });

  check('sin errores de página', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('sin peticiones externas', external.length === 0, external.slice(0, 2).join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
