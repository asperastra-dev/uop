import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";

/** How far the pointer goes before a press becomes a drag. */
const LIFT = 6;
/** How close to the edge of the page it starts to scroll. */
const EDGE = 60;

function moved(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}

/**
 * Lets people change the order of the cards in a grid, by dragging them or with the
 * arrow keys on their grip. Each child of the grid needs its id in `data-id`.
 * `onArrange` must show the new order at once.
 */
export function useArrange(ids: string[], enabled: boolean, onArrange: (ids: string[]) => void) {
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const wasDrag = useRef(false);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const cards = () => [...grid.current!.children] as HTMLElement[];

  /** Makes a change and lets the cards glide from where they were. */
  const glide = (change: () => void, except?: HTMLElement) => {
    const before = new Map(cards().map((card) => [card, card.getBoundingClientRect()]));
    flushSync(change);
    if (!grid.current || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const area = grid.current.getBoundingClientRect();
    for (const card of cards()) {
      const from = before.get(card);
      if (!from || card === except) continue;
      // The offsets are where it belongs, also while an earlier glide still runs.
      const x = from.left - area.left - card.offsetLeft;
      const y = from.top - area.top - card.offsetTop;
      if (Math.abs(x) + Math.abs(y) > 1) {
        card.animate?.([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" });
      }
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    // A second finger does not disturb the drag.
    if (drag) return;
    wasDrag.current = false;
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>("[data-id]");
    if (!enabled || event.button !== 0 || !card || target.closest("[data-no-drag]")) return;
    stop.current();
    const id = card.dataset.id!;
    const box = card.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    const pointer = { ...start };
    let order = ids;
    let frame = 0;

    // Every frame, because the page can also scroll under a pointer that rests.
    const follow = () => {
      const page = grid.current!.closest("main");
      if (page) {
        const { top, bottom } = page.getBoundingClientRect();
        page.scrollTop += Math.max(0, pointer.y - bottom + EDGE) / 4 - Math.max(0, top + EDGE - pointer.y) / 4;
      }
      const area = grid.current!.getBoundingClientRect();
      const x = pointer.x - area.left;
      const y = pointer.y - area.top;
      const over = cards().find((c) => c !== card
        && x >= c.offsetLeft && x < c.offsetLeft + c.offsetWidth && y >= c.offsetTop && y < c.offsetTop + c.offsetHeight);
      if (over) {
        order = moved(order, id, order.indexOf(over.dataset.id!));
        glide(() => setDrag({ id, order }), card);
      }
      const within = (at: number, room: number) => Math.min(Math.max(at, 0), Math.max(room, 0));
      const left = within(x - (start.x - box.left), area.width - box.width) - card.offsetLeft;
      const top = within(y - (start.y - box.top), area.height - box.height) - card.offsetTop;
      card.style.transform = `translate(${left}px, ${top}px)`;
      frame = requestAnimationFrame(follow);
    };

    const events = new AbortController();
    stop.current = () => {
      events.abort();
      cancelAnimationFrame(frame);
    };
    const end = (keep: boolean) => {
      stop.current();
      if (!wasDrag.current) return;
      glide(() => {
        card.style.transform = "";
        setDrag(null);
        if (keep && order.some((other, i) => other !== ids[i])) onArrange(order);
      });
    };
    const on = <K extends keyof WindowEventMap>(type: K, listener: (event: WindowEventMap[K]) => void) =>
      window.addEventListener(type, listener, { signal: events.signal, capture: true });
    on("pointermove", (e) => {
      if (e.pointerId !== event.pointerId) return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      // Let go where the window could not see it.
      if (e.buttons === 0) return end(true);
      if (wasDrag.current || Math.hypot(pointer.x - start.x, pointer.y - start.y) < LIFT) return;
      wasDrag.current = true;
      setDrag({ id, order });
      frame = requestAnimationFrame(follow);
    });
    on("pointerup", (e) => e.pointerId === event.pointerId && end(true));
    on("pointercancel", (e) => e.pointerId === event.pointerId && end(false));
    on("keydown", (e) => {
      if (e.key !== "Escape" || !wasDrag.current) return;
      e.preventDefault();
      end(false);
    });
  };

  /** For the grip of a card. */
  const onGripKey = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const all = cards();
    const columns = all.filter((c) => c.offsetTop === all[0]!.offsetTop).length;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!by || drag) return;
    event.preventDefault();
    const to = ids.indexOf(id) + by;
    if (to < 0 || to >= ids.length) return;
    const grip = event.currentTarget;
    glide(() => onArrange(moved(ids, id, to)));
    // The browser takes the focus away from a card that changes its place in the page.
    grip.focus();
    grip.closest("[data-id]")?.scrollIntoView?.({ block: "nearest" });
  };

  return {
    onGripKey,
    grid: {
      ref: grid,
      onPointerDown,
      // The browser would drag the picture of a card on its own.
      onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
      onClickCapture: (event: MouseEvent) => {
        // The click at the end of a drag. One from the keyboard has no detail.
        if (!wasDrag.current || event.detail === 0) return;
        event.stopPropagation();
        event.preventDefault();
      },
    },
    /**
     * For each card. While one is dragged only the look changes, not the page itself,
     * because a touch ends when its element moves there.
     */
    card: (id: string) => ({
      "data-id": id,
      "data-dragged": drag?.id === id || undefined,
      style: drag ? { order: drag.order.indexOf(id) } : undefined,
    }),
  };
}
