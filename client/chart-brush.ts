// The first and last line samples are inset from their plot edges to leave
// room for the point marker. The drawing and the hit test use the same inset.
export const pointInset = 7;
export type Span = { from: number; to: number };
export type Brush = Span & { onChange: (from: number, to: number) => void };

export function span(a: number, b: number): Span {
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

export function sampleAt(x: number, width: number, count: number) {
  const position = (x - pointInset) / (width - 2 * pointInset);
  return Math.min(count - 1, Math.max(0, Math.round(position * (count - 1))));
}

export function sampleX(index: number, width: number, count: number) {
  return pointInset + (index * (width - 2 * pointInset)) / (count - 1);
}

export function sampleCell(index: number, width: number, count: number) {
  const mid = (i: number) => sampleX(i + 0.5, width, count);
  const left = index === 0 ? 0 : mid(index - 1);
  return { left, width: (index === count - 1 ? width : mid(index)) - left };
}

type Axis = "pending" | "scroll" | "brush";
// Lock to the first intentional motion. A vertical scroll must never edit
// the underlying card, even if the finger moves sideways before release.
export function axis(previous: Axis, dx: number, dy: number): Axis {
  if (previous !== "pending") return previous;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return "pending";
  return Math.abs(dx) > Math.abs(dy) ? "brush" : "scroll";
}
