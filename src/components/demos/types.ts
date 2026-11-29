export type DemoId =
  | 'pbr-orbs'
  | 'animated-fox'
  | 'iridescent-dish'
  | 'instanced-vrm'
  | 'vrm-expression'
  | 'physics'
  | 'raymarching'
  | 'node-graph'
  | 'vrm-effekseer-laser'
  | 'fox-adventure'
  | 'sponza-tour';

export type NodeGraphParameter = 'metallic' | 'roughness' | 'bandFrequency' | 'hue';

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
  hintFox: string;
  move: string;
  orbs: string;
  allOrbs: string;
  goal: string;
  blendFrom: string;
  blendTo: string;
  blendLabel: string;
  reset: string;
  expressionLabel: string;
  expressionNeutral: string;
  expressionHappy: string;
  expressionAngry: string;
  expressionSad: string;
  expressionRelaxed: string;
  expressionSurprised: string;
  wind: string;
  nodeMetallic: string;
  nodeRoughness: string;
  nodeBands: string;
  nodeHue: string;
  fire: string;
  autoFire: string;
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
  /** Selects a VRM preset expression. 'neutral' clears the emotion weights. */
  setExpression?(name: string): void;
  /** Applies wind to the VRM spring bones. 0 = still air, 1 = strong wind. */
  setWind?(strength: number): void;
  /** Updates a live shader-graph uniform. */
  setNodeParameter?(name: NodeGraphParameter, value: number): void;
  /** Fires the VRM hand laser once. */
  fire?(): void;
  /** Enables or disables the auto-fire loop. */
  setAutoFire?(enabled: boolean): void;
  /** Joystick movement input, x = right and y = forward, each in [-1, 1]. */
  setMoveInput?(x: number, y: number): void;
}

export interface CreateDemoSceneOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
  onFirstFrame: () => void;
  /** Progress callback for demos with collectibles. */
  onCollect?: (collected: number, total: number) => void;
  /** Called once when the player reaches the demo's goal. */
  onGoal?: () => void;
}
