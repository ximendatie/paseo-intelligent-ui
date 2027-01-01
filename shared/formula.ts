// Formulas are data. Parse a small grammar and interpret only the node types below.
import { dayIndex, isoDate, weekendDays } from "./dates";
export type Scalar = string | number | boolean;
type Formula = { refs: string[]; run: (env: Readonly<Record<string, Scalar>>) => Scalar };
type Expr =
  | { type: "literal"; value: Scalar }
  | { type: "variable"; name: string }
  | { type: "unary"; op: string; arg: Expr }
  | { type: "binary"; op: string; left: Expr; right: Expr }
  | { type: "conditional"; test: Expr; yes: Expr; no: Expr }
  | { type: "call"; name: string; args: Expr[] };
type Token =
  | { text: string; kind: "name" | "symbol" | "end" }
  | { text: string; kind: "literal"; value: Scalar };

const limits = { source: 1024, tokens: 256, nesting: 24, operations: 128, text: 2048, cache: 128 };
const arity = new Map<string, [number, number]>([
  ["min", [1, 16]],
  ["max", [1, 16]],
  ["round", [1, 2]],
  ["ceil", [1, 1]],
  ["floor", [1, 1]],
  ["abs", [1, 1]],
  ["pow", [2, 2]],
  ["daysBetween", [2, 2]],
  ["addDays", [2, 2]],
  ["weekendDays", [2, 2]],
]);
const reserved = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  ...arity.keys(),
  ..."prototype arguments eval Function Object Math globalThis global window document process require exports module undefined NaN Infinity".split(
    " ",
  ),
  ..."break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await".split(
    " ",
  ),
]);
export function isFormulaName(name: string): boolean {
  return typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) && !reserved.has(name);
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error("公式数值必须有限");
  return value;
}

function scalar(value: unknown): Scalar {
  if (typeof value === "number") return finite(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "string" && value.length <= limits.text) return value;
  throw new Error("公式值类型无效或文本过长");
}

const escapeChars = new Map(
  Object.entries({
    '"': '"',
    "'": "'",
    "\\": "\\",
    "/": "/",
    b: "\b",
    f: "\f",
    n: "\n",
    r: "\r",
    t: "\t",
  }),
);
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (tokens.length >= limits.tokens) throw new Error("公式标记过多");
    if (ch === '"' || ch === "'") {
      const start = i++;
      let value = "";
      while (i < source.length && source[i] !== ch) {
        const c = source[i++]!;
        if (c < " ") throw new Error("字符串包含控制字符");
        if (c !== "\\") {
          value += c;
          continue;
        }
        const escape = source[i++]!;
        if (escape === "u") {
          const hex = source.slice(i, i + 4);
          if (!/^[0-9A-Fa-f]{4}$/.test(hex)) throw new Error("无效 Unicode 转义");
          value += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else {
          const resolved = escapeChars.get(escape);
          if (resolved === undefined) throw new Error("无效字符串转义");
          value += resolved;
        }
      }
      if (i >= source.length) throw new Error("字符串未闭合");
      tokens.push({ kind: "literal", text: source.slice(start, ++i), value });
      continue;
    }
    const rest = source.slice(i);
    const number = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest)?.[0];
    const name = /^[A-Za-z][A-Za-z0-9_]*/.exec(rest)?.[0];
    const symbol = /^(?:==|!=|<=|>=|&&|\|\||[()+\-*/%?:!,<>])/.exec(rest)?.[0];
    if (number) tokens.push({ kind: "literal", text: number, value: finite(Number(number)) });
    else if (name === "true" || name === "false")
      tokens.push({ kind: "literal", text: name, value: name === "true" });
    else if (name) tokens.push({ kind: "name", text: name });
    else if (symbol) tokens.push({ kind: "symbol", text: symbol });
    else throw new Error("公式含不支持的字符，位置 " + (i + 1));
    i += tokens[tokens.length - 1]!.text.length;
  }
  tokens.push({ kind: "end", text: "" });
  return tokens;
}

const precedence = new Map<string, number>([
  ["||", 1],
  ["&&", 2],
  ["==", 3],
  ["!=", 3],
  ["<", 4],
  [">", 4],
  ["<=", 4],
  [">=", 4],
  ["+", 5],
  ["-", 5],
  ["*", 6],
  ["/", 6],
  ["%", 6],
]);

function parse(source: string): Formula {
  const tokens = tokenize(source);
  const refs = new Set<string>();
  let i = 0;
  function eat(text: string): boolean {
    if (tokens[i]!.text !== text) return false;
    i++;
    return true;
  }
  function expect(text: string) {
    if (!eat(text)) throw new Error("公式缺少 " + text);
  }

  function expression(min = 0, depth = 0): Expr {
    if (depth > limits.nesting) throw new Error("公式嵌套过深");
    const head = tokens[i++]!;
    const name = head.text;
    let node: Expr;
    if (head.kind === "literal") {
      node = { type: "literal", value: head.value };
    } else if (name === "(") {
      node = expression(0, depth + 1);
      expect(")");
    } else if (name === "-" || name === "+" || name === "!") {
      node = { type: "unary", op: name, arg: expression(7, depth + 1) };
    } else if (head.kind === "name" && eat("(")) {
      const bounds = arity.get(name);
      if (!bounds) throw new Error("公式不支持此函数");
      const args: Expr[] = [];
      if (!eat(")")) {
        do {
          args.push(expression(0, depth + 1));
        } while (eat(","));
        expect(")");
      }
      if (args.length < bounds[0] || args.length > bounds[1]) throw new Error("公式函数参数数量无效");
      node = { type: "call", name, args };
    } else if (head.kind === "name" && isFormulaName(name)) {
      refs.add(name);
      node = { type: "variable", name };
    } else {
      throw new Error("公式缺少表达式或使用了保留字");
    }
    while (true) {
      const op = tokens[i]!.text;
      const level = precedence.get(op);
      if (level === undefined || level < min) break;
      i++;
      node = { type: "binary", op, left: node, right: expression(level + 1, depth + 1) };
    }
    if (min === 0 && eat("?")) {
      const yes = expression(0, depth + 1);
      expect(":");
      node = { type: "conditional", test: node, yes, no: expression(0, depth + 1) };
    }
    return node;
  }

  const root = expression();
  if (tokens[i]!.kind !== "end") throw new Error("公式包含多余标记");
  return { refs: [...refs], run: (env) => evaluate(root, env) };
}

