// Gltf2Importer returns RnM2 data. ModelConverter turns it into entities.
import Rn from "https://cdn.jsdelivr.net/npm/rhodonite@0.28.1/+esm";

const GLTF = "/demos/assets/Fox.glb";
const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  const rnm = await Rn.Gltf2Importer.importFromUrl(GLTF, {});
  const rootGroup = await Rn.ModelConverter.convertToRhodoniteObject(engine, rnm);

  const expression = new Rn.Expression();
  const renderPass = new Rn.RenderPass(engine);
  renderPass.addEntities([rootGroup]);
  expression.addRenderPasses([renderPass]);
  const expressions = [expression];

  // The expression carries its own camera, so it can be processed directly
  engine.startRenderLoop(() => engine.process(expressions));

  status.textContent = "glTF loaded with Gltf2Importer + ModelConverter.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
