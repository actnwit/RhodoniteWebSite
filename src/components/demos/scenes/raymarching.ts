import {
  Expression,
  ForwardRenderPipeline,
  LightType,
  MaterialHelper,
  RenderPass,
  Scalar,
  SdfShapeType,
  Vector3,
  Vector4,
  createLightEntity,
  createLightWithCameraEntity,
  createPbrUberMaterial,
  createPlane,
  createRaymarchingEntity,
  createSphere,
  type Engine,
  type Frame,
  type NodeJSON,
  type NodeJSONConnection,
  type NodeJSONNode,
} from 'rhodonite';
import { createDemoEngine } from '../lib/engine';
import { createEnvironmentExpression } from '../lib/environment';
import { loadDemoIBL } from '../lib/ibl';
import { createDemoOrbit, type DemoOrbit } from '../lib/orbit';
import { sizeCanvas } from '../lib/webgl';
import type { CreateDemoSceneOptions, DemoSceneHandle } from '../types';

type SocketName = 'Scalar<float>' | 'Vector3<float>' | 'Vector4<float>' | 'Struct';

type SdfBranch = {
  node: NodeJSONNode;
  port: string;
};

const degreeToRadian = (degree: number) => (degree * Math.PI) / 180;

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

class RrnGraphBuilder {
  readonly nodes: NodeJSONNode[];
  readonly connections: NodeJSONConnection[] = [];
  private seq = 0;

  constructor(baseNodes: NodeJSONNode[]) {
    this.nodes = [...baseNodes];
  }

  private portId(label: string): string {
    return `rn_${this.seq++}_${label}`;
  }

  node(
    name: string,
    inputs: Record<string, SocketName> = {},
    outputs: Record<string, SocketName> = {},
    controls: Record<string, unknown> = {}
  ): NodeJSONNode {
    const node: NodeJSONNode = {
      id: `rn_${name}_${this.seq++}`,
      name,
      inputs: Object.fromEntries(
        Object.entries(inputs).map(([port, socket]) => [
          port,
          { id: this.portId(`${port}_in`), label: port, socket: { name: socket } },
        ])
      ),
      outputs: Object.fromEntries(
        Object.entries(outputs).map(([port, socket]) => [
          port,
          { id: this.portId(`${port}_out`), label: port, socket: { name: socket } },
        ])
      ),
      controls,
      position: { x: 0, y: 0 },
    };
    this.nodes.push(node);
    return node;
  }

  connect(from: NodeJSONNode, fromPort: string, to: NodeJSONNode, toPort: string): void {
    this.connections.push({
      id: `rn_c_${this.seq++}`,
      from: { id: from.id, portName: fromPort },
      to: { id: to.id, portName: toPort },
    });
  }

  scalar(value: number): NodeJSONNode {
    return this.node(
      'ConstantScalarFloat',
      {},
      { out1: 'Scalar<float>' },
      {
        shaderStage: null,
        in1: { __type: 'NumberInputControl', id: this.portId('scalar'), value, step: 0.01 },
      }
    );
  }

  uniformScalar(name: string, value: number): NodeJSONNode {
    return this.node(
      'UniformScalarFloat',
      {},
      { out1: 'Scalar<float>' },
      {
        name: { value: name },
        initialValue: { value },
      }
    );
  }

  uniformVector3(name: string, x: number, y: number, z: number): NodeJSONNode {
    return this.node(
      'UniformVector3Float',
      {},
      { out1: 'Vector3<float>' },
      {
        name: { value: name },
        initialX: { value: x },
        initialY: { value: y },
        initialZ: { value: z },
      }
    );
  }

  uniformVector4(name: string, x: number, y: number, z: number, w: number): NodeJSONNode {
    return this.node(
      'UniformVector4Float',
      {},
      { out1: 'Vector4<float>' },
      {
        name: { value: name },
        initialX: { value: x },
        initialY: { value: y },
        initialZ: { value: z },
        initialW: { value: w },
      }
    );
  }

