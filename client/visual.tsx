import { useMemo, useRef, useState } from "react";
import { Image, Platform, Pressable, Text, View, type ViewStyle } from "react-native";
import { HtmlFrame } from "@getpaseo/plugin/client/ui";
import { distanceKm, projection, type Place, type Visual } from "../shared/visual";
import { Btn, Segments, palette, type WidgetProps, type Palette } from "./kit";
import { photos } from "./photos";
import * as atlas from "./atlas";

type Props<K extends Visual["kind"]> = WidgetProps<Extract<Visual, { kind: K }>>;
const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 10 };
const spread: ViewStyle = { ...row, justifyContent: "space-between", flexWrap: "wrap" };
const center: ViewStyle = { alignItems: "center", justifyContent: "center" };
const fill: ViewStyle = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 };
const mask: ViewStyle = {
  backgroundColor: "rgba(7,15,27,.60)",
  borderRadius: 22,
  paddingHorizontal: 12,
  paddingVertical: 7,
};
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const height = (width: number) => clamp(Math.round(width * 0.57), 175, 370);

function Picture({ image, label, fit = false }: { image: string; label: string; fit?: boolean }) {
  const [error, setError] = useState<string>();
  const uri = Object.hasOwn(photos, image) ? photos[image] : image;
  if (error === uri)
    return (
      <View style={{ ...fill, ...center, backgroundColor: "#e9edf1" }}>
        <Text style={{ color: "#49586e" }}>图片无法读取</Text>
      </View>
    );
  return (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      resizeMode={fit ? "contain" : "cover"}
      onError={() => setError(uri)}
      style={{ width: "100%", height: "100%" }}
    />
  );
}
function Article({ data, c, width, value, change }: Props<"article">) {
  const expanded = !!value.全文,
    full = !!value.显示全图;
  const label = full ? "恢复裁切" : "查看全图";
  return (
    <View style={{ gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => change({ 显示全图: !full })}
        style={{
          height: full ? clamp(width * 0.75, 300, 580) : height(width),
          borderRadius: 16,
          overflow: "hidden",
          backgroundColor: full ? "#101216" : c.soft,
        }}
      >
        <Picture image={data.image} label={data.caption ?? data.title} fit={full} />
        <View style={{ ...mask, position: "absolute", bottom: 12, right: 12 }}>
          <Text style={{ fontSize: 13, color: "#fff", fontWeight: "500" }}>{label}</Text>
        </View>
      </Pressable>
      <Text selectable style={{ fontSize: 16, lineHeight: 26, color: c.ink }}>
        {data.description}
      </Text>
      {expanded && data.body && (
        <Text selectable style={{ fontSize: 15, lineHeight: 25, color: c.ink }}>
          {data.body}
        </Text>
      )}
      <View style={spread}>
        {data.caption && (
          <Text style={{ fontSize: 13, color: c.muted, flexShrink: 1 }}>{data.caption}</Text>
        )}
        {data.body && (
          <Btn
            c={c}
            label={expanded ? "收起正文" : "阅读全文"}
            onPress={() => change({ 全文: !expanded })}
          />
        )}
      </View>
    </View>
  );
}

function Carousel({ data, c, width, value, change }: Props<"carousel">) {
  const { slides } = data;
  const index = Math.max(
    0,
    slides.findIndex((s) => s.title === value.当前照片),
  );
  const current = slides[index]!;
  const select = (i: number) => change({ 当前照片: slides[(i + slides.length) % slides.length]!.title });
  const start = useRef({ x: 0, y: 0 });
  return (
    <View style={{ gap: 12 }}>
      <View
        style={{ height: height(width), borderRadius: 16, overflow: "hidden", backgroundColor: c.soft }}
      >
        <Picture image={current.image} label={current.title} />
        <View
          style={fill}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => {
            start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          }}
          onResponderRelease={(e) => {
            const dx = e.nativeEvent.pageX - start.current.x,
              dy = e.nativeEvent.pageY - start.current.y;
            if (Math.abs(dx) > Math.max(28, Math.abs(dy) * 1.4)) select(index + (dx < 0 ? 1 : -1));
          }}
        />
        {([-1, 1] as const).map((d) => (
          <Pressable
            key={d}
            accessibilityRole="button"
            accessibilityLabel={d < 0 ? "上一张" : "下一张"}
            onPress={() => select(index + d)}
            style={({ pressed }) => ({
              ...center,
              position: "absolute",
              top: "50%",
              marginTop: -21,
              width: 42,
              height: 42,
              ...(d < 0 ? { left: 10 } : { right: 10 }),
              borderRadius: 22,
              backgroundColor: pressed ? "#fff" : "rgba(255,255,255,.87)",
            })}
          >
            <View
              style={{
                width: 11,
                height: 11,
                marginLeft: -3 * d,
                borderRightWidth: 2,
                borderTopWidth: 2,
                borderColor: "#171f28",
                transform: [{ rotate: d < 0 ? "-135deg" : "45deg" }],
              }}
            />
          </Pressable>
        ))}
        <View style={{ position: "absolute", bottom: 12, right: 12, ...mask }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: "#fff", fontVariant: ["tabular-nums"] }}>
            {index + 1} / {slides.length}
          </Text>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>{current.title}</Text>
        {current.description && (
          <Text style={{ fontSize: 14, lineHeight: 21, color: c.muted }}>{current.description}</Text>
        )}
      </View>
      <View style={{ ...row, gap: 6, flexWrap: "wrap" }}>
        {slides.map((s, i) => (
          <Pressable
            key={s.title}
            accessibilityRole="button"
            accessibilityLabel={"切换至 " + s.title}
            accessibilityState={{ selected: i === index }}
            onPress={() => select(i)}
            style={{
              width: clamp((width - 12) / 3, 60, 82),
              height: 52,
              borderWidth: 2,
              borderColor: i === index ? c.accent : "transparent",
              padding: 2,
              borderRadius: 12,
            }}
          >
            <View style={{ flex: 1, borderRadius: 8, overflow: "hidden", backgroundColor: c.soft }}>
              <Picture image={s.image} label={s.title} />
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Compare({ data, c, width, narrow, value, change }: Props<"compare">) {
  const view = value.对比方式 === "并排" ? "并排" : "滑动";
  const percent = clamp(Number(value.分割位置) || 50, 4, 96);
  const update = (v: number) => change({ 分割位置: clamp(Math.round(v), 4, 96) });
  const sides = [data.left, data.right];
  const h = height(width);
  return (
    <View style={{ gap: 12 }}>
      {view === "并排" ? (
        <View style={{ ...row, gap: 8 }}>
          {sides.map((s, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: Math.max(146, width * 0.34),
                borderRadius: 14,
                overflow: "hidden",
                backgroundColor: c.soft,
              }}
            >
              <Picture image={s.image} label={s.title} />
            </View>
          ))}
        </View>
      ) : (
        <View
          style={{
            width: "100%",
            height: h,
            borderRadius: 16,
            overflow: "hidden",
            backgroundColor: c.soft,
          }}
        >
          <Picture image={data.right.image} label={data.right.title} />
          <View
            style={{
              ...fill,
              right: undefined,
              width: (percent + "%") as `${number}%`,
              overflow: "hidden",
            }}
          >
            <View style={{ width, height: h }}>
              <Picture image={data.left.image} label={data.left.title} />
            </View>
          </View>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: (percent + "%") as `${number}%`,
              marginLeft: -1,
              height: h,
              width: 2,
              backgroundColor: "#fff",
              ...center,
            }}
          >
            <View style={{ ...center, width: 40, height: 40, borderRadius: 22, backgroundColor: "#fff" }}>
              <Text style={{ color: "#132335", fontSize: 20, fontWeight: "600" }}>↔</Text>
            </View>
          </View>
          {Platform.OS === "web" ? (
            <input
              type="range"
              aria-label="图片分割位置"
              min={0}
              max={100}
              value={percent}
              onChange={(e) => update(e.currentTarget.valueAsNumber)}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                margin: 0,
                opacity: 0,
                cursor: "ew-resize",
                touchAction: "pan-y",
              }}
            />
          ) : (
            <View
              style={fill}
              accessibilityRole="adjustable"
              accessibilityLabel="图片分割位置"
              accessibilityValue={{ min: 4, max: 96, now: percent }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={(e) =>
                update(percent + (e.nativeEvent.actionName === "increment" ? 5 : -5))
              }
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => update((e.nativeEvent.locationX * 100) / width)}
              onResponderMove={(e) => update((e.nativeEvent.locationX * 100) / width)}
            />
          )}
        </View>
      )}
      <View style={{ ...row, alignItems: "flex-start", gap: narrow ? 10 : 24 }}>
        {sides.map((s, i) => (
          <View key={i} style={{ flex: 1, gap: 5 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: "600", color: c.ink }}>
              {s.title}
            </Text>
            {s.description && (
              <Text style={{ fontSize: 14, lineHeight: 21, color: c.muted }}>{s.description}</Text>
            )}
          </View>
        ))}
      </View>
      <View style={spread}>
        <Segments
          c={c}
          items={["滑动", "并排"]}
          current={view}
          onChange={(mode) => change({ 对比方式: mode })}
        />
        {view === "滑动" && (
          <Btn c={c} label="居中" onPress={() => update(50)} disabled={percent === 50} />
        )}
      </View>
    </View>
  );
}

