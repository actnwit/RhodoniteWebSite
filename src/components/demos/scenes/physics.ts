import {
  AnimationComponent,
  Expression,
  LightType,
  MeshRendererComponent,
  RenderPass,
  Scalar,
  ShadowSystem,
  Vector3,
  Vector4,
  createCube,
  createLightWithCameraEntity,
  createPbrUberMaterial,
  createSphere,
  type IMeshEntity,
  type ISceneGraphEntity,
  type Material,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { ensureRapier } from '../lib/rapier';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

const TOWER_SIZE = 3;
const TOWER_LEVELS = 4;
const CUBE_SIZE = 0.7;
const CUBE_SPACING = 0.702;
const CUBE_DENSITY = 1;
const CUBE_FRICTION = 0.8;
const CUBE_RESTITUTION = 0.02;

const BALL_RADIUS = 0.55;
const BALL_POSITION = { x: -5.5, y: 3.5, z: 0.3 };
const BALL_DENSITY = 30;
const BALL_FRICTION = 0.5;
const BALL_RESTITUTION = 0.05;

const RAMP_POSITION = { x: -4.5, y: 0.55, z: 0.3 };
const RAMP_EULER = { x: 0, y: 0, z: -0.35 };

function createCubeMaterial(
  engine: Parameters<typeof createPbrUberMaterial>[0],
  color: [number, number, number]
): Material {
  const material = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
  material.setParameter('baseColorFactor', Vector4.fromCopy4(color[0], color[1], color[2], 1));
  material.setParameter('metallicFactor', Scalar.fromCopyNumber(0.1));
  material.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.45));
  return material;
}

/**
 * A 3x3x4 PBR cube tower collapses under a heavy chrome sphere launched with
 * Rapier. The demo reuses the PBR Orbs manual render path (IBL + shadow-casting
 * directional light); the Reset button re-initializes the scene via the viewer.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;

  await ensureRapier();
  sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    const groundMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    groundMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.16, 0.16, 0.19, 1));
    groundMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0));
    groundMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.75));

    const cubeMaterials = [
      createCubeMaterial(engine, [0.91, 0.38, 0.56]),
      createCubeMaterial(engine, [0.22, 0.72, 0.78]),
      createCubeMaterial(engine, [0.92, 0.9, 0.95]),
      createCubeMaterial(engine, [0.95, 0.62, 0.32]),
    ];

    const ballMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    ballMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.8, 0.82, 0.88, 1));
    ballMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(1));
    ballMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.15));

    const rampMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    rampMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.14, 0.3, 0.36, 1));
    rampMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0.2));
    rampMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.4));

    const entities: ISceneGraphEntity[] = [];
    const towerCubes: IMeshEntity[] = [];

    const ground = createCube(engine, {
      widthVector: Vector3.fromCopy3(20, 0.2, 20),
      material: groundMaterial,
      physics: { use: true, move: false, density: 1, friction: 0.9, restitution: 0.02 },
    });
    ground.localPosition = Vector3.fromCopy3(0, -0.1, 0);
    entities.push(ground);

    for (let layer = 0; layer < TOWER_LEVELS; layer++) {
      const material = cubeMaterials[layer % cubeMaterials.length];
      for (let row = 0; row < TOWER_SIZE; row++) {
        for (let col = 0; col < TOWER_SIZE; col++) {
          const x = (col - (TOWER_SIZE - 1) / 2) * CUBE_SPACING;
          const z = (row - (TOWER_SIZE - 1) / 2) * CUBE_SPACING;
          const y = CUBE_SIZE / 2 + layer * CUBE_SPACING;

          const cube = createCube(engine, {
            widthVector: Vector3.fromCopy3(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE),
            material,
            physics: {
              use: true,
              move: true,
              density: CUBE_DENSITY,
              friction: CUBE_FRICTION,
              restitution: CUBE_RESTITUTION,
            },
          });
          cube.localPosition = Vector3.fromCopy3(x, y, z);
          cube.localEulerAngles = Vector3.fromCopy3(0, 0, 0);

          entities.push(cube);
          towerCubes.push(cube);
        }
      }
    }

    const ramp = createCube(engine, {
      widthVector: Vector3.fromCopy3(3.2, 0.2, 1.6),
      material: rampMaterial,
      physics: { use: true, move: false, density: 1, friction: 0.6, restitution: 0.05 },
    });
    ramp.localPosition = Vector3.fromCopy3(RAMP_POSITION.x, RAMP_POSITION.y, RAMP_POSITION.z);
    ramp.localEulerAngles = Vector3.fromCopy3(RAMP_EULER.x, RAMP_EULER.y, RAMP_EULER.z);
    entities.push(ramp);

    // The ball is a plain MeshHelper physics body: gravity alone drops it onto
    // the ramp, which rolls it into the tower. Created after the tower so the
    // tower's bodies are set up first.
    const ball = createSphere(engine, {
      radius: BALL_RADIUS,
      widthSegments: 32,
      heightSegments: 24,
      material: ballMaterial,
      physics: {
        use: true,
        move: true,
        density: BALL_DENSITY,
        friction: BALL_FRICTION,
        restitution: BALL_RESTITUTION,
      },
    });
    ball.localPosition = Vector3.fromCopy3(BALL_POSITION.x, BALL_POSITION.y, BALL_POSITION.z);
    entities.push(ball);

    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 40,
      zNear: 0.1,
      zFar: 100,
      rotX: 24,
      rotY: -28,
      dolly: 0.9,
      autoRotateDegPerSec: 2,
    });
    // Exclude the 20m ground from the target AABB so the camera frames the
    // tower and ramp; the ball drops onto the ramp and enters the view.
    orbit.setTargets([...towerCubes, ramp]);

    const ibl = await loadDemoIBL(engine);
    const meshRenderers = engine.componentRepository.getComponentsWithType(
      MeshRendererComponent
    ) as MeshRendererComponent[];
    for (const renderer of meshRenderers) {
      renderer.setIBLCubeMap(ibl.diffuse, ibl.specular);
    }

    const keyLight = createLightWithCameraEntity(engine);
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 2.2;
    keyLightComponent.color = Vector3.fromCopy3(1.0, 0.95, 0.9);
    keyLightComponent.castShadow = true;
    keyLight.localEulerAngles = Vector3.fromCopy3(-0.78, -2.36, 0);
    keyLight.localPosition = Vector3.fromCopy3(-4, 10, -6);

    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 1024;
    const shadowSystem = new ShadowSystem(engine, shadowMapSize);
    const shadowExpressions = shadowSystem.getExpressions(entities);

    const renderPass = new RenderPass(engine);
    renderPass.clearColor = Vector4.fromCopy4(0.012, 0.011, 0.018, 1);
    renderPass.toClearColorBuffer = true;
    renderPass.toClearDepthBuffer = true;
    renderPass.cameraComponent = orbit.camera;
    renderPass.addEntities(entities);

    const expression = new Expression();
    expression.addRenderPasses([renderPass]);

    // Rapier steps automatically during engine.process only while this flag is
    // true. Reduced motion intentionally keeps the physics simulation running.
    AnimationComponent.setIsAnimating(engine, true);

    let started = false;
    let firstFrame = false;
    let lastTime = 0;

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      orbit?.update(dt);
      shadowSystem.setDepthBiasPV(entities);
      engine.process([...shadowExpressions, expression]);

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
        renderPass.setViewport(Vector4.fromCopy4(0, 0, next.width, next.height));
      },
      destroy() {
        engine.stopRenderLoop();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        // Only the camera auto-orbit is reduced; physics must keep stepping.
        orbit?.setReducedMotion(flag);
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