  vector3(x: number, y: number, z: number): NodeJSONNode {
    return this.node(
      'ConstantVector3Float',
      {},
      { out1: 'Vector3<float>' },
      {
        shaderStage: null,
        in1: { __type: 'NumberInputControl', id: this.portId('v3x'), value: x, step: 0.01 },
        in2: { __type: 'NumberInputControl', id: this.portId('v3y'), value: y, step: 0.01 },
        in3: { __type: 'NumberInputControl', id: this.portId('v3z'), value: z, step: 0.01 },
      }
    );
  }

  vector4(x: number, y: number, z: number, w: number): NodeJSONNode {
    return this.node(
      'ConstantVector4Float',
      {},
      { out1: 'Vector4<float>' },
      {
        shaderStage: null,
        in1: { __type: 'NumberInputControl', id: this.portId('v4x'), value: x, step: 0.01 },
        in2: { __type: 'NumberInputControl', id: this.portId('v4y'), value: y, step: 0.01 },
        in3: { __type: 'NumberInputControl', id: this.portId('v4z'), value: z, step: 0.01 },
        in4: { __type: 'NumberInputControl', id: this.portId('v4w'), value: w, step: 0.01 },
      }
    );
  }
}

/**
 * Builds the RRN (Rhodonite Render Node) graph for the sculpture from the
 * component's template graph.
 *
 * The template contributes InitialPosition, SdApplyWorldMatrix and OutUnion, so
 * the entity transform keeps working exactly as in the built-in SDF shapes. The
 * distance side is a procedural sculpture: two twisted rings, a tilted halo, a
 * rounded core, smooth-unioned spheres and a bent capsule, with carved holes.
 * The shading side feeds the ray hit position and normal into a PBR shader whose
 * connected transmission input enables the pipeline's transmission path.
 */
