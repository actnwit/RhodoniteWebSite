// Camera: an orbit camera controller. Drag to rotate, wheel to zoom.
import Rn from "/vendor/rhodonite-0.28.2.js";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  // A small scene: a grid and some cubes
  const entities = [];
  const cubes = [];
  entities.push(
    Rn.MeshHelper.createGrid(engine, {
      length: 5, // half-length from the center
      division: 10,
      isXZ: true,
      isXY: false,
      isYZ: false,
    })
  );
  for (let i = 0; i < 5; i++) {
    const material = Rn.MaterialHelper.createPbrUberMaterial(engine);
    material.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(0.3 + i * 0.15, 0.4, 1.0 - i * 0.15, 1));
    const cube = Rn.MeshHelper.createCube(engine, { material });
    cube.localPosition = Rn.Vector3.fromCopy3((i - 2) * 1.5, 0.5, 0);
    cube.localScale = Rn.Vector3.fromCopy3(0.5, 0.5 + i * 0.25, 0.5);
    entities.push(cube);
    cubes.push(cube);
  }

  const lightEntity = Rn.createLightEntity(engine);
  lightEntity.getLight().type = Rn.LightType.Directional;
  lightEntity.getLight().intensity = 2.0;
  lightEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.8, 0.5, 0);

  // A camera entity with a CameraControllerComponent (Orbit by default)
  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 0.1;
  camera.zFar = 100;
  camera.setFovyAndChangeFocalLength(40);
  camera.aspect = 1;

  // The orbit controller frames the targets and rotates around them
  const controller = cameraEntity.getCameraController().controller;
  controller.setTargets(cubes);
  controller.rotX = 30; // degrees around the vertical axis
  controller.rotY = -25; // degrees: negative values look down from above
  controller.dolly = 0.85; // 1 is the farthest framing, smaller is closer

  // Explicit render pass with the controlled camera
  const renderPass = new Rn.RenderPass(engine);
  renderPass.cameraComponent = camera;
  renderPass.addEntities([...entities, lightEntity]);
  const expression = new Rn.Expression();
  expression.addRenderPasses([renderPass]);

  engine.startRenderLoop(() => {
    const eye = camera.worldPosition;
    status.textContent = `rotX ${controller.rotX.toFixed(0)}°, rotY ${controller.rotY.toFixed(0)}°, dolly ${controller.dolly.toFixed(2)} / eye (${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)})`;
    engine.process([expression]);
  });

  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
