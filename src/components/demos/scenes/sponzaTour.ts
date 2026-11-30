import {
  AnimationComponent,
  CameraComponent,
  ForwardRenderPipeline,
  GltfImporter,
  MeshRendererComponent,
  type CameraComponent as CameraComponentType,
  type Frame,
} from 'rhodonite';
import { createDemoWebGpuEngine } from '../lib/engine';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

/** The 53 MB Sponza light-show asset used by the Rhodonite benchmarks. */
const SPONZA_URL =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/gltf/Sponza_lights_tour.glb';

/**
 * Plays the Sponza camera tour and the 1000-light show on WebGPU.
 *
 * The asset contains two glTF animations with disjoint targets:
 * - `CameraTour` moves the imported TourCamera for 41 seconds.
 * - `LightShow` moves 500 point and 500 spot lights for 8 seconds.
 *
 * Each animation channel gets its own AnimationComponent, so selecting the
 * first track of every component lets both clips play at once instead of
 * blending one track over the other. The same global time drives the clips;
 * each component loops at its own end time. There is no IBL: the scene is lit
 * entirely by the glTF punctual lights, with clustered forward rendering and
 * a six-slot shadow map for the nearest shadow-casting lights.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  const initialSize = sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoWebGpuEngine(canvas);

  try {
    const expression = await GltfImporter.importFromUrl(engine, SPONZA_URL, {
      defaultMaterialHelperArgumentArray: [{ makeOutputSrgb: false }],
    });

    const pipeline = new ForwardRenderPipeline(engine);
    await pipeline.setup(initialSize.width, initialSize.height, {
      isBloom: false,
      isShadow: true,
      // Six shadow slots are allocated (one per shadow-casting light group),
      // so the 1024 map costs ~38 MB. The card is small on phones; 512 keeps
      // the same look at a quarter of the memory.
      shadowMapSize: window.matchMedia('(max-width: 640px)').matches ? 512 : 1024,
    });

    // The Sponza has no environment lighting requirement: all illumination comes
    // from the glTF lights. Disable IBL on both the pipeline and the mesh renderers
    // so the engine's default cube maps cannot leak into the PBR materials.
    pipeline.setDiffuseIBLContribution(0);
    pipeline.setSpecularIBLContribution(0);
    const meshRenderers = engine.componentRepository.getComponentsWithType(
      MeshRendererComponent
    ) as MeshRendererComponent[];
    for (const renderer of meshRenderers) {
      renderer.diffuseCubeMapContribution = 0;
      renderer.specularCubeMapContribution = 0;
    }

    pipeline.setExpressions([expression], { isTransmission: false });

    const mainPass = expression.renderPasses[0];
    // The glTF Expression leaves its render pass camera unset, so the imported
    // TourCamera is the camera the engine renders with. It keeps the glTF's
    // square projection (aspect 1) unless it is updated here, which stretches
    // the image horizontally at the card's 16:9 aspect.
    const cameras = engine.componentRepository.getComponentsWithType(
      CameraComponent
    ) as CameraComponentType[];
    const tourCamera =
      cameras.find((component) => component.fovy === 50 && component.zFar === 200) ??
      cameras[cameras.length - 1];
    const camera = (mainPass?.cameraComponent as CameraComponentType | undefined) ?? tourCamera;
    if (mainPass != null && mainPass.cameraComponent == null && tourCamera != null) {
      mainPass.cameraComponent = tourCamera;
    }
    if (camera != null) {
      camera.aspect = width / height;
    }

    // Each glTF channel target has its own AnimationComponent. Activate the track
    // authored on that component (CameraTour or LightShow) and use the shared global
    // clock so both clips advance together.
    const animationComponents = engine.componentRepository.getComponentsWithType(
      AnimationComponent
    ) as AnimationComponent[];
    for (const component of animationComponents) {
      const tracks = component.getAnimationTrackNames();
      if (tracks.length > 0) {
        component.setActiveAnimationTrack(tracks[0]);
      }
      component.useGlobalTime = true;
      component.isLoop = true;
    }
    AnimationComponent.setIsAnimating(engine, !reducedMotion);

    let started = false;
    let hasStartedLoop = false;
    let firstFrame = false;
    let lastTime = 0;
    let elapsed = 0;
    let reduced = reducedMotion;

    const draw = (frame: Frame) => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!reduced) {
        elapsed += dt;
      }
      AnimationComponent.setGlobalTime(engine, elapsed);
      engine.process(frame);

      if (!firstFrame) {
        firstFrame = true;
        onFirstFrame();
      }
    };

    return {
      start() {
        if (started) return;
        started = true;
        lastTime = performance.now();
        if (!hasStartedLoop) {
          hasStartedLoop = true;
          pipeline.startRenderLoop(draw);
        } else {
          engine.restartRenderLoop();
        }
      },
      stop() {
        if (!started) return;
        started = false;
        engine.stopRenderLoop();
      },
      resize(nextWidth, nextHeight, nextDpr) {
        const next = sizeCanvas(canvas, nextWidth, nextHeight, nextDpr);
        pipeline.resize(next.width, next.height);
        if (camera != null) {
          camera.aspect = nextWidth / nextHeight;
        }
      },
      destroy() {
        engine.stopRenderLoop();
        engine.destroy();
      },
      setReducedMotion(flag) {
        reduced = flag;
        AnimationComponent.setIsAnimating(engine, !flag);
      },
    };
  } catch (error) {
    engine.destroy();
    throw error;
  }
}
