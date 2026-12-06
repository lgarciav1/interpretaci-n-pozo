/*
 * Compartimentos de presión en MDT (docs/decisiones/0103) sobre el HTML construido, abierto por file:// sin red:
 * carga el pozo y las presiones del TP, comprueba la sugerencia de la zona D (dos quiebres, tres compartimentos),
 * la acepta, quita un quiebre, deshace y toma capturas del panel y del visor.
 *
 * Uso: `npm run build && node scripts/qa/compartimentos-mdt.cjs [carpeta]`. QA_TEMA=oscuro cambia el tema y
 * QA_ANCHO=1920 usa 1920 × 1080 (por defecto 1366 × 768).
 * Sale con 1 si falla un control o hay errores de página.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(process.argv[2] || 'docs/capturas/compartimentos-mdt');
fs.mkdirSync(OUT, { recursive: true });
const dark = process.env.QA_TEMA === 'oscuro';
const wide = process.env.QA_ANCHO === '1920';
const sfx = (wide ? '-1920' : '') + (dark ? '-oscuro' : '');
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALLA'} ${name}${extra ? ' · ' + extra : ''}`); if (!ok) fails++; };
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

  await page.getByRole('tab', { name: /^MDT/ }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Cargar presiones del TP' }).click();
  await page.waitForTimeout(1200);
  // Cerrar avisos emergentes para que no tapen las capturas.
  for (const b of await page.getByRole('button', { name: /^Cerrar/ }).all()) await b.click().catch(() => {});

  const sec = page.getByTestId('mdt-compartments');
  await sec.scrollIntoViewIfNeeded();
  const scope = await page.getByTestId('mdt-compartments-scope').inputValue().catch(() => '');
  check('alcance por defecto en la zona D', /(^|[:-])d$/i.test(scope), scope);
  const rows = await page.getByTestId('mdt-compartment-row').count();
  const jumps = page.getByTestId('mdt-compartment-jump');
  check('sugerencia con tres compartimentos', rows === 3, `${rows} filas`);
  check('dos saltos', (await jumps.count()) === 2);
  const jt = flat(await jumps.allInnerTexts());
  check('saltos ≈ +45,7 y +23,1 psi', /45[,.]7/.test(jt) && /23[,.]1/.test(jt), jt);
  await sec.screenshot({ path: path.join(OUT, `panel-sugerida${sfx}.png`) });

  await page.getByTestId('mdt-compartments-accept').click();
  await page.waitForTimeout(400);
  check('aceptada', /Aceptada/.test(flat(await sec.innerText())));

  // Acercar el visor a la zona D para ver rectas y escalones.
  await page.locator('.mdt-zone__go', { hasText: 'Zona D' }).first().click().catch(() => {});
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `visor-zona-d${sfx}.png`) });

  await jumps.last().getByRole('button').last().click();
  await page.waitForTimeout(400);
  check('quitar un quiebre deja dos compartimentos', (await page.getByTestId('mdt-compartment-row').count()) === 2);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check('Ctrl+Z vuelve a tres', (await page.getByTestId('mdt-compartment-row').count()) === 3);

  check('sin errores de página', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('sin peticiones externas', external.length === 0, external.slice(0, 2).join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
