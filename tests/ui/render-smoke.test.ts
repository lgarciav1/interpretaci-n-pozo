/**
 * Pruebas de humo de render y reglas de hooks:
 * 1. Recorre el AST TypeScript de todos los `.tsx` en `src/` para detectar hooks condicionales o detrás de un `return` temprano (evita React #310).
 * 2. Renderiza con `renderToStaticMarkup` los componentes raíz clave (sin pozo, con pozo y en Cabina de defensa).
 * 3. Verifica las reglas CSS de pulido en Inicio, `DataTable` y anclaje de Cabina.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Varios stores externos de la app omiten `getServerSnapshot` (sólo corren en el cliente).
// Para el render de humo en Node, se usa `getSnapshot` como snapshot de servidor.
vi.mock('react', async (importOriginal) => {
  const mod = await importOriginal<typeof import('react')>();
  const useSyncExternalStore = (<T,>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ) => mod.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot ?? getSnapshot)) as typeof mod.useSyncExternalStore;
  return { ...mod, default: { ...mod, useSyncExternalStore }, useSyncExternalStore };
});
// En SSR, React usa `getServerSnapshot` (= `getInitialState()` en Zustand). Para que el
// render de humo refleje el estado preparado por la prueba, el snapshot de servidor
// devuelve el estado actual del store.
vi.mock('zustand', async (importOriginal) => {
  const mod = await importOriginal<typeof import('zustand')>();
  type Api = { getState(): unknown; getInitialState(): unknown };
  const patch = <T extends Api>(api: T): T => {
    api.getInitialState = () => api.getState();
    return api;
  };
  const createStore = ((createState?: unknown) => {
    if (!createState) return (cs: never) => patch((mod.createStore as () => (f: never) => Api)()(cs));
    return patch((mod.createStore as (f: never) => Api)(createState as never));
  }) as typeof mod.createStore;
  const bind = (cs: never) => {
    const api = patch((mod.createStore as (f: never) => Api)(cs));
    const useBound = (selector?: (s: unknown) => unknown) =>
      (mod.useStore as (a: Api, s?: (s: unknown) => unknown) => unknown)(api, selector);
    return Object.assign(useBound, api);
  };
  const create = ((createState?: unknown) => {
    if (!createState) return (cs: never) => bind(cs);
    return bind(createState as never);
  }) as typeof mod.create;
  return { ...mod, create, createStore };
});
import { syntheticWell } from '../../src/app/demo/syntheticWell';
import { HomeRoot } from '../../src/app/home/HomeScreen';
import { useHome } from '../../src/app/home/store';
import { FlowBar } from '../../src/app/shell/FlowBar';
import { SidePanel } from '../../src/app/shell/SidePanel';
import { TopBar } from '../../src/app/shell/TopBar';
import { ViewerSlot } from '../../src/app/shell/ViewerSlot';
import { useProject } from '../../src/app/store/project';
import { useResults } from '../../src/app/store/results';
import { useUi } from '../../src/app/store/ui';
import { useViewer } from '../../src/app/store/viewer';
import { DefenseQuestionCard, DefenseZoneStrip } from '../../src/app/views/DefenseCockpit';
import { DefenseHud } from '../../src/app/views/DefenseHud';
import { useViewsUi } from '../../src/app/views/store';
import { emptyInterpretation } from '../../src/core/interpretation';
import { computeOnce, toEngineWell } from '../../src/core/engine/engine';
import { addWell, createProject } from '../../src/core/state/project';
import { registry } from '../../src/modules';
import { DataTable } from '../../src/ui/components/DataTable';
import { WhatItTakesPanel } from '../../src/modules/what-it-takes/WhatItTakesPanel';
import { publishZoneMargin } from '../../src/app/views/zoneMargins';

const nodeFs = 'node:fs';
const nodePath = 'node:path';
const nodeUrl = 'node:url';
const fs = (await import(/* @vite-ignore */ nodeFs)) as {
  readdirSync: (p: string, opts: { withFileTypes: true }) => Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
  readFileSync: (p: string | URL, enc: 'utf8') => string;
};
const path = (await import(/* @vite-ignore */ nodePath)) as {
  join: (...parts: string[]) => string;
  relative: (from: string, to: string) => string;
};
const url = (await import(/* @vite-ignore */ nodeUrl)) as {
  fileURLToPath: (u: URL) => string;
};

const ROOT = url.fileURLToPath(new URL('../..', import.meta.url));
const SRC_DIR = path.join(ROOT, 'src');

function collectTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTsxFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const HOOK_NAME_RE = /^use[A-Z]/;

