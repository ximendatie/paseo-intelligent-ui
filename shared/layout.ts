import type { Part } from "./scene";

type Group = Extract<Part, { children: string[] }>;
export type Intent = "schedule" | "explore" | "estimate" | "reading";
export function intentFor(nodes: Part[]): Intent {
  if (nodes.some((n) => n.kind === "schedule" || n.kind === "date")) return "schedule";
  if (nodes.some((n) => n.kind === "line" || n.kind === "bar")) return "explore";
  if (nodes.some((n) => n.kind === "metric")) return "estimate";
  return "reading";
}

// Use the actual host row, never the screen width. Avoid an orphan third figure
// on phones and avoid a half-width calendar when the other column is a chart.
export function groupLayout(group: Group, children: Part[], width: number) {
  const narrow = width < 480;
  const figures = children.length > 0 && children.every((n) => n.kind === "metric");
  const actions = children.every((n) => n.kind === "button");
  const intent = intentFor(children);
  const dense = children.length >= 5 || children.some((n) => n.kind === "text" && n.value !== undefined);
  const gap =
    group.gap === "tight"
      ? 8
      : group.gap === "wide"
        ? narrow
          ? 18
          : 26
        : dense
          ? 12
          : figures && narrow
            ? 10
            : narrow
              ? 15
              : 18;
  const isTrio =
    figures && children.length === 3 && children.every((n) => n.kind === "metric" && n.label.length <= 5);
  const min = figures
    ? isTrio
      ? 78
      : 116
    : actions
      ? 106
      : intent === "schedule"
        ? 294
        : intent === "explore"
          ? 282
          : 246;
  const capacity = Math.max(1, Math.floor((width + gap) / (min + gap)));
  const count = children.length;
  let columns =
    group.kind === "stack" || group.kind === "details"
      ? 1
      : Math.max(1, Math.min(group.kind === "grid" ? group.columns : 3, capacity, count));
  if (count === 4 && columns === 3) columns = 2;
  const size = Math.max(1, Math.floor((width - gap * (columns - 1)) / columns));
  const widths = children.map((_, i) =>
    columns > 1 && i === count - 1 && i % columns === 0 ? width : size,
  );
  return { gap, columns, widths };
}

export function plotHeight(width: number, labels: number, series: number, brush: boolean) {
  const crowded = labels > 16 || series >= 3;
  const ratio = crowded ? 0.48 : 0.45;
  return Math.round(Math.max(brush ? 140 : 116, Math.min(crowded ? 206 : 176, width * ratio)));
}

export function figureSize(width: number, text: string) {
  const length = [...text].reduce(
    (sum, ch) => sum + (/[\u3000-\u9fff]/u.test(ch) ? 1 : ch === "." || ch === "," ? 0.32 : 0.61),
    0,
  );
  return Math.max(
    16,
    Math.min(
      width > 248 ? 32 : width > 165 ? 27 : width < 110 ? 20 : 23,
      Math.floor((width - 2) / Math.max(1, length)),
    ),
  );
}
