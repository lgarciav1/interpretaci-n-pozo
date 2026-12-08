/*
 * Enlaces internos del manual dentro de la app: cada "#id" visible debe desplazar hasta su sección
 * sin que el marco del manual navegue a la app (iframe srcdoc).
 *
 * Uso: `npm run build && node scripts/qa/manual-enlaces.cjs`.
 */
const { chromium } = require('playwright');
const path = require('path');
const { pathToFileURL } = require('url');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(pathToFileURL(path.resolve('dist/index.html')).href);
  await page.getByTestId('home-manual').click();
  const frame = page.frameLocator('[data-testid=manual-iframe]');
  await frame.locator('a[href="#mdt"]').first().waitFor();
  const f = page.frames().find((x) => x !== page.mainFrame());
  const links = await f.$$eval('a[href^="#"]', (as) => as.map((a) => a.getAttribute('href')));
  let ok = 0, bad = [];
  for (const href of links) {
    await f.evaluate(() => window.scrollTo(0, 0));
    const l = frame.locator(`a[href="${href}"]`).first();
    if (!(await l.isVisible())) { bad.push(href + ' (no visible)'); continue; }
    await l.click();
    await page.waitForTimeout(2500);
    const url = f.url();
    const r = await f.evaluate((id) => { const el = document.getElementById(id); return el ? Math.round(el.getBoundingClientRect().top) : null; }, href.slice(1));
    const stillManual = await f.evaluate(() => !!document.querySelector('a[href="#mdt"]'));
    if (stillManual && r !== null && Math.abs(r) < 150) ok++; else bad.push(`${href} url=${url} top=${r} manual=${stillManual}`);
  }
  const fails = bad.filter((b) => !b.endsWith('(no visible)'));
  console.log('enlaces', links.length, 'ok', ok, 'fallas', JSON.stringify(bad, null, 1));
  await browser.close();
  if (fails.length || ok === 0) process.exit(1);
})();
