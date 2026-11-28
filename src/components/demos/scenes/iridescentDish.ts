import { createGltfScene } from '../lib/gltfScene';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

const DISH_URL =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/gltf/IridescentDishWithOlives.glb';

/** A glTF scene using iridescence, transmission and volume extensions. */
export function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  return createGltfScene({
    ...options,
    url: DISH_URL,
    fovy: 30,
    zNear: 0.01,
    zFar: 100,
    dolly: 0.78,
    rotX: 20,
    rotY: -16,
    autoRotateDegPerSec: 5,
    animate: false,
    showEnvironment: true,
    isTransmission: true,
    clearColor: [0.03, 0.028, 0.04, 1],
  });
}
