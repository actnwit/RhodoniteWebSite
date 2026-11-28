import { createGltfScene } from '../lib/gltfScene';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

const FOX_URL = `${import.meta.env.BASE_URL}demos/assets/Fox.glb`;

/** A skinned glTF fox blending its Survey and Run animations. */
export function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  // Leave room for the blend slider on narrow cards.
  const dolly = options.width < 640 ? 0.9 : 0.82;

  return createGltfScene({
    ...options,
    url: FOX_URL,
    fovy: 30,
    zNear: 0.1,
    zFar: 1000,
    dolly,
    rotX: 20,
    rotY: -8,
    autoRotateDegPerSec: 0,
    animate: true,
    blend: { first: 'Survey', second: 'Run', initialRatio: 0.5 },
    isTransmission: false,
    clearColor: [0.02, 0.015, 0.025, 1],
  });
}
