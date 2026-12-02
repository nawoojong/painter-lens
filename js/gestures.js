/**
 * PointerEvent 기반 1손가락 패닝, 2손가락 핀치 줌, 마우스 휠 줌을 처리한다.
 * @param {HTMLElement} target
 * @param {{
 *   isEnabled: () => boolean,
 *   onPan: (dx: number, dy: number) => void,
 *   onZoom: (factor: number, clientX: number, clientY: number, panDx?: number, panDy?: number) => void,
 * }} callbacks
 */
export function attachGestureHandlers(target, callbacks) {
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  let prevPinch = null;

  function getTwoPointers() {
    const iter = pointers.values();
    const p1 = iter.next().value;
    const p2 = iter.next().value;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    return {
      dist: Math.hypot(dx, dy),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  }

  target.addEventListener('pointerdown', (e) => {
    if (!callbacks.isEnabled()) return;
    if (e.target instanceof Element && e.target.closest('button, input, select, label, a')) {
      return;
    }
    target.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      prevPinch = getTwoPointers();
    } else {
      prevPinch = null;
    }
  });

  target.addEventListener('pointermove', (e) => {
    if (!callbacks.isEnabled() || !pointers.has(e.pointerId)) return;

    const prev = pointers.get(e.pointerId);
    const next = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, next);

    if (pointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      if (dx !== 0 || dy !== 0) {
        callbacks.onPan(dx, dy);
      }
    } else if (pointers.size === 2) {
      const currPinch = getTwoPointers();
      if (prevPinch && prevPinch.dist > 10) {
        const factor = currPinch.dist / prevPinch.dist;
        const panDx = currPinch.midX - prevPinch.midX;
        const panDy = currPinch.midY - prevPinch.midY;
        callbacks.onZoom(factor, currPinch.midX, currPinch.midY, panDx, panDy);
      }
      prevPinch = currPinch;
    }
  });

  const handlePointerEnd = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      prevPinch = null;
    }
  };

  target.addEventListener('pointerup', handlePointerEnd);
  target.addEventListener('pointercancel', handlePointerEnd);

  target.addEventListener(
    'wheel',
    (e) => {
      if (!callbacks.isEnabled()) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      callbacks.onZoom(factor, e.clientX, e.clientY, 0, 0);
    },
    { passive: false }
  );
}
