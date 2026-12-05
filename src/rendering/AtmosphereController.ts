import { Color3 } from "@babylonjs/core/Maths/math.color";

interface AtmosphereKeyframe {
  readonly hour: number;
  readonly zenith: readonly [number, number, number];
  readonly midSky: readonly [number, number, number];
  readonly horizon: readonly [number, number, number];
  readonly fog: readonly [number, number, number];
  readonly sunDiffuse: readonly [number, number, number];
  readonly sunIntensity: number;
  readonly ambientSky: readonly [number, number, number];
  readonly ambientGround: readonly [number, number, number];
  readonly ambientIntensity: number;
  readonly starIntensity: number;
  readonly sunDiscColor: readonly [number, number, number];
}

const KEYFRAMES: readonly AtmosphereKeyframe[] = [
  {
    // Midnight (visible deep indigo night — roads, curbs & pedestrians stay clearly readable)
    hour: 0.0,
    zenith: [0.04, 0.06, 0.14],
    midSky: [0.07, 0.11, 0.22],
    horizon: [0.11, 0.15, 0.27],
    fog: [0.08, 0.12, 0.21],
    sunDiffuse: [0.56, 0.68, 0.96],
    sunIntensity: 0.34,
    ambientSky: [0.22, 0.28, 0.45],
    ambientGround: [0.10, 0.11, 0.16],
    ambientIntensity: 0.42,
    starIntensity: 1.0,
    sunDiscColor: [0.85, 0.90, 1.0],
  },
  {
    // Pre-dawn cool coastal tint
    hour: 5.2,
    zenith: [0.08, 0.13, 0.26],
    midSky: [0.18, 0.22, 0.36],
    horizon: [0.34, 0.28, 0.40],
    fog: [0.26, 0.25, 0.36],
    sunDiffuse: [0.76, 0.68, 0.85],
    sunIntensity: 0.40,
    ambientSky: [0.34, 0.38, 0.56],
    ambientGround: [0.14, 0.13, 0.17],
    ambientIntensity: 0.46,
    starIntensity: 0.55,
    sunDiscColor: [0.95, 0.80, 0.72],
  },
  {
    // Warm golden-coral Sunrise / Morning
    hour: 7.2,
    zenith: [0.24, 0.52, 0.86],
    midSky: [0.54, 0.72, 0.92],
    horizon: [0.96, 0.76, 0.58],
    fog: [0.78, 0.74, 0.74],
    sunDiffuse: [1.0, 0.86, 0.68],
    sunIntensity: 0.98,
    ambientSky: [0.70, 0.76, 0.88],
    ambientGround: [0.24, 0.20, 0.18],
    ambientIntensity: 0.50,
    starIntensity: 0.0,
    sunDiscColor: [1.0, 0.85, 0.58],
  },
  {
    // Bright crisp Retro-Coastal Midday
    hour: 12.5,
    zenith: [0.18, 0.52, 0.88],
    midSky: [0.46, 0.72, 0.96],
    horizon: [0.72, 0.86, 0.97],
    fog: [0.66, 0.80, 0.94],
    sunDiffuse: [1.0, 0.96, 0.88],
    sunIntensity: 1.15,
    ambientSky: [0.76, 0.86, 0.98],
    ambientGround: [0.26, 0.23, 0.20],
    ambientIntensity: 0.52,
    starIntensity: 0.0,
    sunDiscColor: [1.0, 0.97, 0.88],
  },
  {
    // Warm Afternoon
    hour: 16.5,
    zenith: [0.22, 0.50, 0.85],
    midSky: [0.52, 0.72, 0.92],
    horizon: [0.84, 0.80, 0.76],
    fog: [0.74, 0.77, 0.84],
    sunDiffuse: [1.0, 0.90, 0.76],
    sunIntensity: 1.06,
    ambientSky: [0.74, 0.80, 0.92],
    ambientGround: [0.25, 0.21, 0.19],
    ambientIntensity: 0.50,
    starIntensity: 0.0,
    sunDiscColor: [1.0, 0.90, 0.70],
  },
  {
    // Synthwave Retro Coastal Sunset (orange horizon into violet zenith)
    hour: 18.25,
    zenith: [0.24, 0.22, 0.48],
    midSky: [0.66, 0.36, 0.50],
    horizon: [0.98, 0.56, 0.34],
    fog: [0.78, 0.50, 0.44],
    sunDiffuse: [1.0, 0.66, 0.42],
    sunIntensity: 0.86,
    ambientSky: [0.72, 0.48, 0.62],
    ambientGround: [0.22, 0.16, 0.18],
    ambientIntensity: 0.48,
    starIntensity: 0.18,
    sunDiscColor: [1.0, 0.58, 0.30],
  },
  {
    // Dusk / Neon Twilight
    hour: 19.6,
    zenith: [0.06, 0.09, 0.22],
    midSky: [0.16, 0.16, 0.36],
    horizon: [0.34, 0.20, 0.38],
    fog: [0.16, 0.15, 0.27],
    sunDiffuse: [0.58, 0.64, 0.92],
    sunIntensity: 0.38,
    ambientSky: [0.28, 0.30, 0.50],
    ambientGround: [0.11, 0.11, 0.16],
    ambientIntensity: 0.44,
    starIntensity: 0.82,
    sunDiscColor: [0.85, 0.88, 1.0],
  },
  {
    hour: 24.0,
    zenith: [0.04, 0.06, 0.14],
    midSky: [0.07, 0.11, 0.22],
    horizon: [0.11, 0.15, 0.27],
    fog: [0.08, 0.12, 0.21],
    sunDiffuse: [0.56, 0.68, 0.96],
    sunIntensity: 0.34,
    ambientSky: [0.22, 0.28, 0.45],
    ambientGround: [0.10, 0.11, 0.16],
    ambientIntensity: 0.42,
    starIntensity: 1.0,
    sunDiscColor: [0.85, 0.90, 1.0],
  },
];

