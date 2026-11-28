import {
  AnimationAssigner,
  AnimationComponent,
  GltfImporter,
  LightType,
  Vector3,
  Vector4,
  VrmaImporter,
  createLightEntity,
  type ISceneGraphEntity,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

/** The public Rhodonite asset bucket hosts the same file (identical MD5). */
const VRM_URL =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/vrm/ema_ko.vrm';
const VRMA_URL = `${import.meta.env.BASE_URL}demos/assets/Walk.vrma`;

const INSTANCE_COUNT = 16;
const GRID_SIZE = 4;
const SPACING = 1.3;
const STATIC_POSE_TIME = 0.2;

/**
 * Sixteen shallow copies of a VRM 1.0 avatar. The copies share the skinned
 * meshes and humanoid skeleton, and all play the same CC0 VRMA walk clip.
 * This follows Rhodonite's InstancedSkinMesh / VRMAnimation samples.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 38,
      zNear: 0.1,
      zFar: 1000,
      rotX: 20,
      rotY: -16,
      dolly: 0.78,
      autoRotateDegPerSec: 2,
    });

    const [vrmExpression, vrma] = await Promise.all([
      GltfImporter.importFromUrl(engine, VRM_URL, {
        cameraComponent: orbit.camera,
      }),
      VrmaImporter.importFromUrl(VRMA_URL),
    ]);

    const mainPass = vrmExpression.renderPasses[0];
    if (!mainPass) throw new Error('VRM expression has no render pass');

    mainPass.clearColor = Vector4.fromCopy4(0.02, 0.018, 0.03, 1);
    mainPass.toClearColorBuffer = true;
    mainPass.toClearDepthBuffer = true;
    mainPass.cameraComponent = orbit.camera;

    const rootEntity = mainPass.sceneTopLevelGraphComponents[0]?.entity;
    if (!rootEntity) throw new Error('VRM root entity not found');

    const assigner = new AnimationAssigner(engine);
    assigner.assignAnimationWithVrma(rootEntity, vrma);

    const arrange = (entity: ISceneGraphEntity, index: number) => {
      const col = index % GRID_SIZE;
      const row = Math.floor(index / GRID_SIZE);
      entity.getTransform().localPosition = Vector3.fromCopy3(
        (col - (GRID_SIZE - 1) / 2) * SPACING,
        0,
        (row - (GRID_SIZE - 1) / 2) * SPACING
      );
      entity.getTransform().localEulerAngles = Vector3.fromCopy3(0, Math.PI, 0);
    };

    arrange(rootEntity, 0);
    const instances: ISceneGraphEntity[] = [rootEntity];
    for (let index = 1; index < INSTANCE_COUNT; index++) {
      const copy = engine.entityRepository.shallowCopyEntity(rootEntity) as ISceneGraphEntity;
      arrange(copy, index);
      mainPass.addEntities([copy]);
      assigner.assignAnimationWithVrma(copy, vrma);
      instances.push(copy);
    }

    orbit.setTargets(instances);

    const light = createLightEntity(engine);
    const lightComponent = light.getLight();
    lightComponent.type = LightType.Directional;
    lightComponent.color = Vector3.fromCopy3(1, 1, 1);
    lightComponent.intensity = 1.5;
    light.localEulerAngles = Vector3.fromCopy3(0, 0, Math.PI / 8);

    const animationEnd = AnimationComponent.getEndInputValue(engine) || 0;
    AnimationComponent.setIsAnimating(engine, true);
    AnimationComponent.setGlobalTime(engine, Math.min(STATIC_POSE_TIME, animationEnd || STATIC_POSE_TIME));

    let started = false;
    let firstFrame = false;
    let elapsed = STATIC_POSE_TIME;
    let lastTime = 0;
    let currentReducedMotion = reducedMotion;

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!currentReducedMotion) {
        elapsed += dt;
        if (animationEnd > 0 && elapsed > animationEnd) elapsed %= animationEnd;
        AnimationComponent.setGlobalTime(engine, elapsed);
      }

      orbit?.update(dt);
      engine.process([vrmExpression]);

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
        engine.startRenderLoop(draw);
      },
      stop() {
        if (!started) return;
        started = false;
        engine.stopRenderLoop();
      },
      resize(nextWidth, nextHeight, nextDpr) {
        const next = sizeCanvas(canvas, nextWidth, nextHeight, nextDpr);
        engine.resizeCanvas(next.width, next.height);
        if (orbit) orbit.camera.aspect = nextWidth / nextHeight;
        mainPass.setViewport(Vector4.fromCopy4(0, 0, next.width, next.height));
      },
      destroy() {
        engine.stopRenderLoop();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        currentReducedMotion = flag;
        orbit?.setReducedMotion(flag);
        if (flag) {
          AnimationComponent.setGlobalTime(
            engine,
            Math.min(STATIC_POSE_TIME, animationEnd || STATIC_POSE_TIME)
          );
        }
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
