import { useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { Palette } from "./kit";
import { axis, sampleAt, sampleCell, sampleX, span, type Brush, type Span } from "./chart-brush";

type Props = {
  children: ReactNode;
  brush: Brush;
  labels: string[];
  active: number;
  width: number;
  height: number;
  left: number;
  top: number;
  select: (index: number) => void;
  c: Palette;
};

type Drag = {
  pointer: number | string;
  startX: number;
  startY: number;
  origin: number;
  axis: ReturnType<typeof axis>;
};

// Keep in-progress gestures local, then update both bound controls in one
// transaction on release. Neither cancellation nor scrolling changes a value.
export function ChartSelector({
  children,
  brush,
  labels,
  active,
  width,
  height,
  left,
  top,
  select,
  c,
}: Props) {
  const count = labels.length;
  const last = count - 1;
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);
  const [preview, display] = useState<Span>();
  // Point picking lets a keyboard or assistive touch user select two endpoints.
  const [picking, pick] = useState(false);
  const [anchor, mark] = useState<number>();
  const selection = preview ?? span(brush.from, brush.to);
  const full = selection.from === 0 && selection.to === last;
  const sample = (x: number) => sampleAt(x, width, count);
  function commit({ from, to }: Span) {
    pick(false);
    mark(undefined);
    if (from !== brush.from || to !== brush.to) brush.onChange(from, to);
  }
  function tap(index: number) {
    if (!picking) select(index);
    else if (anchor === undefined) mark(index);
    else commit(span(anchor, index));
  }
  function begin(pointer: number | string, x: number, y: number, origin: number) {
    ignoreClick.current = false;
    drag.current = { pointer, startX: x, startY: y, origin, axis: "pending" };
  }
  function track(pointer: number | string, x: number, y: number, release = false) {
    const d = drag.current;
    if (!d || d.pointer !== pointer) return;
    const dx = x - d.startX;
    d.axis = axis(d.axis, dx, y - d.startY);
    if (release) {
      ignoreClick.current = d.axis !== "pending";
      drag.current = null;
      display(undefined);
    }
    if (d.axis === "brush") {
      const next = span(sample(d.origin), sample(d.origin + dx));
      if (release) commit(next);
      else display((prev) => (prev?.from === next.from && prev.to === next.to ? prev : next));
    } else if (release && d.axis === "pending" && Platform.OS !== "web") {
      tap(sample(d.origin));
    }
  }
  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    ignoreClick.current = true;
    display(undefined);
  }
  const status = preview
    ? null
    : picking
      ? anchor === undefined
        ? "点选起点"
        : "点选终点"
      : full
        ? "拖动框选"
        : null;
  const range =
    selection.from === selection.to
      ? labels[selection.from]
      : labels[selection.from] + " – " + labels[selection.to];
  const highlighted =
    preview ?? (anchor !== undefined ? span(anchor, anchor) : full ? undefined : selection);
  const single =
    highlighted && highlighted.from === highlighted.to
      ? sampleCell(highlighted.from, width, count)
      : undefined;
  const start = single?.left ?? sampleX(highlighted?.from ?? 0, width, count);
  const end = single ? single.left + single.width : sampleX(highlighted?.to ?? last, width, count);
  const area = { position: "absolute", left, top, width, height: height + 33 } as const;
  return (
    <View style={{ gap: 6 }}>
      {children}
      {highlighted && (
        <View pointerEvents="none" style={{ ...area, height }}>
          <View
            style={{
              position: "absolute",
              height,
              left: start,
              width: end - start,
              backgroundColor: c.accent,
              opacity: c.dark ? 0.14 : 0.09,
            }}
          />
          {[start, end].map((x, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                left: x - 0.75,
                width: 1.5,
                height,
                backgroundColor: c.accent,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View style={{ width: 6, height: 24, borderRadius: 4, backgroundColor: c.accent }} />
            </View>
          ))}
        </View>
      )}
      {Platform.OS === "web" ? (
        <div
          data-testid="chart-brush"
          style={{ ...area, touchAction: "pan-y pinch-zoom", userSelect: "none" }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              cancel();
              pick(false);
              mark(undefined);
            }
          }}
        >
          {labels.map((name, i) => {
            const cell = sampleCell(i, width, count);
            return (
              <button
                key={i}
                type="button"
                aria-label={"查看 " + name}
                aria-pressed={active === i}
                style={{
                  ...cell,
                  position: "absolute",
                  top: 0,
                  height: "100%",
                  border: 0,
                  margin: 0,
                  padding: 0,
                  background: "transparent",
                  cursor: "crosshair",
                  touchAction: "pan-y pinch-zoom",
                  outlineOffset: -2,
                }}
                onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  begin(
                    e.pointerId,
                    e.clientX,
                    e.clientY,
                    cell.left + e.clientX - e.currentTarget.getBoundingClientRect().left,
                  );
                }}
                onPointerMove={(e) => track(e.pointerId, e.clientX, e.clientY)}
                onPointerUp={(e) => track(e.pointerId, e.clientX, e.clientY, true)}
                onPointerCancel={cancel}
                onLostPointerCapture={cancel}
                onClick={(e) => {
                  if (e.detail === 0 || !ignoreClick.current) tap(i);
                }}
              />
            );
          })}
        </div>
      ) : (
        <View style={area} testID="chart-brush">
          {labels.map((name, i) => {
            const cell = sampleCell(i, width, count);
            return (
              <View
                key={i}
                accessible
                accessibilityLabel={"查看 " + name}
                accessibilityRole="button"
                accessibilityState={{ selected: active === i }}
                accessibilityActions={[{ name: "activate" }]}
                onAccessibilityAction={() => tap(i)}
                style={{ position: "absolute", top: 0, bottom: 0, ...cell }}
                onStartShouldSetResponder={() => true}
                onResponderGrant={({ nativeEvent: e }) =>
                  begin(e.identifier, e.pageX, e.pageY, cell.left + e.locationX)
                }
                onResponderMove={({ nativeEvent: e }) => track(e.identifier, e.pageX, e.pageY)}
                onResponderRelease={({ nativeEvent: e }) => track(e.identifier, e.pageX, e.pageY, true)}
                onResponderTerminationRequest={() => drag.current?.axis !== "brush"}
                onResponderTerminate={cancel}
              />
            );
          })}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Text
          testID="chart-interval"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
          style={{
            flex: 1,
            minWidth: 58,
            color: status ? c.muted : c.accent,
            fontSize: 13,
            fontVariant: ["tabular-nums"],
          }}
        >
          {status ?? (preview ? range : "选中 " + (selection.to - selection.from + 1) + " 项")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={picking ? "取消点选" : "点选区间"}
          onPress={() => {
            pick(!picking);
            mark(undefined);
          }}
          style={({ pressed }) => ({
            backgroundColor: pressed || picking ? c.tint : c.soft,
            minHeight: 36,
            justifyContent: "center",
            paddingHorizontal: 11,
            borderRadius: 11,
          })}
        >
          <Text style={{ color: c.accent, fontSize: 13, fontWeight: "500" }}>
            {picking ? "取消点选" : "点选区间"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="清空区间"
          disabled={full}
          accessibilityState={{ disabled: full }}
          onPress={() => commit(span(0, last))}
          style={({ pressed }) => ({
            opacity: full ? 0.55 : 1,
            minHeight: 36,
            justifyContent: "center",
            paddingHorizontal: 8,
            borderRadius: 11,
            backgroundColor: pressed ? c.tint : "transparent",
          })}
        >
          <Text style={{ color: full ? c.muted : c.accent, fontSize: 13 }}>清空</Text>
        </Pressable>
      </View>
    </View>
  );
}