type XY = { x: number; y: number };
type Shape = { points: XY[]; west: number; east: number; south: number; north: number };
type Projection = ReturnType<typeof projection>;
const digits = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
const decoded = new Map<keyof typeof atlas, Shape[]>();

function geometry(layer: keyof typeof atlas) {
  const cache = decoded.get(layer);
  if (cache) return cache;
  const shapes = atlas[layer].split(".").map((code) => {
    let pos = 0;
    function delta() {
      let bits = 0,
        shift = 0;
      while (pos < code.length) {
        const v = digits.indexOf(code[pos++]!);
        bits |= (v & 31) << shift;
        if (v < 32) break;
        shift += 5;
      }
      return bits & 1 ? -(bits + 1) / 2 : bits / 2;
    }
    const points: XY[] = [];
    let x = 0,
      y = 0,
      west = 180,
      east = -180,
      south = 90,
      north = -90;
    while (pos < code.length) {
      x += delta();
      y += delta();
      points.push({ x: x / 100, y: y / 100 });
      west = Math.min(west, x / 100);
      east = Math.max(east, x / 100);
      south = Math.min(south, y / 100);
      north = Math.max(north, y / 100);
    }
    return { points, west, east, south, north };
  });
  decoded.set(layer, shapes);
  return shapes;
}

