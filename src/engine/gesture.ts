import type { Vec2 } from '../types/game.ts';
import { clamp } from './math.ts';

export interface StrokeAnalysis {
  /** Straight-line displacement from stroke start to current pointer (px) */
  dragDistPx: number;
  /** Total path length traced by the pointer (px) */
  pathLengthPx: number;
  /** Signed lateral bend ratio (-1..1, positive = bends right of stroke chord, negative = bends left) */
  bendRatio: number;
  /** Maximum perpendicular deviation from start->end chord (px) */
  maxPerpPx: number;
  /** Normalized direction vector from stroke start to current pointer */
  dirX: number;
  dirY: number;
  /** Whether the stroke has clear intentional curvature (crossover / curved pass / fadeaway) */
  isCurved: boolean;
  /** Whether the stroke makes an S-curve or sharp direction change (zigzag crossover / eurostep) */
  hasZigZag: boolean;
}

/**
 * Analyzes a screen-space swipe stroke relative to its OWN start->end chord (not holder.pos!),
 * so swiping from anywhere on screen produces accurate, natural curve & direction detection.
 */
export function analyzeScreenStroke(points: Vec2[]): StrokeAnalysis {
  if (points.length < 2) {
    return {
      dragDistPx: 0,
      pathLengthPx: 0,
      bendRatio: 0,
      maxPerpPx: 0,
      dirX: 0,
      dirY: -1,
      isCurved: false,
      hasZigZag: false,
    };
  }

  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dragDistPx = Math.hypot(dx, dy);

  let pathLengthPx = 0;
  for (let i = 1; i < points.length; i++) {
    pathLengthPx += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }

  if (dragDistPx < 8) {
    return {
      dragDistPx,
      pathLengthPx,
      bendRatio: 0,
      maxPerpPx: 0,
      dirX: 0,
      dirY: -1,
      isCurved: false,
      hasZigZag: false,
    };
  }

  const ux = dx / dragDistPx;
  const uy = dy / dragDistPx;
  // Perpendicular unit vector pointing to the right of the stroke direction
  const nx = -uy;
  const ny = ux;

  let maxPos = 0;
  let maxNeg = 0;
  let maxSigned = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const rx = points[i].x - start.x;
    const ry = points[i].y - start.y;
    const proj = rx * ux + ry * uy;
    if (proj < dragDistPx * 0.08 || proj > dragDistPx * 0.92) continue;
    const perp = rx * nx + ry * ny;
    if (perp > maxPos) maxPos = perp;
    if (perp < maxNeg) maxNeg = perp;
    if (Math.abs(perp) > Math.abs(maxSigned)) maxSigned = perp;
  }

  const denom = Math.max(70, dragDistPx);
  const bendRatio = clamp(maxSigned / (denom * 0.42), -1, 1);
  const isCurved = Math.abs(maxSigned) >= 22 && Math.abs(bendRatio) >= 0.24;
  const hasZigZag = maxPos >= 16 && Math.abs(maxNeg) >= 16;

  return {
    dragDistPx,
    pathLengthPx,
    bendRatio,
    maxPerpPx: maxSigned,
    dirX: ux,
    dirY: uy,
    isCurved,
    hasZigZag,
  };
}

/**
 * Converts a screen-space stroke bend ratio into a clean court-space perpendicular curve vector (meters)
 * relative to the pass/shot line from `from` to `to`.
 */
export function screenBendToCourtCurve(
  bendRatio: number,
  from: Vec2,
  to: Vec2,
  maxMeters = 1.95,
): Vec2 {
  if (Math.abs(bendRatio) < 0.22) return { x: 0, y: 0 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1.0) return { x: 0, y: 0 };
  // Screen X+ is court X+, screen Y+ (down) is court Y+ (toward camera).
  // Perpendicular to (dx, dy) matching screen right-of-chord:
  const nx = -dy / len;
  const ny = dx / len;
  const mag = clamp(bendRatio * maxMeters, -maxMeters, maxMeters);
  return { x: nx * mag, y: ny * mag };
}

/**
 * Computes whether a swipe gesture is clearly aimed at the hoop/backboard,
 * supporting both direct touch-on-rim AND upward directional swipes (including high-arc shots above the rim!),
 * with hysteresis so the lock never flickers mid-drag.
 */
