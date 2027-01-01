import { useState, type ReactNode } from "react";
import { View, Text, Pressable, TextInput, type ViewStyle, type TextStyle } from "react-native";
import {
  agendaFor,
  dayNumber,
  fieldError,
  formError,
  monthCells,
  rankOptions,
  schedule,
  shiftDay,
  shiftMonth,
  validDate,
  type Plan,
  type Planning,
} from "../shared/planning";
import type { Palette, WidgetProps } from "./kit";

type Props<K extends Planning["kind"]> = WidgetProps<Plan<K>>;
const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 8 };
const wrap: ViewStyle = { ...row, flexWrap: "wrap" };
const center: ViewStyle = { justifyContent: "center", alignItems: "center" };
const num: TextStyle = { fontVariant: ["tabular-nums"] };
const flex: ViewStyle = { flex: 1, minWidth: 0 };
const pct = (v: number): `${number}%` => `${v}%`;
const colorAt = (c: Palette, i: number) => c.series[i % c.series.length] ?? c.accent;
const small = (c: Palette): TextStyle => ({ fontSize: 12.5, lineHeight: 18, color: c.muted });
const medium = (c: Palette): TextStyle => ({ fontSize: 14, lineHeight: 20, color: c.ink, fontWeight: "500" });
const short = (iso: string) => Number(iso.slice(5, 7)) + "/" + Number(iso.slice(8));
const chineseDay = (iso: string) => Number(iso.slice(5, 7)) + " 月 " + Number(iso.slice(8)) + " 日";
const line = (c: Palette): ViewStyle => ({ borderTopColor: c.line, borderTopWidth: 1 });
const title = (c: Palette): TextStyle => ({ fontSize: 16, lineHeight: 22, color: c.ink, fontWeight: "600" });

function Tap({
  label,
  children,
  press,
  style,
  selected,
  disabled,
}: {
  label: string;
  children: ReactNode;
  press: () => void;
  style?: ViewStyle;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      aria-selected={selected}
      onPress={press}
      disabled={disabled}
      style={({ pressed }) => ({ ...style, opacity: disabled ? 0.36 : pressed ? 0.65 : 1 })}
    >
      {children}
    </Pressable>
  );
}

function Step({
  c,
  label,
  action,
  disabled,
  icon,
}: {
  c: Palette;
  label: string;
  action: () => void;
  disabled?: boolean;
  icon: string;
}) {
  return (
    <Tap
      label={label}
      press={action}
      disabled={disabled}
      style={{ ...center, minWidth: 38, minHeight: 40, backgroundColor: c.soft, borderRadius: 10 }}
    >
      <Text
        style={{
          color: c.ink,
          fontSize: icon === "+" || icon === "−" ? 19 : 24,
          lineHeight: 26,
          textAlign: "center",
        }}
      >
        {icon}
      </Text>
    </Tap>
  );
}

function Chip({
  c,
  label,
  active,
  onPress,
  aria,
}: {
  c: Palette;
  label: string;
  active?: boolean;
  onPress: () => void;
  aria?: string;
}) {
  return (
    <Tap
      label={aria ?? label}
      selected={active}
      press={onPress}
      style={{
        ...center,
        maxWidth: "100%",
        backgroundColor: active ? c.tint : c.soft,
        minHeight: 38,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 6,
      }}
    >
      <Text style={{ ...small(c), color: active ? c.accent : c.ink, fontWeight: "600", textAlign: "center" }}>
        {label}
      </Text>
    </Tap>
  );
}

