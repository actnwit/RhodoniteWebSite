import {
  Expression,
  LightType,
  MaterialHelper,
  MeshRendererComponent,
  RenderPass,
  Scalar,
  ShadowSystem,
  Vector3,
  Vector4,
  createLightWithCameraEntity,
  createPlane,
  createPbrUberMaterial,
  createSphere,
  type ISceneGraphEntity,
  type Material,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle, NodeGraphParameter } from '../types';

const DEFAULT_HUE = 190;
const DEFAULT_FLOW_SPEED = 0.18;

type NodeGraph = Parameters<typeof MaterialHelper.createNodeBasedCustomMaterial>[1];

type GraphSocket = { id: string; label: string; socket: { name: string } };
type GraphNode = {
  id: string;
  name: string;
  inputs: Record<string, GraphSocket>;
  outputs: Record<string, GraphSocket>;
  controls: Record<string, unknown>;
  position: { x: number; y: number };
};

const stage = (id: string, value: 'Vertex' | 'Fragment' | 'Neutral') => ({
  __type: 'ShaderStageMenuControl',
  id: `${id}-stage`,
  value,
});

const input = (id: string, name: string, value: number) => ({
  __type: 'NumberInputControl',
  id: `${id}-${name}`,
  value,
  step: 0.01,
});

