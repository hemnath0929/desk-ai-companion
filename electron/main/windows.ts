import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, app, screen } from 'electron';
import { COMPANION_BASE_HEIGHT, COMPANION_BASE_WIDTH } from '../../src/shared/constants';
import type { AppSettings, PanelTab } from '../../src/shared/types';

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(__dirname, '..', '..', '..', 'build', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

export function loadRoute(win: BrowserWindow, hashRoute: string): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(`${devUrl}#${hashRoute}`);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'), {
      hash: hashRoute,
    });
  }
}

export class WindowManager {
  companionWin: BrowserWindow | null = null;
  menuWin: BrowserWindow | null = null;
  panelWin: BrowserWindow | null = null;
  captureWin: BrowserWindow | null = null;

  private preloadPath = path.join(__dirname, '..', 'preload', 'index.js');
  private pendingPanelNav: { tab: PanelTab; initialPrompt?: string } | null = null;
  private isQuitting = false;
  private hiddenForCapture = { companion: false, menu: false, panel: false };
  private lastMenuBlurAt = 0;
  private alwaysOnDisplay = true;
  private onNeedsRecovery: ((reason: string) => void) | null = null;

  setRecoveryHandler(handler: (reason: string) => void): void {
    this.onNeedsRecovery = handler;
  }

  private rearmCompanion(): void {
    const comp = this.companionWin;
    if (!comp || comp.isDestroyed()) return;
    if (this.alwaysOnDisplay) {
      comp.setAlwaysOnTop(true, 'screen-saver');
    }
    comp.webContents.send('companion:resetInteraction');
  }

  setQuitting(val: boolean): void {
    this.isQuitting = val;
  }

  getCompanionDimensions(sizeScale: number): { width: number; height: number } {
    const s = Math.max(0.6, Math.min(1.6, sizeScale || 1.0));
    return {
      width: Math.round(COMPANION_BASE_WIDTH * s),
      height: Math.round(COMPANION_BASE_HEIGHT * s),
    };
  }

  clampToDisplays(x: number, y: number, w: number, h: number): { x: number; y: number } {
    const displays = screen.getAllDisplays();
    const target = screen.getDisplayNearestPoint({ x: x + w / 2, y: y + h / 2 }) ?? displays[0];
    const area = target.workArea;
    return {
      x: Math.max(area.x - Math.round(w * 0.25), Math.min(area.x + area.width - Math.round(w * 0.75), x)),
      y: Math.max(area.y - Math.round(h * 0.2), Math.min(area.y + area.height - Math.round(h * 0.8), y)),
    };
  }

  getDefaultCompanionPos(w: number, h: number): { x: number; y: number } {
    const area = screen.getPrimaryDisplay().workArea;
    return {
      x: area.x + area.width - w - 36,
      y: area.y + area.height - h - 24,
    };
  }