function calledHookName(expr: ts.Expression): string | null {
  if (ts.isIdentifier(expr) && HOOK_NAME_RE.test(expr.text)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) && HOOK_NAME_RE.test(expr.name.text)) return expr.name.text;
  return null;
}

function isHookWrapper(call: ts.CallExpression): boolean {
  const txt = ts.isIdentifier(call.expression)
    ? call.expression.text
    : ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name.text
      : '';
  return txt === 'forwardRef' || txt === 'memo';
}

function getFunctionTargetName(node: ts.Node): string | null {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
  if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) return node.name.text;
  if (node.parent && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
    return node.parent.name.text;
  }
  if (node.parent && ts.isCallExpression(node.parent) && isHookWrapper(node.parent)) {
    const varDecl = node.parent.parent;
    if (varDecl && ts.isVariableDeclaration(varDecl) && ts.isIdentifier(varDecl.name)) return varDecl.name.text;
    return 'AnonymousWrapped';
  }
  return null;
}

function containsReturn(node: ts.Node): boolean {
  if (ts.isReturnStatement(node)) return true;
  if (ts.isFunctionLike(node)) return false;
  let found = false;
  ts.forEachChild(node, (child) => {
    if (!found && containsReturn(child)) found = true;
  });
  return found;
}

type ConcreteFunction = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

function isConcreteFunction(node: ts.Node): node is ConcreteFunction {
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
}

function findHookViolationsInFile(filePath: string): string[] {
  const code = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
  const violations: string[] = [];

  const checkFunction = (fn: ConcreteFunction) => {
    if (!fn.body || !ts.isBlock(fn.body)) return;
    const name = getFunctionTargetName(fn);
    if (!name || (!/^[A-Z]/.test(name) && !HOOK_NAME_RE.test(name))) return;

    let returnedEarlier = false;
    let firstReturnLine = 0;

    const visitExprOrStmt = (node: ts.Node, conditional: boolean) => {
      if (node !== fn && isConcreteFunction(node)) return;

      if (ts.isCallExpression(node)) {
        const hook = calledHookName(node.expression);
        if (hook) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          if (conditional) {
            violations.push(`${rel}:${line} [${name}] hook condicional '${hook}'`);
          } else if (returnedEarlier) {
            violations.push(`${rel}:${line} [${name}] hook '${hook}' después de return temprano en línea ${firstReturnLine}`);
          }
        }
      }

      if (ts.isIfStatement(node)) {
        visitExprOrStmt(node.expression, conditional);
        visitExprOrStmt(node.thenStatement, true);
        if (node.elseStatement) visitExprOrStmt(node.elseStatement, true);
        return;
      }
      if (ts.isConditionalExpression(node)) {
        visitExprOrStmt(node.condition, conditional);
        visitExprOrStmt(node.whenTrue, true);
        visitExprOrStmt(node.whenFalse, true);
        return;
      }
      if (ts.isBinaryExpression(node)) {
        const k = node.operatorToken.kind;
        if (k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken) {
          visitExprOrStmt(node.left, conditional);
          visitExprOrStmt(node.right, true);
          return;
        }
      }
      if (
        ts.isSwitchStatement(node) ||
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isWhileStatement(node) ||
        ts.isDoStatement(node) ||
        ts.isTryStatement(node) ||
        ts.isCatchClause(node)
      ) {
        ts.forEachChild(node, (ch) => {
          if (ts.isSwitchStatement(node) && ch === node.expression) visitExprOrStmt(ch, conditional);
          else visitExprOrStmt(ch, true);
        });
        return;
      }

      ts.forEachChild(node, (ch) => visitExprOrStmt(ch, conditional));
    };

    for (const stmt of fn.body.statements) {
      visitExprOrStmt(stmt, false);
      if (!returnedEarlier && (ts.isReturnStatement(stmt) || (ts.isIfStatement(stmt) && containsReturn(stmt)))) {
        returnedEarlier = true;
        firstReturnLine = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
      }
    }
  };

  const walk = (node: ts.Node) => {
    if (isConcreteFunction(node)) checkFunction(node);
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return violations;
}

