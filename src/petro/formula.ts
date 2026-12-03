type Sample = (reference: string) => number | undefined;
type Expression = (sample: Sample) => number;

export const FORMULA_LENGTH = 512;

export const RESERVED_FORMULA_IDENTIFIERS = new Set([
  'IF',
  'AND',
  'OR',
  'NOT',
  'NULL',
  'NAN',
  'LOG',
  'EXP',
  'MIN',
  'MAX',
  'ABS',
  'ISNULL',
]);

const functions = new Map<string, { arity: number; apply: (...values: number[]) => number }>([
  ['LOG', { arity: 1, apply: Math.log }],
  ['EXP', { arity: 1, apply: Math.exp }],
  ['ABS', { arity: 1, apply: Math.abs }],
  ['MIN', { arity: 2, apply: Math.min }],
  ['MAX', { arity: 2, apply: Math.max }],
]);

const operators = new Map<string, (a: number, b: number) => number>([
  ['+', (a, b) => a + b], ['-', (a, b) => a - b],
  ['*', (a, b) => a * b], ['/', (a, b) => a / b],
]);

const comparators = new Map<string, (a: number, b: number) => boolean>([
  ['<', (a, b) => a < b],
  ['<=', (a, b) => a <= b],
  ['>', (a, b) => a > b],
  ['>=', (a, b) => a >= b],
  ['=', (a, b) => a === b],
  ['==', (a, b) => a === b],
  ['!=', (a, b) => a !== b],
  ['<>', (a, b) => a !== b],
]);

const finite = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : NaN;

export function parseFormula(text: string): { references: readonly string[]; evaluate: Expression } {
  if (text.length > FORMULA_LENGTH) throw new Error(`La fórmula admite hasta ${FORMULA_LENGTH} caracteres.`);
  let offset = 0;
  const references = new Set<string>();
  const token = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|@?[A-Za-z_][A-Za-z0-9_]*|<=|>=|!=|<>|==|[+*/(),=<>-]/y;
  const error = (message: string): never => { throw new Error(`Sintaxis, columna ${offset + 1}: ${message}`); };
  const peek = () => {
    token.lastIndex = offset;
    let word = token.exec(text)?.[0];
    if (word && /^\s/.test(word)) {
      offset += word.length;
      word = token.exec(text)?.[0];
    }
    if (!word && offset < text.length) error(`carácter inesperado «${text[offset]}».`);
    return word?.toUpperCase() ?? '';
  };
  const take = (word: string) => {
    if (peek() !== word) error(`se esperaba «${word}».`);
    offset += word.length;
  };
  const binary = (next: () => Expression, symbols: readonly string[]): Expression => {
    let left = next();
    let op = peek();
    while (symbols.includes(op)) {
      take(op);
      const evaluate = operators.get(op)!;
      const a = left;
      const b = next();
      left = sample => finite(evaluate(a(sample), b(sample)));
      op = peek();
    }
    return left;
  };
  const expression = (): Expression => orExpr();
  const orExpr = (): Expression => {
    let left = andExpr();
    while (peek() === 'OR') {
      take('OR');
      const a = left;
      const b = andExpr();
      left = sample => {
        const va = a(sample);
        if (Number.isFinite(va) && va !== 0) return 1;
        const vb = b(sample);
        if (Number.isFinite(vb) && vb !== 0) return 1;
        if (!Number.isFinite(va) || !Number.isFinite(vb)) return NaN;
        return 0;
      };
    }
    return left;
  };
  const andExpr = (): Expression => {
    let left = notExpr();
    while (peek() === 'AND') {
      take('AND');
      const a = left;
      const b = notExpr();
      left = sample => {
        const va = a(sample);
        if (va === 0) return 0;
        const vb = b(sample);
        if (vb === 0) return 0;
        if (!Number.isFinite(va) || !Number.isFinite(vb)) return NaN;
        return 1;
      };
    }
    return left;
  };
  const notExpr = (): Expression => {
    if (peek() === 'NOT') {
      take('NOT');
      const inner = notExpr();
      return sample => {
        const v = inner(sample);
        if (!Number.isFinite(v)) return NaN;
        return v === 0 ? 1 : 0;
      };
    }
    return comparison();
  };
  const comparison = (): Expression => {
    const left = additive();
    const op = peek();
    const cmp = comparators.get(op);
    if (!cmp) return left;
    take(op);
    const right = additive();
    if (comparators.has(peek())) {
      error('no se pueden encadenar comparaciones; usá AND.');
    }
    return sample => {
      const va = left(sample);
      const vb = right(sample);
      if (!Number.isFinite(va) || !Number.isFinite(vb)) return NaN;
      return cmp(va, vb) ? 1 : 0;
    };
  };
  const additive = (): Expression => binary(term, ['+', '-']);
  const term = (): Expression => binary(unary, ['*', '/']);
  const unary = (): Expression => {
    const word = peek();
    if (word === '+' || word === '-') {
      take(word);
      const value = unary();
      return word === '-' ? sample => -value(sample) : value;
    }
    if (word === '(') {
      take('(');
      const value = expression();
      take(')');
      return value;
    }
    if (/^[\d.]/.test(word)) {
      const value = Number(word);
      if (!Number.isFinite(value)) error('el número no es finito.');
      take(word);
      return () => value;
    }
    if (/^@?[A-Z_]/.test(word)) {
      take(word);
      if (word === 'NULL' || word === 'NAN') {
        if (peek() === '(') error(`función desconocida «${word}».`);
        return () => NaN;
      }
      if (word === 'IF') {
        take('(');
        const cond = expression();
        take(',');
        const whenTrue = expression();
        take(',');
        const whenFalse = expression();
        take(')');
        return sample => {
          const c = cond(sample);
          if (!Number.isFinite(c)) return NaN;
          return finite(c !== 0 ? whenTrue(sample) : whenFalse(sample));
        };
      }
      if (word === 'ISNULL') {
        take('(');
        const arg = expression();
        take(')');
        return sample => (Number.isFinite(arg(sample)) ? 0 : 1);
      }
      if (peek() === '(') {
        const fn = functions.get(word) ?? error(`función desconocida «${word}».`);
        take('(');
        const args = [expression()];
        if (fn.arity === 2) {
          take(',');
          args.push(expression());
        }
        take(')');
        return sample => finite(fn.apply(...args.map(arg => arg(sample))));
      }
      if (RESERVED_FORMULA_IDENTIFIERS.has(word)) {
        error(`palabra reservada «${word}» usada sin sintaxis válida.`);
      }
      references.add(word);
      return sample => finite(sample(word));
    }
    return error('se esperaba un número, una referencia o un paréntesis.');
  };
  const evaluate = expression();
  if (peek()) error('se esperaba un operador o el final de la fórmula.');
  return { references: [...references], evaluate };
}
