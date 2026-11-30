import { Config, Engine, ProcessApproach } from 'rhodonite';

/**
 * Layer sizes for the per-engine GPU instance-data buffer.
 *
 * Rhodonite sizes the first layer as `MAX_TEXTURE_SIZE² × 16 / 32` bytes and
 * uploads **every layer in full** as an RGBA32F data texture. On GPUs that
 * report a 16384 max texture size (all recent iPhones, iPads and Apple
 * Silicon Macs) that default is a 128 MB texture and a 128 MB JS ArrayBuffer
 * per engine, although these demos only use ~0.2–1 MB of the buffer. Three
 * nearby demo cards were therefore holding ~384 MB of GPU memory before any
 * model or IBL texture was loaded, which makes iOS Safari reload the page
 * under fast scrolling.
 *
 * The ratios are relative to the same 4 GB figure, so a 1/2048 first layer is
 * 2 MB at 16384 (and 512 KB on older 8192 devices). Later layers grow
 * geometrically so a scene that needs more than its first layer still only
 * allocates a few MB, and the list is long enough that a layer can never fall
 * past its end (an out-of-range ratio would produce a NaN-sized buffer).
 */
const WEBGL_INSTANCE_DATA_LAYER_RATIOS = [
  1 / 2048, // 2 MB
  1 / 1024, // 4 MB
  1 / 512, // 8 MB
  1 / 256, // 16 MB
  1 / 128, // 32 MB
  1 / 64, // 64 MB
  1 / 32, // 128 MB
  1 / 16, // 256 MB
];

/**
 * Creates a WebGL2 Rhodonite engine for a demo canvas.
 *
 * Named exports are used throughout the demo code so Vite can tree-shake the
 * unbundled Rhodonite 0.26 build. The default `rhodonite` export is avoided on
 * purpose: it registers gizmos and enables XR loading globally.
 */
export async function createDemoEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  const engine = await Engine.init({
    approach: ProcessApproach.WebGL2,
    canvas,
    notToDisplayRnInfoAtInit: true,
    config: new Config({
      isClusteredForwardEnabled: false,
      // Every WebGL demo has at most one shadow-casting light. maxLightNumber is the shadow-slot
      // count, and ShadowSystem allocates a shadow map layer per slot for both the regular and the
      // point shadow arrays. Keeping it at 1 lets the demos use a 2048 shadow map without the
      // 6-layer allocation (about 300 MB per engine at RG16F + RGBA16F).
      maxLightNumber: 1,
      bufferSizeDivisionRatiosForGPUInstanceDataUsage: WEBGL_INSTANCE_DATA_LAYER_RATIOS,
    }),
    webglOption: {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
    },
  });
  return engine;
}

/**
 * Creates the WebGPU engine used by the Sponza light-tour demo.
 *
 * The asset has 1000 punctual lights, so the clustered-forward grid and
 * per-cluster capacity follow the project's measured Sponza configuration.
 * `maxLightNumber` is the shadow-slot count, not the shaded light count; the
 * 1000 lights reach the shader through the 1024-entry light list.
 */
export async function createDemoWebGpuEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  return Engine.init({
    approach: ProcessApproach.WebGPU,
    canvas,
    notToDisplayRnInfoAtInit: true,
    config: new Config({
      isClusteredForwardEnabled: true,
      clusteredForwardGridSize: [48, 27, 48],
      clusteredForwardLightCapacityPerCluster: 96,
      maxLightNumber: 6,
      maxLightListLength: 1024,
      lightAutoRangeThreshold: 0.01,
      lightRangeScale: 0.8,
    }),
  });
}
