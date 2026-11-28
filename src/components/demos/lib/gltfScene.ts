import {
  AnimationComponent,
  ForwardRenderPipeline,
  GltfImporter,
  Vector4,
  type Frame,
} from 'rhodonite';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';
import { createDemoEngine } from './engine';
import { createEnvironmentExpression } from './environment';
import { loadDemoIBL } from './ibl';
import { createDemoOrbit, type DemoOrbit } from './orbit';
import { sizeCanvas } from './webgl';

export interface GltfBlendOptions {
  /** First animation track (ratio 0). */
  first: string;
  /** Second animation track (ratio 1). */
  second: string;
  initialRatio?: number;
}

export interface GltfSceneOptions extends CreateDemoSceneOptions {
  url: string;
  fovy: number;
  zNear: number;
  zFar: number;
  /** Distance multiplier. 1 is the farthest framing. */
  dolly: number;
  rotX?: number;
  rotY?: number;
  autoRotateDegPerSec?: number;
  /** Play a glTF skeletal animation track. */
  animate: boolean;
  /** Blend between two animation tracks (requires animate: true). */
  blend?: GltfBlendOptions;
  /** Draw the HDRI environment as the scene background. */
  showEnvironment?: boolean;
  /** Enable the transmission pass (glass-like materials). */
  isTransmission: boolean;
  clearColor: [number, number, number, number];
}

/** Shared ForwardRenderPipeline setup for glTF demos (Fox and Dish). */
export async function createGltfScene(options: GltfSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  const initialSize = sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: options.fovy,
      zNear: options.zNear,
      zFar: options.zFar,
      rotX: options.rotX ?? 20,
      rotY: options.rotY ?? 10,
      dolly: options.dolly,
      autoRotateDegPerSec: options.autoRotateDegPerSec ?? 0,
    });

    const [ibl, expression] = await Promise.all([
      loadDemoIBL(engine, { withEnvironment: options.showEnvironment }),
      GltfImporter.importFromUrl(engine, options.url, {
        cameraComponent: orbit.camera,
        defaultMaterialHelperArgumentArray: [{ makeOutputSrgb: false }],
      }),
    ]);

    const pipeline = new ForwardRenderPipeline(engine);
    await pipeline.setup(initialSize.width, initialSize.height, {
      isBloom: false,
      isShadow: false,
    });
    const envExpression =
      options.showEnvironment && ibl.environment
        ? createEnvironmentExpression(engine, orbit.camera, ibl.environment, options.clearColor)
        : undefined;
    pipeline.setExpressions(envExpression ? [envExpression, expression] : [expression], {
      isTransmission: options.isTransmission,
    });
    pipeline.setIBLTextures(ibl.diffuse, ibl.specular);

    const mainPass = expression.renderPasses[0];
    if (mainPass) {
      mainPass.clearColor = Vector4.fromCopy4(...options.clearColor);
      // The environment pass (or the pipeline's initial pass) clears color.
      mainPass.toClearColorBuffer = envExpression == null;
      mainPass.toClearDepthBuffer = true;
    }

    const targets = mainPass?.sceneTopLevelGraphComponents.map((component) => component.entity) ?? [];
    if (targets.length > 0) orbit.setTargets(targets);

    const rootEntity = mainPass?.sceneTopLevelGraphComponents[0]?.entity;
    const animationState = rootEntity?.tryToGetAnimationState();
    const animationComponents = engine.componentRepository.getComponentsWithType(
      AnimationComponent
    ) as AnimationComponent[];
    let animationEnd = 0;
    let currentBlendRatio = options.blend?.initialRatio ?? 0.5;

    const applyBlendRatio = (ratio: number) => {
      currentBlendRatio = Math.max(0, Math.min(1, ratio));
      if (animationState) {
        animationState.setAnimationBlendingRatio(currentBlendRatio);
      } else {
        for (const component of animationComponents) {
          component.animationBlendingRatio = currentBlendRatio;
        }
      }
    };

    if (options.animate) {
      const tracks = AnimationComponent.getAnimationList(engine);
      const firstTrack = options.blend
        ? tracks.includes(options.blend.first)
          ? options.blend.first
          : tracks.find((name) => /survey/i.test(name)) ?? tracks[0]
        : tracks.find((name) => /walk/i.test(name)) ?? tracks[0];
      const secondTrack = options.blend
        ? tracks.includes(options.blend.second)
          ? options.blend.second
          : tracks.find((name) => /run/i.test(name)) ?? tracks[1] ?? tracks[0]
        : undefined;

      if (options.blend && firstTrack) {
        if (animationState) {
          animationState.setActiveAnimationTrack(firstTrack);
          if (secondTrack) animationState.setSecondActiveAnimationTrack(secondTrack);
          animationState.setUseGlobalTime(true);
          animationState.setIsLoop(true);
          applyBlendRatio(currentBlendRatio);
        } else {
          AnimationComponent.setActiveAnimationForAll(engine, firstTrack);
          for (const component of animationComponents) {
            if (secondTrack) component.setSecondActiveAnimationTrack(secondTrack);
            component.animationBlendingRatio = currentBlendRatio;
          }
        }

        if (secondTrack) {
          const info = AnimationComponent.getAnimationInfo(engine).get(secondTrack);
          animationEnd = info?.maxEndInputTime ?? 0;
        }
      } else if (firstTrack) {
        AnimationComponent.setActiveAnimationForAll(engine, firstTrack);
        animationEnd = AnimationComponent.getEndInputValue(engine) || 0;
      }

      if (animationEnd <= 0) {
        animationEnd = AnimationComponent.getEndInputValue(engine) || 0;
      }
      AnimationComponent.setIsAnimating(engine, !reducedMotion);
    }

    let started = false;
    let hasStartedLoop = false;
    let firstFrame = false;
    let elapsed = 0;
    let lastTime = 0;
    let currentReducedMotion = reducedMotion;

    const draw = (frame: Frame) => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (options.animate && !currentReducedMotion) {
        elapsed += dt;
        if (animationEnd > 0 && elapsed > animationEnd) elapsed %= animationEnd;
        AnimationComponent.setGlobalTime(engine, elapsed);
      }

      orbit?.update(dt);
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
        if (orbit) orbit.camera.aspect = nextWidth / nextHeight;
      },
      destroy() {
        engine.stopRenderLoop();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        currentReducedMotion = flag;
        orbit?.setReducedMotion(flag);
        if (options.animate) {
          AnimationComponent.setIsAnimating(engine, !flag);
          if (flag) AnimationComponent.setGlobalTime(engine, 0);
        }
      },
      setBlendRatio(ratio) {
        applyBlendRatio(ratio);
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
