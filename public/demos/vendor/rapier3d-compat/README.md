# Rapier physics runtime (vendored)

- Package: `@dimforge/rapier3d-compat`
- Version: `0.19.3`
- Source: https://github.com/dimforge/rapier.js/tree/v0.19.3
- Vendored from: `actnwit/RhodoniteTS` `vendor/rapier3d-compat/rapier.mjs`
- SHA-256: `bce2c762b440101ebf8cbff038a71fe1884488becd0a53b9a7c0a7e3daf13a2b`
- License: Apache-2.0 (see `LICENSE`)

The WebAssembly binary is embedded in `rapier.mjs` as base64, so no separate
`.wasm` request is made. The file is unmodified and is loaded only by the
Physics Playground demo.
