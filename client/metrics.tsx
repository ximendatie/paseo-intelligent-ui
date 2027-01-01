import { useId, useRef, useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import {
  metricAnswer,
  metricLabel as label,
  metricNumber as number,
  simulationControls,
  calculate,
  domain,
  intervals,
  pressKey,
  simulate,
  snap,
  type Metrics,
  type Plot,
} from "../shared/metrics";
import { Segments, type Palette, type WidgetProps } from "./kit";
import { pointInset, type Brush } from "./chart-brush";
import { ChartSelector } from "./chart-selector";

type Props<K extends Metrics["kind"]> = WidgetProps<Extract<Metrics, { kind: K }>>;
const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 10 };
const wrap: ViewStyle = { ...row, flexWrap: "wrap" };
const spread: ViewStyle = { ...row, justifyContent: "space-between" };
const numeric: TextStyle = { fontVariant: ["tabular-nums"] };
const strong = (c: Palette, size = 28): TextStyle => ({
  ...numeric,
  color: c.ink,
  fontSize: size,
  fontWeight: "600",
  letterSpacing: -0.45,
});
const small = (c: Palette): TextStyle => ({ color: c.muted, fontSize: 13, lineHeight: 19 });
const palette = (c: Palette, i: number) =>
  c.series[i] ?? ["#849244", "#d1665d", "#608693", "#b08470"][i - c.series.length] ?? c.accent;
const bounded = (raw: unknown, fallback: number, min: number, max: number) =>
  typeof raw === "number" && raw >= min && raw <= max ? raw : fallback;
function short(n: number) {
  const size = Math.abs(n);
  if (size >= 1e8) return number(n / 1e8, 2) + "亿";
  if (size >= 1e4) return number(n / 1e4, 2) + "万";
  if (size && size < 0.001) return n.toExponential(1);
  return number(n);
}

const dot = (color: string, dim = false) => (
  <View
    style={{
      width: 10,
      height: 10,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: color,
      backgroundColor: dim ? "transparent" : color,
    }}
  />
);

function Control({
  text,
  action,
  onPress,
  disabled,
  c,
}: {
  text: string;
  action: string;
  onPress: () => void;
  disabled?: boolean;
  c: Palette;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={action}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={({ pressed }) => ({
        width: 40,
        height: 42,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.34 : 1,
        backgroundColor: pressed ? c.tint : c.soft,
        borderRadius: 12,
      })}
    >
      <Text style={{ fontSize: 22, lineHeight: 26, color: c.ink }}>{text}</Text>
    </Pressable>
  );
}

type RangeProps = {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  c: Palette;
};
export function Range(props: RangeProps) {
  const [focused, setFocused] = useState(false);
  const { label: name, unit, value, min, max, step, onChange, c } = props;
  const fraction = (value - min) / (max - min);
  const update = (next: number) => onChange(snap(next, props));
  const changeBy = (direction: number) => update(value + direction * step);
  const readout = label(value, unit, 8);
  return (
    <View style={{ gap: 2 }}>
      <View style={spread}>
        <Text style={{ ...small(c), flexShrink: 1, color: c.ink, fontSize: 14 }}>{name}</Text>
        <Text style={{ ...strong(c, 16), maxWidth: "70%", color: c.accent }}>{readout}</Text>
      </View>
      <View style={{ ...row, gap: 14 }}>
        <Control
          c={c}
          text="−"
          action={"减少 " + name}
          disabled={value <= min}
          onPress={() => changeBy(-1)}
        />
        <View style={{ flex: 1, minWidth: 30, height: 44, justifyContent: "center" }}>
          <View pointerEvents="none" style={{ height: 6, borderRadius: 3, backgroundColor: c.line }}>
            <View
              style={{
                width: `${fraction * 100}%`,
                backgroundColor: c.accent,
                height: 6,
                borderRadius: 3,
              }}
            />
            <View
              style={{
                position: "absolute",
                left: `${fraction * 100}%`,
                marginLeft: -10,
                top: -7,
                width: 20,
                height: 20,
                borderRadius: 10,
                backgroundColor: focused ? c.accent : c.bg,
                borderColor: c.accent,
                borderWidth: 4,
              }}
            />
          </View>
          {Platform.OS === "web" ? (
            <input
              type="range"
              min={min}
              max={max}
              value={value}
              step="any"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              aria-label={name}
              aria-valuetext={readout}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: 44,
                margin: 0,
                opacity: 0,
                cursor: "pointer",
              }}
              onKeyDown={(event) => {
                const key = event.key;
                if (["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"].includes(key)) {
                  event.preventDefault();
                  changeBy(key === "ArrowRight" || key === "ArrowUp" ? 1 : -1);
                }
              }}
              onChange={(event) => update(Number(event.currentTarget.value))}
            />
          ) : (
            <TouchRange {...props} update={update} />
          )}
        </View>
        <Control
          c={c}
          text="+"
          action={"增加 " + name}
          disabled={value >= max}
          onPress={() => changeBy(1)}
        />
      </View>
    </View>
  );
}

