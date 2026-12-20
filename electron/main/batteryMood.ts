import type { AnimationState, BatteryMoodLabel, MoodSnapshot } from '../../src/shared/types';

/**
 * Battery-Based Emotional System with hysteresis (±2%) to prevent rapid flickering.
 * Exact thresholds:
 *   90-100%: HAPPY (at 100% triggers celebration once)
 *   60-89%:  NEUTRAL (IDLE)
 *   40-59%:  MILD_SAD
 *   20-39%:  SAD
 *   0-19%:   VERY_SAD / SLEEPY
 */
export class BatteryMoodEngine {
  private baseMood: BatteryMoodLabel = 'NEUTRAL';
  private batteryPercent = 100;
  private isCharging = false;
  private hasBattery = true;

  private temporaryState: AnimationState | null = null;
  private temporaryReason: string | null = null;
  private temporaryUntil = 0;
  private tempTimer: NodeJS.Timeout | null = null;

  private lastCelebratedFull = false;
  private lastWarnedLow = false;
  private lastWarnedCritical = false;

  private onChange: (snapshot: MoodSnapshot) => void;
  private onWarning: (level: 'low' | 'critical' | 'full' | 'charging', percent: number) => void;

  constructor(
    onChange: (snapshot: MoodSnapshot) => void,
    onWarning: (level: 'low' | 'critical' | 'full' | 'charging', percent: number) => void,
  ) {
    this.onChange = onChange;
    this.onWarning = onWarning;
  }

  updateBattery(percent: number, isCharging: boolean, hasBattery: boolean): MoodSnapshot {
    const prevCharging = this.isCharging;
    const prevPercent = this.batteryPercent;
    const prevMood = this.baseMood;

    this.batteryPercent = Math.max(0, Math.min(100, Math.round(percent)));
    this.isCharging = isCharging;
    this.hasBattery = hasBattery;

    if (!hasBattery) {
      this.baseMood = 'HAPPY';
    } else {
      this.baseMood = this.computeMoodWithHysteresis(this.batteryPercent, this.baseMood);
    }

    // Plugged-in / Charging cue
    if (hasBattery && isCharging && !prevCharging) {
      if (this.batteryPercent >= 100) {
        this.triggerTemporary('CELEBRATION', 6500, 'Battery full (100%)!');
        this.onWarning('full', this.batteryPercent);
        this.lastCelebratedFull = true;
      } else {
        this.triggerTemporary('CHARGING', 5000, 'Charging started');
        this.onWarning('charging', this.batteryPercent);
      }
    }

    // Reached 100% celebration
    if (hasBattery && this.batteryPercent === 100 && !this.lastCelebratedFull && prevPercent < 100) {
      this.triggerTemporary('CELEBRATION', 7000, 'Reached 100% battery!');
      this.onWarning('full', 100);
      this.lastCelebratedFull = true;
    } else if (this.batteryPercent <= 96) {
      this.lastCelebratedFull = false;
    }

    // Low / Critical battery warnings (deduplicated until recovered above deadband)
    if (hasBattery && !isCharging) {
      if (this.batteryPercent < 10 && !this.lastWarnedCritical) {
        this.lastWarnedCritical = true;
        this.lastWarnedLow = true;
        this.onWarning('critical', this.batteryPercent);
      } else if (this.batteryPercent < 20 && !this.lastWarnedLow) {
        this.lastWarnedLow = true;
        this.onWarning('low', this.batteryPercent);
      }
    }
    if (this.batteryPercent >= 23 || isCharging) this.lastWarnedLow = false;
    if (this.batteryPercent >= 13 || isCharging) this.lastWarnedCritical = false;

    const snap = this.getSnapshot();
    if (prevMood !== this.baseMood || prevCharging !== this.isCharging || prevPercent !== this.batteryPercent) {
      this.onChange(snap);
    }
    return snap;
  }

  private computeMoodWithHysteresis(pct: number, current: BatteryMoodLabel): BatteryMoodLabel {
    const H = 2; // ±2% hysteresis deadband
    switch (current) {
      case 'HAPPY':
        if (pct >= 90 - H) return 'HAPPY';
        break;
      case 'NEUTRAL':
        if (pct >= 60 - H && pct < 90 + H) return 'NEUTRAL';
        break;
      case 'MILD_SAD':
        if (pct >= 40 - H && pct < 60 + H) return 'MILD_SAD';
        break;
      case 'SAD':
        if (pct >= 20 - H && pct < 40 + H) return 'SAD';
        break;
      case 'VERY_SAD':
        if (pct < 20 + H) return 'VERY_SAD';
        break;
    }

    if (pct >= 90) return 'HAPPY';
    if (pct >= 60) return 'NEUTRAL';
    if (pct >= 40) return 'MILD_SAD';
    if (pct >= 20) return 'SAD';
    return 'VERY_SAD';
  }

  private baseMoodToAnimationState(): AnimationState {
    if (this.hasBattery && this.isCharging && this.batteryPercent < 100) {
      return 'CHARGING';
    }
    switch (this.baseMood) {
      case 'HAPPY':
        return 'HAPPY';
      case 'NEUTRAL':
        return 'IDLE';
      case 'MILD_SAD':
        return 'MILD_SAD';
      case 'SAD':
        return 'SAD';
      case 'VERY_SAD':
        return 'VERY_SAD';
    }
  }

  triggerTemporary(state: AnimationState | null, durationMs = 0, reason?: string): MoodSnapshot {
    if (this.tempTimer) {
      clearTimeout(this.tempTimer);
      this.tempTimer = null;
    }

    if (state === null) {
      this.temporaryState = null;
      this.temporaryReason = null;
      this.temporaryUntil = 0;
    } else {
      this.temporaryState = state;
      this.temporaryReason = reason ?? null;
      this.temporaryUntil = durationMs > 0 ? Date.now() + durationMs : 0;
      if (durationMs > 0) {
        this.tempTimer = setTimeout(() => {
          this.temporaryState = null;
          this.temporaryReason = null;
          this.temporaryUntil = 0;
          this.tempTimer = null;
          this.onChange(this.getSnapshot());
        }, durationMs);
      }
    }

    const snap = this.getSnapshot();
    this.onChange(snap);
    return snap;
  }

  clearTemporaryIf(states: AnimationState[]): void {
    if (this.temporaryState && states.includes(this.temporaryState)) {
      this.triggerTemporary(null);
    }
  }

  getSnapshot(): MoodSnapshot {
    if (this.temporaryState && this.temporaryUntil > 0 && Date.now() > this.temporaryUntil) {
      this.temporaryState = null;
      this.temporaryReason = null;
      this.temporaryUntil = 0;
    }

    const baseState = this.baseMoodToAnimationState();
    const warningLevel: MoodSnapshot['warningLevel'] =
      this.hasBattery && !this.isCharging
        ? this.batteryPercent < 10
          ? 'critical'
          : this.batteryPercent < 20
            ? 'low'
            : 'none'
        : 'none';

    return {
      baseMood: this.baseMood,
      baseState,
      activeState: this.temporaryState ?? baseState,
      temporaryState: this.temporaryState,
      temporaryReason: this.temporaryReason,
      batteryPercent: this.batteryPercent,
      isCharging: this.isCharging,
      hasBattery: this.hasBattery,
      warningLevel,
    };
  }

  dispose(): void {
    if (this.tempTimer) {
      clearTimeout(this.tempTimer);
      this.tempTimer = null;
    }
  }
}
