import type { CourtActor, Vec2, Vec3 } from '../types/game.ts';
import { BACKBOARD_Y, BALL_RADIUS, COURT_HALF_WIDTH, COURT_LENGTH, GRAVITY, HOOP_POS, RIM_RADIUS, clamp } from './math.ts';

export const FIXED_PHYSICS_DT = 1 / 120;

export type BallFlightMode = 'held' | 'pass' | 'bounce_pass' | 'lob' | 'shot' | 'loose' | 'dunk';

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /** Lateral curve acceleration (m/s^2) for Score! Hero curved passes & shots */
  curveAccel: Vec2;
  spin: number;
  /** Authentic basketball backspin (0..2.5): softens rim/glass contact for realistic shooter's roll! */
  backspin?: number;
  mode: BallFlightMode;
  holderId: string | null;
  targetActorId: string | null;
  flightElapsed: number;
  flightDuration: number;
  touchedRim: boolean;
  touchedBackboard: boolean;
  bouncedOnFloor: boolean;
  rimBounces: number;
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
    backspin: 1.0,
    mode: 'held',
    holderId,
    targetActorId: null,
    flightElapsed: 0,
    flightDuration: 0,
    touchedRim: false,
    touchedBackboard: false,
    bouncedOnFloor: false,
    rimBounces: 0,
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

  const tSq = flightTime * flightTime;
  const ax = (-8 * clamp(curveOffset.x, -2.4, 2.4)) / tSq;
  const ay = (-8 * clamp(curveOffset.y, -2.4, 2.4)) / tSq;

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
 * Solves exact 2-segment hardwood bounce-pass velocity: ball snaps downward to the maple floor
 * at ~60% distance and rebounds cleanly into the receiver's pocket, slipping under defender arms!
 */
export function solveBouncePassVelocity(
  start: Vec3,
  target: Vec3,
): { vel: Vec3; flightTime: number; bounceTime: number; bouncePoint: Vec2 } {
  const dist = Math.max(1.2, Math.hypot(target.x - start.x, target.y - start.y));
  const flightTime = clamp(dist / 10.8, 0.34, 0.72);
  const bounceRatio = 0.60;
  const bounceTime = flightTime * bounceRatio;
  const bouncePoint: Vec2 = {
    x: start.x + (target.x - start.x) * bounceRatio,
    y: start.y + (target.y - start.y) * bounceRatio,
  };
  // Solve vz so z(bounceTime) = BALL_RADIUS: start.z + vz*t1 - 0.5*g*t1^2 = BALL_RADIUS
  const vz = (BALL_RADIUS - start.z + 0.5 * GRAVITY * bounceTime * bounceTime) / bounceTime;
  return {
    vel: {
      x: (target.x - start.x) / flightTime,
      y: (target.y - start.y) / flightTime,
      z: vz,
    },
    flightTime,
    bounceTime,
    bouncePoint,
  };
}

/**
 * Samples a realistic 2-segment bounce-pass trajectory (down to hardwood, rebound up into hands).
 */
export function sampleBouncePassTrajectory(
  start: Vec3,
  vel: Vec3,
  duration: number,
  steps = 18,
): Vec3[] {
  const pts: Vec3[] = [];
  let px = start.x;
  let py = start.y;
  let pz = start.z;
  let vx = vel.x;
  let vy = vel.y;
  let vz = vel.z;
  const dt = duration / steps;
  pts.push({ x: px, y: py, z: pz });
  for (let i = 1; i <= steps; i++) {
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    vz -= GRAVITY * dt;
    if (pz <= BALL_RADIUS && vz < 0) {
      pz = BALL_RADIUS;
      vz = Math.abs(vz) * 0.78;
    }
    pts.push({ x: px, y: py, z: Math.max(BALL_RADIUS, pz) });
  }
  return pts;
}

/**
 * Solves a realistic glass bank-shot trajectory aiming off the backboard target box into the rim!
 */