const precision = (v: number) => Math.round(v * 10) / 10;
function outline(layer: keyof typeof atlas, p: Projection, w: number, h: number) {
  const paths: string[] = [];
  for (const shape of geometry(layer)) {
    if (p.y(shape.north) > h || p.y(shape.south) < 0) continue;
    const shift = 360 * Math.round((p.lon - (shape.west + shape.east) / 2) / 360);
    for (const offset of [shift - 360, shift, shift + 360]) {
      if (p.x(shape.west + offset) > w || p.x(shape.east + offset) < 0) continue;
      let d = "",
        px = Infinity,
        py = Infinity;
      for (const point of shape.points) {
        const x = precision(p.x(point.x + offset)),
          y = precision(p.y(point.y));
        if (Math.abs(x - px) + Math.abs(y - py) < 0.5) continue;
        d += (d ? "L" : "M") + x + " " + y;
        px = x;
        py = y;
      }
      paths.push(d + (layer === "river" || layer === "streams" || layer === "roads" ? "" : "Z"));
    }
  }
  return paths.join("");
}

function layers(p: Projection, width: number, height: number, dark: boolean, route: boolean) {
  const water = dark ? "#163549" : "#c4e3f4",
    land = dark ? "#304a41" : "#ddeddb",
    city = dark ? "#465650" : "#f5f7eb";
  const result = [
    { d: "M0 0H" + width + "V" + height + "H0Z", fill: water },
    {
      d: outline("land", p, width, height),
      fill: land,
      stroke: dark ? "#3b5f5d" : "#a8ccc6",
      weight: 0.9,
    },
    { d: outline("urban", p, width, height), fill: city },
    { d: outline("lake", p, width, height), fill: water },
    {
      d: outline("river", p, width, height),
      fill: "none",
      stroke: dark ? "#41747e" : "#acd6ea",
      weight: 1.2,
    },
  ];
  if (p.dx > 12) {
    const roads = outline("roads", p, width, height);
    const thick = clamp(p.dx / 95, 0.62, 1.65);
    result.push(
      {
        d: outline("streams", p, width, height),
        fill: "none",
        stroke: dark ? "#357594" : "#9ecfe3",
        weight: 1.3,
      },
      { d: roads, fill: "none", stroke: dark ? "#46585c" : "#d4dbc4", weight: thick + 1 },
      { d: roads, fill: "none", stroke: dark ? "#78877e" : "#ffffff", weight: thick },
    );
  }
  if (route) {
    const d = p.coordinates
      .map(({ x, y }, i) => (i ? "L" : "M") + precision(x) + " " + precision(y))
      .join("");
    result.push(
      { d, fill: "none", stroke: dark ? "#12392f" : "#ffffff", weight: 7 },
      { d, fill: "none", stroke: palette(dark).accent, weight: 3.5 },
    );
  }
  return result;
}

