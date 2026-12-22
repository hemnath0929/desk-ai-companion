import React, { useEffect, useRef, useState } from 'react';
import { BatteryCharging, BatteryLow, BatteryMedium, BatteryFull, Camera } from 'lucide-react';
import { CLICK_EMOTES } from '../shared/constants';
import type { AppSettings, BubbleMessage, MoodSnapshot } from '../shared/types';
import { AxolotlScene } from './AxolotlScene';
import { SoundFX } from './SoundFX';

type DragMode = 'none' | 'rotate' | 'move';

export const CompanionView: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<AxolotlScene | null>(null);
  const sfxRef = useRef<SoundFX | null>(null);
  const settingsRef = useRef<AppSettings | null>(null);
  const ignoringMouseRef = useRef<boolean>(true);
  const syncingRef = useRef<boolean>(false);
  const syncStartedAtRef = useRef<number>(0);
  const recoveryTimerRef = useRef<number | null>(null);
  const emoteIndexRef = useRef<number>(0);
  const lastLeftDownRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });
  const boundsRef = useRef<{ x: number; y: number; width: number; height: number }>({
    x: 0,
    y: 0,
    width: 270,
    height: 240,
  });
  const dragRef = useRef<{
    active: boolean;
    mode: DragMode;
    moved: boolean;
    startScreenX: number;
    startScreenY: number;
    startWinX: number;
    startWinY: number;
    startAngle: number;
    currentAngle: number;
  }>({
    active: false,
    mode: 'none',
    moved: false,
    startScreenX: 0,
    startScreenY: 0,
    startWinX: 0,
    startWinY: 0,
    startAngle: 45,
    currentAngle: 45,
  });

  const [hovered, setHovered] = useState(false);
  const [dragModeUI, setDragModeUI] = useState<DragMode>('none');
  const [mood, setMood] = useState<MoodSnapshot | null>(null);
  const [bubble, setBubble] = useState<BubbleMessage | null>(null);
  const [capturing, setCapturing] = useState(false);
  const bubbleTimerRef = useRef<number | null>(null);

  const applyIgnoreMouse = (shouldIgnore: boolean, force = false) => {
    if (force || shouldIgnore !== ignoringMouseRef.current) {
      ignoringMouseRef.current = shouldIgnore;
      window.companionAPI.setIgnoreMouseEvents(shouldIgnore);
    }
  };

  const syncFromCursor = async (forceIpc = false) => {
    const now = Date.now();
    // Prevent overlapping IPC calls from piling up during sleep/suspend
    if (syncingRef.current && now - syncStartedAtRef.current < 1500) return;
    syncingRef.current = true;
    syncStartedAtRef.current = now;
    const api = window.companionAPI;
    try {
      const { x, y, bounds } = await api.getCursorPosition();
      boundsRef.current = bounds;

      if (dragRef.current.active) return;

      const localX = x - bounds.x;
      const localY = y - bounds.y;
      const insideWin =
        localX >= 0 && localY >= 0 && localX <= bounds.width && localY <= bounds.height;
      const hit = insideWin ? (sceneRef.current?.hitTest(localX, localY) ?? false) : false;

      setHovered(hit);
      applyIgnoreMouse(!hit, forceIpc);

      const s = settingsRef.current;
      if (!s) return;
      if (s.mouseMode === 'stationary') {
        sceneRef.current?.setLookTarget(0, 0);
        return;
      }

      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + bounds.height / 2;
      const dx = x - cx;
      const dy = y - cy;
      // Full-screen tracking: smoothly reaches full turn across laptop display
      const nx = Math.max(-1, Math.min(1, dx / 360));
      const ny = Math.max(-1, Math.min(1, dy / 280));
      sceneRef.current?.setLookTarget(nx, ny);

      if (s.mouseMode === 'follow' && !hit) {
        const dist = Math.hypot(dx, dy);
        if (dist > 150) {
          const step = Math.min(10, (dist - 140) * 0.06);
          api.moveCompanionBy((dx / dist) * step, (dy / dist) * step);
        }
      }
    } catch {
      // Ignore transient IPC race during shutdown
    } finally {
      syncingRef.current = false;
    }
  };

  const playNextEmote = () => {
    const emote = CLICK_EMOTES[emoteIndexRef.current % CLICK_EMOTES.length];
    emoteIndexRef.current = (emoteIndexRef.current + 1) % CLICK_EMOTES.length;
    sfxRef.current?.playHappy();
    void window.companionAPI.triggerTempState(emote, 1450, `Emote: ${emote}`);
  };

  const finishInteraction = (allowTapAction: boolean) => {
    if (!dragRef.current.active) return;
    const { mode, moved, currentAngle } = dragRef.current;
    dragRef.current.active = false;
    dragRef.current.mode = 'none';
    dragRef.current.moved = false;
    setDragModeUI('none');

    if (moved) {
      if (mode === 'move') {
        void window.companionAPI.finishCompanionDrag().then(() => {
          void syncFromCursor(true);
        });
      } else if (mode === 'rotate') {
        let normalized = Math.round(currentAngle);
        while (normalized > 180) normalized -= 360;
        while (normalized < -180) normalized += 360;
        void window.companionAPI.updateSettings({ rotationAngle: normalized });
        void syncFromCursor(true);
      }
    } else if (allowTapAction) {
      if (mode === 'move') {
        // 1 left-click tap -> play next cute emote animation!
        playNextEmote();
      }
      // Double-click release without dragging does nothing extra (only drag rotates)
    }
  };

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');
    const api = window.companionAPI;
    const sfx = new SoundFX();
    sfxRef.current = sfx;

    if (!mountRef.current) return;
    const scene = new AxolotlScene(mountRef.current, undefined, () => {
      // If WebGL context does not restore quickly after laptop sleep, ask main process to rebuild window
      if (recoveryTimerRef.current) window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = window.setTimeout(() => {
        if (sceneRef.current?.isContextLost()) {
          api.requestRecovery('webgl-context-lost');
        }
      }, 1500);
    });
    sceneRef.current = scene;

    // Expose tiny health check hook so main process can detect lost WebGL / stalled rAF after resume
    (window as unknown as { __companionHealth?: () => { contextLost: boolean; ok: boolean } }).__companionHealth = () => ({
      contextLost: scene.isContextLost(),
      ok: scene.ensureAlive(),
    });

    const applySettings = (s: AppSettings) => {
      settingsRef.current = s;
      void scene.setSkin(s.skin);
      scene.setSpeed(s.animationSpeed);
      if (!dragRef.current.active || dragRef.current.mode !== 'rotate') {
        scene.setRotationAngle(s.rotationAngle ?? 45);
      }
      scene.setParticlesEnabled(s.particlesEnabled);
      sfx.setEnabled(s.soundEnabled);
    };

    void api.getSettings().then(applySettings);
    void api.getMoodSnapshot().then((m) => {
      setMood(m);
      scene.setState(m.activeState);
    });

    const unsubSettings = api.onSettingsChanged(applySettings);
    const unsubMood = api.onMoodChanged((m) => {
      setMood(m);
      scene.setState(m.activeState);
    });
    const unsubBubble = api.onBubble((b) => {
      setBubble(b);
      if (b.tone === 'warn' || b.tone === 'critical') sfx.playWarn();
      else if (b.tone === 'happy') sfx.playHappy();
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = window.setTimeout(() => setBubble(null), b.durationMs || 5500);
    });
    const unsubCapture = api.onCaptureIndicator((active) => setCapturing(active));
    const unsubReset = api.onResetInteraction(() => {
      dragRef.current.active = false;
      dragRef.current.mode = 'none';
      dragRef.current.moved = false;
      syncingRef.current = false;
      setDragModeUI('none');
      if (sceneRef.current && !sceneRef.current.ensureAlive()) {
        api.requestRecovery('reset-context-lost');
        return;
      }
      void syncFromCursor(true);
    });

    const cursorTimer = window.setInterval(() => {
      void syncFromCursor(false);
    }, 50);

    const onWindowMouseMove = (e: MouseEvent) => {
      if (!dragRef.current.active) return;
      const dx = e.screenX - dragRef.current.startScreenX;
      const dy = e.screenY - dragRef.current.startScreenY;
      if (!dragRef.current.moved && Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
        setDragModeUI(dragRef.current.mode);
      }
      if (!dragRef.current.moved) return;

      if (dragRef.current.mode === 'rotate') {
        // Drag right rotates right/clockwise smoothly (1.1 deg per px)
        const nextAngle = dragRef.current.startAngle + dx * 1.1;
        dragRef.current.currentAngle = nextAngle;
        sceneRef.current?.setRotationAngle(nextAngle);
      } else if (dragRef.current.mode === 'move') {
        window.companionAPI.setCompanionPosition(
          dragRef.current.startWinX + dx,
          dragRef.current.startWinY + dy,
        );
      }
    };

    const onWindowMouseUp = () => {
      finishInteraction(true);
    };

    const onWindowBlur = () => {
      if (dragRef.current.active) {
        finishInteraction(false);
      }
      void syncFromCursor(true);
    };

    const onResize = () => scene.resize();

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('resize', onResize);

    void syncFromCursor(true);

    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', onResize);
      window.clearInterval(cursorTimer);
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
      if (recoveryTimerRef.current) window.clearTimeout(recoveryTimerRef.current);
      delete (window as unknown as { __companionHealth?: unknown }).__companionHealth;
      unsubSettings();
      unsubMood();
      unsubBubble();
      unsubCapture();
      unsubReset();
      scene.dispose();
      sfx.dispose();
    };
  }, []);

  const handleMouseMove = (e: React.MouseEvent) => {
    if (dragRef.current.active) return;
    const hit = sceneRef.current?.hitTest(e.clientX, e.clientY) ?? false;
    setHovered(hit);
    applyIgnoreMouse(!hit);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const hit = sceneRef.current?.hitTest(e.clientX, e.clientY) ?? false;
    if (!hit) return;

    // Right click -> open / toggle menu box immediately
    if (e.button === 2) {
      sfxRef.current?.playClick();
      window.companionAPI.openMenu();
      return;
    }

    if (e.button !== 0) return;

    // Left click rules:
    //  - 1 click (tap)            -> cycle 5 cute emotes
    //  - 1 click + drag           -> move pet window
    //  - double-click & hold+drag -> rotate 3D pet smoothly
    const now = Date.now();
    const prev = lastLeftDownRef.current;
    const isDoubleClickHold =
      now - prev.time < 380 && Math.hypot(e.screenX - prev.x, e.screenY - prev.y) < 12;

    if (isDoubleClickHold) {
      lastLeftDownRef.current = { time: 0, x: 0, y: 0 };
    } else {
      lastLeftDownRef.current = { time: now, x: e.screenX, y: e.screenY };
    }

    const mode: DragMode = isDoubleClickHold ? 'rotate' : 'move';
    const curAngle = sceneRef.current?.getRotationAngle() ?? settingsRef.current?.rotationAngle ?? 45;
    applyIgnoreMouse(false, true);
    dragRef.current = {
      active: true,
      mode,
      moved: false,
      startScreenX: e.screenX,
      startScreenY: e.screenY,
      startWinX: boundsRef.current.x,
      startWinY: boundsRef.current.y,
      startAngle: curAngle,
      currentAngle: curAngle,
    };
    if (mode === 'rotate') {
      setDragModeUI('rotate');
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  const BatteryIcon = mood?.isCharging
    ? BatteryCharging
    : (mood?.batteryPercent ?? 100) >= 80
      ? BatteryFull
      : (mood?.batteryPercent ?? 100) >= 35
        ? BatteryMedium
        : BatteryLow;

  const cursorStyle =
    dragModeUI === 'move'
      ? 'grabbing'
      : dragModeUI === 'rotate'
        ? 'ew-resize'
        : hovered
          ? 'pointer'
          : 'default';

  return (
    <div
      className="companion-root"
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onContextMenu={handleContextMenu}
      style={{ cursor: cursorStyle }}
    >
      {/* Floating Speech / Alert Bubble */}
      {bubble && (
        <div
          className={`companion-bubble tone-${bubble.tone}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => {
            setBubble(null);
            window.companionAPI.openPanel('chat');
          }}
        >
          {bubble.text}
        </div>
      )}

      {/* Visible Capture Indicator */}
      {capturing && (
        <div className="capture-pill">
          <Camera size={11} />
          <span>Capturing</span>
        </div>
      )}

      {/* Real-time 3D Axolotl Canvas */}
      <div ref={mountRef} className="companion-canvas" />

      {/* Subtle hover status pill */}
      {hovered && mood && !bubble && (
        <div className="companion-hover-pill">
          <BatteryIcon size={11} />
          <span>{mood.hasBattery ? `${mood.batteryPercent}%` : 'AC'}</span>
          <span className="pill-dot">•</span>
          <span>{mood.activeState.replace('EMOTE_', '').replace('_', ' ')}</span>
        </div>
      )}
    </div>
  );
};
