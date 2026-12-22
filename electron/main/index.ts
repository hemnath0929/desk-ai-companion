import { app, globalShortcut, ipcMain, Notification, powerMonitor, screen } from 'electron';
import type {
  AIProviderId,
  AnimationState,
  AppSettings,
  BubbleMessage,
  CaptureResult,
  MemoryCategory,
  PanelTab,
  RegionRect,
} from '../../src/shared/types';
import { CompanionDatabase } from './database';
import { CredentialStore } from './credentials';
import { BatteryMoodEngine } from './batteryMood';
import { SystemMonitor } from './systemMonitor';
import { AIService } from './aiService';
import { buildSystemPrompt, pickProactiveMessage } from './personality';
import {
  captureFullScreen,
  captureRegionFromSnapshot,
  prepareFrozenScreenPreview,
  takeQuickScreenshotToDiskAndClipboard,
} from './screenCapture';
import { CompanionTray } from './tray';
import { WindowManager } from './windows';

// Keep a single instance running
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let db: CompanionDatabase;
let credentials: CredentialStore;
let moodEngine: BatteryMoodEngine;
let monitor: SystemMonitor;
let ai: AIService;
let windows: WindowManager;
let tray: CompanionTray;
let proactiveTimer: NodeJS.Timeout | null = null;
let frozenCapture: { dataUrl: string; display: Electron.Display } | null = null;
let pendingRegionResult: CaptureResult | null = null;
let emergencyHidden = false;
let recovering = false;
let recoveryTimers: NodeJS.Timeout[] = [];

function clearRecoveryTimers(): void {
  for (const t of recoveryTimers) clearTimeout(t);
  recoveryTimers = [];
}

async function recoverAfterSleep(forceRecreate = false, reason = 'resume'): Promise<void> {
  if (recovering) return;
  recovering = true;
  try {
    const s = db.getSettings();
    registerShortcuts();

    if (emergencyHidden) {
      return;
    }

    const healthy = forceRecreate ? false : await windows.checkCompanionHealth(1600);
    if (!healthy) {
      db.recordError('power', `Recreating companion windows after ${reason}`, 'info');
      windows.recreateCompanionWindow(s);
      windows.recreateMenuWindow();
      setTimeout(() => {
        if (!emergencyHidden) {
          windows.broadcast('mood:changed', moodEngine.getSnapshot());
          windows.broadcast('settings:changed', db.getSettings());
          const latest = monitor.getLatest();
          if (latest) windows.broadcast('system:status', latest);
        }
      }, 600);
    } else {
      windows.reassertCompanionOnDisplays(s);
      if (windows.menuWin && !windows.menuWin.isDestroyed() && windows.menuWin.webContents.isCrashed()) {
        windows.recreateMenuWindow();
      }
      windows.broadcast('mood:changed', moodEngine.getSnapshot());
      const latest = monitor.getLatest();
      if (latest) windows.broadcast('system:status', latest);
    }
  } catch (err) {
    db.recordError('power', `Recovery error (${reason}): ${String(err)}`);
  } finally {
    recovering = false;
  }
}

function scheduleSleepRecovery(reason: string): void {
  clearRecoveryTimers();
  // First quick recovery + secondary check because Windows 11 Modern Standby often resets GPU 1-2s post-wake
  recoveryTimers.push(
    setTimeout(() => void recoverAfterSleep(false, reason), 900),
    setTimeout(() => void recoverAfterSleep(false, `${reason}-verify`), 3200),
  );
}

function emitBubble(text: string, tone: BubbleMessage['tone'] = 'info', durationMs = 5500): void {
  const bubble: BubbleMessage = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    tone,
    durationMs,
  };
  windows.broadcast('companion:bubble', bubble);
}

function sendDesktopNotification(title: string, body: string): void {
  const settings = db.getSettings();
  if (!settings.notificationsEnabled || !Notification.isSupported()) return;
  try {
    new Notification({ title, body, silent: !settings.soundEnabled }).show();
  } catch {
    // ignore OS notification denial
  }
}

