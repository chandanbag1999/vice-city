import { RouteWaypoint2D } from "../navigation/ObjectiveNavigation";
import { MissionContactDefinition, MissionRuntimeMetrics } from "../missions/MissionTypes";
import { DEFAULT_WORLD_CONFIG, WorldConfig } from "../world/WorldConfig";
import { computeRoadArms, enumerateWorldChunks, getWorldWorldBounds } from "../world/WorldLayout";

export interface MinimapMarkerPoint {
  readonly x: number;
  readonly z: number;
  readonly kind: "contact" | "objective" | "vehicle";
  readonly active?: boolean;
}

/**
 * Lightweight Canvas 2D minimap backed by a pre-rendered static road grid texture
 * and throttled ~15 Hz dynamic overlay for player chevron, route polyline,
 * mission contacts, and objective beacons (zero continuous 3D render target overhead).
 */
export class Minimap {
  private readonly _wrapperEl: HTMLElement;
  private readonly _canvas: HTMLCanvasElement;
  private readonly _ctx: CanvasRenderingContext2D;
  private readonly _zoomBtn: HTMLButtonElement;
  private readonly _staticBg: HTMLCanvasElement;

  private readonly _sizePx = 144;
  private readonly _staticScalePxPerMeter = 2; // 384m -> 768px, 256m -> 512px offscreen static cache
  private readonly _bounds: ReturnType<typeof getWorldWorldBounds>;

  private _zoomMetersRadius = 115;
  private _lastDrawMs = -1000;
  private _lastCenterX = 0;
  private _lastCenterZ = 0;

  constructor(
    parentContainer: HTMLElement,
    private readonly worldConfig: WorldConfig = DEFAULT_WORLD_CONFIG
  ) {
    this._bounds = getWorldWorldBounds(worldConfig);

    this._wrapperEl = document.createElement("div");
    this._wrapperEl.className = "minimap-panel";
    this._wrapperEl.id = "minimapPanel";

    this._canvas = document.createElement("canvas");
    this._canvas.width = this._sizePx;
    this._canvas.height = this._sizePx;
    this._canvas.className = "minimap-canvas";
    this._canvas.id = "minimapCanvas";

    const ctx = this._canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Unable to acquire 2D canvas context for Minimap");
    }
    this._ctx = ctx;

    this._zoomBtn = document.createElement("button");
    this._zoomBtn.type = "button";
    this._zoomBtn.className = "minimap-zoom-btn";
    this._zoomBtn.textContent = "Zoom";
    this._zoomBtn.onclick = () => {
      this._zoomMetersRadius = this._zoomMetersRadius === 115 ? 185 : 115;
      this._lastDrawMs = -1000;
    };

    const northBadge = document.createElement("div");
    northBadge.className = "minimap-north";
    northBadge.textContent = "N";

    this._wrapperEl.append(this._canvas, northBadge, this._zoomBtn);
    parentContainer.appendChild(this._wrapperEl);

