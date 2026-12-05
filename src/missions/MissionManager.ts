import { Scene } from "@babylonjs/core/scene";
import { evaluateSweptCheckpointTrigger } from "../interactions/CheckpointTrigger";
import { InteractionCandidate, MissionVisualTarget } from "../interactions/InteractionTypes";
import { InteractionManager } from "../interactions/InteractionManager";
import { MissionContactVisual } from "../interactions/MissionContact";
import { MissionMarkerVisual } from "../interactions/MissionMarkerVisual";
import { ObjectiveNavigation } from "../navigation/ObjectiveNavigation";
import { ProgressionState } from "../progression/ProgressionState";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "../world/WorldConfig";
import { MissionEventEmitter } from "./MissionEvents";
import { MissionRegistry } from "./MissionRegistry";
import {
  MissionDefinition,
  MissionLifecycleState,
  MissionObjectiveDefinition,
  MissionRuntimeMetrics,
} from "./MissionTypes";

export interface MissionStepContext {
  readonly dt: number;
  readonly entityX: number;
  readonly entityY: number;
  readonly entityZ: number;
  readonly cameraYawRad: number;
  readonly isDriving: boolean;
  readonly speedMetersPerSec: number;
  readonly isDialogueOpen: boolean;
  readonly isPaused: boolean;
}

export interface MissionDialogueRequest {
  readonly mission: MissionDefinition;
  readonly contactName: string;
}

/**
 * Coordinates mission lifecycle transitions, sequential objective evaluation,
 * persistent contacts, chunk-aware markers, simulation-clock timers, progression rewards,
 * and global objective navigation without polling intervals or per-frame heap churn.
 */
export class MissionManager {
  readonly registry: MissionRegistry;
  readonly events = new MissionEventEmitter();
  readonly progression: ProgressionState;
  readonly navigation: ObjectiveNavigation;
  readonly interactions = new InteractionManager();

  private readonly _contactVisuals = new Map<string, MissionContactVisual>();
  private readonly _markerVisual: MissionMarkerVisual;
  private readonly _residentChunkIds = new Set<string>();

  private _activeMission: MissionDefinition | null = null;
  private _lastMission: MissionDefinition | null = null;
  private _lifecycleState: MissionLifecycleState = "AVAILABLE";
  private _objectiveIndex = 0;
  private _runCounter = 0;
  private _runToken = "";
  private _hasPackage = false;
  private _timerActive = false;
  private _remainingSeconds: number | null = null;
  private _wasDriving = false;
  private _hasPrevPos = false;
  private _prevX = 0;
  private _prevZ = 0;
  private _enteredTriggerObjectiveId: string | null = null;

  private _bannerText: string | null = null;
  private _bannerKind: "info" | "success" | "fail" | null = null;
  private _bannerTimer = 0;
  private _pendingDialogueRequest: MissionDialogueRequest | null = null;
  private _onDialogueRequested?: (req: MissionDialogueRequest) => void;
  private _lastCompletedMission: MissionDefinition | null = null;

  readonly metrics: MissionRuntimeMetrics = {
    activeMissionId: null,
    activeMissionTitle: null,
    lifecycleState: "AVAILABLE",
    objectiveIndex: 0,
    objectiveCount: 0,
    objectiveId: null,
    objectiveInstruction: "Explore Coastal Promenade or approach a glowing mission contact [E]",
    objectiveProgressLabel: "Free Roam",
    objectiveDistanceMeters: 0,
    objectiveBearingRad: 0,
    timerActive: false,
    remainingSeconds: null,
    hasPackage: false,
    triggerEligible: false,
    credits: 0,
    rewardCount: 0,
    stepMs: 0,
    routeComputeMs: 0,
    routeWaypointsCount: 0,
    nearbyInteractPrompt: null,
    nearbyContactId: null,
    bannerText: null,
    bannerKind: null,
  };

