// defaultAssetLoader.load() loads several assets at once.
import Rn from "/vendor/rhodonite-0.28.1.js";

const GLTF = "/demos/assets/Fox.glb";
const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  const assets = await Rn.defaultAssetLoader.load({
    gltf: Rn.GltfImporter.importFromUrl(engine, GLTF, {}),
  });
  const expressions = [assets.gltf];

  // Camera: the render pass uses the camera marked as current
  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 0.01;
  camera.zFar = 100.0;
  camera.setFovyAndChangeFocalLength(45);
  camera.aspect = 1;
  Rn.CameraComponent.setCurrent(engine, 0);

  // Let the orbit camera controller frame the model
  const controller = cameraEntity.tryToGetCameraController().controller;
  controller.setTarget(expressions[0].renderPasses[0].sceneTopLevelGraphComponents[0].entity);

  // Every render pass needs its camera: assign the one created above
  for (const exp of expressions) {
    for (const pass of exp.renderPasses) {
      pass.cameraComponent = camera;
    }
  }

  // A light is needed to see the model
  const lightEntity = Rn.createLightEntity(engine);
  const light = lightEntity.getLight();
  light.type = Rn.LightType.Directional;
  light.intensity = 1.0;
  lightEntity.getTransform().localEulerAngles = Rn.Vector3.fromCopy3(-0.7, 0.5, 0);

  // The light must belong to the render pass too
  for (const exp of expressions) {
    for (const pass of exp.renderPasses) {
      pass.addEntities([lightEntity]);
    }
  }

  // The expression carries its own camera, so it can be processed directly
  engine.startRenderLoop(() => engine.process(expressions));

  status.textContent = "glTF loaded with AssetLoader.load().";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
