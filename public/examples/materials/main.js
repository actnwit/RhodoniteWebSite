// Materials: the same sphere drawn with different materials and parameters.
import Rn from "/vendor/rhodonite-0.28.2.js";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
  });

  const cameraEntity = Rn.createCameraEntity(engine, true);
  cameraEntity.localPosition = Rn.Vector3.fromCopy3(0, 0, 11);
  const camera = cameraEntity.getCamera();
  camera.setFovyAndChangeFocalLength(30);
  camera.aspect = 1;

  const lightEntity = Rn.createLightEntity(engine);
  lightEntity.getLight().type = Rn.LightType.Directional;
  lightEntity.getLight().intensity = 2.0;
  lightEntity.localEulerAngles = Rn.Vector3.fromCopy3(-0.6, 0.6, 0);

  // A checker texture generated on a 2D canvas
  const checker = document.createElement("canvas");
  checker.width = checker.height = 256;
  const ctx = checker.getContext("2d");
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#f0e6ff" : "#7a4fd1";
      ctx.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  const texture = await Rn.Texture.loadFromUrl(engine, checker.toDataURL());
  const sampler = new Rn.Sampler(engine, {
    magFilter: Rn.TextureParameter.Linear,
    minFilter: Rn.TextureParameter.LinearMipmapLinear,
    wrapS: Rn.TextureParameter.Repeat,
    wrapT: Rn.TextureParameter.Repeat,
  });
  sampler.create();

  // 1. PBR: base color + metallic / roughness
  const pbrRough = Rn.MaterialHelper.createPbrUberMaterial(engine);
  pbrRough.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(0.9, 0.3, 0.4, 1));
  pbrRough.setParameter("metallicFactor", Rn.Scalar.fromCopyNumber(0.0));
  pbrRough.setParameter("roughnessFactor", Rn.Scalar.fromCopyNumber(0.8));

  const pbrMetal = Rn.MaterialHelper.createPbrUberMaterial(engine);
  pbrMetal.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(1.0, 0.8, 0.4, 1));
  pbrMetal.setParameter("metallicFactor", Rn.Scalar.fromCopyNumber(1.0));
  pbrMetal.setParameter("roughnessFactor", Rn.Scalar.fromCopyNumber(0.3));

  // 2. PBR with a texture
  const pbrTextured = Rn.MaterialHelper.createPbrUberMaterial(engine);
  pbrTextured.setTextureParameter("baseColorTexture", texture, sampler);

  // 3. PBR with alpha blending
  const pbrBlend = Rn.MaterialHelper.createPbrUberMaterial(engine);
  pbrBlend.setParameter("baseColorFactor", Rn.Vector4.fromCopy4(0.3, 0.8, 1.0, 0.4));
  pbrBlend.alphaMode = Rn.AlphaMode.Blend;

  // 4. Classic (Phong / Blinn) shading
  const classic = Rn.MaterialHelper.createClassicUberMaterial(engine, { isLighting: true });
  classic.setParameter("diffuseColorFactor", Rn.Vector4.fromCopy4(0.3, 0.9, 0.5, 1));
  // The default shading model is Constant (no lighting): switch it to Blinn-Phong
  classic.setParameter("shadingModel", Rn.Scalar.fromCopyNumber(Rn.ShadingModel.BlinnPhong.index));
  classic.setParameter("shininess", Rn.Scalar.fromCopyNumber(60));

  // 5. Flat (unlit) color
  const flat = Rn.MaterialHelper.createFlatMaterial(engine);
  flat.setParameter("diffuseColorFactor", Rn.Vector4.fromCopy4(0.4, 0.5, 1.0, 1));

  const materials = [pbrRough, pbrMetal, pbrTextured, pbrBlend, classic, flat];
  materials.forEach((material, i) => {
    const sphere = Rn.MeshHelper.createSphere(engine, {
      radius: 0.8,
      widthSegments: 40,
      heightSegments: 20,
      material,
    });
    const col = i % 3;
    const row = Math.floor(i / 3);
    sphere.localPosition = Rn.Vector3.fromCopy3((col - 1) * 2.0, (0.5 - row) * 2.0, 0);
  });

  // A textured board behind the spheres makes the transparency visible
  const board = Rn.MeshHelper.createPlane(engine, {
    width: 7,
    height: 5,
    uSpan: 1,
    vSpan: 1,
    isUVRepeat: false,
    material: pbrTextured,
  });
  board.localEulerAngles = Rn.Vector3.fromCopy3(Math.PI / 2, 0, 0);
  board.localPosition = Rn.Vector3.fromCopy3(0, 0, -2);

  engine.startRenderLoop(() => engine.processAuto());

  status.textContent = "Top: PBR rough / metal / textured. Bottom: blend / classic / flat.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
