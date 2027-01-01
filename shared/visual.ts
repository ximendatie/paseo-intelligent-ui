import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const title = text(80);
const keys = ["kyoto", "kyoto2", "fuji", "tokyo"] as const;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// No remote fetch, file path or active SVG. Check raster headers and dimensions
// before passing a custom image to the platform decoder (including RN without atob).
export function allowedPhoto(uri: string) {
  if (keys.some((key) => uri === key)) return true;
  if (uri.length > 75_000) return false;
  const data = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(uri);
  const encoded = data?.[2];
  if (!encoded || encoded.length % 4 !== 0) return false;
  const bytes: number[] = [];
  let bits = 0,
    size = 0;
  for (const ch of encoded) {
    if (ch === "=") break;
    bits = (bits << 6) | alphabet.indexOf(ch);
    size += 6;
    if (size >= 8) {
      size -= 8;
      bytes.push((bits >>> size) & 255);
    }
  }
  const safe = (w: number, h: number) => w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 8_000_000;
  const word = (i: number) => bytes[i]! * 256 + bytes[i + 1]!;
  const dword = (i: number) => word(i) * 65536 + word(i + 2);
  if (data?.[1] === "png")
    return (
      bytes.length >= 45 &&
      dword(0) === 0x89504e47 &&
      dword(4) === 0x0d0a1a0a &&
      dword(8) === 13 &&
      dword(12) === 0x49484452 &&
      dword(bytes.length - 8) === 0x49454e44 &&
      safe(dword(16), dword(20))
    );
  if (word(0) !== 0xffd8 || word(bytes.length - 2) !== 0xffd9) return false;
  for (let i = 2; i + 8 < bytes.length; ) {
    if (bytes[i] !== 255) return false;
    if (bytes[i + 1] === 255) {
      i++;
      continue;
    }
    const len = word(i + 2);
    if (len < 2 || i + len + 2 > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(bytes[i + 1]!)) return len >= 8 && safe(word(i + 7), word(i + 5));
    i += len + 2;
  }
  return false;
}
const image = z.string().max(75000).refine(allowedPhoto, "请使用内置图片名或小型 PNG、JPEG 数据 URI");
const slide = z.strictObject({ image, title: text(48), description: text(220).optional() });
const place = z.strictObject({
  name: text(36),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  image: image.optional(),
  description: text(200).optional(),
});
const unique = (names: string[]) => new Set(names).size === names.length;
const places = (min: number) =>
  z
    .array(place)
    .min(min)
    .max(16)
    .refine((list) => unique(list.map((x) => x.name)), "地点名称不得重复");