// Geometry and colors are generated locally. Model text is always drawn using
// React Native labels outside the vector markup, never interpolated into HTML.
function Basemap({
  p,
  width,
  height,
  route,
  dark,
}: {
  p: Projection;
  width: number;
  height: number;
  route: boolean;
  dark: boolean;
}) {
  const shapes = useMemo(() => layers(p, width, height, dark, route), [p, width, height, dark, route]);
  if (Platform.OS === "web")
    return (
      <svg
        viewBox={"0 0 " + width + " " + height}
        width="100%"
        height="100%"
        aria-hidden="true"
        style={{ display: "block" }}
      >
        {shapes.map((s, i) => (
          <path
            key={i}
            d={s.d}
            fill={s.fill}
            fillRule="evenodd"
            stroke={s.stroke}
            strokeWidth={s.weight}
            strokeLinejoin="round"
          />
        ))}
      </svg>
    );
  const html =
    '<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    " " +
    height +
    '">' +
    shapes
      .map(
        (s) =>
          '<path d="' +
          s.d +
          '" fill-rule="evenodd" fill="' +
          s.fill +
          '" stroke="' +
          (s.stroke ?? "none") +
          '" stroke-width="' +
          (s.weight ?? 0) +
          '" stroke-linejoin="round"/>',
      )
      .join("") +
    "</svg>";
  return <HtmlFrame html={html} autoHeight={false} height={height} scrollEnabled={false} />;
}

