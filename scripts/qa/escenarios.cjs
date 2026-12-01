/*
 * Escenarios del Asistente (0098) sobre el HTML autocontenido. Por defecto abre dist/index.html por file:// sin red;
 * con QA_URL usa esa dirección (servida localmente) y bloquea igual las peticiones externas.
 *
 * Recorre: simulación de cutoff → «Comparar como escenario» → impacto por zona → cambio de método → tramos
 * reclasificados y resaltado → segundo escenario y comparación → confirmar (snapshot + un paso de deshacer) →
 * bitácora precargada, justificación y guardado → Ctrl+Z deshace la decisión y después el escenario con su snapshot.
 *
 * Uso: `npm run build && node scripts/qa/escenarios.cjs [carpeta de capturas]`. Sale con 1 si algo falla.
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

const undoLabel = (page) => page.locator('button[aria-label^="Deshacer"], button[aria-label="Nada para deshacer"]').first().getAttribute('aria-label');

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
    await command(page, 'Abrir la pestaña Asistente');
    const panel = page.getByRole('region', { name: 'Asistente del pozo' });
    await panel.waitFor();

    // 1) Desde Preguntar: simulación de cutoff y «Comparar como escenario».
    await panel.getByRole('combobox', { name: 'Pregunta sobre el pozo' }).fill('¿Qué pasa si pongo Sw a 0,45 en la zona D?');
    await panel.getByRole('button', { name: 'Preguntar', exact: true }).click();
    const compareBtn = panel.getByRole('button', { name: 'Comparar como escenario' });
    await compareBtn.waitFor();
    check('la simulación de cutoff ofrece compararla como escenario', true);
    await compareBtn.click();
    const scenarios = page.getByTestId('assistant-scenarios');
    await scenarios.waitFor();
    const impact = page.getByTestId('scenario-impact');
    await impact.waitFor({ timeout: 60000 });
    const impactText = await impact.innerText();
    check('el escenario muestra el impacto por zona', /Neto pay/.test(impactText) && /Sw zona/.test(impactText), impactText.split('\n').slice(0, 3).join(' | '));
    const changes = await scenarios.getByRole('region', { name: 'Cambios del escenario' }).innerText();
    check('el cambio describe el valor vigente y el propuesto', /Sw máxima \(zona D\): [\d,]+ → 0,45/.test(changes), changes.split('\n').find((l) => /Sw máxima/.test(l)));
    await shot(page, 'escenario-cutoff');

    // 2) Cambio de método en el mismo escenario.
    await scenarios.getByRole('button', { name: 'Agregar cambio' }).click();
    await scenarios.getByRole('radio', { name: 'Método' }).click();
    const port = scenarios.locator('#scn-port');
    const ports = await port.locator('option').allTextContents();
    if (ports.includes('SW')) await port.selectOption('SW');
    const options = await scenarios.locator('#scn-source option').allTextContents();
    const alt = options.find((o) => !/vigente/.test(o));
    if (alt) await scenarios.locator('#scn-source').selectOption({ label: alt });
    await scenarios.getByRole('button', { name: 'Agregar al escenario' }).click();
    await page.waitForFunction(() => /SW: /.test(document.querySelector('[data-testid=assistant-scenarios]')?.textContent || ''));
    await page.waitForFunction(() => !document.querySelector('[data-testid=assistant-scenarios] [role=status]'), null, { timeout: 60000 });
    await impact.waitFor();
    const withMethod = await impact.innerText();
    check('el cambio de método se suma al escenario y se recalcula', ports.length > 0 && !!alt, `${alt ?? 'sin alternativa'}`);
    check('la Sw de alguna zona cambia con el método', /→/.test(withMethod));
    const runs = scenarios.getByRole('list', { name: 'Tramos que cambian de clase' });
    const runCount = await runs.locator('li').count().catch(() => 0);
    check('lista los tramos donde cambia la clasificación', runCount > 0, `${runCount} fila(s)`);
    if (runCount > 0) {
      await scenarios.getByRole('button', { name: 'Resaltar en el perfil' }).click();
      const t = await page.locator('.ui-toast').filter({ hasText: /tramo\(s\) resaltados/ }).last().innerText();
      check('resalta los tramos reclasificados en el perfil', /resaltados/.test(t), t.replace(/\s+/g, ' '));
    }
    await shot(page, 'escenario-metodo');

    // 3) Segundo escenario y comparación entre escenarios.
    await scenarios.getByRole('button', { name: 'Nuevo escenario' }).click();
    await scenarios.getByRole('radio', { name: 'Cutoff' }).click();
    await scenarios.locator('#scn-key').selectOption('phiCutoff');
    const valueBox = scenarios.locator('#scn-value');
    await valueBox.fill('0,12');
    await valueBox.press('Enter');
    await scenarios.getByRole('button', { name: 'Agregar al escenario' }).click();
    const compare = scenarios.getByRole('region', { name: 'Comparación entre escenarios' });
    await compare.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('[aria-label="Comparación entre escenarios"]');
      return !!el && !el.querySelector('.ui-spinner, [class*=spinner]') && (el.textContent || '').includes('Escenario');
    }, null, { timeout: 60000 });
    const compareText = await compare.innerText();
    check('compara los dos escenarios lado a lado', (compareText.match(/\n/g) || []).length >= 3, compareText.replace(/\s+/g, ' ').slice(0, 160));
    await shot(page, 'escenarios-comparacion');

    // 4) Confirmar el primero: snapshot + un paso de deshacer + bitácora precargada.
    await scenarios.getByRole('tab').first().click();
    await impact.waitFor();
    const confirm = page.getByTestId('scenario-confirm');
    await page.waitForFunction(() => !document.querySelector('[data-testid=scenario-confirm]')?.hasAttribute('disabled'), null, { timeout: 60000 });
    await confirm.click();
    const dialog = page.getByRole('dialog', { name: 'Bitácora de decisiones' });
    await dialog.waitFor();
    const title = await dialog.getByLabel('Decisión', { exact: true }).inputValue();
    const evidence = await dialog.getByLabel('Evidencia', { exact: true }).inputValue();
    const impactField = await dialog.getByLabel('Impacto observado', { exact: true }).inputValue();
    const snapshotSel = await dialog.getByLabel('Snapshot de referencia', { exact: true }).locator('option:checked').innerText();
    check('la bitácora se abre con el título del escenario', /^Aplicar escenario «/.test(title), title);
    check('la evidencia trae los cambios con sus valores', /Sw máxima \(zona D\)/.test(evidence) && /SW: /.test(evidence), evidence.replace(/\n/g, ' | '));
    check('el impacto trae lo calculado', /Zona|Sin cambios|Cambia la clasificación/.test(impactField), impactField.split('\n')[0]);
    check('referencia el snapshot previo', /^Antes de «/.test(snapshotSel), snapshotSel);
    check('la justificación queda para el intérprete', (await dialog.getByLabel('Justificación', { exact: true }).inputValue()) === '');
    await shot(page, 'bitacora-precargada');
    await dialog.getByLabel('Justificación', { exact: true }).fill('Simandoux representa mejor las arcillas laminadas de D; el corte de Sw sigue la transición observada en MDT.');
    await dialog.getByRole('button', { name: 'Guardar decisión' }).click();
    await dialog.getByRole('list', { name: 'Decisiones registradas' }).waitFor();
    const listText = await dialog.getByRole('list', { name: 'Decisiones registradas' }).innerText();
    check('guarda la decisión con su snapshot', /Aplicar escenario/.test(listText) && /Antes de «/.test(listText));
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

    // 5) Deshacer: primero la decisión, después el escenario y su snapshot en un solo paso.
    check('deshacer ofrece primero la decisión', /Registrar decisión/.test((await undoLabel(page)) || ''), await undoLabel(page));
    await page.locator('body').click({ position: { x: 5, y: 400 } }).catch(() => {});
    await page.keyboard.press('Control+z');
    const second = await undoLabel(page);
    check('el escenario es un único paso de deshacer', /Aplicar escenario «/.test(second || ''), second);
    await page.keyboard.press('Control+z');
    const third = await undoLabel(page);
    check('al deshacerlo no queda el paso del escenario', !/Aplicar escenario/.test(third || ''), third);
    await command(page, 'Abrir la bitácora de decisiones');
    const empty = await page.getByRole('dialog', { name: 'Bitácora de decisiones' }).innerText();
    check('la decisión ya no está tras deshacer', !/Aplicar escenario/.test(empty));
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