describe('reglas de hooks y humo de render (UI)', () => {
  const prevUi = useUi.getState();
  const prevProj = useProject.getState().project;
  const prevRes = useResults.getState();
  const prevViewer = useViewer.getState();
  const prevViews = useViewsUi.getState();
  const prevHome = useHome.getState();

  afterEach(() => {
    useProject.getState().replace(prevProj);
    useUi.setState(prevUi);
    useResults.setState(prevRes);
    useViewer.setState(prevViewer);
    useViewsUi.setState(prevViews);
    useHome.setState(prevHome);
  });

  it('ningún componente .tsx llama hooks condicionales ni después de un return temprano', () => {
    const files = collectTsxFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(20);
    const allViolations = files.flatMap(findHookViolationsInFile);
    expect(allViolations).toEqual([]);
  });

  it('renderiza componentes raíz en Node (sin pozo, con pozo y en Cabina de defensa) sin lanzar errores', () => {
    useProject.getState().replace(createProject('Humo'));
    useResults.setState({ busy: false, error: null, result: null });
    useUi.setState({ presenting: false, taskSpace: 'interpret', readingMode: false });
    useHome.setState({ phase: 'open' });

    expect(renderToStaticMarkup(createElement(HomeRoot))).toContain('fiubaLog');
    expect(renderToStaticMarkup(createElement(ViewerSlot))).toContain('Cargá un pozo');
    expect(renderToStaticMarkup(createElement(TopBar))).toContain('Humo');
    expect(renderToStaticMarkup(createElement(FlowBar))).toContain('Flujo guiado');

    const { well, zones } = syntheticWell(160);
    const interp = { ...emptyInterpretation(), zones };
    const engineWell = toEngineWell(well);
    const run = computeOnce(registry, engineWell, interp);
    const proj = addWell(createProject('TP Humo'), well, zones);
    useProject.getState().replace(proj);
    useResults.setState({
      busy: false,
      error: null,
      result: {
        ...run,
        wellId: well.id,
        seq: 1,
        gen: 1,
        roundTripMs: 4.2,
        coalesced: 0,
        context: {
          wellId: well.id,
          depthLength: well.depth.values.length,
          depthFirst: well.depth.values[0]!,
          depthLast: well.depth.values.at(-1)!,
          curves: [],
          interpretation: interp,
          preparation: null,
          sources: run.sources,
          zones: [],
        },
      } as never,
    });
    // «¿Qué tendría que pasar?»: el panel con pozo (sin análisis todavía).
    const wit = renderToStaticMarkup(createElement(WhatItTakesPanel));
    expect(wit).toContain('robustness-panel');
    expect(wit).toContain('robustness-analyze');
    expect(wit).toContain('robustness-target');
    publishZoneMargin({ wellId: well.id, zoneId: zones[0]!.id, radius: 1.43, robustness: 'moderate', upperBound: false, condition: null, context: null, panelId: 'what-it-takes' });
    useViewer.setState({ visible: { top: zones[0]!.top, base: zones[1]!.base } });
    useViewsUi.setState({ defense: { viewIds: ['v1'], index: 0, name: 'Vista 1', issues: [] } as never });
    useUi.setState({ presenting: true, editingZoneId: zones[0]!.id });

    expect(renderToStaticMarkup(createElement(ViewerSlot))).toContain('defense-hud');
    expect(renderToStaticMarkup(createElement(SidePanel))).toContain('side-panel');
    const strip = renderToStaticMarkup(createElement(DefenseZoneStrip));
    expect(strip).toContain('defense-zone-strip');
    expect(strip).toContain('Margen 1,4 σ');
    expect(renderToStaticMarkup(createElement(DefenseQuestionCard))).toContain('defense-question-card');
    expect(renderToStaticMarkup(createElement(DefenseHud))).toContain('Vista 1');
    expect(
      renderToStaticMarkup(
        createElement(DataTable<{ id: string; a: number }>, {
          rows: [{ id: '1', a: 42 }],
          rowKey: (r) => r.id,
          columns: [
            { key: 'id', header: 'Zona' },
            { key: 'a', header: 'Neto', align: 'num' },
          ],
        }),
      ),
    ).toContain('ui-table-wrap');
  });

  it('mantiene las reglas CSS de simetría en Inicio, anclaje derecho en Cabina e indicación de scroll en DataTable', () => {
    const homeCss = fs.readFileSync(path.join(SRC_DIR, 'app/home/home.css'), 'utf8');
    const viewerCss = fs.readFileSync(path.join(SRC_DIR, 'viewer/viewer.css'), 'utf8');
    const tableCss = fs.readFileSync(path.join(SRC_DIR, 'ui/components/table.css'), 'utf8');

    expect(homeCss).toContain('.home__secondary > .ui-btn:last-child:nth-child(odd)');
    expect(viewerCss).toMatch(/\.wv-stage-overlay\s*\{[^}]*justify-content:\s*flex-end/);
    expect(tableCss).toContain('.ui-table-wrap[data-overflow-right]');
    expect(tableCss).toContain('.ui-table-wrap[data-overflow-left]');
  });
});
