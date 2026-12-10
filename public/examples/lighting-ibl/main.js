// Lighting: punctual lights (directional / point / spot) plus image-based lighting.
import Rn from "/vendor/rhodonite-0.28.2.js";

const IBL_BASE = "/demos/assets/ibl/wooden_lounge";
const status = document.getElementById("status");

try {
  const canvas = document.getElementById("world");
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas,
  });

  // ForwardRenderPipeline renders into a linear HDR buffer and applies tone mapping and
  // gamma correction at the end, so the materials must not encode their output to sRGB.
  const createMaterial = () => {
    const material = Rn.MaterialHelper.createPbrUberMaterial(engine);
    material.setParameter("makeOutputSrgb", Rn.Scalar.fromCopyNumber(0));
    return material;
  };

  // Spheres from rough plastic to polished metal, on a floor
  const floorMaterial = createMaterial();
  floorMaterial.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(0.3, 0.3, 0.33, 1));
  floorMaterial.setParameter("roughnessFactor", Rn.Scalar.fromCopyNumber(0.8));
  floorMaterial.setParameter("metallicFactor", Rn.Scalar.fromCopyNumber(0));
  const floor = Rn.MeshHelper.createPlane(engine, {
    width: 8,
    height: 8,
    uSpan: 1,
    vSpan: 1,
    isUVRepeat: false,
    material: floorMaterial,
  });

  const spheres = [];
  for (let i = 0; i < 3; i++) {
    const material = createMaterial();
    material.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(0.95, 0.85, 0.75, 1));
    material.setParameter("metallicFactor", Rn.Scalar.fromCopyNumber(i / 2));
    material.setParameter("roughnessFactor", Rn.Scalar.fromCopyNumber(0.7 - i * 0.3));
    const sphere = Rn.MeshHelper.createSphere(engine, {
      radius: 0.6,
      widthSegments: 48,
      heightSegments: 24,
      material,
    });
    sphere.localPosition = Rn.Vector3.fromCopy3((i - 1) * 1.6, 0.6, 0);
    spheres.push(sphere);
  }

  // 1. Directional light: only its direction matters (it lights along its local -Z axis)
  const sun = Rn.createLightEntity(engine);
  sun.getLight().type = Rn.LightType.Directional;
  sun.getLight().intensity = 1.0;
  sun.getLight().color = Rn.Vector3.fromCopy3(1.0, 0.95, 0.85);
  sun.localEulerAngles = Rn.Vector3.fromCopy3(-1.0, 0.4, 0);

  // 2. Point light: position, intensity (falls off with distance) and range
  const point = Rn.createLightEntity(engine);
  point.getLight().type = Rn.LightType.Point;
  point.getLight().intensity = 6;
  point.getLight().range = 6;
  point.getLight().color = Rn.Vector3.fromCopy3(0.3, 0.6, 1.0);

  // 3. Spot light: position, direction and cone angles (radians)
  const spot = Rn.createLightEntity(engine);
  spot.getLight().type = Rn.LightType.Spot;
  spot.getLight().intensity = 25;
  spot.getLight().range = 10;
  spot.getLight().innerConeAngle = 0.15;
  spot.getLight().outerConeAngle = 0.35;
  spot.getLight().color = Rn.Vector3.fromCopy3(1.0, 0.4, 0.5);
  spot.localPosition = Rn.Vector3.fromCopy3(1.6, 4, 0);
  spot.localEulerAngles = Rn.Vector3.fromCopy3(-Math.PI / 2, 0, 0); // point straight down

  // Orbit camera
  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 0.1;
  camera.zFar = 100;
  camera.setFovyAndChangeFocalLength(35);
  camera.aspect = canvas.width / canvas.height;
  const controller = cameraEntity.getCameraController().controller;
  controller.setTargets(spheres);
  controller.rotY = -35;
  controller.dolly = 0.85;

  const renderPass = new Rn.RenderPass(engine);
  renderPass.cameraComponent = camera;
  renderPass.toClearColorBuffer = true;
  renderPass.clearColor = Rn.Vector4.fromCopy4(0.05, 0.05, 0.07, 1);
  renderPass.addEntities([floor, ...spheres, sun, point, spot]);
  const expression = new Rn.Expression();
  expression.addRenderPasses([renderPass]);

  // Image-based lighting: prefiltered diffuse / specular cube maps of an HDR environment
  const [diffuse, specular] = await Promise.all([
    Rn.CubeTexture.loadFromUrl(engine, {
      baseUrl: `${IBL_BASE}/diffuse-512/diffuse`,
      mipmapLevelNumber: 1,
      isNamePosNeg: true,
      hdriFormat: Rn.HdriFormat.RGBE_PNG,
    }),
    Rn.CubeTexture.loadFromUrl(engine, {
      baseUrl: `${IBL_BASE}/specular/specular`,
      mipmapLevelNumber: 10,
      isNamePosNeg: true,
      hdriFormat: Rn.HdriFormat.RGB9_E5_PNG,
      iblMipLevelSkip: 4, // these maps were baked without the 4 smallest mip levels
    }),
  ]);

  // ForwardRenderPipeline handles HDR buffers, tone mapping and the IBL setup
  const pipeline = new Rn.ForwardRenderPipeline(engine);
  await pipeline.setup(canvas.width, canvas.height, { isShadow: false, isBloom: false });
  pipeline.setExpressions([expression]);
  pipeline.setIBLTextures(diffuse, specular);
  pipeline.setDiffuseIBLContribution(0.3);
  pipeline.setSpecularIBLContribution(0.6);

  let time = 0;
  pipeline.startRenderLoop((frame) => {
    time += 1 / 60;
    // Move the point light around the spheres
    point.localPosition = Rn.Vector3.fromCopy3(Math.cos(time) * 2.5, 1.2, Math.sin(time) * 2.5);
    engine.process(frame);
  });

  status.textContent = "Directional + point (blue) + spot (pink) lights with IBL.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