function buildSculptureGraph(templateJson: NodeJSON): NodeJSON {
  const template = JSON.parse(JSON.stringify(templateJson)) as NodeJSON;
  const initial = template.nodes.find((node) => node.name === 'InitialPosition');
  const applyWorld = template.nodes.find((node) => node.name === 'SdApplyWorldMatrix');
  const outUnion = template.nodes.find((node) => node.name === 'OutUnion');
  if (initial == null || applyWorld == null || outUnion == null) {
    throw new Error('The raymarching component template is missing its world-matrix nodes.');
  }

  const b = new RrnGraphBuilder([initial, applyWorld, outUnion]);
  b.connect(initial, 'outPosition', applyWorld, 'position');

  const transform = (
    source: NodeJSONNode,
    sourcePort: string,
    translation: [number, number, number],
    euler: [number, number, number]
  ): NodeJSONNode => {
    const node = b.node(
      'SdApplyTransform',
      {
        position: 'Vector3<float>',
        translation: 'Vector3<float>',
        xyzEulerAngles: 'Vector3<float>',
      },
      { outTransformedPosition: 'Vector3<float>' }
    );
    b.connect(source, sourcePort, node, 'position');
    b.connect(b.vector3(...translation), 'out1', node, 'translation');
    b.connect(b.vector3(...euler), 'out1', node, 'xyzEulerAngles');
    return node;
  };

  const torus = (positionNode: NodeJSONNode, radius: number, tubeRadius: number): SdfBranch => {
    const node = b.node(
      'SdTorus',
      {
        position: 'Vector3<float>',
        radius: 'Scalar<float>',
        tubeRadius: 'Scalar<float>',
      },
      { outDistance: 'Scalar<float>' }
    );
    b.connect(positionNode, 'outTransformedPosition', node, 'position');
    b.connect(b.scalar(radius), 'out1', node, 'radius');
    b.connect(b.scalar(tubeRadius), 'out1', node, 'tubeRadius');
    return { node, port: 'outDistance' };
  };

  const sphere = (positionNode: NodeJSONNode, radius: number): SdfBranch => {
    const node = b.node(
      'SdSphere',
      { position: 'Vector3<float>', radius: 'Scalar<float>' },
      { outDistance: 'Scalar<float>' }
    );
    b.connect(positionNode, 'outTransformedPosition', node, 'position');
    b.connect(b.scalar(radius), 'out1', node, 'radius');
    return { node, port: 'outDistance' };
  };

  const roundBox = (
    positionNode: NodeJSONNode,
    size: [number, number, number],
    radius: number
  ): SdfBranch => {
    const node = b.node(
      'SdRoundBox',
      {
        position: 'Vector3<float>',
        size: 'Vector3<float>',
        radius: 'Scalar<float>',
      },
      { outDistance: 'Scalar<float>' }
    );
    b.connect(positionNode, 'outTransformedPosition', node, 'position');
    b.connect(b.vector3(...size), 'out1', node, 'size');
    b.connect(b.scalar(radius), 'out1', node, 'radius');
    return { node, port: 'outDistance' };
  };

  const capsule = (
    positionNode: NodeJSONNode,
    pointA: [number, number, number],
    pointB: [number, number, number],
    radius: number
  ): SdfBranch => {
    const node = b.node(
      'SdCapsule',
      {
        position: 'Vector3<float>',
        pointA: 'Vector3<float>',
        pointB: 'Vector3<float>',
        radius: 'Scalar<float>',
      },
      { outDistance: 'Scalar<float>' }
    );
    b.connect(positionNode, 'outTransformedPosition', node, 'position');
    b.connect(b.vector3(...pointA), 'out1', node, 'pointA');
    b.connect(b.vector3(...pointB), 'out1', node, 'pointB');
    b.connect(b.scalar(radius), 'out1', node, 'radius');
    return { node, port: 'outDistance' };
  };

  const smoothUnion = (lhs: SdfBranch, rhs: SdfBranch, smoothness: number): SdfBranch => {
    const node = b.node(
      'OpSmoothUnion',
      { lhs: 'Scalar<float>', rhs: 'Scalar<float>', smoothness: 'Scalar<float>' },
      { outValue: 'Scalar<float>' }
    );
    b.connect(lhs.node, lhs.port, node, 'lhs');
    b.connect(rhs.node, rhs.port, node, 'rhs');
    b.connect(b.scalar(smoothness), 'out1', node, 'smoothness');
    return { node, port: 'outValue' };
  };

  const smoothSubtraction = (
    base: SdfBranch,
    subtractor: SdfBranch,
    smoothness: number
  ): SdfBranch => {
    const node = b.node(
      'OpSmoothSubtraction',
      { base: 'Scalar<float>', subtractor: 'Scalar<float>', smoothness: 'Scalar<float>' },
      { outValue: 'Scalar<float>' }
    );
    b.connect(base.node, base.port, node, 'base');
    b.connect(subtractor.node, subtractor.port, node, 'subtractor');
    b.connect(b.scalar(smoothness), 'out1', node, 'smoothness');
    return { node, port: 'outValue' };
  };

  // Animated domain deformations. The strengths are UniformScalarFloat nodes so
  // the scene drives them through material parameters each frame; the pipeline
  // copies the same values into the shadow caster material. The three rings use
  // different twist phases, which keeps the silhouette moving.
  const mainTwistStrength = b.uniformScalar('twistStrength', 1.0);
  const twistY = b.node(
    'TwistY',
    { position: 'Vector3<float>', strength: 'Scalar<float>' },
    { outPosition: 'Vector3<float>' }
  );
  b.connect(applyWorld, 'outTransformedPosition', twistY, 'position');
  b.connect(mainTwistStrength, 'out1', twistY, 'strength');

  const bendStrength = b.uniformScalar('spikeBend', 0.45);
  const bendXZ = b.node(
    'BendXZ',
    { position: 'Vector3<float>', strength: 'Scalar<float>' },
    { outPosition: 'Vector3<float>' }
  );
  b.connect(applyWorld, 'outTransformedPosition', bendXZ, 'position');
  b.connect(bendStrength, 'out1', bendXZ, 'strength');

  const haloTwistStrength = b.uniformScalar('haloTwist', 0.5);
  const haloTwist = b.node(
    'TwistY',
    { position: 'Vector3<float>', strength: 'Scalar<float>' },
    { outPosition: 'Vector3<float>' }
  );
  b.connect(applyWorld, 'outTransformedPosition', haloTwist, 'position');
  b.connect(haloTwistStrength, 'out1', haloTwist, 'strength');

  const orbitTwistStrength = b.uniformScalar('orbitTwist', 0.7);
  const orbitTwist = b.node(
    'TwistY',
    { position: 'Vector3<float>', strength: 'Scalar<float>' },
    { outPosition: 'Vector3<float>' }
  );
  b.connect(applyWorld, 'outTransformedPosition', orbitTwist, 'position');
  b.connect(orbitTwistStrength, 'out1', orbitTwist, 'strength');

  const mainRing = torus(
    transform(twistY, 'outPosition', [0, 0.05, 0], [0.4, 0.2, 0.1]),
    0.95,
    0.22
  );
  const haloRing = torus(
    transform(haloTwist, 'outPosition', [0.05, 0.3, 0], [1.25, -0.55, 0.35]),
    1.35,
    0.055
  );
  const orbitRing = torus(
    transform(orbitTwist, 'outPosition', [-0.1, -0.12, 0.05], [0.6, 0.9, -0.3]),
    0.55,
    0.11
  );
  const core = roundBox(
    transform(applyWorld, 'outTransformedPosition', [0, 0, 0], [0.2, 0.5, 0.1]),
    [0.45, 0.38, 0.5],
    0.12
  );
  const blobA = sphere(
    transform(applyWorld, 'outTransformedPosition', [1.1, 0.3, 0.2], [0.4, 0.7, 0.2]),
    0.28
  );
  const blobB = sphere(
    transform(applyWorld, 'outTransformedPosition', [-0.95, -0.15, 0.8], [0.8, 0.1, 0.5]),
    0.26
  );
  const blobC = sphere(
    transform(applyWorld, 'outTransformedPosition', [0.1, 1.1, -0.6], [0.1, 0.6, 0.9]),
    0.24
  );
  const spike = capsule(
    transform(bendXZ, 'outPosition', [0, 0.05, 0], [0.3, 0.2, 1.1]),
    [-1.05, 0, 0],
    [1.05, 0, 0],
    0.08
  );
  const holeA = sphere(
    transform(applyWorld, 'outTransformedPosition', [0.5, 0.5, 0.9], [0.5, 0.3, 0.2]),
    0.3
  );
  const holeB = sphere(
    transform(applyWorld, 'outTransformedPosition', [-0.4, 0.9, -0.5], [0.9, 0.2, 0.4]),
    0.25
  );
  const holeC = sphere(
    transform(applyWorld, 'outTransformedPosition', [0.1, -0.8, 0.6], [0.2, 0.9, 0.3]),
    0.22
  );

  let sculpture = smoothUnion(mainRing, haloRing, 0.08);
  sculpture = smoothUnion(sculpture, orbitRing, 0.06);
  sculpture = smoothUnion(sculpture, core, 0.08);
  sculpture = smoothUnion(sculpture, blobA, 0.07);
  sculpture = smoothUnion(sculpture, blobB, 0.06);
  sculpture = smoothUnion(sculpture, blobC, 0.06);
  sculpture = smoothUnion(sculpture, spike, 0.05);
  sculpture = smoothSubtraction(sculpture, holeA, 0.05);
  sculpture = smoothSubtraction(sculpture, holeB, 0.04);
  sculpture = smoothSubtraction(sculpture, holeC, 0.04);
  b.connect(sculpture.node, sculpture.port, outUnion, 'in1');

  // Shading side. The connected transmission scalar makes the material builder
  // define RN_USE_TRANSMISSION and the pipeline supply the resolved scene color
  // used for refraction. The volume props tint the transmitted light.
  const hitPosition = b.node('RaymarchHitPosition', {}, { outPosition: 'Vector4<float>' });
  const hitNormal = b.node('RaymarchHitNormal', {}, { outNormal: 'Vector3<float>' });
  const volume = b.node(
    'PbrVolumeProps',
    {
      thicknessFactor: 'Scalar<float>',
      attenuationDistance: 'Scalar<float>',
      attenuationColor: 'Vector3<float>',
    },
    { outVolumeProps: 'Struct' },
    { shaderStage: { value: 'Neutral' } }
  );
  const attenuationColor = b.uniformVector3(
    'sculptureAttenuationColor',
    0.15,
    0.65,
    1.0
  );
  b.connect(b.scalar(1.4), 'out1', volume, 'thicknessFactor');
  b.connect(b.scalar(0.9), 'out1', volume, 'attenuationDistance');
  b.connect(attenuationColor, 'out1', volume, 'attenuationColor');

  const pbr = b.node(
    'PbrShader',
    {
      positionInWorld: 'Vector4<float>',
      normalInWorld: 'Vector3<float>',
      baseColor: 'Vector4<float>',
      metallic: 'Scalar<float>',
      roughness: 'Scalar<float>',
      ior: 'Scalar<float>',
      transmission: 'Scalar<float>',
      volumeProps: 'Struct',
    },
    { outColor: 'Vector4<float>' },
    { shaderStage: { value: 'Neutral' } }
  );
  b.connect(hitPosition, 'outPosition', pbr, 'positionInWorld');
  b.connect(hitNormal, 'outNormal', pbr, 'normalInWorld');
  const baseColor = b.uniformVector4('sculptureBaseColor', 0.22, 0.68, 1.0, 1.0);
  b.connect(baseColor, 'out1', pbr, 'baseColor');
  b.connect(b.scalar(0.0), 'out1', pbr, 'metallic');
  b.connect(b.scalar(0.03), 'out1', pbr, 'roughness');
  b.connect(b.scalar(1.45), 'out1', pbr, 'ior');
  b.connect(b.scalar(0.95), 'out1', pbr, 'transmission');
  b.connect(volume, 'outVolumeProps', pbr, 'volumeProps');

  const outShading = b.node('OutShadingColor', { value: 'Vector4<float>' }, {});
  b.connect(pbr, 'outColor', outShading, 'value');

  return { nodes: b.nodes, connections: b.connections };
}