function TouchRange({
  min,
  max,
  value,
  label,
  step,
  update,
}: RangeProps & { update: (n: number) => void }) {
  const length = useRef(0);
  const move = (x: number) => {
    if (length.current > 0) update(min + ((max - min) * x) / length.current);
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) =>
        update(value + (e.nativeEvent.actionName === "increment" ? step : -step))
      }
      accessibilityValue={{ min, max, now: value }}
      style={{ position: "absolute", left: 0, right: 0, top: 0, height: 44 }}
      onLayout={(e) => {
        length.current = e.nativeEvent.layout.width;
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => move(e.nativeEvent.locationX)}
      onResponderMove={(e) => move(e.nativeEvent.locationX)}
    />
  );
}

type Point = { x: number; y: number };
function polyline(points: Point[]) {
  // Limit each tangent by the smaller adjacent slope so curves never overshoot the samples.
  const tangent = points.map((p, i) => {
    const before = p.y - (points[i - 1]?.y ?? p.y);
    const after = (points[i + 1]?.y ?? p.y) - p.y;
    if (!i) return after;
    if (i === points.length - 1) return before;
    return before * after <= 0 ? 0 : Math.sign(after) * Math.min(Math.abs(before), Math.abs(after));
  });
  return points
    .map(({ x, y }, i) => {
      const prev = points[i - 1];
      if (!prev) return "M" + x + " " + y;
      const dx = (x - prev.x) / 3;
      return (
        "C" +
        (prev.x + dx) +
        " " +
        (prev.y + tangent[i - 1]! / 3) +
        " " +
        (x - dx) +
        " " +
        (y - tangent[i]! / 3) +
        " " +
        x +
        " " +
        y
      );
    })
    .join(" ");
}

