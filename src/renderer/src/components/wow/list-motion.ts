import { type RefObject, useEffect, useRef } from "react";
import { useWowMode } from "@/lib/wow-mode";
import { enterDelays, planMoves } from "./list-plan";
import { useReducedMotion } from "./reduced-motion";

const SPRING = "cubic-bezier(0.22, 1.2, 0.36, 1)";
const MOVE_MS = 480;
const ENTER_MS = 560;
const ENTER_GAP_MS = 60;
const ENTER_CAP_MS = 600;
const ENTER_FRAMES: Keyframe[] = [
  { opacity: 0, transform: "translateY(18px) scale(0.97)", filter: "blur(6px)" },
  { opacity: 1, transform: "none", filter: "blur(0)" },
];

const itemsOf = (container: HTMLElement) =>
  new Map(
    [...container.children].flatMap((child) =>
      child instanceof HTMLElement && child.dataset.motionKey
        ? [[child.dataset.motionKey, child] as const]
        : [],
    ),
  );

const layoutOf = (items: Map<string, HTMLElement>) =>
  new Map([...items].map(([key, element]) => [key, element.offsetTop]));

function enter(elements: HTMLElement[]) {
  const delays = enterDelays(elements.length, ENTER_GAP_MS, ENTER_CAP_MS);
  elements.forEach((element, i) => {
    element.animate(ENTER_FRAMES, {
      duration: ENTER_MS,
      easing: SPRING,
      delay: delays[i] ?? 0,
      fill: "backwards",
    });
  });
}

function slide(element: HTMLElement, delta: number) {
  element.animate([{ transform: `translateY(${-delta}px)` }, { transform: "none" }], {
    duration: MOVE_MS,
    easing: SPRING,
  });
}

export function attachListMotion(container: HTMLElement): () => void {
  let before = layoutOf(itemsOf(container));
  if (!document.hidden) enter([...itemsOf(container).values()]);
  const mutations = new MutationObserver(() => {
    const items = itemsOf(container);
    const after = layoutOf(items);
    if (!document.hidden) {
      const { moved, entered } = planMoves(before, after);
      for (const { key, delta } of moved) {
        const element = items.get(key);
        if (element) slide(element, delta);
      }
      enter(entered.flatMap((key) => items.get(key) ?? []));
    }
    before = after;
  });
  const resizes = new ResizeObserver(() => {
    before = layoutOf(itemsOf(container));
  });
  mutations.observe(container, { childList: true });
  resizes.observe(container);
  return () => {
    mutations.disconnect();
    resizes.disconnect();
  };
}

export function useListMotion(ref: RefObject<HTMLElement | null>, enabled = true) {
  const wow = useWowMode();
  const reduced = useReducedMotion();
  const moving = wow && !reduced && enabled;
  const attached = useRef<{ element: HTMLElement; detach: () => void } | null>(null);
  useEffect(() => {
    const element = moving ? ref.current : null;
    if (attached.current?.element === element) return;
    attached.current?.detach();
    attached.current = element ? { element, detach: attachListMotion(element) } : null;
  });
  useEffect(
    () => () => {
      attached.current?.detach();
      attached.current = null;
    },
    [],
  );
}
