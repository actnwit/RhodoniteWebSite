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
