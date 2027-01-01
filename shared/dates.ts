// A date is a civil day. Never turn local midnight or a DST offset into a duration.
const day = 86_400_000;
export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
export function dayIndex(s: string) {
  if (!isDate(s)) throw Error("请使用有效的 YYYY-MM-DD 日期");
  return Date.parse(s + "T00:00:00Z") / day;
}
export function isoDate(d: number) {
  if (!Number.isInteger(d) || d < -354285 || d > 2932896) throw Error("日期运算超出有效范围");
  const iso = new Date(d * day).toISOString().slice(0, 10);
  if (!isDate(iso)) throw Error("日期运算超出有效范围");
  return iso;
}

// Half-open intervals count nights consistently even across month and year boundaries.
export function weekendDays(start: string, end: string) {
  const a = dayIndex(start),
    b = dayIndex(end);
  if (a > b) throw Error("结束日期早于开始日期");
  let total = Math.floor((b - a) / 7) * 2;
  for (let d = a; d < a + ((b - a) % 7); d++) if ((((d + 3) % 7) + 7) % 7 >= 5) total++;
  return total;
}
