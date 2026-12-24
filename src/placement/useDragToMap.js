// One drag gesture for list cards (DOM), region pins (DOM over WebGL) and globe markers (WebGL only).
// Why pointer events: docs/decisions/0004-….
import { useCallback, useEffect, useRef, useState } from "react";

const THRESHOLD_PX = 5; // below this a press is a click

/**
 * @param pick   (x, y) => { lng, lat } | null — the map under the pointer
 * @param onDrop (siteId, point | null) => void — null when released off the map
 * @returns { drag: { id, x, y, point } | null, grab: (pointerEvent, siteId, foot?) => void }
 *   foot { x, y }: the spot that should follow the pointer when it isn't the pointer itself
 */
export const useDragToMap = ({ pick, onDrop }) => {
  const [drag, setDrag] = useState(null);
  const latest = useRef();
  latest.current = { pick, onDrop };
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);

  const grab = useCallback((down, id, foot) => {
    if (down.button !== 0 || stop.current) return;
    const { pointerId, clientX: x0, clientY: y0 } = down;
    const dx = foot ? foot.x - x0 : 0;
    const dy = foot ? foot.y - y0 : 0;
    const at = (e) => [e.clientX + dx, e.clientY + dy];
    let moved = false;
    const move = (e) => {
      if (e.pointerId !== pointerId) return;
      if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < THRESHOLD_PX) return;
      moved = true;
      const [x, y] = at(e);
      setDrag({ id, x, y, point: latest.current.pick(x, y) });
    };
    const up = (e) => {
      if (e.pointerId !== pointerId) return;
      stop.current();
      if (moved) latest.current.onDrop(id, latest.current.pick(...at(e)));
    };
    const cancel = (e) => { if (e.pointerId === pointerId) stop.current(); };
    const key = (e) => { if (e.key === "Escape") stop.current(); };
    const listeners = { pointermove: move, pointerup: up, pointercancel: cancel, keydown: key };
    Object.entries(listeners).forEach(([type, fn]) => window.addEventListener(type, fn));
    stop.current = () => {
      Object.entries(listeners).forEach(([type, fn]) => window.removeEventListener(type, fn));
      stop.current = null;
      setDrag(null);
    };
  }, []);

  return { drag, grab };
};