/**
 * Computes interpolated atmospheric sky, fog, sun/moon, and ambient lighting state
 * from simulation time of day using reusable pre-allocated Color3 objects.
 */
export class AtmosphereController {
  readonly skyZenith = new Color3();
  readonly skyMid = new Color3();
  readonly skyHorizon = new Color3();
  readonly fogColor = new Color3();
  readonly sunDiffuse = new Color3();
  readonly ambientSky = new Color3();
  readonly ambientGround = new Color3();
  readonly sunDiscColor = new Color3();

  sunIntensity = 1.1;
  ambientIntensity = 0.52;
  starIntensity = 0.0;

  private lerpColor(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    t: number,
    out: Color3
  ): void {
    out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }

  public evaluate(hours: number): void {
    const h = ((hours % 24) + 24) % 24;
    let k0 = KEYFRAMES[0]!;
    let k1 = KEYFRAMES[KEYFRAMES.length - 1]!;
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      const a = KEYFRAMES[i]!;
      const b = KEYFRAMES[i + 1]!;
      if (h >= a.hour && h <= b.hour) {
        k0 = a;
        k1 = b;
        break;
      }
    }
    const span = Math.max(0.0001, k1.hour - k0.hour);
    const t = Math.max(0, Math.min(1, (h - k0.hour) / span));

    this.lerpColor(k0.zenith, k1.zenith, t, this.skyZenith);
    this.lerpColor(k0.midSky, k1.midSky, t, this.skyMid);
    this.lerpColor(k0.horizon, k1.horizon, t, this.skyHorizon);
    this.lerpColor(k0.fog, k1.fog, t, this.fogColor);
    this.lerpColor(k0.sunDiffuse, k1.sunDiffuse, t, this.sunDiffuse);
    this.lerpColor(k0.ambientSky, k1.ambientSky, t, this.ambientSky);
    this.lerpColor(k0.ambientGround, k1.ambientGround, t, this.ambientGround);
    this.lerpColor(k0.sunDiscColor, k1.sunDiscColor, t, this.sunDiscColor);

    this.sunIntensity = k0.sunIntensity + (k1.sunIntensity - k0.sunIntensity) * t;
    this.ambientIntensity = k0.ambientIntensity + (k1.ambientIntensity - k0.ambientIntensity) * t;
    this.starIntensity = k0.starIntensity + (k1.starIntensity - k0.starIntensity) * t;
  }
}
