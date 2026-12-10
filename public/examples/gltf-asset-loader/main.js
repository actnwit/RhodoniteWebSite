// defaultAssetLoader.load() loads several assets at once.
import Rn from "https://cdn.jsdelivr.net/npm/rhodonite@0.28.1/+esm";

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