type LinesProps = {
  c: Palette;
  paths: { points: Point[]; color: string }[];
  width: number;
  height: number;
  active: number;
};
function Lines({ c, paths, width, height, active }: LinesProps) {
  const grad = "area" + useId().replace(/[^\w]/g, "");
  const main = paths[0]!;
  const x = main.points[active]!.x;
  if (Platform.OS === "web")
    return (
      <svg
        width={width}
        height={height}
        aria-hidden="true"
        style={{ position: "absolute", overflow: "visible" }}
      >
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={main.color} stopOpacity={0.19} />
            <stop offset="100%" stopColor={main.color} stopOpacity={0.008} />
          </linearGradient>
        </defs>
        <path
          d={
            polyline(main.points) +
            " L" +
            main.points.at(-1)!.x +
            " " +
            height +
            " L" +
            main.points[0]!.x +
            " " +
            height +
            " Z"
          }
          fill={"url(#" + grad + ")"}
        />
        <line x1={x} x2={x} y1={0} y2={height} stroke={c.muted} opacity={0.5} strokeDasharray="3 4" />
        {paths.map(({ color, points }, i) => (
          <path
            key={i}
            d={polyline(points)}
            fill="none"
            stroke={color}
            strokeWidth={i === 0 ? 3 : 2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {paths.map(({ color, points }, i) => (
          <g key={i}>
            <circle cx={x} cy={points[active]!.y} r={9} fill={color} opacity={0.16} />
            <circle cx={x} cy={points[active]!.y} r={5.2} fill={color} stroke={c.bg} strokeWidth={2.2} />
          </g>
        ))}
      </svg>
    );
  return (
    <>
      <View
        style={{ position: "absolute", left: x, top: 0, width: 1, height, backgroundColor: c.line }}
      />
      {paths.map(({ color, points }) =>
        points.map((p, i) => {
          const prev = points[i - 1];
          if (!prev) return null;
          const dx = p.x - prev.x,
            dy = p.y - prev.y,
            length = Math.hypot(dx, dy);
          return (
            <View
              key={i}
              style={{
                position: "absolute",
                width: length + 1,
                height: 3,
                borderRadius: 2,
                left: (prev.x + p.x - length) / 2,
                top: (prev.y + p.y - 3) / 2,
                backgroundColor: color,
                transform: [{ rotate: Math.atan2(dy, dx) + "rad" }],
              }}
            />
          );
        }),
      )}
      {paths.map(({ color, points }, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            left: x - 6,
            top: points[active]!.y - 6,
            width: 12,
            height: 12,
            borderRadius: 6,
            borderColor: c.bg,
            borderWidth: 2,
            backgroundColor: color,
          }}
        />
      ))}
    </>
  );
}

type PlotProps = {
  kind: Plot["kind"];
  labels: string[];
  series: (Plot["series"][number] & { color: string })[];
  width: number;
  height: number;
  c: Palette;
  active: number;
  stacked?: boolean;
  select: (i: number) => void;
  brush?: Brush;
};
export function Graph({
  kind,
  labels,
  series,
  width,
  height,
  c,
  active,
  stacked = false,
  select,
  brush,
}: PlotProps) {
  const bar = kind === "bar";
  const steps = intervals(series, stacked);
  const scale = domain(
    steps.flat().map((s) => s.to),
    bar,
  );
  const tickLabels = scale.ticks.map(short);
  const gutter = Math.min(width * 0.26, Math.max(...tickLabels.map((s) => s.length)) * 7.6 + 14);
  const w = Math.max(30, width - gutter - 5);
  const n = labels.length;
  const band = bar ? w / n : (w - 2 * pointInset) / (n - 1);
  const x = (i: number) => (bar ? (i + 0.5) * band : i * band + pointInset);
  const y = (value: number) => (height * (scale.max - value)) / (scale.max - scale.min);
  const block = Math.min(76, band * 0.72);
  const gap = Math.min(4, block * 0.04);
  const size = stacked ? block : (block + gap) / series.length - gap;
  const pitch = brush && labels.every((s) => s.length <= 4) ? 43 : 58;
  const totalLabels = Math.max(2, Math.min(n, bar ? Math.floor(w / 39) : Math.floor(w / pitch) + 1));
  const indices = Array.from({ length: totalLabels }, (_, i) =>
    Math.round((i * (n - 1)) / (totalLabels - 1)),
  );
  const labelWidth = Math.min(80, w / totalLabels);
  const top = 11;
  const plot = (
    <View style={{ marginLeft: gutter, marginTop: top, height: height + 33, width: w }}>
      {scale.ticks.map((tick, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={{
            position: "absolute",
            top: y(tick),
            width: w,
            height: 1,
            backgroundColor: c.line,
            opacity: tick === 0 ? 1 : 0.85,
          }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              ...numeric,
              color: c.muted,
              fontSize: 11.5,
              lineHeight: 16,
              position: "absolute",
              left: -gutter,
              width: gutter - 9,
              top: -8,
              textAlign: "right",
            }}
          >
            {tickLabels[i]}
          </Text>
        </View>
      ))}
      {bar ? (
        <>
          <View
            style={{
              position: "absolute",
              left: active * band + 1,
              width: band - 2,
              height,
              backgroundColor: c.tint,
              borderRadius: 9,
              opacity: 0.55,
            }}
          />
          {steps.map((parts, index) =>
            parts.map(({ from, to }, i) => {
              if (to === from) return null;
              const radius = Math.min(5, size / 3, Math.abs(y(to) - y(from)) / 2);
              const round = stacked && index < series.length - 1 ? 0 : radius;
              return (
                <View
                  key={i}
                  style={{
                    position: "absolute",
                    top: Math.min(y(from), y(to)),
                    left: x(i) - block / 2 + (stacked ? 0 : index * (size + gap)),
                    width: size,
                    height: Math.max(0.5, Math.abs(y(to) - y(from))),
                    opacity: i === active ? 1 : 0.81,
                    backgroundColor: series[index]!.color,
                    borderTopLeftRadius: to > from ? round : 0,
                    borderTopRightRadius: to > from ? round : 0,
                    borderBottomLeftRadius: to < from ? round : 0,
                    borderBottomRightRadius: to < from ? round : 0,
                  }}
                />
              );
            }),
          )}
        </>
      ) : (
        <Lines
          c={c}
          width={w}
          height={height}
          active={active}
          paths={series.map((s) => ({
            color: s.color,
            points: s.values.map((value, i) => ({ x: x(i), y: y(value) })),
          }))}
        />
      )}
      {indices.map((i) => (
        <Text
          key={i}
          numberOfLines={1}
          style={{
            position: "absolute",
            top: height + 12,
            left: Math.max(0, Math.min(w - labelWidth, x(i) - labelWidth / 2)),
            width: labelWidth,
            textAlign: bar ? "center" : i === 0 ? "left" : i === n - 1 ? "right" : "center",
            color: active === i ? c.ink : c.muted,
            fontSize: 12,
            fontWeight: active === i ? "600" : "400",
          }}
        >
          {labels[i]}
        </Text>
      ))}
      {(bar || !brush) &&
        labels.map((name, i) => {
          const left = i === 0 ? 0 : x(i) - band / 2;
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={"查看 " + name}
              accessibilityState={{ selected: active === i }}
              aria-pressed={active === i}
              onPress={() => select(i)}
              style={{
                backgroundColor: "transparent",
                position: "absolute",
                top: -7,
                height: height + 40,
                left,
                width: (i === n - 1 ? w : x(i) + band / 2) - left,
              }}
            />
          );
        })}
    </View>
  );
  return !bar && brush ? (
    <ChartSelector
      key={JSON.stringify(labels)}
      {...{ brush, labels, active, select, height, c, top }}
      width={w}
      left={gutter}
    >
      {plot}
    </ChartSelector>
  ) : (
    plot
  );
}

