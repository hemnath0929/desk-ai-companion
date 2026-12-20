import React, { useEffect, useState } from 'react';
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Clock, Cpu, MemoryStick, Sparkles } from 'lucide-react';
import { ANIMATION_STATES } from '../shared/constants';
import type { AnimationState, MoodSnapshot, SystemStatus } from '../shared/types';

interface Props {
  status: SystemStatus | null;
  mood: MoodSnapshot | null;
}

function formatBytesGB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  }
  return `${h}h ${m}m`;
}

export const DesktopStatusPage: React.FC<Props> = ({ status, mood }) => {
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);

  useEffect(() => {
    if (!status) return;
    setCpuHistory((prev) => [...prev.slice(-29), status.cpuPercent]);
  }, [status?.timestamp]);

  const pct = status?.batteryPercent ?? 100;
  const BatIcon = status?.isCharging
    ? BatteryCharging
    : pct >= 80
      ? BatteryFull
      : pct >= 35
        ? BatteryMedium
        : BatteryLow;

  const batClass =
    status?.hasBattery && !status.isCharging
      ? pct < 20
        ? 'danger'
        : pct < 40
          ? 'warn'
          : pct >= 90
            ? 'ok'
            : ''
      : status?.isCharging
        ? 'ok'
        : '';

  const previewState = async (s: AnimationState | null) => {
    await window.companionAPI.triggerTempState(s, s ? 5000 : 0, s ? 'Manual preview' : undefined);
  };

  const sparkPoints = cpuHistory
    .map((val, i) => {
      const x = (i / Math.max(1, cpuHistory.length - 1)) * 280;
      const y = 44 - (val / 100) * 40;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Desktop Status</h1>
          <p className="page-desc">
            Live hardware awareness and battery-driven mood state machine (updated efficiently, no
            simulated data).
          </p>
        </div>
      </div>

      <div className="grid-3">
        <div className="card">
          <div className="card-title">
            <Clock size={14} /> Local Time
          </div>
          <div className="metric-val" style={{ fontSize: 22 }}>
            {status?.localTime ?? '--:--:--'}
          </div>
          <div className="metric-sub">{status?.localDate ?? 'Loading…'}</div>
        </div>

        <div className="card">
          <div className="card-title">
            <BatIcon size={14} /> Battery
          </div>
          <div className="metric-val">
            {status?.hasBattery ? `${status.batteryPercent}%` : 'AC Power'}
          </div>
          <div className="progress-track">
            <div className={`progress-fill ${batClass}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="metric-sub">{status?.batteryStatusText ?? 'Checking…'}</div>
        </div>

        <div className="card">
          <div className="card-title">
            <Cpu size={14} /> CPU Usage
          </div>
          <div className="metric-val">{status?.cpuPercent ?? 0}%</div>
          <div className="progress-track">
            <div
              className={`progress-fill ${(status?.cpuPercent ?? 0) > 85 ? 'danger' : (status?.cpuPercent ?? 0) > 65 ? 'warn' : ''}`}
              style={{ width: `${status?.cpuPercent ?? 0}%` }}
            />
          </div>
          <div className="metric-sub">
            {status?.cpuCores ?? 0} cores
            {status?.cpuTempC != null ? ` · ${status.cpuTempC}°C` : ''} · Up{' '}
            {status ? formatUptime(status.uptimeSeconds) : '--'}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-title">
            <MemoryStick size={14} /> Memory (RAM)
          </div>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span className="metric-val">{status?.ramPercent ?? 0}%</span>
            <span className="metric-sub">
              {status
                ? `${formatBytesGB(status.ramUsedBytes)} / ${formatBytesGB(status.ramTotalBytes)}`
                : '--'}
            </span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${(status?.ramPercent ?? 0) > 88 ? 'danger' : (status?.ramPercent ?? 0) > 72 ? 'warn' : ''}`}
              style={{ width: `${status?.ramPercent ?? 0}%` }}
            />
          </div>
          <div className="metric-sub">
            Available: <strong>{status ? formatBytesGB(status.ramFreeBytes) : '--'}</strong>
          </div>
        </div>

        <div className="card">
          <div className="card-title">CPU Activity Trend</div>
          <svg viewBox="0 0 280 48" style={{ width: '100%', height: 52 }}>
            <line x1="0" y1="44" x2="280" y2="44" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            {cpuHistory.length > 1 && (
              <polyline
                fill="none"
                stroke="#f4f4f5"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={sparkPoints}
              />
            )}
          </svg>
          <div className="metric-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {status?.cpuModel ?? 'Detecting…'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="card-title">
            <Sparkles size={14} /> Battery-Based Mood System
          </div>
          <span className="chip">
            Base: <strong>{mood?.baseMood ?? 'NEUTRAL'}</strong> · Active:{' '}
            <strong>{mood?.activeState ?? 'IDLE'}</strong>
          </span>
        </div>

        <div className="grid-2" style={{ gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
          <div>90–100% → <strong>HAPPY</strong> (100% celebration!)</div>
          <div>60–89% → <strong>NEUTRAL (IDLE)</strong></div>
          <div>40–59% → <strong>MILD_SAD</strong></div>
          <div>20–39% → <strong>SAD</strong></div>
          <div>0–19% → <strong>VERY_SAD / SLEEPY</strong></div>
          <div>Plugged in → <strong>CHARGING</strong> aura &amp; animation</div>
        </div>

        <div className="field" style={{ marginTop: 4 }}>
          <label className="field-label">
            Preview Animation States (5s temporary override, then returns to battery mood)
          </label>
          <div className="row-wrap">
            {ANIMATION_STATES.map((st) => (
              <button
                key={st}
                className={`chip ${mood?.activeState === st ? 'active' : ''}`}
                style={
                  mood?.activeState === st
                    ? { background: '#ffffff', color: '#0b0b0d', borderColor: '#ffffff', fontWeight: 600 }
                    : undefined
                }
                onClick={() => void previewState(st)}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
            {mood?.temporaryState && (
              <button className="btn btn-secondary btn-sm" onClick={() => void previewState(null)}>
                Reset to Battery Mood
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">System Details</div>
        <div className="grid-2" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          <div>Platform: <strong style={{ color: 'var(--text)' }}>{status?.platform ?? '--'}</strong></div>
          <div>OS Build: <strong style={{ color: 'var(--text)' }}>{status?.osRelease ?? '--'}</strong></div>
          <div>Host: <strong style={{ color: 'var(--text)' }}>{status?.hostname ?? '--'}</strong></div>
          <div>Refresh: <strong style={{ color: 'var(--text)' }}>Metrics 3s · Battery 15s + power events</strong></div>
        </div>
      </div>
    </div>
  );
};
