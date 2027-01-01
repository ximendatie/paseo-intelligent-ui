import assert from "node:assert/strict";
import test from "node:test";
import { compileFormula, isFormulaName, type Scalar } from "../shared/formula";

function run(source: string, env: Record<string, Scalar> = {}) {
  return compileFormula(source).run(env);
}

test("算术优先级、左结合、括号和数值字面量", () => {
  assert.equal(run("  1 + 2 * 3 - 7 % 4  "), 4);
  assert.equal(run("12 / 3 / 2"), 2);
  assert.equal(run("-2 * -(+3 + 2)"), 10);
  assert.equal(run("1.5e2 + .25 - 1E-2"), 150.24);
  assert.equal(run("x2_a * rate", { x2_a: 15, rate: 0.3 }), 4.5);
});

test("比较、相等和逻辑的优先级，三元运算向右结合", () => {
  assert.equal(run("1 + 1 >= 2 == true && !false"), true);
  assert.equal(run("true || false && false"), true);
  assert.equal(run("'1' == 1"), false);
  assert.equal(run("0 != false"), true);
  assert.equal(run("'abc' < 'abd' && 4 > 3 && 2 <= 2"), true);
  assert.equal(run("true ? false ? 1 : 2 : 3"), 2);
  assert.equal(run("false ? 1 : false ? 2 : 3"), 3);
  assert.equal(run("true ? 0 : true ? 2 : 3"), 0);
  assert.throws(() => run("1 > '0'"), /比较/);
  assert.throws(() => run("true < false"), /比较/);
});

test("字符串转义、标点字面量和文本拼接", () => {
  assert.equal(run(String.raw`"\u4F60\u597D\n\t\"\\\/"`), '你好\n\t"\\/');
  assert.equal(run("'it\\'s ' + 42 + '!'"), "it's 42!");
  assert.equal(run("')' + ',' + '?' + ':' + '+' + true"), "),?:+true");
  assert.equal(run("'合计 ' + round(cost, 2) + ' 元'", { cost: 1.005 }), "合计 1.01 元");
});

test("变量依首次出现顺序去重，短路分支保留依赖但不读变量", () => {
  const formula = compileFormula("ok && count > 0 ? count * unit : missing");
  assert.deepEqual(formula.refs, ["ok", "count", "unit", "missing"]);
  assert.equal(formula.run({ ok: true, count: 4, unit: 15 }), 60);
  assert.equal(formula.run({ ok: false, missing: "暂无" }), "暂无");
  assert.throws(() => formula.run({ ok: false }), /missing/);
  assert.equal(run("false && (1 / 0)"), false);
  assert.equal(run("true || pow(-1, 0.5)"), true);
  assert.equal(run("'' || ('已选' && 5)"), 5);
  assert.equal(run("1 ? 'ok' : 2 % 0"), "ok");
  assert.throws(() => compileFormula("false && unknown()"), /函数/);
});

test("内置数字函数参数、精度和范围", () => {
  assert.equal(run("max(ceil(2.1), abs(-4), min(6, floor(8.1)))"), 6);
  assert.equal(run("round(2.5)"), 3);
  assert.equal(run("round(-1.005, 2)"), -1.01);
  assert.equal(run("round(1e-8, 9)"), 1e-8);
  assert.equal(run("round(1e308, 12)"), 1e308);
  assert.equal(run("pow(4, .5) + pow(2, -2)"), 2.25);
  for (const source of [
    "abs()",
    "min()",
    "max(" + "1,".repeat(16) + "1)",
    "pow(1)",
    "ceil(1, 2)",
    "round(1, 2, 3)",
  ]) {
    assert.throws(() => compileFormula(source), /参数数量/, source);
  }
  for (const source of [
    "round(1, -1)",
    "round(1, 1.2)",
    "round(1, 13)",
    "pow(1, 1025)",
    "pow(1, -1025)",
    "pow(2, pow(2, 20))",
  ]) {
    assert.throws(() => run(source), /小数位|指数/, source);
  }
});