function PlotView({ data, c, narrow, width, value, change }: Props<"bar" | "line">) {
  const stored = value["显示序列"];
  const all = data.series.map((s, i) => ({ ...s, color: palette(c, i) }));
  const active = Math.max(
    0,
    data.labels.indexOf(String(value["选中"] ?? data.labels[data.focus ?? data.labels.length - 1])),
  );
  const enabled = Array.isArray(stored) ? all.filter((s) => stored.includes(s.name)) : all;
  const shown = enabled.length ? enabled : all;
  const stacked = data.kind === "bar" && value["排列"] === "堆叠";
  const select = (i: number, next = shown, stack = stacked) =>
    change(
      metricAnswer(data, {
        选中: data.labels[i]!,
        显示序列: next.map((s) => s.name),
        排列: stack ? "堆叠" : "分组",
      }),
    );
  return (
    <View style={{ gap: 12 }}>
      <View style={spread}>
        <Text style={{ ...small(c), fontWeight: "500", flexShrink: 1 }}>{data.labels[active]}</Text>
        {data.kind === "bar" && all.length > 1 && (
          <Segments
            items={["分组", "堆叠"]}
            current={stacked ? "堆叠" : "分组"}
            c={c}
            onChange={(mode) => select(active, shown, mode === "堆叠")}
          />
        )}
      </View>
      <View style={{ ...wrap, columnGap: narrow ? 20 : 34, rowGap: 10 }}>
        {all.map((s) => {
          const on = shown.includes(s);
          return (
            <Pressable
              key={s.name}
              accessibilityRole="button"
              accessibilityLabel={"切换 " + s.name}
              accessibilityState={{ selected: on, disabled: all.length === 1 }}
              aria-pressed={on}
              disabled={all.length === 1}
              onPress={() => {
                const next = all.filter((e) => (e === s ? !on : shown.includes(e)));
                select(active, next.length ? next : all);
              }}
              style={{ gap: 4, maxWidth: "100%", minHeight: 44, opacity: on ? 1 : 0.55 }}
            >
              <View style={{ ...row, gap: 6 }}>
                {dot(s.color, !on)}
                <Text numberOfLines={1} style={{ ...small(c), flexShrink: 1 }}>
                  {s.name}
                </Text>
              </View>
              <Text style={{ ...strong(c, narrow ? 21 : 25), color: on ? c.ink : c.muted }}>
                {number(s.values[active]!)}
                <Text style={small(c)}> {data.unit}</Text>
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Graph
        c={c}
        width={width}
        active={active}
        kind={data.kind}
        labels={data.labels}
        series={shown}
        height={narrow ? 176 : 206}
        stacked={stacked}
        select={(i) => select(i)}
      />
    </View>
  );
}

type Arc = { from: number; span: number; color: string; thickness: number };
// Degrees start at twelve o'clock and increase clockwise.
function Ring({
  arcs,
  size,
  radius,
  target,
}: {
  arcs: Arc[];
  size: number;
  radius: number;
  target?: number;
}) {
  const mid = size / 2,
    circumference = 2 * Math.PI * radius;
  const mark = (angle: number, r: number) => ({
    x: mid + Math.sin((angle * Math.PI) / 180) * r,
    y: mid - Math.cos((angle * Math.PI) / 180) * r,
  });
  const point = target === undefined ? null : mark(target, radius);
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {Platform.OS === "web" ? (
        <svg width={size} height={size} aria-hidden="true">
          {arcs.map(
            ({ from, span, color, thickness }, i) =>
              span > 0 && (
                <circle
                  key={i}
                  cx={mid}
                  cy={mid}
                  r={radius}
                  fill="none"
                  stroke={color}
                  strokeWidth={thickness}
                  strokeLinecap={point ? "round" : "butt"}
                  strokeDasharray={(circumference * span) / 360 + " " + circumference}
                  transform={"rotate(" + (from - 90) + " " + mid + " " + mid + ")"}
                />
              ),
          )}
        </svg>
      ) : (
        arcs.map(({ from, span, color, thickness }) => {
          const n = Math.ceil(span / 2.4);
          return Array.from({ length: n }, (_, i) => {
            const angle = from + ((i + 0.5) * span) / n,
              p = mark(angle, radius);
            const width = ((((radius + thickness / 2) * span) / n) * Math.PI) / 180 + 0.8;
            return (
              <View
                key={i}
                style={{
                  position: "absolute",
                  width,
                  height: thickness,
                  left: p.x - width / 2,
                  top: p.y - thickness / 2,
                  backgroundColor: color,
                  transform: [{ rotate: angle + "deg" }],
                }}
              />
            );
          });
        })
      )}
      {point && (
        <View
          style={{
            position: "absolute",
            left: point.x - 2.5,
            top: point.y - 15,
            width: 5,
            height: 30,
            borderRadius: 3,
            borderColor: "#fff",
            borderWidth: 1,
            backgroundColor: "#162440",
            transform: [{ rotate: target + "deg" }],
          }}
        />
      )}
    </View>
  );
}

function Pie({ data, c, width, narrow, value, change }: Props<"pie">) {
  const total = data.slices.reduce((sum, s) => sum + s.value, 0);
  const picked = data.slices.findIndex((s) => s.name === value["分类"]);
  const size = Math.min(242, narrow ? Math.min(204, width) : width * 0.42);
  const thickness = size * 0.146;
  let angle = 0;
  const slices = data.slices.map((s, i) => {
    const percent = (100 * s.value) / total;
    const span = 3.6 * percent,
      gap = span === 360 ? 0 : Math.min(span * 0.22, 1.75);
    const start = angle;
    angle += span;
    const arc = {
      from: start + gap / 2,
      span: span - gap,
      color: palette(c, i),
      thickness: thickness + (picked === i ? 8 : 0),
    };
    return { ...s, percent, start, span, arc };
  });
  const current = slices[picked];
  const select = (i: number) => {
    const slice = slices[i];
    if (!slice) return;
    change(metricAnswer(data, { 分类: slice.name }));
  };
  return (
    <View
      style={{
        ...row,
        flexDirection: narrow ? "column" : "row",
        gap: narrow ? 12 : 26,
        alignItems: "center",
      }}
    >
      <Pressable
        accessibilityLabel="选择环形图分项"
        accessibilityRole="imagebutton"
        onPress={(e) => {
          const mouse = e.nativeEvent as unknown as MouseEvent;
          const dx = (Platform.OS === "web" ? mouse.offsetX : e.nativeEvent.locationX) - size / 2;
          const dy = (Platform.OS === "web" ? mouse.offsetY : e.nativeEvent.locationY) - size / 2;
          if (Math.hypot(dx, dy) < size * 0.25 || Math.hypot(dx, dy) > size / 2) return;
          const a = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
          select(slices.findIndex((s) => s.start + s.span > a));
        }}
      >
        <Ring size={size} radius={size / 2 - thickness / 2 - 7} arcs={slices.map((s) => s.arc)} />
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: size * 0.21,
            right: size * 0.21,
            justifyContent: "center",
            alignItems: "center",
            gap: 3,
          }}
        >
          <Text numberOfLines={1} style={small(c)}>
            {current?.name ?? "合计"}
          </Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={strong(c, size * 0.124)}>
            {current ? label(current.percent, "%", 1) : short(total)}
          </Text>
          <Text numberOfLines={1} style={small(c)}>
            {current ? label(current.value, data.unit) : data.unit}
          </Text>
        </View>
      </Pressable>
      <View style={{ gap: 2, ...(narrow ? { alignSelf: "stretch" } : { flex: 1 }) }}>
        {slices.map((s, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={"选择 " + s.name}
            accessibilityState={{ selected: picked === i }}
            aria-pressed={picked === i}
            onPress={() => select(i)}
            style={({ pressed }) => ({
              ...row,
              minHeight: 44,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 12,
              backgroundColor: picked === i ? c.tint : pressed ? c.soft : "transparent",
            })}
          >
            {dot(s.arc.color)}
            <Text style={{ fontSize: 14, color: c.ink, flex: 1 }}>{s.name}</Text>
            <Text numberOfLines={1} style={{ ...strong(c, 15), maxWidth: "38%" }}>
              {number(s.value)}
            </Text>
            <Text style={{ ...small(c), ...numeric, width: 51, textAlign: "right" }}>
              {label(s.percent, "%", 1)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Gauge({ data, c, width, narrow, value, change }: Props<"gauge">) {
  const size = Math.min(narrow ? 218 : 240, narrow ? width : width * 0.43);
  const target = bounded(value["目标值"], data.target, data.min, data.max);
  const fraction = (n: number) => (n - data.min) / (data.max - data.min);
  const angle = (n: number) => -126 + 252 * fraction(n);
  const difference = (data.value - target) * (data.direction === "atMost" ? -1 : 1);
  const status = difference >= 0 ? "已达标" : "未达标";
  const tone = difference >= 0 ? c.good : c.accent;
  const w = size * 0.087;
  return (
    <View style={{ ...row, flexDirection: narrow ? "column" : "row", gap: narrow ? 14 : 28 }}>
      <View style={{ width: size, height: size * 0.91 }}>
        <Ring
          size={size}
          radius={size / 2 - w / 2 - 9}
          target={angle(target)}
          arcs={[
            { from: -126, span: 252, color: c.line, thickness: w },
            { from: -126, span: 252 * fraction(data.value), color: tone, thickness: w },
          ]}
        />
        <View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: size * 0.1,
            right: size * 0.1,
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
          }}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit style={strong(c, size * 0.15)}>
            {label(data.value, data.unit)}
          </Text>
          <Text style={{ fontSize: 14, fontWeight: "600", color: tone }}>{status}</Text>
        </View>
        <View
          style={{ ...spread, position: "absolute", left: size * 0.09, right: size * 0.09, bottom: 0 }}
        >
          <Text style={small(c)}>{short(data.min)}</Text>
          <Text style={small(c)}>{short(data.max)}</Text>
        </View>
      </View>
      <View style={{ gap: 18, ...(narrow ? { alignSelf: "stretch" } : { flex: 1 }) }}>
        <View style={{ gap: 5 }}>
          <Text style={small(c)}>{data.direction === "atMost" ? "目标上限" : "目标下限"}</Text>
          <Text style={strong(c, 24)}>
            {(data.direction === "atMost" ? "≤ " : "≥ ") + label(target, data.unit)}
          </Text>
          <Text style={small(c)}>
            {difference === 0
              ? "刚好达到目标"
              : (data.value > target ? "高于目标 " : "低于目标 ") +
                label(Math.abs(difference), data.unit === "%" ? "个百分点" : data.unit)}
          </Text>
        </View>
        <Range
          {...data}
          c={c}
          label="调整目标"
          value={target}
          onChange={(v) => change(metricAnswer(data, { 目标值: v }))}
        />
      </View>
    </View>
  );
}

function Slider({ data, c, value, change }: Props<"slider">) {
  const n = bounded(value["取值"], data.value, data.min, data.max);
  const rate = data.rate,
    base = data.base ?? 0;
  const output = (v: number) =>
    rate === undefined ? label(v, data.unit, 8) : label(base + rate * v, data.outputUnit, 6);
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 5 }}>
        <Text style={small(c)}>{rate === undefined ? data.label : (data.outputLabel ?? "计算结果")}</Text>
        <Text style={strong(c, 34)}>{output(n)}</Text>
        {rate !== undefined && (
          <Text style={small(c)}>
            {base ? number(base) + " + " : ""}
            {number(rate)} × {number(n)}
          </Text>
        )}
      </View>
      <Range {...data} c={c} value={n} onChange={(v) => change(metricAnswer(data, { 取值: v }))} />
      <View style={{ ...spread, marginTop: -16, marginHorizontal: 54 }}>
        <Text style={small(c)}>{short(data.min)}</Text>
        <Text style={small(c)}>{short(data.max)}</Text>
      </View>
    </View>
  );
}

const keypad = [
  ["C", "⌫", "%", "÷"],
  ["7", "8", "9", "×"],
  ["4", "5", "6", "−"],
  ["1", "2", "3", "+"],
  ["±", "0", ".", "="],
];
function Calculator({ data, c, narrow, value, change, width }: Props<"calculator">) {
  const precision = data.precision ?? 2;
  const initial = (data.value ?? 0).toFixed(8).replace(/\.?0+$/, "");
  const saved = value["算式"];
  const expression = typeof saved === "string" ? saved : initial;
  const result = calculate(expression, precision);
  const press = (key: string) => {
    const text = pressKey(saved === undefined && /[\d.]/.test(key) ? "0" : expression, key, precision);
    const answer = calculate(text, precision);
    change(
      typeof answer === "number"
        ? { ...metricAnswer(data, { 算式: text }), __invalid: "" }
        : { 算式: text, 结果: answer, __invalid: answer },
    );
  };
  const side = width >= 550;
  const hint = (
    <Text style={{ ...small(c), marginTop: 4 }}>
      先乘除后加减，结果最多保留 {precision} 位小数。% 将前一个数除以 100。
    </Text>
  );
  return (
    <View style={{ gap: side ? 30 : 8, flexDirection: side ? "row" : "column" }}>
      <View
        style={{
          gap: side ? 18 : 8,
          justifyContent: "center",
          ...(side ? { flex: 1 } : { paddingBottom: 10 }),
        }}
      >
        <Text style={{ ...small(c), ...numeric, fontSize: 15, textAlign: side ? "left" : "right" }}>
          {saved === undefined ? "初始值" : expression}
        </Text>
        <Text
          style={{
            ...strong(c, typeof result === "number" ? (narrow ? 30 : 36) : 24),
            textAlign: side ? "left" : "right",
          }}
          adjustsFontSizeToFit
        >
          {typeof result === "number" ? number(result, precision) : result}
          <Text style={small(c)}>{typeof result === "number" && data.unit ? " " + data.unit : ""}</Text>
        </Text>
        {side && hint}
      </View>
      <View style={{ gap: 8, ...(side ? { flex: 1.5 } : {}) }}>
        {keypad.map((keys, i) => (
          <View key={i} style={{ ...row, gap: 8 }}>
            {keys.map((key, j) => {
              const main = key === "=",
                math = j === 3;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={key}
                  onPress={() => press(key)}
                  style={({ pressed }) => ({
                    flex: 1,
                    minHeight: 48,
                    justifyContent: "center",
                    alignItems: "center",
                    borderRadius: 15,
                    backgroundColor: main ? c.accent : math ? c.tint : c.soft,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Text
                    style={{
                      fontWeight: "500",
                      fontSize: 20,
                      color: main ? c.bg : key === "C" ? c.bad : math ? c.accent : c.ink,
                    }}
                  >
                    {key}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {!side && hint}
    </View>
  );
}

function Simulation({ data, c, width, narrow, value, change }: Props<"simulation">) {
  const controls = simulationControls(data);
  const maxInitial = controls[0].max,
    maxMonthly = controls[1].max;
  const initial = bounded(value["初始投入"], data.initial, 0, maxInitial);
  const monthly = bounded(value["每月追加"], data.monthly, 0, maxMonthly);
  const years = Math.round(bounded(value["年数"], data.years, 1, 40));
  const annualRate = bounded(value["年增长率"], data.annualRate, -20, 20);
  const unit = data.unit ?? "元";
  const state = { 初始投入: initial, 每月追加: monthly, 年数: years, 年增长率: annualRate };
  const { balances, deposits } = simulate({ initial, monthly, years, annualRate });
  const active = Math.round(bounded(value["查看年份"], years, 0, years));
  const update = (patch: Partial<typeof state>, focus?: number) => {
    const next = { ...state, ...patch };
    const y = focus ?? next.年数;
    change(metricAnswer(data, { ...next, 查看年份: y }));
  };
  return (
    <View style={{ gap: 18 }}>
      <View style={{ ...wrap, columnGap: 30 }}>
        {[
          [balances[active]!, "模拟余额"],
          [deposits[active]!, "累计投入"],
        ].map(([v, title], i) => (
          <View key={i} style={{ gap: 5, maxWidth: "100%" }}>
            <View style={{ ...row, gap: 6 }}>
              {dot(palette(c, i))}
              <Text style={small(c)}>
                {title} · {active ? active + " 年末" : "起点"}
              </Text>
            </View>
            <Text style={strong(c, narrow ? 20 : 25)}>{label(Number(v), unit, 0)}</Text>
          </View>
        ))}
      </View>
      <Graph
        kind="line"
        labels={balances.map((_, i) => (i ? i + " 年" : "起点"))}
        series={[
          { name: "模拟余额", values: balances, color: palette(c, 0) },
          { name: "累计投入", values: deposits, color: palette(c, 1) },
        ]}
        width={width}
        height={narrow ? 144 : 170}
        c={c}
        active={active}
        select={(i) => update({}, i)}
      />
      <View style={{ ...wrap, columnGap: 30, rowGap: 12 }}>
        {controls.map((item) => (
          <View key={item.name} style={{ width: narrow ? "100%" : Math.floor((width - 30) / 2) }}>
            <Range
              {...item}
              label={item.name}
              value={state[item.name]}
              c={c}
              onChange={(v) => update({ [item.name]: v })}
            />
          </View>
        ))}
      </View>
      <Text style={small(c)}>
        每月末追加，按年增长率 ÷ 12 逐月计息。固定增长率仅供情景模拟，未计费用。
      </Text>
    </View>
  );
}

export function MetricsView(props: WidgetProps<Metrics>) {
  const { data } = props;
  switch (data.kind) {
    case "line":
    case "bar":
      return <PlotView {...props} data={data} />;
    case "pie":
      return <Pie {...props} data={data} />;
    case "gauge":
      return <Gauge {...props} data={data} />;
    case "slider":
      return <Slider {...props} data={data} />;
    case "calculator":
      return <Calculator {...props} data={data} />;
    case "simulation":
      return <Simulation {...props} data={data} />;
  }
}
