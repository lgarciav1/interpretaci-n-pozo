/*
 * Revisión de decisiones y defensa por zona (0099) sobre el HTML autocontenido. Por defecto abre dist/index.html por
 * file:// sin red; con QA_URL usa esa dirección y bloquea igual las peticiones externas. QA_TEMA=oscuro cambia el tema.
 *
 * Recorre: registrar una decisión en la zona D (con referencia) y marcarla para el informe → cambiar el cutoff de Sw
 * de D desde el Asistente → «¿Qué decisiones tengo que revisar?» → bitácora con motivos y evidencia original frente al
 * resultado actual → Defensa por zona → «Generar informe de defensa» → vista previa con decisión, antes/ahora,
 * preguntas por zona y limitaciones → «Marcar como revisada».
 *
 * Uso: `npm run build && node scripts/qa/revision-defensa.cjs [carpeta de capturas]`. Sale con 1 si algo falla.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const URL = process.env.QA_URL || pathToFileURL(path.resolve('dist/index.html')).href;
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const results = [];
const errors = [];
const external = [];
function check(name, ok, note = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${name}${note ? ' · ' + note : ''}`);
}
const shot = async (page, name) => OUT && page.screenshot({ path: path.join(OUT, name + '.png') });

async function loadTp(page) {
  await page.goto(URL);
  await page.waitForSelector('[data-testid=home]');
  await page.getByTestId('home-load').click();
  await page.getByRole('button', { name: 'Cargar datos del TP' }).click();
  await page.getByRole('button', { name: /Siguiente: control de calidad/ }).click();
  await page.getByRole('button', { name: 'Cargar', exact: true }).click();
  await page.waitForSelector('[data-testid=home-enter]');
  await page.getByTestId('home-enter').click();
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid=home]', { state: 'detached' });
  await page.waitForFunction(() => [...document.querySelectorAll('[role=tab]')].some((t) => /Avisos\s*\d+/.test(t.textContent || '')), null, { timeout: 30000 });
  await page.waitForTimeout(1000);
}

async function command(page, name) {
  await page.locator('body').click({ position: { x: 5, y: 400 } }).catch(() => {});
  await page.keyboard.press('Control+k');
  await page.locator('.ui-cmd input[role=combobox]').fill(name);
  await page.locator('.ui-cmd').getByRole('option').filter({ hasText: name }).first().click();
}

/** Espera a que el motor principal termine (el botón de deshacer cambia y no hay cálculo en curso). */
const settle = (page) => page.waitForTimeout(2500);

