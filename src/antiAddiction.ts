const STORAGE_KEY = 'minecraft_mac_anti_addiction_v1';

export type AntiAddictionLockReason = 'none' | 'rest' | 'daily_limit' | 'curfew';

export interface AntiAddictionSettings {
  enabled: boolean;
  /** Daily playtime limit in minutes (0 = unlimited). */
  dailyLimitMinutes: number;
  /** Continuous play interval before eye-care rest in minutes (0 = disabled). */
  restIntervalMinutes: number;
  /** Eye-care rest countdown duration in seconds. */
  restDurationSeconds: number;
  /** Whether nighttime curfew is enforced. */
  curfewEnabled: boolean;
  /** Curfew start time in minutes from midnight (default 21:30 = 1290). */
  curfewStartMinute: number;
  /** Curfew end time in minutes from midnight (default 07:30 = 450). */
  curfewEndMinute: number;
  /** Optional 4-digit parent PIN; empty string means use math challenge. */
  parentPin: string;
}

export interface AntiAddictionStatus {
  enabled: boolean;
  todaySeconds: number;
  dailyLimitSeconds: number; // 0 = unlimited
  remainingDailySeconds: number | null; // null = unlimited
  bonusMinutesToday: number;
  sessionSeconds: number;
  restIntervalSeconds: number; // 0 = disabled
  remainingSessionSeconds: number | null;
  lockReason: AntiAddictionLockReason;
  restCountdownSeconds: number;
  curfewEnabled: boolean;
  curfewLabel: string;
  curfewBypassedToday: boolean;
  unlimitedToday: boolean;
  hasPin: boolean;
  warningLevel: 'normal' | 'warn' | 'critical' | 'off';
}

interface PersistedData {
  date: string;
  todaySeconds: number;
  bonusMinutesToday: number;
  unlimitedToday: boolean;
  curfewBypassedToday: boolean;
  settings: Partial<AntiAddictionSettings>;
}

export const DEFAULT_ANTI_ADDICTION_SETTINGS: AntiAddictionSettings = {
  enabled: true,
  dailyLimitMinutes: 60,
  restIntervalMinutes: 30,
  restDurationSeconds: 60,
  curfewEnabled: true,
  curfewStartMinute: 21 * 60 + 30, // 21:30
  curfewEndMinute: 7 * 60 + 30, // 07:30
  parentPin: '',
};

function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDurationMMSS(totalSeconds: number): string {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMinutesCN(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  const secs = Math.floor(Math.max(0, totalSeconds) % 60);
  if (mins <= 0) return `${secs} 秒`;
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const rm = mins % 60;
    return rm > 0 ? `${h} 小时 ${rm} 分钟` : `${h} 小时`;
  }
  return `${mins} 分钟`;
}

