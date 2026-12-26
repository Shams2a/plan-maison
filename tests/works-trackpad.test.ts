import { expect, it } from 'vitest';
import { pinchFactor, wheelReader } from '$lib/works/trackpad';

const event = (timeStamp: number, deltaX: number, deltaY: number, extra: object = {}) =>
  ({ timeStamp, deltaX, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, wheelDeltaY: -3 * deltaY, ...extra }) as unknown as WheelEvent;

it('reads every event of a trackpad swipe as a swipe, straight ones included', () => {
  const read = wheelReader();
  // 40 and 80 pixels report 120 and 240, the same whole notches as a mouse.
  const swipe = [[0, 1], [0, 40], [3, 12], [0, 80], [0, 160], [0, 4], [0, 1]];
  expect(swipe.map(([x, y], i) => read(event(i * 16, x, y)))).toEqual(swipe.map(() => 'swipe'));
});

it('reads a mouse wheel as a wheel in Chrome, Firefox and with macOS acceleration', () => {
  const read = wheelReader();
  expect(read(event(0, 0, 100, { wheelDeltaY: -120 }))).toBe('wheel');
  expect(read(event(20, 0, -4.000244140625, { wheelDeltaY: 120 }))).toBe('wheel');
  expect(read(event(40, 0, 3, { deltaMode: 1, wheelDeltaY: -120 }))).toBe('wheel');
  // A mouse used right after the trackpad: Firefox says lines, elsewhere the swipe has to end first.
  read(event(60, 2, 5));
  expect(read(event(70, 0, 3, { deltaMode: 1, wheelDeltaY: -120 }))).toBe('wheel');
  expect(read(event(400, 0, 100, { wheelDeltaY: -120 }))).toBe('wheel');
});

it('zooms with a pinch or Ctrl/Cmd and the wheel, in proportion to the fingers', () => {
  const read = wheelReader();
  read(event(0, 2, 5));
  expect(read(event(10, 0, 2, { ctrlKey: true }))).toBe('pinch');
  expect(read(event(20, 0, 2, { metaKey: true }))).toBe('pinch');
  expect(pinchFactor(event(0, 0, -2))).toBeCloseTo(1.02, 2);
  expect(pinchFactor(event(0, 0, 100))).toBeCloseTo(Math.exp(-0.1));
});