(async () => {
  const browser = await chromium.launch();
  let page;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, colorScheme: process.env.QA_TEMA === 'oscuro' ? 'dark' : 'light' });
    page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
    page.on('request', (r) => {
      const u = r.url();
      if (/^https?:/.test(u) && !u.startsWith('http://127.0.0.1:') && !u.startsWith('http://localhost:')) external.push(u);
    });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
    check(`abre ${URL.startsWith('file:') ? 'por file://' : 'servido localmente'}`, true, URL);
    await loadTp(page);

    // 1) Decisión en la zona D, marcada para el informe.
    await command(page, 'Registrar decisión');
    const dialog = page.getByRole('dialog', { name: 'Bitácora de decisiones' });
    await dialog.getByLabel('Decisión', { exact: true }).fill('Sw máxima 0,6 en D');
    await dialog.getByLabel('Justificación', { exact: true }).fill('La transición observada en MDT ubica el contacto por debajo de Sw 0,6.');
    const zoneSelect = dialog.getByLabel('Zona', { exact: true });
    const zoneD = (await zoneSelect.locator('option').allTextContents()).find((t) => t.trim() === 'D');
    await zoneSelect.selectOption({ label: zoneD || 'D' });
    await dialog.getByRole('button', { name: 'Guardar decisión' }).click();
    const list = dialog.getByRole('list', { name: 'Decisiones registradas' });
    await list.waitFor();
    await list.getByRole('checkbox', { name: 'Incluir en el informe' }).first().check();
    const fresh = await list.innerText();
    check('la decisión nueva queda vigente con su referencia', /Vigente/.test(fresh), fresh.split('\n').find((l) => /Vigente|Sin referencia/.test(l)));
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

    // 2) Cambiar el cutoff de D desde el Asistente.
    await command(page, 'Abrir la pestaña Asistente');
    const panel = page.getByRole('region', { name: 'Asistente del pozo' });
    const askBox = panel.getByRole('combobox', { name: 'Pregunta sobre el pozo' });
    await askBox.fill('¿Qué pasa si pongo Sw a 0,45 en la zona D?');
    await panel.getByRole('button', { name: 'Preguntar', exact: true }).click();
    await panel.getByRole('button', { name: 'Aplicar estos cutoffs' }).click();
    await settle(page);

    // 3) ¿Qué decisiones tengo que revisar?
    await askBox.fill('¿Qué decisiones tengo que revisar?');
    await panel.getByRole('button', { name: 'Preguntar', exact: true }).click();
    const answer = page.getByTestId('assistant-answer');
    await answer.filter({ hasText: 'Conviene revisar' }).waitFor();
    const text = await answer.innerText();
    check('el Asistente detecta la decisión a revisar', /Conviene revisar 1 de 1 decisión/.test(text) && /Revisar/.test(text), text.split('\n')[1]);
    check('explica el motivo del cambio', /Sw máxima 0,6 → 0,45/.test(text));
    await shot(page, 'asistente-revisar');

    // 4) Bitácora: motivos y evidencia original frente al resultado actual.
    await panel.getByRole('button', { name: /^Abrir «Sw máxima 0,6 en D»/ }).first().click();
    await dialog.waitFor();
    const review = dialog.getByRole('group', { name: 'Conviene revisar esta decisión' });
    await review.waitFor();
    const reviewText = await review.innerText();
    check('la bitácora muestra el estado Revisar con sus motivos', /Revisar/.test(reviewText) && /Parámetros: Sw máxima/.test(reviewText));
    check('muestra la evidencia original junto al resultado actual', /Al decidir/.test(reviewText) && /Ahora/.test(reviewText) && /Neto pay/.test(reviewText), reviewText.split('\n').filter((l) => /Neto pay/.test(l)).join(' '));
    await shot(page, 'bitacora-revisar');
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

    // 5) Defensa por zona.
    await panel.getByRole('radio', { name: /^Defensa/ }).click();
    const defense = page.getByTestId('assistant-defense');
    const scope = defense.getByRole('combobox', { name: 'Ámbito de la defensa' });
    const scopeOptions = await scope.locator('option').allTextContents();
    const zoneOption = scopeOptions.find((o) => /^Zona D \(/.test(o));
    check('ofrece preguntas por zona', !!zoneOption && scopeOptions.some((o) => /^Todo el pozo/.test(o)), scopeOptions.join(' | '));
    if (zoneOption) await scope.selectOption({ label: zoneOption });
    const defText = await defense.innerText();
    check('la zona D pregunta por pay y cutoffs', /zona D/.test(defText) && /cutoffs/.test(defText));
    check('la zona D incluye la decisión a revisar', /Decisión a revisar/.test(defText) && /Sw máxima 0,6 en D/.test(defText));
    await shot(page, 'defensa-zona');

    // 6) Informe de defensa.
    await defense.getByTestId('defense-report').click();
    const exportDialog = page.getByRole('dialog').filter({ hasText: 'Preguntas de defensa por zona' });
    await exportDialog.waitFor();
    check('el informe se abre con las preguntas de defensa activadas', await exportDialog.getByRole('checkbox', { name: 'Preguntas de defensa por zona' }).isChecked());
    const profile = await exportDialog.getByRole('combobox', { name: 'Figuras del perfil del informe' }).inputValue();
    check('incluye figuras del perfil por zona', profile === 'zones', profile);
    await exportDialog.getByRole('button', { name: 'Generar informe' }).click();
    const frame = page.frameLocator('iframe.report-preview');
    await frame.locator('h2', { hasText: 'Preparación de la defensa' }).waitFor({ timeout: 120000 });
    const report = await frame.locator('main').innerText();
    check('el informe trae la decisión marcada con su estado', /Sw máxima 0,6 en D/.test(report) && /Conviene revisarla/.test(report));
    check('el informe muestra al decidir y al generar', /Al decidir/.test(report) && /Al generar el informe/.test(report));
    check('el informe trae preguntas por zona', /Zona D/.test(report) && /cutoffs/.test(report));
    check('las limitaciones mencionan la decisión desactualizada', /se registró con otro estado/.test(report));
    const figures = await frame.locator('section.figure').count();
    check('el informe incluye figuras del perfil', figures > 0, `${figures} figura(s)`);
    await shot(page, 'informe-defensa');
    await frame.locator('h2', { hasText: 'Bitácora de decisiones' }).scrollIntoViewIfNeeded();
    await shot(page, 'informe-decision');
    await frame.locator('h2', { hasText: 'Preparación de la defensa' }).scrollIntoViewIfNeeded();
    await shot(page, 'informe-preguntas');
    await page.keyboard.press('Escape');

    // 7) Marcar como revisada: la decisión vuelve a quedar vigente.
    await command(page, 'Abrir la bitácora de decisiones');
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Marcar como revisada' }).first().click();
    await dialog.getByRole('group', { name: 'Decisión vigente' }).first().waitFor();
    const after = await dialog.innerText();
    check('al marcarla como revisada vuelve a quedar vigente', /Vigente/.test(after) && /Revisada el/.test(after));
    await ctx.close();
  } catch (e) {
    check('el recorrido terminó sin excepción', false, e.message.split('\n').slice(0, 3).join(' '));
    if (page) await shot(page, 'error').catch(() => {});
  } finally {
    await browser.close();
  }
  const relevant = errors.filter((e) => !/favicon|WebGL|GPU stall/i.test(e));
  check('sin errores en la consola', relevant.length === 0, relevant.slice(0, 3).join(' | '));
  check('sin peticiones externas', external.length === 0, external.slice(0, 3).join(' | '));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} comprobaciones ok`);
  process.exit(failed ? 1 : 0);
})();
