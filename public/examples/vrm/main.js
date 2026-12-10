// VRM: load an avatar, play a VRMA walk animation and change facial expressions.
import Rn from "/vendor/rhodonite-0.28.2.js";

const VRM =
  "https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/vrm/ema_ko.vrm";
const VRMA = "/demos/assets/Walk.vrma";
const status = document.getElementById("status");

try {
  const canvas = document.getElementById("world");
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas,
  });

  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 0.05;
  camera.zFar = 100;
  camera.setFovyAndChangeFocalLength(30);
  camera.aspect = canvas.width / canvas.height;

  // GltfImporter detects VRM (0.x and 1.0) by the file extension and sets up
  // MToon materials, spring bones and expressions. VRMA files are loaded separately.
  const [expression, vrma] = await Promise.all([
    Rn.GltfImporter.importFromUrl(engine, VRM, { cameraComponent: camera }),
    Rn.VrmaImporter.importFromUrl(VRMA),
  ]);
  const renderPass = expression.renderPasses[0];
  renderPass.toClearColorBuffer = true;
  renderPass.clearColor = Rn.Vector4.fromCopy4(0.05, 0.05, 0.08, 1);
  const vrmRoot = renderPass.sceneTopLevelGraphComponents[0].entity;

  // Retarget the VRMA humanoid animation onto the avatar
  const assigner = new Rn.AnimationAssigner(engine);
  const [walkTrack] = assigner.assignAnimationWithVrma(vrmRoot, vrma); // returns the new track names
  Rn.AnimationComponent.setIsAnimating(engine, true);
  const animationEnd = Rn.AnimationComponent.getAnimationInfo(engine).get(walkTrack).maxEndInputTime;

  const controller = cameraEntity.getCameraController().controller;
  controller.setTarget(vrmRoot);
  controller.rotX = 20;
  controller.rotY = -5;
  controller.dolly = 0.78;

  const lightEntity = Rn.createLightEntity(engine);
  lightEntity.getLight().type = Rn.LightType.Directional;
  lightEntity.getLight().intensity = 1.5;
  lightEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.5, 0.4, 0);
  renderPass.addEntities([lightEntity]);

  // The VrmComponent on the root entity drives the facial expressions
  const vrm = vrmRoot.tryToGetVrm();
  const expressionNames = vrm.getExpressionNames();
  const emotions = ["happy", "angry", "sad", "relaxed", "surprised"].filter((name) =>
    expressionNames.includes(name)
  );

  let time = 0;
  engine.startRenderLoop(() => {
    time += 1 / 60;
    Rn.AnimationComponent.setGlobalTime(engine, time % animationEnd);

    // Fade each emotion in and out in turn (2 seconds each)
    const index = Math.floor(time / 2) % emotions.length;
    const weight = Math.sin(((time % 2) / 2) * Math.PI);
    for (const name of emotions) {
      vrm.setExpressionWeight(name, name === emotions[index] ? weight : 0);
    }

    status.textContent = `expression: ${emotions[index]} ${weight.toFixed(2)}`;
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