  constructor(
    scene: Scene,
    private readonly worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG,
    registry = new MissionRegistry(),
    progression = new ProgressionState(true)
  ) {
    this.registry = registry;
    this.progression = progression;
    this.navigation = new ObjectiveNavigation(worldConfig);
    this._markerVisual = new MissionMarkerVisual(scene);

    for (const contact of this.registry.getAllContacts()) {
      this._contactVisuals.set(contact.id, new MissionContactVisual(scene, contact));
    }
    this.syncMetricsBaseline();
  }

  public setDialogueHandler(handler: ((req: MissionDialogueRequest) => void) | undefined): void {
    this._onDialogueRequested = handler;
  }

  public get activeMission(): MissionDefinition | null {
    return this._activeMission;
  }

  public get lifecycleState(): MissionLifecycleState {
    return this._lifecycleState;
  }

  public get currentObjective(): MissionObjectiveDefinition | null {
    if (!this._activeMission || this._lifecycleState !== "ACTIVE") return null;
    return this._activeMission.objectives[this._objectiveIndex] ?? null;
  }

  public get lastCompletedMission(): MissionDefinition | null {
    return this._lastCompletedMission;
  }

  public consumeDialogueRequest(): MissionDialogueRequest | null {
    const req = this._pendingDialogueRequest;
    this._pendingDialogueRequest = null;
    return req;
  }

  /**
   * Synchronizes visual presence of persistent mission contacts & active markers
   * when chunks become resident. Logical mission state lives outside chunk lifetime.
   */
  public handleChunkResidentReady(chunkId: string): void {
    this._residentChunkIds.add(chunkId);
    for (const cv of this._contactVisuals.values()) {
      if (cv.definition.chunkId === chunkId) {
        cv.mount();
      }
    }
    this._markerVisual.syncChunkResidency((cid) => this._residentChunkIds.has(cid));
  }

  public handleChunkWillUnload(chunkId: string): void {
    this._residentChunkIds.delete(chunkId);
    for (const cv of this._contactVisuals.values()) {
      if (cv.definition.chunkId === chunkId) {
        cv.unmount();
      }
    }
    this._markerVisual.syncChunkResidency((cid) => this._residentChunkIds.has(cid));
  }

  public startMission(missionId: string): boolean {
    if (this._lifecycleState === "ACTIVE" && this._activeMission) {
      this.showBanner(`Finish or cancel "${this._activeMission.title}" first`, "info", 2.0);
      return false;
    }

    const def = this.registry.getMission(missionId);
    if (!def || def.objectives.length === 0) {
      return false;
    }

    this._runCounter++;
    this._runToken = `run_${this._runCounter}_${def.id}`;
    this._activeMission = def;
    this._lastMission = def;
    this._lifecycleState = "ACTIVE";
    this._objectiveIndex = 0;
    this._hasPackage = false;
    this._timerActive = false;
    this._remainingSeconds = def.timeLimitSeconds;
    this._enteredTriggerObjectiveId = null;
    this.navigation.reset();

    this.events.emit({ type: "MissionStarted", missionId: def.id, title: def.title });
    this.activateObjectiveAt(0);
    this.showBanner(`Mission Started: ${def.title}`, "info", 2.8);
    return true;
  }

  public cancelActiveMission(): boolean {
    if (this._lifecycleState !== "ACTIVE" || !this._activeMission) {
      return false;
    }
    const mission = this._activeMission;
    this._lifecycleState = "CANCELLED";
    this._activeMission = null;
    this._hasPackage = false;
    this._timerActive = false;
    this._remainingSeconds = null;
    this._enteredTriggerObjectiveId = null;
    this._markerVisual.clearVisual();
    this.navigation.reset();

    this.events.emit({
      type: "MissionFailed",
      missionId: mission.id,
      reason: "Mission cancelled",
      state: "CANCELLED",
    });
    this.showBanner(`Mission Cancelled: ${mission.title}`, "fail", 2.8);
    this.syncMetricsBaseline();
    return true;
  }

