import {
  AlphaMode,
  AnimationComponent,
  Blend,
  Environment,
  Expression,
  GltfImporter,
  LightType,
  Quaternion,
  RenderPass,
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
const TARGET_YAW = -Math.PI * 0.2;
const TARGET_DISTANCE = 2.0;
const TARGET_HEIGHT = 1.5;
const TARGET_RADIUS = 0.38;
const FIRE_DURATION = 1.0;
const AUTO_INTERVAL = 1.4;
const BEAM_COLOR = Vector4.fromCopy4(0.35, 0.9, 1.0, 1);
const ADDITIVE_BLEND = { srcFactor: Blend.One, dstFactor: Blend.One };
const EFFECT_FORWARD_LOCAL = Vector3.fromCopy3(0, 0, 1);
const RIGHT_WRIST_BEND = -1.2;
// The hand bone sits at the wrist. Fingers extend along -X in hand-local
// space, the palm surface faces -Y, and Z spans the palm width.
const PALM_LOCAL = Vector3.fromCopy3(-0.035, -0.008, 0.0);
const IDLE_BOB_AMPLITUDE = 0.02;
const IDLE_BOB_SPEED = 1.3;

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

function copyWorldPosition(entity: ISceneGraphEntity): Vector3 {
  // SceneGraphComponent.worldPosition returns a shared temporary vector.
  const position = entity.getSceneGraph().worldPosition;
  return Vector3.fromCopy3(position.x, position.y, position.z);
}

function copyPalmPosition(entity: ISceneGraphEntity): Vector3 {
  const position = entity.getSceneGraph().matrixInner.multiplyVector3(PALM_LOCAL);
  return Vector3.fromCopy3(position.x, position.y, position.z);
}

/**
 * Applies an additive local-space Euler offset to a bone without discarding
 * the VRM rest rotation.
 */
function applyLocalOffset(
  entity: ISceneGraphEntity | undefined,
  x: number,
  y: number,
  z: number
) {
  if (!entity) return;
  const rest = Quaternion.fromCopyQuaternion(entity.getTransform().localRotation);
  const offset = Quaternion.multiply(
    Quaternion.multiply(
      Quaternion.fromAxisAngle(Vector3.fromCopy3(0, 0, 1), z),
      Quaternion.fromAxisAngle(Vector3.fromCopy3(0, 1, 0), y)
    ),
    Quaternion.fromAxisAngle(Vector3.fromCopy3(1, 0, 0), x)
  );
  entity.getTransform().localRotation = Quaternion.multiply(rest, offset);
}

/**
 * Rotates a bone in world space so its local axis points at a world position.
 * This avoids relying on model-specific local Euler axes for the aiming arm.
 */
function aimBoneAt(
  entity: ISceneGraphEntity | undefined,
  localAxis: Vector3,
  target: Vector3
) {
  if (!entity) return;
  const sceneGraph = entity.getSceneGraph();
  const rotation = Quaternion.fromCopyQuaternion(sceneGraph.rotation);
  const position = copyWorldPosition(entity);
  const currentDirection = rotation.transformVector3(localAxis);
  const desiredDirection = directionBetween(position, target);
  const delta = Quaternion.fromToRotation(currentDirection, desiredDirection);
  sceneGraph.rotation = Quaternion.multiply(delta, rotation);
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
      rotX: -28,
      rotY: 8,
      dolly: 0.8,
      autoRotateDegPerSec: 0.6,
    });

    const vrmExpression = await GltfImporter.importFromUrl(engine, VRM_URL, {
      cameraComponent: orbit.camera,
    });
    const mainPass = vrmExpression.renderPasses[0];
    if (!mainPass) throw new Error('VRM expression has no render pass');

    // The IBL environment belongs to a render pass. MToon materials would pick it up
    // too, so the PBR stage gets a pass of its own and the avatar keeps its toon look.
    // The stage pass is drawn first and clears the canvas; the avatar draws over it.
    const stagePass = new RenderPass(engine);
    stagePass.clearColor = Vector4.fromCopy4(0.012, 0.012, 0.022, 1);
    stagePass.toClearColorBuffer = true;
    stagePass.toClearDepthBuffer = true;
    stagePass.cameraComponent = orbit.camera;
    const stageExpression = new Expression();
    stageExpression.addRenderPasses([stagePass]);

    mainPass.toClearColorBuffer = false;
    mainPass.toClearDepthBuffer = false;
    mainPass.cameraComponent = orbit.camera;

    const rootEntity = mainPass.sceneTopLevelGraphComponents[0]?.entity;
    if (!rootEntity) throw new Error('VRM root entity not found');

    rootEntity.getTransform().localPosition = Vector3.fromCopy3(0, PEDESTAL_TOP, 0);
    rootEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, TARGET_YAW, 0);

    // Place the target along the direction the character faces, then build a
    // combat stance: a forward lean, a staggered lunge, a guarded left arm and
    // a bent right arm whose forearm points at the target.
    const targetBase = Vector3.fromCopy3(
      Math.sin(TARGET_YAW) * TARGET_DISTANCE,
      TARGET_HEIGHT,
      Math.cos(TARGET_YAW) * TARGET_DISTANCE
    );

    const spine = getHumanoidEntity(rootEntity, 'spine');
    const chest = getHumanoidEntity(rootEntity, 'chest');
    const head = getHumanoidEntity(rootEntity, 'head');
    const rightUpperArm = getHumanoidEntity(rootEntity, 'rightUpperArm');
    const rightLowerArm = getHumanoidEntity(rootEntity, 'rightLowerArm');
    const rightHand = getHumanoidEntity(rootEntity, 'rightHand');
    const leftUpperArm = getHumanoidEntity(rootEntity, 'leftUpperArm');
    const leftLowerArm = getHumanoidEntity(rootEntity, 'leftLowerArm');
    const rightUpperLeg = getHumanoidEntity(rootEntity, 'rightUpperLeg');
    const rightLowerLeg = getHumanoidEntity(rootEntity, 'rightLowerLeg');
    const leftUpperLeg = getHumanoidEntity(rootEntity, 'leftUpperLeg');
    const leftLowerLeg = getHumanoidEntity(rootEntity, 'leftLowerLeg');

    applyLocalOffset(spine, 0.18, -0.12, 0);
    applyLocalOffset(chest, 0.16, -0.22, 0);
    applyLocalOffset(leftUpperArm, 0.1, -0.4, -1.15);
    applyLocalOffset(leftLowerArm, 0, -1.3, 0);
    applyLocalOffset(rightUpperLeg, -0.4, 0.05, 0);
    applyLocalOffset(rightLowerLeg, 0.55, 0, 0);
    applyLocalOffset(leftUpperLeg, 0.28, -0.05, 0);
    applyLocalOffset(leftLowerLeg, 0.3, 0, 0);

    const spineRestPosition = spine
      ? Vector3.fromCopy3(
          spine.getTransform().localPosition.x,
          spine.getTransform().localPosition.y,
          spine.getTransform().localPosition.z
        )
      : undefined;

    const entities: ISceneGraphEntity[] = [];

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    floorMaterial.params.baseColorFactor = [0.16, 0.16, 0.21, 1];
    floorMaterial.params.metallicFactor = 0.1;
    floorMaterial.params.roughnessFactor = 0.62;
    const floor = createPlane(engine, {
      width: 14,
      height: 10,
      uSpan: 8,
      vSpan: 8,
      material: floorMaterial,
    });
    entities.push(floor);

    const pedestalMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    pedestalMaterial.params.baseColorFactor = [0.24, 0.24, 0.3, 1];
    pedestalMaterial.params.metallicFactor = 0.35;
    pedestalMaterial.params.roughnessFactor = 0.35;
    const pedestal = createCylinder(engine, {
      radiusBottom: 0.8,
      radiusTop: 0.8,
      height: PEDESTAL_TOP,
      radialSegments: 48,
      material: pedestalMaterial,
    });
    pedestal.localPosition = Vector3.fromCopy3(0, PEDESTAL_TOP / 2, 0);
    entities.push(pedestal);
    stagePass.addEntities([floor, pedestal]);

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
    // Evaluate the stance, then aim the head and right arm in world space. A
    // process between each step refreshes the bone world matrices.
    engine.process([vrmExpression]);

    aimBoneAt(head, Vector3.fromCopy3(0, 0, 1), targetBase);

    if (rightUpperArm != null) {
      const forward = Vector3.fromCopy3(Math.sin(TARGET_YAW), 0, Math.cos(TARGET_YAW));
      const characterRight = Vector3.fromCopy3(-Math.cos(TARGET_YAW), 0, Math.sin(TARGET_YAW));
      const elbowDirection = directionBetween(
        Vector3.fromCopy3(0, 0, 0),
        Vector3.fromCopy3(
          forward.x * 0.45 + characterRight.x * 0.45,
          0.2,
          forward.z * 0.45 + characterRight.z * 0.45
        )
      );
      const shoulder = copyWorldPosition(rightUpperArm);
      aimBoneAt(
        rightUpperArm,
        Vector3.fromCopy3(-1, 0, 0),
        Vector3.fromCopy3(
          shoulder.x + elbowDirection.x,
          shoulder.y + elbowDirection.y,
          shoulder.z + elbowDirection.z
        )
      );
      engine.process([vrmExpression]);
    }

    aimBoneAt(rightLowerArm, Vector3.fromCopy3(-1, 0, 0), targetBase);
    engine.process([vrmExpression]);

    // Cock the wrist upward so the palm faces the target and the beam leaves
    // the palm rather than the wrist.
    applyLocalOffset(rightHand, 0, 0, RIGHT_WRIST_BEND);
    engine.process([vrmExpression]);

    const palmPosition = rightHand
      ? copyPalmPosition(rightHand)
      : Vector3.fromCopy3(0, 1.4, 0);

    const targetMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    targetMaterial.params.baseColorFactor = [0.48, 0.62, 0.76, 1];
    targetMaterial.params.metallicFactor = 0.9;
    targetMaterial.params.roughnessFactor = 0.22;
    const target = createSphere(engine, {
      radius: TARGET_RADIUS,
      widthSegments: 48,
      heightSegments: 32,
      material: targetMaterial,
    });
    target.getTransform().localPosition = targetBase;
    entities.push(target);
    stagePass.addEntities([target]);

    const ibl = await loadDemoIBL(engine);
    stagePass.environment = new Environment(engine, {
      diffuse: ibl.diffuse,
      specular: ibl.specular,
    });

    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 1024;
    const shadowSystem = new ShadowSystem(engine, shadowMapSize);
    const shadowExpressions = shadowSystem.getExpressions(entities);

    const beamMaterial = createFlatMaterial(engine);
    beamMaterial.alphaMode = AlphaMode.Blend;
    beamMaterial.renderState.blendColor = ADDITIVE_BLEND;
    beamMaterial.renderState.blendAlpha = ADDITIVE_BLEND;
    beamMaterial.params.diffuseColorFactor = [0.35, 0.9, 1.0, 0];
    const beam = createCylinder(engine, {
      radiusBottom: 0.05,
      radiusTop: 0.018,
      height: 1,
      radialSegments: 12,
      material: beamMaterial,
    });
    beam.getSceneGraph().isVisible = false;
    mainPass.addEntities([beam]);

    // A small additive sphere at the palm makes the firing point legible even
    // when the Effekseer particles are small.
    const palmMaterial = createFlatMaterial(engine);
    palmMaterial.alphaMode = AlphaMode.Blend;
    palmMaterial.renderState.blendColor = ADDITIVE_BLEND;
    palmMaterial.renderState.blendAlpha = ADDITIVE_BLEND;
    palmMaterial.params.diffuseColorFactor = [0.65, 0.95, 1.0, 0];
    const palmGlow = createSphere(engine, {
      radius: 0.075,
      widthSegments: 16,
      heightSegments: 8,
      material: palmMaterial,
    });
    palmGlow.getSceneGraph().isVisible = false;
    mainPass.addEntities([palmGlow]);

    const fxEntity = effekseerModule.createEffekseerEntity(engine);
    fx = fxEntity.getEffekseer();
    fx.uri = LASER_URL;
    fx.type = 'efk';
    fx.playJustAfterLoaded = false;
    fx.isLoop = false;
    fx.isSoundEnabled = false;
    fx.randomSeed = 1;
    fxEntity.getTransform().localPosition = palmPosition;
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

      if (spine && spineRestPosition) {
        const bob = currentReducedMotion
          ? 0
          : Math.sin(clock * IDLE_BOB_SPEED) * IDLE_BOB_AMPLITUDE;
        spine.getTransform().localPosition = Vector3.fromCopy3(
          spineRestPosition.x,
          spineRestPosition.y + bob,
          spineRestPosition.z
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

      const palm = rightHand ? copyPalmPosition(rightHand) : palmPosition;
      const targetPosition = Vector3.fromCopy3(targetBase.x, targetY, targetBase.z);
      const direction = directionBetween(palm, targetPosition);
      const beamStart = Vector3.fromCopy3(
        palm.x + direction.x * 0.03,
        palm.y + direction.y * 0.03,
        palm.z + direction.z * 0.03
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
      beamMaterial.params.diffuseColorFactor = [BEAM_COLOR.x, BEAM_COLOR.y, BEAM_COLOR.z, firePulse];

      muzzleLight.getTransform().localPosition = Vector3.fromCopy3(
        palm.x + direction.x * 0.04,
        palm.y + direction.y * 0.04,
        palm.z + direction.z * 0.04
      );
      muzzleLightComponent.intensity = firePulse * 3.2;
      impactLight.getTransform().localPosition = targetPosition;
      impactLightComponent.intensity = firePulse * 4.0;

      const palmScale = 1 + firePulse * 0.5;
      palmGlow.getTransform().localPosition = Vector3.fromCopy3(
        palm.x + direction.x * 0.01,
        palm.y + direction.y * 0.01,
        palm.z + direction.z * 0.01
      );
      palmGlow.getTransform().localScale = Vector3.fromCopy3(palmScale, palmScale, palmScale);
      palmGlow.getSceneGraph().isVisible = firePulse > 0.001;
      palmMaterial.params.diffuseColorFactor = [0.65, 0.95, 1.0, firePulse * 0.9];

      fxEntity.getTransform().localPosition = Vector3.fromCopy3(
        palm.x + direction.x * 0.03,
        palm.y + direction.y * 0.03,
        palm.z + direction.z * 0.03
      );
      fxEntity.getTransform().localScale = Vector3.fromCopy3(0.08, 0.08, 0.08);
      fxEntity.getSceneGraph().rotation = Quaternion.fromToRotation(
        EFFECT_FORWARD_LOCAL,
        direction
      );

      firePulse = Math.max(0, firePulse - dt / FIRE_DURATION);

      orbit?.update(dt);
      shadowSystem.setDepthBiasPV(entities);
      engine.process([...shadowExpressions, stageExpression, vrmExpression]);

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
        for (const pass of [stagePass, ...vrmExpression.renderPasses]) {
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
