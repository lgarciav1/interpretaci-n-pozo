/*
 * Capturas del Asistente para el manual (F29–F32), a 1366 × 768 sobre el HTML autocontenido con los datos del TP.
 * Escribe PNG en la carpeta indicada; después se convierten a WebP para docs/manual/img/.
 *
 * 1. asistente-bitacora: Preguntar con «¿Qué decidí en la zona D?» (bitácora citada desde el Asistente).
 * 2. asistente-escenarios: escenario con cutoff de Sw en D + Simandoux, impacto y tramos reclasificados.
 * 3. bitacora-revision: decisión a revisar con motivos y «Al decidir / Ahora».
 * 4. asistente-defensa-zona: Defensa de la zona D con la decisión a revisar.
 * 5. informe-defensa: informe de defensa con la decisión marcada.
 *
 * Uso: `npm run build && node scripts/qa/manual-asistente.cjs <carpeta>`.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const URL = process.env.QA_URL || pathToFileURL(path.resolve('dist/index.html')).href;
const OUT = path.resolve(process.argv[2] || 'capturas-manual');
fs.mkdirSync(OUT, { recursive: true });
const NO_TOASTS = '.ui-toast{display:none!important}';

async function command(page, name) {
  await page.locator('body').click({ position: { x: 5, y: 400 } }).catch(() => {});
  await page.keyboard.press('Control+k');
  await page.locator('.ui-cmd input[role=combobox]').fill(name);
  await page.locator('.ui-cmd').getByRole('option').filter({ hasText: name }).first().click();
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const shot = async (name) => {
    await page.addStyleTag({ content: NO_TOASTS });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log('captura', name);
  };
  try {
    await page.goto(URL);
    await page.getByTestId('home-load').click();
    await page.getByRole('button', { name: 'Cargar datos del TP' }).click();
    await page.getByRole('button', { name: /Siguiente: control de calidad/ }).click();
    await page.getByRole('button', { name: 'Cargar', exact: true }).click();
    await page.getByTestId('home-enter').click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => [...document.querySelectorAll('[role=tab]')].some((t) => /Avisos\s*\d+/.test(t.textContent || '')), null, { timeout: 30000 });
    await page.waitForTimeout(1000);

    // Decisión en D, marcada para el informe.
    await command(page, 'Registrar decisión');
    const dialog = page.getByRole('dialog', { name: 'Bitácora de decisiones' });
    await dialog.getByLabel('Decisión', { exact: true }).fill('Sw máxima 0,6 en D');
    await dialog.getByLabel('Justificación', { exact: true }).fill('La transición observada en MDT ubica el contacto por debajo de Sw 0,6.');
    await dialog.getByLabel('Evidencia', { exact: true }).fill('Gradiente MDT de agua por debajo de 8.120 m; Pickett con Rw 0,04 Ω·m.');
    await dialog.getByLabel('Zona', { exact: true }).selectOption({ label: 'D' });
    await dialog.getByRole('button', { name: 'Guardar decisión' }).click();
    await dialog.getByRole('list', { name: 'Decisiones registradas' }).getByRole('checkbox', { name: 'Incluir en el informe' }).first().check();
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

    // 1. Preguntar: la bitácora desde el Asistente.
    await command(page, 'Abrir la pestaña Asistente');
    const panel = page.getByRole('region', { name: 'Asistente del pozo' });
    const askBox = panel.getByRole('combobox', { name: 'Pregunta sobre el pozo' });
    await askBox.fill('¿Qué decidí en la zona D?');
    await panel.getByRole('button', { name: 'Preguntar', exact: true }).click();
    await page.getByTestId('assistant-answer').waitFor();
    await shot('asistente-bitacora');

    // 2. Escenario: cutoff de Sw en D + Simandoux.
    await askBox.fill('¿Qué pasa si pongo Sw a 0,45 en la zona D?');
    await panel.getByRole('button', { name: 'Preguntar', exact: true }).click();
    await panel.getByRole('button', { name: 'Comparar como escenario' }).click();
    const scenarios = page.getByTestId('assistant-scenarios');
    await page.getByTestId('scenario-impact').waitFor({ timeout: 60000 });
    await scenarios.getByRole('button', { name: 'Agregar cambio' }).click();
    await scenarios.getByRole('radio', { name: 'Método' }).click();
    await scenarios.locator('#scn-port').selectOption('SW');
    const alt = (await scenarios.locator('#scn-source option').allTextContents()).find((o) => /Simandoux/.test(o));
    await scenarios.locator('#scn-source').selectOption({ label: alt });
    await scenarios.getByRole('button', { name: 'Agregar al escenario' }).click();
    await page.waitForFunction(() => /SW: /.test(document.querySelector('[data-testid=assistant-scenarios]')?.textContent || ''));
    await page.waitForFunction(() => !document.querySelector('[data-testid=assistant-scenarios] [role=status]'), null, { timeout: 60000 });
    await scenarios.getByRole('button', { name: 'Resaltar en el perfil' }).click();
    await page.waitForTimeout(800);
    await shot('asistente-escenarios');

    // Confirmar el escenario y registrar su decisión.
    await page.getByTestId('scenario-confirm').click();
    await dialog.waitFor();
    await dialog.getByLabel('Justificación', { exact: true }).fill('Simandoux representa mejor las arcillas laminadas de D; el corte de Sw sigue la transición del MDT.');
    await dialog.getByRole('button', { name: 'Guardar decisión' }).click();
    await dialog.getByRole('list', { name: 'Decisiones registradas' }).waitFor();
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();
    await page.waitForTimeout(2500);

    // 3. Bitácora con la decisión anterior a revisar.
    await command(page, 'Abrir la bitácora de decisiones');
    await dialog.getByRole('combobox', { name: 'Filtrar por zona' }).selectOption({ index: 1 });
    await dialog.getByRole('group', { name: 'Conviene revisar esta decisión' }).first().waitFor();
    await shot('bitacora-revision');
    await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

    // 4. Defensa de la zona D.
    await panel.getByRole('radio', { name: /^Defensa/ }).click();
    const defense = page.getByTestId('assistant-defense');
    const scope = defense.getByRole('combobox', { name: 'Ámbito de la defensa' });
    const zoneD = (await scope.locator('option').allTextContents()).find((o) => /^Zona D \(/.test(o));
    await scope.selectOption({ label: zoneD });
    await shot('asistente-defensa-zona');

    // 5. Informe de defensa.
    await defense.getByTestId('defense-report').click();
    const exportDialog = page.getByRole('dialog').filter({ hasText: 'Preguntas de defensa por zona' });
    await exportDialog.getByRole('button', { name: 'Generar informe' }).click();
    const frame = page.frameLocator('iframe.report-preview');
    await frame.locator('h2', { hasText: 'Preparación de la defensa' }).waitFor({ timeout: 120000 });
    await frame.locator('h2', { hasText: 'Bitácora de decisiones' }).scrollIntoViewIfNeeded();
    await shot('informe-defensa');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.split('\n').slice(0, 4).join(' '));
  process.exit(1);
});
