import os from 'node:os';
import { execFile } from 'node:child_process';
import { powerMonitor } from 'electron';
import type { AnimationState, BatteryMoodLabel, SystemStatus } from '../../src/shared/types';

interface CpuTimes {
  idle: number;
  total: number;
}

interface SensorReading {
  hasBattery: boolean;
  percent: number;
  isCharging: boolean;
  statusText: string;
  cpuTempC: number | null;
}

function readCpuTimes(): CpuTimes {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}

function queryWindowsSensors(): Promise<SensorReading> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ hasBattery: false, percent: 100, isCharging: false, statusText: 'AC Power', cpuTempC: null });
      return;
    }
    const script = `
      $bOut = "NONE"
      try {
        $b = Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop | Select-Object -First 1
        if ($b) { $bOut = "$($b.EstimatedChargeRemaining)|$($b.BatteryStatus)" }
      } catch {}
      $tOut = "NONE"
      try {
        $tz = Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Select-Object -First 1
        if ($tz -and $tz.Temperature -gt 280 -and $tz.Temperature -lt 400) {
          $tOut = "$([math]::Round($tz.Temperature - 273.15, 1))"
        }
      } catch {}
      Write-Output "$bOut::$tOut"
    `;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 6000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({ hasBattery: false, percent: 100, isCharging: true, statusText: 'Unknown', cpuTempC: null });
          return;
        }
        const raw = stdout.trim();
        const [bOut = 'NONE', tOut = 'NONE'] = raw.split('::');
        const parsedTemp = Number.parseFloat(tOut);
        const cpuTempC =
          tOut !== 'NONE' && Number.isFinite(parsedTemp) && parsedTemp > 10 && parsedTemp < 125
            ? Math.round(parsedTemp)
            : null;

        if (!bOut || bOut === 'NONE' || !bOut.includes('|')) {
          resolve({ hasBattery: false, percent: 100, isCharging: true, statusText: 'AC Power (Desktop)', cpuTempC });
          return;
        }
        const [pctStr, statusStr] = bOut.split('|');
        const percent = Math.max(0, Math.min(100, Number.parseInt(pctStr, 10) || 0));
        const code = Number.parseInt(statusStr, 10) || 0;
        // Win32_Battery BatteryStatus: 2=AC/Charging/Full, 3=Fully Charged, 6=Charging, 7=Charging+High, 8=Charging+Low, 9=Charging+Critical, 11=Partially Charged
        const isCharging =
          [2, 3, 6, 7, 8, 9, 11].includes(code) || !powerMonitor.isOnBatteryPower();
        let statusText = 'On Battery';
        if (isCharging && percent >= 100) statusText = 'Fully Charged (Plugged In)';
        else if (isCharging) statusText = 'Charging (Plugged In)';
        else if (percent < 10) statusText = 'Critical Battery';
        else if (percent < 20) statusText = 'Low Battery';

        resolve({ hasBattery: true, percent, isCharging, statusText, cpuTempC });
      },
    );
  });
}

export class SystemMonitor {
  private prevCpu: CpuTimes = readCpuTimes();
  private lastSensors: SensorReading = {
    hasBattery: true,
    percent: 100,
    isCharging: false,
    statusText: 'Checking...',
    cpuTempC: null,
  };
  private latestStatus: SystemStatus | null = null;
  private metricTimer: NodeJS.Timeout | null = null;
  private batteryTimer: NodeJS.Timeout | null = null;
  private onUpdate: (status: SystemStatus, sensors: SensorReading) => void;
  private getMoodState: () => { baseMood: BatteryMoodLabel; effectiveState: AnimationState };

  constructor(
    onUpdate: (status: SystemStatus, sensors: SensorReading) => void,
    getMoodState: () => { baseMood: BatteryMoodLabel; effectiveState: AnimationState },
  ) {
    this.onUpdate = onUpdate;
    this.getMoodState = getMoodState;
  }

  async start(): Promise<void> {
    await this.pollSensors();
    this.emitMetrics();

    // Efficient intervals: CPU/RAM every 3s, Battery + Thermal zone every 10s (plus instant powerMonitor events)
    this.metricTimer = setInterval(() => this.emitMetrics(), 3000);
    this.batteryTimer = setInterval(() => void this.pollSensors(), 10000);

    powerMonitor.on('on-ac', () => {
      void this.pollSensors();
    });
    powerMonitor.on('on-battery', () => {
      void this.pollSensors();
    });
    powerMonitor.on('resume', () => {
      this.prevCpu = readCpuTimes();
      setTimeout(() => void this.pollSensors(), 800);
    });
  }

  private polling = false;

  private async pollSensors(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      this.lastSensors = await queryWindowsSensors();
      this.emitMetrics();
    } finally {
      this.polling = false;
    }
  }

  private computeCpuPercent(): number {
    const next = readCpuTimes();
    const idleDiff = next.idle - this.prevCpu.idle;
    const totalDiff = next.total - this.prevCpu.total;
    this.prevCpu = next;
    if (totalDiff <= 0) return this.latestStatus?.cpuPercent ?? 0;
    return Math.max(0, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
  }

  private emitMetrics(): void {
    const now = new Date();
    const ramTotal = os.totalmem();
    const ramFree = os.freemem();
    const ramUsed = ramTotal - ramFree;
    const cpus = os.cpus();
    const mood = this.getMoodState();

    const status: SystemStatus = {
      timestamp: now.getTime(),
      localTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      localDate: now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      hasBattery: this.lastSensors.hasBattery,
      batteryPercent: this.lastSensors.percent,
      isCharging: this.lastSensors.isCharging,
      batteryStatusText: this.lastSensors.statusText,
      cpuPercent: this.computeCpuPercent(),
      cpuTempC: this.lastSensors.cpuTempC,
      cpuCores: cpus.length,
      cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
      ramUsedBytes: ramUsed,
      ramTotalBytes: ramTotal,
      ramFreeBytes: ramFree,
      ramPercent: Math.round((ramUsed / ramTotal) * 100),
      uptimeSeconds: os.uptime(),
      hostname: os.hostname(),
      platform: `Windows (${os.arch()})`,
      osRelease: os.release(),
      batteryMood: mood.baseMood,
      effectiveState: mood.effectiveState,
    };

    this.latestStatus = status;
    this.onUpdate(status, this.lastSensors);
  }

  getLatest(): SystemStatus | null {
    return this.latestStatus;
  }

  stop(): void {
    if (this.metricTimer) clearInterval(this.metricTimer);
    if (this.batteryTimer) clearInterval(this.batteryTimer);
    this.metricTimer = null;
    this.batteryTimer = null;
  }
}
