import * as THREE from 'three';
import type { FitType } from '../../core/domain/types';

/**
 * Shared body measurements for the Studio mannequin and every garment.
 * Units are scene metres, y=0 is the pedestal top (groups are offset by -0.9).
 * Garments are built from the same torso profile plus "ease", so they follow
 * the figure instead of floating as unrelated primitives.
 */
export const BODY = {
  /** Torso lathes are scaled on z: bodies are flatter front-to-back than side-to-side. */
  depth: 0.72,
  legX: 0.088,
  crotchY: 0.86,
  hipY: 0.95,
  waistY: 1.12,
  shoulderY: 1.4,
  neckBaseY: 1.48,
  headY: 1.64,
  headR: 0.098,
  ankleY: 0.09,
  kneeY: 0.49,
} as const;

/** Torso silhouette as [radius, y] from crotch to neck base. */
export const TORSO_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.118, 0.86],
  [0.156, 0.9],
  [0.168, 0.96],
  [0.158, 1.04],
  [0.143, 1.12],
  [0.15, 1.2],
  [0.171, 1.28],
  [0.182, 1.35],
  [0.172, 1.405],
  [0.135, 1.45],
  [0.078, 1.48],
];

export function torsoRadiusAt(y: number): number {
  const p = TORSO_PROFILE;
  if (y <= p[0][1]) return p[0][0];
  for (let i = 1; i < p.length; i++) {
    const [r1, y1] = p[i];
    const [r0, y0] = p[i - 1];
    if (y <= y1) return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
  }
  return p[p.length - 1][0];
}

/** Arm and leg joints (right side; mirror x for left). */
export const JOINTS = {
  shoulder: new THREE.Vector3(0.198, 1.39, 0),
  elbow: new THREE.Vector3(0.232, 1.125, -0.01),
  wrist: new THREE.Vector3(0.248, 0.87, 0.02),
  hip: new THREE.Vector3(BODY.legX, 0.9, 0),
  knee: new THREE.Vector3(BODY.legX - 0.002, BODY.kneeY, 0.005),
  ankle: new THREE.Vector3(BODY.legX - 0.004, BODY.ankleY, 0),
} as const;

export function mirror(v: THREE.Vector3, side: 1 | -1): THREE.Vector3 {
  return new THREE.Vector3(v.x * side, v.y, v.z);
}

export function lerpPoint(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  return a.clone().lerp(b, t);
}

/** Position + rotation that align a Y-axis primitive (cylinder/capsule) from a to b. */
export function segmentTransform(a: THREE.Vector3, b: THREE.Vector3) {
  const dir = b.clone().sub(a);
  const length = dir.length();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const position = a.clone().add(b).multiplyScalar(0.5);
  return { position, quaternion, length };
}

/** Extra radius by fit, in metres. */
export function easeForFit(fit?: FitType | string): number {
  switch (fit) {
    case 'skinny':
      return 0.004;
    case 'slim':
    case 'tailored':
      return 0.009;
    case 'relaxed':
      return 0.024;
    case 'boxy':
      return 0.032;
    case 'oversized':
      return 0.042;
    default:
      return 0.015;
  }
}

/**
 * Samples the torso profile between two heights and adds ease.
 * `flare` adds radius per metre below `flareFromY` (for coats, peplums, tunics).
 */
export function shellProfile(
  fromY: number,
  toY: number,
  ease: number,
  opts: { steps?: number; flare?: number; flareFromY?: number; boxy?: boolean } = {},
): THREE.Vector2[] {
  const steps = opts.steps ?? 14;
  const flareFromY = opts.flareFromY ?? BODY.hipY;
  const pts: THREE.Vector2[] = [];
  const chestR = torsoRadiusAt(1.33);
  for (let i = 0; i <= steps; i++) {
    const y = fromY + ((toY - fromY) * i) / steps;
    let r = torsoRadiusAt(y);
    // Boxy/oversized garments don't follow the waist: hang straight from the chest.
    if (opts.boxy && y < 1.33 && y > BODY.crotchY) r = Math.max(r, chestR * 0.97);
    r += ease;
    if (opts.flare && y < flareFromY) r += (flareFromY - y) * opts.flare;
    pts.push(new THREE.Vector2(r, y));
  }
  return pts;
}

/**
 * Lathe around Y. Lathe puts phi=0 at +z (the front), so an open front
 * (coats, blazers) is phiStart = gap/2, phiLength = 2π - gap.
 */
export function makeLathe(points: THREE.Vector2[], segments = 56, frontGap = 0): THREE.LatheGeometry {
  const geo = frontGap > 0
    ? new THREE.LatheGeometry(points, segments, frontGap / 2, Math.PI * 2 - frontGap)
    : new THREE.LatheGeometry(points, segments);
  geo.computeVertexNormals();
  return geo;
}
