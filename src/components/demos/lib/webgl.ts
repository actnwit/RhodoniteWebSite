/** Browser-only helpers that must not import Rhodonite (safe for the SSR-rendered viewer). */

export function isWebGL2Available(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2') != null;
  } catch {
    return false;
  }
}

export function isWebGpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && (navigator as Navigator & { gpu?: unknown }).gpu != null;
}

export function getDpr(cssWidth: number): number {
  const cap = cssWidth < 640 ? 1.5 : 2;
  return Math.min(window.devicePixelRatio || 1, cap);
}

export function sizeCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number
): { width: number; height: number } {
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  return { width: pixelWidth, height: pixelHeight };
}

/**
 * Frees the GPU resources of a canvas' WebGL2 context immediately.
 *
 * Rhodonite's `Engine.destroy()` stops the render loop and deletes the objects
 * it tracks, but it never releases the WebGL context itself. Anything it does
 * not track (render targets created by the render pipeline, IBL cube maps) and
 * the context's draw buffers stay in GPU memory until the browser garbage
 * collects the canvas, which iOS Safari does not do promptly under memory
 * pressure. `WEBGL_lose_context` drops all of it at once.
 *
 * The context cannot be reused afterwards, so the viewer mounts a fresh canvas
 * before it creates the next engine.
 */
export function releaseWebGLContext(canvas: HTMLCanvasElement | null): void {
  if (canvas == null) return;
  try {
    const gl = canvas.getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // A lost context throws in some browsers; the canvas is detached and
    // garbage collected either way.
  }
}