export function formatMinuteOfDay(minute: number): string {
  const clamped = ((Math.floor(minute) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface MathChallenge {
  question: string;
  answer: number;
}

export function generateMathChallenge(): MathChallenge {
  const a = 12 + Math.floor(Math.random() * 14); // 12..25
  const b = 4 + Math.floor(Math.random() * 6); // 4..9
  return {
    question: `${a} × ${b} = ?`,
    answer: a * b,
  };
}

export class AntiAddictionManager {
  public settings: AntiAddictionSettings = { ...DEFAULT_ANTI_ADDICTION_SETTINGS };

  private currentDate = getLocalDateKey();
  private todaySeconds = 0;
  private bonusMinutesToday = 0;
  private unlimitedToday = false;
  private curfewBypassedToday = false;

  private sessionSeconds = 0;
  private restEndWallTime = 0;
  private inRestBreak = false;

  private lastPersistWallTime = 0;
  private warnedDailyThresholds = new Set<number>();
  private warnedRestSoon = false;

  public onWarning?: (message: string, severity: 'info' | 'warn') => void;
  public onLockStateChange?: (reason: AntiAddictionLockReason) => void;

  private lastNotifiedLock: AntiAddictionLockReason = 'none';

  constructor() {
    this.load();
  }

  private load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as Partial<PersistedData>;
      if (data.settings && typeof data.settings === 'object') {
        this.settings = {
          ...DEFAULT_ANTI_ADDICTION_SETTINGS,
          ...data.settings,
          dailyLimitMinutes: this.clampInt(
            data.settings.dailyLimitMinutes,
            0,
            600,
            DEFAULT_ANTI_ADDICTION_SETTINGS.dailyLimitMinutes
          ),
          restIntervalMinutes: this.clampInt(
            data.settings.restIntervalMinutes,
            0,
            180,
            DEFAULT_ANTI_ADDICTION_SETTINGS.restIntervalMinutes
          ),
          restDurationSeconds: this.clampInt(
            data.settings.restDurationSeconds,
            15,
            600,
            DEFAULT_ANTI_ADDICTION_SETTINGS.restDurationSeconds
          ),
          curfewStartMinute: this.clampInt(
            data.settings.curfewStartMinute,
            0,
            1439,
            DEFAULT_ANTI_ADDICTION_SETTINGS.curfewStartMinute
          ),
          curfewEndMinute: this.clampInt(
            data.settings.curfewEndMinute,
            0,
            1439,
            DEFAULT_ANTI_ADDICTION_SETTINGS.curfewEndMinute
          ),
          parentPin: typeof data.settings.parentPin === 'string' ? data.settings.parentPin.replace(/\D/g, '').slice(0, 4) : '',
        };
      }
      const today = getLocalDateKey();
      if (data.date === today) {
        this.currentDate = today;
        this.todaySeconds = typeof data.todaySeconds === 'number' && data.todaySeconds >= 0 ? data.todaySeconds : 0;
        this.bonusMinutesToday =
          typeof data.bonusMinutesToday === 'number' && data.bonusMinutesToday >= 0 ? data.bonusMinutesToday : 0;
        this.unlimitedToday = Boolean(data.unlimitedToday);
        this.curfewBypassedToday = Boolean(data.curfewBypassedToday);
      } else {
        this.currentDate = today;
        this.todaySeconds = 0;
        this.bonusMinutesToday = 0;
        this.unlimitedToday = false;
        this.curfewBypassedToday = false;
        this.save();
      }
    } catch {
      // ignore corrupted storage
    }
  }

  private clampInt(val: unknown, min: number, max: number, fallback: number): number {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, Math.round(val)));
  }

  public save() {
    try {
      const payload: PersistedData = {
        date: this.currentDate,
        todaySeconds: Math.floor(this.todaySeconds),
        bonusMinutesToday: this.bonusMinutesToday,
        unlimitedToday: this.unlimitedToday,
        curfewBypassedToday: this.curfewBypassedToday,
        settings: this.settings,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      this.lastPersistWallTime = Date.now();
    } catch {
      // ignore quota errors
    }
  }

  private checkDateRollover(now = new Date()) {
    const today = getLocalDateKey(now);
    if (today !== this.currentDate) {
      this.currentDate = today;
      this.todaySeconds = 0;
      this.bonusMinutesToday = 0;
      this.unlimitedToday = false;
      this.curfewBypassedToday = false;
      this.sessionSeconds = 0;
      this.inRestBreak = false;
      this.restEndWallTime = 0;
      this.warnedDailyThresholds.clear();
      this.warnedRestSoon = false;
      this.save();
    }
  }

  public isInCurfew(now = new Date()): boolean {
    if (!this.settings.enabled || !this.settings.curfewEnabled || this.curfewBypassedToday) {
      return false;
    }
    const curMin = now.getHours() * 60 + now.getMinutes();
    const start = this.settings.curfewStartMinute;
    const end = this.settings.curfewEndMinute;
    if (start === end) return false;
    if (start > end) {
      // Overnight curfew, e.g. 21:30 -> 07:30
      return curMin >= start || curMin < end;
    }
    return curMin >= start && curMin < end;
  }

  public getEffectiveDailyLimitSeconds(): number {
    if (!this.settings.enabled || this.unlimitedToday || this.settings.dailyLimitMinutes <= 0) {
      return 0;
    }
    return (this.settings.dailyLimitMinutes + this.bonusMinutesToday) * 60;
  }

  public getLockReason(now = new Date()): AntiAddictionLockReason {
    this.checkDateRollover(now);
    if (!this.settings.enabled) return 'none';

    if (this.isInCurfew(now)) {
      return 'curfew';
    }

    const limitSec = this.getEffectiveDailyLimitSeconds();
    if (limitSec > 0 && this.todaySeconds >= limitSec) {
      return 'daily_limit';
    }

    if (this.inRestBreak) {
      if (Date.now() >= this.restEndWallTime) {
        this.inRestBreak = false;
        this.sessionSeconds = 0;
        this.warnedRestSoon = false;
      } else {
        return 'rest';
      }
    }

    return 'none';
  }

  public isLocked(now = new Date()): boolean {
    return this.getLockReason(now) !== 'none';
  }

  /**
   * Advance playtime timers.
   * @param dt Delta seconds (clamped).
   * @param isActivelyPlaying True only when the player is in-world, tab is visible, and no modal is open.
   */
  public tick(dt: number, isActivelyPlaying: boolean) {
    const now = new Date();
    this.checkDateRollover(now);

    if (!this.settings.enabled) {
      this.inRestBreak = false;
      this.emitLockIfChanged('none');
      return;
    }

    // Complete rest break automatically when countdown finishes
    if (this.inRestBreak && Date.now() >= this.restEndWallTime) {
      this.inRestBreak = false;
      this.sessionSeconds = 0;
      this.warnedRestSoon = false;
      this.onWarning?.('👀 护眼休息完成！眼睛放松好了，继续开心探索吧~', 'info');
    }

    const currentLock = this.getLockReason(now);
    if (currentLock !== 'none') {
      this.emitLockIfChanged(currentLock);
      return;
    }

    if (isActivelyPlaying && dt > 0) {
      this.todaySeconds += dt;
      this.sessionSeconds += dt;

      // Check daily limit warnings (10 min, 5 min, 1 min)
      const limitSec = this.getEffectiveDailyLimitSeconds();
      if (limitSec > 0) {
        const remaining = limitSec - this.todaySeconds;
        for (const thresholdMin of [10, 5, 1]) {
          const thresholdSec = thresholdMin * 60;
          if (
            limitSec > thresholdSec &&
            remaining <= thresholdSec &&
            remaining > 0 &&
            !this.warnedDailyThresholds.has(thresholdMin)
          ) {
            this.warnedDailyThresholds.add(thresholdMin);
            this.onWarning?.(
              `⏰ 温馨提示：今日剩余游戏时间不足 ${thresholdMin} 分钟，记得提前保存建筑哦！`,
              thresholdMin <= 5 ? 'warn' : 'info'
            );
          }
        }
      }

      // Check continuous session eye-care rest interval
      const restIntervalSec = this.settings.restIntervalMinutes * 60;
      if (restIntervalSec > 0) {
        const remainingToRest = restIntervalSec - this.sessionSeconds;
        if (remainingToRest <= 180 && remainingToRest > 0 && !this.warnedRestSoon && restIntervalSec > 240) {
          this.warnedRestSoon = true;
          this.onWarning?.('👀 连续游玩快到护眼时间了，3 分钟后将进入短暂护眼休息~', 'info');
        }
        if (this.sessionSeconds >= restIntervalSec) {
          this.inRestBreak = true;
          this.restEndWallTime = Date.now() + this.settings.restDurationSeconds * 1000;
          this.save();
        }
      }

      // Periodically persist every 10 seconds
      if (Date.now() - this.lastPersistWallTime >= 10000) {
        this.save();
      }
    }

    this.emitLockIfChanged(this.getLockReason(now));
  }

  private emitLockIfChanged(reason: AntiAddictionLockReason) {
    if (reason !== this.lastNotifiedLock) {
      this.lastNotifiedLock = reason;
      this.onLockStateChange?.(reason);
    }
  }

  public getStatus(now = new Date()): AntiAddictionStatus {
    const lockReason = this.getLockReason(now);
    const dailyLimitSeconds = this.getEffectiveDailyLimitSeconds();
    const remainingDailySeconds =
      dailyLimitSeconds > 0 ? Math.max(0, dailyLimitSeconds - this.todaySeconds) : null;
    const restIntervalSeconds =
      this.settings.enabled && this.settings.restIntervalMinutes > 0
        ? this.settings.restIntervalMinutes * 60
        : 0;
    const remainingSessionSeconds =
      restIntervalSeconds > 0 ? Math.max(0, restIntervalSeconds - this.sessionSeconds) : null;

    const restCountdownSeconds =
      this.inRestBreak ? Math.max(0, Math.ceil((this.restEndWallTime - Date.now()) / 1000)) : 0;

    let warningLevel: AntiAddictionStatus['warningLevel'] = 'normal';
    const warnThresholdSec = dailyLimitSeconds > 0 && dailyLimitSeconds <= 600 ? 300 : 600;
    const criticalThresholdSec = dailyLimitSeconds > 0 && dailyLimitSeconds <= 600 ? 120 : 180;
    if (!this.settings.enabled) {
      warningLevel = 'off';
    } else if (
      lockReason !== 'none' ||
      (remainingDailySeconds !== null && remainingDailySeconds <= criticalThresholdSec)
    ) {
      warningLevel = 'critical';
    } else if (remainingDailySeconds !== null && remainingDailySeconds <= warnThresholdSec) {
      warningLevel = 'warn';
    }

    return {
      enabled: this.settings.enabled,
      todaySeconds: this.todaySeconds,
      dailyLimitSeconds,
      remainingDailySeconds,
      bonusMinutesToday: this.bonusMinutesToday,
      sessionSeconds: this.sessionSeconds,
      restIntervalSeconds,
      remainingSessionSeconds,
      lockReason,
      restCountdownSeconds,
      curfewEnabled: this.settings.curfewEnabled,
      curfewLabel: `${formatMinuteOfDay(this.settings.curfewStartMinute)} ~ 次日 ${formatMinuteOfDay(this.settings.curfewEndMinute)}`,
      curfewBypassedToday: this.curfewBypassedToday,
      unlimitedToday: this.unlimitedToday,
      hasPin: this.settings.parentPin.length === 4,
      warningLevel,
    };
  }

  public verifyParentPin(input: string): boolean {
    if (this.settings.parentPin.length !== 4) return true;
    return input.trim() === this.settings.parentPin;
  }

  public grantBonusMinutes(minutes: number) {
    this.bonusMinutesToday += Math.max(1, Math.round(minutes));
    this.warnedDailyThresholds.clear();
    if (this.inRestBreak) {
      this.inRestBreak = false;
      this.sessionSeconds = 0;
      this.warnedRestSoon = false;
    }
    this.save();
    this.emitLockIfChanged(this.getLockReason());
  }

  public grantUnlimitedToday() {
    this.unlimitedToday = true;
    this.curfewBypassedToday = true;
    this.inRestBreak = false;
    this.sessionSeconds = 0;
    this.warnedRestSoon = false;
    this.save();
    this.emitLockIfChanged(this.getLockReason());
  }

  public bypassCurfewToday() {
    this.curfewBypassedToday = true;
    this.save();
    this.emitLockIfChanged(this.getLockReason());
  }

  public skipCurrentRestBreak() {
    this.inRestBreak = false;
    this.restEndWallTime = 0;
    this.sessionSeconds = 0;
    this.warnedRestSoon = false;
    this.emitLockIfChanged(this.getLockReason());
  }

  public resetTodayUsage() {
    this.todaySeconds = 0;
    this.bonusMinutesToday = 0;
    this.unlimitedToday = false;
    this.curfewBypassedToday = false;
    this.sessionSeconds = 0;
    this.inRestBreak = false;
    this.restEndWallTime = 0;
    this.warnedDailyThresholds.clear();
    this.warnedRestSoon = false;
    this.save();
    this.emitLockIfChanged(this.getLockReason());
  }

  public updateSettings(patch: Partial<AntiAddictionSettings>) {
    this.settings = {
      ...this.settings,
      ...patch,
      parentPin:
        patch.parentPin !== undefined
          ? patch.parentPin.replace(/\D/g, '').slice(0, 4)
          : this.settings.parentPin,
    };
    this.warnedDailyThresholds.clear();
    if (!this.settings.enabled || this.settings.restIntervalMinutes <= 0) {
      this.inRestBreak = false;
      this.restEndWallTime = 0;
    }
    this.save();
    this.emitLockIfChanged(this.getLockReason());
  }
}
