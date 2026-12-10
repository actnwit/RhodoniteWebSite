// Transform and SceneGraph: a sun, an earth and a moon built as a hierarchy.
import Rn from "/vendor/rhodonite-0.28.2.js";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  // A camera looking down at the scene at an angle
  const cameraEntity = Rn.createCameraEntity(engine, true);
  cameraEntity.localPosition = Rn.Vector3.fromCopy3(0, 6, 9);
  cameraEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.58, 0, 0);
  const camera = cameraEntity.getCamera();
  camera.setFovyAndChangeFocalLength(45);
  camera.aspect = 1;

  // A light so that the PBR materials are visible
  const lightEntity = Rn.createLightEntity(engine);
  lightEntity.getLight().type = Rn.LightType.Directional;
  lightEntity.getLight().intensity = 2.0;
  lightEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.9, 0.6, 0);

  const createColoredSphere = (radius, r, g, b) => {
    const material = Rn.MaterialHelper.createPbrUberMaterial(engine);
    material.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(r, g, b, 1));
    return Rn.MeshHelper.createSphere(engine, {
      radius,
      widthSegments: 32,
      heightSegments: 16,
      material,
    });
  };

  const sun = createColoredSphere(1.0, 1.0, 0.6, 0.1);

  // The orbit of the earth is an empty group entity that rotates around the sun
  const earthOrbit = Rn.createGroupEntity(engine);
  sun.addChild(earthOrbit.getSceneGraph());

  const earth = createColoredSphere(0.4, 0.2, 0.5, 1.0);
  earth.localPosition = Rn.Vector3.fromCopy3(3.5, 0, 0); // relative to earthOrbit
  earthOrbit.addChild(earth.getSceneGraph());

  // The moon orbits the earth, so its orbit is a child of the earth
  const moonOrbit = Rn.createGroupEntity(engine);
  earth.addChild(moonOrbit.getSceneGraph());

  const moon = createColoredSphere(0.15, 0.8, 0.8, 0.8);
  moon.localPosition = Rn.Vector3.fromCopy3(0.9, 0, 0); // relative to moonOrbit
  moonOrbit.addChild(moon.getSceneGraph());

  let time = 0;
  engine.startRenderLoop(() => {
    time += 1 / 60;
    // Only the local rotations change. The world positions follow the hierarchy.
    earthOrbit.localEulerAngles = Rn.Vector3.fromCopy3(0, time * 0.6, 0);
    earth.localEulerAngles = Rn.Vector3.fromCopy3(0, time * 2.0, 0);
    moonOrbit.localEulerAngles = Rn.Vector3.fromCopy3(0, time * 3.0, 0);

    const p = moon.getSceneGraph().worldPosition;
    status.textContent = `moon world position: (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

    engine.processAuto();
  });

  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
