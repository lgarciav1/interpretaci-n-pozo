/**
 * Smoke test headless real sobre `dist/index.html` usando Chrome/Edge CDP nativo de Node (sin Playwright externo).
 * Verifica: 0 errores de consola/React al cargar y entrar al pozo, geometría de Cabina de defensa, indicador de
 * scroll horizontal en tablas anchas, barra superior sin desborde en 1920×1080 y 1366×768 y panel de Analizar.
 *
 * Uso: `npm run build && npm run qa:ui`
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_HTML = path.join(ROOT, 'dist', 'index.html');

function findBrowser() {
  const envPath = process.env.CHROME_PATH;
  const candidates = [
    ...(envPath ? [envPath] : []),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function startStaticServer(htmlBuffer) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url && req.url !== '/' && !req.url.startsWith('/?')) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlBuffer);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function launchChrome(browserPath, userDataDir) {
  return new Promise((resolve, reject) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1920,1080',
      'about:blank',
    ];
    const child = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timeout esperando DevTools endpoint. Stderr:\n${stderr}`));
    }, 15000);

    const onData = (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ child, port: Number(match[2]) });
      }
    };
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`El navegador salió antes de iniciar DevTools (código ${code}). Stderr:\n${stderr}`));
    });
  });
}

async function openCdpPage(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await res.json();
  const page = targets.find((t) => t.type === 'page') ?? targets[0];
  if (!page?.webSocketDebuggerUrl) throw new Error('No se encontró target de página en CDP.');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (e) => reject(e.error ?? new Error('Error conectando WebSocket CDP')), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (typeof msg.id === 'number') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else p.resolve(msg.result);
    } else if (msg.method) {
      const fns = listeners.get(msg.method);
      if (fns) for (const fn of fns) fn(msg.params);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };

  return { ws, send, on };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(send, expr, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await send('Runtime.evaluate', { expression: `Boolean(${expr})`, returnByValue: true });
    if (r.result?.value) return true;
    await sleep(100);
  }
  const diag = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      testids: [...new Set([...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')))].slice(0, 60),
      dialogs: [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].map(d => (d.getAttribute('aria-label') || d.textContent || '').slice(0, 120)),
      text: document.body.innerText.slice(0, 400),
    })`,
    returnByValue: true,
  }).catch(() => null);
  throw new Error(`Timeout esperando condición: ${expr}\nEstado de la página: ${diag?.result?.value ?? 'sin datos'}`);
}

async function evalJson(send, expr) {
  const r = await send('Runtime.evaluate', { expression: `JSON.stringify(${expr})`, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'Error evaluando expresión en página');
  return r.result?.value ? JSON.parse(r.result.value) : null;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  if (!fs.existsSync(DIST_HTML)) {
    console.error(`No existe ${DIST_HTML}. Corré primero: npm run build`);
    process.exit(1);
  }
  const browserPath = findBrowser();
  if (!browserPath) {
    console.error('No se encontró Chrome/Edge en la máquina (definí CHROME_PATH si está en otra ruta).');
    process.exit(1);
  }

  const html = fs.readFileSync(DIST_HTML);
  const { server, url } = await startStaticServer(html);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiubalog-qa-ui-'));
  let child = null;
  let ws = null;

  try {
    const launched = await launchChrome(browserPath, userDataDir);
    child = launched.child;
    const cdp = await openCdpPage(launched.port);
    ws = cdp.ws;
    const { send, on } = cdp;

    const errors = [];
    on('Runtime.exceptionThrown', (p) => {
      const desc = p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'Excepción sin detalle';
      errors.push(`pageerror: ${desc}`);
    });
    on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (!text.includes('ResizeObserver loop')) errors.push(`console.error: ${text}`);
      }
    });
    on('Log.entryAdded', (p) => {
      if (p.entry?.level === 'error' && !String(p.entry.text).includes('ResizeObserver loop')) {
        errors.push(`log.error: ${p.entry.text}`);
      }
    });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });

    await waitFor(send, `document.querySelector('[data-testid="home"]')`);
    await sleep(300);
    check('1920×1080 Inicio montado sin errores', errors.length === 0, errors[0] ?? '0 errores');

    const homeSec = await evalJson(send, `(() => {
      const sec = document.querySelector('.home__secondary');
      const btns = [...(sec?.querySelectorAll('button') ?? [])];
      return { cols: sec ? getComputedStyle(sec).gridTemplateColumns.split(' ').length : 0, count: btns.length };
    })()`);
    check('Inicio acciones secundarias en grilla de 2 columnas', homeSec.cols === 2, `cols=${homeSec.cols}, btns=${homeSec.count}`);

    // Entrar al pozo vía Modo defensa
    await send('Runtime.evaluate', { expression: `document.querySelector('[data-testid="home-defense"]')?.click()` });
    // «Modo defensa» del Inicio carga el pozo del TP; la presentación se inicia desde la barra.
    await waitFor(send, `document.querySelector('[data-testid="defense-toggle"]') && !document.querySelector('[data-testid="home"]')`, 25000);
    await sleep(300);
    await send('Runtime.evaluate', { expression: `document.querySelector('[data-testid="defense-toggle"]')?.click()` });
    await waitFor(send, `document.querySelector('[data-testid="defense-hud"]') && document.querySelector('[data-testid="defense-question-card"]') && !document.querySelector('[data-testid="defense-kpis-computing"]')`, 25000);
    await sleep(400);
    check('Entrada a Cabina de defensa sin React #310 ni errores', errors.length === 0, errors[0] ?? '0 errores');

    const cockpitGeom = await evalJson(send, `(() => {
      const q = document.querySelector('[data-testid="defense-question-card"]').getBoundingClientRect();
      const heads = [...document.querySelectorAll('.wv-head')];
      const headBottom = Math.max(...heads.map(h => h.getBoundingClientRect().bottom));
      const mini = document.querySelector('.wv-mini')?.getBoundingClientRect();
      return { qTop: q.top, qRight: q.right, headBottom, miniLeft: mini?.left ?? null };
    })()`);
    check(
      'Cabina DefenseQuestionCard debajo de encabezados',
      cockpitGeom.qTop >= cockpitGeom.headBottom - 1,
      `qTop=${cockpitGeom.qTop.toFixed(1)}, headBottom=${cockpitGeom.headBottom.toFixed(1)}`,
    );
    check(
      'Cabina DefenseQuestionCard a la izquierda y junto al minimapa',
      cockpitGeom.miniLeft !== null && cockpitGeom.qRight <= cockpitGeom.miniLeft + 1 && cockpitGeom.miniLeft - cockpitGeom.qRight <= 48,
      `gap=${cockpitGeom.miniLeft !== null ? (cockpitGeom.miniLeft - cockpitGeom.qRight).toFixed(1) : 'sin minimapa'} px`,
    );

    const overflowTable = await evalJson(send, `(() => {
      const wraps = [...document.querySelectorAll('.side-panels .ui-table-wrap')];
      return wraps.map(w => ({ sw: w.scrollWidth, cw: w.clientWidth, rightAttr: w.hasAttribute('data-overflow-right') }));
    })()`);
    const hasWideTable = overflowTable.some((w) => w.sw > w.cw + 2);
    const wideFlagOk = overflowTable.some((w) => w.sw > w.cw + 2 && w.rightAttr);
    check('Tablas anchas marcan data-overflow-right', !hasWideTable || wideFlagOk, JSON.stringify(overflowTable));

    // Salir con Esc
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await waitFor(send, `!document.querySelector('[data-testid="defense-hud"]')`);
    check('Esc sale de Cabina de defensa limpiamente', true);

    // Espacios de tarea + Biblioteca en 1920×1080
    const clickSpace = async (name) => {
      await send('Runtime.evaluate', {
        expression: `[...document.querySelectorAll('[data-testid="task-space-switcher"] button')].find(b => b.textContent.includes('${name}'))?.click()`,
      });
      await sleep(200);
    };

    await clickSpace('Interpretar');
    const prefs1920 = await evalJson(send, `document.querySelector('[data-testid="prefs-open"]')?.getBoundingClientRect().right`);
    check('Topbar 1920×1080 sin desborde horizontal', typeof prefs1920 === 'number' && prefs1920 <= 1920, `prefsRight=${prefs1920?.toFixed(1)} px`);

    await send('Runtime.evaluate', { expression: `document.querySelector('[data-testid="side-more"]')?.click()` });
    await waitFor(send, `document.querySelector('[data-testid="tool-library"]')`);
    check('Biblioteca de herramientas visible', true);

    await clickSpace('Analizar');
    await waitFor(send, `document.querySelector('.side-panels .plot-host')`);
    check('Analizar muestra gráfico centrado', true);

    await clickSpace('Defender');
    await waitFor(send, `document.querySelector('[data-testid="defend-strip"]')`);
    check('Defender muestra accesos de defensa', true);

    // Notebook 1366×768
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await clickSpace('Interpretar');
    const prefs1366 = await evalJson(send, `document.querySelector('[data-testid="prefs-open"]')?.getBoundingClientRect().right`);
    check('Topbar 1366×768 cabe sin recorte', typeof prefs1366 === 'number' && prefs1366 <= 1366, `prefsRight=${prefs1366?.toFixed(1)} px`);

    await clickSpace('Analizar');
    await sleep(250);
    const plot1366 = await evalJson(send, `document.querySelector('.side-panels')?.getBoundingClientRect().width`);
    check('Analizar 1366×768 ancho útil para gráfico', typeof plot1366 === 'number' && plot1366 >= 700, `panelW=${plot1366?.toFixed(1)} px`);

    check('Cero errores de consola o excepciones durante todo el recorrido', errors.length === 0, errors.join(' | ') || '0 errores');
  } finally {
    try { ws?.close(); } catch {}
    try { child?.kill('SIGKILL'); } catch {}
    try { server.close(); } catch {}
    await sleep(200);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nResumen qa:ui: ${results.length - failed}/${results.length} pasaron.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Fallo fatal en qa:ui:', err);
  process.exit(1);
});