  createCompanionWindow(settings: AppSettings): BrowserWindow {
    if (this.companionWin && !this.companionWin.isDestroyed()) return this.companionWin;
    this.alwaysOnDisplay = settings.alwaysOnDisplay;

    const { width, height } = this.getCompanionDimensions(settings.characterSize);
    const pos =
      settings.companionX !== null && settings.companionY !== null
        ? this.clampToDisplays(settings.companionX, settings.companionY, width, height)
        : this.getDefaultCompanionPos(width, height);

    const win = new BrowserWindow({
      width,
      height,
      x: pos.x,
      y: pos.y,
      transparent: true,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      hasShadow: false,
      thickFrame: false,
      skipTaskbar: true,
      alwaysOnTop: settings.alwaysOnDisplay,
      focusable: false,
      show: false,
      backgroundColor: '#00000000',
      icon: resolveAppIcon(),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    if (settings.alwaysOnDisplay) {
      win.setAlwaysOnTop(true, 'screen-saver');
    }
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(true, { forward: true });

    loadRoute(win, 'companion');

    win.once('ready-to-show', () => {
      if (settings.companionVisible) win.showInactive();
    });

    win.on('closed', () => {
      if (this.companionWin === win) this.companionWin = null;
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      if (!this.isQuitting && this.companionWin === win) {
        this.onNeedsRecovery?.(`companion-render-gone:${details.reason}`);
      }
    });
    win.on('unresponsive', () => {
      if (!this.isQuitting && this.companionWin === win) {
        this.onNeedsRecovery?.('companion-unresponsive');
      }
    });

    this.companionWin = win;
    return win;
  }

  recreateCompanionWindow(settings: AppSettings): BrowserWindow {
    if (this.companionWin) {
      const old = this.companionWin;
      this.companionWin = null;
      if (!old.isDestroyed()) {
        old.removeAllListeners();
        old.webContents.removeAllListeners('render-process-gone');
        old.destroy();
      }
    }
    return this.createCompanionWindow(settings);
  }

  recreateMenuWindow(): void {
    if (this.menuWin) {
      const old = this.menuWin;
      this.menuWin = null;
      if (!old.isDestroyed()) {
        old.removeAllListeners();
        old.webContents.removeAllListeners('render-process-gone');
        old.destroy();
      }
    }
    this.precreateMenuWindow();
  }

  reassertCompanionOnDisplays(settings: AppSettings): void {
    this.alwaysOnDisplay = settings.alwaysOnDisplay;
    const win = this.companionWin;
    if (!win || win.isDestroyed()) return;
    const { width, height } = this.getCompanionDimensions(settings.characterSize);
    const b = win.getBounds();
    const clamped = this.clampToDisplays(b.x, b.y, width, height);
    win.setBounds({ x: clamped.x, y: clamped.y, width, height });
    if (settings.alwaysOnDisplay) {
      win.setAlwaysOnTop(true, 'screen-saver');
    }
    if (settings.companionVisible && !win.isVisible()) {
      win.showInactive();
    }
    win.webContents.send('companion:resetInteraction');
  }

  async checkCompanionHealth(timeoutMs = 1600): Promise<boolean> {
    const win = this.companionWin;
    if (!win || win.isDestroyed() || win.webContents.isCrashed()) return false;
    let timer: NodeJS.Timeout | null = null;
    try {
      const result = await Promise.race([
        win.webContents.executeJavaScript(
          'window.__companionHealth ? window.__companionHealth() : { ok: true, contextLost: false }',
          true,
        ) as Promise<{ ok: boolean; contextLost: boolean }>,
        new Promise<{ ok: boolean; contextLost: boolean }>((_, reject) => {
          timer = setTimeout(() => reject(new Error('health-timeout')), timeoutMs);
        }),
      ]);
      return Boolean(result && result.ok && !result.contextLost);
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  applyCompanionSettings(settings: AppSettings): void {
    this.alwaysOnDisplay = settings.alwaysOnDisplay;
    const win = this.companionWin;
    if (!win || win.isDestroyed()) return;

    const { width, height } = this.getCompanionDimensions(settings.characterSize);
    const bounds = win.getBounds();
    if (bounds.width !== width || bounds.height !== height) {
      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + bounds.height / 2;
      const next = this.clampToDisplays(
        Math.round(cx - width / 2),
        Math.round(cy - height / 2),
        width,
        height,
      );
      win.setBounds({ x: next.x, y: next.y, width, height });
    }

    if (settings.alwaysOnDisplay) {
      win.setAlwaysOnTop(true, 'screen-saver');
    } else {
      win.setAlwaysOnTop(false);
    }

    if (settings.companionVisible) {
      if (!win.isVisible()) win.showInactive();
    } else {
      if (win.isVisible()) win.hide();
      this.closeMenu();
    }
  }

  private computeMenuBounds(): { x: number; y: number; width: number; height: number } {
    const comp = this.companionWin;
    const menuW = 332;
    const menuH = 496;

    let x = 0;
    let y = 0;
    if (comp && !comp.isDestroyed()) {
      const cb = comp.getBounds();
      const area = screen.getDisplayNearestPoint({ x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 }).workArea;
      x = cb.x - menuW - 10;
      if (x < area.x + 8) x = cb.x + cb.width + 10;
      if (x + menuW > area.x + area.width - 8) x = area.x + area.width - menuW - 8;

      y = cb.y + Math.round(cb.height / 2) - Math.round(menuH / 2);
      if (y < area.y + 8) y = area.y + 8;
      if (y + menuH > area.y + area.height - 8) y = area.y + area.height - menuH - 8;
    } else {
      const area = screen.getPrimaryDisplay().workArea;
      x = area.x + area.width - menuW - 24;
      y = area.y + area.height - menuH - 24;
    }
    return { x, y, width: menuW, height: menuH };
  }

  precreateMenuWindow(): void {
    if (this.menuWin && !this.menuWin.isDestroyed()) return;
    const bounds = this.computeMenuBounds();

    const win = new BrowserWindow({
      ...bounds,
      transparent: true,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      thickFrame: false,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    loadRoute(win, 'menu');

    win.on('blur', () => {
      if (!win.isDestroyed() && win.isVisible()) {
        this.lastMenuBlurAt = Date.now();
        win.hide();
        this.rearmCompanion();
      }
    });
    win.on('hide', () => {
      this.rearmCompanion();
    });
    win.on('closed', () => {
      if (this.menuWin === win) this.menuWin = null;
      this.rearmCompanion();
    });
    win.webContents.on('render-process-gone', () => {
      if (!this.isQuitting && this.menuWin === win) {
        this.menuWin = null;
      }
    });

    this.menuWin = win;
  }

  openMenu(): void {
    if (this.menuWin && !this.menuWin.isDestroyed() && this.menuWin.isVisible()) {
      this.closeMenu();
      return;
    }
    if (Date.now() - this.lastMenuBlurAt < 220) {
      return;
    }

    if (!this.menuWin || this.menuWin.isDestroyed()) {
      this.precreateMenuWindow();
    }
    const win = this.menuWin!;
    win.setBounds(this.computeMenuBounds());
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show();
    win.focus();
  }

  closeMenu(): void {
    if (this.menuWin && !this.menuWin.isDestroyed()) {
      this.menuWin.hide();
    }
    this.rearmCompanion();
  }

  openPanel(tab: PanelTab = 'chat', initialPrompt?: string): void {
    this.closeMenu();
    this.pendingPanelNav = { tab, initialPrompt };

    if (this.panelWin && !this.panelWin.isDestroyed()) {
      if (this.panelWin.isMinimized()) this.panelWin.restore();
      this.panelWin.show();
      this.panelWin.focus();
      this.panelWin.webContents.send('panel:navigate', { tab, initialPrompt });
      this.pendingPanelNav = null;
      return;
    }

    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(900, area.width - 60);
    const height = Math.min(680, area.height - 60);

    const win = new BrowserWindow({
      width,
      height,
      minWidth: 680,
      minHeight: 520,
      x: area.x + Math.round((area.width - width) / 2),
      y: area.y + Math.round((area.height - height) / 2),
      frame: false,
      transparent: false,
      backgroundColor: '#0b0b0c',
      show: false,
      icon: resolveAppIcon(),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    loadRoute(win, 'panel');

    win.once('ready-to-show', () => {
      win.show();
      win.focus();
      if (this.pendingPanelNav) {
        win.webContents.send('panel:navigate', this.pendingPanelNav);
        this.pendingPanelNav = null;
      }
    });

    win.on('close', (e) => {
      if (!this.isQuitting) {
        e.preventDefault();
        win.hide();
      }
    });
    win.on('hide', () => {
      this.rearmCompanion();
    });
    win.on('closed', () => {
      if (this.panelWin === win) this.panelWin = null;
      this.rearmCompanion();
    });
    win.webContents.on('render-process-gone', () => {
      if (!this.isQuitting && this.panelWin === win) {
        const old = win;
        this.panelWin = null;
        if (!old.isDestroyed()) old.destroy();
      }
    });

    this.panelWin = win;
  }

  closePanel(): void {
    if (this.panelWin && !this.panelWin.isDestroyed()) {
      this.panelWin.hide();
    }
    this.rearmCompanion();
  }

  minimizePanel(): void {
    if (this.panelWin && !this.panelWin.isDestroyed()) {
      this.panelWin.minimize();
    }
  }

  openCaptureOverlay(display: Electron.Display): BrowserWindow {
    this.closeCaptureOverlay();
    const { x, y, width, height } = display.bounds;

    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      fullscreenable: false,
      enableLargerThanScreen: true,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    loadRoute(win, 'capture');
    win.once('ready-to-show', () => {
      win.show();
      win.focus();
    });
    win.on('closed', () => {
      this.captureWin = null;
    });

    this.captureWin = win;
    return win;
  }

  closeCaptureOverlay(): void {
    if (this.captureWin && !this.captureWin.isDestroyed()) {
      this.captureWin.close();
      this.captureWin = null;
    }
  }

  hideAllForCapture(): void {
    this.hiddenForCapture = {
      companion: Boolean(this.companionWin && !this.companionWin.isDestroyed() && this.companionWin.isVisible()),
      menu: Boolean(this.menuWin && !this.menuWin.isDestroyed() && this.menuWin.isVisible()),
      panel: Boolean(this.panelWin && !this.panelWin.isDestroyed() && this.panelWin.isVisible()),
    };
    if (this.hiddenForCapture.companion) this.companionWin?.hide();
    if (this.hiddenForCapture.menu) this.menuWin?.hide();
    if (this.hiddenForCapture.panel) this.panelWin?.hide();
  }

  restoreAfterCapture(): void {
    if (this.hiddenForCapture.companion && this.companionWin && !this.companionWin.isDestroyed()) {
      this.companionWin.showInactive();
    }
    if (this.hiddenForCapture.panel && this.panelWin && !this.panelWin.isDestroyed()) {
      this.panelWin.show();
    }
    this.hiddenForCapture = { companion: false, menu: false, panel: false };
  }

  broadcast(channel: string, payload: unknown): void {
    const targets = [this.companionWin, this.menuWin, this.panelWin];
    for (const win of targets) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }

  destroyAll(): void {
    this.isQuitting = true;
    this.closeCaptureOverlay();
    for (const win of [this.menuWin, this.panelWin, this.companionWin]) {
      if (win && !win.isDestroyed()) win.destroy();
    }
    this.menuWin = null;
    this.panelWin = null;
    this.companionWin = null;
  }
}
