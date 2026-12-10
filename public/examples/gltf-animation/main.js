// glTF animation: play the Fox's tracks and cross-fade between them.
import Rn from "/vendor/rhodonite-0.28.2.js";

const GLTF = "/demos/assets/Fox.glb";
const status = document.getElementById("status");

try {
  const canvas = document.getElementById("world");
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas,
  });

  const cameraEntity = Rn.createCameraControllerEntity(engine, true);
  const camera = cameraEntity.getCamera();
  camera.zNear = 1;
  camera.zFar = 1000;
  camera.setFovyAndChangeFocalLength(30);
  camera.aspect = canvas.width / canvas.height;

  const expression = await Rn.GltfImporter.importFromUrl(engine, GLTF, {
    cameraComponent: camera,
  });
  const renderPass = expression.renderPasses[0];
  const foxRoot = renderPass.sceneTopLevelGraphComponents[0].entity;

  const controller = cameraEntity.getCameraController().controller;
  controller.setTarget(foxRoot);
  controller.rotX = -40;
  controller.rotY = -10;

  const lightEntity = Rn.createLightEntity(engine);
  lightEntity.getLight().type = Rn.LightType.Directional;
  lightEntity.getLight().intensity = 2.0;
  lightEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.8, 0.6, 0);
  const fillLight = Rn.createLightEntity(engine);
  fillLight.getLight().type = Rn.LightType.Directional;
  fillLight.getLight().intensity = 0.8;
  fillLight.localEulerAngles = Rn.Vector3.fromCopy3(-0.3, -2.4, 0);
  renderPass.addEntities([lightEntity, fillLight]);

  // The names of the animation tracks in the glTF file
  const tracks = Rn.AnimationComponent.getAnimationList(engine); // ["Survey", "Walk", "Run"]

  // The importer gives the root entity an AnimationStateComponent
  // that controls the AnimationComponents of all its descendants
  const animationState = foxRoot.tryToGetAnimationState();
  animationState.setFirstActiveAnimationTrack(tracks[0]);
  animationState.setUseGlobalTime(true);
  animationState.setIsLoop(true);

  Rn.AnimationComponent.setIsAnimating(engine, true);

  let time = 0;
  let trackIndex = 0;
  let nextSwitch = 3;
  engine.startRenderLoop(() => {
    time += 1 / 60;

    // Every 3 seconds, cross-fade to the next track over 0.6 seconds
    if (time > nextSwitch) {
      trackIndex = (trackIndex + 1) % tracks.length;
      animationState.forceTransitionTo(tracks[trackIndex], 0.6);
      nextSwitch += 3;
    }

    // Animations are evaluated at the global time you set
    Rn.AnimationComponent.setGlobalTime(engine, time);

    const blending = animationState.isBlending ? " (blending)" : "";
    status.textContent = `tracks: ${tracks.join(", ")} / now: ${tracks[trackIndex]}${blending}`;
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
