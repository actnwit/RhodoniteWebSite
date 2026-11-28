import { Config, Engine, ProcessApproach } from 'rhodonite';

/**
 * Creates a WebGL2 Rhodonite engine for a demo canvas.
 *
 * Named exports are used throughout the demo code so Vite can tree-shake the
 * unbundled Rhodonite 0.26 build. The default `rhodonite` export is avoided on
 * purpose: it registers gizmos and enables XR loading globally.
 */
export async function createDemoEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  return Engine.init({
    approach: ProcessApproach.WebGL2,
    canvas,
    notToDisplayRnInfoAtInit: true,
    config: new Config({ isClusteredForwardEnabled: false }),
    webglOption: {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
    },
  });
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
