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