    this._staticBg = this.buildStaticMapCache();
  }

  public get zoomRadiusMeters(): number {
    return this._zoomMetersRadius;
  }

  public worldToMinimapPixel(
    wx: number,
    wz: number,
    centerX = this._lastCenterX,
    centerZ = this._lastCenterZ
  ): { x: number; y: number } {
    const scale = this._sizePx / (this._zoomMetersRadius * 2);
    return {
      x: this._sizePx * 0.5 + (wx - centerX) * scale,
      y: this._sizePx * 0.5 - (wz - centerZ) * scale,
    };
  }

  public update(
    entityX: number,
    entityZ: number,
    headingYawRad: number,
    vehicleX: number,
    vehicleZ: number,
    contacts: readonly MissionContactDefinition[],
    metrics: Readonly<MissionRuntimeMetrics>,
    routeWaypoints: readonly RouteWaypoint2D[],
    routeCount: number,
    targetX: number | null,
    targetZ: number | null,
    force = false
  ): void {
    const now = performance.now();
    if (!force && now - this._lastDrawMs < 65) return;
    this._lastDrawMs = now;
    this._lastCenterX = entityX;
    this._lastCenterZ = entityZ;

    const ctx = this._ctx;
    const size = this._sizePx;
    const radius = this._zoomMetersRadius;
    const scale = size / (radius * 2);

    ctx.fillStyle = "#0b1526";
    ctx.fillRect(0, 0, size, size);

    // Blit pre-rendered static map window aligned to world North-Up coordinates
    const bgScale = this._staticScalePxPerMeter;
    const worldToBgX = (entityX - this._bounds.minX) * bgScale;
    const worldToBgY = (this._bounds.maxZ - entityZ) * bgScale;
    const srcHalf = radius * bgScale;

    ctx.drawImage(
      this._staticBg,
      worldToBgX - srcHalf,
      worldToBgY - srcHalf,
      srcHalf * 2,
      srcHalf * 2,
      0,
      0,
      size,
      size
    );

    const toPxX = (wx: number): number => size * 0.5 + (wx - entityX) * scale;
    const toPxY = (wz: number): number => size * 0.5 - (wz - entityZ) * scale;

    // Draw logical world-route guidance line when mission is active
    if (metrics.lifecycleState === "ACTIVE" && routeCount >= 2 && targetX !== null && targetZ !== null) {
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < routeCount; i++) {
        const wp = routeWaypoints[i]!;
        const px = toPxX(wp.x);
        const py = toPxY(wp.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Draw personal vehicle square icon
    const vx = toPxX(vehicleX);
    const vy = toPxY(vehicleZ);
    ctx.fillStyle = "#e11d48";
    ctx.fillRect(vx - 3, vy - 3, 6, 6);

    // Draw persistent mission contacts
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i]!;
      const cx = toPxX(c.position.x);
      const cy = toPxY(c.position.z);
      ctx.fillStyle = c.shirtColorHex;
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw active objective marker beacon
    if (metrics.lifecycleState === "ACTIVE" && targetX !== null && targetZ !== null) {
      const tx = toPxX(targetX);
      const ty = toPxY(targetZ);
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(tx, ty, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Draw player arrow centered on minimap
    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.rotate(headingYawRad);
    ctx.fillStyle = "#38bdf8";
    ctx.strokeStyle = "#090d16";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private buildStaticMapCache(): HTMLCanvasElement {
    const w = this._bounds.widthMeters * this._staticScalePxPerMeter;
    const h = this._bounds.depthMeters * this._staticScalePxPerMeter;
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const ctx = off.getContext("2d");
    if (!ctx) return off;

    ctx.fillStyle = "#111c30";
    ctx.fillRect(0, 0, w, h);

    const s = this._staticScalePxPerMeter;
    const cs = this.worldConfig.chunkSize;
    const half = this.worldConfig.chunkHalfSize;
    const toBgX = (wx: number): number => (wx - this._bounds.minX) * s;
    const toBgY = (wz: number): number => (this._bounds.maxZ - wz) * s;

    const coords = enumerateWorldChunks(this.worldConfig);
    for (const c of coords) {
      const ox = c.x * cs;
      const oz = c.z * cs;
      const arms = computeRoadArms(c.x, c.z, this.worldConfig);

      // Sidewalk block fill
      ctx.fillStyle = "#293548";
      ctx.fillRect(toBgX(ox - half) + 1, toBgY(oz + half) + 1, cs * s - 2, cs * s - 2);

      // Roads (9m wide strips)
      ctx.fillStyle = "#475569";
      const zMin = arms.south ? oz - half : oz - 4.5;
      const zMax = arms.north ? oz + half : oz + 4.5;
      ctx.fillRect(toBgX(ox - 4.5), toBgY(zMax), 9 * s, (zMax - zMin) * s);

      const xMin = arms.west ? ox - half : ox - 4.5;
      const xMax = arms.east ? ox + half : ox + 4.5;
      ctx.fillRect(toBgX(xMin), toBgY(oz + 4.5), (xMax - xMin) * s, 9 * s);
    }

    return off;
  }

  public dispose(): void {
    this._wrapperEl.remove();
  }
}
