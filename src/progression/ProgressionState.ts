export interface ProgressionSnapshot {
  readonly version: 1;
  readonly credits: number;
  readonly completedMissionIds: readonly string[];
  readonly completionCounts: Readonly<Record<string, number>>;
  readonly totalRewardsGranted: number;
  readonly lastGrantedCredits: number;
  readonly lastGrantedMissionId: string | null;
}

const STORAGE_KEY = "vice_city_progression_v1";
const REPLAY_REWARD_MULTIPLIER = 0.5;
const MAX_RETAINED_RUN_TOKENS = 16;

/**
 * Tracks player credits, completed mission IDs, per-mission completion counts,
 * replay reward policy (100% first completion, 50% on explicit subsequent completions),
 * run-level reward deduplication, and versioned localStorage persistence without PII.
 */
export class ProgressionState {
  private _credits = 0;
  private readonly _completionCounts = new Map<string, number>();
  private readonly _rewardedRunTokens = new Set<string>();
  private _totalRewardsGranted = 0;
  private _lastGrantedCredits = 0;
  private _lastGrantedMissionId: string | null = null;
  private _storageAvailable = false;

  constructor(private readonly enablePersistence = true) {
    if (this.enablePersistence) {
      this.loadFromStorage();
    }
  }

  public get credits(): number {
    return this._credits;
  }

  public get totalRewardsGranted(): number {
    return this._totalRewardsGranted;
  }

  public get lastGrantedCredits(): number {
    return this._lastGrantedCredits;
  }

  public get lastGrantedMissionId(): string | null {
    return this._lastGrantedMissionId;
  }

  public get storageAvailable(): boolean {
    return this._storageAvailable;
  }

  public isMissionCompleted(missionId: string): boolean {
    return (this._completionCounts.get(missionId) ?? 0) > 0;
  }

  public getCompletionCount(missionId: string): number {
    return this._completionCounts.get(missionId) ?? 0;
  }

  /**
   * Awards mission credits strictly once per unique `(missionId, runToken)`.
   * First-ever completion grants full `baseReward`; replays grant `Math.round(baseReward * 0.5)`.
   * Returns actual credits granted (0 if already rewarded for this runToken).
   */
  public grantCompletionReward(
    missionId: string,
    runToken: string,
    baseReward: number
  ): number {
    if (!missionId || !runToken || baseReward <= 0) return 0;
    const key = `${missionId}:${runToken}`;
    if (this._rewardedRunTokens.has(key)) {
      return 0;
    }
    this._rewardedRunTokens.add(key);
    while (this._rewardedRunTokens.size > MAX_RETAINED_RUN_TOKENS) {
      const oldest = this._rewardedRunTokens.values().next().value;
      if (oldest === undefined) break;
      this._rewardedRunTokens.delete(oldest);
    }

    const prevCount = this._completionCounts.get(missionId) ?? 0;
    const granted =
      prevCount === 0 ? baseReward : Math.round(baseReward * REPLAY_REWARD_MULTIPLIER);

    this._completionCounts.set(missionId, prevCount + 1);
    this._credits += granted;
    this._totalRewardsGranted++;
    this._lastGrantedCredits = granted;
    this._lastGrantedMissionId = missionId;

    this.saveToStorage();
    return granted;
  }

  public reset(): void {
    this._credits = 0;
    this._completionCounts.clear();
    this._rewardedRunTokens.clear();
    this._totalRewardsGranted = 0;
    this._lastGrantedCredits = 0;
    this._lastGrantedMissionId = null;

    if (this.enablePersistence) {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem(STORAGE_KEY);
        }
      } catch {
        // Storage unavailable or blocked
      }
    }
  }

  public getSnapshot(): ProgressionSnapshot {
    const countsObj: Record<string, number> = {};
    const completedIds: string[] = [];
    for (const [id, count] of this._completionCounts) {
      countsObj[id] = count;
      if (count > 0) completedIds.push(id);
    }
    return {
      version: 1,
      credits: this._credits,
      completedMissionIds: completedIds,
      completionCounts: countsObj,
      totalRewardsGranted: this._totalRewardsGranted,
      lastGrantedCredits: this._lastGrantedCredits,
      lastGrantedMissionId: this._lastGrantedMissionId,
    };
  }

  private loadFromStorage(): void {
    try {
      if (typeof localStorage === "undefined") return;
      this._storageAvailable = true;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;

      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;

      const obj = parsed as Record<string, unknown>;
      if (obj.version !== 1) return;

      const credits = obj.credits;
      if (typeof credits === "number" && Number.isFinite(credits) && credits >= 0) {
        this._credits = Math.floor(credits);
      }

      const counts = obj.completionCounts;
      if (counts && typeof counts === "object") {
        for (const [key, val] of Object.entries(counts as Record<string, unknown>)) {
          if (typeof key === "string" && typeof val === "number" && Number.isFinite(val) && val > 0) {
            this._completionCounts.set(key, Math.floor(val));
          }
        }
      }
    } catch {
      // Ignore unavailable or corrupted localStorage cleanly
    }
  }

  private saveToStorage(): void {
    if (!this.enablePersistence) return;
    try {
      if (typeof localStorage === "undefined") return;
      this._storageAvailable = true;
      const completionCounts: Record<string, number> = {};
      for (const [id, count] of this._completionCounts) {
        completionCounts[id] = count;
      }
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          credits: this._credits,
          completionCounts,
        })
      );
    } catch {
      // Ignore quota/security storage failures
    }
  }
}
