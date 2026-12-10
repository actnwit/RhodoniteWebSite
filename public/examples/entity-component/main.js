// Entities and components: a group entity holds a cube entity.
import Rn from "https://cdn.jsdelivr.net/npm/rhodonite@0.28.1/+esm";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  // createXXXEntity returns an entity that already has its components
  const groupEntity = Rn.createGroupEntity(engine);
  const cubeEntity = Rn.MeshHelper.createCube(engine);

  // The SceneGraph component builds the parent-child relationship
  groupEntity.getSceneGraph().addChild(cubeEntity.getSceneGraph());

  // The Transform component on the parent moves the child too
  groupEntity.getTransform().localEulerAngles = Rn.Vector3.fromCopy3(0.6, 0.9, 0);
  cubeEntity.getTransform().localScale = Rn.Vector3.fromCopy3(0.5, 0.5, 0.5);

  engine.startRenderLoop(() => engine.processAuto());

  status.textContent = "Group entity with a cube child entity is drawn.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
