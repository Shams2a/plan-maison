import type { Page } from '@playwright/test';

/**
 * Turns a mouse wheel over the plan, `pixels` as Chrome counts them (100 a notch). Playwright's own wheel reaches a page
 * in pixels in every browser, but Firefox reports a real mouse wheel in lines, three a notch, and keeps pixels for
 * trackpads, which move the plan instead of zooming it (src/lib/works/trackpad.ts).
 */
export async function turnWheel(page: Page, pixels: number) {
  if (page.context().browser()?.browserType().name() !== 'firefox') return page.mouse.wheel(0, pixels);
  await page.locator('canvas[aria-describedby="plan-keyboard-help"]').evaluate((canvas, deltaY) => {
    const box = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode: WheelEvent.DOM_DELTA_LINE, bubbles: true, cancelable: true,
      clientX: box.x + box.width / 2 - 150, clientY: box.y + box.height / 2 + 100 }));
  }, pixels * 3 / 100);
}