function Dot({ color, size = 7 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />;
}

function Person({ c, name, i }: { c: Palette; name: string; i: number }) {
  return (
    <View style={{ ...row, gap: 6, flexShrink: 1 }}>
      <View style={{ ...center, width: 23, height: 23, borderRadius: 20, overflow: "hidden" }}>
        <View
          style={{
            position: "absolute",
            width: 23,
            height: 23,
            backgroundColor: colorAt(c, i),
            opacity: c.dark ? 0.25 : 0.12,
          }}
        />
        <Text style={{ fontSize: 12, fontWeight: "600", color: c.ink }}>{Array.from(name)[0]}</Text>
      </View>
      <Text numberOfLines={1} style={{ ...small(c), flexShrink: 1 }}>
        {name}
      </Text>
    </View>
  );
}

function Gantt({ data, c, narrow, value, change, width }: Props<"gantt">) {
  const { rows, start, end, days } = schedule(data.tasks, value);
  const selected = Math.max(
    0,
    rows.findIndex((t) => t.title === value["选中任务"]),
  );
  const current = rows[selected]!;
  const labelWidth = width < 300 ? 84 : narrow ? 99 : 136;
  const ticks = Math.min(days, Math.max(2, Math.min(7, Math.floor((width - labelWidth) / 60) + 1)));
  const tickDates = Array.from({ length: ticks }, (_, i) =>
    shiftDay(start, Math.round((i * (days - 1)) / Math.max(1, ticks - 1))),
  );
  const tickAt = (d: string) => ((dayNumber(d) - dayNumber(start)) * 100) / days;
  const color = (progress: number) => (progress === 100 ? c.good : progress === 0 ? c.muted : c.accent);
  const range =
    start.slice(0, 7) === end.slice(0, 7)
      ? start.slice(0, 4) +
        " 年 " +
        Number(start.slice(5, 7)) +
        " 月 " +
        Number(start.slice(8)) +
        " – " +
        Number(end.slice(8)) +
        " 日"
      : start.slice(0, 4) +
        " 年 " +
        short(start) +
        " – " +
        (start.slice(0, 4) !== end.slice(0, 4) ? end.slice(0, 4) + " 年 " : "") +
        short(end);
  const move = (step: number) =>
    change({ 选中任务: current.title, [current.title + " · 平移天数"]: current.delta + step });
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...wrap, justifyContent: "space-between" }}>
        <Text style={{ ...medium(c), ...num }}>{range}</Text>
        <Text style={small(c)}>
          共 {days} 天 · {rows.filter((t) => t.progress === 100).length}/{rows.length} 完成
        </Text>
      </View>
      <View>
        <View style={{ ...row, gap: 0, paddingBottom: 8 }}>
          <Text style={{ ...small(c), width: labelWidth }}>任务</Text>
          <View style={{ ...flex, height: 18 }}>
            {tickDates.map((t, i) => (
              <Text
                key={t}
                style={{
                  ...small(c),
                  position: "absolute",
                  left: i < tickDates.length - 1 || !i ? pct(tickAt(t)) : undefined,
                  right: i === tickDates.length - 1 && i > 0 ? 0 : undefined,
                  marginLeft: i > 0 && i < tickDates.length - 1 ? -12 : 0,
                  fontSize: 11.5,
                  ...num,
                }}
              >
                {short(t)}
              </Text>
            ))}
          </View>
        </View>
        {rows.map((t, i) => {
          const tint = color(t.progress),
            active = selected === i;
          const width = pct((t.duration * 100) / days);
          return (
            <Tap
              key={t.title}
              label={"调整排期 " + t.title}
              selected={active}
              press={() => change({ 选中任务: t.title })}
              style={{ ...row, ...line(c), gap: 0, minHeight: 50 }}
            >
              <View style={{ width: labelWidth, paddingHorizontal: 5, paddingVertical: 6 }}>
                <Text
                  numberOfLines={2}
                  style={{
                    ...medium(c),
                    fontSize: narrow ? 12.5 : 14,
                    color: active ? c.accent : c.ink,
                    fontWeight: active ? "600" : "500",
                  }}
                >
                  {t.title}
                </Text>
                <Text style={{ ...small(c), ...num, fontSize: 11.5 }}>{t.progress}%</Text>
              </View>
              <View style={{ ...flex, alignSelf: "stretch", justifyContent: "center", overflow: "hidden" }}>
                {tickDates.map((d) => (
                  <View
                    key={d}
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      width: 1,
                      backgroundColor: c.line,
                      left: pct(tickAt(d)),
                    }}
                  />
                ))}
                <View
                  style={{
                    left: pct((t.offset * 100) / days),
                    width,
                    height: 19,
                    minWidth: 3,
                    borderRadius: 5,
                    overflow: "hidden",
                    justifyContent: "center",
                  }}
                >
                  <View
                    style={{
                      position: "absolute",
                      height: "100%",
                      width: "100%",
                      backgroundColor: tint,
                      opacity: c.dark ? 0.22 : 0.13,
                    }}
                  />
                  <View
                    style={{
                      backgroundColor: tint,
                      width: pct(t.progress),
                      height: "100%",
                      borderRadius: 4,
                      opacity: active ? 1 : 0.84,
                    }}
                  />
                  <View
                    style={{
                      position: "absolute",
                      height: "100%",
                      width: "100%",
                      borderRadius: 5,
                      borderColor: tint,
                      borderWidth: 1,
                      opacity: active ? 1 : 0.54,
                    }}
                  />
                </View>
              </View>
            </Tap>
          );
        })}
      </View>
      <View style={{ ...wrap, justifyContent: "space-between", gap: 12 }}>
        <View style={{ gap: 4, flexShrink: 1 }}>
          <View style={wrap}>
            <Dot color={color(current.progress)} />
            <Text style={{ ...medium(c), flexShrink: 1, fontWeight: "600" }}>{current.title}</Text>
            {current.owner && <Person c={c} i={selected} name={current.owner} />}
          </View>
          <Text style={{ ...small(c), ...num }}>
            {short(current.start)} – {short(current.end)} · {current.duration} 天 · 已完成 {current.progress}%
          </Text>
        </View>
        <View style={row}>
          <Step
            c={c}
            label="提前一天"
            icon="−"
            disabled={current.delta <= -365 || !validDate(shiftDay(current.start, -1))}
            action={() => move(-1)}
          />
          <Text style={{ ...medium(c), ...num, minWidth: 66, textAlign: "center" }}>
            {current.delta
              ? (current.delta > 0 ? "推迟 " : "提前 ") + Math.abs(current.delta) + " 天"
              : "原排期"}
          </Text>
          <Step
            c={c}
            label="推迟一天"
            icon="+"
            disabled={current.delta >= 365 || !validDate(shiftDay(current.end, 1))}
            action={() => move(1)}
          />
        </View>
      </View>
    </View>
  );
}