function applyAutoLaunch(enabled: boolean): void {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch {
    // ignore on dev environments
  }
}

function registerShortcuts(): void {
  globalShortcut.unregisterAll();
  const s = db.getSettings();

  const safeRegister = (accel: string, fn: () => void, label: string) => {
    if (!accel?.trim()) return;
    try {
      const ok = globalShortcut.register(accel, fn);
      if (!ok) {
        db.recordError('shortcuts', `Could not register ${label} shortcut (${accel}) — already in use.`, 'warn');
      }
    } catch (err) {
      db.recordError('shortcuts', `Invalid ${label} shortcut "${accel}": ${String(err)}`, 'warn');
    }
  };

  safeRegister(s.emergencyHideShortcut, () => toggleEmergencyHide(), 'Emergency Hide');
  safeRegister(s.quickChatShortcut, () => {
    if (emergencyHidden) toggleEmergencyHide();
    windows.openPanel('chat');
  }, 'Quick Chat');
  safeRegister(s.regionCaptureShortcut, () => {
    void startRegionCaptureFlow();
  }, 'Region Capture');
}

function toggleEmergencyHide(): void {
  emergencyHidden = !emergencyHidden;
  if (emergencyHidden) {
    windows.closeMenu();
    windows.closePanel();
    windows.closeCaptureOverlay();
    windows.companionWin?.hide();
    const s = db.getSettings();
    try {
      if (Notification.isSupported()) {
        new Notification({
          title: `${s.companionName} is Hidden`,
          body: 'Press Ctrl+Shift+H, click the Axolotl icon in the System Tray (^), or reopen the app to bring it back.',
          silent: true,
        }).show();
      }
    } catch {
      // ignore
    }
  } else {
    const s = db.getSettings();
    if (!s.companionVisible) {
      db.updateSettings({ companionVisible: true });
      windows.broadcast('settings:changed', db.getSettings());
    }
    windows.companionWin?.showInactive();
    if (s.alwaysOnDisplay) {
      windows.companionWin?.setAlwaysOnTop(true, 'screen-saver');
    }
    windows.companionWin?.webContents.send('companion:resetInteraction');
    tray?.rebuild();
  }
}

function scheduleProactiveTimer(): void {
  if (proactiveTimer) {
    clearInterval(proactiveTimer);
    proactiveTimer = null;
  }
  const s = db.getSettings();
  if (!s.proactiveEnabled) return;
  const intervalMs = Math.max(5, s.proactiveIntervalMinutes || 25) * 60 * 1000;
  proactiveTimer = setInterval(() => {
    const current = db.getSettings();
    if (!current.proactiveEnabled || current.focusMode || !current.companionVisible || emergencyHidden) {
      return;
    }
    const snap = moodEngine.getSnapshot();
    const status = monitor.getLatest();
    const msg = pickProactiveMessage(snap, status, current.languageMode);
    moodEngine.triggerTemporary('CURIOUS', 4500, 'Proactive check-in');
    emitBubble(msg, 'happy', 6500);
  }, intervalMs);
}

async function startRegionCaptureFlow(): Promise<void> {
  windows.closeMenu();
  windows.broadcast('capture:indicator', true);
  try {
    frozenCapture = await prepareFrozenScreenPreview(() => windows.hideAllForCapture());
    windows.openCaptureOverlay(frozenCapture.display);
  } catch (err) {
    windows.restoreAfterCapture();
    windows.broadcast('capture:indicator', false);
    frozenCapture = null;
    db.recordError('capture', String(err));
    emitBubble('Could not start screen capture.', 'warn', 4500);
  }
}

