import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type TimeOfDayPhase = "morning" | "day" | "sunset" | "night";
export type TimePresetName = "morning" | "midday" | "sunset" | "midnight";

export const TIME_PRESET_HOURS: Record<TimePresetName, number> = {
  morning: 7.5,
  midday: 12.5,
  sunset: 18.25,
  midnight: 23.5,
};

/**
 * Simulation-clock-driven 24-hour cycle (decoupled from Date.now wall clock
 * and mission countdown semantics). Zero per-frame heap allocations.
 */
export class DayNightCycle {
  private _hours: number;
  private _cycleDurationSeconds: number;
  private _enabled = true;

  /** Sun direction vector pointing FROM light toward origin (Babylon DirectionalLight convention). */
  readonly sunDirection = new Vector3(-0.65, -0.85, -0.45);
  readonly skySunDirection = new Vector3(0.65, 0.85, 0.45);

  private _sunElevation = 0.7;
  private _nightFactor = 0;
  private _sunsetFactor = 0;
  private _phase: TimeOfDayPhase = "day";

  constructor(initialHours = 10.5, cycleDurationSeconds = 1440) {
    this._cycleDurationSeconds = Math.max(10, cycleDurationSeconds);
    this._hours = this.wrapHours(initialHours);
    this.recomputeSolarGeometry();
  }

  public get hours(): number {
    return this._hours;
  }

  public get phase(): TimeOfDayPhase {
    return this._phase;
  }

  public get nightFactor(): number {
    return this._nightFactor;
  }

  public get sunsetFactor(): number {
    return this._sunsetFactor;
  }

  public get sunElevation(): number {
    return this._sunElevation;
  }

  public get enabled(): boolean {
    return this._enabled;
  }

  public setEnabled(enabled: boolean): void {
    this._enabled = enabled;
  }

  public setCycleDurationSeconds(seconds: number): void {
    this._cycleDurationSeconds = Math.max(10, seconds);
  }

  public setTimeOfDay(hours: number): void {
    this._hours = this.wrapHours(hours);
    this.recomputeSolarGeometry();
  }

  public setPreset(preset: TimePresetName): void {
    this.setTimeOfDay(TIME_PRESET_HOURS[preset]);
  }

  public advance(dtSeconds: number, isPaused: boolean): void {
    if (!this._enabled || isPaused || dtSeconds <= 0) return;
    const hoursPerSecond = 24 / this._cycleDurationSeconds;
    this._hours = this.wrapHours(this._hours + dtSeconds * hoursPerSecond);
    this.recomputeSolarGeometry();
  }

  public getFormattedTime(): string {
    const wholeHour = Math.floor(this._hours) % 24;
    const mins = Math.floor((this._hours - Math.floor(this._hours)) * 60);
    return `${wholeHour < 10 ? "0" : ""}${wholeHour}:${mins < 10 ? "0" : ""}${mins}`;
  }

  private wrapHours(h: number): number {
    if (!Number.isFinite(h)) return 10.5;
    const mod = h % 24;
    return mod < 0 ? mod + 24 : mod;
  }

  private recomputeSolarGeometry(): void {
    const h = this._hours;
    // Solar arc: sunrise ~06:00 (0 rad), noon 12:00 (pi/2), sunset 18:00 (pi), midnight 00:00 (-pi/2)
    const sunAngle = ((h - 6.0) / 24.0) * Math.PI * 2;
    const sinElev = Math.sin(sunAngle);
    const cosAzim = Math.cos(sunAngle);

    // Direction toward sky body (kept with subtle +Z southern offset for dramatic facades)
    const rawY = sinElev;
    const rawX = -cosAzim * 0.92;
    const rawZ = -0.34;

    if (sinElev >= -0.05) {
      // Daytime / Sunrise / Sunset: directional light tracks sun
      this.skySunDirection.set(rawX, Math.max(0.06, rawY), rawZ).normalize();
    } else {
      // Nighttime: directional light smoothly transitions to angled cool moonlight across the coast
      const moonElev = Math.max(0.28, -sinElev * 0.65);
      this.skySunDirection.set(-rawX * 0.8, moonElev, 0.38).normalize();
    }
    this.sunDirection.set(
      -this.skySunDirection.x,
      -this.skySunDirection.y,
      -this.skySunDirection.z
    );

    this._sunElevation = sinElev;

    // Night intensity ramp: fades in smoothly during twilight (18:00..19:30) and out at dawn (05:15..06:45)
    if (h >= 19.3 || h < 5.3) {
      this._nightFactor = 1.0;
    } else if (h >= 17.75 && h < 19.3) {
      this._nightFactor = (h - 17.75) / (19.3 - 17.75);
    } else if (h >= 5.3 && h < 6.85) {
      this._nightFactor = 1.0 - (h - 5.3) / (6.85 - 5.3);
    } else {
      this._nightFactor = 0.0;
    }

    // Sunset / Dawn warm glow envelope
    const sunsetDist = Math.abs(h - 18.25);
    const sunriseDist = Math.abs(h - 6.35);
    const s1 = sunsetDist < 1.35 ? 1 - sunsetDist / 1.35 : 0;
    const s2 = sunriseDist < 1.15 ? 1 - sunriseDist / 1.15 : 0;
    this._sunsetFactor = Math.max(s1, s2);

    if (h >= 5.5 && h < 9.5) {
      this._phase = "morning";
    } else if (h >= 9.5 && h < 17.0) {
      this._phase = "day";
    } else if (h >= 17.0 && h < 19.4) {
      this._phase = "sunset";
    } else {
      this._phase = "night";
    }
  }
}