type Event = Plan<"calendar">["events"][number];
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
function Month({
  c,
  month,
  focus,
  events = [],
  narrow,
  setMonth,
  pick,
}: {
  c: Palette;
  month: string;
  focus?: string;
  events?: Event[];
  narrow: boolean;
  setMonth: (s: string) => void;
  pick: (s: string) => void;
}) {
  const cells = monthCells(month);
  const count = events.filter((e) => e.date.startsWith(month)).length;
  return (
    <View style={{ gap: 7 }}>
      <View style={{ ...row, justifyContent: "space-between" }}>
        <View style={{ ...wrap, ...flex }}>
          <Text style={{ ...title(c), ...num }}>
            {month.slice(0, 4)} 年 {Number(month.slice(5))} 月
          </Text>
          {events.length > 0 && <Text style={small(c)}>{count} 项安排</Text>}
        </View>
        <Step
          c={c}
          label="上个月"
          icon="‹"
          disabled={month === "1900-01"}
          action={() => setMonth(shiftMonth(month, -1))}
        />
        <Step
          c={c}
          label="下个月"
          icon="›"
          disabled={month === "2199-12"}
          action={() => setMonth(shiftMonth(month, 1))}
        />
      </View>
      <View style={{ ...row, gap: 0 }}>
        {weekdays.map((d) => (
          <Text key={d} style={{ ...small(c), ...flex, textAlign: "center", paddingVertical: 6 }}>
            {d}
          </Text>
        ))}
      </View>
      <View>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <View key={week} style={{ flexDirection: "row", ...line(c) }}>
            {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
              if (!day) return <View key={column} style={flex} />;
              const active = day === focus;
              const onDay = events.filter((e) => e.date === day);
              return (
                <Tap
                  key={column}
                  label={day}
                  selected={active}
                  press={() => pick(day)}
                  style={{
                    ...flex,
                    alignItems: "center",
                    paddingVertical: 5,
                    minHeight: narrow ? 44 : 60,
                    gap: 3,
                  }}
                >
                  <View
                    style={{
                      ...center,
                      minWidth: 26,
                      minHeight: 26,
                      borderRadius: 16,
                      backgroundColor: active ? c.accent : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        ...num,
                        fontWeight: active ? "700" : "500",
                        color: active ? (c.dark ? c.bg : "#fff") : column > 4 ? c.muted : c.ink,
                      }}
                    >
                      {Number(day.slice(8))}
                    </Text>
                  </View>
                  {narrow || onDay.length !== 1 ? (
                    <View style={{ ...row, gap: 2 }}>
                      {onDay.slice(0, 3).map((_, i) => (
                        <Dot size={5} color={colorAt(c, i)} key={i} />
                      ))}
                    </View>
                  ) : (
                    <View style={{ ...row, gap: 4, paddingHorizontal: 3, maxWidth: "100%" }}>
                      <Dot size={5} color={colorAt(c, 0)} />
                      <Text
                        numberOfLines={1}
                        style={{ ...small(c), fontSize: 11.5, color: c.ink, flexShrink: 1 }}
                      >
                        {onDay[0]!.title}
                      </Text>
                    </View>
                  )}
                </Tap>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
function Calendar({ data, c, value, change, narrow, width }: Props<"calendar">) {
  const selected =
    typeof value["所选日期"] === "string" && validDate(value["所选日期"]) ? value["所选日期"] : null;
  const [month, setMonth] = useState(selected?.slice(0, 7) ?? data.month);
  const events = [...data.events].sort((a, b) =>
    (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")),
  );
  const dates = events.filter((e) => e.date.startsWith(month)).map((e) => e.date);
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const busy = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)[0];
  const focus = selected?.startsWith(month) ? selected : (busy ?? month + "-01");
  const agenda = events.filter((e) => e.date === focus);
  const choose = (date: string) => change({ 所选日期: date, 日程: agendaFor(data, date) });
  return (
    <View style={{ gap: 14 }}>
      <Month
        c={c}
        month={month}
        setMonth={setMonth}
        focus={focus}
        pick={choose}
        narrow={narrow || width < 560}
        events={events}
      />
      <View style={{ ...line(c), paddingTop: 13, gap: 10 }}>
        <View style={{ ...wrap, justifyContent: "space-between" }}>
          <Text style={{ ...medium(c), fontWeight: "600" }}>
            {chineseDay(focus)} · 周{weekdays[(new Date(focus + "T00:00:00Z").getUTCDay() + 6) % 7]}
          </Text>
          {selected && !selected.startsWith(month) ? (
            <Chip label={"已选 " + selected} c={c} onPress={() => setMonth(selected.slice(0, 7))} />
          ) : (
            month !== data.month && <Chip label="回到起始月" c={c} onPress={() => setMonth(data.month)} />
          )}
        </View>
        {agenda.length === 0 ? (
          <Text style={small(c)}>当天暂无安排</Text>
        ) : (
          agenda.map((event, i) => (
            <View key={i} style={row}>
              <Text style={{ ...small(c), ...num, minWidth: 46 }}>{event.time ?? "全天"}</Text>
              <View style={{ height: 30, width: 3, borderRadius: 2, backgroundColor: colorAt(c, i) }} />
              <View style={flex}>
                <Text style={medium(c)}>{event.title}</Text>
                {event.detail && <Text style={small(c)}>{event.detail}</Text>}
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

function Board({ data, c, width, narrow, value, change }: Props<"board">) {
  const { columns, cards } = data;
  const [active, setActive] = useState(0);
  const [selected, pick] = useState<number | null>(null);
  const current = (index: number) => {
    const card = cards[index]!,
      next = value[card.title];
    return typeof next === "string" && columns.includes(next) ? next : card.column;
  };
  const assigned = columns.map((col) => cards.map((_, i) => i).filter((i) => current(i) === col));
  const people = [...new Set(cards.map((card) => card.owner))];
  const single = narrow || width < columns.length * 163;
  const focus = selected !== null ? cards[selected] : null;
  const move = (col: string) => {
    if (!focus) return;
    change({ [focus.title]: col });
    setActive(columns.indexOf(col));
    pick(null);
  };
  const stage = (i: number) =>
    i === columns.length - 1 ? c.good : i === 0 ? c.muted : (c.series[i - 1] ?? c.accent);
  return (
    <View style={{ gap: 12 }}>
      {single && (
        <View style={{ ...wrap, gap: 5 }}>
          {columns.map((col, i) => (
            <Chip
              key={col}
              c={c}
              label={col + " " + assigned[i]!.length}
              active={i === active}
              onPress={() => {
                setActive(i);
                pick(null);
              }}
            />
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 10 }}>
        {columns.map((col, j) => {
          if (single && active !== j) return null;
          return (
            <View key={col} style={{ ...flex, gap: 9 }}>
              {!single && (
                <View style={{ ...row, paddingHorizontal: 4, minHeight: 29 }}>
                  <Dot color={stage(j)} />
                  <Text style={{ ...medium(c), flexShrink: 1, fontWeight: "600" }}>{col}</Text>
                  <Text style={{ ...small(c), ...num }}>{assigned[j]!.length}</Text>
                </View>
              )}
              {assigned[j]!.map((i) => {
                const card = cards[i]!,
                  on = selected === i;
                const priority = card.priority === "high" ? 3 : card.priority === "normal" ? 2 : 1;
                return (
                  <View key={card.title} style={{ gap: 7 }}>
                    <Tap
                      label={"移动 " + card.title}
                      press={() => pick(on ? null : i)}
                      selected={on}
                      style={{
                        backgroundColor: on ? c.tint : c.bg,
                        borderColor: on ? c.accent : c.line,
                        borderWidth: 1,
                        borderRadius: 10,
                        padding: 12,
                        gap: 11,
                      }}
                    >
                      <View style={{ ...row, justifyContent: "space-between", gap: 4 }}>
                        <Text style={{ ...small(c), ...num, fontSize: 11.5 }}>
                          #{String(i + 1).padStart(2, "0")}
                        </Text>
                        {card.priority && (
                          <View
                            accessibilityLabel={["", "低优先级", "中优先级", "高优先级"][priority]}
                            style={{ flexDirection: "row", alignItems: "flex-end", gap: 2 }}
                          >
                            {[1, 2, 3].map((level) => (
                              <View
                                key={level}
                                style={{
                                  width: 3,
                                  height: 3 + level * 3,
                                  borderRadius: 1,
                                  backgroundColor:
                                    level > priority ? c.line : priority === 3 ? c.amber : c.muted,
                                }}
                              />
                            ))}
                          </View>
                        )}
                      </View>
                      <Text style={{ ...medium(c), fontWeight: "600" }}>{card.title}</Text>
                      {(card.tag || card.owner) && (
                        <View style={{ ...wrap, justifyContent: "space-between", gap: 6 }}>
                          {card.tag && (
                            <Text style={{ ...small(c), fontSize: 12, color: c.muted, fontWeight: "500" }}>
                              {card.tag}
                            </Text>
                          )}
                          {card.owner && <Person c={c} name={card.owner} i={people.indexOf(card.owner)} />}
                        </View>
                      )}
                    </Tap>
                    {on && (
                      <View style={{ ...wrap, gap: 5, paddingBottom: 5 }}>
                        {columns
                          .filter((to) => to !== col)
                          .map((to) => (
                            <Chip
                              key={to}
                              label={"→ " + to}
                              aria={"移至 " + to}
                              onPress={() => move(to)}
                              active
                              c={c}
                            />
                          ))}
                        <Chip c={c} label="取消" onPress={() => pick(null)} />
                      </View>
                    )}
                  </View>
                );
              })}
              {assigned[j]!.length === 0 && (
                <Text style={{ ...small(c), textAlign: "center", paddingVertical: 22 }}>暂无任务</Text>
              )}
            </View>
          );
        })}
      </View>
      {!focus && (
        <Text style={small(c)}>
          点选任务卡可更改所在列
          {Object.keys(value).length
            ? " · 已调整 " + cards.filter((card, i) => card.column !== current(i)).length + " 项"
            : ""}
        </Text>
      )}
    </View>
  );
}

function Timeline({ data, c, value, change, narrow }: Props<"timeline">) {
  const items = [...data.items].sort((a, b) => a.date.localeCompare(b.date));
  const [expanded, expand] = useState<string | null>(
    (items.find((item) => item.status === "active") ?? items[0])?.title ?? null,
  );
  const [pending, filter] = useState(false);
  const done = (item: (typeof items)[number]) =>
    value[item.title] ? value[item.title] === "已完成" : item.status === "done";
  const visible = items.filter((item) => !pending || !done(item));
  const count = items.filter(done).length;
  return (
    <View style={{ gap: 16 }}>
      <View style={row}>
        <Text style={{ ...medium(c), ...num }}>
          已完成 {count} / {items.length}
        </Text>
        <View style={{ ...flex, height: 5, borderRadius: 4, backgroundColor: c.line, maxWidth: 180 }}>
          <View
            style={{
              height: 5,
              borderRadius: 4,
              backgroundColor: c.good,
              width: pct((count * 100) / items.length),
            }}
          />
        </View>
        {!narrow && <View style={flex} />}
        <Chip
          c={c}
          label={pending ? "显示全部" : "只看未完成"}
          active={pending}
          onPress={() => filter(!pending)}
        />
      </View>
      <View>
        {visible.map((item, i) => {
          const open = item.title === expanded;
          const completed = done(item);
          const current = !completed && item.status === "active";
          const date =
            item.date.slice(0, 4) === items[0]!.date.slice(0, 4) ? chineseDay(item.date) : item.date;
          const tone = completed ? c.good : current ? c.accent : c.muted;
          const status = completed
            ? "已完成"
            : current
              ? "进行中"
              : value[item.title] === "待跟进"
                ? "待跟进"
                : "待开始";
          return (
            <View key={item.title} style={{ flexDirection: "row", gap: narrow ? 8 : 14 }}>
              {!narrow && <Text style={{ ...small(c), ...num, width: 82, paddingTop: 11 }}>{date}</Text>}
              <View style={{ width: 25, alignItems: "center" }}>
                {i > 0 && <View style={{ height: 20, backgroundColor: c.line, width: 1.5 }} />}
                {i === 0 && <View style={{ height: 20 }} />}
                {i < visible.length - 1 && (
                  <View
                    style={{
                      flex: 1,
                      width: 1.5,
                      backgroundColor: completed ? c.good : c.line,
                      opacity: completed ? 0.45 : 1,
                    }}
                  />
                )}
                <View
                  style={{
                    ...center,
                    position: "absolute",
                    top: 9,
                    width: 22,
                    height: 22,
                    borderRadius: 13,
                    borderWidth: current ? 1.5 : 1,
                    borderColor: completed ? c.good : current ? c.accent : c.line,
                    backgroundColor: completed ? c.good : current ? c.tint : c.bg,
                  }}
                >
                  {completed ? (
                    <Text style={{ color: c.dark ? c.bg : "#fff", fontSize: 13, fontWeight: "700" }}>✓</Text>
                  ) : (
                    <Dot color={current ? c.accent : c.line} size={8} />
                  )}
                </View>
              </View>
              <View style={{ ...flex, paddingBottom: i === visible.length - 1 ? 0 : 14 }}>
                <Tap
                  label={"查看节点 " + item.title}
                  selected={open}
                  press={() => expand(open ? null : item.title)}
                  style={{ ...row, minHeight: 40, paddingVertical: 6 }}
                >
                  <View style={flex}>
                    {narrow && <Text style={{ ...small(c), ...num }}>{date}</Text>}
                    <Text style={{ ...medium(c), fontWeight: "600" }}>{item.title}</Text>
                  </View>
                  <Text style={{ ...small(c), fontWeight: "500", color: tone }}>{status}</Text>
                  <Text style={{ fontSize: 15, color: c.muted }}>{open ? "⌃" : "⌄"}</Text>
                </Tap>
                {open && (
                  <View style={{ gap: 9, paddingVertical: 4 }}>
                    {item.detail && (
                      <Text style={{ ...small(c), fontSize: 13.5, lineHeight: 21 }}>{item.detail}</Text>
                    )}
                    <View style={{ ...wrap, justifyContent: "space-between" }}>
                      {item.owner && <Person c={c} name={item.owner} i={i} />}
                      <Chip
                        c={c}
                        label={completed ? "重新打开" : "标为完成"}
                        active={!completed}
                        onPress={() =>
                          change({
                            [item.title]: completed
                              ? item.status === "active"
                                ? "进行中"
                                : "待跟进"
                              : "已完成",
                          })
                        }
                      />
                    </View>
                  </View>
                )}
              </View>
            </View>
          );
        })}
        {!visible.length && (
          <Text style={{ ...medium(c), color: c.good, paddingVertical: 14 }}>所有节点均已完成</Text>
        )}
      </View>
    </View>
  );
}

function Form({ data, c, value, change, width, narrow }: Props<"form">) {
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
  });
  const [touched, touch] = useState<Set<string>>(() => new Set());
  const mark = (key: string) => touch((current) => new Set(current).add(key));
  const set = (label: string, next: string | number) => {
    const patch = { [label]: next };
    const nextValues = { ...value, ...patch };
    const filled = data.fields.some((f) => String(nextValues[f.label] ?? "").trim().length > 0);
    change({ ...patch, __invalid: formError(data, nextValues) || (filled ? "" : "请至少填写一项") });
  };
  const required = data.fields.filter((f) => f.required);
  const count = required.filter((f) => !fieldError(f, value[f.label])).length;
  const single = narrow || width < 510;
  return (
    <View style={{ gap: 16 }}>
      {required.length > 0 && (
        <View style={{ ...row, justifyContent: "space-between" }}>
          <Text style={small(c)}>
            必填项已完成 {count} / {required.length}
          </Text>
          <View style={{ width: 76, height: 4, borderRadius: 4, backgroundColor: c.line }}>
            <View
              style={{
                height: 4,
                borderRadius: 4,
                backgroundColor: c.good,
                width: pct((count * 100) / required.length),
              }}
            />
          </View>
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: 14,
          rowGap: 18,
          alignItems: "flex-start",
        }}
      >
        {data.fields.map((f) => {
          const raw = value[f.label];
          const current = typeof raw === "string" ? raw : "";
          const error = fieldError(f, raw);
          const show = !!error && (touched.has(f.label) || raw !== undefined);
          const opened = open === f.label;
          const focused = opened || editing === f.label;
          const frame: ViewStyle = {
            borderWidth: 1,
            borderColor: show ? c.bad : focused ? c.accent : c.line,
            borderRadius: 10,
            backgroundColor: c.bg,
            paddingHorizontal: 12,
            minHeight: 44,
          };
          const style: TextStyle = { fontSize: 14, lineHeight: 20, color: c.ink };
          const toggle = () => {
            if (opened) mark(f.label);
            if (f.type === "date" && validDate(current)) setMonth(current.slice(0, 7));
            setOpen(opened ? null : f.label);
          };
          return (
            <View
              key={f.label}
              style={{
                width: single || f.type === "textarea" ? "100%" : Math.floor((width - 16) / 2),
                gap: 7,
              }}
            >
              <View style={{ ...row, gap: 4 }}>
                <Text style={{ ...medium(c), flexShrink: 1, fontWeight: "600" }}>{f.label}</Text>
                {!f.required && <Text style={small(c)}> · 选填</Text>}
              </View>
              {f.type === "rating" ? (
                <View style={{ ...row, gap: 0, minHeight: 44 }}>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const on = typeof raw === "number" && star <= raw;
                    return (
                      <Tap
                        label={f.label + " " + star + " 星"}
                        key={star}
                        press={() => {
                          set(f.label, star);
                          setOpen(null);
                        }}
                        selected={star === raw}
                        style={{ ...center, ...flex, minHeight: 44, maxWidth: 46 }}
                      >
                        <Text
                          style={{
                            color: on ? (c.dark ? "#ffc573" : "#e78616") : c.muted,
                            fontSize: 27,
                            lineHeight: 34,
                          }}
                        >
                          {on ? "★" : "☆"}
                        </Text>
                      </Tap>
                    );
                  })}
                  {typeof raw === "number" && (
                    <Tap
                      label={"清除 " + f.label}
                      press={() => set(f.label, "")}
                      style={{ ...center, width: 32, height: 40 }}
                    >
                      <Text style={{ fontSize: 18, color: c.muted }}>×</Text>
                    </Tap>
                  )}
                </View>
              ) : f.type === "select" ? (
                <>
                  <Tap label={f.label} selected={opened} press={toggle} style={{ ...frame, ...row }}>
                    <Text style={{ ...style, ...flex, color: current ? c.ink : c.muted }}>
                      {current || "请选择"}
                    </Text>
                    <Text style={{ fontSize: 16, color: c.muted }}>{opened ? "⌃" : "⌄"}</Text>
                  </Tap>
                  {opened && (
                    <View
                      style={{
                        backgroundColor: c.bg,
                        borderColor: c.line,
                        borderWidth: 1,
                        borderRadius: 12,
                        padding: 5,
                      }}
                    >
                      {[...f.options, ...(!f.required && current ? [""] : [])].map((s) => (
                        <Tap
                          key={s}
                          label={s || "清空选择"}
                          press={() => {
                            set(f.label, s);
                            setOpen(null);
                            mark(f.label);
                          }}
                          selected={s === current}
                          style={{
                            ...row,
                            minHeight: 42,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            backgroundColor: s === current ? c.tint : c.bg,
                          }}
                        >
                          <Text style={{ ...style, ...flex, color: s === current ? c.accent : c.ink }}>
                            {s || "清空选择"}
                          </Text>
                          {s === current && <Text style={{ color: c.accent }}>✓</Text>}
                        </Tap>
                      ))}
                    </View>
                  )}
                </>
              ) : (
                <>
                  <View style={{ ...frame, ...row, paddingRight: f.type === "date" ? 4 : 12 }}>
                    <TextInput
                      accessibilityLabel={f.label}
                      value={current}
                      placeholderTextColor={c.muted}
                      placeholder={
                        f.type === "date" ? "YYYY-MM-DD" : f.type === "number" ? "请输入数值" : f.placeholder
                      }
                      maxLength={
                        f.type === "textarea" ? 500 : f.type === "date" ? 10 : f.type === "number" ? 24 : 120
                      }
                      keyboardType={f.type === "number" ? "numbers-and-punctuation" : "default"}
                      multiline={f.type === "textarea"}
                      onFocus={() => {
                        setEditing(f.label);
                        setOpen(null);
                      }}
                      onBlur={() => {
                        setEditing(null);
                        if (raw !== undefined) mark(f.label);
                      }}
                      onChangeText={(text) => set(f.label, text)}
                      style={{
                        ...style,
                        ...flex,
                        paddingVertical: 10,
                        minHeight: f.type === "textarea" ? 84 : 42,
                        textAlignVertical: f.type === "textarea" ? "top" : "center",
                        paddingHorizontal: 0,
                      }}
                    />
                    {f.type === "date" && (
                      <Tap
                        label={"打开日历 " + f.label}
                        selected={opened}
                        press={toggle}
                        style={{ ...center, width: 38, height: 40 }}
                      >
                        <View
                          style={{
                            borderWidth: 1.5,
                            borderRadius: 4,
                            width: 18,
                            height: 17,
                            borderColor: opened ? c.accent : c.muted,
                            paddingTop: 3,
                          }}
                        >
                          <View style={{ height: 1.5, backgroundColor: opened ? c.accent : c.muted }} />
                        </View>
                      </Tap>
                    )}
                  </View>
                  {opened && f.type === "date" && (
                    <Month
                      c={c}
                      narrow
                      month={month}
                      setMonth={setMonth}
                      focus={current}
                      pick={(date) => {
                        set(f.label, date);
                        mark(f.label);
                        setOpen(null);
                      }}
                    />
                  )}
                </>
              )}
              {show && (
                <Text accessibilityRole="alert" style={{ ...small(c), color: c.bad }}>
                  {error}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Decision({ data, c, value, change, width, narrow }: Props<"decision">) {
  const { ranking, weights, total, winners } = rankOptions(data, value);
  const leader = ranking[0]!;
  const recommendation = winners.length > 1 ? "并列推荐" : winners.length === 1 ? "综合推荐" : "暂无推荐";
  const update = (i: number, weight: number) => {
    const patch = Object.fromEntries(
      data.criteria.map((axis, j) => [axis.label, i === j ? weight : weights[j]!]),
    );
    const next = rankOptions(data, patch);
    change({ ...patch, 推荐方案: next.winners, __invalid: next.total ? "" : "请至少保留一项权重" });
  };
  const choose = (name: string) => {
    const patch = Object.fromEntries(data.criteria.map((axis, j) => [axis.label, weights[j]!]));
    change({ ...patch, 推荐方案: winners, 我的选择: name });
  };
  const stacked = narrow || width < Math.max(515, data.options.length * 65 + 280);
  return (
    <View style={{ gap: 18 }}>
      <View
        style={{
          ...row,
          justifyContent: "space-between",
          borderBottomWidth: 1,
          borderBottomColor: c.line,
          paddingBottom: 16,
        }}
      >
        <View style={{ ...flex, gap: 4 }}>
          <Text style={{ ...small(c), color: c.accent, fontWeight: "600" }}>{recommendation}</Text>
          <Text accessibilityLiveRegion="polite" style={{ ...title(c), fontSize: 19, lineHeight: 26 }}>
            {winners.join(" · ") || "请至少保留一项权重"}
          </Text>
          {winners.length === 1 && leader.detail && (
            <Text style={{ ...small(c), fontSize: 13, lineHeight: 20, color: c.ink }}>{leader.detail}</Text>
          )}
        </View>
        {total > 0 && (
          <View style={{ alignItems: "flex-end", gap: 1 }}>
            <Text
              style={{
                ...num,
                color: c.accent,
                fontWeight: "600",
                fontSize: stacked ? 25 : 30,
                letterSpacing: -1,
              }}
            >
              {leader.score.toFixed(2)}
            </Text>
            <Text style={small(c)}>满分 10</Text>
          </View>
        )}
      </View>
      <View style={{ gap: 12 }}>
        <Text style={{ ...medium(c), fontWeight: "600" }}>选择方案</Text>
        {ranking.map((option) => {
          const chosen = value["我的选择"] === option.title;
          const color = colorAt(c, option.index);
          return (
            <Tap
              key={option.title}
              label={"选择 " + option.title}
              selected={chosen}
              press={() => choose(option.title)}
              disabled={!total}
              style={{ ...row, minHeight: 44, gap: 10 }}
            >
              <View
                style={{
                  ...center,
                  width: 18,
                  height: 18,
                  borderRadius: 14,
                  borderColor: chosen ? c.accent : c.muted,
                  borderWidth: 1.5,
                }}
              >
                {chosen && <Dot color={c.accent} size={10} />}
              </View>
              <View style={{ ...flex, gap: 7 }}>
                <View style={{ ...row, justifyContent: "space-between" }}>
                  <Text
                    style={{
                      ...medium(c),
                      flexShrink: 1,
                      fontWeight: "600",
                      color: chosen ? c.accent : c.ink,
                    }}
                  >
                    {option.title}
                  </Text>
                  <Text style={{ ...medium(c), ...num, fontWeight: "600" }}>
                    {total ? option.score.toFixed(2) : "—"}
                  </Text>
                </View>
                <View style={{ height: 7, backgroundColor: c.soft, borderRadius: 5 }}>
                  <View
                    style={{
                      width: pct(option.score * 10),
                      height: 7,
                      backgroundColor: color,
                      borderRadius: 5,
                    }}
                  />
                </View>
                {chosen && option.detail && !(winners.length === 1 && winners[0] === option.title) && (
                  <Text style={small(c)}>{option.detail}</Text>
                )}
              </View>
            </Tap>
          );
        })}
      </View>
      <View style={{ gap: 10 }}>
        <View style={{ ...wrap, justifyContent: "space-between" }}>
          <Text style={{ ...medium(c), fontWeight: "600" }}>调整权重</Text>
          <Text style={small(c)}>各项满分 10 · 加权平均</Text>
        </View>
        <View style={wrap}>
          {data.options.map((o, i) => (
            <View key={o.title} style={{ ...row, gap: 5, maxWidth: "100%" }}>
              <Dot color={colorAt(c, i)} />
              <Text style={{ ...small(c), flexShrink: 1 }}>{o.title}</Text>
            </View>
          ))}
        </View>
        {data.criteria.map((axis, i) => {
          const n = weights[i]!;
          return (
            <View key={axis.label} style={{ ...line(c), paddingTop: 10, gap: 8 }}>
              <View style={row}>
                <View style={{ ...flex, gap: 5 }}>
                  <Text style={medium(c)}>{axis.label}</Text>
                  <View style={{ ...row, gap: 3, maxWidth: 190 }}>
                    {Array.from({ length: 10 }, (_, ix) => (
                      <View
                        key={ix}
                        style={{
                          flex: 1,
                          borderRadius: 2,
                          height: 5,
                          backgroundColor: ix < n ? c.accent : c.line,
                        }}
                      />
                    ))}
                  </View>
                </View>
                {!stacked && <Factors c={c} data={data} i={i} />}
                <Step
                  c={c}
                  label={"降低 " + axis.label + " 权重"}
                  icon="−"
                  disabled={n === 0}
                  action={() => update(i, n - 1)}
                />
                <Text style={{ ...medium(c), ...num, minWidth: 18, textAlign: "center" }}>{n}</Text>
                <Step
                  c={c}
                  label={"提高 " + axis.label + " 权重"}
                  icon="+"
                  disabled={n === 10}
                  action={() => update(i, n + 1)}
                />
              </View>
              {stacked && <Factors c={c} data={data} i={i} />}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Factors({ data, i, c }: { data: Plan<"decision">; i: number; c: Palette }) {
  return (
    <View style={{ ...wrap, gap: 8, marginHorizontal: 3 }}>
      {data.options.map((o, index) => (
        <View key={o.title} style={{ ...row, gap: 4, minWidth: 41 }}>
          <Dot color={colorAt(c, index)} size={6} />
          <Text
            accessibilityLabel={o.title + " " + o.scores[i] + " 分"}
            style={{ ...small(c), ...num, color: c.ink }}
          >
            {Number(o.scores[i]!.toFixed(2))}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function PlanningView({ data, ...props }: WidgetProps<Planning>) {
  switch (data.kind) {
    case "gantt":
      return <Gantt data={data} {...props} />;
    case "calendar":
      return <Calendar data={data} {...props} />;
    case "board":
      return <Board data={data} {...props} />;
    case "timeline":
      return <Timeline data={data} {...props} />;
    case "form":
      return <Form data={data} {...props} />;
    case "decision":
      return <Decision data={data} {...props} />;
  }
}
