/*
 * Zoom de los crossplots (docs/decisiones/0105) sobre el HTML construido, abierto por file:// sin red: carga el TP,
 * abre el crossplot densidad–neutrón y prueba la rueda (los dos ejes, solo X con Mayús), el recuadro (botón y
 * Ctrl + arrastre), el paneo (botón del medio y Espacio + arrastre), + / −, «Ver todo», doble clic y Esc, que el
 * cutoff se siga arrastrando con zoom (y más fino), que la selección por rectángulo siga andando, el zoom en X del
 * histograma y el tiempo por cuadro con la rueda. Toma capturas en claro y oscuro.
 *
 * Uso: `npm run build && node scripts/qa/zoom-crossplot.cjs [carpeta]` (por defecto docs/capturas/zoom-crossplot).
 * QA_PLAYWRIGHT = ruta de playwright si no está en node_modules. Sale con 1 si falla un control o hay errores de página.
 */
const { chromium } = require(process.env.QA_PLAYWRIGHT || 'playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(process.argv[2] || 'docs/capturas/zoom-crossplot');
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${name}${extra ? ' · ' + extra : ''}`);
  if (!ok) fails++;
};
const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.').replace('−', '-'));
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, colorScheme: 'light', offline: true });
  const page = await ctx.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) external.push(r.url());
  });
  const command = async (name) => {
    await page.keyboard.press('Control+k');
    await page.locator('.ui-cmd input[role=combobox]').fill(name);
    await page.locator('.ui-cmd').getByRole('option').filter({ hasText: name }).first().click();
  };
  await page.goto('file://' + path.resolve('dist/index.html') + '?inicio=no');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Cargar pozo' }).first().click();
  await page.getByRole('button', { name: /Cargar datos del TP/ }).click();
  await page.getByRole('button', { name: 'Siguiente: control de calidad' }).click();
  await page.getByRole('button', { name: 'Cargar', exact: true }).click();
  await page.getByText('Pozo cargado.').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);

  await command('Abrir la pestaña Crossplot');
  await page.getByRole('button', { name: 'Agrandar el panel' }).click();
  const panel = page.getByTestId('crossplot-panel');
  const tplButton = panel.getByRole('button', { name: /Elegir plantilla|Plantilla/ }).first();
  await tplButton.scrollIntoViewIfNeeded();
  await tplButton.click();
  // El menú puede abrirse más abajo que la ventana: se elige con el teclado.
  await page.getByRole('menuitem', { name: /Densidad–neutrón/ }).first().press('Enter');
  await page.waitForTimeout(400);
  for (const b of await page.getByRole('button', { name: /^Cerrar aviso/ }).all()) await b.click().catch(() => {});

  const plot = page.getByTestId('crossplot-plot');
  const canvas = plot.locator('canvas.xy-plot__top');
  await canvas.waitFor();
  const input = (axis, limit) => panel.getByRole('textbox', { name: `${limit} del eje ${axis}` });
  const limits = async (axis) => Promise.all(['Mínimo', 'Máximo'].map(async (l) => num(await input(axis, l).inputValue())));
  const status = async (axis) => (await page.getByTestId(`axis-range-status-${axis.toLowerCase()}`).innerText()).replace(/\s+/g, ' ');
  const settle = () => page.waitForTimeout(120);
  /** Área de dibujo en coordenadas de la página (mismos márgenes que `plotRectFor`). */
  const area = async () => {
    const b = await canvas.boundingBox();
    const ui = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1);
    const s = (n) => (ui === 1 ? n : Math.round(n * ui));
    const left = s(56), bottom = s(40), top = s(10), right = s(14);
    return { x: b.x + left, y: b.y + top, w: b.width - left - right, h: b.height - top - bottom };
  };
  const at = (r, fx, fy) => ({ x: r.x + fx * r.w, y: r.y + fy * r.h });
  const fullX = await limits('X');
  const fullY = await limits('Y');
  check('plantilla densidad–neutrón con rango de la carta', near(fullX[0], -0.05, 1e-9) && near(fullX[1], 0.45, 1e-9) && near(fullY[0], 1.9, 1e-9) && near(fullY[1], 2.9, 1e-9), `X ${fullX} · Y ${fullY}`);
  check('sin zoom no hay «Ver todo»', (await page.getByTestId('xy-zoom-reset').count()) === 0);

  // Sin zoom, la rueda hacia abajo (alejar) no cambia nada: no se bloquea el desplazamiento del panel.
  const wheelBlocked = async (deltaY) => {
    const rr = await area();
    return page.evaluate(({ x, y, deltaY }) => {
      const el = document.querySelector('[data-testid=crossplot-plot] canvas.xy-plot__top');
      const ev = new WheelEvent('wheel', { deltaY, clientX: x, clientY: y, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    }, { x: rr.x + rr.w / 2, y: rr.y + rr.h / 2, deltaY });
  };
  check('sin zoom, alejar con la rueda deja desplazar el panel', (await wheelBlocked(100)) === false);
  await page.waitForTimeout(100);
  check('sin zoom, alejar con la rueda no cambia la vista', JSON.stringify(await limits('X')) === JSON.stringify(fullX));

  // ── rueda: dos ejes, centrada en el cursor ──────────────────────────────────────────────────────────────────
  let r = await area();
  const c = at(r, 0.4, 0.35);
  const xBefore = fullX[0] + 0.4 * (fullX[1] - fullX[0]);
  // Y invertido (densidad crece hacia abajo): fracción desde arriba = desde el mínimo.
  const yBefore = fullY[0] + 0.35 * (fullY[1] - fullY[0]);
  await page.mouse.move(c.x, c.y);
  for (let k = 0; k < 3; k++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(40);
  }
  await settle();
  let zx = await limits('X');
  let zy = await limits('Y');
  const spanRatio = (fullX[1] - fullX[0]) / (zx[1] - zx[0]);
  const xAfter = zx[0] + 0.4 * (zx[1] - zx[0]);
  const yAfter = zy[0] + 0.35 * (zy[1] - zy[0]);
  check('rueda acerca en X e Y', spanRatio > 1.5 && (fullY[1] - fullY[0]) / (zy[1] - zy[0]) > 1.5, `×${spanRatio.toFixed(2)} · X ${zx} · Y ${zy}`);
  check('zoom centrado en el cursor', near(xAfter, xBefore, 0.003) && near(yAfter, yBefore, 0.006), `x ${xBefore.toFixed(4)} → ${xAfter.toFixed(4)} · y ${yBefore.toFixed(4)} → ${yAfter.toFixed(4)}`);
  check('el editor muestra «Zoom»', /Zoom/.test(await status('X')) && /Zoom/.test(await status('Y')), `${await status('X')} | ${await status('Y')}`);
  check('aparece «Ver todo»', await page.getByTestId('xy-zoom-reset').isVisible());

  // Mayús + rueda: solo X.
  const yHold = await limits('Y');
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Shift');
  await settle();
  const sx = await limits('X');
  check('Mayús + rueda cambia solo X', sx[1] - sx[0] < zx[1] - zx[0] - 1e-6 && JSON.stringify(await limits('Y')) === JSON.stringify(yHold), `X ${sx} · Y ${await limits('Y')}`);

  // ── tiempo por cuadro con la rueda (60 eventos, uno por cuadro) ───────────────────────────────────────────
  const perf = await page.evaluate(async ({ x, y }) => {
    const el = document.querySelector('[data-testid=crossplot-plot] canvas.xy-plot__top');
    const times = [];
    let last = performance.now();
    for (let k = 0; k < 60; k++) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: k < 30 ? 40 : -40, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      await new Promise((res) => requestAnimationFrame(() => res()));
      const now = performance.now();
      times.push(now - last);
      last = now;
    }
    times.sort((a, b) => a - b);
    return { median: times[30], p90: times[54], max: times[59] };
  }, c);
  check('rueda a ritmo de cuadro', perf.median < 20, `mediana ${perf.median.toFixed(1)} ms · p90 ${perf.p90.toFixed(1)} ms · máx ${perf.max.toFixed(1)} ms`);

  // ── «Ver todo» ───────────────────────────────────────────────────────────────────────────────────────────
  await page.getByTestId('xy-zoom-reset').click();
  await settle();
  check('«Ver todo» vuelve al rango de la carta', JSON.stringify(await limits('X')) === JSON.stringify(fullX) && JSON.stringify(await limits('Y')) === JSON.stringify(fullY), `${await status('X')}`);
  check('sin zoom, «Ver todo» se va', (await page.getByTestId('xy-zoom-reset').count()) === 0);

  // ── recuadro: botón y Ctrl + arrastre ───────────────────────────────────────────────────────────────────────
  r = await area();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2);
  await page.getByTestId('xy-zoom-box').click();
  const a0 = at(r, 0.2, 0.3);
  const a1 = at(r, 0.6, 0.7);
  await page.mouse.move(a0.x, a0.y);
  await page.mouse.down();
  await page.mouse.move(a1.x, a1.y, { steps: 6 });
  await page.mouse.up();
  await settle();
  zx = await limits('X');
  zy = await limits('Y');
  const ex = [fullX[0] + 0.2 * 0.5, fullX[0] + 0.6 * 0.5];
  const ey = [fullY[0] + 0.3 * 1, fullY[0] + 0.7 * 1];
  check('recuadro (botón) lleva la vista al recuadro', near(zx[0], ex[0], 0.004) && near(zx[1], ex[1], 0.004) && near(zy[0], ey[0], 0.008) && near(zy[1], ey[1], 0.008), `X ${zx} (≈${ex.map((v) => v.toFixed(3))}) · Y ${zy} (≈${ey.map((v) => v.toFixed(3))})`);
  check('el recuadro es de un solo uso', (await page.getByTestId('xy-zoom-box').getAttribute('aria-pressed')) === 'false');
  const sel0 = await page.getByTestId('crossplot-selected').count();
  check('el recuadro de zoom no selecciona puntos', sel0 === 0);
  // Ctrl + arrastre, dentro de la vista con zoom.
  r = await area();
  const b0 = at(r, 0.25, 0.25);
  const b1 = at(r, 0.75, 0.75);
  await page.keyboard.down('Control');
  await page.mouse.move(b0.x, b0.y);
  await page.mouse.down();
  await page.mouse.move(b1.x, b1.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await settle();
  const cx2 = await limits('X');
  check('Ctrl + arrastre acerca otra vez', near(cx2[1] - cx2[0], (zx[1] - zx[0]) / 2, 0.003), `X ${cx2}`);

  // ── paneo: botón del medio y Espacio + arrastre ────────────────────────────────────────────────────────────
  r = await area();
  let before = await limits('X');
  let beforeY = await limits('Y');
  const p0 = at(r, 0.5, 0.5);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(p0.x - r.w * 0.2, p0.y, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await settle();
  let after = await limits('X');
  const shift = after[0] - before[0];
  check('botón del medio panea en X (mismo ancho)', near(shift, 0.2 * (before[1] - before[0]), 0.002) && near(after[1] - after[0], before[1] - before[0], 1e-3), `${before} → ${after}`);
  check('paneo horizontal no mueve Y', JSON.stringify(await limits('Y')) === JSON.stringify(beforeY));
  before = after;
  beforeY = await limits('Y');
  await page.mouse.move(p0.x, p0.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(p0.x, p0.y - r.h * 0.1, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await settle();
  const afterY = await limits('Y');
  // Y invertido: arrastrar hacia arriba trae densidades mayores (la ventana baja en valor... sube en datos).
  check('Espacio + arrastre panea en Y', !near(afterY[0], beforeY[0], 1e-4) && near(afterY[1] - afterY[0], beforeY[1] - beforeY[0], 2e-3) && JSON.stringify(await limits('X')) === JSON.stringify(before), `Y ${beforeY} → ${afterY}`);
  check('Espacio + arrastre no selecciona', (await page.getByTestId('crossplot-selected').count()) === 0);

  // ── teclado: + / − y 0 ─────────────────────────────────────────────────────────────────────────────────────
  await canvas.focus();
  const k0 = await limits('X');
  await page.keyboard.press('-');
  await settle();
  const k1 = await limits('X');
  await page.keyboard.press('+');
  await settle();
  const k2 = await limits('X');
  check('− aleja y + acerca', k1[1] - k1[0] > k0[1] - k0[0] && near(k2[1] - k2[0], k0[1] - k0[0], 0.002), `${k0} → ${k1} → ${k2}`);
  await page.keyboard.press('0');
  await settle();
  check('0 vuelve a la vista completa', JSON.stringify(await limits('X')) === JSON.stringify(fullX));

  // Barra de zoom: después de un botón, el foco vuelve al gráfico (+ sigue andando y Esc restablece la vista).
  r = await area();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2);
  await plot.getByRole('button', { name: 'Acercar' }).click();
  await settle();
  const b1x = await limits('X');
  check('el foco vuelve al gráfico tras la barra', await page.evaluate(() => document.activeElement?.classList.contains('xy-plot__top')));
  await page.keyboard.press('+');
  await settle();
  const b2x = await limits('X');
  check('+ anda después de usar la barra', b2x[1] - b2x[0] < b1x[1] - b1x[0] - 1e-6, `${b1x} → ${b2x}`);
  await page.keyboard.press('Escape');
  await settle();
  check('Esc después de la barra restablece la vista', JSON.stringify(await limits('X')) === JSON.stringify(fullX) && (await plot.isVisible()));

  // ── cutoff arrastrable con zoom ────────────────────────────────────────────────────────────────────────────
  await panel.locator('button[title="Agregar un cutoff en X"]').click();
  const grip = plot.locator('.xy-plot__grip.is-x').first();
  await grip.waitFor();
  const v0 = Number(await grip.getAttribute('aria-valuenow'));
  // Zoom con la rueda justo sobre el cutoff (queda en el mismo lugar).
  r = await area();
  let gb = await grip.boundingBox();
  await page.mouse.move(gb.x + gb.width / 2, r.y + r.h * 0.5);
  for (let k = 0; k < 4; k++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(30);
  }
  await settle();
  const vz = await limits('X');
  const zoomRatio = (fullX[1] - fullX[0]) / (vz[1] - vz[0]);
  gb = await grip.boundingBox();
  check('el cutoff sigue a la vista con zoom', !!gb && gb.x > r.x && gb.x < r.x + r.w, `×${zoomRatio.toFixed(2)}`);
  const pxMove = 60;
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(gb.x + gb.width / 2 + pxMove, gb.y + gb.height / 2, { steps: 6 });
  await page.mouse.up();
  await settle();
  const v1 = Number(await grip.getAttribute('aria-valuenow'));
  const expected = (pxMove / r.w) * (vz[1] - vz[0]);
  check('arrastrar el cutoff con zoom lo mueve (en la escala de la vista)', near(v1 - v0, expected, expected * 0.25), `${v0} → ${v1} (esperado +${expected.toFixed(4)})`);
  check('arrastrar el cutoff no cambia la vista', JSON.stringify(await limits('X')) === JSON.stringify(vz));
  // Teclado sobre la manija con zoom: paso más fino que sin zoom (1 % de la vista).
  await grip.focus();
  await page.keyboard.press('ArrowRight');
  await settle();
  const v2 = Number(await grip.getAttribute('aria-valuenow'));
  check('flecha sobre el cutoff con zoom: paso de la vista', v2 > v1 && v2 - v1 < 0.01 * (fullX[1] - fullX[0]), `${v1} → ${v2}`);

  // Selección por rectángulo con zoom (arrastre normal).
  r = await area();
  const s0 = at(r, 0.05, 0.55);
  const s1 = at(r, 0.35, 0.95);
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  await page.mouse.move(s1.x, s1.y, { steps: 6 });
  await page.mouse.up();
  await settle();
  const selected = (await page.getByTestId('crossplot-selected').count()) ? await page.getByTestId('crossplot-selected').innerText() : '';
  check('la selección por rectángulo sigue andando con zoom', /\d/.test(selected) && JSON.stringify(await limits('X')) === JSON.stringify(vz), selected.replace(/\s+/g, ' '));

  // La manija de la matriz (NPHI ≈ 0) queda fuera de esta vista: no se muestra pegada al borde.
  const mx = await limits('X');
  if (mx[0] > 0.01) check('manija fuera de la vista: oculta', (await plot.getByTestId('xy-handle-matrix').count()) === 0, `X ${mx}`);

  // Capturas con zoom: barra visible, editor con «Zoom».
  await page.mouse.move(r.x + r.w * 0.5, r.y + r.h * 0.5);
  await page.waitForTimeout(250);
  await panel.screenshot({ path: path.join(OUT, 'crossplot-zoom-claro.png') });

  // Esc con zoom: primero limpia la selección? No: la escalera es arrastre → foco → zoom → selección.
  await canvas.focus();
  await page.keyboard.press('Escape');
  await settle();
  check('Esc vuelve a la vista completa', JSON.stringify(await limits('X')) === JSON.stringify(fullX));
  check('Esc con zoom no limpia la selección', (await page.getByTestId('crossplot-selected').count()) === 1);
  check('Esc con zoom no saca el gráfico del panel', await plot.isVisible());

  // Doble clic en un lugar vacío (arriba a la izquierda: densidad baja y neutrón negativo, sin puntos).
  r = await area();
  const e0 = at(r, 0.04, 0.05);
  await page.mouse.move(e0.x, e0.y);
  await page.mouse.wheel(0, -200);
  await settle();
  check('zoom antes del doble clic', /Zoom/.test(await status('X')));
  await page.mouse.dblclick(e0.x + 2, e0.y + 2);
  await settle();
  check('doble clic en vacío = ver todo', JSON.stringify(await limits('X')) === JSON.stringify(fullX) && JSON.stringify(await limits('Y')) === JSON.stringify(fullY));

  // «Fijar»: la vista pasa a ser el rango escrito.
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -200);
  await settle();
  const fz = await limits('X');
  await panel.getByRole('button', { name: 'Fijar el rango del zoom en X' }).click();
  await settle();
  check('«Fijar» guarda la vista como límites escritos', /Fijo/.test(await status('X')) && JSON.stringify(await limits('X')) === JSON.stringify(fz), `${await status('X')} · ${await limits('X')}`);
  await page.keyboard.press('Control+z');
  await settle();
  check('Ctrl+Z deshace «Fijar»', JSON.stringify(await limits('X')) === JSON.stringify(fullX), `${await limits('X')}`);

  // Tema oscuro con zoom.
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -250);
  await settle();
  await command('Usar el tema oscuro');
  await page.waitForTimeout(400);
  for (const b of await page.getByRole('button', { name: /^Cerrar aviso/ }).all()) await b.click().catch(() => {});
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(250);
  await panel.screenshot({ path: path.join(OUT, 'crossplot-zoom-oscuro.png') });
  // Recuadro en curso (captura del gesto).
  r = await area();
  await page.keyboard.down('Control');
  const q0 = at(r, 0.3, 0.3);
  const q1 = at(r, 0.7, 0.65);
  await page.mouse.move(q0.x, q0.y);
  await page.mouse.down();
  await page.mouse.move(q1.x, q1.y, { steps: 5 });
  await page.waitForTimeout(150);
  await plot.screenshot({ path: path.join(OUT, 'recuadro-oscuro.png') });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await command('Usar el tema claro');
  await page.waitForTimeout(400);

  // ── recta de agua del Rt–Rxo (manija 2D, ejes log) con zoom: se arrastra sin saltos ─────────────────────────
  const pickTemplate = async (name) => {
    const b = panel.getByRole('button', { name: /Elegir plantilla|Plantilla|Densidad–neutrón|Pickett|Rt–Rxo|Movilidad/ }).first();
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await page.getByRole('menuitem', { name }).first().press('Enter');
    await page.waitForTimeout(400);
  };
  await pickTemplate(/Movilidad Rt–Rxo/);
  const water = plot.getByTestId('xy-handle-rt-rxo-water');
  if (await water.count()) {
    await page.waitForTimeout(200);
    let hb = await water.boundingBox();
    r = await area();
    const wx = Math.min(r.x + r.w - 20, Math.max(r.x + 20, hb.x + hb.width / 2));
    const wy = Math.min(r.y + r.h - 20, Math.max(r.y + 20, hb.y + hb.height / 2));
    await page.mouse.move(wx, wy);
    await page.mouse.wheel(0, -300);
    await settle();
    check('Rt–Rxo (log–log): zoom con la rueda', /Zoom/.test(await status('X')) && /Zoom/.test(await status('Y')), `X ${await limits('X')} · Y ${await limits('Y')}`);
    hb = await water.boundingBox();
    const h0 = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
    await page.mouse.move(h0.x, h0.y);
    await page.mouse.down();
    await page.mouse.move(h0.x + 8, h0.y - 12, { steps: 4 });
    await page.mouse.move(h0.x + 16, h0.y - 24, { steps: 4 });
    await page.mouse.up();
    await settle();
    const hb2 = await water.boundingBox();
    const h1 = { x: hb2.x + hb2.width / 2, y: hb2.y + hb2.height / 2 };
    const d = Math.hypot(h1.x - h0.x, h1.y - h0.y);
    check('la recta de agua se arrastra con zoom sin saltar', d > 4 && d < 45, `${h0.x.toFixed(0)},${h0.y.toFixed(0)} → ${h1.x.toFixed(0)},${h1.y.toFixed(0)} (${d.toFixed(1)} px)`);
    await page.mouse.move(h1.x, h1.y + 30);
    await page.waitForTimeout(200);
    await plot.screenshot({ path: path.join(OUT, 'rt-rxo-zoom-claro.png') });
    await page.keyboard.press('Control+z');
    await settle();
  } else check('Rt–Rxo: manija de la recta de agua', false, 'no aparece');
  // Pickett (log–log, plantilla con rectas de Sw): zoom por recuadro.
  await pickTemplate(/^Pickett/);
  r = await area();
  await page.keyboard.down('Control');
  await page.mouse.move(r.x + r.w * 0.2, r.y + r.h * 0.2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w * 0.7, r.y + r.h * 0.75, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await settle();
  check('Pickett: recuadro en log–log', /Zoom/.test(await status('X')) && /Zoom/.test(await status('Y')), `X ${await limits('X')} · Y ${await limits('Y')}`);
  await page.mouse.move(r.x + r.w * 0.5, r.y + r.h * 0.5);
  await page.waitForTimeout(200);
  await plot.screenshot({ path: path.join(OUT, 'pickett-zoom-claro.png') });

  // ── histograma: zoom en X ──────────────────────────────────────────────────────────────────────────────────
  await command('Abrir la pestaña Histograma');
  const hplot = page.getByTestId('histogram-plot');
  await hplot.waitFor({ timeout: 10000 });
  const hc = hplot.locator('canvas.xy-plot__top');
  const hb = await hc.boundingBox();
  await page.mouse.move(hb.x + hb.width * 0.5, hb.y + hb.height * 0.4);
  await page.mouse.wheel(0, -300);
  await settle();
  check('histograma: rueda hace zoom en X («Ver todo» visible)', await hplot.getByTestId('xy-zoom-reset').isVisible());
  await page.waitForTimeout(200);
  await page.getByTestId('histogram-panel').screenshot({ path: path.join(OUT, 'histograma-zoom-claro.png') }).catch(async () => hplot.screenshot({ path: path.join(OUT, 'histograma-zoom-claro.png') }));
  await hplot.getByTestId('xy-zoom-reset').click();
  await settle();
  check('histograma: «Ver todo»', (await hplot.getByTestId('xy-zoom-reset').count()) === 0);

  check('sin errores de página', errors.length === 0, errors.join(' | '));
  check('sin pedidos a la red', external.length === 0, external.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} controles fallaron` : 'OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
