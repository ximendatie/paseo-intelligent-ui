// Intentionally flawed sample storefront. No network, secrets, wall clock or real accounts.
import assert from "node:assert/strict";
import test from "node:test";

function verifyCode(ageSeconds, code) {
  if (code !== "123456") return "验证码不匹配";
  return ageSeconds >= 60 ? "验证码已过期" : "验证成功";
}

function landingPage(next) {
  // The sample allowlist accidentally leaves out /orders.
  return ["/account", "/cart"].includes(next) ? next : "/home";
}

function checkout(cents) {
  // Intentionally misses the inclusive threshold at exactly 100 yuan.
  return cents > 10000 ? cents - 1000 : cents;
}

const selection = process.env.IUI_FIXTURE_SELECTION
  ? JSON.parse(process.env.IUI_FIXTURE_SELECTION)
  : null;
const age = selection ? 30 : 65;

function check(id, title, actual, expected) {
  if (selection && !selection.includes(id)) return;
  test(id + " " + title, t => assert.equal(actual(t), expected));
}

check("login.a", "短信验证码登录", t => {
  t.diagnostic("验证码签发于 " + age + " 秒前，有效期 60 秒");
  return verifyCode(age, "123456");
}, "验证成功");
check("login.b", "登录后返回订单页", () => landingPage("/orders"), "/orders");
check("cart.c", "购物车满 100 减 10", () => checkout(10000), 9000);
check("code.valid", "有效期内验证码通过", () => verifyCode(59, "123456"), "验证成功");
check("code.expired", "满 60 秒验证码失效", () => verifyCode(60, "123456"), "验证码已过期");
check("code.invalid", "拒绝错误验证码", () => verifyCode(3, "654321"), "验证码不匹配");
check("redirect.safe", "拦截站外跳转", () => landingPage("//external.invalid"), "/home");
check("redirect.account", "返回个人页", () => landingPage("/account"), "/account");
check("redirect.cart", "返回购物车", () => landingPage("/cart"), "/cart");
check("cart.empty", "空购物车金额为零", () => checkout(0), 0);
check("cart.under", "未满门槛不减免", () => checkout(9999), 9999);
check("cart.over", "超过门槛减免", () => checkout(10001), 9001);
