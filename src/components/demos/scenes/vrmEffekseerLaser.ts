import {
  AlphaMode,
  AnimationComponent,
  GltfImporter,
  LightType,
  Quaternion,
  Scalar,
  ShadowSystem,
  Vector3,
  Vector4,
  createCylinder,
  createFlatMaterial,
  createLightEntity,
  createLightWithCameraEntity,
  createPlane,
  createPbrUberMaterial,
  createSphere,
  type EffekseerComponent,
  type ISceneGraphEntity,
} from 'rhodonite';
import { Blend } from 'rhodonite/dist/esm/foundation/definitions/Blend.js';
import { createDemoEngine } from '../lib/engine';
import { ensureEffekseer } from '../lib/effekseer';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

/** The public Rhodonite asset bucket hosts the same file (identical MD5). */
const VRM_URL =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/vrm/ema_ko.vrm';
const LASER_URL = `${import.meta.env.BASE_URL}demos/assets/effekseer/laser01/Laser01.efkefc`;

const PEDESTAL_TOP = 0.15;
const TARGET_DISTANCE = 1.4;
const TARGET_RADIUS = 0.38;
const FIRE_DURATION = 1.0;
const AUTO_INTERVAL = 1.4;
const BEAM_COLOR = Vector4.fromCopy4(0.35, 0.9, 1.0, 1);
const EFFECT_FORWARD_LOCAL = Vector3.fromCopy3(0, 0, 1);

function getHumanoidEntity(
  rootEntity: ISceneGraphEntity,
  boneName: string
): ISceneGraphEntity | undefined {
  const humanoidMap = rootEntity.getTagValue('humanoid_map_name_nodeId') as
    | Map<string, number>
    | undefined;
  const rnEntities = rootEntity.getTagValue('rnEntities') as ISceneGraphEntity[] | undefined;
  const nodeIndex = humanoidMap?.get(boneName);
  return nodeIndex != null ? rnEntities?.[nodeIndex] : undefined;
}

function directionBetween(from: Vector3, to: Vector3): Vector3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6) return Vector3.fromCopy3(0, 0, -1);
  return Vector3.fromCopy3(dx / length, dy / length, dz / length);
}