function buildNodeGraph(): NodeGraph {
  const nodes: GraphNode[] = [];
  const connections: {
    id: string;
    from: { id: string; portName: string };
    to: { id: string; portName: string };
  }[] = [];

  const node = (
    id: string,
    name: string,
    inputs: Record<string, string>,
    outputs: Record<string, string>,
    controls: Record<string, unknown> = {}
  ) => {
    const sockets = (ports: Record<string, string>, kind: 'in' | 'out') =>
      Object.fromEntries(
        Object.entries(ports).map(([port, socketName]) => [
          port,
          { id: `${id}-${kind}-${port}`, label: port, socket: { name: socketName } },
        ])
      );
    nodes.push({
      id,
      name,
      inputs: sockets(inputs, 'in'),
      outputs: sockets(outputs, 'out'),
      controls,
      position: { x: 0, y: 0 },
    });
    return id;
  };

  const connect = (from: string, fromPort: string, to: string, toPort: string) => {
    connections.push({
      id: `${from}.${fromPort}->${to}.${toPort}`,
      from: { id: from, portName: fromPort },
      to: { id: to, portName: toPort },
    });
  };

  // Geometry chain: the same ProcessGeometry → Transform → OutPosition path the
  // PBR sample uses, so the mesh still projects correctly.
  node('position', 'AttributePosition', {}, { outValue: 'Vector4' });
  node('normal', 'AttributeNormal', {}, { outValue: 'Vector3' });
  node('joint', 'AttributeJoint', {}, { outValue: 'Vector4' });
  node('weight', 'AttributeWeight', {}, { outValue: 'Vector4' });
  node('worldMatrix', 'WorldMatrix', {}, { outValue: 'Matrix4' });
  node('normalMatrix', 'NormalMatrix', {}, { outValue: 'Matrix3' });
  node('viewMatrix', 'ViewMatrix', {}, { outValue: 'Matrix4' });
  node('projectionMatrix', 'ProjectionMatrix', {}, { outValue: 'Matrix4' });
  node(
    'geometry',
    'ProcessGeometry',
    {
      worldMatrix: 'Matrix4',
      normalMatrix: 'Matrix3',
      viewMatrix: 'Matrix4',
      position: 'Vector4',
      normal: 'Vector3',
      joint: 'Vector4',
      weight: 'Vector4',
    },
    {
      outNormalMatrix: 'Matrix3',
      outPositionInWorld: 'Vector4',
      outNormalInWorld: 'Vector3',
    }
  );
  node('viewTransform', 'Transform', { in1: 'Matrix4', in2: 'Vector4' }, { out1: 'Vector4' }, {
    shaderStage: stage('viewTransform', 'Neutral'),
  });
  node(
    'projectionTransform',
    'Transform',
    { in1: 'Matrix4', in2: 'Vector4' },
    { out1: 'Vector4' },
    { shaderStage: stage('projectionTransform', 'Neutral') }
  );
  node('outPosition', 'OutPosition', { in1: 'Vector4' }, {});

  connect('worldMatrix', 'outValue', 'geometry', 'worldMatrix');
  connect('normalMatrix', 'outValue', 'geometry', 'normalMatrix');
  connect('viewMatrix', 'outValue', 'geometry', 'viewMatrix');
  connect('position', 'outValue', 'geometry', 'position');
  connect('normal', 'outValue', 'geometry', 'normal');
  connect('joint', 'outValue', 'geometry', 'joint');
  connect('weight', 'outValue', 'geometry', 'weight');
  connect('viewMatrix', 'outValue', 'viewTransform', 'in1');
  connect('geometry', 'outPositionInWorld', 'viewTransform', 'in2');
  connect('projectionMatrix', 'outValue', 'projectionTransform', 'in1');
  connect('viewTransform', 'out1', 'projectionTransform', 'in2');
  connect('projectionTransform', 'out1', 'outPosition', 'in1');

  // Procedural band pattern.
  node(
    'splitPosition',
    'SplitVector',
    { xyzw: 'Vector4' },
    { x: 'Scalar', y: 'Scalar', z: 'Scalar' },
    { shaderStage: stage('splitPosition', 'Fragment') }
  );
  node('time', 'Time', {}, { outValue: 'Scalar' });
  node('flowSpeed', 'UniformScalarFloat', {}, { outValue: 'Scalar' }, {
    name: { value: 'flowSpeed' },
    initialValue: { value: DEFAULT_FLOW_SPEED },
  });
  node('timeScaled', 'Multiply', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('timeScaled', 'Fragment'),
  });
  node('diagonal', 'Multiply', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('diagonal', 'Fragment'),
  });
  node('diagonalAmount', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('diagonalAmount', 'in1', 0.45),
  });
  node('phaseA', 'Add', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('phaseA', 'Fragment'),
  });
  node('phaseB', 'Add', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('phaseB', 'Fragment'),
  });
  node('bandFrequency', 'UniformScalarFloat', {}, { outValue: 'Scalar' }, {
    name: { value: 'bandFrequency' },
    initialValue: { value: 18 },
  });
  node('bandPhase', 'Multiply', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('bandPhase', 'Fragment'),
  });
  node('wave', 'Sin', { value: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('wave', 'Fragment'),
  });
  node('half', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('half', 'in1', 0.5),
  });
  node('one', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('one', 'in1', 1),
  });
  node('negativeOne', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('negativeOne', 'in1', -1),
  });
  node('centeredWave', 'Multiply', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('centeredWave', 'Fragment'),
  });
  node('wave01', 'Add', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('wave01', 'Fragment'),
  });
  node('edge0', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('edge0', 'in1', 0.35),
  });
  node('edge1', 'ConstantScalarFloat', {}, { outValue: 'Scalar' }, {
    shaderStage: null,
    in1: input('edge1', 'in1', 0.65),
  });
  node(
    'band',
    'SmoothStep',
    { value: 'Scalar', edge0: 'Scalar', edge1: 'Scalar' },
    { out1: 'Scalar' },
    { shaderStage: stage('band', 'Fragment') }
  );
  node(
    'bandVector',
    'MergeVector',
    { x: 'Scalar', y: 'Scalar', z: 'Scalar', w: 'Scalar' },
    { outXYZW: 'Vector4' },
    { shaderStage: stage('bandVector', 'Fragment') }
  );
  node('colorA', 'UniformVector4Float', {}, { outValue: 'Vector4' }, {
    name: { value: 'colorA' },
    initialX: { value: 0.12 },
    initialY: { value: 0.78 },
    initialZ: { value: 0.95 },
    initialW: { value: 1 },
  });
  node('colorB', 'UniformVector4Float', {}, { outValue: 'Vector4' }, {
    name: { value: 'colorB' },
    initialX: { value: 0.95 },
    initialY: { value: 0.22 },
    initialZ: { value: 0.55 },
    initialW: { value: 1 },
  });
  node('bandColor', 'Multiply', { lhs: 'Vector4', rhs: 'Vector4' }, { out1: 'Vector4' }, {
    shaderStage: stage('bandColor', 'Fragment'),
  });
  node('inverseWave', 'Multiply', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('inverseWave', 'Fragment'),
  });
  node('inverseBand', 'Add', { lhs: 'Scalar', rhs: 'Scalar' }, { out1: 'Scalar' }, {
    shaderStage: stage('inverseBand', 'Fragment'),
  });
  node(
    'inverseBandVector',
    'MergeVector',
    { x: 'Scalar', y: 'Scalar', z: 'Scalar', w: 'Scalar' },
    { outXYZW: 'Vector4' },
    { shaderStage: stage('inverseBandVector', 'Fragment') }
  );
  node('inverseColor', 'Multiply', { lhs: 'Vector4', rhs: 'Vector4' }, { out1: 'Vector4' }, {
    shaderStage: stage('inverseColor', 'Fragment'),
  });
  node('baseColor', 'Add', { lhs: 'Vector4', rhs: 'Vector4' }, { out1: 'Vector4' }, {
    shaderStage: stage('baseColor', 'Fragment'),
  });

  connect('position', 'outValue', 'splitPosition', 'xyzw');
  connect('time', 'outValue', 'timeScaled', 'lhs');
  connect('flowSpeed', 'outValue', 'timeScaled', 'rhs');
  connect('splitPosition', 'x', 'diagonal', 'lhs');
  connect('diagonalAmount', 'outValue', 'diagonal', 'rhs');
  connect('splitPosition', 'y', 'phaseA', 'lhs');
  connect('timeScaled', 'out1', 'phaseA', 'rhs');
  connect('phaseA', 'out1', 'phaseB', 'lhs');
  connect('diagonal', 'out1', 'phaseB', 'rhs');
  connect('phaseB', 'out1', 'bandPhase', 'lhs');
  connect('bandFrequency', 'outValue', 'bandPhase', 'rhs');
  connect('bandPhase', 'out1', 'wave', 'value');
  connect('wave', 'out1', 'centeredWave', 'lhs');
  connect('half', 'outValue', 'centeredWave', 'rhs');
  connect('centeredWave', 'out1', 'wave01', 'lhs');
  connect('half', 'outValue', 'wave01', 'rhs');
  connect('wave01', 'out1', 'band', 'value');
  connect('edge0', 'outValue', 'band', 'edge0');
  connect('edge1', 'outValue', 'band', 'edge1');
  connect('band', 'out1', 'bandVector', 'x');
  connect('band', 'out1', 'bandVector', 'y');
  connect('band', 'out1', 'bandVector', 'z');
  connect('one', 'outValue', 'bandVector', 'w');
  connect('bandVector', 'outXYZW', 'bandColor', 'lhs');
  connect('colorA', 'outValue', 'bandColor', 'rhs');
  connect('band', 'out1', 'inverseWave', 'lhs');
  connect('negativeOne', 'outValue', 'inverseWave', 'rhs');
  connect('inverseWave', 'out1', 'inverseBand', 'lhs');
  connect('one', 'outValue', 'inverseBand', 'rhs');
  connect('inverseBand', 'out1', 'inverseBandVector', 'x');
  connect('inverseBand', 'out1', 'inverseBandVector', 'y');
  connect('inverseBand', 'out1', 'inverseBandVector', 'z');
  connect('one', 'outValue', 'inverseBandVector', 'w');
  connect('inverseBandVector', 'outXYZW', 'inverseColor', 'lhs');
  connect('colorB', 'outValue', 'inverseColor', 'rhs');
  connect('bandColor', 'out1', 'baseColor', 'lhs');
  connect('inverseColor', 'out1', 'baseColor', 'rhs');

  // PBR shading.
  node('metallic', 'UniformScalarFloat', {}, { outValue: 'Scalar' }, {
    name: { value: 'metallic' },
    initialValue: { value: 0.85 },
  });
  node('roughness', 'UniformScalarFloat', {}, { outValue: 'Scalar' }, {
    name: { value: 'roughness' },
    initialValue: { value: 0.18 },
  });
  node(
    'pbr',
    'PbrShader',
    {
      positionInWorld: 'Vector4',
      normalInWorld: 'Vector3',
      geomNormalInWorld: 'Vector3',
      baseColor: 'Vector4',
      metallic: 'Scalar',
      roughness: 'Scalar',
    },
    { outColor: 'Vector4' },
    { shaderStage: stage('pbr', 'Fragment') }
  );
  node('outColor', 'OutColor', { value: 'Vector4' }, {});

  connect('geometry', 'outPositionInWorld', 'pbr', 'positionInWorld');
  connect('geometry', 'outNormalInWorld', 'pbr', 'normalInWorld');
  connect('geometry', 'outNormalInWorld', 'pbr', 'geomNormalInWorld');
  connect('baseColor', 'out1', 'pbr', 'baseColor');
  connect('metallic', 'outValue', 'pbr', 'metallic');
  connect('roughness', 'outValue', 'pbr', 'roughness');
  connect('pbr', 'outColor', 'outColor', 'value');

  return { nodes, connections } as unknown as NodeGraph;
}