  public failActiveMission(reason: string): boolean {
    if (this._lifecycleState !== "ACTIVE" || !this._activeMission) {
      return false;
    }
    const mission = this._activeMission;
    this._lifecycleState = "FAILED";
    this._activeMission = null;
    this._hasPackage = false;
    this._timerActive = false;
    this._enteredTriggerObjectiveId = null;
    this._markerVisual.clearVisual();
    this.navigation.reset();

    this.events.emit({
      type: "MissionFailed",
      missionId: mission.id,
      reason,
      state: "FAILED",
    });
    this.showBanner(`Mission Failed: ${reason}`, "fail", 3.5);
    this.syncMetricsBaseline();
    return true;
  }

  public restartMission(missionId?: string): boolean {
    const targetId = missionId ?? this._activeMission?.id ?? this._lastMission?.id;
    if (!targetId) return false;
    if (this._lifecycleState === "ACTIVE") {
      this.cancelActiveMission();
    }
    return this.startMission(targetId);
  }

  public resetToAvailable(): void {
    this._activeMission = null;
    this._lifecycleState = "AVAILABLE";
    this._objectiveIndex = 0;
    this._hasPackage = false;
    this._timerActive = false;
    this._remainingSeconds = null;
    this._enteredTriggerObjectiveId = null;
    this._markerVisual.clearVisual();
    this.navigation.reset();
    this.syncMetricsBaseline();
  }

  /**
   * Advances simulation clock timer, evaluates active objective spatial/interaction rules,
   * emits mode transition events, and updates navigation guidance without allocating heap objects.
   */
  public step(ctx: MissionStepContext): void {
    const stepStart = performance.now();

    if (this._bannerTimer > 0) {
      this._bannerTimer = Math.max(0, this._bannerTimer - ctx.dt);
      if (this._bannerTimer === 0) {
        this._bannerText = null;
        this._bannerKind = null;
      }
    }

    // Track single-transition vehicle enter/exit events
    if (ctx.isDriving !== this._wasDriving) {
      this._wasDriving = ctx.isDriving;
      if (ctx.isDriving) {
        this.events.emit({ type: "VehicleEntered", missionId: this._activeMission?.id ?? null });
      } else {
        this.events.emit({ type: "VehicleExited", missionId: this._activeMission?.id ?? null });
      }
    }

    if (!this._hasPrevPos) {
      this._hasPrevPos = true;
      this._prevX = ctx.entityX;
      this._prevZ = ctx.entityZ;
    }

    // Pause countdown while dialogue is open or simulation paused
    if (
      this._lifecycleState === "ACTIVE" &&
      this._activeMission &&
      this._timerActive &&
      this._remainingSeconds !== null &&
      !ctx.isDialogueOpen &&
      !ctx.isPaused
    ) {
      this._remainingSeconds = Math.max(0, this._remainingSeconds - ctx.dt);
      if (this._remainingSeconds <= 0) {
        this.failActiveMission("Time expired");
        this._prevX = ctx.entityX;
        this._prevZ = ctx.entityZ;
        this.metrics.stepMs = performance.now() - stepStart;
        return;
      }
    }

    // Evaluate contextual nearby interactables & active objective progression
    const interactPressed = this.interactions.consumePendingInteract();
    const nearbyCandidate = this.detectNearbyInteractable(ctx);
    this.interactions.setActiveCandidate(nearbyCandidate);

    if (interactPressed && nearbyCandidate) {
      if (nearbyCandidate.kind === "mission_contact" && nearbyCandidate.contactId) {
        this.handleContactInteract(nearbyCandidate.contactId);
      } else if (nearbyCandidate.kind === "mission_package") {
        const obj = this.currentObjective;
        if (obj && obj.kind === "collect_package") {
          this._hasPackage = true;
          this.showBanner(`Picked up ${obj.itemLabel}`, "info", 2.2);
          this.completeCurrentObjective();
        }
      } else if (nearbyCandidate.kind === "mission_delivery") {
        const obj = this.currentObjective;
        if (obj && obj.kind === "deliver_package" && ctx.speedMetersPerSec <= obj.maxSpeedMetersPerSec) {
          this._hasPackage = false;
          this.completeCurrentObjective();
        } else if (obj && obj.kind === "deliver_package") {
          this.showBanner("Stop vehicle completely to deliver", "info", 1.8);
        }
      }
    }

    this.evaluateAutomaticObjective(ctx);
    this.updateActiveObjectiveNavigation(ctx);

    for (const cv of this._contactVisuals.values()) {
      const obj = this.currentObjective;
      const isTarget =
        Boolean(obj) &&
        ((obj!.kind === "interact_contact" && obj!.contactId === cv.definition.id) ||
          (obj!.kind === "return_to_contact" && obj!.contactId === cv.definition.id));
      cv.setHighlight(isTarget, ctx.dt);
    }
    this._markerVisual.updateVisual(ctx.dt);

    this._prevX = ctx.entityX;
    this._prevZ = ctx.entityZ;

    this.metrics.nearbyInteractPrompt = nearbyCandidate?.promptText ?? null;
    this.metrics.nearbyContactId = nearbyCandidate?.contactId ?? null;
    this.metrics.bannerText = this._bannerText;
    this.metrics.bannerKind = this._bannerKind;
    this.metrics.credits = this.progression.credits;
    this.metrics.rewardCount = this.progression.totalRewardsGranted;
    this.metrics.stepMs = performance.now() - stepStart;
  }

