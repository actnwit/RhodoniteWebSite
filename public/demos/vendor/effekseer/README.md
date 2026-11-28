# Effekseer runtime (WebGL2)

Vendored for the **VRM Hand Laser using Effekseer** demo. These files are the EffekseerForWeb
runtime as shipped in the RhodoniteTS 0.26 `vendor/` directory. Only the WebGL2
runtime is hosted; the demo runs on WebGL2 and does not load the WebGPU runtime.

Source: https://github.com/effekseer/EffekseerForWeb
Runtime license: MIT (Effekseer Project), see `LICENSE`.

| File | SHA-256 |
|---|---|
| `effekseer.js` | `16e5639608b9a0ad0a0b7ab214d87b8cf98ba52ae56cf25d0aa2d9507e320aff` |
| `effekseer-webgl.js` | `43e8bf8864ae6cf235ccfd180fdcb285343c2468e0dc2fe092ac8db0da594cf7` |
| `effekseer-webgl.wasm` | `0e1ecbb418399c72becd29f510b5c77388c72a9dc1d804b12b6c8dda806d964e` |
| `LICENSE` | `9686573243a6e4732edef9e39ac1356371dc7f4a17d995bea32777e36463cb29` |

The runtime is loaded lazily by `src/components/demos/lib/effekseer.ts` through
`ModuleManager.loadModule('effekseer', { wasmWebGL, nativeScriptWebGL })`.
The wrapper is imported as a module and assigned to `globalThis.effekseer`,
which Rhodonite's `EffekseerComponent` expects. Effect assets live under
`public/demos/assets/effekseer/laser01/`.
