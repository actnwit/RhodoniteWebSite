import {
  AnimationAssigner,
  AnimationComponent,
  GltfImporter,
  LightType,
  PhysicsComponent,
  Scalar,
  Vector3,
  Vector4,
  VrmaImporter,
  createLightEntity,
  createPlane,
  createPbrUberMaterial,
  createSphere,
  type ISceneGraphEntity,
  type VRMSpringBone,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

/** The public Rhodonite asset bucket hosts the same file (identical MD5). */
const VRM_URL =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/vrm/ema_ko.vrm';
const VRMA_URL = `${import.meta.env.BASE_URL}demos/assets/Walk.vrma`;

const EMOTION_NAMES = ['happy', 'angry', 'sad', 'relaxed', 'surprised'] as const;
const EXPRESSION_TRANSITION_SECONDS = 0.7;
const BLINK_DURATION = 0.16;
const BLINK_INTERVAL_MIN = 2.2;
const BLINK_INTERVAL_RANGE = 2.6;

type SpringBoneEntry = {
  bone: VRMSpringBone;
  gravityPower: number;
  gravityDir: Vector3;
  stiffnessForce: number;
  dragForce: number;
};

/**
 * A single VRM 1.0 avatar whose facial expressions are driven through
 * VrmComponent while VRMSpringBone physics animates 29 hair and clothing
 * chains. The walk clip supplies the body motion; a wind control tilts each
 * spring's gravity so the secondary motion is easy to see.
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
      fovy: 34,
      zNear: 0.05,
      zFar: 100,
      rotX: 10,
      rotY: 4,
      dolly: 0.9,
      autoRotateDegPerSec: 1.2,
    });

    const [vrmExpression, vrma] = await Promise.all([
      GltfImporter.importFromUrl(engine, VRM_URL, {
        cameraComponent: orbit.camera,
      }),
      VrmaImporter.importFromUrl(VRMA_URL),
    ]);

    const mainPass = vrmExpression.renderPasses[0];
    if (!mainPass) throw new Error('VRM expression has no render pass');

    mainPass.clearColor = Vector4.fromCopy4(0.014, 0.013, 0.022, 1);
    mainPass.toClearColorBuffer = true;
    mainPass.toClearDepthBuffer = true;
    mainPass.cameraComponent = orbit.camera;

    const rootEntity = mainPass.sceneTopLevelGraphComponents[0]?.entity;
    if (!rootEntity) throw new Error('VRM root entity not found');

    rootEntity.getTransform().localPosition = Vector3.fromCopy3(0, 0, 0);
    rootEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, 0, 0);

    const assigner = new AnimationAssigner(engine);
    assigner.assignAnimationWithVrma(rootEntity, vrma);

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: false, isLighting: true });
    floorMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.075, 0.074, 0.1, 1));
    floorMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0));
    floorMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.82));

    const floor = createPlane(engine, {
      width: 9,
      height: 9,
      uSpan: 1,
      vSpan: 1,
      material: floorMaterial,
    });
    floor.localPosition = Vector3.fromCopy3(0, -0.001, 0);
    mainPass.addEntities([floor]);

    const keyLight = createLightEntity(engine);
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 1.2;
    keyLightComponent.color = Vector3.fromCopy3(1.0, 0.96, 0.92);
    keyLight.localEulerAngles = Vector3.fromCopy3(-0.78, -2.36, 0);
    keyLight.localPosition = Vector3.fromCopy3(-4, 10, -6);

    const fillLight = createLightEntity(engine);
    const fillLightComponent = fillLight.getLight();
    fillLightComponent.type = LightType.Directional;
    fillLightComponent.intensity = 0.32;
    fillLightComponent.color = Vector3.fromCopy3(0.55, 0.68, 1.0);
    fillLight.localEulerAngles = Vector3.fromCopy3(0.55, 0.45, 0.1);

    // Frame the head rather than the whole body so the facial expressions are
    // readable. The VRM importer tags the root with its humanoid node map.
    const humanoidMap = rootEntity.getTagValue('humanoid_map_name_nodeId') as
      | Map<string, number>
      | undefined;
    const rnEntities = rootEntity.getTagValue('rnEntities') as ISceneGraphEntity[] | undefined;
    const headNodeId = humanoidMap?.get('head');
    const headEntity = headNodeId != null ? rnEntities?.[headNodeId] : undefined;

    AnimationComponent.setIsAnimating(engine, true);
    AnimationComponent.setGlobalTime(engine, 0);
    // Evaluate one frame so the bone world matrices are valid before the
    // invisible camera-focus marker is placed at the head.
    engine.process([vrmExpression]);

    if (headEntity != null) {
      const focus = createSphere(engine, {
        radius: 0.16,
        widthSegments: 8,
        heightSegments: 6,
        material: floorMaterial,
      });
      focus.getTransform().localPosition = headEntity.getSceneGraph().worldPosition;
      focus.getSceneGraph().isVisible = false;
      mainPass.addEntities([focus]);
      orbit.setTargets([focus]);
    } else {
      orbit.setTargets([rootEntity]);
    }

    const vrm = rootEntity.tryToGetVrm();
    const vrmExpressions = new Set(vrm?.getExpressionNames() ?? []);
    const emotionNames = EMOTION_NAMES.filter(name => vrmExpressions.has(name));

    const springBones: SpringBoneEntry[] = [];
    const physicsComponents = engine.componentRepository.getComponentsWithType(
      PhysicsComponent
    ) as PhysicsComponent[];
    for (const component of physicsComponents) {
      const spring = component.getVrmSpring();
      if (!spring) continue;
      for (const bone of spring.bones) {
        springBones.push({
          bone,
          gravityPower: bone.gravityPower,
          gravityDir: bone.gravityDir,
          stiffnessForce: bone.stiffnessForce,
          dragForce: bone.dragForce,
        });
      }
    }

    let currentReducedMotion = reducedMotion;
    let wind = 0;
    let lastWind = -1;
    let animationTime = 0;
    let clock = 0;
    let lastTime = 0;
    let nextBlinkAt = BLINK_INTERVAL_MIN;
    let blinkStart = -1;

    const currentWeights = new Map<string, number>();
    const transitionFrom = new Map<string, number>();
    for (const expressionName of emotionNames) {
      currentWeights.set(expressionName, 0);
      transitionFrom.set(expressionName, 0);
    }
    let targetEmotion: string | null = null;
    let transitionElapsed = EXPRESSION_TRANSITION_SECONDS;

    // Cross-fade every expression from its current weight to the new target.
    // Snapshots make a change in the middle of a transition continue smoothly.
    const applyTransition = (progress: number) => {
      if (!vrm || emotionNames.length === 0) return;
      const t = Math.min(1, Math.max(0, progress));
      const eased = t * t * (3 - 2 * t);
      const weights = new Map<string, number>();
      for (const expressionName of emotionNames) {
        const from = transitionFrom.get(expressionName) ?? 0;
        const target = expressionName === targetEmotion ? 1 : 0;
        const weight = from + (target - from) * eased;
        currentWeights.set(expressionName, weight);
        weights.set(expressionName, weight);
      }
      vrm.setExpressionWeights(weights);
    };

    const applyExpression = (name: string | null) => {
      if (name === targetEmotion) return;
      targetEmotion = name;
      transitionElapsed = 0;
      for (const expressionName of emotionNames) {
        transitionFrom.set(expressionName, currentWeights.get(expressionName) ?? 0);
      }
      if (currentReducedMotion) {
        transitionElapsed = EXPRESSION_TRANSITION_SECONDS;
        applyTransition(1);
      }
    };
    applyExpression(null);

    const updateBlink = (time: number) => {
      if (!vrm || !vrmExpressions.has('blink')) return;

      if (time >= nextBlinkAt && blinkStart < 0) {
        blinkStart = time;
        nextBlinkAt = time + BLINK_INTERVAL_MIN + Math.random() * BLINK_INTERVAL_RANGE;
      }

      let blink = 0;
      if (blinkStart >= 0) {
        const progress = (time - blinkStart) / BLINK_DURATION;
        if (progress >= 1) {
          blinkStart = -1;
        } else {
          blink = Math.sin(Math.PI * progress);
        }
      }
      vrm.setExpressionWeight('blink', blink);
    };

    const updateWind = (time: number) => {
      if (springBones.length === 0) return;
      if (wind <= 0.001) {
        if (lastWind === 0) return;
        lastWind = 0;
        for (const entry of springBones) {
          entry.bone.gravityDir = entry.gravityDir;
          entry.bone.gravityPower = entry.gravityPower;
          entry.bone.stiffnessForce = entry.stiffnessForce;
          entry.bone.dragForce = entry.dragForce;
        }
        return;
      }

      lastWind = wind;
      // A mostly horizontal, slowly rotating gravity vector makes hair and
      // cloth swing. Softening stiffness and drag at the same time keeps the
      // motion readable instead of snapping back to the rest pose.
      const gx = Math.sin(time * 2.1) * wind;
      const gz = Math.cos(time * 1.35) * wind * 0.45;
      const gy = -0.4;
      const inverseLength = 1 / Math.hypot(gx, gy, gz);
      const direction = Vector3.fromCopy3(gx * inverseLength, gy * inverseLength, gz * inverseLength);
      for (const entry of springBones) {
        entry.bone.gravityDir = direction;
        entry.bone.gravityPower = entry.gravityPower * (1 + wind * 2.2);
        entry.bone.stiffnessForce = entry.stiffnessForce * (1 - wind * 0.45);
        entry.bone.dragForce = entry.dragForce * (1 - wind * 0.25);
      }
    };

    const animationEnd = AnimationComponent.getEndInputValue(engine) || 0;
    updateWind(0);

    let started = false;
    let firstFrame = false;

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!currentReducedMotion) {
        clock += dt;
        animationTime += dt;
        if (animationEnd > 0 && animationTime > animationEnd) {
          animationTime %= animationEnd;
        }
        AnimationComponent.setGlobalTime(engine, animationTime);
        updateBlink(clock);
        if (transitionElapsed < EXPRESSION_TRANSITION_SECONDS) {
          transitionElapsed = Math.min(
            EXPRESSION_TRANSITION_SECONDS,
            transitionElapsed + dt
          );
          applyTransition(transitionElapsed / EXPRESSION_TRANSITION_SECONDS);
        }
      }

      updateWind(clock);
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
        for (const pass of vrmExpression.renderPasses) {
          pass.setViewport(Vector4.fromCopy4(0, 0, next.width, next.height));
        }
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
          AnimationComponent.setGlobalTime(engine, 0);
          transitionElapsed = EXPRESSION_TRANSITION_SECONDS;
          applyTransition(1);
          vrm?.setExpressionWeight('blink', 0);
        }
      },
      setExpression(name: string) {
        applyExpression(name === 'neutral' ? null : name);
      },
      setWind(strength: number) {
        wind = Math.max(0, Math.min(1, strength));
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
