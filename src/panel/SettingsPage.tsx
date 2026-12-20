import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
  Wifi,
} from 'lucide-react';
import { PROVIDER_META, SKIN_META } from '../shared/constants';
import type {
  AIProviderId,
  AppSettings,
  AxolotlSkinId,
  CredentialStatus,
  ErrorLogEntry,
  LanguageMode,
  ModelOption,
  MouseMode,
  ThemePreset,
  UsageStats,
} from '../shared/types';

interface Props {
  settings: AppSettings | null;
  credentials: CredentialStatus[];
  onSettingsUpdated: (next: AppSettings) => void;
  onCredentialsChanged: () => Promise<void>;
}

const Toggle: React.FC<{
  title: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ title, desc, checked, onChange }) => (
  <div className="toggle-row">
    <div>
      <div className="toggle-info-title">{title}</div>
      <div className="toggle-info-desc">{desc}</div>
    </div>
    <button
      type="button"
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
      aria-checked={checked}
      role="switch"
    >
      <span className="switch-thumb" />
    </button>
  </div>
);

export const SettingsPage: React.FC<Props> = ({
  settings,
  credentials,
  onSettingsUpdated,
  onCredentialsChanged,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [models, setModels] = useState<ModelOption[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [usage, setUsage] = useState<UsageStats | null>(null);
  const [logs, setLogs] = useState<ErrorLogEntry[]>([]);

  const loadDiagnostics = async () => {
    const [u, l] = await Promise.all([
      window.companionAPI.getUsageStats(),
      window.companionAPI.getErrorLogs(),
    ]);
    setUsage(u);
    setLogs(l);
  };

  useEffect(() => {
    void loadDiagnostics();
  }, []);

  if (!settings) return null;

  const update = async (patch: Partial<AppSettings>) => {
    const next = await window.companionAPI.updateSettings(patch);
    onSettingsUpdated(next);
  };

  const activeCred = credentials.find((c) => c.provider === settings.provider);
  const meta = PROVIDER_META[settings.provider];

  const handleSaveKey = async () => {
    if (!apiKeyInput.trim()) return;
    setBusy('saveKey');
    setFeedback(null);
    try {
      const status = await window.companionAPI.saveApiKey(settings.provider, apiKeyInput.trim());
      setApiKeyInput('');
      await onCredentialsChanged();
      setFeedback({
        kind: 'ok',
        text: `API key saved securely (${status.maskedHint}) using Windows DPAPI encryption.`,
      });
      await loadDiagnostics();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteKey = async () => {
    setBusy('deleteKey');
    setFeedback(null);
    try {
      await window.companionAPI.deleteApiKey(settings.provider);
      await onCredentialsChanged();
      setFeedback({ kind: 'ok', text: `Removed saved key for ${meta.shortName}.` });
      await loadDiagnostics();
    } finally {
      setBusy(null);
    }
  };

  const handleFetchModels = async () => {
    setBusy('models');
    setFeedback(null);
    try {
      const list = await window.companionAPI.fetchModels(settings.provider, settings.customBaseUrl);
      setModels(list);
      setFeedback({ kind: 'ok', text: `Loaded ${list.length} active models from ${meta.shortName}.` });
      if (list.length > 0 && !list.some((m) => m.id === settings.chatModel)) {
        await update({ chatModel: list[0].id });
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    setBusy('test');
    setFeedback(null);
    try {
      const res = await window.companionAPI.testConnection(settings.provider, settings.chatModel);
      setFeedback({ kind: res.ok ? 'ok' : 'error', text: res.message });
      await loadDiagnostics();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-desc">
            Configure AI credentials securely, customize your Axolotl appearance, behaviour, and
            shortcuts.
          </p>
        </div>
      </div>

      {/* AI Provider & Secure API Key */}
      <div className="card">
        <div className="card-title">
          <KeyRound size={15} /> AI Provider &amp; Secure API Key
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="field-label">Provider</label>
            <select
              className="select"
              value={settings.provider}
              onChange={async (e) => {
                const p = e.target.value as AIProviderId;
                setModels([]);
                setFeedback(null);
                await update({
                  provider: p,
                  chatModel: PROVIDER_META[p].defaultModel,
                  visionModel: PROVIDER_META[p].defaultModel,
                });
              }}
            >
              {(Object.keys(PROVIDER_META) as AIProviderId[]).map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_META[id].name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">Key Storage Status</label>
            <div
              className="input row"
              style={{
                justifyContent: 'space-between',
                color: activeCred?.hasKey ? '#bbf7d0' : 'var(--text-muted)',
              }}
            >
              <span className="row" style={{ gap: 6 }}>
                <Shield size={13} />
                {activeCred?.hasKey ? `Saved (${activeCred.maskedHint})` : 'Not configured'}
              </span>
              {activeCred?.hasKey && (
                <button
                  type="button"
                  onClick={() => void handleDeleteKey()}
                  disabled={busy !== null}
                  title="Delete saved key"
                  style={{ color: '#f87171' }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="metric-sub">{meta.helpText}</div>

        <div className="row">
          <input
            type="password"
            className="input"
            placeholder={meta.keyPlaceholder}
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            autoComplete="off"
          />
          <button
            className="btn btn-primary"
            onClick={() => void handleSaveKey()}
            disabled={!apiKeyInput.trim() || busy !== null}
          >
            {busy === 'saveKey' ? 'Saving…' : 'Save Key'}
          </button>
        </div>

        {settings.provider === 'custom' && (
          <div className="field">
            <label className="field-label">OpenAI-Compatible Base URL</label>
            <input
              className="input"
              value={settings.customBaseUrl}
              onChange={(e) => void update({ customBaseUrl: e.target.value })}
              placeholder="http://localhost:11434/v1"
            />
          </div>
        )}

        <div className="grid-2">
          <div className="field">
            <label className="field-label">Chat &amp; Vision Model</label>
            {models.length > 0 ? (
              <select
                className="select"
                value={settings.chatModel}
                onChange={(e) => void update({ chatModel: e.target.value })}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} {m.displayName && m.displayName !== m.id ? `(${m.displayName})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="input"
                value={settings.chatModel}
                onChange={(e) => void update({ chatModel: e.target.value })}
                placeholder={meta.defaultModel}
              />
            )}
          </div>

          <div className="field">
            <label className="field-label">Actions</label>
            <div className="row">
              <button
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => void handleFetchModels()}
                disabled={busy !== null}
              >
                <RefreshCw size={13} /> {busy === 'models' ? 'Loading…' : 'Fetch Models'}
              </button>
              <button
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => void handleTest()}
                disabled={busy !== null}
              >
                <Wifi size={13} /> {busy === 'test' ? 'Testing…' : 'Test Connection'}
              </button>
            </div>
          </div>
        </div>

        <Toggle
          title="Use separate model for Screen Analysis"
          desc="Optional: keep a fast model for chat and a stronger vision/reasoning model for screenshots."
          checked={settings.useSeparateVisionModel}
          onChange={(v) => void update({ useSeparateVisionModel: v })}
        />

        {settings.useSeparateVisionModel && (
          <div className="field">
            <label className="field-label">Screen Analysis Vision Model</label>
            {models.length > 0 ? (
              <select
                className="select"
                value={settings.visionModel}
                onChange={(e) => void update({ visionModel: e.target.value })}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="input"
                value={settings.visionModel}
                onChange={(e) => void update({ visionModel: e.target.value })}
                placeholder={meta.defaultModel}
              />
            )}
          </div>
        )}

        {feedback && (
          <div className={`banner ${feedback.kind === 'ok' ? 'ok' : 'error'}`}>
            <span className="row" style={{ gap: 6 }}>
              {feedback.kind === 'ok' && <CheckCircle2 size={14} />}
              {feedback.text}
            </span>
          </div>
        )}
      </div>

      {/* Character & Appearance */}
      <div className="card">
        <div className="card-title">3D Axolotl &amp; Appearance</div>

        <div className="grid-2">
          <div className="field">
            <label className="field-label">Companion Name</label>
            <input
              className="input"
              value={settings.companionName}
              onChange={(e) => void update({ companionName: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="field-label">Theme Preset</label>
            <select
              className="select"
              value={settings.theme}
              onChange={(e) => void update({ theme: e.target.value as ThemePreset })}
            >
              <option value="obsidian">Obsidian Dark (Default)</option>
              <option value="slate">Soft Slate</option>
              <option value="oled">Deep OLED Black</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label className="field-label">Axolotl Skin Variant (included in your uploaded zip!)</label>
          <div className="skin-grid">
            {(Object.keys(SKIN_META) as AxolotlSkinId[]).map((skin) => (
              <button
                key={skin}
                className={`skin-pill ${settings.skin === skin ? 'active' : ''}`}
                onClick={() => void update({ skin })}
              >
                <span className="skin-swatch" style={{ background: SKIN_META[skin].swatch }} />
                <span>{SKIN_META[skin].label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="field-label">
              Character Size ({Math.round(settings.characterSize * 100)}%)
            </label>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={settings.characterSize}
              onChange={(e) => void update({ characterSize: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label className="field-label">
              Animation Speed ({settings.animationSpeed.toFixed(1)}×)
            </label>
            <input
              type="range"
              min={0.4}
              max={2.0}
              step={0.1}
              value={settings.animationSpeed}
              onChange={(e) => void update({ animationSpeed: Number(e.target.value) })}
            />
          </div>
        </div>
        <div className="metric-sub">
          Controls: <strong>Left-click</strong> cycles 5 cute emotes ·{' '}
          <strong>Left-drag</strong> moves the pet ·{' '}
          <strong>Double-click &amp; hold + drag</strong> rotates the pet ·{' '}
          <strong>Right-click</strong> opens the menu.
        </div>

        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="metric-sub">
            Saved position: {settings.companionX ?? 'auto'}, {settings.companionY ?? 'auto'}
          </span>
          <button
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              const next = await window.companionAPI.resetPosition();
              onSettingsUpdated(next);
            }}
          >
            <RotateCcw size={12} /> Reset Position
          </button>
        </div>

        <Toggle
          title="Always On Display"
          desc="Keep your Axolotl floating on top of Chrome, VS Code, Blender, and other apps."
          checked={settings.alwaysOnDisplay}
          onChange={(v) => void update({ alwaysOnDisplay: v })}
        />
        <Toggle
          title="Mood Pixel Particles"
          desc="Show subtle pixel-art hearts, Zzz, sparkles, tears, and charging bolts."
          checked={settings.particlesEnabled}
          onChange={(v) => void update({ particlesEnabled: v })}
        />
      </div>

      {/* Behaviour & Windows Integration */}
      <div className="card">
        <div className="card-title">Behaviour &amp; Windows Integration</div>

        <div className="grid-2">
          <div className="field">
            <label className="field-label">Mouse Interaction Mode</label>
            <select
              className="select"
              value={settings.mouseMode}
              onChange={(e) => void update({ mouseMode: e.target.value as MouseMode })}
            >
              <option value="head-look">Stationary + Gentle Head Look</option>
              <option value="follow">Full Mouse Follow</option>
              <option value="stationary">Completely Stationary</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label">AI Reply Language</label>
            <select
              className="select"
              value={settings.languageMode}
              onChange={(e) => void update({ languageMode: e.target.value as LanguageMode })}
            >
              <option value="auto">Auto-match (English / Tanglish)</option>
              <option value="en">English Only</option>
              <option value="tanglish">Tanglish Default</option>
            </select>
          </div>
        </div>

        <Toggle
          title="Occasional Conversations"
          desc="Allow subtle friendly check-in bubbles when Focus Mode is OFF."
          checked={settings.proactiveEnabled}
          onChange={(v) => void update({ proactiveEnabled: v })}
        />
        {settings.proactiveEnabled && (
          <div className="field" style={{ maxWidth: 220 }}>
            <label className="field-label">Check-in Interval (minutes)</label>
            <input
              type="number"
              className="input"
              min={5}
              max={180}
              value={settings.proactiveIntervalMinutes}
              onChange={(e) =>
                void update({ proactiveIntervalMinutes: Math.max(5, Number(e.target.value) || 25) })
              }
            />
          </div>
        )}
        <Toggle
          title="Focus Mode"
          desc="Temporarily pauses proactive bubbles and non-critical alerts."
          checked={settings.focusMode}
          onChange={(v) => void update({ focusMode: v })}
        />
        <Toggle
          title="Sound Effects"
          desc="Subtle synthesized click & alert chimes (muted by default)."
          checked={settings.soundEnabled}
          onChange={(v) => void update({ soundEnabled: v })}
        />
        <Toggle
          title="Windows Notifications"
          desc="Show low/critical battery alerts as Windows notifications."
          checked={settings.notificationsEnabled}
          onChange={(v) => void update({ notificationsEnabled: v })}
        />
        <Toggle
          title="Launch on Windows Startup"
          desc="Automatically start AI Desktop Companion when you sign in (active in packaged app)."
          checked={settings.autoLaunch}
          onChange={(v) => void update({ autoLaunch: v })}
        />
      </div>

      {/* Shortcuts */}
      <div className="card">
        <div className="card-title">Global Shortcuts</div>
        <div className="grid-3">
          <div className="field">
            <label className="field-label">Emergency Hide / Show</label>
            <input
              className="input"
              value={settings.emergencyHideShortcut}
              onChange={(e) => void update({ emergencyHideShortcut: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="field-label">Quick Chat</label>
            <input
              className="input"
              value={settings.quickChatShortcut}
              onChange={(e) => void update({ quickChatShortcut: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="field-label">Region Screen Capture</label>
            <input
              className="input"
              value={settings.regionCaptureShortcut}
              onChange={(e) => void update({ regionCaptureShortcut: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* Usage & Sanitized Logs */}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="card-title">Usage &amp; Diagnostics (API Keys Redacted)</div>
          <div className="row">
            <button className="btn btn-secondary btn-sm" onClick={() => void loadDiagnostics()}>
              Refresh
            </button>
            <button
              className="btn btn-danger btn-sm"
              onClick={async () => {
                await window.companionAPI.clearErrorLogs();
                await loadDiagnostics();
              }}
            >
              Clear Logs
            </button>
          </div>
        </div>
        <div className="grid-3" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          <div>Requests: <strong style={{ color: 'var(--text)' }}>{usage?.totalRequests ?? 0}</strong></div>
          <div>Errors: <strong style={{ color: 'var(--text)' }}>{usage?.totalErrors ?? 0}</strong></div>
          <div>
            Tokens:{' '}
            <strong style={{ color: 'var(--text)' }}>
              {((usage?.totalInputTokens ?? 0) + (usage?.totalOutputTokens ?? 0)).toLocaleString()}
            </strong>
          </div>
        </div>
        {logs.length === 0 ? (
          <div className="metric-sub">No recent log events.</div>
        ) : (
          <div
            style={{
              maxHeight: 160,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontFamily: 'Consolas, monospace',
              fontSize: 11,
            }}
          >
            {logs.map((l) => (
              <div
                key={l.id}
                style={{
                  padding: '6px 8px',
                  borderRadius: 7,
                  background: 'var(--surface-2)',
                  color: l.level === 'error' ? '#fca5a5' : l.level === 'warn' ? '#fde68a' : 'var(--text-muted)',
                }}
              >
                [{new Date(l.createdAt).toLocaleTimeString()}] [{l.source}] {l.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
