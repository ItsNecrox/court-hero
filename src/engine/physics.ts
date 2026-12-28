import type { Vec2, Vec3 } from '../types/game.ts';
import { BACKBOARD_Y, BALL_RADIUS, GRAVITY, HOOP_POS, RIM_RADIUS, clamp } from './math.ts';

export type BallFlightMode = 'held' | 'pass' | 'lob' | 'shot' | 'loose' | 'dunk';

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /** Lateral curve acceleration (m/s^2) for Score! Hero curved passes & shots */
  curveAccel: Vec2;
  spin: number;
  mode: BallFlightMode;
  holderId: string | null;
  targetActorId: string | null;
  flightElapsed: number;
  flightDuration: number;
  touchedRim: boolean;
  touchedBackboard: boolean;
  scored: boolean;
  swish: boolean;
  missed: boolean;
  trail: Array<{ pos: Vec3; age: number }>;
  netWave: number;
  netVel: number;
  rimRattle: number;
}

export function createInitialBall(holderId: string | null, pos: Vec3): BallState {
  return {
    pos: { ...pos },
    vel: { x: 0, y: 0, z: 0 },
    curveAccel: { x: 0, y: 0 },
    spin: 0,
    mode: 'held',
    holderId,
    targetActorId: null,
    flightElapsed: 0,
    flightDuration: 0,
    touchedRim: false,
    touchedBackboard: false,
    scored: false,
    swish: false,
    missed: false,
    trail: [],
    netWave: 0,
    netVel: 0,
    rimRattle: 0,
  };
}

/**
 * Solves exact 3D initial velocity so a ball launched from `start` reaches `target`
 * with a clean parabolic apex height and optional lateral curve `curveOffset` (meters of bend at midpoint).
 */
export function solveBallisticVelocity(
  start: Vec3,
  target: Vec3,
  apexBoost = 1.35,
  curveOffset: Vec2 = { x: 0, y: 0 },
): { vel: Vec3; curveAccel: Vec2; flightTime: number } {
  const apexZ = Math.max(start.z, target.z) + clamp(apexBoost, 0.35, 3.6);
  const vz = Math.sqrt(2 * GRAVITY * Math.max(0.1, apexZ - start.z));
  const tUp = vz / GRAVITY;
  const tDown = Math.sqrt((2 * Math.max(0.05, apexZ - target.z)) / GRAVITY);
  const flightTime = Math.max(0.24, tUp + tDown);

  // To bend by `curveOffset` at t = T/2 while landing cleanly on `target` at t = T:
  // x(t) = x0 + vx*t + 0.5*ax*t^2  with x(T) = target.x and x(T/2) = mid + curveOffset
  // => 0.5*ax*(T/2)^2 - 0.5*(0.5*ax*T^2) = -0.125*ax*T^2 = curveOffset
  // => ax = -8 * curveOffset / T^2, vx = (dx / T) - 0.5 * ax * T
  const tSq = flightTime * flightTime;
  const ax = (-8 * clamp(curveOffset.x, -2.2, 2.2)) / tSq;
  const ay = (-8 * clamp(curveOffset.y, -2.2, 2.2)) / tSq;

  return {
    vel: {
      x: (target.x - start.x) / flightTime - 0.5 * ax * flightTime,
      y: (target.y - start.y) / flightTime - 0.5 * ay * flightTime,
      z: vz,
    },
    curveAccel: { x: ax, y: ay },
    flightTime,
  };
}

/**
 * Samples N points along a 3D curved parabolic trajectory for Score! Hero aiming preview & defender checks.
 */
export function sampleTrajectory(
  start: Vec3,
  vel: Vec3,
  duration: number,
  steps = 18,
  curveAccel: Vec2 = { x: 0, y: 0 },
): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    pts.push({
      x: start.x + vel.x * t + 0.5 * curveAccel.x * t * t,
      y: start.y + vel.y * t + 0.5 * curveAccel.y * t * t,
      z: Math.max(0.12, start.z + vel.z * t - 0.5 * GRAVITY * t * t),
    });
  }
  return pts;
}

/**
 * Extracts how much the player curved their drawn stroke (signed perpendicular deviation in meters).
 */
export function extractStrokeCurve(strokeFloorPts: Vec2[], start: Vec2, end: Vec2): Vec2 {
  if (strokeFloorPts.length < 4) return { x: 0, y: 0 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1.2) return { x: 0, y: 0 };
  // Unit perpendicular normal
  const nx = -dy / len;
  const ny = dx / len;
  let maxSigned = 0;
  for (const p of strokeFloorPts) {
    const relX = p.x - start.x;
    const relY = p.y - start.y;
    const proj = (relX * dx + relY * dy) / len;
    if (proj < len * 0.12 || proj > len * 0.88) continue;
    const perp = relX * nx + relY * ny;
    if (Math.abs(perp) > Math.abs(maxSigned)) {
      maxSigned = perp;
    }
  }
  const clampedBend = clamp(maxSigned * 0.85, -1.85, 1.85);
  if (Math.abs(clampedBend) < 0.22) return { x: 0, y: 0 };
  return { x: nx * clampedBend, y: ny * clampedBend };
}

export interface PhysicsStepCallbacks {
  onSwish?: () => void;
  onScoreRim?: () => void;
  onRimBounce?: () => void;
  onBackboard?: () => void;
  onFloorBounce?: (speed: number) => void;
}

/**
 * Advances 3D basketball physics by dt seconds with curve acceleration, backboard, rim, swish, and net spring dynamics.
 */
