import { useRef, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { dayIndex, isoDate } from "../shared/dates";
import type { Palette } from "./kit";
import { axis } from "./chart-brush";

type DateInput = { label: string; min: string; max: string; value: string };
type Shared = { c: Palette; width: number; change: (id: string, value: string) => void };
type Task = { label: string; start: string; end: string };
const row: ViewStyle = { flexDirection: "row", alignItems: "center" };
const spread: ViewStyle = { ...row, justifyContent: "space-between", gap: 8, flexWrap: "wrap" };
const center: ViewStyle = { justifyContent: "center", alignItems: "center" };
const num: TextStyle = { fontVariant: ["tabular-nums"] };
const title = (c: Palette): TextStyle => ({
  color: c.ink,
  fontSize: 16,
  lineHeight: 24,
  fontWeight: "600",
});
const caption = (c: Palette): TextStyle => ({ ...num, color: c.muted, fontSize: 13, lineHeight: 19 });
const percent = (v: number): `${number}%` => `${v * 100}%`;
const short = (s: string) => Number(s.slice(5, 7)) + "/" + Number(s.slice(8));
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const weekday = (date: string) => (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;

function Step({
  id,
  c,
  label,
  glyph,
  disabled,
  onPress,
}: {
  id: string;
  c: Palette;
  label: string;
  glyph: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={2}
      style={({ pressed }) => ({
        ...center,
        width: 38,
        height: 36,
        borderRadius: 11,
        backgroundColor: pressed ? c.tint : c.soft,
        opacity: disabled ? 0.44 : 1,
      })}
    >
      <Text style={{ fontSize: 21, lineHeight: 25, color: c.ink }}>{glyph}</Text>
    </Pressable>
  );
}

const monthNumber = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
const monthName = (n: number) => Math.floor(n / 12) + "-" + String((n % 12) + 1).padStart(2, "0");
function weeksInMonth(month: number) {
  const year = Math.floor(month / 12);
  const last = new Date(Date.UTC(year, (month % 12) + 1, 0)).getUTCDate();
  return Math.ceil((weekday(monthName(month) + "-01") + last) / 7);
}

export function DatePicker({
  node,
  value,
  until,
  width,
  c,
  change,
}: Shared & {
  node: DateInput & { id: string };
  value: string;
  until?: string;
}) {
  const min = monthNumber(node.min),
    max = monthNumber(node.max);
  const [browse, setBrowse] = useState({ selected: value, month: monthNumber(value) });
  // A drag on a linked schedule, reset or plan swap must reveal the new selection.
  if (browse.selected !== value) setBrowse({ selected: value, month: monthNumber(value) });
  const month = Math.min(max, Math.max(min, browse.month));
  const head = monthName(month) + "-01";
  const first = dayIndex(head) - weekday(head);
  const prefix = "date-" + node.id;
  // Keep equal heights when a bound date crosses into a six-week month.
  const weeks =
    max - min > 3
      ? 6
      : Math.max(5, ...Array.from({ length: max - min + 1 }, (_, i) => weeksInMonth(min + i)));
  const cell = Math.max(26, Math.min(34, Math.floor(width / 7) - 3));
  const minDay = dayIndex(node.min),
    maxDay = dayIndex(node.max);
  const dateNumber = dayIndex(value);
  const end = until ? dayIndex(until) : dateNumber + 1;
  return (
    <View testID={prefix} style={{ gap: 8 }}>
      <View style={spread}>
        <Text style={title(c)}>{node.label}</Text>
        <Text
          testID={prefix + "-value"}
          style={{ ...caption(c), fontSize: 14, color: c.accent, fontWeight: "600" }}
        >
          {Number(value.slice(5, 7))} 月 {Number(value.slice(8))} 日 · 周{weekdays[weekday(value)]}
        </Text>
      </View>
      <View style={spread}>
        <Text style={{ ...num, color: c.ink, fontWeight: "500", fontSize: 14 }}>
          {Math.floor(month / 12)} 年 {(month % 12) + 1} 月
        </Text>
        <View style={{ ...row, gap: 6 }}>
          <Step
            id={prefix + "-prev"}
            c={c}
            label={node.label + " 上个月"}
            glyph="‹"
            disabled={month <= min}
            onPress={() => setBrowse({ selected: value, month: month - 1 })}
          />
          <Step
            id={prefix + "-next"}
            c={c}
            label={node.label + " 下个月"}
            glyph="›"
            disabled={month >= max}
            onPress={() => setBrowse({ selected: value, month: month + 1 })}
          />
        </View>
      </View>
      <View style={row}>
        {weekdays.map((w) => (
          <Text key={w} style={{ ...caption(c), flex: 1, textAlign: "center" }}>
            {w}
          </Text>
        ))}
      </View>
      <View>
        {Array.from({ length: weeks }, (_, week) => (
          <View key={week} style={row}>
            {weekdays.map((w, d) => {
              const day = first + 7 * week + d;
              const active = day === dateNumber;
              const valid = day >= minDay && day <= maxDay;
              // Keep adjacent-month dates selectable; don't construct unsupported years.
              const stamp = new Date(day * 86400000);
              if (stamp.getUTCFullYear() < 1000 || stamp.getUTCFullYear() > 9999)
                return <View key={w} style={{ flex: 1, height: 40 }} />;
              const date = isoDate(day);
              const other = stamp.getUTCMonth() !== month % 12;
              const included = day >= dateNumber && day < end;
              const text = other && (valid || included) ? short(date) : String(stamp.getUTCDate());
              const radius = cell / 2;
              const left = day === dateNumber || d === 0 ? radius : 0;
              const right = day === end - 1 || d === 6 ? radius : 0;
              return (
                <Pressable
                  key={date}
                  testID={prefix + "-" + date}
                  accessibilityRole="button"
                  accessibilityLabel={node.label + " " + date}
                  accessibilityState={{ disabled: !valid, selected: active }}
                  aria-pressed={active}
                  disabled={!valid}
                  onPress={() => {
                    setBrowse({ selected: date, month: monthNumber(date) });
                    change(node.id, date);
                  }}
                  style={({ pressed }) => ({
                    ...center,
                    flex: 1,
                    minWidth: 0,
                    height: 40,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  {included && (
                    <View
                      pointerEvents="none"
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        height: cell,
                        borderTopLeftRadius: left,
                        borderBottomLeftRadius: left,
                        borderTopRightRadius: right,
                        borderBottomRightRadius: right,
                        backgroundColor: c.tint,
                      }}
                    />
                  )}
                  <View
                    style={{
                      ...center,
                      width: cell,
                      height: cell,
                      borderRadius: radius,
                      backgroundColor: active ? c.accent : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        ...num,
                        fontWeight: active ? "600" : valid ? "500" : "400",
                        color: active ? c.bg : valid ? c.accent : c.muted,
                        opacity: valid || included ? 1 : other ? 0.36 : 0.68,
                        fontSize: text.length > 2 ? 11 : 14,
                      }}
                    >
                      {text}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

type Bound = { id: string; label: string; day: number; low: number; high: number };
type Edge = "start" | "end";
type Move = (bound: Bound, day: number) => void;
type Preview = { id: string; day: number };
type Drag = {
  x: number;
  y: number;
  pointer: number | string;
  axis: ReturnType<typeof axis>;
};

function Grip({
  bound,
  edge,
  id,
  dual,
  width,
  span,
  c,
  move,
  display,
  barWidth,
}: {
  bound: Bound;
  edge: Edge;
  id: string;
  dual: boolean;
  width: number;
  span: number;
  c: Palette;
  move: Move;
  display: (value?: Preview) => void;
  barWidth: number;
}) {
  // Only preview the linked bars during a gesture. A canceled drag or a vertical
  // scroll cannot change a draft or invalidate an already open confirmation.
  const drag = useRef<Drag | null>(null);
  const [held, hold] = useState(false);
  function begin(pointer: number | string, x: number, y: number) {
    drag.current = { x, y, pointer, axis: "pending" };
    hold(true);
  }
  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    display(undefined);
    hold(false);
  }
  function slide(pointer: number | string, x: number, y: number, release = false) {
    const d = drag.current;
    if (!d || d.pointer !== pointer) return;
    const dx = x - d.x;
    d.axis = axis(d.axis, dx, y - d.y);
    if (release) cancel();
    if (d.axis !== "brush" || width <= 0) return;
    // The track is stable even when the bar shrinks under the pointer.
    const next = Math.max(bound.low, Math.min(bound.high, bound.day + Math.round((dx * span) / width)));
    if (release) move(bound, next);
    else display({ id: bound.id, day: next });
  }
  const label = bound.label;
  const value = isoDate(bound.day);
  const box = {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: dual && edge === "end" ? "60%" : 0,
    right: dual && edge === "start" ? "40%" : 0,
  } as const;
  const handle = barWidth >= (dual ? 38 : 20) && (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 15,
        [edge === "start" ? "left" : "right"]: 7,
        ...row,
        gap: 2,
        opacity: held ? 1 : 0.82,
      }}
    >
      {[1, 2].map((k) => (
        <View key={k} style={{ backgroundColor: c.bg, borderRadius: 1, width: 1.5, height: 12 }} />
      ))}
    </View>
  );
  if (Platform.OS === "web")
    return (
      <div
        data-testid={id}
        role="slider"
        aria-label={label}
        aria-valuemin={bound.low}
        aria-valuemax={bound.high}
        aria-valuenow={bound.day}
        aria-valuetext={value}
        tabIndex={0}
        style={{
          ...box,
          touchAction: "pan-y pinch-zoom",
          cursor: "ew-resize",
          userSelect: "none",
          borderRadius: 7,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          begin(e.pointerId, e.clientX, e.clientY);
        }}
        onPointerMove={(e) => slide(e.pointerId, e.clientX, e.clientY)}
        onPointerUp={(e) => slide(e.pointerId, e.clientX, e.clientY, true)}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onBlur={cancel}
        onKeyDown={(e) => {
          cancel();
          const keys: Record<string, number> = {
            ArrowLeft: bound.day - 1,
            ArrowRight: bound.day + 1,
            ArrowUp: bound.day + 1,
            ArrowDown: bound.day - 1,
            Home: bound.low,
            End: bound.high,
          };
          if (!Object.hasOwn(keys, e.key)) return;
          e.preventDefault();
          move(bound, keys[e.key]!);
        }}
      >
        {handle}
      </div>
    );
  return (
    <View
      style={box}
      testID={id}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: bound.low, max: bound.high, now: bound.day, text: value }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) =>
        move(bound, bound.day + (e.nativeEvent.actionName === "increment" ? 1 : -1))
      }
      onStartShouldSetResponder={() => true}
      onResponderGrant={({ nativeEvent: e }) => begin(e.identifier, e.pageX, e.pageY)}
      onResponderMove={({ nativeEvent: e }) => slide(e.identifier, e.pageX, e.pageY)}
      onResponderRelease={({ nativeEvent: e }) => slide(e.identifier, e.pageX, e.pageY, true)}
      onResponderTerminationRequest={() => drag.current?.axis !== "brush"}
      onResponderTerminate={cancel}
    >
      {handle}
    </View>
  );
}

export function Schedule({
  node,
  dates,
  width,
  c,
  change,
}: Shared & {
  node: { id: string; label: string; rows: Task[] };
  dates: Record<string, DateInput>;
}) {
  const prefix = "schedule-" + node.id;
  const [preview, show] = useState<Preview>();
  function display(next?: Preview) {
    show((prev) => (prev?.id === next?.id && prev?.day === next?.day ? prev : next));
  }
  const dayOf = (s: string) => (preview?.id === s ? preview.day : dayIndex(dates[s]?.value ?? s));
  const boundFor = (s: string): Bound | undefined => {
    const date = dates[s];
    if (!date || date.min === date.max) return;
    return {
      id: s,
      label: date.label,
      day: dayIndex(date.value),
      low: dayIndex(date.min),
      high: dayIndex(date.max),
    };
  };
  const rows = node.rows.map((task, i) => {
    const start = boundFor(task.start),
      end = boundFor(task.end);
    // The shared schema checks disjoint endpoint ranges before rendering.
    const from = dayOf(task.start),
      to = dayOf(task.end);
    return { task, id: prefix + "-" + i, start, end, from, to };
  });
  const first = Math.min(...rows.map((r) => r.start?.low ?? r.from));
  const last = Math.max(...rows.map((r) => r.end?.high ?? r.to));
  const span = last - first;
  let tickCount = Math.min(span, 6);
  while (tickCount > 1 && (width * Math.floor(span / tickCount)) / span < 56) tickCount--;

  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => Math.round((i * span) / tickCount));
  const move: Move = (bound, day) => {
    const next = Math.max(bound.low, Math.min(bound.high, day));
    if (next !== bound.day) change(bound.id, isoDate(next));
  };
  // A single date can anchor multiple bars. Provide one accessible stepper for that date.
  const controls = new Map<string, { bound: Bound; id: string }>();
  for (const r of rows) {
    for (const edge of ["start", "end"] as const) {
      const date = r[edge];
      if (!date) continue;
      if (!controls.has(date.id)) controls.set(date.id, { bound: date, id: r.id + "-" + edge });
    }
  }
  return (
    <View testID={prefix} style={{ gap: 12 }}>
      <View style={spread}>
        <Text style={title(c)}>{node.label}</Text>
        {controls.size > 0 && <Text style={caption(c)}>拖动色条调整日期</Text>}
      </View>
      <View style={{ gap: 7 }}>
        <View style={{ height: 19 }}>
          {ticks.map((t, i) => (
            <Text
              key={t}
              style={{
                ...caption(c),
                fontSize: 12,
                position: "absolute",
                ...(i === 0
                  ? { left: 0 }
                  : i === tickCount
                    ? { right: 0 }
                    : { width: 46, left: percent(t / span), marginLeft: -23, textAlign: "center" }),
              }}
            >
              {short(isoDate(first + t))}
            </Text>
          ))}
        </View>
        {rows.map(({ task, id, start, end, from, to }, i) => {
          const linked = !!(start || end);
          const hue = linked ? c.accent : (c.series[i % c.series.length] ?? c.muted);
          const barWidth = (width * (to - from)) / span;
          return (
            <View key={id} testID={id}>
              <View style={spread}>
                <Text style={{ color: c.ink, fontSize: 14, lineHeight: 20, fontWeight: "500" }}>
                  {task.label}
                </Text>
                <Text
                  testID={id + "-summary"}
                  style={{ ...caption(c), color: linked ? c.accent : c.muted }}
                >
                  {short(isoDate(from))} – {short(isoDate(to))} · {to - from} 天
                </Text>
              </View>
              <View testID={id + "-track"} style={{ height: 42, justifyContent: "center" }}>
                <View style={{ height: 22, borderRadius: 6, backgroundColor: c.soft }} />
                {ticks.slice(1, -1).map((t) => (
                  <View
                    key={t}
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: percent(t / span),
                      top: 10,
                      height: 22,
                      width: 1,
                      backgroundColor: c.line,
                    }}
                  />
                ))}
                <View
                  testID={id + "-bar"}
                  style={{
                    position: "absolute",
                    left: percent((from - first) / span),
                    width: percent((to - from) / span),
                    height: 42,
                    justifyContent: "center",
                  }}
                >
                  <View
                    pointerEvents="none"
                    style={{
                      height: 22,
                      backgroundColor: hue,
                      borderRadius: 6,
                      opacity: linked ? 1 : c.dark ? 0.56 : 0.46,
                    }}
                  />
                  {(["start", "end"] as const).map((edge) => {
                    const date = edge === "start" ? start : end;
                    return (
                      date && (
                        <Grip
                          key={edge}
                          bound={date}
                          edge={edge}
                          id={id + "-" + edge}
                          dual={!!start && !!end}
                          width={width}
                          span={span}
                          c={c}
                          move={move}
                          display={display}
                          barWidth={barWidth}
                        />
                      )
                    );
                  })}
                </View>
              </View>
            </View>
          );
        })}
      </View>
      {Array.from(controls.values()).map(({ bound, id }) => (
        <View key={id} style={{ ...spread, borderTopWidth: 1, borderColor: c.line, paddingTop: 10 }}>
          <Text style={{ ...caption(c), flex: 1, color: c.ink }}>
            {bound.label}
            {"   "}
            <Text style={{ color: c.accent, fontWeight: "600" }}>{short(isoDate(dayOf(bound.id)))}</Text>
          </Text>
          <View style={{ ...row, gap: 6 }}>
            <Step
              c={c}
              label={bound.label + " 提前一天"}
              id={id + "-minus"}
              glyph="−"
              disabled={bound.day <= bound.low}
              onPress={() => move(bound, bound.day - 1)}
            />
            <Step
              c={c}
              label={bound.label + " 推迟一天"}
              id={id + "-plus"}
              glyph="+"
              disabled={bound.day >= bound.high}
              onPress={() => move(bound, bound.day + 1)}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