  /**
   * Explicit programmatic hook allowing tests or direct UI to simulate talking to a specific contact ID.
   */
  public triggerContactInteraction(contactId: string): boolean {
    return this.handleContactInteract(contactId);
  }

  private handleContactInteract(contactId: string): boolean {
    const contact = this.registry.getContact(contactId);
    if (!contact) return false;

    this.events.emit({
      type: "ContactInteracted",
      contactId,
      missionId: this._activeMission?.id ?? null,
    });

    const obj = this.currentObjective;
    if (this._lifecycleState === "ACTIVE" && this._activeMission && obj) {
      if (obj.kind === "interact_contact" || obj.kind === "return_to_contact") {
        if (obj.contactId === contactId) {
          this.showBanner(obj.dialogueLine, "info", 2.8);
          this.completeCurrentObjective();
          return true;
        }
        const expected = this.registry.getContact(obj.contactId);
        this.showBanner(
          `Not the target contact — meet ${expected?.name ?? obj.contactId}`,
          "info",
          2.2
        );
        return false;
      }
      this.showBanner(`Active mission in progress: ${this._activeMission.title}`, "info", 2.0);
      return false;
    }

    const mission = this.registry.getMissionForStarterContact(contactId);
    if (mission) {
      const req: MissionDialogueRequest = {
        mission,
        contactName: contact.name,
      };
      this._pendingDialogueRequest = req;
      this._onDialogueRequested?.(req);
      return true;
    }

    this.showBanner(`${contact.name}: "${contact.greeting}"`, "info", 2.2);
    return false;
  }

  private detectNearbyInteractable(ctx: MissionStepContext): InteractionCandidate | null {
    const obj = this.currentObjective;

    if (obj && obj.kind === "deliver_package") {
      const dist = Math.hypot(obj.position.x - ctx.entityX, obj.position.z - ctx.entityZ);
      if (dist <= obj.radius && ctx.isDriving) {
        const prompt =
          ctx.speedMetersPerSec <= obj.maxSpeedMetersPerSec
            ? "Press [E] or Tap ACT to Deliver Package"
            : "Stop inside zone to deliver parcel";
        return {
          id: obj.id,
          kind: "mission_delivery",
          promptText: prompt,
          distanceMeters: dist,
        };
      }
    }

    if (ctx.isDriving) {
      return null;
    }

    if (obj && obj.kind === "collect_package") {
      const dist = Math.hypot(obj.position.x - ctx.entityX, obj.position.z - ctx.entityZ);
      if (dist <= obj.radius + 1.2) {
        return {
          id: obj.id,
          kind: "mission_package",
          promptText: `Press [E] or Tap ACT to Collect ${obj.itemLabel}`,
          distanceMeters: dist,
        };
      }
    }

    let closestContact: InteractionCandidate | null = null;
    for (const contact of this.registry.getAllContacts()) {
      const dist = Math.hypot(contact.position.x - ctx.entityX, contact.position.z - ctx.entityZ);
      if (dist > contact.interactionRadius) continue;
      if (closestContact && dist >= closestContact.distanceMeters) continue;

      const isActiveObjectiveTarget =
        Boolean(obj) &&
        ((obj!.kind === "interact_contact" && obj!.contactId === contact.id) ||
          (obj!.kind === "return_to_contact" && obj!.contactId === contact.id));
      const starterMission = this.registry.getMissionForStarterContact(contact.id);

      let promptText = `Press [E] or Tap ACT to talk to ${contact.name}`;
      if (isActiveObjectiveTarget) {
        promptText = `Press [E] or Tap ACT to meet ${contact.name}`;
      } else if (!this._activeMission && starterMission) {
        promptText = `Press [E] or Tap ACT: ${starterMission.title} (${contact.name})`;
      }

      closestContact = {
        id: contact.id,
        kind: "mission_contact",
        contactId: contact.id,
        promptText,
        distanceMeters: dist,
      };
    }

    return closestContact;
  }

