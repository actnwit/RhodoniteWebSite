import React, { useCallback, useEffect, useRef, useState } from 'react';
import { runExclusive, waitForScrollIdle } from './lib/scheduler';
import { getDpr, isWebGL2Available, isWebGpuAvailable, releaseWebGLContext } from './lib/webgl';
import type {
  CreateDemoSceneOptions,
  DemoId,
  DemoMessages,
  DemoSceneHandle,
  NodeGraphParameter,
} from './types';

interface DemoViewerProps {
  sceneId: DemoId;
  messages: DemoMessages;
  ariaLabel: string;
}

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'unsupported' | 'contextLost';

type SceneModule = {
  createScene: (options: CreateDemoSceneOptions) => Promise<DemoSceneHandle>;
};

/**
 * Dynamic imports keep Rhodonite out of the page bundle until a demo is
 * actually hydrated (Astro's client:visible) and initialized.
 */
const LOADERS: Record<DemoId, () => Promise<SceneModule>> = {
  'pbr-orbs': () => import('./scenes/pbrOrbs'),
  'animated-fox': () => import('./scenes/animatedFox'),
  'iridescent-dish': () => import('./scenes/iridescentDish'),
  'instanced-vrm': () => import('./scenes/instancedVrm'),
  'vrm-expression': () => import('./scenes/vrmExpression'),
  physics: () => import('./scenes/physics'),
  raymarching: () => import('./scenes/raymarching'),
  'node-graph': () => import('./scenes/nodeGraph'),
  'vrm-effekseer-laser': () => import('./scenes/vrmEffekseerLaser'),
  'fox-adventure': () => import('./scenes/foxAdventure'),
  'sponza-tour': () => import('./scenes/sponzaTour'),
};

const VRM_EXPRESSIONS: { name: string; labelKey: keyof DemoMessages }[] = [
  { name: 'neutral', labelKey: 'expressionNeutral' },
  { name: 'happy', labelKey: 'expressionHappy' },
  { name: 'angry', labelKey: 'expressionAngry' },
  { name: 'sad', labelKey: 'expressionSad' },
  { name: 'relaxed', labelKey: 'expressionRelaxed' },
  { name: 'surprised', labelKey: 'expressionSurprised' },
];

type NodeParams = Record<NodeGraphParameter, number>;

const DEFAULT_NODE_PARAMS: NodeParams = {
  metallic: 0.85,
  roughness: 0.18,
  bandFrequency: 18,
  hue: 190,
};

const NODE_CONTROLS: {
  name: NodeGraphParameter;
  labelKey: keyof DemoMessages;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}[] = [
  {
    name: 'metallic',
    labelKey: 'nodeMetallic',
    min: 0,
    max: 1,
    step: 0.01,
    format: value => `${Math.round(value * 100)}%`,
  },
  {
    name: 'roughness',
    labelKey: 'nodeRoughness',
    min: 0,
    max: 1,
    step: 0.01,
    format: value => `${Math.round(value * 100)}%`,
  },
  {
    name: 'bandFrequency',
    labelKey: 'nodeBands',
    min: 2,
    max: 40,
    step: 1,
    format: value => `${Math.round(value)}`,
  },
  {
    name: 'hue',
    labelKey: 'nodeHue',
    min: 0,
    max: 360,
    step: 1,
    format: value => `${Math.round(value)}°`,
  },
];