test("拒绝非有限值、除零和隐式数字转换，检查中间结果", () => {
  for (const source of [
    "1e999",
    "1 / 0",
    "1 % -0",
    "pow(0, -1)",
    "pow(-2, 0.5)",
    "pow(2, 1024)",
    "1e308 * 2 > 0",
    "1e308 / 1e-308",
  ]) {
    assert.throws(() => run(source), /有限|除数/, source);
  }
  for (const source of ["+'5'", "'5' * 2", "1 + false", "abs(true)", "round(1, '2')"]) {
    assert.throws(() => run(source), /需要数字/, source);
  }
  for (const value of [Infinity, NaN, null, undefined, {}, [], () => 1]) {
    assert.throws(() => run("x", { x: value as Scalar }), /公式/);
  }
});

test("拒绝保留名、属性读写、任意函数和非法标记", () => {
  assert.equal(isFormulaName("x_123"), true);
  assert.equal(isFormulaName("a".repeat(64)), true);
  for (const name of [
    "__proto__",
    "prototype",
    "constructor",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "_price",
    "$x",
    "a".repeat(65),
    "中文",
    "this",
    "new",
    "class",
    "null",
    "undefined",
    "Infinity",
    "NaN",
    "globalThis",
    "Math",
    "max",
  ]) {
    assert.equal(isFormulaName(name), false, name);
    assert.throws(() => compileFormula(name), /公式/, name);
  }
  for (const source of [
    "x.toString()",
    "x['a']",
    "x = 5",
    "x => x",
    "eval('42')",
    "Function('return 1')()",
    "x()",
    "new Date()",
    "import('x')",
    "(() => 1)()",
    "1; 2",
    "a | b",
    "true === true",
    "2 ** 2",
  ]) {
    assert.throws(() => compileFormula(source), /公式/, source);
  }
});

test("只读环境自有值，避免从原型链或 getter 取值", () => {
  const env = Object.create({ x: 3 });
  let called = false;
  Object.defineProperty(env, "y", {
    get() {
      called = true;
      return 1;
    },
  });
  assert.throws(() => run("x", env), /缺少变量/);
  assert.throws(() => run("y", env), /缺少变量/);
  assert.equal(called, false);
  assert.equal(run("x", Object.assign(Object.create(null), { x: 0 })), 0);
});

test("语法解析完整消费，拒绝缺项、异常转义和未闭合内容", () => {
  for (const source of [
    "",
    " ",
    "(",
    "1)",
    "()",
    "2 +",
    "x ?? y",
    "a ? b",
    "a ? : b",
    "a ? b :",
    "min(,2)",
    "min(1,)",
    "round(1 2)",
    "x y",
    ".e2",
    "1e",
    "1..2",
    "true(",
    "'bad",
    "'\\q'",
    "'\\u0xx1'",
    "'x\n'",
  ]) {
    assert.throws(() => compileFormula(source), Error, source);
  }
});

test("源码、标记、嵌套、运行预算和文本长度各自有界", () => {
  assert.equal(run(" ".repeat(1023) + "1"), 1);
  assert.throws(() => compileFormula(" ".repeat(1024) + "1"), /1024/);
  assert.throws(() => compileFormula("1+".repeat(128) + "1"), /标记过多/);
  assert.equal(run("(".repeat(24) + "1" + ")".repeat(24)), 1);
  assert.throws(() => compileFormula("!".repeat(25) + "false"), /嵌套/);
  assert.throws(() => compileFormula("min(".repeat(25) + "1" + ")".repeat(25)), /嵌套/);
  assert.equal(run("1+".repeat(63) + "1"), 64);
  assert.throws(() => run("1+".repeat(64) + "1"), /运算次数/);
  assert.equal(run("true || " + "1+".repeat(64) + "1"), true);
  assert.equal(run("s + s", { s: "x".repeat(1024) }), "x".repeat(2048));
  assert.throws(() => run("s + s", { s: "x".repeat(1025) }), /文本过长/);
  assert.throws(() => run("s", { s: "x".repeat(2049) }), /文本过长/);
});

test("有界缓存只复用解析结果，每次运行有独立预算和变量", () => {
  const first = compileFormula("x * 2");
  first.refs.push("injected");
  const hit = compileFormula("x * 2");
  assert.deepEqual(hit.refs, ["x"]);
  assert.equal(hit.run, first.run);
  for (let x = 0; x < 200; x++) assert.equal(hit.run({ x }), x * 2);
  for (let i = 0; i < 128; i++) assert.equal(run("x + " + i, { x: 1 }), i + 1);
  assert.notEqual(compileFormula("x * 2").run, hit.run);
  assert.equal(first.run({ x: 4 }), 8);
});