  private evaluateAutomaticObjective(ctx: MissionStepContext): void {
    const obj = this.currentObjective;
    if (!obj || !this._activeMission) {
      this.metrics.triggerEligible = false;
      return;
    }

    if (obj.kind === "enter_vehicle") {
      this.metrics.triggerEligible = ctx.isDriving;
      if (ctx.isDriving) {
        this.completeCurrentObjective();
      }
      return;
    }

    if (obj.kind === "collect_package") {
      const hit = evaluateSweptCheckpointTrigger({
        prevX: this._prevX,
        prevZ: this._prevZ,
        curX: ctx.entityX,
        curY: ctx.entityY,
        curZ: ctx.entityZ,
        targetX: obj.position.x,
        targetY: obj.position.y,
        targetZ: obj.position.z,
        radius: obj.radius,
        isDriving: ctx.isDriving,
        vehicleRule: obj.vehicleRule,
        speedMetersPerSec: ctx.speedMetersPerSec,
      });
      this.metrics.triggerEligible = hit;
      if (hit && this._enteredTriggerObjectiveId !== obj.id) {
        this._enteredTriggerObjectiveId = obj.id;
        this._hasPackage = true;
        this.showBanner(`Collected ${obj.itemLabel}`, "info", 2.2);
        this.completeCurrentObjective();
      }
      return;
    }

    if (obj.kind === "reach_location" || obj.kind === "drive_checkpoint") {
      const hit = evaluateSweptCheckpointTrigger({
        prevX: this._prevX,
        prevZ: this._prevZ,
        curX: ctx.entityX,
        curY: ctx.entityY,
        curZ: ctx.entityZ,
        targetX: obj.position.x,
        targetY: obj.position.y,
        targetZ: obj.position.z,
        radius: obj.radius,
        isDriving: ctx.isDriving,
        vehicleRule: obj.kind === "drive_checkpoint" ? "in_vehicle" : obj.vehicleRule,
        speedMetersPerSec: ctx.speedMetersPerSec,
        maxSpeedMetersPerSec: obj.kind === "reach_location" ? obj.maxSpeedMetersPerSec : undefined,
      });
      this.metrics.triggerEligible = hit;
      if (hit && this._enteredTriggerObjectiveId !== obj.id) {
        this._enteredTriggerObjectiveId = obj.id;
        if (obj.startsTimer && this._activeMission.timeLimitSeconds !== null && !this._timerActive) {
          this._timerActive = true;
          this._remainingSeconds = this._activeMission.timeLimitSeconds;
          this.showBanner(`Timer started (${this._activeMission.timeLimitSeconds}s)!`, "info", 2.2);
        }
        if (obj.kind === "drive_checkpoint") {
          this.events.emit({
            type: "CheckpointEntered",
            missionId: this._activeMission.id,
            checkpointIndex: obj.checkpointIndex,
            objectiveId: obj.id,
          });
          this.showBanner(
            `Checkpoint ${obj.checkpointIndex}/${obj.checkpointTotal} cleared`,
            "info",
            1.8
          );
        }
        this.completeCurrentObjective();
      }
      return;
    }

    if (obj.kind === "deliver_package") {
      const eligible = evaluateSweptCheckpointTrigger({
        prevX: this._prevX,
        prevZ: this._prevZ,
        curX: ctx.entityX,
        curY: ctx.entityY,
        curZ: ctx.entityZ,
        targetX: obj.position.x,
        targetY: obj.position.y,
        targetZ: obj.position.z,
        radius: obj.radius,
        isDriving: ctx.isDriving,
        vehicleRule: obj.vehicleRule,
        speedMetersPerSec: ctx.speedMetersPerSec,
        maxSpeedMetersPerSec: obj.maxSpeedMetersPerSec,
      });
      this.metrics.triggerEligible = eligible;
      if (eligible && !obj.requireInteract && this._enteredTriggerObjectiveId !== obj.id) {
        this._enteredTriggerObjectiveId = obj.id;
        this._hasPackage = false;
        this.completeCurrentObjective();
      }
      return;
    }

    if (obj.kind === "interact_contact" || obj.kind === "return_to_contact") {
      const dist = Math.hypot(obj.position.x - ctx.entityX, obj.position.z - ctx.entityZ);
      this.metrics.triggerEligible = !ctx.isDriving && dist <= obj.radius;
      return;
    }

    this.metrics.triggerEligible = false;
  }