export function solveBankShotVelocity(
  start: Vec3,
  targetHoop: Vec3,
  arcBoost = 1.65,
): { vel: Vec3; curveAccel: Vec2; flightTime: number; bankPoint: Vec3 } {
  const sideSign = start.x >= 0 ? 1 : -1;
  const lateralRatio = clamp(Math.abs(start.x) / 6.0, 0.15, 0.9);
  const bankPoint: Vec3 = {
    x: targetHoop.x + sideSign * (0.14 + lateralRatio * 0.16),
    y: BACKBOARD_Y + BALL_RADIUS + 0.02,
    z: HOOP_POS.z + 0.42,
  };
  // Mirror target across backboard so post-glass restitution drops cleanly into the hoop!
  const virtualTarget: Vec3 = {
    x: targetHoop.x + (bankPoint.x - targetHoop.x) * 1.15,
    y: BACKBOARD_Y - (HOOP_POS.y - BACKBOARD_Y) * 0.58,
    z: HOOP_POS.z + 0.12,
  };
  const solved = solveBallisticVelocity(start, virtualTarget, arcBoost);
  return { ...solved, bankPoint };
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
  const nx = -dy / len;
  const ny = dx / len;
  let maxSigned = 0;
  for (const p of strokeFloorPts) {
    const relX = p.x - start.x;
    const relY = p.y - start.y;
    const proj = (relX * dx + relY * dy) / len;
    if (proj < len * 0.10 || proj > len * 0.90) continue;
    const perp = relX * nx + relY * ny;
    if (Math.abs(perp) > Math.abs(maxSigned)) {
      maxSigned = perp;
    }
  }
  const clampedBend = clamp(maxSigned * 0.92, -2.15, 2.15);
  if (Math.abs(clampedBend) < 0.20) return { x: 0, y: 0 };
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
 * Advances 3D basketball physics using 120Hz fixed sub-stepping for tunnel-free rim/glass contacts,
 * backspin shooter's roll, curve acceleration, bounce passes, and net spring dynamics.
 */
export function stepBallPhysics(
  ball: BallState,
  dt: number,
  callbacks: PhysicsStepCallbacks = {},
): void {
  const safeTotal = clamp(dt, 0.0005, 0.08);
  const subSteps = Math.max(1, Math.min(8, Math.ceil(safeTotal / FIXED_PHYSICS_DT)));
  const subDt = safeTotal / subSteps;

  // Trail ages once per frame (not per substep) to keep trail density smooth across refresh rates
  for (const pt of ball.trail) {
    pt.age += safeTotal;
  }
  ball.trail = ball.trail.filter((pt) => pt.age < 0.42);
  if (
    ball.mode === 'shot' ||
    ball.mode === 'lob' ||
    ball.mode === 'pass' ||
    ball.mode === 'bounce_pass'
  ) {
    ball.trail.push({ pos: { ...ball.pos }, age: 0 });
  }

  for (let s = 0; s < subSteps; s++) {
    stepBallPhysicsSubstep(ball, subDt, callbacks);
  }
}

function stepBallPhysicsSubstep(
  ball: BallState,
  dt: number,
  callbacks: PhysicsStepCallbacks,
): void {
  // Elastic net spring-damper
  if (Math.abs(ball.netWave) > 0.001 || Math.abs(ball.netVel) > 0.001) {
    const springK = 145;
    const damping = 9.0;
    const acc = -springK * ball.netWave - damping * ball.netVel;
    ball.netVel += acc * dt;
    ball.netWave += ball.netVel * dt;
  } else {
    ball.netWave = 0;
    ball.netVel = 0;
  }

  if (ball.rimRattle > 0) {
    ball.rimRattle = Math.max(0, ball.rimRattle - dt * 3.0);
  }

  if (ball.mode === 'held') return;

  const prevZ = ball.pos.z;
  ball.flightElapsed += dt;

  // Apply Score! Hero curve acceleration while in active flight (stops after hitting rim/floor)
  if (
    (ball.mode === 'pass' || ball.mode === 'lob' || ball.mode === 'shot') &&
    !ball.touchedRim &&
    !ball.touchedBackboard
  ) {
    ball.vel.x += ball.curveAccel.x * dt;
    ball.vel.y += ball.curveAccel.y * dt;
  }

  const backspin = ball.backspin ?? 1.0;
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;
  ball.vel.z -= GRAVITY * dt;
  ball.spin += dt * (11 + backspin * 4.5 + Math.hypot(ball.curveAccel.x, ball.curveAccel.y) * 1.6);

  // Tempered Glass Backboard Collision (realistic glass bank-shot restitution & deadened backspin!)
  if (
    ball.pos.y - BALL_RADIUS <= BACKBOARD_Y &&
    ball.vel.y < 0 &&
    Math.abs(ball.pos.x) <= 0.96 &&
    ball.pos.z >= 2.82 &&
    ball.pos.z <= 4.12
  ) {
    ball.pos.y = BACKBOARD_Y + BALL_RADIUS;
    const spinSoften = clamp(1 - backspin * 0.12, 0.76, 1.05);
    const inTargetBox = Math.abs(ball.pos.x) <= 0.34 && ball.pos.z >= 3.12 && ball.pos.z <= 3.76;
    if (inTargetBox && ball.mode === 'shot') {
      const toHoopX = HOOP_POS.x - ball.pos.x;
      const toHoopY = HOOP_POS.y - ball.pos.y;
      ball.vel.x = toHoopX * 1.9 + ball.vel.x * 0.25 * spinSoften;
      ball.vel.y = Math.max(0.65, toHoopY * 2.1);
      ball.vel.z = Math.min(ball.vel.z * 0.55, -0.45);
    } else {
      ball.vel.y = Math.abs(ball.vel.y) * 0.54 * spinSoften;
      ball.vel.x *= 0.82 * spinSoften;
      ball.vel.z *= 0.86;
    }
    ball.curveAccel = { x: 0, y: 0 };
    ball.touchedBackboard = true;
    callbacks.onBackboard?.();
  }

  // Rim & Basket scoring check when descending near rim height (with realistic backspin shooter's roll!)
  if ((ball.mode === 'shot' || ball.mode === 'loose') && !ball.scored) {
    const dx = ball.pos.x - HOOP_POS.x;
    const dy = ball.pos.y - HOOP_POS.y;
    const horizDist = Math.hypot(dx, dy);

    if (prevZ >= HOOP_POS.z && ball.pos.z <= HOOP_POS.z && ball.vel.z < 0) {
      if (horizDist <= RIM_RADIUS - BALL_RADIUS * 0.22) {
        ball.scored = true;
        ball.swish = !ball.touchedRim && !ball.touchedBackboard && horizDist <= RIM_RADIUS * 0.62;
        ball.vel.x *= 0.24;
        ball.vel.y *= 0.24;
        ball.vel.z = Math.min(ball.vel.z, -2.5);
        ball.curveAccel = { x: 0, y: 0 };
        ball.netVel = ball.swish ? 16.5 : 11.4;
        if (ball.swish) {
          callbacks.onSwish?.();
        } else {
          ball.rimRattle = 0.7;
          callbacks.onScoreRim?.();
        }
      } else if (horizDist <= RIM_RADIUS + BALL_RADIUS * 1.18) {
        ball.touchedRim = true;
        ball.rimBounces += 1;
        ball.curveAccel = { x: 0, y: 0 };
        ball.rimRattle = 1.0;
        const nx = horizDist > 1e-4 ? dx / horizDist : 0;
        const ny = horizDist > 1e-4 ? dy / horizDist : 1;
        // Authentic NBA shooter's roll: high backspin + soft arc grips the iron and drops inward!
        const softTouch = Math.abs(ball.vel.z) < 7.2 + backspin * 0.65;
        const innerMargin = BALL_RADIUS * (0.20 + clamp(backspin - 0.8, 0, 1.2) * 0.08);
        const nearInner = horizDist < RIM_RADIUS + innerMargin && softTouch && ball.rimBounces <= 2;
        if (nearInner) {
          const pullStrength = ball.rimBounces === 1 ? 0.88 : 1.08;
          ball.vel.x = -nx * pullStrength;
          ball.vel.y = -ny * pullStrength;
          ball.vel.z = ball.rimBounces === 1 ? 2.15 : 1.48;
          ball.pos.z = HOOP_POS.z + 0.06;
        } else {
          const rest = clamp(1.0 - backspin * 0.10, 0.78, 1.05);
          ball.vel.x = nx * (1.85 + Math.abs(ball.vel.x) * 0.36) * rest;
          ball.vel.y = ny * (2.25 + Math.abs(ball.vel.y) * 0.36) * rest;
          ball.vel.z = Math.max(2.1, Math.abs(ball.vel.z) * 0.46 * rest);
          ball.pos.z = HOOP_POS.z + 0.08;
          ball.mode = 'loose';
          ball.missed = true;
        }
        callbacks.onRimBounce?.();
      }
    }
  }

  // Floor bounce (handles both live bounce passes and loose rebounds!)
  if (ball.pos.z <= BALL_RADIUS) {
    ball.pos.z = BALL_RADIUS;
    ball.curveAccel = { x: 0, y: 0 };
    const impactSpeed = Math.abs(ball.vel.z);
    if (ball.mode === 'bounce_pass' && !ball.bouncedOnFloor) {
      ball.bouncedOnFloor = true;
      ball.vel.z = Math.max(3.6, impactSpeed * 0.78);
      callbacks.onFloorBounce?.(Math.max(4.5, impactSpeed));
    } else if (impactSpeed > 0.8) {
      ball.vel.z = impactSpeed * 0.68;
      ball.vel.x *= 0.85;
      ball.vel.y *= 0.85;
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

/**
 * Physical body-to-body separation solver so players never ghost through each other
 * on drives, low-post seals, or Pick & Roll screens.
 * Screener players have heavy effective mass so defenders must physically fight around them!
 */
export function resolvePlayerCollisions(actors: CourtActor[]): void {
  const minRadius = 0.68;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (a.z > 0.55) continue; // airborne dunkers clear ground collisions
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j];
      if (b.z > 0.55) continue;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= minRadius || dist < 1e-4) continue;

      const overlap = minRadius - dist;
      const nx = dx / dist;
      const ny = dy / dist;

      // Planted screeners and ball-handlers hold their ground more strongly
      const massA = (a.pose === 'screen' || a.isScreener) && a.team === 'offense' ? 4.0 : a.hasBall ? 1.45 : 1.0;
      const massB = (b.pose === 'screen' || b.isScreener) && b.team === 'offense' ? 4.0 : b.hasBall ? 1.45 : 1.0;
      const invTotal = 1 / (massA + massB);
      const pushA = overlap * (massB * invTotal);
      const pushB = overlap * (massA * invTotal);

      a.pos.x = clamp(a.pos.x - nx * pushA, -COURT_HALF_WIDTH + 0.45, COURT_HALF_WIDTH - 0.45);
      a.pos.y = clamp(a.pos.y - ny * pushA, 0.85, COURT_LENGTH - 0.6);
      b.pos.x = clamp(b.pos.x + nx * pushB, -COURT_HALF_WIDTH + 0.45, COURT_HALF_WIDTH - 0.45);
      b.pos.y = clamp(b.pos.y + ny * pushB, 0.85, COURT_LENGTH - 0.6);
    }
  }
}