function numeric(value: Scalar): number {
  if (typeof value !== "number") throw new Error("公式算术运算需要数字");
  return value;
}

function call(name: string, args: number[]): number {
  const x = args[0]!;
  switch (name) {
    case "min":
      return Math.min(...args);
    case "max":
      return Math.max(...args);
    case "ceil":
      return Math.ceil(x);
    case "floor":
      return Math.floor(x);
    case "abs":
      return Math.abs(x);
    case "pow":
      if (Math.abs(args[1]!) > 1024) throw new Error("公式指数超出范围");
      return finite(Math.pow(x, args[1]!));
    case "round": {
      const places = args[1] ?? 0;
      if (!Number.isInteger(places) || places < 0 || places > 12)
        throw new Error("公式小数位须为 0 至 12 的整数");
      // Decimal shift avoids rounding 1.005 to 1.00 due to binary multiplication.
      const [digits, exponent] = Math.abs(x).toExponential().split("e");
      const shifted = Number(digits + "e" + (Number(exponent) + places));
      if (shifted > Number.MAX_SAFE_INTEGER) return x;
      return (Math.sign(x) * Math.round(shifted)) / 10 ** places || 0;
    }
    default:
      throw new Error("公式不支持此函数");
  }
}

function binary(op: string, a: Scalar, b: Scalar): Scalar {
  if (op === "==") return a === b;
  if (op === "!=") return a !== b;
  if (op === "+" && (typeof a === "string" || typeof b === "string"))
    return scalar(String(a) + String(b));
  if (op === "<" || op === ">" || op === "<=" || op === ">=") {
    if (typeof a !== typeof b || typeof a === "boolean")
      throw new Error("公式比较需要同类型的数字或文本");
    return op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b;
  }
  const x = numeric(a),
    y = numeric(b);
  if ((op === "/" || op === "%") && y === 0) throw new Error("公式除数不能为零");
  switch (op) {
    case "+":
      return finite(x + y);
    case "-":
      return finite(x - y);
    case "*":
      return finite(x * y);
    case "/":
      return finite(x / y);
    case "%":
      return finite(x % y);
    default:
      throw new Error("公式不支持此运算");
  }
}

function evaluate(root: Expr, env: Readonly<Record<string, Scalar>>): Scalar {
  let left = limits.operations;
  function visit(node: Expr): Scalar {
    if (--left < 0) throw new Error("公式运算次数过多");
    switch (node.type) {
      case "literal":
        return node.value;
      case "variable": {
        const entry = Object.getOwnPropertyDescriptor(env, node.name);
        if (!entry || !("value" in entry)) throw new Error("公式缺少变量 " + node.name);
        return scalar(entry.value);
      }
      case "unary": {
        const value = visit(node.arg);
        if (node.op === "!") return !value;
        return node.op === "-" ? -numeric(value) : numeric(value);
      }
      case "conditional":
        return visit(node.test) ? visit(node.yes) : visit(node.no);
      case "call":
        if (node.name === "daysBetween" || node.name === "addDays" || node.name === "weekendDays") {
          const first = visit(node.args[0]!);
          const last = visit(node.args[1]!);
          if (typeof first !== "string") throw Error("日期函数首个参数须为日期");
          if (node.name === "addDays") return isoDate(dayIndex(first) + numeric(last));
          if (typeof last !== "string") throw Error("日期差需要两个日期");
          return node.name === "weekendDays"
            ? weekendDays(first, last)
            : dayIndex(last) - dayIndex(first);
        }
        return call(
          node.name,
          node.args.map((arg) => numeric(visit(arg))),
        );
      case "binary": {
        const a = visit(node.left);
        if (node.op === "&&") return a && visit(node.right);
        if (node.op === "||") return a || visit(node.right);
        return binary(node.op, a, visit(node.right));
      }
    }
  }
  return visit(root);
}

// Cache syntax only. Each caller gets its own reference list, environment and budget.
const cache = new Map<string, Formula>();
export function compileFormula(source: string): Formula {
  if (typeof source !== "string" || source.length > limits.source)
    throw new Error("公式必须为不超过 1024 字符的文本");
  const compiled = cache.get(source) ?? parse(source);
  cache.delete(source);
  cache.set(source, compiled);
  if (cache.size > limits.cache) cache.delete(cache.keys().next().value!);
  return { refs: [...compiled.refs], run: compiled.run };
}
