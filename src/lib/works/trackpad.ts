// Tells a trackpad swipe from a mouse wheel. Browsers send both as `wheel` events, so a swipe that is
// exactly vertical for one event looks like a wheel turn unless its size and its neighbours are read too.
import { Vector3, type PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type WheelGesture = 'pinch' | 'swipe' | 'wheel';

/** Events closer together than this belong to the same swipe, its glide included. */
const SWIPE_GAP_MS = 250;

/** Whether one event alone has the size of a mouse wheel notch. */
function isNotch(e: WheelEvent, lines: boolean): boolean {
  if (lines) return true;
  // Firefox sends a notched wheel in lines, so its pixels come from a trackpad.
  if (e.deltaX || /Firefox\//.test(navigator.userAgent)) return false;
  const notches = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
  if (notches === undefined) return Math.abs(e.deltaY) >= 100;
  if (/AppleWebKit\//.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent)) return isSafariNotch(e.deltaY);
  // A trackpad reports three times its pixels here, rounded; a wheel reports whole notches of 120.
  return notches !== 0 && notches % 120 === 0 && Math.abs(Math.abs(notches) - Math.abs(e.deltaY) * 3) > 3;
}

/**
 * Safari's wheelDelta is three times the pixels for a mouse as well, so only the pixels tell them apart. A mouse gives
 * 40 px a line, in lines that macOS counts in 1/65536ths (its smallest notch is 4.000244140625 px); a trackpad gives
 * whole pixels, and never starts a swipe with 100 of them.
 */
function isSafariNotch(deltaY: number): boolean {
  const steps = deltaY / 40 * 65536;
  return Math.abs(deltaY) >= 100 || (!Number.isInteger(deltaY) && Math.abs(steps - Math.round(steps)) < 0.05);
}

/** Reads the wheel events of one view in order: a started swipe stays a swipe until it stops. */
export function wheelReader(): (e: WheelEvent) => WheelGesture {
  let lastSwipe = -Infinity;
  return (e) => {
    // Firefox reports a mouse wheel in lines only to pages that read deltaMode before the deltas.
    const lines = e.deltaMode > 0;
    if (e.ctrlKey || e.metaKey) return 'pinch';
    const now = e.timeStamp;
    if (!lines && now - lastSwipe < SWIPE_GAP_MS) {
      lastSwipe = now;
      return 'swipe';
    }
    if (isNotch(e, lines)) return 'wheel';
    lastSwipe = now;
    return 'swipe';
  };
}

/** Zoom factor of one pinch event: follows the fingers, and a Ctrl+wheel notch stays a small step. */
export function pinchFactor(e: WheelEvent): number {
  return Math.exp(-Math.max(-10, Math.min(10, e.deltaY)) * 0.01);
}

/**
 * Makes a two-finger swipe slide the 3D view, as dragging with the right button does. Pinches and mouse
 * wheels go on to the orbit controls, which zoom. `onSwipe` runs before the camera moves.
 */
export function swipeToPan(canvas: HTMLElement, camera: PerspectiveCamera, controls: OrbitControls, onSwipe: () => void) {
  const read = wheelReader();
  const move = new Vector3();
  const axis = new Vector3();
  canvas.addEventListener('wheel', (e) => {
    if (read(e) !== 'swipe' || !controls.enabled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    onSwipe();
    const distance = camera.position.distanceTo(controls.target);
    const perPixel = 2 * distance * Math.tan(camera.fov * Math.PI / 360) / canvas.clientHeight;
    camera.updateMatrix();
    move.setFromMatrixColumn(camera.matrix, 0).multiplyScalar(e.deltaX * perPixel);
    move.addScaledVector(axis.setFromMatrixColumn(camera.matrix, 1), -e.deltaY * perPixel);
    camera.position.add(move);
    controls.target.add(move);
    controls.update();
  }, { capture: true, passive: false });
}
