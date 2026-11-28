import { CubeTexture, HdriFormat, type Engine } from 'rhodonite';

/**
 * Shanghai Bund HDRI (HDRI Haven, CC0 1.0).
 * GCS CORS allows https://librn.com and http://localhost:4321.
 */
const IBL_BASE =
  'https://storage.googleapis.com/emadurandal-3d.appspot.com/rhodonite/assets/ibl/shanghai_bund';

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
          hdriFormat: HdriFormat.HDR_LINEAR,
        })
      : Promise.resolve(undefined),
  ]);

  return { diffuse, specular, environment };
}
