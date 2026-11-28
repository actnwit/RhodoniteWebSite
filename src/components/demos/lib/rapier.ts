import { RapierPhysicsStrategy } from 'rhodonite';

const RAPIER_URL = `${import.meta.env.BASE_URL}demos/vendor/rapier3d-compat/rapier.mjs`;
let rapierPromise: Promise<void> | null = null;

// A public/ file must not be imported through Vite's module graph. Building the
// import in a runtime Function makes the browser fetch the public URL directly
// in both dev and production.
const importExternalModule = new Function('url', 'return import(url)') as (
  url: string
) => Promise<Parameters<typeof RapierPhysicsStrategy.initialize>[0]>;

/**
 * Loads the vendored Rapier compat build and installs Rhodonite's physics
 * backend exactly once. `RapierPhysicsStrategy.initialize` disposes every
 * existing per-engine Rapier world, so it must never be called again while a
 * physics demo is alive. The rejected promise is cleared so the viewer's retry
 * can recover from a failed fetch.
 */
export function ensureRapier(): Promise<void> {
  if (RapierPhysicsStrategy.isInitialized) return Promise.resolve();

  rapierPromise ??= importExternalModule(RAPIER_URL)
    .then((RAPIER) => RapierPhysicsStrategy.initialize(RAPIER))
    .catch((error) => {
      rapierPromise = null;
      throw error;
    });

  return rapierPromise;
}
