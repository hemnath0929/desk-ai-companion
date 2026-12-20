import fs from 'node:fs';
import path from 'node:path';
import { Menu, Tray, app, nativeImage } from 'electron';
import type { AppSettings, PanelTab } from '../../src/shared/types';

function resolveTrayIcon(): Electron.NativeImage {
  const candidates = [
    path.join(process.resourcesPath || '', 'tray.png'),
    path.join(app.getAppPath(), 'dist', 'tray.png'),
    path.join(app.getAppPath(), 'public', 'tray.png'),
    path.join(__dirname, '..', '..', '..', 'public', 'tray.png'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    }
  }
  return nativeImage.createEmpty();
}

export class CompanionTray {
  private tray: Tray | null = null;

  constructor(
    private handlers: {
      getSettings: () => AppSettings;
      toggleVisible: () => void;
      toggleAlwaysOnTop: () => void;
      toggleFocusMode: () => void;
      openPanel: (tab: PanelTab) => void;
      startRegionCapture: () => void;
      resetPosition: () => void;
      quit: () => void;
    },
  ) {
    this.tray = new Tray(resolveTrayIcon());
    this.tray.setToolTip('AI Desktop Companion (Axolotl)');
    this.tray.on('click', () => this.handlers.toggleVisible());
    this.rebuild();
  }

  rebuild(): void {
    if (!this.tray) return;
    const s = this.handlers.getSettings();
    const menu = Menu.buildFromTemplate([
      {
        label: s.companionVisible ? 'Hide Companion' : 'Show Companion',
        click: () => this.handlers.toggleVisible(),
      },
      { type: 'separator' },
      { label: 'Chat with Me', click: () => this.handlers.openPanel('chat') },
      { label: 'Screen Analysis', click: () => this.handlers.openPanel('screen') },
      { label: 'Capture Screen Area', click: () => this.handlers.startRegionCapture() },
      { label: 'Desktop Status', click: () => this.handlers.openPanel('status') },
      { label: 'My Memory', click: () => this.handlers.openPanel('memory') },
      { label: 'Settings', click: () => this.handlers.openPanel('settings') },
      { type: 'separator' },
      {
        label: 'Always On Display',
        type: 'checkbox',
        checked: s.alwaysOnDisplay,
        click: () => this.handlers.toggleAlwaysOnTop(),
      },
      {
        label: 'Focus Mode',
        type: 'checkbox',
        checked: s.focusMode,
        click: () => this.handlers.toggleFocusMode(),
      },
      { label: 'Reset Position', click: () => this.handlers.resetPosition() },
      { type: 'separator' },
      { label: 'Quit', click: () => this.handlers.quit() },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
