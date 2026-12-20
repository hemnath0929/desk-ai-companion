import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Camera,
  Eye,
  EyeOff,
  Focus,
  MessageSquare,
  Minus,
  Pin,
  Power,
  Scan,
  Settings,
  X,
} from 'lucide-react';
import { SKIN_META } from '../shared/constants';
import type {
  AppSettings,
  CredentialStatus,
  MoodSnapshot,
  PanelTab,
  SystemStatus,
} from '../shared/types';
import { ChatPage } from './ChatPage';
import { ScreenAnalysisPage } from './ScreenAnalysisPage';
import { DesktopStatusPage } from './DesktopStatusPage';
import { MemoryPage } from './MemoryPage';
import { SettingsPage } from './SettingsPage';

export const PanelApp: React.FC = () => {
  const [tab, setTab] = useState<PanelTab>('chat');
  const [initialPrompt, setInitialPrompt] = useState<string | undefined>(undefined);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [credentials, setCredentials] = useState<CredentialStatus[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [mood, setMood] = useState<MoodSnapshot | null>(null);
  const [capturing, setCapturing] = useState(false);

  const refreshCredentials = async () => {
    const list = await window.companionAPI.getCredentialStatus();
    setCredentials(list);
  };

  useEffect(() => {
    const api = window.companionAPI;
    void api.getSettings().then((s) => {
      setSettings(s);
      document.documentElement.setAttribute('data-theme', s.theme);
    });
    void refreshCredentials();
    void api.getSystemStatus().then(setStatus);
    void api.getMoodSnapshot().then(setMood);

    const unsubS = api.onSettingsChanged((s) => {
      setSettings(s);
      document.documentElement.setAttribute('data-theme', s.theme);
    });
    const unsubSys = api.onSystemStatus(setStatus);
    const unsubM = api.onMoodChanged(setMood);
    const unsubCap = api.onCaptureIndicator(setCapturing);
    const unsubNav = api.onPanelNavigate(({ tab: nextTab, initialPrompt: prompt }) => {
      setTab(nextTab);
      if (prompt) setInitialPrompt(prompt);
    });

    return () => {
      unsubS();
      unsubSys();
      unsubM();
      unsubCap();
      unsubNav();
    };
  }, []);

  const updateSetting = async (patch: Partial<AppSettings>) => {
    const next = await window.companionAPI.updateSettings(patch);
    setSettings(next);
  };

  const activeCred = settings ? credentials.find((c) => c.provider === settings.provider) : undefined;
  const hasActiveKey = settings?.provider === 'custom' ? true : Boolean(activeCred?.hasKey);

  const navItems: Array<{ id: PanelTab; label: string; icon: React.ReactNode }> = [
    { id: 'chat', label: 'Chat with Me', icon: <MessageSquare size={15} /> },
    { id: 'screen', label: 'Screen Analysis', icon: <Scan size={15} /> },
    { id: 'status', label: 'Desktop Status', icon: <Activity size={15} /> },
    { id: 'memory', label: 'My Memory', icon: <Brain size={15} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={15} /> },
  ];

  return (
    <div className="panel-shell">
      <div className="panel-titlebar">
        <div className="panel-titlebar-left">
          <span
            className="skin-dot"
            style={{ background: settings ? SKIN_META[settings.skin].swatch : '#f5b8d9' }}
          />
          <span className="panel-brand-name">
            {settings?.companionName ?? 'Mochi'} — AI Desktop Companion
          </span>
          {mood && (
            <span className="panel-mood-chip">
              {mood.activeState.replace('_', ' ')} · {mood.hasBattery ? `${mood.batteryPercent}%` : 'AC'}
            </span>
          )}
          {capturing && (
            <span className="panel-capture-badge">
              <Camera size={11} />
              Capturing
            </span>
          )}
        </div>
        <div className="panel-win-controls">
          <button
            className="win-btn"
            onClick={() => window.companionAPI.minimizePanel()}
            title="Minimize"
          >
            <Minus size={14} />
          </button>
          <button
            className="win-btn close"
            onClick={() => window.companionAPI.closePanel()}
            title="Hide panel (keeps Axolotl floating on desktop)"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="panel-body">
        <aside className="panel-sidebar">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}

          <div className="sidebar-bottom">
            <button
              className={`sidebar-mini-toggle ${settings?.alwaysOnDisplay ? 'on' : ''}`}
              onClick={() => settings && void updateSetting({ alwaysOnDisplay: !settings.alwaysOnDisplay })}
            >
              <span className="row" style={{ gap: 6 }}>
                <Pin size={12} />
                Always On
              </span>
              <span>{settings?.alwaysOnDisplay ? 'ON' : 'OFF'}</span>
            </button>
            <button
              className={`sidebar-mini-toggle ${settings?.companionVisible ? 'on' : ''}`}
              onClick={() => settings && void updateSetting({ companionVisible: !settings.companionVisible })}
            >
              <span className="row" style={{ gap: 6 }}>
                {settings?.companionVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                Character
              </span>
              <span>{settings?.companionVisible ? 'ON' : 'OFF'}</span>
            </button>
            <button
              className={`sidebar-mini-toggle ${settings?.focusMode ? 'on' : ''}`}
              onClick={() => settings && void updateSetting({ focusMode: !settings.focusMode })}
            >
              <span className="row" style={{ gap: 6 }}>
                <Focus size={12} />
                Focus Mode
              </span>
              <span>{settings?.focusMode ? 'ON' : 'OFF'}</span>
            </button>
            <button
              className="sidebar-mini-toggle"
              style={{ color: '#fca5a5', borderColor: 'rgba(248, 113, 113, 0.25)' }}
              onClick={() => window.companionAPI.quitApp()}
              title="Exit AI Desktop Companion completely"
            >
              <span className="row" style={{ gap: 6 }}>
                <Power size={12} />
                Quit App
              </span>
              <span style={{ opacity: 0.7 }}>Exit</span>
            </button>
          </div>
        </aside>

        <main className="panel-content">
          {tab === 'chat' && (
            <ChatPage
              settings={settings}
              hasApiKey={hasActiveKey}
              initialPrompt={initialPrompt}
              onConsumedInitialPrompt={() => setInitialPrompt(undefined)}
              onGoToSettings={() => setTab('settings')}
            />
          )}
          {tab === 'screen' && (
            <ScreenAnalysisPage
              settings={settings}
              hasApiKey={hasActiveKey}
              capturing={capturing}
              onGoToSettings={() => setTab('settings')}
            />
          )}
          {tab === 'status' && <DesktopStatusPage status={status} mood={mood} />}
          {tab === 'memory' && <MemoryPage />}
          {tab === 'settings' && (
            <SettingsPage
              settings={settings}
              credentials={credentials}
              onSettingsUpdated={setSettings}
              onCredentialsChanged={refreshCredentials}
            />
          )}
        </main>
      </div>
    </div>
  );
};
