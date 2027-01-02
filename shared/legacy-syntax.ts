// Parse the literal subset of historical assistant messages. Names are never
// resolved. A computed argument becomes unknown without losing its siblings.
type Fields = Map<string, Value>;
export type Value = string | number | boolean | null | undefined | Value[] | Fields | Call;
export class Call {
  constructor(
    readonly name: string,
    readonly args: Value[],
    readonly options: Fields,
  ) {}
}

type Token = { raw: string; newline: boolean; end: number };
const close = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
]);
const identifier = /^[a-zA-Z_\u3400-\u9fff][a-zA-Z_0-9\u3400-\u9fff]*$/;
const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function lex(input: string): Token[] {
  // Bound both scanning and the number of allocated strings, arrays and objects.
  if (input.length > 48_000) throw Error("input");
  const tokens: Token[] = [];
  const open: number[] = [];
  const word =
    /[a-zA-Z_$\u3400-\u9fff][a-zA-Z_$0-9\u3400-\u9fff]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[^\s]/y;
  let newline = false;
  for (let i = 0; i < input.length; ) {
    const c = input[i]!;
    if (/\s/.test(c)) {
      if (c === "\n" || c === "\r") newline = true;
      i++;
      continue;
    }
    if (tokens.length >= 3_000) throw Error("token budget");
    const start = i;
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < input.length && input[i] !== c) i += input[i] === "\\" ? 2 : 1;
      if (i >= input.length) throw Error("unclosed string");
      i++;
    } else {
      word.lastIndex = i;
      if (!word.test(input)) throw Error("unexpected character");
      i = word.lastIndex;
    }
    const raw = input.slice(start, i);
    if (close.has(raw)) {
      if (open.length >= 16) throw Error("depth");
      open.push(tokens.length);
    } else if (raw === ")" || raw === "]" || raw === "}") {
      const first = open.pop();
      if (first === undefined || close.get(tokens[first]!.raw) !== raw) throw Error("unbalanced");
      tokens[first]!.end = tokens.length;
    }
    tokens.push({ raw, newline, end: tokens.length });
    newline = false;
  }
  if (open.length) throw Error("unbalanced");
  return tokens;
}

function stringLiteral(raw: string) {
  if (raw[0] === '"') return JSON.parse(raw) as string;
  if (raw[0] === "'") {
    const body = raw.slice(1, -1).replace(/\\.|"/g, (s) => (s === "\\'" ? "'" : s === '"' ? '\\"' : s));
    return JSON.parse('"' + body + '"') as string;
  }
  return undefined;
}

export function parseLiterals(source: string): Value[] {
  const tokens = lex(source);
  function value(from: number, until: number): Value {
    if (from >= until) return undefined;
    const raw = tokens[from]!.raw;
    if (until === from + 1) {
      if (raw === "null") return null;
      if (raw === "true" || raw === "false") return raw === "true";
      if (number.test(raw)) {
        const n = Number(raw);
        return Number.isFinite(n) ? n : undefined;
      }
      return stringLiteral(raw);
    }
    const call = identifier.test(raw) && tokens[from + 1]!.raw === "(";
    if (!call && raw !== "[" && raw !== "{") return undefined;
    const start = call ? from + 1 : from;
    const stop = tokens[start]!.end;
    if (stop !== until - 1) return undefined;
    const args: Value[] = [];
    const options: Fields = new Map();
    let a = start + 1;
    while (a < stop) {
      let b = a;
      while (b < stop && tokens[b]!.raw !== ",") b = tokens[b]!.end + 1;
      if (a === b) return undefined;
      const named = a + 1 < b && tokens[a + 1]!.raw === ":";
      if (named && (raw === "{" || call)) {
        const key = tokens[a]!.raw;
        const field = identifier.test(key) ? key : stringLiteral(key);
        if (!field || options.has(field)) return undefined;
        options.set(field, value(a + 2, b));
      } else if (raw === "{" || options.size > 0) return undefined;
      else args.push(value(a, b));
      a = b + 1;
    }
    return call ? new Call(raw, args, options) : raw === "{" ? options : args;
  }

  const results: Value[] = [];
  for (let start = 0; start < tokens.length; ) {
    let i = tokens[start]!.end + 1;
    while (i < tokens.length && !tokens[i]!.newline && tokens[i]!.raw !== ";") i = tokens[i]!.end + 1;
    results.push(value(start, i));
    start = tokens[i]?.raw === ";" ? i + 1 : i;
  }
  return results;
}