  private activateObjectiveAt(index: number): void {
    const mission = this._activeMission;
    if (!mission) return;
    const obj = mission.objectives[index];
    if (!obj) return;

    this._objectiveIndex = index;
    this._enteredTriggerObjectiveId = null;

    if (
      (obj.kind === "reach_location" || obj.kind === "drive_checkpoint") &&
      obj.startsTimer &&
      mission.timeLimitSeconds !== null
    ) {
      // Timer waits cleanly until Start Gate is crossed unless explicitly active already
    }

    const visualTarget = this.toVisualTarget(obj);
    if (visualTarget) {
      this._markerVisual.setTarget(visualTarget, this._residentChunkIds.has(visualTarget.chunkId));
    } else {
      this._markerVisual.clearVisual();
    }

    this.events.emit({
      type: "ObjectiveActivated",
      missionId: mission.id,
      objectiveId: obj.id,
      index,
    });
    this.syncMetricsBaseline();
  }

  private completeCurrentObjective(): void {
    const mission = this._activeMission;
    if (!mission || this._lifecycleState !== "ACTIVE") return;
    const obj = mission.objectives[this._objectiveIndex];
    if (!obj) return;

    const completedIndex = this._objectiveIndex;
    this.events.emit({
      type: "ObjectiveCompleted",
      missionId: mission.id,
      objectiveId: obj.id,
      index: completedIndex,
    });

    const nextIndex = completedIndex + 1;
    if (nextIndex < mission.objectives.length) {
      this.activateObjectiveAt(nextIndex);
      return;
    }

    // Complete mission strictly once and grant reward via unique run token
    this._lifecycleState = "COMPLETED";
    this._activeMission = null;
    this._lastCompletedMission = mission;
    this._timerActive = false;
    this._enteredTriggerObjectiveId = null;
    this._markerVisual.clearVisual();
    this.navigation.reset();

    const granted = this.progression.grantCompletionReward(
      mission.id,
      this._runToken,
      mission.rewardCredits
    );
    this.events.emit({
      type: "MissionCompleted",
      missionId: mission.id,
      rewardCredits: granted,
    });
    if (granted > 0) {
      this.events.emit({
        type: "RewardGranted",
        missionId: mission.id,
        credits: granted,
        totalCredits: this.progression.credits,
      });
    }
    this.showBanner(`Mission Complete: ${mission.title} (+${granted} CR)`, "success", 4.0);
    this.syncMetricsBaseline();
  }

