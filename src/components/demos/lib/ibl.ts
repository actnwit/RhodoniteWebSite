import { CubeTexture, HdriFormat, type Engine } from 'rhodonite';

/**
 * Wooden Lounge HDRI (Poly Haven, CC0 1.0).
 *
 * The prefiltered diffuse/specular/environment cubemaps are stored as RGBE
 * PNGs and served from the site's own `public/` directory. RGBE PNGs are plain
 * RGBA8 textures, so they work on iOS WebGL where HDR/half-float cubemaps are
 * not usable as IBL sources. The environment data was converted from the
 * project's HDR cubemaps and verified byte-for-byte against the existing
 * Shanghai Bund RGBE PNG conversion. The diffuse and specular cubemaps are
 * prefiltered from the decoded linear environment: the diffuse map is a
 * 256px Lambertian irradiance map, and the specular map maps roughness to the
 * top six of the ten mip levels plus one level beyond roughness 1.0 (the
 * lowest four are not sampled; see RhodoniteTS
 * docs/design-notes/specular-ibl-mip-skip.md).
 */
const IBL_BASE = `${import.meta.env.BASE_URL}demos/assets/ibl/wooden_lounge`;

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
      baseUrl: `${IBL_BASE}/diffuse/diffuse`,
      mipmapLevelNumber: 1,
      isNamePosNeg: true,
      hdriFormat: HdriFormat.RGBE_PNG,
    }),
    CubeTexture.loadFromUrl(engine, {
      baseUrl: `${IBL_BASE}/specular/specular`,
      mipmapLevelNumber: 10,
      isNamePosNeg: true,
      hdriFormat: HdriFormat.RGBE_PNG,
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
