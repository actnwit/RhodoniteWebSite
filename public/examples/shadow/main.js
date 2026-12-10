// Shadow: a shadow-casting directional light with ForwardRenderPipeline.
import Rn from "/vendor/rhodonite-0.28.2.js";

const status = document.getElementById("status");

try {
  const canvas = document.getElementById("world");
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas,
    config: new Rn.Config({
      // The number of lights that can cast shadows at the same time.
      // Each slot allocates shadow map memory, so keep it as small as you need.
      maxLightNumber: 1,
    }),
  });

  // Materials that receive shadows need isShadow: true
  const createMaterial = (r, g, b) => {
    const material = Rn.MaterialHelper.createPbrUberMaterial(engine, { isShadow: true });
    material.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(r, g, b, 1));
    material.setParameter("metallicFactor", Rn.Scalar.fromCopyNumber(0));
    material.setParameter("roughnessFactor", Rn.Scalar.fromCopyNumber(0.6));
    // The pipeline applies tone mapping and gamma correction at the end
    material.setParameter("makeOutputSrgb", Rn.Scalar.fromCopyNumber(0));
    return material;
  };

  const floor = Rn.MeshHelper.createPlane(engine, {
    width: 10,
    height: 10,
    uSpan: 1,
    vSpan: 1,
    isUVRepeat: false,
    material: createMaterial(0.35, 0.35, 0.4),
  });

  const cube = Rn.MeshHelper.createCube(engine, { material: createMaterial(0.9, 0.4, 0.5) });
  cube.localPosition = Rn.Vector3.fromCopy3(-1.2, 1.0, 0);

  const sphere = Rn.MeshHelper.createSphere(engine, {
    radius: 0.8,
    widthSegments: 40,
    heightSegments: 20,
    material: createMaterial(0.3, 0.7, 0.9),
  });
  sphere.localPosition = Rn.Vector3.fromCopy3(1.4, 0.8, 0.3);

  // A light that casts shadows needs its own camera: createLightWithCameraEntity
  const sun = Rn.createLightWithCameraEntity(engine);
  const light = sun.getLight();
  light.type = Rn.LightType.Directional;
  light.intensity = 1.2;
  light.castShadow = true;
  sun.localEulerAngles = Rn.Vector3.fromCopy3(-0.9, 0.6, 0);
  sun.localPosition = Rn.Vector3.fromCopy3(4, 8, 6);

  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 0.1;
  camera.zFar = 100;
  camera.setFovyAndChangeFocalLength(40);
  camera.aspect = canvas.width / canvas.height;
  const controller = cameraEntity.getCameraController().controller;
  controller.setTargets([cube, sphere]);
  controller.rotX = -20;
  controller.rotY = -35;
  controller.dolly = 0.92;

  const renderPass = new Rn.RenderPass(engine);
  renderPass.cameraComponent = camera;
  renderPass.toClearColorBuffer = true;
  renderPass.clearColor = Rn.Vector4.fromCopy4(0.02, 0.02, 0.03, 1);
  renderPass.addEntities([floor, cube, sphere, sun]);
  const expression = new Rn.Expression();
  expression.addRenderPasses([renderPass]);

  // isShadow: true makes the pipeline render the shadow maps before the scene
  const pipeline = new Rn.ForwardRenderPipeline(engine);
  await pipeline.setup(canvas.width, canvas.height, {
    isShadow: true,
    shadowMapSize: 1024,
    isBloom: false,
  });
  pipeline.setExpressions([expression]);

  let time = 0;
  pipeline.startRenderLoop((frame) => {
    time += 1 / 60;
    cube.localEulerAngles = Rn.Vector3.fromCopy3(time * 0.5, time * 0.7, 0);
    sphere.localPosition = Rn.Vector3.fromCopy3(1.4, 0.8 + Math.abs(Math.sin(time * 2)) * 1.2, 0.3);
    engine.process(frame);
  });

  status.textContent = "The cube and the sphere cast shadows on the floor.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