export function isSwipeTargetingHoop(params: {
  pointer: Vec2;
  strokeStart: Vec2;
  rimScreen: Vec2;
  holderScreen: Vec2;
  wasTargetingHoop: boolean;
  isFreeThrow: boolean;
  dragDistPx: number;
}): boolean {
  const { pointer, strokeStart, rimScreen, holderScreen, wasTargetingHoop, isFreeThrow, dragDistPx } = params;

  if (isFreeThrow) {
    return pointer.y < strokeStart.y - 18 || Math.hypot(pointer.x - rimScreen.x, pointer.y - rimScreen.y) < 180;
  }

  const distToRim = Math.hypot(pointer.x - rimScreen.x, pointer.y - rimScreen.y);
  const rimRadius = wasTargetingHoop ? 165 : 132;
  if (distToRim <= rimRadius) return true;

  // High-arc / bank-shot zone directly above the rim & backboard (never drops back into dribble!)
  const aboveRimHalfW = wasTargetingHoop ? 215 : 175;
  if (pointer.y <= rimScreen.y + 24 && pointer.y >= rimScreen.y - 260 && Math.abs(pointer.x - rimScreen.x) <= aboveRimHalfW) {
    return true;
  }

  // Directional Score! Hero swipe toward the rim from lower on screen (e.g. thumb flick upward toward hoop)
  if (dragDistPx >= 52 && pointer.y < strokeStart.y - 38) {
    const swX = pointer.x - strokeStart.x;
    const swY = pointer.y - strokeStart.y;
    const swLen = Math.hypot(swX, swY);
    const toRimX = rimScreen.x - strokeStart.x;
    const toRimY = rimScreen.y - strokeStart.y;
    const toRimLen = Math.hypot(toRimX, toRimY);
    if (swLen > 1 && toRimLen > 40) {
      const cosAngle = (swX * toRimX + swY * toRimY) / (swLen * toRimLen);
      const progressedTowardRim = swLen / toRimLen;
      const startedBelowHolder = strokeStart.y >= holderScreen.y - 80;
      if (cosAngle >= (wasTargetingHoop ? 0.88 : 0.935) && progressedTowardRim >= 0.42 && startedBelowHolder) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Computes whether the user dragged back near their starting anchor (cancel gesture).
 */
export function isCancelZone(params: {
  pointer: Vec2;
  strokeStart: Vec2;
  maxReachedDistPx: number;
}): boolean {
  const curDist = Math.hypot(params.pointer.x - params.strokeStart.x, params.pointer.y - params.strokeStart.y);
  // Deadzone before committing, OR pulled back to origin after starting a drag
  if (curDist < 22) return true;
  if (params.maxReachedDistPx >= 46 && curDist < 32) return true;
  return false;
}

/**
 * Smooth, rhythmic NBA 2K timing sweep that starts cleanly at 0 when the player locks onto the rim
 * and holds past the quick-swipe threshold (~0.32s).
 */
export function computeShotTimingPhase(rimHoldElapsedSec: number): {
  holdMeterActive: boolean;
  phase: number;
} {
  const QUICK_SWIPE_GRACE = 0.16;
  if (rimHoldElapsedSec < QUICK_SWIPE_GRACE) {
    return { holdMeterActive: false, phase: 0 };
  }
  const t = rimHoldElapsedSec - QUICK_SWIPE_GRACE;
  // Smooth 1.05s rise from 0 -> 1, then gentle bounce back so it's readable & fair
  const cyc = (t * 0.94) % 2;
  return {
    holdMeterActive: true,
    phase: cyc <= 1 ? cyc : 2 - cyc,
  };
}

/**
 * Detects NBA 2K25/26-inspired Rhythm / Tempo Shooting on swipe:
 * Pulling down briefly to load the jumper (>= 24px downward dip) then pushing smoothly upward
 * toward the hoop (>= 58px upward rise) awards a Rhythm Tempo boost without breaking quick swipes!
 */
export function detectRhythmTempoShot(points: Vec2[]): { isRhythmShot: boolean; tempoQuality: number } {
  if (points.length < 5) return { isRhythmShot: false, tempoQuality: 0 };
  const start = points[0];
  let deepestY = start.y;
  let deepestIdx = 0;

  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].y > deepestY) {
      deepestY = points[i].y;
      deepestIdx = i;
    }
  }

  const end = points[points.length - 1];
  const pullBackPx = deepestY - start.y;
  const pushUpPx = deepestY - end.y;
  if (deepestIdx >= 1 && deepestIdx <= points.length - 3 && pullBackPx >= 24 && pushUpPx >= 58) {
    // Straight upward alignment on the push phase rewards higher tempo quality!
    const lateralDrift = Math.abs(end.x - points[deepestIdx].x);
    const straightness = clamp(1 - lateralDrift / Math.max(90, pushUpPx * 1.15), 0.35, 1.0);
    return {
      isRhythmShot: true,
      tempoQuality: clamp(0.62 + straightness * 0.38, 0.62, 1.0),
    };
  }
  return { isRhythmShot: false, tempoQuality: 0 };
}
