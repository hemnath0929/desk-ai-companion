import React, { useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Brain,
  Camera,
  Clock,
  Cpu,
  EyeOff,
  Focus,
  MemoryStick,
  MessageSquare,
  Minimize2,
  Pin,
  Power,
  Scan,
  Send,
  Settings,
  ShieldAlert,
  Thermometer,
} from 'lucide-react';
import { SKIN_META } from '../shared/constants';
import type { AppSettings, MoodSnapshot, PanelTab, SystemStatus } from '../shared/types';

export const FloatingMenu: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [mood, setMood] = useState<MoodSnapshot | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [quickText, setQuickText] = useState('');

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');
    const api = window.companionAPI;
    void api.getSettings().then(setSettings);
    void api.getMoodSnapshot().then(setMood);
    void api.getSystemStatus().then(setStatus);

    const unsubS = api.onSettingsChanged(setSettings);
    const unsubM = api.onMoodChanged(setMood);
    const unsubSys = api.onSystemStatus(setStatus);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') api.closeMenu();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unsubS();
      unsubM();
      unsubSys();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const openTab = (tab: PanelTab, initialPrompt?: string) => {
    window.companionAPI.openPanel(tab, initialPrompt);
  };

  const handleQuickSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) return;
    setQuickText('');
    openTab('chat', trimmed);
  };

  const toggle = async (key: 'alwaysOnDisplay' | 'focusMode' | 'companionVisible') => {
    if (!settings) return;
    const next = await window.companionAPI.updateSettings({ [key]: !settings[key] });
    setSettings(next);
  };

  const batPct = status?.batteryPercent ?? mood?.batteryPercent ?? 100;
  const isCharging = status?.isCharging ?? mood?.isCharging ?? false;
  const hasBattery = status?.hasBattery ?? mood?.hasBattery ?? true;
  const cpuPct = status?.cpuPercent ?? 0;
  const ramPct = status?.ramPercent ?? 0;
  const ramUsedGB = status ? (status.ramUsedBytes / 1024 ** 3).toFixed(1) : '--';
  const ramTotalGB = status ? (status.ramTotalBytes / 1024 ** 3).toFixed(0) : '--';

  const BatteryIcon = isCharging
    ? BatteryCharging
    : batPct >= 80
      ? BatteryFull
      : batPct >= 35
        ? BatteryMedium
        : BatteryLow;

  const batBarClass =
    hasBattery && !isCharging
      ? batPct < 20
        ? 'danger'
        : batPct < 40
          ? 'warn'
          : batPct >= 90
            ? 'ok'
            : ''
      : isCharging
        ? 'ok'
        : '';

  const cpuBarClass = cpuPct > 85 ? 'danger' : cpuPct > 65 ? 'warn' : '';
  const ramBarClass = ramPct > 88 ? 'danger' : ramPct > 72 ? 'warn' : '';
  const skinColor = settings ? SKIN_META[settings.skin].swatch : '#f5b8d9';

  const shortTime = status?.localTime
    ? status.localTime.replace(/:\d{2}(\s*[AP]M)?$/i, '$1')
    : '--:--';
  const shortDate = status?.localDate ? status.localDate.replace(/,\s*\d{4}$/, '') : '';

  const quickNav: Array<{ tab: PanelTab; label: string; icon: React.ReactNode }> = [
    { tab: 'chat', label: 'Chat', icon: <MessageSquare size={14} /> },
    { tab: 'screen', label: 'Screen', icon: <Scan size={14} /> },
    { tab: 'memory', label: 'Memory', icon: <Brain size={14} /> },
    { tab: 'status', label: 'Status', icon: <Activity size={14} /> },
  ];

  return (
    <div className="menu-shell">
      <div className="menu-card">
        {/* Top Header: Name + CPU Temp + Battery pills */}
        <div className="menu-header">
          <div className="menu-brand">
            <span className="skin-dot" style={{ background: skinColor }} />
            <div>
              <div className="menu-title">{settings?.companionName ?? 'Mochi'}</div>
              <div className="menu-subtitle">
                {mood ? mood.activeState.replace('_', ' ') : 'READY'}
                {isCharging && hasBattery ? ' · Charging' : ''}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 5 }}>
            <div
              className="menu-bat"
              title={
                status?.cpuTempC != null
                  ? `Thermal zone temperature: ${status.cpuTempC}°C`
                  : 'CPU temperature sensor unavailable'
              }
            >
              <Thermometer size={11} />
              <span>{status?.cpuTempC != null ? `${status.cpuTempC}°C` : '--°C'}</span>
            </div>
            <div className="menu-bat" title={status?.batteryStatusText ?? 'Battery status'}>
              <BatteryIcon size={11} />
              <span>{hasBattery ? `${batPct}%` : 'AC'}</span>
            </div>
          </div>
        </div>

        {/* Quick Chat Bar */}
        <form className="menu-quick-chat" onSubmit={handleQuickSend}>
          <input
            type="text"
            placeholder="Quick chat..."
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            autoFocus
          />
          <button type="submit" title="Send">
            <Send size={12} />
          </button>
        </form>

        {/* 2x2 Compact Desktop Status Bento Grid (matches user sketch!) */}
        <div className="menu-bento-grid">
          <button
            className="menu-bento-card"
            onClick={() => openTab('status')}
            title="Open Desktop Status"
          >
            <div className="bento-head">
              <Clock size={11} />
              <span>Local Time</span>
            </div>
            <div className="bento-val">{shortTime}</div>
            <div className="bento-sub">{shortDate || 'Live clock'}</div>
          </button>

          <button
            className="menu-bento-card"
            onClick={() => openTab('status')}
            title={status?.batteryStatusText ?? 'Open Desktop Status'}
          >
            <div className="bento-head">
              <BatteryIcon size={11} />
              <span>Battery</span>
            </div>
            <div className="bento-val">{hasBattery ? `${batPct}%` : 'AC'}</div>
            <div className="bento-bar">
              <div className={`progress-fill ${batBarClass}`} style={{ width: `${batPct}%` }} />
            </div>
          </button>

          <button
            className="menu-bento-card"
            onClick={() => openTab('status')}
            title={status?.cpuModel ?? 'Open Desktop Status'}
          >
            <div className="bento-head">
              <Cpu size={11} />
              <span>CPU</span>
            </div>
            <div className="bento-val">{cpuPct}%</div>
            <div className="bento-bar">
              <div className={`progress-fill ${cpuBarClass}`} style={{ width: `${cpuPct}%` }} />
            </div>
          </button>

          <button
            className="menu-bento-card"
            onClick={() => openTab('status')}
            title={`${ramUsedGB} / ${ramTotalGB} GB RAM used`}
          >
            <div className="bento-head">
              <MemoryStick size={11} />
              <span>Memory</span>
            </div>
            <div className="bento-val">{ramPct}%</div>
            <div className="bento-bar">
              <div className={`progress-fill ${ramBarClass}`} style={{ width: `${ramPct}%` }} />
            </div>
          </button>
        </div>

        {/* Settings + 1-Click Screenshot + Compact Feature Icons Row */}
        <div className="menu-actions-row">
          <button
            className="menu-settings-btn"
            onClick={() => openTab('settings')}
            title="Open Settings"
          >
            <Settings size={13} />
            <span>Settings</span>
          </button>
          <button
            className="menu-shot-btn"
            onClick={() => void window.companionAPI.takeQuickScreenshot()}
            title="1-Click Screenshot (saves to Pictures & copies to clipboard)"
          >
            <Camera size={13} />
            <span>Shot</span>
          </button>
          <div className="menu-icon-strip">
            {quickNav.map((item) => (
              <button
                key={item.tab}
                className="menu-icon-btn"
                onClick={() => openTab(item.tab)}
                title={item.label}
              >
                {item.icon}
              </button>
            ))}
          </div>
        </div>

        {/* Bottom 2x2 Toggle Grid */}
        <div className="menu-toggles">
          <button
            className={`menu-toggle ${settings?.alwaysOnDisplay ? 'active' : ''}`}
            onClick={() => void toggle('alwaysOnDisplay')}
            title="Keep companion above other windows"
          >
            <Pin size={12} />
            <span>Always On</span>
          </button>
          <button
            className={`menu-toggle ${settings?.focusMode ? 'active' : ''}`}
            onClick={() => void toggle('focusMode')}
            title="Pause proactive check-ins"
          >
            <Focus size={12} />
            <span>Focus</span>
          </button>
          <button
            className="menu-toggle"
            onClick={() => {
              window.companionAPI.hideCompanion();
              window.companionAPI.closeMenu();
            }}
            title="Hide character (Restore: Ctrl+Shift+H or System Tray ^)"
          >
            <EyeOff size={12} />
            <span>Hide</span>
          </button>
          <button
            className="menu-toggle danger"
            onClick={() => window.companionAPI.emergencyHideToggle()}
            title="Emergency Hide (Ctrl+Shift+H to toggle back)"
          >
            <ShieldAlert size={12} />
            <span>Panic Hide</span>
          </button>
        </div>

        <div className="menu-hint">
          Click: Emote · Drag: Move · 2×Hold: Rotate · R-Click: Menu
        </div>

        <div className="menu-footer">
          <button className="menu-footer-btn" onClick={() => window.companionAPI.closeMenu()}>
            <Minimize2 size={11} />
            <span>Close Menu</span>
          </button>
          <button
            className="menu-footer-btn"
            onClick={() => window.companionAPI.quitApp()}
            style={{ color: '#fca5a5' }}
          >
            <Power size={11} />
            <span>Quit App</span>
          </button>
        </div>
      </div>
    </div>
  );
};