/**
 * A VRM 1.0 character aims its right arm at a floating PBR target. Rhodonite
 * renders the avatar, stage, target, IBL, shadows and an additive beam core;
 * Effekseer adds the Laser01 particles at the hand. The beam origin and effect
 * entity are driven from the right-hand bone every frame.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;
  let fx: EffekseerComponent | undefined;

  try {
    const effekseerModule = await ensureEffekseer();
    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 36,
      zNear: 0.1,
      zFar: 100,
      rotX: 18,
      rotY: 10,
      dolly: 0.8,
      autoRotateDegPerSec: 1.2,
    });

    const vrmExpression = await GltfImporter.importFromUrl(engine, VRM_URL, {
      cameraComponent: orbit.camera,
    });
    const mainPass = vrmExpression.renderPasses[0];
    if (!mainPass) throw new Error('VRM expression has no render pass');

    mainPass.clearColor = Vector4.fromCopy4(0.012, 0.012, 0.022, 1);
    mainPass.toClearColorBuffer = true;
    mainPass.toClearDepthBuffer = true;
    mainPass.cameraComponent = orbit.camera;

    const rootEntity = mainPass.sceneTopLevelGraphComponents[0]?.entity;
    if (!rootEntity) throw new Error('VRM root entity not found');

    rootEntity.getTransform().localPosition = Vector3.fromCopy3(0, PEDESTAL_TOP, 0);
    rootEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, 0, 0);

    // The ema_ko rest pose has the right arm extended horizontally along -X.
    // Keep that arm as the aiming arm, and lower the left arm so the camera
    // AABB is not dominated by a full T-pose.
    const rightUpperArm = getHumanoidEntity(rootEntity, 'rightUpperArm');
    const rightHand = getHumanoidEntity(rootEntity, 'rightHand');
    const leftUpperArm = getHumanoidEntity(rootEntity, 'leftUpperArm');
    if (leftUpperArm) {
      leftUpperArm.getTransform().localEulerAngles = Vector3.fromCopy3(0, 0, -Math.PI / 3);
    }

    const entities: ISceneGraphEntity[] = [];

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    floorMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.16, 0.16, 0.21, 1));
    floorMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0.1));
    floorMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.62));
    const floor = createPlane(engine, {
      width: 14,
      height: 10,
      uSpan: 8,
      vSpan: 8,
      material: floorMaterial,
    });
    entities.push(floor);

    const pedestalMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    pedestalMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.24, 0.24, 0.3, 1));
    pedestalMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0.35));
    pedestalMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.35));
    const pedestal = createCylinder(engine, {
      radiusBottom: 0.8,
      radiusTop: 0.8,
      height: PEDESTAL_TOP,
      radialSegments: 48,
      material: pedestalMaterial,
    });
    pedestal.localPosition = Vector3.fromCopy3(0, PEDESTAL_TOP / 2, 0);
    entities.push(pedestal);
    mainPass.addEntities([floor, pedestal]);

    const keyLight = createLightWithCameraEntity(engine);
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 2.0;
    keyLightComponent.color = Vector3.fromCopy3(1.0, 0.95, 0.9);
    keyLightComponent.castShadow = true;
    keyLight.localEulerAngles = Vector3.fromCopy3(-0.78, -2.36, 0);
    keyLight.localPosition = Vector3.fromCopy3(-4, 10, -6);

    const fillLight = createLightEntity(engine);
    const fillLightComponent = fillLight.getLight();
    fillLightComponent.type = LightType.Directional;
    fillLightComponent.intensity = 0.45;
    fillLightComponent.color = Vector3.fromCopy3(0.55, 0.68, 1.0);
    fillLight.localEulerAngles = Vector3.fromCopy3(0.55, 0.45, 0.1);

    const muzzleLight = createLightEntity(engine);
    const muzzleLightComponent = muzzleLight.getLight();
    muzzleLightComponent.type = LightType.Point;
    muzzleLightComponent.range = 4;
    muzzleLightComponent.intensity = 0;
    muzzleLightComponent.color = Vector3.fromCopy3(0.3, 0.85, 1.0);

    const impactLight = createLightEntity(engine);
    const impactLightComponent = impactLight.getLight();
    impactLightComponent.type = LightType.Point;
    impactLightComponent.range = 3;
    impactLightComponent.intensity = 0;
    impactLightComponent.color = Vector3.fromCopy3(1.0, 0.55, 0.25);

    AnimationComponent.setIsAnimating(engine, true);
    AnimationComponent.setGlobalTime(engine, 0);
    // Evaluate one frame so the right-hand world matrix is valid before the
    // target and beam are positioned.
    engine.process([vrmExpression]);

    const fallbackHand = Vector3.fromCopy3(0, 1.4, 0);
    // SceneGraphComponent.worldPosition returns a shared temporary vector;
    // copy each value before requesting the next one.
    const handWorld = rightHand?.getSceneGraph().worldPosition;
    const handPosition = handWorld
      ? Vector3.fromCopy3(handWorld.x, handWorld.y, handWorld.z)
      : fallbackHand;
    const shoulderWorld = rightUpperArm?.getSceneGraph().worldPosition;
    const shoulderPosition = shoulderWorld
      ? Vector3.fromCopy3(shoulderWorld.x, shoulderWorld.y, shoulderWorld.z)
      : handPosition;
    const armDirection = directionBetween(shoulderPosition, handPosition);
    const targetBase = Vector3.fromCopy3(
      handPosition.x + armDirection.x * TARGET_DISTANCE,
      handPosition.y + armDirection.y * TARGET_DISTANCE + 0.1,
      handPosition.z + armDirection.z * TARGET_DISTANCE
    );

    const targetMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    targetMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.48, 0.62, 0.76, 1));
    targetMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0.9));
    targetMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.22));
    const target = createSphere(engine, {
      radius: TARGET_RADIUS,
      widthSegments: 48,
      heightSegments: 32,
      material: targetMaterial,
    });
    target.getTransform().localPosition = targetBase;
    entities.push(target);
    mainPass.addEntities([target]);

    const ibl = await loadDemoIBL(engine);
    for (const entity of [floor, pedestal, target]) {
      entity.tryToGetMeshRenderer()?.setIBLCubeMap(ibl.diffuse, ibl.specular);
    }

    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 1024;
    const shadowSystem = new ShadowSystem(engine, shadowMapSize);
    const shadowExpressions = shadowSystem.getExpressions(entities);

    const beamMaterial = createFlatMaterial(engine);
    beamMaterial.alphaMode = AlphaMode.Blend;
    beamMaterial.setBlendFuncFactor(Blend.One, Blend.One);
    beamMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.35, 0.9, 1.0, 0));
    const beam = createCylinder(engine, {
      radiusBottom: 0.05,
      radiusTop: 0.018,
      height: 1,
      radialSegments: 12,
      material: beamMaterial,
    });
    beam.getSceneGraph().isVisible = false;
    mainPass.addEntities([beam]);

    const fxEntity = effekseerModule.createEffekseerEntity(engine);
    fx = fxEntity.getEffekseer();
    fx.uri = LASER_URL;
    fx.type = 'efk';
    fx.playJustAfterLoaded = !reducedMotion;
    fx.isLoop = false;
    fx.isSoundEnabled = false;
    fx.randomSeed = 1;
    fxEntity.getTransform().localPosition = handPosition;
    fxEntity.getTransform().localScale = Vector3.fromCopy3(0.08, 0.08, 0.08);
    mainPass.toRenderEffekseerEffects = true;
    mainPass.addEntities([fxEntity]);

    orbit.setTargets([rootEntity, target]);

    let currentReducedMotion = reducedMotion;
    let autoFire = false;
    let clock = 0;
    let lastTime = 0;
    let firePulse = 0;
    let nextAutoAt = 0;
    let started = false;
    let firstFrame = false;

    const fire = () => {
      firePulse = 1;
      nextAutoAt = clock + AUTO_INTERVAL;
      fx?.play();
    };

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      clock += dt;

      if (!currentReducedMotion) {
        rootEntity.getTransform().localEulerAngles = Vector3.fromCopy3(
          0,
          Math.sin(clock * 0.45) * 0.04,
          0
        );
      }

      const targetY = targetBase.y + (currentReducedMotion ? 0 : Math.sin(clock * 1.3) * 0.08);
      target.getTransform().localPosition = Vector3.fromCopy3(targetBase.x, targetY, targetBase.z);
      if (!currentReducedMotion) {
        target.getTransform().localEulerAngles = Vector3.fromCopy3(0, clock * 0.25, 0);
      }
      const targetPulseScale = 1 + firePulse * 0.06;
      target.getTransform().localScale = Vector3.fromCopy3(
        targetPulseScale,
        targetPulseScale,
        targetPulseScale
      );

      if (autoFire && clock >= nextAutoAt) {
        fire();
      }

      const handWorld = rightHand?.getSceneGraph().worldPosition;
      const hand = handWorld
        ? Vector3.fromCopy3(handWorld.x, handWorld.y, handWorld.z)
        : handPosition;
      const targetPosition = Vector3.fromCopy3(targetBase.x, targetY, targetBase.z);
      const direction = directionBetween(hand, targetPosition);
      const beamStart = Vector3.fromCopy3(
        hand.x + direction.x * 0.15,
        hand.y + direction.y * 0.15,
        hand.z + direction.z * 0.15
      );
      const beamEnd = Vector3.fromCopy3(
        targetPosition.x - direction.x * TARGET_RADIUS,
        targetPosition.y - direction.y * TARGET_RADIUS,
        targetPosition.z - direction.z * TARGET_RADIUS
      );
      const beamLength = Math.max(
        1e-4,
        Math.hypot(beamEnd.x - beamStart.x, beamEnd.y - beamStart.y, beamEnd.z - beamStart.z)
      );
      beam.getTransform().localPosition = Vector3.fromCopy3(
        (beamStart.x + beamEnd.x) / 2,
        (beamStart.y + beamEnd.y) / 2,
        (beamStart.z + beamEnd.z) / 2
      );
      beam.getTransform().localRotation = Quaternion.fromToRotation(
        Vector3.fromCopy3(0, 1, 0),
        direction
      );
      beam.getTransform().localScale = Vector3.fromCopy3(1, beamLength, 1);
      beam.getSceneGraph().isVisible = firePulse > 0.001;
      beamMaterial.setParameter(
        'diffuseColorFactor',
        Vector4.fromCopy4(BEAM_COLOR.x, BEAM_COLOR.y, BEAM_COLOR.z, firePulse)
      );

      muzzleLight.getTransform().localPosition = Vector3.fromCopy3(
        hand.x + direction.x * 0.12,
        hand.y + direction.y * 0.12,
        hand.z + direction.z * 0.12
      );
      muzzleLightComponent.intensity = firePulse * 3.2;
      impactLight.getTransform().localPosition = targetPosition;
      impactLightComponent.intensity = firePulse * 4.0;

      fxEntity.getTransform().localPosition = Vector3.fromCopy3(
        hand.x + direction.x * 0.1,
        hand.y + direction.y * 0.1,
        hand.z + direction.z * 0.1
      );
      fxEntity.getTransform().localScale = Vector3.fromCopy3(0.08, 0.08, 0.08);
      fxEntity.getSceneGraph().rotation = Quaternion.fromToRotation(
        EFFECT_FORWARD_LOCAL,
        direction
      );

      firePulse = Math.max(0, firePulse - dt / FIRE_DURATION);

      orbit?.update(dt);
      shadowSystem.setDepthBiasPV(entities);
      engine.process([...shadowExpressions, vrmExpression]);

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
        fx?.stop();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        currentReducedMotion = flag;
        orbit?.setReducedMotion(flag);
      },
      fire,
      setAutoFire(enabled: boolean) {
        autoFire = enabled;
        // Give the asynchronously loaded effect context a moment before the
        // first automatic shot after (re)initialization.
        if (enabled) nextAutoAt = clock + 1.0;
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
