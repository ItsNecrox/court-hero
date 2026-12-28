import type { Vec2, Vec3 } from '../types/game.ts';

export const COURT_HALF_WIDTH = 7.5; // 15m wide FIBA court
export const COURT_LENGTH = 14.0;    // Half-court length in meters
export const HOOP_POS: Vec3 = { x: 0, y: 1.575, z: 3.05 };
export const BACKBOARD_Y = 1.2;
export const THREE_PT_RADIUS = 6.75;
export const RIM_RADIUS = 0.24;
export const BALL_RADIUS = 0.125;
export const GRAVITY = 9.81;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Deterministic hash PRNG inspired by shadow-starter/studio/engine.js */
export function seededRandom(seed: number): number {
  let x = (Math.floor(seed) + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

/**
 * Two-bone inverse kinematics solver (adapted from @Nik7517 shadow-starter).
 * Given root joint, target end-effector, and bone lengths lenA & lenB,
 * returns the middle joint (elbow or knee) position.
 */
export function solveIK2Bone(
  root: Vec2,
  target: Vec2,
  lenA: number,
  lenB: number,
  bendSign = 1,
): Vec2 {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.max(1e-5, Math.abs(lenA - lenB) + 1e-4, Math.min(dist, lenA + lenB - 1e-4));
  const x0 = (lenA * lenA - lenB * lenB + clamped * clamped) / (2 * clamped);
  const y0 = Math.sqrt(Math.max(0, lenA * lenA - x0 * x0)) * Math.sign(bendSign || 1);
  const ux = dist > 1e-6 ? dx / dist : 1;
  const uy = dist > 1e-6 ? dy / dist : 0;
  return {
    x: root.x + ux * x0 - uy * y0,
    y: root.y + uy * x0 + ux * y0,
  };
}

export interface Camera25D {
  width: number;
  height: number;
  panX: number;  // logical meters offset
  panY: number;  // logical meters offset
  zoom: number;  // 1.0 = normal, >1 = dramatic zoom-in
  shakeX: number;
  shakeY: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  scale: number;
}

/**
 * Projects 3D logical court coordinates (x, y, z in meters) into 2.5D canvas pixels.
 * y = 0 is the baseline (top of court), y = 14 is half-court line (bottom of canvas).
 * z = 0 is parquet surface, z = 3.05 is rim height.
 */
export function projectCourtToScreen(point: Vec3, cam: Camera25D): ProjectedPoint {
  const w = cam.width;
  const h = cam.height;
  // Perspective depth factor: closer to viewer (higher y) => larger scale
  const normY = clamp(point.y / COURT_LENGTH, -0.25, 1.3);
  const persp = lerp(0.60, 1.24, normY) * cam.zoom;

  const horizonY = h * 0.34;
  const courtBottomY = h * 0.94;
  // Non-linear ground Y projection for realistic 3D court depth foreshortening
  const depthCurve = Math.pow(clamp((point.y + 1.2) / (COURT_LENGTH + 1.2), 0.01, 1.4), 1.18);
  const baseScreenY = lerp(horizonY, courtBottomY, depthCurve);

  // Base horizontal pixel scale per meter at y=midcourt
  const basePxPerMeter = Math.min(w / 17.5, h / 10.6);
  const pxPerMeter = basePxPerMeter * persp;

  const centerX = w * 0.5 - cam.panX * basePxPerMeter * 0.35;
  const screenX = centerX + point.x * pxPerMeter + cam.shakeX;
  const screenY =
    baseScreenY -
    cam.panY * basePxPerMeter * 0.14 -
    point.z * pxPerMeter * 0.88 +
    cam.shakeY;

  return {
    x: screenX,
    y: screenY,
    scale: pxPerMeter,
  };
}

/**
 * Inverse projection from screen pixel (sx, sy) onto the floor plane (z = 0).
 * Used for responsive mouse/touch aiming on the 2.5D court.
 */
export function screenToCourtFloor(sx: number, sy: number, cam: Camera25D): Vec2 {
  const h = cam.height;
  const w = cam.width;
  const horizonY = h * 0.34;
  const courtBottomY = h * 0.94;
  const basePxPerMeter = Math.min(w / 17.5, h / 10.6);

  const adjustedSy = sy - cam.shakeY + cam.panY * basePxPerMeter * 0.14;
  const rawT = clamp((adjustedSy - horizonY) / Math.max(1, courtBottomY - horizonY), 0.02, 1.25);
  const y = clamp(Math.pow(rawT, 1 / 1.18) * (COURT_LENGTH + 1.2) - 1.2, 0.2, COURT_LENGTH - 0.3);

  const normY = clamp(y / COURT_LENGTH, 0, 1.2);
  const persp = lerp(0.60, 1.24, normY) * cam.zoom;
  const pxPerMeter = basePxPerMeter * persp;
  const centerX = w * 0.5 - cam.panX * basePxPerMeter * 0.35;
  const x = clamp((sx - cam.shakeX - centerX) / Math.max(1, pxPerMeter), -COURT_HALF_WIDTH + 0.3, COURT_HALF_WIDTH - 0.3);

  return { x, y };
}

export function dist2D(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isThreePointer(pos: Vec2): boolean {
  const d = Math.hypot(pos.x - HOOP_POS.x, pos.y - HOOP_POS.y);
  // Corner 3 is slightly closer on FIBA/NBA courts (~6.6m)
  if (pos.y < 3.0 && Math.abs(pos.x) >= 6.45) return true;
  return d >= THREE_PT_RADIUS;
}
