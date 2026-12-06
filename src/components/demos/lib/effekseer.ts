import {
  EffekseerComponent,
  ModuleManager,
  type Engine,
  type ISceneGraphEntity,
} from 'rhodonite';

const BASE_URL = import.meta.env.BASE_URL;
const RUNTIME_DIR = `${BASE_URL}demos/vendor/effekseer`;
const RUNTIME_URL = `${RUNTIME_DIR}/effekseer.js`;
const NATIVE_SCRIPT_URL = `${RUNTIME_DIR}/effekseer-webgl.js`;
const WASM_URL = `${RUNTIME_DIR}/effekseer-webgl.wasm`;

type EffekseerRuntime = Record<string, unknown>;
type EffekseerEntity = ISceneGraphEntity & {
  getEffekseer(): EffekseerComponent;
};

export type EffekseerModule = {
  EffekseerComponent: typeof EffekseerComponent;
  createEffekseerEntity(engine: Engine): EffekseerEntity;
};

const globalWithEffekseer = globalThis as typeof globalThis & {
  effekseer?: EffekseerRuntime;
};

/**
 * Imports the public wrapper without letting Vite try to resolve it at build
 * time. Public files are served verbatim and are not part of the module graph.
 */
const importPublicModule = new Function(
  'url',
  'return import(url)'
) as (url: string) => Promise<EffekseerRuntime>;

let effekseerPromise: Promise<EffekseerModule> | null = null;

/**
 * Loads the EffekseerForWeb WebGL runtime and Rhodonite's Effekseer module.
 *
 * The Rhodonite package does not bundle the Effekseer JS/WASM files: the wrapper must
 * be assigned to `globalThis.effekseer`, and the native script/WASM paths are
 * passed to `ModuleManager.loadModule`. Both are shared by every scene, while
 * each EffekseerComponent owns its own context.
 */
export function ensureEffekseer(): Promise<EffekseerModule> {
  if (effekseerPromise != null) return effekseerPromise;

  effekseerPromise = (async () => {
    if (globalWithEffekseer.effekseer == null) {
      globalWithEffekseer.effekseer = await importPublicModule(RUNTIME_URL);
    }

    const moduleManager = ModuleManager.getInstance();
    return (await moduleManager.loadModule('effekseer', {
      wasmWebGL: WASM_URL,
      nativeScriptWebGL: NATIVE_SCRIPT_URL,
    })) as EffekseerModule;
  })().catch((error: unknown) => {
    // Allow the viewer's Try again action to retry after a transient failure.
    effekseerPromise = null;
    throw error;
  });

  return effekseerPromise;
}
