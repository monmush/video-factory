export type Point = { x: number; y: number };
export type Area = { left: number; top: number; right: number; bottom: number };
export type LightBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  clip: string;
};

const TEXT_LINE = 30;
const TEXT_LINE_GROW = { x: 8, y: 4 };
const NO_GROW = { x: 0, y: 0 };
const GLOW_ROOM = 30;
const WIDE_ROW = 300;
const NARROW_BOX = 200;
const BADGE_INSET = { wide: 12, narrow: 6 };
const BADGE_HALF_HEIGHT = 9;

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

const growOf = (rect: DOMRect) => (rect.height < TEXT_LINE ? TEXT_LINE_GROW : NO_GROW);

export type Dock = { at: Point; narrow: boolean; room: number };

export function dockOn(rects: readonly DOMRect[], areas: readonly (Area | null)[]): Dock | null {
  for (const [index, rect] of rects.entries()) {
    const area = areas[index];
    if (!area) continue;
    const narrow = rect.width < NARROW_BOX;
    const inset = narrow ? BADGE_INSET.narrow : BADGE_INSET.wide;
    const grow = growOf(rect);
    const left = Math.max(rect.left, area.left) - grow.x;
    const right = Math.min(rect.right, area.right) + grow.x;
    const top = rect.top - grow.y;
    return {
      at: { x: left + inset, y: area.top > rect.top ? area.top + BADGE_HALF_HEIGHT : top },
      narrow,
      room: Math.max(0, right - left - inset * 2),
    };
  }
  return null;
}

export function lightBox(rect: DOMRect, bounds: Area): LightBox | null {
  const grow = growOf(rect);
  const box = {
    left: rect.left - grow.x,
    top: rect.top - grow.y,
    right: rect.right + grow.x,
    bottom: rect.bottom + grow.y,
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