function registerIpc(): void {
  // ---- Settings ----
  ipcMain.handle('settings:get', () => db.getSettings());
  ipcMain.handle('settings:update', (_evt, patch: Partial<AppSettings>) => {
    const prev = db.getSettings();
    const next = db.updateSettings(patch);
    windows.applyCompanionSettings(next);
    if (patch.autoLaunch !== undefined && patch.autoLaunch !== prev.autoLaunch) {
      applyAutoLaunch(next.autoLaunch);
    }
    if (
      patch.proactiveEnabled !== undefined ||
      patch.proactiveIntervalMinutes !== undefined
    ) {
      scheduleProactiveTimer();
    }
    if (
      patch.emergencyHideShortcut !== undefined ||
      patch.quickChatShortcut !== undefined ||
      patch.regionCaptureShortcut !== undefined
    ) {
      registerShortcuts();
    }
    tray?.rebuild();
    windows.broadcast('settings:changed', next);
    return next;
  });

  ipcMain.handle('settings:resetPosition', () => {
    const s = db.getSettings();
    const { width, height } = windows.getCompanionDimensions(s.characterSize);
    const pos = windows.getDefaultCompanionPos(width, height);
    if (windows.companionWin && !windows.companionWin.isDestroyed()) {
      windows.companionWin.setBounds({ x: pos.x, y: pos.y, width, height });
    }
    const next = db.updateSettings({ companionX: pos.x, companionY: pos.y, companionVisible: true });
    windows.applyCompanionSettings(next);
    windows.broadcast('settings:changed', next);
    return next;
  });

  // ---- Credentials (encrypted via Windows DPAPI, NEVER returns plaintext key) ----
  ipcMain.handle('credentials:status', (_evt, provider?: AIProviderId) => {
    return provider ? [credentials.getStatus(provider)] : credentials.getAllStatuses();
  });
  ipcMain.handle('credentials:save', (_evt, provider: AIProviderId, apiKey: string) => {
    const status = credentials.saveKey(provider, apiKey);
    db.recordError('credentials', `Updated API key for ${provider} (encrypted: ${status.encryptionAvailable})`, 'info');
    return status;
  });
  ipcMain.handle('credentials:delete', (_evt, provider: AIProviderId) => {
    const status = credentials.deleteKey(provider);
    db.recordError('credentials', `Removed API key for ${provider}`, 'info');
    return status;
  });

  // ---- AI & Models ----
  ipcMain.handle('ai:fetchModels', async (_evt, provider: AIProviderId, customBaseUrl?: string) => {
    return await ai.fetchModels(provider, customBaseUrl);
  });
  ipcMain.handle('ai:testConnection', async (_evt, provider: AIProviderId, model?: string) => {
    const settings = { ...db.getSettings(), provider };
    return await ai.testConnection(settings, model);
  });
  ipcMain.handle('ai:abort', (_evt, requestId: string) => {
    ai.abort(requestId);
    moodEngine.clearTemporaryIf(['THINKING', 'TALKING']);
  });

  ipcMain.handle(
    'ai:sendChat',
    async (
      _evt,
      payload: {
        requestId: string;
        conversationId: number;
        text: string;
        imageDataUrl?: string;
        isScreenAnalysis?: boolean;
      },
    ) => {
      const settings = db.getSettings();
      const model =
        payload.isScreenAnalysis && settings.useSeparateVisionModel && settings.visionModel
          ? settings.visionModel
          : settings.chatModel;

      const userStoredText = payload.isScreenAnalysis
        ? `[Screen Analysis] ${payload.text || 'Analyze this screenshot.'}`
        : payload.text;

      // Save user prompt text ONLY (never automatically save screenshots to DB/disk!)
      db.addMessage({
        conversationId: payload.conversationId,
        role: 'user',
        content: userStoredText,
        hasImage: Boolean(payload.imageDataUrl),
      });
      db.renameConversationIfDefault(payload.conversationId, payload.text || 'Screen Analysis');

      const history = db.getMessages(payload.conversationId).slice(0, -1);
      const relevantMemories = db.getRelevantMemories(payload.text || 'screen analysis');
      const systemPrompt = buildSystemPrompt({
        settings,
        mood: moodEngine.getSnapshot(),
        status: monitor.getLatest(),
        memories: relevantMemories,
        isScreenAnalysis: payload.isScreenAnalysis,
      });

      moodEngine.triggerTemporary('THINKING', 60000, 'Thinking...');
      let startedTalking = false;

      try {
        const result = await ai.streamChat({
          requestId: payload.requestId,
          settings,
          model,
          systemPrompt,
          history,
          userText: payload.text,
          imageDataUrl: payload.imageDataUrl,
          onDelta: (chunk) => {
            if (!startedTalking) {
              startedTalking = true;
              moodEngine.triggerTemporary('TALKING', 60000, 'Replying...');
            }
            windows.broadcast('ai:stream', {
              requestId: payload.requestId,
              conversationId: payload.conversationId,
              type: 'delta',
              text: chunk,
            });
          },
        });

        const saved = db.addMessage({
          conversationId: payload.conversationId,
          role: 'assistant',
          content: result.fullText,
          hasImage: false,
          provider: settings.provider,
          model,
        });

        db.recordUsage({
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          model,
        });

        moodEngine.triggerTemporary('HAPPY', 2600, 'Done replying!');
        windows.broadcast('ai:stream', {
          requestId: payload.requestId,
          conversationId: payload.conversationId,
          type: 'done',
          fullText: result.fullText,
          message: saved,
          usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens },
        });
        return { ok: true, message: saved };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes('abort')) {
          db.recordError('ai', msg);
        }
        moodEngine.clearTemporaryIf(['THINKING', 'TALKING']);
        windows.broadcast('ai:stream', {
          requestId: payload.requestId,
          conversationId: payload.conversationId,
          type: 'error',
          error: msg,
        });
        return { ok: false, error: msg };
      }
    },
  );

  // ---- Conversations ----
  ipcMain.handle('conversations:list', () => db.listConversations());
  ipcMain.handle('conversations:create', (_evt, title?: string) => db.createConversation(title));
  ipcMain.handle('conversations:delete', (_evt, id: number) => db.deleteConversation(id));
  ipcMain.handle('conversations:clear', (_evt, id: number) => db.clearConversation(id));
  ipcMain.handle('conversations:messages', (_evt, id: number) => db.getMessages(id));

  // ---- Memories ----
  ipcMain.handle('memory:list', (_evt, query?: string, category?: MemoryCategory | 'all') =>
    db.listMemories(query, category),
  );
  ipcMain.handle(
    'memory:save',
    (
      _evt,
      item: { id?: number; category: MemoryCategory; title: string; content: string; importance: number },
    ) => db.saveMemory(item),
  );
  ipcMain.handle('memory:delete', (_evt, id: number) => db.deleteMemory(id));
  ipcMain.handle('memory:clearAll', () => db.clearAllMemories());

  // ---- System, Mood, Usage & Logs ----
  ipcMain.handle('system:status', () => monitor.getLatest());
  ipcMain.handle('mood:get', () => moodEngine.getSnapshot());
  ipcMain.handle(
    'mood:trigger',
    (_evt, state: AnimationState | null, durationMs?: number, reason?: string) => {
      return moodEngine.triggerTemporary(state, durationMs ?? 0, reason);
    },
  );
  ipcMain.handle('usage:stats', () => db.getUsageStats());
  ipcMain.handle('logs:get', () => db.getErrorLogs());
  ipcMain.handle('logs:clear', () => db.clearErrorLogs());

  // ---- Companion Window Controls ----
  ipcMain.on('companion:setIgnoreMouse', (_evt, ignore: boolean) => {
    if (windows.companionWin && !windows.companionWin.isDestroyed()) {
      if (ignore) {
        windows.companionWin.setIgnoreMouseEvents(true, { forward: true });
      } else {
        windows.companionWin.setIgnoreMouseEvents(false);
      }
    }
  });

  ipcMain.on('companion:moveBy', (_evt, dx: number, dy: number) => {
    const win = windows.companionWin;
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    const clamped = windows.clampToDisplays(Math.round(b.x + dx), Math.round(b.y + dy), b.width, b.height);
    win.setBounds({ x: clamped.x, y: clamped.y, width: b.width, height: b.height });
  });

  ipcMain.on('companion:setPos', (_evt, x: number, y: number) => {
    const win = windows.companionWin;
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    const clamped = windows.clampToDisplays(Math.round(x), Math.round(y), b.width, b.height);
    win.setBounds({ x: clamped.x, y: clamped.y, width: b.width, height: b.height });
  });

  ipcMain.on('companion:requestRecovery', (_evt, reason?: string) => {
    void recoverAfterSleep(true, reason || 'renderer-request');
  });

  ipcMain.handle('companion:finishDrag', () => {
    const win = windows.companionWin;
    if (!win || win.isDestroyed()) return { x: 0, y: 0 };
    const b = win.getBounds();
    db.updateSettings({ companionX: b.x, companionY: b.y });
    return { x: b.x, y: b.y };
  });

  ipcMain.handle('companion:cursorPos', () => {
    const cursor = screen.getCursorScreenPoint();
    const bounds =
      windows.companionWin && !windows.companionWin.isDestroyed()
        ? windows.companionWin.getBounds()
        : { x: 0, y: 0, width: 270, height: 240 };
    return { x: cursor.x, y: cursor.y, bounds };
  });

  ipcMain.on('menu:open', () => windows.openMenu());
  ipcMain.on('menu:close', () => windows.closeMenu());
  ipcMain.on('panel:open', (_evt, tab?: PanelTab, initialPrompt?: string) => {
    windows.openPanel(tab || 'chat', initialPrompt);
  });
  ipcMain.on('panel:close', () => {
    windows.closePanel();
    const s = db.getSettings();
    if (s.alwaysOnDisplay && windows.companionWin && !windows.companionWin.isDestroyed()) {
      windows.companionWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  ipcMain.on('panel:minimize', () => windows.minimizePanel());
  ipcMain.on('companion:hide', () => {
    const next = db.updateSettings({ companionVisible: false });
    windows.applyCompanionSettings(next);
    tray?.rebuild();
    windows.broadcast('settings:changed', next);
    try {
      if (Notification.isSupported()) {
        new Notification({
          title: `${next.companionName} is Hidden`,
          body: 'Press Ctrl+Shift+H, click the Axolotl icon in the System Tray (^), or reopen the app to bring it back.',
          silent: true,
        }).show();
      }
    } catch {
      // ignore
    }
  });
  ipcMain.on('companion:show', () => {
    emergencyHidden = false;
    const next = db.updateSettings({ companionVisible: true });
    windows.applyCompanionSettings(next);
    tray?.rebuild();
    windows.broadcast('settings:changed', next);
  });
  ipcMain.on('app:emergencyHide', () => toggleEmergencyHide());
  ipcMain.on('app:quit', () => {
    windows.setQuitting(true);
    app.quit();
  });

  // ---- Screen Capture ----
  ipcMain.handle('capture:fullScreen', async () => {
    const result = await captureFullScreen(
      () => windows.hideAllForCapture(),
      () => windows.restoreAfterCapture(),
      (active) => windows.broadcast('capture:indicator', active),
    );
    moodEngine.triggerTemporary('CURIOUS', 3000, 'Screen captured');
    return result;
  });

  ipcMain.handle('capture:quickShot', async () => {
    windows.closeMenu();
    const res = await takeQuickScreenshotToDiskAndClipboard(
      () => windows.hideAllForCapture(),
      () => windows.restoreAfterCapture(),
      (active) => windows.broadcast('capture:indicator', active),
    );
    if (res.ok && res.filePath) {
      moodEngine.triggerTemporary('HAPPY', 2200, 'Screenshot saved!');
      emitBubble('Screenshot saved & copied! 📸', 'happy', 4000);
      sendDesktopNotification(
        'Screenshot Saved',
        `Saved to Pictures\\AI Desktop Companion & copied to clipboard.`,
      );
    } else {
      db.recordError('capture', res.error || 'Quick screenshot failed');
      emitBubble('Screenshot failed!', 'warn', 4000);
    }
    return res;
  });

  ipcMain.handle('capture:startRegion', async () => {
    await startRegionCaptureFlow();
  });

  ipcMain.handle('capture:displayInfo', () => {
    const d = frozenCapture?.display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return {
      width: d.bounds.width,
      height: d.bounds.height,
      scaleFactor: d.scaleFactor,
      displayId: d.id,
      previewDataUrl: frozenCapture?.dataUrl,
    };
  });

  ipcMain.handle('capture:submitRegion', async (_evt, rect: RegionRect) => {
    const snap = frozenCapture?.dataUrl;
    frozenCapture = null;
    windows.closeCaptureOverlay();
    try {
      const result = await captureRegionFromSnapshot(
        rect,
        snap,
        () => windows.hideAllForCapture(),
        () => windows.restoreAfterCapture(),
        (active) => windows.broadcast('capture:indicator', active),
      );
      pendingRegionResult = result;
      windows.openPanel('screen');
      // Also push live if ScreenAnalysisPage is already mounted
      setTimeout(() => {
        windows.broadcast('capture:regionResult', result);
      }, 150);
      moodEngine.triggerTemporary('CURIOUS', 3000, 'Region captured');
    } catch (err) {
      windows.restoreAfterCapture();
      windows.broadcast('capture:indicator', false);
      db.recordError('capture', String(err));
    }
  });

  ipcMain.handle('capture:consumePendingRegion', () => {
    const r = pendingRegionResult;
    pendingRegionResult = null;
    return r;
  });

  ipcMain.on('capture:cancelRegion', () => {
    frozenCapture = null;
    windows.closeCaptureOverlay();
    windows.restoreAfterCapture();
    windows.broadcast('capture:indicator', false);
  });
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.aidesktopcompanion.axolotl');

  const userData = app.getPath('userData');
  db = new CompanionDatabase(userData);
  await db.init();
  credentials = new CredentialStore(userData);
  ai = new AIService(credentials);
  windows = new WindowManager();
  windows.setRecoveryHandler((reason) => {
    void recoverAfterSleep(true, reason);
  });

  moodEngine = new BatteryMoodEngine(
    (snapshot) => {
      windows.broadcast('mood:changed', snapshot);
    },
    (level, percent) => {
      const s = db.getSettings();
      if (s.focusMode && level === 'charging') return;
      if (level === 'critical') {
        emitBubble(`Critical battery (${percent}%)! Plug in right now ⚡`, 'critical', 9000);
        sendDesktopNotification('Critical Battery', `${s.companionName} says: battery is at ${percent}%!`);
      } else if (level === 'low') {
        emitBubble(`Low battery (${percent}%) — feeling sleepy 🥺`, 'warn', 7000);
        sendDesktopNotification('Low Battery', `${s.companionName} says: battery is below 20% (${percent}%).`);
      } else if (level === 'full') {
        emitBubble('Battery reached 100%! Celebration time 🎉', 'happy', 6500);
      } else if (level === 'charging') {
        emitBubble(`Charging (${percent}%) — yay, energy! ⚡`, 'happy', 4500);
      }
    },
  );

  monitor = new SystemMonitor(
    (status, battery) => {
      moodEngine.updateBattery(battery.percent, battery.isCharging, battery.hasBattery);
      const snap = moodEngine.getSnapshot();
      status.batteryMood = snap.baseMood;
      status.effectiveState = snap.activeState;
      windows.broadcast('system:status', status);
    },
    () => {
      const snap = moodEngine.getSnapshot();
      return { baseMood: snap.baseMood, effectiveState: snap.activeState };
    },
  );

  registerIpc();

  const settings = db.getSettings();
  applyAutoLaunch(settings.autoLaunch);
  windows.createCompanionWindow(settings);
  windows.precreateMenuWindow();

  tray = new CompanionTray({
    getSettings: () => db.getSettings(),
    toggleVisible: () => {
      if (emergencyHidden) {
        toggleEmergencyHide();
        return;
      }
      const cur = db.getSettings();
      const next = db.updateSettings({ companionVisible: !cur.companionVisible });
      windows.applyCompanionSettings(next);
      tray.rebuild();
      windows.broadcast('settings:changed', next);
    },
    toggleAlwaysOnTop: () => {
      const cur = db.getSettings();
      const next = db.updateSettings({ alwaysOnDisplay: !cur.alwaysOnDisplay });
      windows.applyCompanionSettings(next);
      tray.rebuild();
      windows.broadcast('settings:changed', next);
    },
    toggleFocusMode: () => {
      const cur = db.getSettings();
      const next = db.updateSettings({ focusMode: !cur.focusMode });
      tray.rebuild();
      windows.broadcast('settings:changed', next);
    },
    openPanel: (tab) => windows.openPanel(tab),
    startRegionCapture: () => {
      void startRegionCaptureFlow();
    },
    resetPosition: () => {
      const cur = db.getSettings();
      const { width, height } = windows.getCompanionDimensions(cur.characterSize);
      const pos = windows.getDefaultCompanionPos(width, height);
      if (windows.companionWin && !windows.companionWin.isDestroyed()) {
        windows.companionWin.setBounds({ x: pos.x, y: pos.y, width, height });
      }
      const next = db.updateSettings({ companionX: pos.x, companionY: pos.y, companionVisible: true });
      windows.applyCompanionSettings(next);
      tray.rebuild();
      windows.broadcast('settings:changed', next);
    },
    quit: () => {
      windows.setQuitting(true);
      app.quit();
    },
  });

  await monitor.start();
  registerShortcuts();
  scheduleProactiveTimer();

  // Sleep / Modern Standby / GPU reset / Monitor change auto-recovery
  powerMonitor.on('suspend', () => {
    clearRecoveryTimers();
    windows.closeMenu();
  });
  powerMonitor.on('resume', () => {
    scheduleSleepRecovery('resume');
  });
  powerMonitor.on('unlock-screen', () => {
    scheduleSleepRecovery('unlock-screen');
  });
  app.on('child-process-gone', (_evt, details) => {
    if (details.type === 'GPU') {
      clearRecoveryTimers();
      recoveryTimers.push(
        setTimeout(() => void recoverAfterSleep(true, `gpu-gone:${details.reason}`), 800),
      );
    }
  });
  const handleDisplayChange = () => {
    if (!emergencyHidden) {
      windows.reassertCompanionOnDisplays(db.getSettings());
    }
  };
  screen.on('display-metrics-changed', handleDisplayChange);
  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);

  // Gentle welcome bubble on first launch
  setTimeout(() => {
    const s = db.getSettings();
    const hasKey = credentials.getStatus(s.provider).hasKey;
    emitBubble(
      hasKey
        ? `Hey! ${s.companionName} is floating right here 💗`
        : `Hi! Click me → Settings to add your AI key (offline moods work now!)`,
      'happy',
      6000,
    );
  }, 1500);

  app.on('second-instance', () => {
    emergencyHidden = false;
    const next = db.updateSettings({ companionVisible: true });
    windows.applyCompanionSettings(next);
    windows.companionWin?.webContents.send('companion:resetInteraction');
    windows.broadcast('settings:changed', next);
    tray?.rebuild();
    windows.openPanel('chat');
  });
});

app.on('will-quit', () => {
  clearRecoveryTimers();
  globalShortcut.unregisterAll();
  if (proactiveTimer) clearInterval(proactiveTimer);
  monitor?.stop();
  moodEngine?.dispose();
  tray?.destroy();
  db?.close();
});

app.on('window-all-closed', () => {
  // Stay alive in tray on Windows
});