/** Creates a small invisible orbit target that frames the sculpture. */
function createTargetProxy(engine: Engine) {
  const material = createPbrUberMaterial(engine, { isShadow: false });
  const target = createSphere(engine, {
    radius: 2.0,
    widthSegments: 16,
    heightSegments: 12,
    material,
  });
  target.localPosition = Vector3.fromCopy3(0, 2.2, 0);
  return target;
}

/**
 * A procedural SDF sculpture rendered by Rhodonite's raymarching pass. The node
 * graph combines tori, spheres, a rounded box and a capsule with twists, bends,
 * smooth unions and subtraction, then shades the hit points with a PBR material
 * that has transmission. A directional key light casts the SDF shadow onto a
 * polygon floor; two colored point lights and image-based lighting finish it.
 */
export async function createScene(options: CreateDemoSceneOptions): Promise<DemoSceneHandle> {
  const { canvas, width, height, dpr, reducedMotion, onFirstFrame } = options;
  const initialSize = sizeCanvas(canvas, width, height, dpr);
  const engine = await createDemoEngine(canvas);
  let orbit: DemoOrbit | undefined;

  try {
    const ibl = await loadDemoIBL(engine, { withEnvironment: true });

    orbit = createDemoOrbit({
      engine,
      canvas,
      reducedMotion,
      fovy: 45,
      zNear: 0.1,
      zFar: 100,
      rotX: 12,
      rotY: -20,
      dolly: 0.8,
      autoRotateDegPerSec: 2.5,
    });

    const sdfEntity = createRaymarchingEntity(engine);
    sdfEntity.position = Vector3.fromCopy3(0, 2.5, 0);
    sdfEntity.scale = Vector3.fromCopy3(1.15, 1.15, 1.15);
    const raymarchingComponent = sdfEntity.getRaymarching();
    raymarchingComponent.castShadow = true;
    // Initializing with a preset fills the component's graph template; the custom
    // graph then replaces the preset node with the procedural sculpture.
    raymarchingComponent.sdfShapeType = SdfShapeType.Sphere;
    raymarchingComponent.rrnJson = buildSculptureGraph(raymarchingComponent.rrnJson);
    raymarchingComponent.invalidateAABB();

    // The same values feed the CPU evaluator (AABB, picking) and the material
    // uniforms. The shadow caster materials receive them through the pipeline's
    // per-component uniform sync.
    let twistParameters = {
      twistStrength: 1.0,
      haloTwist: 0.5,
      orbitTwist: 0.7,
      spikeBend: 0.45,
    };
    raymarchingComponent.uniformValueProvider = (name) => {
      switch (name) {
        case 'twistStrength':
          return twistParameters.twistStrength;
        case 'haloTwist':
          return twistParameters.haloTwist;
        case 'orbitTwist':
          return twistParameters.orbitTwist;
        case 'spikeBend':
          return twistParameters.spikeBend;
        default:
          return undefined;
      }
    };

    const target = createTargetProxy(engine);
    orbit.setTargets([target]);

    const floorMaterial = createPbrUberMaterial(engine, { isShadow: true, isLighting: true });
    floorMaterial.setParameter('baseColorFactor', Vector4.fromCopy4(0.02, 0.023, 0.03, 1));
    floorMaterial.setParameter('metallicFactor', Scalar.fromCopyNumber(0));
    floorMaterial.setParameter('roughnessFactor', Scalar.fromCopyNumber(0.9));
    const floor = createPlane(engine, {
      width: 14,
      height: 14,
      material: floorMaterial,
      direction: 'xz',
    });
    const floorRenderer = floor.getMeshRenderer();
    floorRenderer.setIBLCubeMap(ibl.diffuse, ibl.specular);
    floorRenderer.diffuseCubeMapContribution = 0.08;
    floorRenderer.specularCubeMapContribution = 0;

    const keyLight = createLightWithCameraEntity(engine);
    keyLight.localPosition = Vector3.fromCopy3(3, 6, 4);
    keyLight.localEulerAngles = Vector3.fromCopy3(
      degreeToRadian(-55),
      degreeToRadian(25),
      0
    );
    const keyLightComponent = keyLight.getLight();
    keyLightComponent.type = LightType.Directional;
    keyLightComponent.intensity = 2.5;
    keyLightComponent.color = Vector3.fromCopy3(1.0, 0.9, 0.8);
    keyLightComponent.castShadow = true;

    const fillLight = createLightEntity(engine);
    fillLight.position = Vector3.fromCopy3(-4, 4, 3);
    const fillLightComponent = fillLight.getLight();
    fillLightComponent.type = LightType.Point;
    fillLightComponent.range = 16;
    fillLightComponent.intensity = 14;
    fillLightComponent.color = Vector3.fromCopy3(0.3, 0.6, 1.0);
    fillLightComponent.castShadow = false;

    const rimLight = createLightEntity(engine);
    rimLight.position = Vector3.fromCopy3(2.5, 3.5, -5);
    const rimLightComponent = rimLight.getLight();
    rimLightComponent.type = LightType.Point;
    rimLightComponent.range = 18;
    rimLightComponent.intensity = 28;
    rimLightComponent.color = Vector3.fromCopy3(1.0, 0.35, 0.6);
    rimLightComponent.castShadow = false;

    const pipeline = new ForwardRenderPipeline(engine);
    // A 1024 map leaves visible stair-steps on the SDF shadow at this framing.
    // 2048 quadruples the texels on desktop while keeping the shadow map arrays
    // within a reasonable GPU budget. The card is small on phones, so 512 keeps
    // the shadow budget in the same range as the other mobile demos.
    const shadowMapSize = window.matchMedia('(max-width: 640px)').matches ? 512 : 2048;
    await pipeline.setup(initialSize.width, initialSize.height, {
      isBloom: false,
      isShadow: true,
      shadowMapSize,
    });

    const expression = new Expression();
    const floorPass = new RenderPass(engine);
    floorPass.clearColor = Vector4.fromCopy4(0.008, 0.012, 0.022, 1);
    floorPass.cameraComponent = orbit.camera;
    floorPass.addEntities([floor]);
    expression.addRenderPasses([floorPass]);

    const environmentExpression =
      ibl.environment != null
        ? createEnvironmentExpression(engine, orbit.camera, ibl.environment, [0.008, 0.012, 0.022, 1])
        : undefined;
    // The environment pass clears color and depth when it exists; otherwise the
    // floor pass owns the clear.
    floorPass.toClearColorBuffer = environmentExpression == null;
    floorPass.toClearDepthBuffer = true;

    // The transmission option resolves the opaque scene color before the
    // raymarching pass so the PBR shader can refract the floor and environment
    // through the sculpture.
    pipeline.setExpressions(
      environmentExpression == null ? [expression] : [environmentExpression, expression],
      { isTransmission: true }
    );
    pipeline.setIBLTextures(ibl.diffuse, ibl.specular);
    pipeline.setDiffuseIBLContribution(0.1);
    pipeline.setSpecularIBLContribution(0.2);

    const materialResult = MaterialHelper.createNodeBasedRaymarchingComponentMaterial(
      engine,
      raymarchingComponent
    );
    if (materialResult == null) {
      throw new Error('Failed to create the raymarching material');
    }
    const raymarchingMaterial = materialResult.material;
    pipeline.setRaymarchingComponentMaterial(raymarchingComponent, raymarchingMaterial);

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
      const twistTime = elapsed * 2.6;
      twistParameters = {
        twistStrength: 1.0 + 0.65 * Math.sin(twistTime * 0.55),
        haloTwist: 0.5 + 0.45 * Math.sin(twistTime * 0.42 + 1.7),
        orbitTwist: 0.7 + 0.45 * Math.sin(twistTime * 0.63 + 3.1),
        spikeBend: 0.45 + 0.3 * Math.sin(twistTime * 0.5 + 0.9),
      };
      raymarchingMaterial.setParameter(
        'twistStrength',
        Scalar.fromCopyNumber(twistParameters.twistStrength)
      );
      raymarchingMaterial.setParameter(
        'haloTwist',
        Scalar.fromCopyNumber(twistParameters.haloTwist)
      );
      raymarchingMaterial.setParameter(
        'orbitTwist',
        Scalar.fromCopyNumber(twistParameters.orbitTwist)
      );
      raymarchingMaterial.setParameter(
        'spikeBend',
        Scalar.fromCopyNumber(twistParameters.spikeBend)
      );

      // PBR colours cycle through the hue wheel while keeping the glass bright.
      const hue = (elapsed * 0.22 + 0.55) % 1;
      const [baseR, baseG, baseB] = hsvToRgb(hue, 0.7, 1.0);
      const [volumeR, volumeG, volumeB] = hsvToRgb((hue + 0.12) % 1, 0.85, 0.9);
      raymarchingMaterial.setParameter(
        'sculptureBaseColor',
        Vector4.fromCopy4(baseR, baseG, baseB, 1.0)
      );
      raymarchingMaterial.setParameter(
        'sculptureAttenuationColor',
        Vector3.fromCopy3(volumeR, volumeG, volumeB)
      );

      orbit?.update(dt);
      engine.process(frame);

      if (!firstFrame) {
        firstFrame = true;
        // The pipeline's shadow system is created during its first frame. The
        // component caster material built before that is not registered, so refresh
        // it once now; the shadow expressions are regenerated on the next frame.
        pipeline.refreshRaymarchingShadowMaterial();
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
        reduced = flag;
        orbit?.setReducedMotion(flag);
      },
    };
  } catch (error) {
    orbit?.destroy();
    engine.destroy();
    throw error;
  }
}
