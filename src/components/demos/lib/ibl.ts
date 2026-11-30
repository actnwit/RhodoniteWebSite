import { CubeTexture, HdriFormat, type Engine } from 'rhodonite';

/**
 * Wooden Lounge HDRI (Poly Haven, CC0 1.0).
 *
 * The prefiltered diffuse/specular/environment cubemaps are served from the
 * site's own `public/` directory as RGBE PNGs (diffuse and environment) and
 * RGB9_E5 PNGs (specular). RGBE PNGs are plain
 * RGBA8 textures, so they work on iOS WebGL where HDR/half-float cubemaps are
 * not usable as IBL sources. All three cubemaps are generated from the
 * original 2K equirectangular Wooden Lounge HDR: the environment is
 * panorama-to-cube, the diffuse map is a 1024px Lambertian irradiance map, and
 * the specular map maps roughness to the top six of the ten mip levels plus
 * one level beyond roughness 1.0 (the lowest four are not sampled; see
 * RhodoniteTS docs/design-notes/specular-ibl-mip-skip.md). The specular map
 * is loaded from its native RGB9_E5 PNG variant: 4 bytes per texel and
 * filtered in linear radiance, which avoids RGBE filtering banding. The
 * diffuse/environment maps stay RGBE to limit texture memory.
 *
 * The diffuse map is the largest texture each engine owns: 6 faces at 1024²
 * RGBA is 24 MB of GPU memory. An irradiance map is extremely low-frequency,
 * so phones load the 512² bake instead (6 MB) and keep the 1024² version for
 * larger screens.
 */
const IBL_BASE = `${import.meta.env.BASE_URL}demos/assets/ibl/wooden_lounge`;
const SMALL_SCREEN_QUERY = '(max-width: 640px)';

function diffuseBaseUrl(): string {
  const isSmallScreen =
    typeof window !== 'undefined' && window.matchMedia(SMALL_SCREEN_QUERY).matches;
  return `${IBL_BASE}/${isSmallScreen ? 'diffuse-512' : 'diffuse'}/diffuse`;
}

export interface DemoIBL {
  diffuse: CubeTexture;
  specular: CubeTexture;
  /** Only loaded when the scene wants the HDRI background. */
  environment?: CubeTexture;
}

export interface LoadIBLOptions {
  withEnvironment?: boolean;
}

export async function loadDemoIBL(
  engine: Engine,
  { withEnvironment = false }: LoadIBLOptions = {}
): Promise<DemoIBL> {
  const [diffuse, specular, environment] = await Promise.all([
    CubeTexture.loadFromUrl(engine, {
      baseUrl: diffuseBaseUrl(),
      mipmapLevelNumber: 1,
      isNamePosNeg: true,
      hdriFormat: HdriFormat.RGBE_PNG,
    }),
    CubeTexture.loadFromUrl(engine, {
      baseUrl: `${IBL_BASE}/specular/specular`,
      mipmapLevelNumber: 10,
      isNamePosNeg: true,
      // Filtering the packed RGBE bytes (including the exponent) produces Mach bands on the
      // smooth prefiltered reflections. Load the native RGB9_E5 variant instead: 4 bytes/texel,
      // filtered by the GPU in linear radiance.
      hdriFormat: HdriFormat.RGB9_E5_PNG,
      // These assets were baked with the lowest 4 levels skipped; the engine default is 0.
      iblMipLevelSkip: 4,
    }),
    withEnvironment
      ? CubeTexture.loadFromUrl(engine, {
          baseUrl: `${IBL_BASE}/environment/environment`,
          mipmapLevelNumber: 1,
          isNamePosNeg: true,
          hdriFormat: HdriFormat.RGBE_PNG,
        })
      : Promise.resolve(undefined),
  ]);

  return { diffuse, specular, environment };
}