export const DemoViewer: React.FC<DemoViewerProps> = ({ sceneId, messages, ariaLabel }) => {
  const [status, setStatus] = useState<Status>('idle');
  const [dataSaver, setDataSaver] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [blend, setBlend] = useState(0.5);
  const [expression, setExpression] = useState('neutral');
  const [wind, setWind] = useState(0);
  const [nodeParams, setNodeParams] = useState<NodeParams>(DEFAULT_NODE_PARAMS);
  const [autoFire, setAutoFire] = useState(false);
  const [orbsCollected, setOrbsCollected] = useState(0);
  const [orbTotal, setOrbTotal] = useState(0);
  const [goalReached, setGoalReached] = useState(false);
  const [joystick, setJoystick] = useState({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<DemoSceneHandle | null>(null);
  const initializedRef = useRef(false);
  const visibleRef = useRef(false);
  const pageVisibleRef = useRef(true);
  const reducedMotionRef = useRef(false);
  const disposedRef = useRef(false);
  const statusRef = useRef<Status>('idle');
  const dataSaverRef = useRef(false);
  // Invalidates an in-flight init when the card leaves the viewport.
  const initTokenRef = useRef(0);
  const blendRef = useRef(0.5);
  const expressionRef = useRef('neutral');
  const windRef = useRef(0);
  const nodeParamsRef = useRef<NodeParams>(DEFAULT_NODE_PARAMS);
  const autoFireRef = useRef(false);
  const joystickPadRef = useRef<HTMLDivElement | null>(null);
  const joystickPointerRef = useRef<number | null>(null);
  const goalTimerRef = useRef<number | null>(null);

  const updateStatus = useCallback((next: Status) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const handleCollect = useCallback((collected: number, total: number) => {
    setOrbsCollected(collected);
    setOrbTotal(total);
  }, []);

  const clearGoalTimer = useCallback(() => {
    if (goalTimerRef.current != null) {
      window.clearTimeout(goalTimerRef.current);
      goalTimerRef.current = null;
    }
  }, []);

  const handleGoal = useCallback(() => {
    setGoalReached(true);
    clearGoalTimer();
    // The 3D gate keeps glowing after the banner disappears.
    goalTimerRef.current = window.setTimeout(() => {
      goalTimerRef.current = null;
      setGoalReached(false);
    }, 4500);
  }, [clearGoalTimer]);

  const hasBlend = sceneId === 'animated-fox';
  const hasReset = sceneId === 'physics';
  const hasTour = sceneId === 'sponza-tour';
  const hasExpression = sceneId === 'vrm-expression';
  const hasNodeGraph = sceneId === 'node-graph';
  const hasFire = sceneId === 'vrm-effekseer-laser';
  const hasFox = sceneId === 'fox-adventure';

  const ariaKeyShortcuts = hasTour
    ? undefined
    : hasFox
      ? 'W A S D Shift ArrowLeft ArrowRight ArrowUp ArrowDown + - Home'
      : 'ArrowLeft ArrowRight ArrowUp ArrowDown + - Home';

  const onContextLost = useCallback(
    (event: Event) => {
      event.preventDefault();
      handleRef.current?.stop();
      updateStatus('contextLost');
    },
    [updateStatus]
  );

  /**
   * Creates a fresh canvas for one scene. An engine owns its canvas: releasing
   * the context on destroy makes the element unusable, so it is never reused.
   */
  const createCanvas = useCallback((): HTMLCanvasElement | null => {
    const container = containerRef.current;
    if (!container) return null;

    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full touch-pan-y outline-none';
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', ariaLabel);
    canvas.setAttribute('aria-busy', 'true');
    if (ariaKeyShortcuts != null) canvas.setAttribute('aria-keyshortcuts', ariaKeyShortcuts);
    canvas.tabIndex = 0;
    canvas.addEventListener('webglcontextlost', onContextLost);

    container.prepend(canvas);
    canvasRef.current = canvas;
    return canvas;
  }, [ariaKeyShortcuts, ariaLabel, onContextLost]);

  const disposeCanvasElement = useCallback(
    (canvas: HTMLCanvasElement) => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      releaseWebGLContext(canvas);
      canvas.remove();
    },
    [onContextLost]
  );

  const disposeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas == null) return;
    canvasRef.current = null;
    disposeCanvasElement(canvas);
  }, [disposeCanvasElement]);

  const initScene = useCallback(async () => {
    if (initializedRef.current || statusRef.current === 'unsupported') return;

    const container = containerRef.current;
    if (!container) return;

    clearGoalTimer();
    setGoalReached(false);
    initializedRef.current = true;
    const token = ++initTokenRef.current;
    const isCurrent = () =>
      !disposedRef.current &&
      initTokenRef.current === token &&
      visibleRef.current &&
      pageVisibleRef.current &&
      !dataSaverRef.current;

    // Never build a scene during a flick. A fast scroll crosses many cards,
    // and starting their heavy loads would spike memory for scenes that are
    // already offscreen when the loads finish.
    await waitForScrollIdle();

    if (!isCurrent()) {
      if (initTokenRef.current === token) {
        initializedRef.current = false;
        if (!disposedRef.current) updateStatus('idle');
      }
      return;
    }

    updateStatus('loading');

    try {
      // Only one engine is constructed at a time across the whole page. Jobs
      // whose card scrolled away while queued are skipped by the predicate.
      const created = await runExclusive(async () => {
        if (!isCurrent()) return undefined;

        const module = await LOADERS[sceneId]();
        if (!isCurrent()) return undefined;

        const rect = container.getBoundingClientRect();
        const width = Math.max(1, rect.width);
        const height = Math.max(1, rect.height);
        const dpr = getDpr(width);
        const reducedMotion = reducedMotionRef.current;

        const canvas = createCanvas();
        if (canvas == null) return undefined;

        try {
          const handle = await module.createScene({
            canvas,
            width,
            height,
            dpr,
            reducedMotion,
            onFirstFrame: () => {
              if (isCurrent()) updateStatus('ready');
            },
            onCollect: handleCollect,
            onGoal: handleGoal,
          });
          return { handle, canvas };
        } catch (error) {
          // createScene destroyed the engine it may have built. The canvas is
          // unusable either way, so drop it before reporting the failure.
          if (canvasRef.current === canvas) canvasRef.current = null;
          disposeCanvasElement(canvas);
          throw error;
        }
      }, isCurrent);

      if (created == null) {
        if (initTokenRef.current === token) {
          initializedRef.current = false;
          if (!disposedRef.current) updateStatus('idle');
        }
        return;
      }

      if (!isCurrent()) {
        // The card left the viewport while the scene was being built. Release
        // the canvas that this scene actually owns; a newer scene may already
        // have installed its own canvas.
        try {
          created.handle.destroy();
        } finally {
          if (canvasRef.current === created.canvas) canvasRef.current = null;
          disposeCanvasElement(created.canvas);
        }
        if (initTokenRef.current === token) {
          initializedRef.current = false;
          if (!disposedRef.current) updateStatus('idle');
        }
        return;
      }

      handleRef.current = created.handle;
      created.handle.setBlendRatio?.(blendRef.current);
      created.handle.setExpression?.(expressionRef.current);
      created.handle.setWind?.(windRef.current);
      for (const control of NODE_CONTROLS) {
        created.handle.setNodeParameter?.(control.name, nodeParamsRef.current[control.name]);
      }
      created.handle.setAutoFire?.(autoFireRef.current);
      if (visibleRef.current && pageVisibleRef.current) created.handle.start();
    } catch (error) {
      console.error('[Rhodonite demo] failed to initialize', error);
      if (initTokenRef.current === token) {
        initializedRef.current = false;
        if (!disposedRef.current) {
          updateStatus(visibleRef.current && pageVisibleRef.current ? 'error' : 'idle');
        }
      }
    }
  }, [
    clearGoalTimer,
    createCanvas,
    disposeCanvasElement,
    handleCollect,
    handleGoal,
    sceneId,
    updateStatus,
  ]);

  const destroyScene = useCallback(() => {
    // Invalidate any init that is still waiting for the scroll to settle or
    // for its turn in the creation queue.
    initTokenRef.current += 1;
    initializedRef.current = false;

    const handle = handleRef.current;
    handleRef.current = null;
    try {
      handle?.destroy();
    } catch (error) {
      console.error('[Rhodonite demo] failed to destroy the scene', error);
    }

    // Drop the WebGL context, not just the engine. Rhodonite does not release
    // the render pipeline's render targets or the context itself, and iOS
    // Safari keeps that GPU memory until the context is lost. The element is
    // removed as well; the next scene receives a fresh canvas.
    disposeCanvas();

    if (statusRef.current !== 'unsupported') {
      updateStatus('idle');
    }
  }, [disposeCanvas, updateStatus]);

  // Owns the scene lifetime. Declared first so the cleanup runs last-in-first-out.
  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      initTokenRef.current += 1;
      if (goalTimerRef.current != null) {
        window.clearTimeout(goalTimerRef.current);
        goalTimerRef.current = null;
      }
      try {
        handleRef.current?.destroy();
      } finally {
        handleRef.current = null;
        initializedRef.current = false;
        disposeCanvas();
      }
    };
  }, [disposeCanvas]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      reducedMotionRef.current = media.matches;
      handleRef.current?.setReducedMotion(media.matches);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    const requiresWebGpu = sceneId === 'sponza-tour';
    const supported = requiresWebGpu ? isWebGpuAvailable() : isWebGL2Available();
    if (!supported) {
      updateStatus('unsupported');
      return;
    }

    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const slow =
      connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g';
    if (connection?.saveData || slow) {
      dataSaverRef.current = true;
      setDataSaver(true);
    }
  }, [sceneId, updateStatus]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;

        visibleRef.current = entry.isIntersecting;
        const handle = handleRef.current;

        if (entry.isIntersecting) {
          if (!initializedRef.current && !dataSaverRef.current) {
            void initScene();
          } else if (handle && pageVisibleRef.current) {
            handle.start();
          }
        } else {
          // Destroy the engine and its GPU resources while the demo is offscreen.
          // On iOS Safari this is required to stay below the page's memory limit.
          destroyScene();
        }
      },
      // No root margin: an offscreen card must not keep a second engine alive.
      // Astro's client:visible still hydrates the viewer 200 px ahead of time.
      { rootMargin: '0px', threshold: 0.05 }
    );

    observer.observe(container);
    return () => observer.disconnect();
  }, [attempt, initScene, destroyScene]);

  useEffect(() => {
    const onVisibilityChange = () => {
      pageVisibleRef.current = document.visibilityState === 'visible';
      if (pageVisibleRef.current) {
        if (visibleRef.current) {
          if (!initializedRef.current && !dataSaverRef.current) void initScene();
          else handleRef.current?.start();
        }
      } else {
        // Free the GPU resources when the tab is hidden as well.
        destroyScene();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [initScene, destroyScene]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const handle = handleRef.current;
        if (!handle) return;
        const rect = container.getBoundingClientRect();
        const width = Math.max(1, rect.width);
        const height = Math.max(1, rect.height);
        handle.resize(width, height, getDpr(width));
      }, 100);
    });

    observer.observe(container);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  // The canvas is created imperatively, so mirror the busy state as it changes.
  useEffect(() => {
    canvasRef.current?.setAttribute('aria-busy', status === 'loading' ? 'true' : 'false');
  }, [status]);

  const retry = useCallback(() => {
    destroyScene();
    setAttempt((value) => value + 1);
  }, [destroyScene]);

  const loadNow = useCallback(() => {
    dataSaverRef.current = false;
    setDataSaver(false);
    if (!initializedRef.current) void initScene();
  }, [initScene]);

  const reload = useCallback(() => {
    window.location.reload();
  }, []);

  const handleBlendChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.currentTarget.value) / 100;
    blendRef.current = value;
    setBlend(value);
    handleRef.current?.setBlendRatio?.(value);
  }, []);

  const handleExpressionSelect = useCallback((name: string) => {
    expressionRef.current = name;
    setExpression(name);
    handleRef.current?.setExpression?.(name);
  }, []);

  const handleWindChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.currentTarget.value) / 100;
    windRef.current = value;
    setWind(value);
    handleRef.current?.setWind?.(value);
  }, []);

  const handleNodeParamChange = useCallback((name: NodeGraphParameter, value: number) => {
    const next = { ...nodeParamsRef.current, [name]: value };
    nodeParamsRef.current = next;
    setNodeParams(next);
    handleRef.current?.setNodeParameter?.(name, value);
  }, []);

  const handleFire = useCallback(() => {
    handleRef.current?.fire?.();
  }, []);

  const handleAutoFireToggle = useCallback(() => {
    const next = !autoFireRef.current;
    autoFireRef.current = next;
    setAutoFire(next);
    handleRef.current?.setAutoFire?.(next);
  }, []);

  const updateJoystick = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const pad = joystickPadRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const maxDistance = rect.width * 0.32;
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    if (distance > maxDistance) {
      dx = (dx / distance) * maxDistance;
      dy = (dy / distance) * maxDistance;
    }
    setJoystick({ x: dx, y: dy });
    handleRef.current?.setMoveInput?.(dx / maxDistance, -dy / maxDistance);
  }, []);

  const handleJoystickPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (joystickPointerRef.current != null) return;
      joystickPointerRef.current = event.pointerId;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture can fail for synthetic events; movement still works.
      }
      event.preventDefault();
      updateJoystick(event);
    },
    [updateJoystick]
  );

  const handleJoystickPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (joystickPointerRef.current !== event.pointerId) return;
      event.preventDefault();
      updateJoystick(event);
    },
    [updateJoystick]
  );

  const handleJoystickPointerEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerRef.current !== event.pointerId) return;
    joystickPointerRef.current = null;
    setJoystick({ x: 0, y: 0 });
    handleRef.current?.setMoveInput?.(0, 0);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
  }, []);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 overflow-hidden bg-ink-950 bg-[radial-gradient(circle_at_50%_35%,rgba(233,97,143,0.10),transparent_60%)]"
      data-demo-state={status}
      data-demo-scene={sceneId}
    >
      {status === 'ready' && (
        <div className="pointer-events-none absolute left-3 top-3 flex">
          <span
            className={`rounded-md border border-line bg-ink-900/75 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted backdrop-blur ${
              hasFox ? 'hidden sm:inline-block' : ''
            }`}
          >
            {hasTour ? messages.hintTour : hasFox ? messages.hintFox : messages.hintOrbit}
          </span>
        </div>
      )}

      {status === 'ready' && hasFox && orbTotal > 0 && (
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1">
          <span className="rounded-md border border-line bg-ink-900/80 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted backdrop-blur">
            {messages.orbs} {orbsCollected}/{orbTotal}
          </span>
          {orbsCollected === orbTotal && (
            <span className="rounded-md border border-rhodo-400/50 bg-rhodo-500/20 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-rhodo-100 backdrop-blur">
              {messages.allOrbs}
            </span>
          )}
        </div>
      )}

      {status === 'ready' && hasFox && goalReached && (
        <div
          className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-4"
          role="status"
          aria-live="polite"
        >
          <div className="animate-rise rounded-full border border-emerald-300/60 bg-emerald-400/15 px-6 py-3 text-center shadow-[0_0_45px_rgba(52,211,153,0.4)] backdrop-blur">
            <p className="font-display text-xl font-semibold tracking-tight text-emerald-50 sm:text-2xl">
              <span aria-hidden="true" className="mr-2 text-emerald-200">
                ✦
              </span>
              {messages.goal}
              <span aria-hidden="true" className="ml-2 text-emerald-200">
                ✦
              </span>
            </p>
          </div>
        </div>
      )}

      {status === 'ready' && hasBlend && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-line bg-ink-900/80 p-3 backdrop-blur">
          <div className="flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            <span>{messages.blendFrom}</span>
            <span className="text-rhodo-300" aria-hidden="true">
              {Math.round(blend * 100)}%
            </span>
            <span>{messages.blendTo}</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(blend * 100)}
            onChange={handleBlendChange}
            aria-label={messages.blendLabel}
            className="mt-2 h-1.5 w-full cursor-pointer accent-rhodo-400"
          />
        </div>
      )}

      {status === 'ready' && hasReset && (
        <button
          type="button"
          onClick={retry}
          className="absolute bottom-3 right-3 min-h-10 rounded-lg border border-line bg-ink-900/80 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted backdrop-blur transition-colors hover:border-line-strong hover:text-fg"
        >
          {messages.reset}
        </button>
      )}

      {status === 'ready' && hasFox && (
        <div
          ref={joystickPadRef}
          role="group"
          aria-label={messages.move}
          onPointerDown={handleJoystickPointerDown}
          onPointerMove={handleJoystickPointerMove}
          onPointerUp={handleJoystickPointerEnd}
          onPointerCancel={handleJoystickPointerEnd}
          className="absolute bottom-3 left-3 z-10 h-20 w-20 touch-none select-none rounded-full border border-line-strong bg-ink-900/55 backdrop-blur sm:h-24 sm:w-24"
        >
          <span className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 rounded-full border border-line-strong bg-ink-800/90 shadow-lg shadow-black/40" style={{ transform: `translate(calc(-50% + ${joystick.x}px), calc(-50% + ${joystick.y}px))` }} />
        </div>
      )}

      {status === 'ready' && hasFire && (
        <div className="absolute bottom-3 right-3 flex gap-2" role="group" aria-label={messages.fire}>
          <button
            type="button"
            onClick={handleFire}
            className="min-h-10 rounded-lg border border-line bg-ink-900/80 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted backdrop-blur transition-colors hover:border-line-strong hover:text-fg"
          >
            {messages.fire}
          </button>
          <button
            type="button"
            onClick={handleAutoFireToggle}
            aria-pressed={autoFire}
            className={`min-h-10 rounded-lg border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] backdrop-blur transition-colors ${
              autoFire
                ? 'border-rhodo-400/60 bg-rhodo-500/20 text-rhodo-100'
                : 'border-line bg-ink-900/80 text-muted hover:border-line-strong hover:text-fg'
            }`}
          >
            {messages.autoFire}
          </button>
        </div>
      )}

      {status === 'ready' && hasExpression && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-line bg-ink-900/85 p-3 backdrop-blur">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={messages.expressionLabel}
          >
            <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
              {messages.expressionLabel}
            </span>
            {VRM_EXPRESSIONS.map(option => {
              const active = expression === option.name;
              return (
                <button
                  key={option.name}
                  type="button"
                  onClick={() => handleExpressionSelect(option.name)}
                  aria-pressed={active}
                  className={`min-h-8 rounded-md border px-2.5 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-rhodo-400/60 bg-rhodo-500/20 text-rhodo-100'
                      : 'border-line bg-ink-950/40 text-muted hover:border-line-strong hover:text-fg'
                  }`}
                >
                  {messages[option.labelKey]}
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-3">
            <span className="w-10 shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              {messages.wind}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(wind * 100)}
              onChange={handleWindChange}
              aria-label={messages.wind}
              className="h-1.5 flex-1 cursor-pointer accent-rhodo-400"
            />
            <span className="w-8 text-right font-mono text-[10px] text-rhodo-300">
              {Math.round(wind * 100)}%
            </span>
          </div>
        </div>
      )}

      {status === 'ready' && hasNodeGraph && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-line bg-ink-900/85 p-3 backdrop-blur">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {NODE_CONTROLS.map(control => (
              <label key={control.name} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                  <span>{messages[control.labelKey]}</span>
                  <span className="text-rhodo-300">
                    {control.format(nodeParams[control.name])}
                  </span>
                </span>
                <input
                  type="range"
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={nodeParams[control.name]}
                  onChange={event =>
                    handleNodeParamChange(control.name, Number(event.currentTarget.value))
                  }
                  className="h-1.5 w-full cursor-pointer accent-rhodo-400"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {status === 'idle' && dataSaver && (
        <div className="absolute inset-0 grid place-items-center bg-ink-950/80 p-6 text-center">
          <div>
            <p className="max-w-xs text-sm leading-relaxed text-muted">{messages.dataSaver}</p>
            <button
              type="button"
              onClick={loadNow}
              className="mt-4 rounded-lg border border-rhodo-500/40 bg-rhodo-500/10 px-4 py-2 text-sm font-medium text-rhodo-200 transition-colors hover:bg-rhodo-500/20"
            >
              {messages.load}
            </button>
          </div>
        </div>
      )}

      {status === 'loading' && (
        <div
          className="absolute inset-0 grid place-items-center bg-ink-950/70"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-3 rounded-lg border border-line bg-ink-900/80 px-4 py-3 text-sm text-muted backdrop-blur">
            <span
              className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-rhodo-400"
              aria-hidden="true"
            />
            {messages.loading}
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 grid place-items-center bg-ink-950/85 p-6 text-center" role="alert">
          <div>
            <p className="max-w-xs text-sm leading-relaxed text-muted">{messages.error}</p>
            <button
              type="button"
              onClick={retry}
              className="mt-4 rounded-lg border border-rhodo-500/40 bg-rhodo-500/10 px-4 py-2 text-sm font-medium text-rhodo-200 transition-colors hover:bg-rhodo-500/20"
            >
              {messages.retry}
            </button>
          </div>
        </div>
      )}

      {status === 'unsupported' && (
        <div className="absolute inset-0 grid place-items-center bg-ink-950/85 p-6 text-center" role="alert">
          <p className="max-w-xs text-sm leading-relaxed text-muted">
            {hasTour ? messages.unsupportedWebGpu : messages.unsupported}
          </p>
        </div>
      )}

      {status === 'contextLost' && (
        <div className="absolute inset-0 grid place-items-center bg-ink-950/85 p-6 text-center" role="alert">
          <div>
            <p className="max-w-xs text-sm leading-relaxed text-muted">{messages.contextLost}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-4 rounded-lg border border-rhodo-500/40 bg-rhodo-500/10 px-4 py-2 text-sm font-medium text-rhodo-200 transition-colors hover:bg-rhodo-500/20"
            >
              {messages.reload}
            </button>
          </div>
        </div>
      )}

      <p className="sr-only">
        {hasTour ? messages.hintTour : hasFox ? messages.hintFox : messages.hintKeyboard}
      </p>
    </div>
  );
};
