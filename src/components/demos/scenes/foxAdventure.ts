import {
  AABB,
  AnimationComponent,
  CharacterAnimationController,
  ForwardRenderPipeline,
  GltfImporter,
  LightType,
  Quaternion,
  RapierCharacterControllerStrategy,
  RapierPhysicsStrategy,
  Scalar,
  Vector3,
  Vector4,
  createCharacterControllerEntity,
  createCube,
  createCylinder,
  createFlatMaterial,
  createGroupEntity,
  createLightEntity,
  createLightWithCameraEntity,
  createPbrUberMaterial,
  createRing,
  createSphere,
  type Frame,
  type ISceneGraphEntity,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { ensureRapier } from '../lib/rapier';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

const FOX_URL = `${import.meta.env.BASE_URL}demos/assets/Fox.glb`;
// The courtyard is 56 m across, so the Fox moves faster than in the small
// garden. The original values are kept as the clip calibration references,
// which makes Walk/Run play faster instead of only sliding over the ground.
const WALK_SPEED = 2.2;
const RUN_SPEED = 5.5;
const ANIM_REFERENCE_WALK_SPEED = 1.4;
const ANIM_REFERENCE_RUN_SPEED = 3.6;
const COLLECT_DISTANCE = 0.95;
const GATE_Z = -18;
const GOAL_CROSS_HALF_WIDTH = 1.05;
const SPARK_COUNT = 28;
// The Fox capsule is shifted toward the nose to match the long quadruped.
const FOX_CAPSULE_FORWARD = 1.1;
const FOX_SPAWN = Vector3.fromCopy3(0, 0.2, 14);

const ORB_POSITIONS = [
  [1.5, 0.9, 10.5],
  [-10.5, 0.9, 8],
  [10.5, 0.9, 5],
  [-14, 3.3, 0],
  [14, 3.3, 0],
  [0, 0.9, -3],
  [-8, 0.9, -12],
  [8, 0.9, -15],
] as const;

const ORB_COLORS = [
  [0.2, 3.2, 3.0, 1],
  [3.2, 0.35, 2.4, 1],
  [3.4, 2.2, 0.2, 1],
  [0.4, 2.8, 1.2, 1],
] as const;

const SPARK_COLORS = [
  [3.2, 3.0, 0.7],
  [0.5, 3.4, 1.2],
  [0.4, 1.6, 3.4],
  [3.2, 0.6, 2.8],
] as const;

function copyPosition(entity: ISceneGraphEntity): Vector3 {
  const position = entity.getSceneGraph().worldPosition;
  return Vector3.fromCopy3(position.x, position.y, position.z);
}

function makePbrMaterial(
  engine: Parameters<typeof createPbrUberMaterial>[0],
  color: [number, number, number, number],
  metallic: number,
  roughness: number
) {
  const material = createPbrUberMaterial(engine, { isLighting: true, isShadow: true });
  material.setParameter('baseColorFactor', Vector4.fromCopy4(...color));
  material.setParameter('metallicFactor', Scalar.fromCopyNumber(metallic));
  material.setParameter('roughnessFactor', Scalar.fromCopyNumber(roughness));
  // The ForwardRenderPipeline renders into a linear HDR buffer and applies
  // tone mapping afterwards, so materials must not encode to sRGB here.
  material.setParameter('makeOutputSrgb', Scalar.fromCopyNumber(0));
  return material;
}

/**
 * A third-person Fox adventure in a moonlit PBR garden. The Fox is moved by a
 * Rapier kinematic character controller, animated with its Survey/Walk/Run
 * clips, and followed by an orbit camera. Glowing orbs and a gate are rendered
 * through Rhodonite's ForwardRenderPipeline with bloom and shadows.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame, onCollect, onGoal } = options;
  const initialSize = sizeCanvas(canvas, width, height, dpr);

  await ensureRapier();
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;
  let pipeline: ForwardRenderPipeline | undefined;
  let characterAnimation: CharacterAnimationController | undefined;

  try {
    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 40,
      zNear: 0.1,
      zFar: 100,
      rotX: 0,
      rotY: -12,
      dolly: 0.86,
      autoRotateDegPerSec: 0,
      followTargetAABB: true,
    });

    const foxExpression = await GltfImporter.importFromUrl(engine, FOX_URL, {
      defaultMaterialHelperArgumentArray: [{ makeOutputSrgb: false }],
    });
    const mainPass = foxExpression.renderPasses[0];
    if (!mainPass) throw new Error('Fox expression has no render pass');

    mainPass.clearColor = Vector4.fromCopy4(0.004, 0.007, 0.018, 1);
    mainPass.toClearColorBuffer = true;
    mainPass.toClearDepthBuffer = true;
    mainPass.cameraComponent = orbit.camera;

    // The Fox GLB has separate top-level skeleton and skinned-mesh roots.
    // Parent both under one model group so the character controller moves the
    // whole fox, and use their merged AABB for the camera/capsule.
    const foxRoots = mainPass.sceneTopLevelGraphComponents.map(component => component.entity);
    const foxRoot = foxRoots[0];
    if (!foxRoot || foxRoots.length === 0) throw new Error('Fox root entity not found');

    // The Fox glTF mesh is authored at about 79 units tall and its skinned
    // AABB is not reliable before the first render, so scale/center it from
    // the known asset bounds. The result is a 1.7 m character.
    const foxScale = 1.7 / 79.03;
    const foxModelCenter = Vector3.fromCopy3(0, 39.39, -10.73);
    const foxModelMinY = -0.12;

    const characterEntity = createCharacterControllerEntity(engine);
    const modelRoot = createGroupEntity(engine);
    characterEntity.addChild(modelRoot.getSceneGraph());
    for (const root of foxRoots) {
      modelRoot.addChild(root.getSceneGraph());
    }
    const modelBaseX = -foxModelCenter.x * foxScale;
    const modelBaseY = -foxModelMinY * foxScale;
    const modelBaseZ = -foxModelCenter.z * foxScale;
    modelRoot.getTransform().localScale = Vector3.fromCopy3(foxScale, foxScale, foxScale);
    modelRoot.getTransform().localPosition = Vector3.fromCopy3(modelBaseX, modelBaseY, modelBaseZ);
    characterEntity.position = FOX_SPAWN;

    const characterShape = characterEntity.getShape();
    characterShape.isShapeGizmoVisible = false;
    // The Fox is a long quadruped: a narrow centered capsule lets the head
    // sink into pillars and walls. Use a wider capsule shifted toward the
    // nose so the visible front stops at the wall while the tail trails
    // behind. The Fox always turns toward its movement direction, so the
    // shifted side is always the one facing obstacles.
    const capsuleAabb = new AABB();
    capsuleAabb.minPoint = Vector3.fromCopy3(-0.55, 0, -0.55);
    capsuleAabb.maxPoint = Vector3.fromCopy3(0.55, 1.7, 0.55);
    const shapeIndex = characterShape.addCapsuleFromAabb(capsuleAabb, {
      origin: Vector3.fromCopy3(0, 0, -FOX_CAPSULE_FORWARD),
      maxRadiusToHeightRatio: 0.35,
    });
    const characterController = characterEntity.getCharacterController();
    characterController.setup(new RapierCharacterControllerStrategy(), {
      shapeIndex,
      maxStepHeight: 0.25,
      minStepWidth: 0.2,
      snapToGroundDistance: 0.15,
    });
    // The Fox glTF faces +Z; turn it toward the gate at the start. This has to
    // happen after setup(), which snapshots the entity's current transform.
    characterEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, Math.PI, 0);

    const entities: ISceneGraphEntity[] = [];

    const groundMaterial = makePbrMaterial(
      engine,
      [0.026, 0.042, 0.046, 1],
      0.05,
      0.9
    );
    // A slab instead of createPlane: the plane helper derives a thick physics
    // box from its size, which left the Fox floating above the visual floor.
    // With a cube the collider top and the drawn surface share y = 0.
    const ground = createCube(engine, {
      widthVector: Vector3.fromCopy3(56, 0.4, 56),
      material: groundMaterial,
      physics: { use: true, move: false, density: 1, friction: 0.9, restitution: 0 },
    });
    ground.localPosition = Vector3.fromCopy3(0, -0.2, 0);
    entities.push(ground);

    // --- Level geometry -------------------------------------------------
    // A walled courtyard with a pillar-lined avenue, two raised platforms
    // reached by ramps, ruins and a shrine behind the neon gate.
    const stoneMaterial = makePbrMaterial(engine, [0.052, 0.062, 0.082, 1], 0, 0.85);
    const darkStoneMaterial = makePbrMaterial(engine, [0.028, 0.034, 0.048, 1], 0, 0.9);
    const bandCyanMaterial = createFlatMaterial(engine);
    bandCyanMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.25, 2.6, 3.0, 1));
    const bandMagentaMaterial = createFlatMaterial(engine);
    bandMagentaMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(2.6, 0.3, 2.2, 1));
    const wallStripMaterial = createFlatMaterial(engine);
    wallStripMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.3, 2.4, 2.8, 1));

    const addBox = (
      size: [number, number, number],
      position: [number, number, number],
      material: ReturnType<typeof makePbrMaterial>,
      rotation?: [number, number, number]
    ) => {
      const box = createCube(engine, {
        widthVector: Vector3.fromCopy3(...size),
        material,
        physics: { use: true, move: false, density: 1, friction: 0.9, restitution: 0 },
      });
      box.localPosition = Vector3.fromCopy3(...position);
      if (rotation != null) box.localEulerAngles = Vector3.fromCopy3(...rotation);
      entities.push(box);
      return box;
    };

    const addPillar = (
      x: number,
      z: number,
      radius: number,
      height: number,
      band: 'cyan' | 'magenta' | null
    ) => {
      const pillar = createCylinder(engine, {
        radiusBottom: radius,
        radiusTop: radius,
        height,
        radialSegments: 12,
        material: stoneMaterial,
        physics: { use: true, move: false, density: 1, friction: 0.8, restitution: 0 },
      });
      pillar.localPosition = Vector3.fromCopy3(x, height / 2, z);
      entities.push(pillar);
      if (band != null) {
        const ring = createCylinder(engine, {
          radiusBottom: radius + 0.03,
          radiusTop: radius + 0.03,
          height: 0.16,
          radialSegments: 12,
          material: band === 'cyan' ? bandCyanMaterial : bandMagentaMaterial,
        });
        ring.localPosition = Vector3.fromCopy3(x, height * 0.62, z);
        entities.push(ring);
      }
    };

    // Perimeter walls.
    addBox([55.2, 2.6, 0.7], [0, 1.3, -27.6], darkStoneMaterial);
    addBox([55.2, 2.6, 0.7], [0, 1.3, 27.6], darkStoneMaterial);
    addBox([0.7, 2.6, 55.2], [-27.6, 1.3, 0], darkStoneMaterial);
    addBox([0.7, 2.6, 55.2], [27.6, 1.3, 0], darkStoneMaterial);

    // Corner towers.
    for (const [x, z] of [
      [-26, -26],
      [26, -26],
      [-26, 26],
      [26, 26],
    ] as const) {
      addPillar(x, z, 1.7, 10, 'cyan');
    }

    // Avenue pillars flanking the path from the spawn to the gate.
    const avenueZ = [10, 2, -6, -12];
    avenueZ.forEach((z, index) => {
      addPillar(-6, z, 0.9, 7.5, index % 2 === 0 ? 'magenta' : 'cyan');
      addPillar(6, z, 0.9, 7.5, index % 2 === 0 ? 'cyan' : 'magenta');
    });

    // Raised side platforms with ramps.
    addBox([10, 2.4, 10], [-14, 1.2, 0], stoneMaterial);
    addBox([10, 2.4, 10], [14, 1.2, 0], stoneMaterial);
    // 2.4 m rise over a 7 m run (~19 degrees), wide enough for the fox.
    addBox([4, 0.35, 7.4], [-14, 1.2, 8.5], stoneMaterial, [0.3303, 0, 0]);
    addBox([4, 0.35, 7.4], [14, 1.2, 8.5], stoneMaterial, [0.3303, 0, 0]);

    // Low ruin walls that create side alleys without blocking the route.
    addBox([8, 1.4, 0.7], [-19, 0.7, -10], stoneMaterial);
    addBox([8, 1.4, 0.7], [19, 0.7, -10], stoneMaterial);
    addBox([0.7, 1.8, 9], [-19, 0.9, 10], stoneMaterial);
    addBox([0.7, 1.8, 7], [19, 0.9, 5], stoneMaterial);

    // Scattered boulders.
    addPillar(-21, 16, 0.7, 1.2, null);
    addPillar(21, 14, 0.65, 1.0, null);
    addPillar(-22, -4, 0.75, 1.3, null);
    addPillar(22, -14, 0.6, 1.1, null);

    // Shrine framing the goal gate: two megapillars and a lit back wall.
    addPillar(-4.4, GATE_Z, 1.1, 9.5, 'magenta');
    addPillar(4.4, GATE_Z, 1.1, 9.5, 'magenta');
    addBox([22, 6, 1], [0, 3, -22], darkStoneMaterial);
    for (const x of [-4, 0, 4]) {
      const strip = createCube(engine, {
        widthVector: Vector3.fromCopy3(0.22, 4.2, 0.12),
        material: wallStripMaterial,
      });
      strip.localPosition = Vector3.fromCopy3(x, 3, -21.45);
      entities.push(strip);
    }

    const gateMaterial = createFlatMaterial(engine);
    gateMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(1.8, 0.35, 3.0, 1));
    const gateParts: { size: Vector3; position: Vector3 }[] = [
      { size: Vector3.fromCopy3(0.35, 2.4, 0.4), position: Vector3.fromCopy3(-1.35, 1.2, 0) },
      { size: Vector3.fromCopy3(0.35, 2.4, 0.4), position: Vector3.fromCopy3(1.35, 1.2, 0) },
      { size: Vector3.fromCopy3(3.05, 0.3, 0.4), position: Vector3.fromCopy3(0, 2.55, 0) },
    ];
    for (const part of gateParts) {
      const gatePart = createCube(engine, {
        widthVector: part.size,
        material: gateMaterial,
        physics: { use: true, move: false, density: 1, friction: 0.8, restitution: 0 },
      });
      gatePart.localPosition = Vector3.fromCopy3(part.position.x, part.position.y, GATE_Z);
      entities.push(gatePart);
    }

    // Goal celebration: an expanding ground ring plus a burst of glowing
    // sparks. Both are flat emissive materials so the pipeline's bloom picks
    // them up. They stay invisible until the Fox passes through the gate.
    const shockwaveMaterial = createFlatMaterial(engine);
    shockwaveMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.4, 3.2, 1.1, 1));
    const shockwave = createRing(engine, {
      radius: 0.8,
      thickness: 0.08,
      segments: 48,
      axis: 'y',
      material: shockwaveMaterial,
    });
    shockwave.getSceneGraph().isVisible = false;
    shockwave.getTransform().localPosition = Vector3.fromCopy3(0, 0.06, GATE_Z);
    shockwave.getTransform().localScale = Vector3.fromCopy3(0.3, 1, 0.3);

    const sparkMaterials = SPARK_COLORS.map(([r, g, b]) => {
      const material = createFlatMaterial(engine);
      material.setParameter('diffuseColorFactor', Vector4.fromCopy4(r, g, b, 1));
      return material;
    });
    const sparks = Array.from({ length: SPARK_COUNT }, (_, index) => {
      const entity = createSphere(engine, {
        radius: 0.055,
        widthSegments: 8,
        heightSegments: 6,
        material: sparkMaterials[index % sparkMaterials.length],
      });
      entity.getSceneGraph().isVisible = false;
      entity.getTransform().localPosition = Vector3.fromCopy3(0, 2.6, GATE_Z);
      return {
        entity,
        velocityX: 0,
        velocityY: 0,
        velocityZ: 0,
        life: 0,
      };
    });

    const keyLight = createLightWithCameraEntity(engine);
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 1.6;
    keyLightComponent.color = Vector3.fromCopy3(0.62, 0.72, 1.0);
    keyLightComponent.castShadow = true;
    keyLight.localEulerAngles = Vector3.fromCopy3(-0.75, 0.45, 0);
    keyLight.localPosition = Vector3.fromCopy3(-4, 9, 5);

    const gateLight = createLightEntity(engine);
    const gateLightComponent = gateLight.getLight();
    gateLightComponent.type = LightType.Point;
    gateLightComponent.range = 7;
    gateLightComponent.intensity = 4;
    gateLightComponent.color = Vector3.fromCopy3(0.6, 0.2, 1.0);
    gateLight.localPosition = Vector3.fromCopy3(0, 1.6, GATE_Z);

    const ibl = await loadDemoIBL(engine);

    const orbs = ORB_POSITIONS.map(([x, y, z], index) => {
      const material = createFlatMaterial(engine);
      material.setParameter(
        'diffuseColorFactor',
        (() => {
          const color = ORB_COLORS[index % ORB_COLORS.length];
          return Vector4.fromCopy4(color[0], color[1], color[2], color[3]);
        })()
      );
      const entity = createSphere(engine, {
        radius: 0.16,
        widthSegments: 20,
        heightSegments: 14,
        material,
      });
      entity.getTransform().localPosition = Vector3.fromCopy3(x, y, z);
      return {
        entity,
        base: Vector3.fromCopy3(x, y, z),
        phase: index * 0.8,
        collected: false,
      };
    });

    // Invisible camera-focus sphere: the orbiting camera needs a stable AABB
    // while the skinned Fox is animated and moved by the controller.
    const focusMaterial = createFlatMaterial(engine);
    focusMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0, 0, 0, 0));
    const focus = createSphere(engine, {
      radius: 0.9,
      widthSegments: 8,
      heightSegments: 6,
      material: focusMaterial,
    });
    focus.getSceneGraph().isVisible = false;
    focus.getTransform().localPosition = Vector3.fromCopy3(0, 0.9, 0);
    characterEntity.addChild(focus.getSceneGraph());

    mainPass.addEntities([
      ...entities,
      ...orbs.map(orb => orb.entity),
      focus,
      shockwave,
      ...sparks.map(spark => spark.entity),
    ]);
    orbit.setTargets([focus]);

    pipeline = new ForwardRenderPipeline(engine);
    const setupResult = await pipeline.setup(initialSize.width, initialSize.height, {
      isBloom: true,
      isShadow: true,
      shadowMapSize: window.matchMedia('(max-width: 640px)').matches ? 512 : 2048,
    });
    if (setupResult.isErr()) {
      throw new Error('ForwardRenderPipeline setup failed');
    }
    pipeline.setExpressions([foxExpression], { isTransmission: false });
    pipeline.setIBLTextures(ibl.diffuse, ibl.specular);
    // The Wooden Lounge HDRI is bright for an indoor scene; dial the ambient
    // down so the orbs, gate and key light keep the moonlit mood.
    pipeline.setDiffuseIBLContribution(0.7);
    pipeline.setSpecularIBLContribution(0.7);

    AnimationComponent.setIsAnimating(engine, true);
    const mapping = {
      idle: ['Survey'],
      walk: ['Walk'],
      run: ['Run'],
    };
    characterAnimation = new CharacterAnimationController(
      characterController,
      foxRoot,
      mapping,
      {
        referenceWalkSpeed: ANIM_REFERENCE_WALK_SPEED,
        referenceRunSpeed: ANIM_REFERENCE_RUN_SPEED,
        runSpeedThreshold: 3.5,
        maxPlaybackSpeed: 1.8,
        crossFadeDuration: 0.2,
      }
    );
    for (let step = 0; step < 8 && !characterController.isGrounded; step++) {
      RapierPhysicsStrategy.update(undefined, 1 / 60, engine);
    }
    characterAnimation.initialize('idle');

    // Rhodonite keeps the outgoing clip as the second active sampler after a
    // crossfade. Animated values wrap at min(firstDuration, secondDuration),
    // so the new clip would loop at the outgoing clip's end time (for the Fox:
    // Run is cut at Walk's 0.71 s, and Idle at Walk's end). Once the blend has
    // finished, collapse both sampler slots onto the current track.
    const animationState = foxRoot.tryToGetAnimationState();
    let commitAnimTrack = false;

    const pressedKeys = new Set<string>();
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
        pressedKeys.add(event.code);
        event.preventDefault();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => pressedKeys.delete(event.code);
    const onWindowBlur = () => pressedKeys.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    let externalMoveX = 0;
    let externalMoveY = 0;
    // Track the character yaw ourselves: reading it back from Euler angles is
    // ambiguous at 180 degrees (the quaternion is fine, but the decomposition
    // can pick an equivalent representation with a different Y angle).
    let facingYaw = Math.PI;
    let modelTilt = Quaternion.fromCopy4(0, 0, 0, 1);
    let modelDrop = 0;
    let collected = 0;
    let gateOpened = false;
    let goalReached = false;
    let goalTime = 0;
    let shockwaveLife = 0;
    let gateFlashSettled = false;
    let prevFoxZ = FOX_SPAWN.z;
    let clock = 0;
    let lastTime = 0;
    let started = false;
    let firstFrame = false;
    let currentReducedMotion = reducedMotion;

    onCollect?.(0, orbs.length);

    const openGate = () => {
      if (gateOpened) return;
      gateOpened = true;
      gateMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.35, 3.4, 1.0, 1));
      gateLightComponent.color = Vector3.fromCopy3(0.25, 1.0, 0.45);
      gateLightComponent.intensity = 7;
    };

    const launchGoalEffect = () => {
      if (goalReached) return;
      goalReached = true;
      goalTime = 0;
      gateFlashSettled = false;
      onGoal?.();
      if (currentReducedMotion) return;

      shockwaveLife = 0.9;
      shockwave.getSceneGraph().isVisible = true;
      shockwave.getTransform().localScale = Vector3.fromCopy3(0.3, 1, 0.3);
      for (let index = 0; index < sparks.length; index++) {
        const spark = sparks[index];
        const angle = (index / sparks.length) * Math.PI * 2;
        const spread = 1.4 + (index % 5) * 0.45;
        spark.entity.getTransform().localPosition = Vector3.fromCopy3(
          Math.cos(angle) * 0.35,
          1.8,
          GATE_Z + Math.sin(angle) * 0.35
        );
        spark.entity.getTransform().localScale = Vector3.fromCopy3(1, 1, 1);
        spark.velocityX = Math.cos(angle) * spread;
        spark.velocityY = 2.6 + (index % 4) * 0.5;
        spark.velocityZ = Math.sin(angle) * spread;
        spark.life = 1.1 + (index % 4) * 0.15;
        spark.entity.getSceneGraph().isVisible = true;
      }
    };

    const collectOrbs = () => {
      if (collected === orbs.length) return;
      const foxPosition = copyPosition(characterEntity);
      for (const orb of orbs) {
        if (orb.collected) continue;
        const dx = orb.base.x - foxPosition.x;
        const dz = orb.base.z - foxPosition.z;
        if (Math.hypot(dx, dz) < COLLECT_DISTANCE) {
          orb.collected = true;
          orb.entity.getSceneGraph().isVisible = false;
          collected++;
          onCollect?.(collected, orbs.length);
        }
      }
      if (collected === orbs.length) openGate();
    };

    const draw = (frame: Frame) => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      clock += dt;

      if (!currentReducedMotion) {
        for (const orb of orbs) {
          if (orb.collected) continue;
          orb.entity.getTransform().localPosition = Vector3.fromCopy3(
            orb.base.x,
            orb.base.y + Math.sin(clock * 1.4 + orb.phase) * 0.09,
            orb.base.z
          );
          orb.entity.getTransform().localEulerAngles = Vector3.fromCopy3(
            0,
            clock * 0.8 + orb.phase,
            0
          );
        }
      }

      const keyboardX =
        (pressedKeys.has('KeyD') ? 1 : 0) - (pressedKeys.has('KeyA') ? 1 : 0);
      const keyboardY =
        (pressedKeys.has('KeyW') ? 1 : 0) - (pressedKeys.has('KeyS') ? 1 : 0);
      let inputX = externalMoveX + keyboardX;
      let inputY = externalMoveY + keyboardY;
      const inputLength = Math.hypot(inputX, inputY);
      if (inputLength > 1) {
        inputX /= inputLength;
        inputY /= inputLength;
      }
      const magnitude = Math.min(1, inputLength);
      const stickMagnitude = Math.hypot(externalMoveX, externalMoveY);
      const isRunning =
        pressedKeys.has('ShiftLeft') ||
        pressedKeys.has('ShiftRight') ||
        stickMagnitude > 0.65;
      const speed = magnitude * (isRunning ? RUN_SPEED : WALK_SPEED);

      const cameraForward = Vector3.subtract(
        orbit!.camera.directionInner,
        orbit!.camera.eyeInner
      );
      const flatForward = Vector3.fromCopy3(cameraForward.x, 0, cameraForward.z);
      const forward =
        flatForward.length() > 0.0001
          ? Vector3.normalize(flatForward)
          : Vector3.fromCopy3(0, 0, -1);
      const right = Vector3.cross(forward, Vector3.fromCopy3(0, 1, 0));
      let movement = Vector3.add(
        Vector3.multiply(forward, inputY),
        Vector3.multiply(right, inputX)
      );
      if (movement.length() > 1) {
        movement = Vector3.normalize(movement);
      }
      characterController.setDesiredHorizontalVelocity(
        Vector3.multiply(movement, speed)
      );

      if (magnitude > 0.05) {
        const targetYaw = Math.atan2(movement.x, movement.z);
        const deltaYaw = Math.atan2(
          Math.sin(targetYaw - facingYaw),
          Math.cos(targetYaw - facingYaw)
        );
        facingYaw += deltaYaw * Math.min(1, dt * 12);
        if (facingYaw > Math.PI) facingYaw -= Math.PI * 2;
        if (facingYaw < -Math.PI) facingYaw += Math.PI * 2;
        characterEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, facingYaw, 0);
      }

      // The capsule contact point sits FOX_CAPSULE_FORWARD ahead of the model
      // origin. On a slope that lifts the model off the visual surface, so
      // align the model with the ground normal and lower it by the same
      // amount. The correction is smoothed to avoid popping at ramp edges.
      const groundContact = characterController.groundContact;
      let targetTilt = Quaternion.fromCopy4(0, 0, 0, 1);
      let targetDrop = 0;
      if (characterController.isGrounded && groundContact != null) {
        const normal = groundContact.normal;
        const nx = normal.x;
        const ny = normal.y;
        const nz = normal.z;
        if (ny < 0.995 && ny > 0.05) {
          const sinYaw = Math.sin(facingYaw);
          const cosYaw = Math.cos(facingYaw);
          targetDrop = (-FOX_CAPSULE_FORWARD * (nx * sinYaw + nz * cosYaw)) / ny;
          const localNx = nx * cosYaw - nz * sinYaw;
          const localNz = nx * sinYaw + nz * cosYaw;
          targetTilt = Quaternion.fromToRotation(
            Vector3.fromCopy3(0, 1, 0),
            Vector3.fromCopy3(localNx, ny, localNz)
          );
        }
      }
      const tiltBlend = Math.min(1, dt * 12);
      modelTilt = Quaternion.qlerp(modelTilt, targetTilt, tiltBlend);
      modelDrop += (targetDrop - modelDrop) * tiltBlend;
      modelRoot.getTransform().localRotation = modelTilt;
      modelRoot.getTransform().localPosition = Vector3.fromCopy3(
        modelBaseX,
        modelBaseY - modelDrop,
        modelBaseZ
      );

      characterAnimation?.update(dt);
      if (animationState != null) {
        if (animationState.isBlending) {
          commitAnimTrack = true;
        } else if (commitAnimTrack) {
          commitAnimTrack = false;
          const activeTrack = characterAnimation?.selection.activeTrack;
          if (activeTrack != null) {
            animationState.setFirstActiveAnimationTrack(activeTrack);
            animationState.setSecondActiveAnimationTrack(activeTrack);
          }
        }
      }
      collectOrbs();

      const foxPosition = copyPosition(characterEntity);
      if (
        !goalReached &&
        gateOpened &&
        Math.abs(foxPosition.x) < GOAL_CROSS_HALF_WIDTH &&
        (prevFoxZ - GATE_Z) * (foxPosition.z - GATE_Z) <= 0 &&
        Math.abs(foxPosition.z - GATE_Z) < 1.5
      ) {
        launchGoalEffect();
      }
      prevFoxZ = foxPosition.z;

      if (goalReached) {
        goalTime += dt;
        if (goalTime < 1) {
          const flash = 1 - goalTime;
          gateMaterial.setParameter(
            'diffuseColorFactor',
            Vector4.fromCopy4(0.35 + 0.6 * flash, 3.4 + 0.3 * flash, 0.9 + 0.15 * flash, 1)
          );
          gateLightComponent.intensity = 8 + 5 * flash;
        } else if (!gateFlashSettled) {
          gateFlashSettled = true;
          gateMaterial.setParameter('diffuseColorFactor', Vector4.fromCopy4(0.35, 3.4, 1.0, 1));
          gateLightComponent.intensity = 8;
        }

        if (!currentReducedMotion) {
          if (shockwaveLife > 0) {
            shockwaveLife -= dt;
            if (shockwaveLife <= 0) {
              shockwave.getSceneGraph().isVisible = false;
            } else {
              const progress = 1 - shockwaveLife / 0.9;
              const scale = 0.3 + progress * 4.5;
              shockwave.getTransform().localScale = Vector3.fromCopy3(scale, 1, scale);
            }
          }
          for (const spark of sparks) {
            if (spark.life <= 0) continue;
            spark.life -= dt;
            if (spark.life <= 0) {
              spark.entity.getSceneGraph().isVisible = false;
              continue;
            }
            const position = spark.entity.getTransform().localPosition;
            const nextX = position.x + spark.velocityX * dt;
            const nextY = position.y + spark.velocityY * dt;
            const nextZ = position.z + spark.velocityZ * dt;
            spark.velocityY -= 6 * dt;
            spark.entity.getTransform().localPosition = Vector3.fromCopy3(nextX, nextY, nextZ);
            const sparkScale = Math.min(1, spark.life / 0.45);
            spark.entity.getTransform().localScale = Vector3.fromCopy3(
              sparkScale,
              sparkScale,
              sparkScale
            );
          }
        }
      }

      // Falling off the garden edge should reset the run instead of dropping
      // the character (and the camera) into the void.
      if (characterEntity.position.y < -4) {
        characterController.teleport(FOX_SPAWN);
        facingYaw = Math.PI;
        characterEntity.getTransform().localEulerAngles = Vector3.fromCopy3(0, facingYaw, 0);
      }
      orbit!.update(dt);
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
        pipeline?.startRenderLoop(draw);
      },
      stop() {
        if (!started) return;
        started = false;
        engine.stopRenderLoop();
      },
      resize(nextWidth, nextHeight, nextDpr) {
        const next = sizeCanvas(canvas, nextWidth, nextHeight, nextDpr);
        pipeline?.resize(next.width, next.height);
        if (orbit) orbit.camera.aspect = nextWidth / nextHeight;
      },
      destroy() {
        engine.stopRenderLoop();
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onWindowBlur);
        characterAnimation?.destroy();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        currentReducedMotion = flag;
        orbit?.setReducedMotion(flag);
      },
      setMoveInput(x: number, y: number) {
        externalMoveX = Math.max(-1, Math.min(1, x));
        externalMoveY = Math.max(-1, Math.min(1, y));
      },
    };
  } catch (error) {
    characterAnimation?.destroy();
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
