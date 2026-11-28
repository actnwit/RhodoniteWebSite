import {
  Expression,
  HdriFormat,
  Mesh,
  RenderPass,
  Sampler,
  Sphere,
  TextureParameter,
  Vector3,
  Vector4,
  createEnvConstantMaterial,
  createMeshEntity,
  type CameraComponent,
  type CubeTexture,
  type Engine,
} from 'rhodonite';

/**
 * Creates an expression that draws the HDRI environment on a large inverted
 * sphere behind the scene. The pass clears color and depth, so it should be
 * processed before the main scene pass (the main pass must not clear color).
 */
export function createEnvironmentExpression(
  engine: Engine,
  camera: CameraComponent,
  environment: CubeTexture,
  clearColor: [number, number, number, number],
  radius = 20
): Expression {
  const material = createEnvConstantMaterial(engine);
  const sampler = new Sampler(engine, {
    wrapS: TextureParameter.ClampToEdge,
    wrapT: TextureParameter.ClampToEdge,
    minFilter: TextureParameter.Linear,
    magFilter: TextureParameter.Linear,
  });
  material.setTextureParameter('colorEnvTexture', environment, sampler);
  material.setParameter('envHdriFormat', HdriFormat.HDR_LINEAR.index);

  const spherePrimitive = new Sphere(engine);
  spherePrimitive.generate({
    radius,
    widthSegments: 40,
    heightSegments: 40,
    material,
  });

  const sphereMesh = new Mesh(engine);
  sphereMesh.addPrimitive(spherePrimitive);

  const sphereEntity = createMeshEntity(engine);
  sphereEntity.getMesh().setMesh(sphereMesh);
  sphereEntity.getTransform().localScale = Vector3.fromCopy3(-1, 1, 1);
  sphereEntity.getTransform().localPosition = Vector3.fromCopy3(0, 0, 0);

  const renderPass = new RenderPass(engine);
  renderPass.tryToSetUniqueName('envCube', true);
  renderPass.toClearColorBuffer = true;
  renderPass.toClearDepthBuffer = true;
  renderPass.clearColor = Vector4.fromCopy4(...clearColor);
  renderPass.cameraComponent = camera;
  renderPass.addEntities([sphereEntity]);

  const expression = new Expression();
  expression.addRenderPasses([renderPass]);
  return expression;
}