  private updateActiveObjectiveNavigation(ctx: MissionStepContext): void {
    const obj = this.currentObjective;
    if (!obj) {
      this.metrics.objectiveDistanceMeters = 0;
      this.metrics.objectiveBearingRad = 0;
      this.metrics.routeComputeMs = 0;
      this.metrics.routeWaypointsCount = 0;
      return;
    }

    let tx = ctx.entityX;
    let tz = ctx.entityZ;
    if (obj.kind !== "enter_vehicle") {
      tx = obj.position.x;
      tz = obj.position.z;
    }

    const guidance = this.navigation.update(ctx.entityX, ctx.entityZ, ctx.cameraYawRad, tx, tz);
    this.metrics.objectiveDistanceMeters = obj.kind === "enter_vehicle" ? 0 : guidance.distanceMeters;
    this.metrics.objectiveBearingRad = guidance.relativeBearingRad;
    this.metrics.routeComputeMs = guidance.routeComputeMs;
    this.metrics.routeWaypointsCount = guidance.waypointCount;
    this.syncMetricsBaseline();
  }

  private toVisualTarget(obj: MissionObjectiveDefinition): MissionVisualTarget | null {
    if (obj.kind === "enter_vehicle") return null;
    const pos = obj.position;
    const chunkId = ObjectiveNavigation.chunkIdAt(pos.x, pos.z, this.worldConfig);

    if (obj.kind === "drive_checkpoint" || obj.kind === "reach_location") {
      return {
        kind: "checkpoint",
        chunkId,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: obj.radius,
      };
    }
    if (obj.kind === "collect_package") {
      return {
        kind: "package",
        chunkId,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: obj.radius,
      };
    }
    if (obj.kind === "deliver_package") {
      return {
        kind: "delivery",
        chunkId,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: obj.radius,
      };
    }
    return {
      kind: "contact_return",
      chunkId,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: obj.radius,
    };
  }

  private syncMetricsBaseline(): void {
    const m = this.metrics;
    const active = this._activeMission;
    const obj = this.currentObjective;

    m.activeMissionId = active?.id ?? null;
    m.activeMissionTitle = active?.title ?? null;
    m.lifecycleState = this._lifecycleState;
    m.objectiveIndex = this._objectiveIndex;
    m.objectiveCount = active?.objectives.length ?? 0;
    m.objectiveId = obj?.id ?? null;
    m.objectiveInstruction =
      obj?.instruction ??
      (this._lifecycleState === "COMPLETED" && this._lastCompletedMission
        ? `Completed ${this._lastCompletedMission.title} — talk to a contact [E]`
        : this._lifecycleState === "FAILED" && this._lastMission
          ? `Failed ${this._lastMission.title} — press [K] or talk to contact to retry`
          : "Approach a glowing contact and press [E] to start a mission");
    m.objectiveProgressLabel = active
      ? obj?.kind === "drive_checkpoint"
        ? `Checkpoint ${obj.checkpointIndex} of ${obj.checkpointTotal}`
        : `Step ${this._objectiveIndex + 1} of ${active.objectives.length}`
      : this._lifecycleState === "COMPLETED"
        ? "Completed"
        : this._lifecycleState === "FAILED"
          ? "Failed"
          : "Free Roam";
    m.timerActive = this._timerActive;
    m.remainingSeconds = this._remainingSeconds;
    m.hasPackage = this._hasPackage;
    m.credits = this.progression.credits;
    m.rewardCount = this.progression.totalRewardsGranted;
  }

  private showBanner(text: string, kind: "info" | "success" | "fail", durationSec: number): void {
    this._bannerText = text;
    this._bannerKind = kind;
    this._bannerTimer = durationSec;
    this.metrics.bannerText = text;
    this.metrics.bannerKind = kind;
  }

  public dispose(): void {
    this.events.clear();
    this.interactions.reset();
    this._markerVisual.dispose();
    for (const cv of this._contactVisuals.values()) {
      cv.dispose();
    }
    this._contactVisuals.clear();
    this._residentChunkIds.clear();
  }
}
