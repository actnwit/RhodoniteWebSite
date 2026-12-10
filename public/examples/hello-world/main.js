// Minimum code to draw a polygon (Listing 1-1 of the docs).
import Rn from "https://cdn.jsdelivr.net/npm/rhodonite@0.28.1/+esm";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  // Create an entity with components
  const entity = Rn.createMeshEntity(engine);

  // Vertex data of a quad with per-vertex colors
  const primitive = Rn.Primitive.createPrimitive(engine, {
    indices: new Uint32Array([0, 1, 3, 3, 1, 2]),
    attributeSemantics: [Rn.VertexAttribute.Position.XYZ, Rn.VertexAttribute.Color0.XYZ],
    attributes: [
      new Float32Array([-0.5, -0.5, 0.0, 0.5, -0.5, 0.0, 0.5, 0.5, 0.0, -0.5, 0.5, 0.0]),
      new Float32Array([0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]),
    ],
    primitiveMode: Rn.PrimitiveMode.Triangles,
  });

  const mesh = new Rn.Mesh(engine);
  mesh.addPrimitive(primitive);
  entity.getMesh().setMesh(mesh);

  // Rhodonite draws every entity it knows about
  engine.startRenderLoop(() => engine.processAuto());

  status.textContent = "Rhodonite is drawing a quad.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
