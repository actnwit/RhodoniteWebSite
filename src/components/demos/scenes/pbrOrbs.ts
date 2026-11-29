import {
  Expression,
  LightType,
  MeshRendererComponent,
  RenderPass,
  Scalar,
  ShadowSystem,
  Vector3,
  Vector4,
  createLightWithCameraEntity,
  createPbrUberMaterial,
  createPlane,
  createSphere,
  type ISceneGraphEntity,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { createEnvironmentExpression } from '../lib/environment';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

/**
 * A metallic/roughness sweep of PBR spheres with IBL and a shadow-casting
 * directional light. Based on Rhodonite's ClusteredForward sample.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    const entities: ISceneGraphEntity[] = [];
    const spheres: ISceneGraphEntity[] = [];

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    floorMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.24, 0.22, 0.28, 1));
    floorMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0));
    floorMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.6));

    const floor = createPlane(engine, {
      width: 12,
      height: 9,
      uSpan: 8,
      vSpan: 8,
      material: floorMaterial,
    });
    entities.push(floor);

    const roughnessValues = [0.06, 0.22, 0.45, 0.7, 0.92];
    const metallicValues = [0, 0.5, 1];
    const colorPalette = [
      [0.91, 0.38, 0.56],
      [0.92, 0.9, 0.95],
      [0.22, 0.72, 0.78],
    ];

    for (let row = 0; row < metallicValues.length; row++) {
      for (let col = 0; col < roughnessValues.length; col++) {
        const color = colorPalette[row] ?? [0.9, 0.9, 0.9];
        const material = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
        material.setParameter('baseColorFactor', Vector4.fromCopy4(color[0], color[1], color[2], 1));
        material.setParameter(
          'metallicFactor',
          Scalar.fromCopyNumber(metallicValues[row])
        );
        material.setParameter(
          'roughnessFactor',
          Scalar.fromCopyNumber(roughnessValues[col])
        );

        const sphere = createSphere(engine, {
          radius: 0.55,
          widthSegments: 32,
          heightSegments: 24,
          material,
        });
        sphere.localPosition = Vector3.fromCopy3((col - 2) * 1.35, 0.55, (row - 1) * 1.45);
        entities.push(sphere);
        spheres.push(sphere);
      }
    }

    const keyLight = createLightWithCameraEntity(engine);
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 2.2;
    keyLightComponent.color = Vector3.fromCopy3(1.0, 0.95, 0.9);
    keyLightComponent.castShadow = true;
    keyLight.localEulerAngles = Vector3.fromCopy3(-0.78, -2.36, 0);
    keyLight.localPosition = Vector3.fromCopy3(-4, 10, -6);

    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 40,
      zNear: 0.1,
      zFar: 100,
      rotX: 25,
      rotY: -24,
      dolly: 0.78,
      autoRotateDegPerSec: 3,
    });
    orbit.setTargets(spheres);

    const ibl = await loadDemoIBL(engine, { withEnvironment: true });
    const meshRenderers = engine.componentRepository.getComponentsWithType(
      MeshRendererComponent
    ) as MeshRendererComponent[];
    for (const renderer of meshRenderers) {
      renderer.setIBLCubeMap(ibl.diffuse, ibl.specular);
    }

    const envExpression = ibl.environment
      ? createEnvironmentExpression(engine, orbit.camera, ibl.environment, [0.015, 0.012, 0.02, 1])
      : undefined;
    const envRenderPass = envExpression?.renderPasses[0];

    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 2048;
    const shadowSystem = new ShadowSystem(engine, shadowMapSize);
    const shadowExpressions = shadowSystem.getExpressions(entities);

    const renderPass = new RenderPass(engine);
    renderPass.clearColor = Vector4.fromCopy4(0.015, 0.012, 0.02, 1);
    // The environment pass clears color; the scene draws over it.
    renderPass.toClearColorBuffer = envExpression == null;
    renderPass.toClearDepthBuffer = true;
    renderPass.cameraComponent = orbit.camera;
    renderPass.addEntities(entities);

    const expression = new Expression();
    expression.addRenderPasses([renderPass]);

    let started = false;
    let firstFrame = false;
    let lastTime = 0;

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      orbit?.update(dt);
      shadowSystem.setDepthBiasPV(entities);
      engine.process([
        ...shadowExpressions,
        ...(envExpression ? [envExpression] : []),
        expression,
      ]);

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
        envRenderPass?.setViewport(Vector4.fromCopy4(0, 0, next.width, next.height));
      },
      destroy() {
        engine.stopRenderLoop();
        orbit?.destroy();
        engine.destroy();
      },
      setReducedMotion(flag) {
        orbit?.setReducedMotion(flag);
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
