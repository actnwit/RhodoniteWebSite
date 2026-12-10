// This is the same as `import Rn from "rhodonite";`.
// The single-file CDN bundle is used so this sample runs without any build step.
import Rn from "https://cdn.jsdelivr.net/npm/rhodonite@0.28.1/+esm";

const status = document.getElementById("status");

try {
  const engine = await Rn.Engine.init({
    backend: Rn.RenderBackend.WebGL2,
    canvas: document.getElementById("world"),
    config: new Rn.Config({
      scenegraphComponentCountPerBufferView: 10000,
      maxLightNumber: 8,
      cgApiDebugConsoleOutput: true,
      logLevel: Rn.LogLevel.Info,
    }),
  });

  // The log level can also be changed after initialization
  engine.logger.logLevel = Rn.LogLevel.Debug;

  status.textContent =
    "Rhodonite initialized. This sample only prepares the engine — nothing is drawn yet.";
  status.classList.add("ready");
  document.body.dataset.rhodonite = "ready";
} catch (e) {
  status.textContent = `Failed to initialize Rhodonite: ${e}`;
  status.classList.add("error");
  document.body.dataset.rhodonite = "error";
  throw e;
}