export function stepBallPhysics(
  ball: BallState,
  dt: number,
  callbacks: PhysicsStepCallbacks = {},
): void {
  // Elastic net spring-damper
  if (Math.abs(ball.netWave) > 0.001 || Math.abs(ball.netVel) > 0.001) {
    const springK = 140;
    const damping = 9.5;
    const acc = -springK * ball.netWave - damping * ball.netVel;
    ball.netVel += acc * dt;
    ball.netWave += ball.netVel * dt;
  } else {
    ball.netWave = 0;
    ball.netVel = 0;
  }

  if (ball.rimRattle > 0) {
    ball.rimRattle = Math.max(0, ball.rimRattle - dt * 3.2);
  }

  for (const pt of ball.trail) {
    pt.age += dt;
  }
  ball.trail = ball.trail.filter((pt) => pt.age < 0.36);

  if (ball.mode === 'held') return;

  const prevZ = ball.pos.z;
  ball.flightElapsed += dt;

  if (ball.mode === 'shot' || ball.mode === 'lob' || ball.mode === 'pass') {
    ball.trail.push({ pos: { ...ball.pos }, age: 0 });
  }

  // Apply Score! Hero curve acceleration while in active flight (stops after hitting rim/floor)
  if ((ball.mode === 'pass' || ball.mode === 'lob' || ball.mode === 'shot') && !ball.touchedRim && !ball.touchedBackboard) {
    ball.vel.x += ball.curveAccel.x * dt;
    ball.vel.y += ball.curveAccel.y * dt;
  }

  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;
  ball.vel.z -= GRAVITY * dt;
  ball.spin += dt * (11 + Math.hypot(ball.curveAccel.x, ball.curveAccel.y) * 1.4);

  // Backboard collision
  if (
    ball.pos.y - BALL_RADIUS <= BACKBOARD_Y &&
    ball.vel.y < 0 &&
    Math.abs(ball.pos.x) <= 0.96 &&
    ball.pos.z >= 2.85 &&
    ball.pos.z <= 4.15
  ) {
    ball.pos.y = BACKBOARD_Y + BALL_RADIUS;
    ball.vel.y = Math.abs(ball.vel.y) * 0.56;
    ball.vel.x *= 0.85;
    ball.vel.z *= 0.88;
    ball.curveAccel = { x: 0, y: 0 };
    ball.touchedBackboard = true;
    callbacks.onBackboard?.();
  }

  // Rim & Basket scoring check when descending near rim height
  if ((ball.mode === 'shot' || ball.mode === 'loose') && !ball.scored) {
    const dx = ball.pos.x - HOOP_POS.x;
    const dy = ball.pos.y - HOOP_POS.y;
    const horizDist = Math.hypot(dx, dy);

    if (prevZ >= HOOP_POS.z && ball.pos.z <= HOOP_POS.z && ball.vel.z < 0) {
      if (horizDist <= RIM_RADIUS - BALL_RADIUS * 0.25) {
        ball.scored = true;
        ball.swish = !ball.touchedRim && !ball.touchedBackboard && horizDist <= RIM_RADIUS * 0.60;
        ball.vel.x *= 0.28;
        ball.vel.y *= 0.28;
        ball.vel.z = Math.min(ball.vel.z, -2.4);
        ball.curveAccel = { x: 0, y: 0 };
        ball.netVel = ball.swish ? 15.0 : 10.5;
        if (ball.swish) {
          callbacks.onSwish?.();
        } else {
          ball.rimRattle = 0.65;
          callbacks.onScoreRim?.();
        }
      } else if (horizDist <= RIM_RADIUS + BALL_RADIUS * 1.15) {
        ball.touchedRim = true;
        ball.curveAccel = { x: 0, y: 0 };
        ball.rimRattle = 1.0;
        const nx = horizDist > 1e-4 ? dx / horizDist : 0;
        const ny = horizDist > 1e-4 ? dy / horizDist : 1;
        const nearInner = horizDist < RIM_RADIUS + BALL_RADIUS * 0.14 && Math.abs(ball.vel.z) < 6.9;
        if (nearInner) {
          ball.vel.x = -nx * 0.65;
          ball.vel.y = -ny * 0.65;
          ball.vel.z = 2.1;
          ball.pos.z = HOOP_POS.z + 0.06;
        } else {
          ball.vel.x = nx * (1.8 + Math.abs(ball.vel.x) * 0.35);
          ball.vel.y = ny * (2.2 + Math.abs(ball.vel.y) * 0.35);
          ball.vel.z = Math.max(2.0, Math.abs(ball.vel.z) * 0.45);
          ball.pos.z = HOOP_POS.z + 0.08;
          ball.mode = 'loose';
          ball.missed = true;
        }
        callbacks.onRimBounce?.();
      }
    }
  }

  // Floor bounce
  if (ball.pos.z <= BALL_RADIUS) {
    ball.pos.z = BALL_RADIUS;
    ball.curveAccel = { x: 0, y: 0 };
    const impactSpeed = Math.abs(ball.vel.z);
    if (impactSpeed > 0.8) {
      ball.vel.z = impactSpeed * 0.66;
      ball.vel.x *= 0.84;
      ball.vel.y *= 0.84;
      callbacks.onFloorBounce?.(impactSpeed);
    } else {
      ball.vel.z = 0;
      ball.vel.x *= 0.8;
      ball.vel.y *= 0.8;
    }
    if (ball.mode === 'shot' && !ball.scored) {
      ball.missed = true;
      ball.mode = 'loose';
    }
  }
}