function hsvToRgb(hue: number, saturation: number, value: number): [number, number, number] {
  const h = ((hue % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = value * (1 - saturation);
  const q = value * (1 - f * saturation);
  const t = value * (1 - (1 - f) * saturation);
  switch (i % 6) {
    case 0:
      return [value, t, p];
    case 1:
      return [q, value, p];
    case 2:
      return [p, value, t];
    case 3:
      return [p, q, value];
    case 4:
      return [t, p, value];
    default:
      return [value, p, q];
  }
}

/**
 * A PBR material assembled entirely from Rhodonite shader nodes. Object-space
 * vertex positions feed a sine/smoothstep graph that mixes two uniform colours
 * into baseColor for the PbrShader node; the metallic, roughness, band
 * frequency and hue uniforms are updated live through Material.setParameter.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    const graph = buildNodeGraph();
    const materialResult = MaterialHelper.createNodeBasedCustomMaterial(engine, graph);
    if (!materialResult) throw new Error('Node graph material could not be created');
    const material: Material = materialResult.material;

    const entities: ISceneGraphEntity[] = [];

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    floorMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.17, 0.16, 0.21, 1));
    floorMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0));
    floorMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.7));

    const floor = createPlane(engine, {
      width: 14,
      height: 10,
      uSpan: 8,
      vSpan: 8,
      material: floorMaterial,
    });
    entities.push(floor);

    const sphere = createSphere(engine, {
      radius: 1.35,
      widthSegments: 96,
      heightSegments: 64,
      material,
    });
    sphere.localPosition = Vector3.fromCopy3(0, 1.55, 0);
    entities.push(sphere);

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
      fovy: 38,
      zNear: 0.1,
      zFar: 100,
      rotX: 18,
      rotY: -22,
      dolly: 0.82,
      autoRotateDegPerSec: 2,
    });
    orbit.setTargets([sphere]);

    const ibl = await loadDemoIBL(engine);
    const meshRenderers = engine.componentRepository.getComponentsWithType(
      MeshRendererComponent
    ) as MeshRendererComponent[];
    for (const renderer of meshRenderers) {
      renderer.setIBLCubeMap(ibl.diffuse, ibl.specular);
    }

    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 1024;
    const shadowSystem = new ShadowSystem(engine, shadowMapSize);
    const shadowExpressions = shadowSystem.getExpressions(entities);

    const renderPass = new RenderPass(engine);
    renderPass.clearColor = Vector4.fromCopy4(0.012, 0.011, 0.019, 1);
    renderPass.toClearColorBuffer = true;
    renderPass.toClearDepthBuffer = true;
    renderPass.cameraComponent = orbit.camera;
    renderPass.addEntities(entities);

    const expression = new Expression();
    expression.addRenderPasses([renderPass]);

    const setNodeParameter = (name: NodeGraphParameter, value: number) => {
      switch (name) {
        case 'metallic':
          material.setParameter('metallic', Scalar.fromCopyNumber(Math.max(0, Math.min(1, value))));
          break;
        case 'roughness':
          material.setParameter('roughness', Scalar.fromCopyNumber(Math.max(0, Math.min(1, value))));
          break;
        case 'bandFrequency':
          material.setParameter('bandFrequency', Scalar.fromCopyNumber(Math.max(0.5, value)));
          break;
        case 'hue': {
          const hue = ((value % 360) + 360) % 360;
          const [ar, ag, ab] = hsvToRgb(hue / 360, 0.72, 1.0);
          const [br, bg, bb] = hsvToRgb((hue / 360 + 0.45) % 1, 0.78, 0.95);
          material.setParameter('colorA', Vector4.fromCopy4(ar, ag, ab, 1));
          material.setParameter('colorB', Vector4.fromCopy4(br, bg, bb, 1));
          break;
        }
      }
    };

    let currentReducedMotion = reducedMotion;
    let elapsed = 0;
    let lastTime = 0;
    let started = false;
    let firstFrame = false;

    const applyFlowSpeed = () => {
      material.setParameter(
        'flowSpeed',
        Scalar.fromCopyNumber(currentReducedMotion ? 0 : DEFAULT_FLOW_SPEED)
      );
    };
    setNodeParameter('hue', DEFAULT_HUE);
    applyFlowSpeed();

    const draw = () => {
      const now = performance.now();
      const dt = lastTime === 0 ? 1 / 60 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!currentReducedMotion) {
        elapsed += dt;
        sphere.getTransform().localEulerAngles = Vector3.fromCopy3(0, elapsed * 0.22, 0);
      }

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
        currentReducedMotion = flag;
        orbit?.setReducedMotion(flag);
        applyFlowSpeed();
      },
      setNodeParameter,
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
