export type Point = { x: number; y: number };
export type Area = { left: number; top: number; right: number; bottom: number };
export type Anchor = { index: number; u: number; v: number };
export type LightBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  clip: string;
};

const EDGE_MARGIN = 10;
const DRIFT = 28;
const LABEL_ROOM = 240;
const LIGHT_GROW = 2;
const GLOW_ROOM = 30;
const WIDE_ROW = 300;
const TALLEST_ROW = 90;
const ROW_TAG_LANE = { left: 0.28, right: 0.6, top: 6, bottom: 12 };

export const between = (low: number, high: number) => low + Math.random() * Math.max(0, high - low);

export const within = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const areaOf = (rect: DOMRect | Area): Area => ({
  left: rect.left,
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom,
});

export const viewport = (): Area => ({
  left: 0,
  top: 0,
  right: window.innerWidth,
  bottom: window.innerHeight,
});

export function intersect(a: Area, b: Area): Area | null {
  const area = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return area.right > area.left && area.bottom > area.top ? area : null;
}

function inset(area: Area, by: number): Area {
  const x = Math.min(by, (area.right - area.left) / 2);
  const y = Math.min(by, (area.bottom - area.top) / 2);
  return { left: area.left + x, top: area.top + y, right: area.right - x, bottom: area.bottom - y };
}

const holds = (area: Area, point: Point) =>
  point.x >= area.left && point.x <= area.right && point.y >= area.top && point.y <= area.bottom;

const isRow = (rect: DOMRect) => rect.width > WIDE_ROW && rect.height < TALLEST_ROW;

function reach(rect: DOMRect, area: Area): Area {
  if (!isRow(rect)) return inset(area, EDGE_MARGIN);
  const lane = intersect(area, {
    left: rect.left + rect.width * ROW_TAG_LANE.left,
    right: rect.left + rect.width * ROW_TAG_LANE.right,
    top: rect.top + ROW_TAG_LANE.top,
    bottom: rect.top + ROW_TAG_LANE.bottom,
  });
  return lane ?? inset(area, EDGE_MARGIN);
}

const fraction = (value: number, start: number, size: number) =>
  size > 0 ? (value - start) / size : 0.5;

export function pickAnchor(
  rects: readonly DOMRect[],
  areas: readonly (Area | null)[],
  near: Point | null,
): Anchor {
  const open = rects.flatMap((_, index) => {
    const area = areas[index];
    return area ? [{ index, area }] : [];
  });
  const home = near ? open.find(({ area }) => holds(area, near)) : undefined;
  const spot = home ?? open[Math.floor(Math.random() * open.length)];
  const rect = spot && rects[spot.index];
  if (!spot || !rect) return { index: 0, u: 0.5, v: 0.5 };
  const inner = reach(rect, spot.area);
  const x =
    home && near
      ? within(near.x + between(-DRIFT, DRIFT), inner.left, inner.right)
      : between(inner.left, inner.right);
  const y =
    home && near
      ? within(near.y + between(-DRIFT, DRIFT), inner.top, inner.bottom)
      : between(inner.top, inner.bottom);
  return {
    index: spot.index,
    u: fraction(x, rect.left, rect.width),
    v: fraction(y, rect.top, rect.height),
  };
}

export function resolveAnchor(
  anchor: Anchor,
  rects: readonly DOMRect[],
  areas: readonly (Area | null)[],
): Point | null {
  const index = rects[anchor.index] ? anchor.index : 0;
  const rect = rects[index];
  if (!rect) return null;
  const area = areas[index];
  const inner = area ? inset(area, EDGE_MARGIN) : areaOf(rect);
  const x = within(rect.left + anchor.u * rect.width, inner.left, inner.right);
  const y = within(rect.top + anchor.v * rect.height, inner.top, inner.bottom);
  return {
    x: within(x, EDGE_MARGIN, window.innerWidth - LABEL_ROOM),
    y: within(y, EDGE_MARGIN, window.innerHeight - EDGE_MARGIN * 3),
  };
}

export function lightBox(rect: DOMRect, bounds: Area): LightBox | null {
  const box = {
    left: rect.left - LIGHT_GROW,
    top: rect.top - LIGHT_GROW,
    right: rect.right + LIGHT_GROW,
    bottom: rect.bottom + LIGHT_GROW,
  };
  if (!intersect(box, bounds)) return null;
  const top = Math.max(-GLOW_ROOM, bounds.top - box.top);
  const right = Math.max(-GLOW_ROOM, box.right - bounds.right);
  const bottom = Math.max(-GLOW_ROOM, box.bottom - bounds.bottom);
  const left = Math.max(-GLOW_ROOM, bounds.left - box.left);
  return {
    x: box.left,
    y: box.top,
    width: box.right - box.left,
    height: box.bottom - box.top,
    radius: rect.width > WIDE_ROW ? 10 : 8,
    clip: `inset(${top}px ${right}px ${bottom}px ${left}px)`,
  };
}
