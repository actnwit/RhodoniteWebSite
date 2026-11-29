import {
  createCameraControllerEntity,
  type CameraComponent,
  type Engine,
  type ISceneGraphEntity,
  type OrbitCameraController,
} from 'rhodonite';

interface DemoOrbitOptions {
  engine: Engine;
  canvas: HTMLCanvasElement;
  reducedMotion: boolean;
  fovy?: number;
  zNear?: number;
  zFar?: number;
  /** Yaw in degrees. */
  rotX?: number;
  /** Pitch in degrees. */
  rotY?: number;
  /** Distance multiplier. 1 is the farthest framing. */
  dolly?: number;
  /** Idle auto-rotation speed in degrees per second. 0 disables it. */
  autoRotateDegPerSec?: number;
  /** Keep the orbit target centered on a moving target. */
  followTargetAABB?: boolean;
}

export interface DemoOrbit {
  camera: CameraComponent;
  setTargets(targets: ISceneGraphEntity[]): void;
  update(dtSeconds: number): void;
  setReducedMotion(reduced: boolean): void;
  destroy(): void;
}

const IDLE_DELAY_MS = 4000;

/**
 * Rhodonite's OrbitCameraController registers its listeners in a single global
 * InputManager slot, so several demos would fight over it (and its window-level
 * wheel handler would steal page scrolling). We unregister the built-in
 * listeners synchronously and drive the public rotX/rotY/dolly setters from
 * per-canvas pointer, wheel and keyboard handlers instead.
 */
export function createDemoOrbit(options: DemoOrbitOptions): DemoOrbit {
  const {
    engine,
    canvas,
    reducedMotion,
    fovy = 40,
    zNear = 0.1,
    zFar = 100,
    rotX: initialRotX = 20,
    rotY: initialRotY = 10,
    dolly: initialDolly = 0.8,
    autoRotateDegPerSec = 0,
  } = options;

  const cameraEntity = createCameraControllerEntity(engine, true);
  const controller = cameraEntity.getCameraController().controller as OrbitCameraController;
  controller.unregisterEventListeners();
  controller.followTargetAABB = options.followTargetAABB ?? false;

  const camera = cameraEntity.getCamera();
  camera.zNear = zNear;
  camera.zFar = zFar;
  camera.setFovyAndChangeFocalLength(fovy);
  camera.aspect = canvas.width / canvas.height;

  let rotX = initialRotX;
  let rotY = initialRotY;
  let dolly = initialDolly;
  let reduced = reducedMotion;
  let dragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lastInteraction = performance.now();

  const applyRotation = () => {
    rotY = Math.max(-85, Math.min(85, rotY));
    controller.rotX = rotX;
    controller.rotY = rotY;
  };

  const applyDolly = () => {
    dolly = Math.max(0.08, Math.min(1, dolly));
    controller.dolly = dolly;
  };

  applyRotation();
  applyDolly();

  const markInteraction = () => {
    lastInteraction = performance.now();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging = true;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    markInteraction();
    canvas.style.cursor = 'grabbing';
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail for synthetic events; dragging still works.
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging || event.pointerId !== activePointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (dx !== 0) rotX -= dx * 0.35;
    if (dy !== 0) rotY -= dy * 0.35;
    applyRotation();
    markInteraction();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    canvas.style.cursor = 'grab';
    markInteraction();
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    dolly += Math.sign(event.deltaY) * 0.03;
    applyDolly();
    markInteraction();
  };

  const reset = () => {
    rotX = initialRotX;
    rotY = initialRotY;
    dolly = initialDolly;
    applyRotation();
    applyDolly();
    markInteraction();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 4;
    switch (event.key) {
      case 'ArrowLeft':
        rotX -= step;
        break;
      case 'ArrowRight':
        rotX += step;
        break;
      case 'ArrowUp':
        rotY += step;
        break;
      case 'ArrowDown':
        rotY -= step;
        break;
      case '+':
      case '=':
        dolly -= 0.03;
        break;
      case '-':
      case '_':
        dolly += 0.03;
        break;
      case 'Home':
        reset();
        event.preventDefault();
        return;
      default:
        return;
    }
    event.preventDefault();
    applyRotation();
    applyDolly();
    markInteraction();
  };

  const onDoubleClick = () => {
    reset();
  };

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('dblclick', onDoubleClick);

  return {
    camera,
    setTargets(targets) {
      controller.setTargets(targets);
    },
    update(dtSeconds) {
      if (reduced || autoRotateDegPerSec === 0) return;
      if (dragging || performance.now() - lastInteraction < IDLE_DELAY_MS) return;
      rotX += autoRotateDegPerSec * dtSeconds;
      controller.rotX = rotX;
    },
    setReducedMotion(flag) {
      reduced = flag;
    },
    destroy() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.style.cursor = '';
    },
  };
}