function latitude(v: number, pos: string, neg: string) {
  return Math.abs(v).toFixed(3) + "° " + (v < 0 ? neg : pos);
}
function locationText(p: Place) {
  return latitude(p.lat, "N", "S") + "   " + latitude(p.lng, "E", "W");
}
function distanceText(n: number) {
  return n < 1
    ? Math.round(n * 1000) + " 米"
    : n.toLocaleString("zh-CN", { maximumFractionDigits: n < 10 ? 1 : 0 }) + " 公里";
}
// Small context labels at approximate city centers. Keep the user's own pins
// and the active route unobscured even when the viewport shrinks.
const cities = [
  ["名古屋", 136.9, 35.183],
  ["长野", 138.195, 36.649],
  ["大阪", 135.502, 34.694],
  ["静冈", 138.383, 34.976],
  ["滨松", 137.728, 34.711],
] as const;
function ContextCities({
  p,
  width,
  height,
  route,
  dark,
}: {
  p: Projection;
  width: number;
  height: number;
  route: boolean;
  dark: boolean;
}) {
  if (p.dx < 30) return null;
  const used: XY[] = [];
  return (
    <View style={fill} pointerEvents="none">
      {cities.map(([name, lng, lat]) => {
        const x = p.x(lng),
          y = p.y(lat);
        if (
          x < 26 ||
          x > width - 26 ||
          y < 18 ||
          y > height - 35 ||
          (y < 78 && (x < 120 || x > width - 92))
        )
          return null;
        if (used.some((q) => Math.abs(q.x - x) < 55 && Math.abs(q.y - y) < 40)) return null;
        if (
          p.coordinates.some((q, i) => {
            if (Math.abs(x - q.x) < 58 && Math.abs(y - q.y) < 72) return true;
            const b = p.coordinates[i + 1];
            if (!route || !b) return false;
            const dx = b.x - q.x,
              dy = b.y - q.y;
            const t = clamp(((x - q.x) * dx + (y - q.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
            return Math.hypot(x - q.x - t * dx, y - q.y - t * dy) < 23;
          })
        )
          return null;
        used.push({ x, y });
        const ink = dark ? "#d1e0e3" : "#46625b";
        return (
          <View
            key={name}
            style={{
              position: "absolute",
              left: x - 25,
              top: y - 3,
              width: 50,
              alignItems: "center",
              gap: 2,
            }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 4,
                borderColor: ink,
                borderWidth: 1.5,
                backgroundColor: dark ? "#203a44" : "#fff",
              }}
            />
            <Text style={{ fontSize: 11.5, lineHeight: 16, color: ink, fontWeight: "500" }}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}
function ZoomKey({
  c,
  label,
  symbol,
  press,
  disabled,
}: {
  c: Palette;
  label: string;
  symbol: string;
  press: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      onPress={press}
      disabled={disabled}
      style={({ pressed }) => ({
        ...center,
        width: 40,
        height: 40,
        backgroundColor: pressed ? c.tint : c.bg,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Text style={{ fontSize: 22, color: c.ink, lineHeight: 24 }}>{symbol}</Text>
    </Pressable>
  );
}

function Travel({ data, width, c, narrow, value, change }: Props<"map" | "route">) {
  const route = data.kind === "route",
    places = data.places;
  const key = route ? "当前站点" : "当前地点";
  const index = Math.max(
    0,
    places.findIndex((p) => p.name === value[key]),
  );
  const selected = places[index]!;
  const zoom = clamp(Number(value.放大倍率) || 1, 1, 8);
  const w = Math.max(170, Math.floor(width)),
    h = clamp(Math.round(w * 0.52), 244, 340);
  const p = useMemo(() => projection(places, w, h, index, zoom), [places, w, h, index, zoom]);
  const choose = (i: number) => change({ [key]: places[i]!.name });
  const trip = places.reduce((km, stop, i) => (i ? km + distanceKm(places[i - 1]!, stop) : 0), 0);
  const zoomTo = (v: number) => change({ 放大倍率: v });
  const kmPerPx = (111.195 * Math.cos((p.lat * Math.PI) / 180)) / p.dx;
  const scale = [
    5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01,
  ].find((km) => km <= 62 * kmPerPx);
  return (
    <View style={{ gap: 13 }}>
      <View
        style={{
          width: "100%",
          height: h,
          borderRadius: 16,
          overflow: "hidden",
          backgroundColor: c.soft,
        }}
      >
        <View style={fill} pointerEvents="none">
          <Basemap p={p} width={w} height={h} route={route} dark={c.dark} />
        </View>
        <ContextCities p={p} width={w} height={h} route={route} dark={c.dark} />
        <View
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            flexDirection: "row",
            backgroundColor: c.bg,
            borderRadius: 24,
            overflow: "hidden",
            borderWidth: 1,
            borderColor: c.line,
          }}
        >
          <ZoomKey
            c={c}
            label="缩小地图"
            symbol="−"
            press={() => zoomTo(zoom / 2)}
            disabled={zoom <= 1}
          />
          <ZoomKey
            c={c}
            label="放大地图"
            symbol="+"
            press={() => zoomTo(zoom * 2)}
            disabled={zoom >= 8}
          />
        </View>
        {zoom > 1 && (
          <View style={{ position: "absolute", top: 10, right: 10 }}>
            <Btn c={c} label="全览" onPress={() => zoomTo(1)} />
          </View>
        )}
        {places.map((place, i) => {
          const { x, y } = p.coordinates[i]!;
          if (x < 0 || x > w || y < 0 || y > h) return null;
          const active = index === i;
          const overlap = p.coordinates.some(
            (other, j) => j !== i && Math.abs(y - other.y) < 55 && Math.abs(x - other.x) < 80,
          );
          const labelWidth = Math.min(114, Math.max(50, place.name.length * 14 + 18));
          const above =
            y > 55 &&
            (x > 120 || y > 105) &&
            (!overlap ||
              !p.coordinates.some(
                (other, j) => j !== i && Math.abs(y - other.y) < 55 && other.x > x && other.x - x < 80,
              ));
          return (
            <View
              key={place.name}
              pointerEvents="box-none"
              style={{ position: "absolute", left: x, top: y, zIndex: active ? 2 : 1 }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"定位 " + place.name}
                accessibilityState={{ selected: active }}
                onPress={() => choose(i)}
                style={{
                  ...center,
                  position: "absolute",
                  left: -21,
                  top: -21,
                  width: 42,
                  height: 42,
                  borderRadius: 22,
                  backgroundColor: active ? c.accent + "33" : "transparent",
                }}
              >
                <View
                  style={{
                    ...center,
                    width: route ? 28 : 21,
                    height: route ? 28 : 21,
                    backgroundColor: active ? palette(false).accent : "#3c4e48",
                    borderRadius: 16,
                    borderWidth: 2.5,
                    borderColor: "#fff",
                  }}
                >
                  {route ? (
                    <Text style={{ fontWeight: "700", fontSize: 13, color: "#fff" }}>{i + 1}</Text>
                  ) : (
                    <View style={{ width: 6, height: 6, borderRadius: 4, backgroundColor: "#fff" }} />
                  )}
                </View>
              </Pressable>
              {(active || !overlap || places.length < 4) && (
                <View
                  pointerEvents="none"
                  style={{
                    ...center,
                    position: "absolute",
                    top: above ? -50 : 20,
                    width: labelWidth,
                    left: clamp(x - labelWidth / 2, 2, w - labelWidth - 2) - x,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      maxWidth: "100%",
                      fontSize: 13,
                      fontWeight: "600",
                      color: active ? "#fff" : c.ink,
                      backgroundColor: active ? "#123e35" : c.bg,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      borderRadius: 9,
                      overflow: "hidden",
                    }}
                  >
                    {place.name}
                  </Text>
                </View>
              )}
            </View>
          );
        })}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: 8,
            right: 10,
            left: 12,
            ...row,
            justifyContent: "space-between",
            alignItems: "flex-end",
          }}
        >
          <View>
            {scale && (
              <>
                <Text style={{ fontSize: 11, color: c.ink }}>{distanceText(scale)}</Text>
                <View
                  style={{
                    width: scale / kmPerPx,
                    height: 5,
                    borderBottomWidth: 1.5,
                    borderLeftWidth: 1.5,
                    borderRightWidth: 1.5,
                    borderColor: c.ink,
                  }}
                />
              </>
            )}
          </View>
          <Text style={{ fontSize: 11, color: c.ink, opacity: 0.78 }}>Natural Earth</Text>
        </View>
      </View>
      <View style={{ ...row, alignItems: "flex-start", gap: narrow ? 10 : 16 }}>
        {selected.image && (
          <View
            style={{
              width: narrow ? 64 : 112,
              height: narrow ? 64 : 84,
              borderRadius: 12,
              overflow: "hidden",
              backgroundColor: c.soft,
            }}
          >
            <Picture image={selected.image} label={selected.name} />
          </View>
        )}
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>{selected.name}</Text>
          <Text style={{ fontSize: 12, lineHeight: 17, color: c.muted, fontVariant: ["tabular-nums"] }}>
            {locationText(selected)}
          </Text>
          {selected.description && (
            <Text style={{ fontSize: 14, lineHeight: 21, color: c.ink }}>{selected.description}</Text>
          )}
        </View>
      </View>
      <View style={{ ...row, flexWrap: "wrap", gap: 6 }}>
        {places.map((place, i) => (
          <Btn
            key={place.name}
            label={route ? i + 1 + "  " + place.name : place.name}
            onPress={() => choose(i)}
            c={c}
            active={index === i}
          />
        ))}
      </View>
      {route && (
        <Text style={{ fontSize: 13, lineHeight: 20, color: c.muted }}>
          分段直线距离合计约 {distanceText(trip)}，仅作行程示意。
        </Text>
      )}
    </View>
  );
}

export function VisualView(props: WidgetProps<Visual>) {
  const { data } = props;
  switch (data.kind) {
    case "article":
      return <Article {...props} data={data} />;
    case "carousel":
      return <Carousel {...props} data={data} />;
    case "compare":
      return <Compare {...props} data={data} />;
    case "map":
    case "route":
      return <Travel {...props} data={data} />;
  }
}
