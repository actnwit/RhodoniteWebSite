export type DemoId =
  | 'pbr-orbs'
  | 'animated-fox'
  | 'iridescent-dish'
  | 'instanced-vrm'
  | 'physics'
  | 'raymarching'
  | 'sponza-tour';

export interface DemoMessages {
  loading: string;
  error: string;
  retry: string;
  reload: string;
  unsupported: string;
  unsupportedWebGpu: string;
  contextLost: string;
  load: string;
  dataSaver: string;
  hintOrbit: string;
  hintTour: string;
  hintKeyboard: string;
  blendFrom: string;
  blendTo: string;
  blendLabel: string;
  reset: string;
}

export interface DemoSceneHandle {
  /** Starts (or resumes) the render loop. */
  start(): void;
  /** Stops the render loop without releasing GPU resources. */
  stop(): void;
  /** Resizes the drawing buffer and camera/pipeline resources. */
  resize(width: number, height: number, dpr: number): void;
  /** Stops rendering and releases the engine and input listeners. */
  destroy(): void;
  /** Enables/disables automatic camera motion. */
  setReducedMotion(reduced: boolean): void;
  /** Blends between the scene's two animation tracks. 0 = first, 1 = second. */
  setBlendRatio?(ratio: number): void;
}

export interface CreateDemoSceneOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
  onFirstFrame: () => void;
}