export const visualSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("article"),
    title,
    image,
    description: text(300),
    body: text(2000).optional(),
    caption: text(80).optional(),
  }),
  z.strictObject({
    kind: z.literal("carousel"),
    title,
    slides: z
      .array(slide)
      .min(2)
      .max(10)
      .refine((list) => unique(list.map((s) => s.title)), "轮播标题不得重复"),
  }),
  z.strictObject({ kind: z.literal("compare"), title, left: slide, right: slide }),
  z.strictObject({ kind: z.literal("map"), title, places: places(1) }),
  z.strictObject({ kind: z.literal("route"), title, places: places(2) }),
]);
export type Visual = z.infer<typeof visualSchema>;
export type Place = z.infer<typeof place>;
const kyoto = {
  name: "京都",
  lat: 35.0116,
  lng: 135.7681,
  image: "kyoto",
  description: "沿东山的石板路慢慢上坡，回头看街巷尽头的八坂塔。",
};
const fuji = {
  name: "富士山",
  lat: 35.3606,
  lng: 138.7274,
  image: "fuji",
  description: "北侧的河口湖适合等一场日出。清晨风小，湖面有机会映出山峰。",
};
const tokyo = {
  name: "东京",
  lat: 35.6762,
  lng: 139.6503,
  image: "tokyo",
  description: "傍晚从芝公园出发，沿着东京塔亮起的灯光走到赤羽桥。",
};
export const visualExamples: Visual[] = [
  {
    kind: "article",
    title: "日落前，走进京都东山",
    image: "kyoto",
    caption: "八坂塔下的街巷",
    description: "沿着石板路向西走，暮色把屋檐压成剪影。等路灯亮起来，街角的木格窗会先透出一点暖光。",
    body: "从清水寺一路下坡，经三年坂、二年坂走到八坂通。把相机放低一些，让屋檐从两侧伸向塔尖。\n\n留半小时给这段小路。留意当地摄影提示，不进入私人巷道，也给经过的人留出空间。",
  },
  {
    kind: "carousel",
    title: "日本的三段光景",
    slides: [
      { title: "富士山的春天", image: "fuji", description: "樱花开在近处，雪线还留在远山。" },
      { title: "东京的蓝调时刻", image: "tokyo", description: "太阳落下后，车流在塔下串起一条光带。" },
      { title: "京都的暮色", image: "kyoto2", description: "越过重叠的屋檐，红塔从晚霞中浮现。" },
    ],
  },
  {
    kind: "compare",
    title: "京都取景，街巷还是远眺？",
    left: { image: "kyoto", title: "街巷", description: "用窄巷引出塔身，保留近处的人物。" },
    right: { image: "kyoto2", title: "远眺", description: "让晚霞铺满天空，突出屋顶的层次。" },
  },
  { kind: "map", title: "在本州寻找三处风景", places: [fuji, kyoto, tokyo] },
  { kind: "route", title: "从东京经富士山到京都", places: [tokyo, fuji, kyoto] },
];

type Location = Pick<Place, "lng" | "lat">;
const radians = Math.PI / 180;
export function distanceKm(a: Location, b: Location) {
  const h =
    Math.sin(((a.lat - b.lat) * radians) / 2) ** 2 +
    Math.cos(a.lat * radians) *
      Math.cos(b.lat * radians) *
      Math.sin(((a.lng - b.lng) * radians) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Equirectangular projection with a local standard parallel. Fit the smallest
// circular longitude interval so a pair across the antimeridian stays together.
export function projection(
  places: Location[],
  width: number,
  height: number,
  focus: number,
  zoom: number,
) {
  const xs = places.map((p) => p.lng).sort((a, b) => a - b);
  const ys = places.map((p) => p.lat);
  let gap = -1,
    start = 0;
  for (let i = 0; i < xs.length; i++) {
    const next = xs[i + 1] ?? xs[0]! + 360;
    if (next - xs[i]! > gap) {
      gap = next - xs[i]!;
      start = next > 180 ? next - 360 : next;
    }
  }
  const span = 360 - gap;
  const middle = start + span / 2;
  const latMid = (Math.min(...ys) + Math.max(...ys)) / 2;
  const anchor = places[focus] ?? places[0]!;
  const near = (x: number, ref: number) => x + 360 * Math.round((ref - x) / 360);
  const lon = zoom === 1 ? middle : near(anchor.lng, middle);
  const lat = zoom === 1 ? latMid : anchor.lat;
  const ratio = Math.max(0.14, Math.cos(latMid * radians));
  const minimum = places.length === 1 ? 2.4 : 0.25;
  const dy =
    zoom *
    Math.min(
      Math.max(40, width - 120) / Math.max(minimum, span * ratio),
      Math.max(40, height - 115) / Math.max(minimum, Math.max(...ys) - Math.min(...ys)),
    );
  const dx = dy * ratio;
  const x = (v: number) => width / 2 + (v - lon) * dx;
  const y = (v: number) => height / 2 - (v - lat) * dy;
  const coordinates = places.map((p) => ({ x: x(near(p.lng, lon)), y: y(p.lat) }));
  return { x, y, dx, dy, lon, lat, coordinates };
}
