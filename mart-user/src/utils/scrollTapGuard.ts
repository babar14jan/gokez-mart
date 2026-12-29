const DRAG_SLOP_PX = 10;
const SUPPRESS_WINDOW_MS = 300;

export function installScrollTapGuard() {
  let startX = 0;
  let startY = 0;
  let tracking = false;
  let dragged = false;
  let suppressUntil = 0;

  document.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    tracking = true;
    dragged = false;
  }, { passive: true, capture: true });

  document.addEventListener('touchmove', (event) => {
    if (!tracking || !event.touches.length) return;
    const touch = event.touches[0];
    if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > DRAG_SLOP_PX) {
      dragged = true;
    }
  }, { passive: true, capture: true });

  document.addEventListener('touchend', () => {
    if (tracking && dragged) suppressUntil = performance.now() + SUPPRESS_WINDOW_MS;
    tracking = false;
  }, { passive: true, capture: true });

  document.addEventListener('touchcancel', () => {
    tracking = false;
    dragged = false;
  }, { passive: true, capture: true });

  document.addEventListener('click', (event) => {
    if (!suppressUntil) return;
    if (performance.now() <= suppressUntil) {
      event.preventDefault();
      event.stopPropagation();
      suppressUntil = 0;
    }
  }, { capture: true });
}
