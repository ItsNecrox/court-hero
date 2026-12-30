import { describe, expect, it } from 'vitest';
import {
  HOOP_POS,
  isThreePointer,
  projectCourtToScreen,
  screenToCourtFloor,
  solveIK2Bone,
  type Camera25D,
} from '../engine/math.ts';
import {
  createInitialBall,
  extractStrokeCurve,
  sampleBouncePassTrajectory,
  sampleTrajectory,
  solveBallisticVelocity,
  solveBankShotVelocity,
  solveBouncePassVelocity,
  stepBallPhysics,
} from '../engine/physics.ts';

describe('2.5D Math & IK Engine', () => {
  it('preserves exact bone lengths in 2-bone IK solver', () => {
    const root = { x: 100, y: 100 };
    const target = { x: 140, y: 120 };
    const lenA = 30;
    const lenB = 30;
    const mid = solveIK2Bone(root, target, lenA, lenB, 1);

    const d1 = Math.hypot(mid.x - root.x, mid.y - root.y);
    const d2 = Math.hypot(target.x - mid.x, target.y - mid.y);
    expect(d1).toBeCloseTo(lenA, 2);
    expect(d2).toBeCloseTo(lenB, 2);
  });

  it('round-trips court floor projection accurately', () => {
    const cam: Camera25D = { width: 960, height: 600, panX: 0, panY: 0, zoom: 1, shakeX: 0, shakeY: 0 };
    const orig = { x: 2.4, y: 6.8 };
    const screen = projectCourtToScreen({ x: orig.x, y: orig.y, z: 0 }, cam);
    const back = screenToCourtFloor(screen.x, screen.y, cam);
    expect(back.x).toBeCloseTo(orig.x, 1);
    expect(back.y).toBeCloseTo(orig.y, 1);
  });

  it('correctly identifies 3-point vs 2-point floor positions', () => {
    expect(isThreePointer({ x: 0, y: 5.8 })).toBe(false);
    expect(isThreePointer({ x: 0, y: 8.6 })).toBe(true);
    expect(isThreePointer({ x: 6.55, y: 2.0 })).toBe(true);
  });
});

describe('3D Basketball Flight, Curve & Rim Physics', () => {
  it('detects a clean SWISH when ballistic shot targets hoop center', () => {
    const start = { x: 0, y: 6.2, z: 2.0 };
    const { vel, curveAccel, flightTime } = solveBallisticVelocity(start, HOOP_POS, 1.85);
    const ball = createInitialBall(null, start);
    ball.mode = 'shot';
    ball.vel = vel;
    ball.curveAccel = curveAccel;
    ball.flightDuration = flightTime;

    let swished = false;
    for (let i = 0; i < 160; i++) {
      stepBallPhysics(ball, 1 / 60, {
        onSwish: () => {
          swished = true;
        },
      });
    }

    expect(ball.scored).toBe(true);
    expect(ball.swish).toBe(true);
    expect(swished).toBe(true);
    expect(Math.abs(ball.netVel) > 0 || Math.abs(ball.netWave) > 0).toBe(true);
  });

  it('bends curved passes at midpoint while still landing accurately on target', () => {
    const start = { x: -3.0, y: 8.0, z: 1.5 };
    const target = { x: 3.0, y: 4.0, z: 1.4 };
    const curveOffset = { x: 1.2, y: 0.6 };
    const { vel, curveAccel, flightTime } = solveBallisticVelocity(start, target, 0.5, curveOffset);
    const pts = sampleTrajectory(start, vel, flightTime, 20, curveAccel);

    const mid = pts[10];
    const end = pts[20];
    expect(mid.x).toBeCloseTo(0 + curveOffset.x, 1);
    expect(end.x).toBeCloseTo(target.x, 1);
    expect(end.y).toBeCloseTo(target.y, 1);
  });

  it('extracts lateral bend from a curved hand-drawn stroke', () => {
    const start = { x: -3, y: 8 };
    const end = { x: 3, y: 4 };
    const stroke = [
      start,
      { x: -1.5, y: 8.2 },
      { x: 0.4, y: 7.8 },
      { x: 2.0, y: 6.1 },
      end,
    ];
    const bend = extractStrokeCurve(stroke, start, end);
    expect(Math.hypot(bend.x, bend.y)).toBeGreaterThan(0.5);
  });

  it('registers a miss when shot is aimed far off rim center', () => {
    const start = { x: 0, y: 6.2, z: 2.0 };
    const wideTarget = { x: HOOP_POS.x + 1.1, y: HOOP_POS.y, z: HOOP_POS.z };
    const { vel, curveAccel, flightTime } = solveBallisticVelocity(start, wideTarget, 1.5);
    const ball = createInitialBall(null, start);
    ball.mode = 'shot';
    ball.vel = vel;
    ball.curveAccel = curveAccel;
    ball.flightDuration = flightTime;

    for (let i = 0; i < 200; i++) {
      stepBallPhysics(ball, 1 / 60);
    }

    expect(ball.scored).toBe(false);
    expect(ball.missed).toBe(true);
  });

  it('solves a hardwood bounce pass that rebounds off the floor and reaches the receiver', () => {
    const start = { x: -2.2, y: 7.5, z: 1.35 };
    const target = { x: 2.0, y: 4.5, z: 1.25 };
    const solved = solveBouncePassVelocity(start, target);
    const preview = sampleBouncePassTrajectory(start, solved.vel, solved.flightTime, 24);
    expect(preview.some((p) => p.z <= 0.25)).toBe(true);

    const ball = createInitialBall(null, start);
    ball.mode = 'bounce_pass';
    ball.vel = { ...solved.vel };
    ball.flightDuration = solved.flightTime;

    let bounced = false;
    const steps = Math.ceil(solved.flightTime * 60);
    for (let i = 0; i < steps; i++) {
      stepBallPhysics(ball, 1 / 60, {
        onFloorBounce: () => {
          bounced = true;
        },
      });
    }

    expect(bounced).toBe(true);
    expect(ball.bouncedOnFloor).toBe(true);
    expect(Math.hypot(ball.pos.x - target.x, ball.pos.y - target.y)).toBeLessThan(0.45);
  });

  it('solves a glass bank shot from the 45-degree wing that kisses the backboard and scores', () => {
    const start = { x: 3.0, y: 4.8, z: 2.0 };
    const solved = solveBankShotVelocity(start, HOOP_POS, 0.15);
    const ball = createInitialBall(null, start);
    ball.mode = 'shot';
    ball.vel = { ...solved.vel };
    ball.curveAccel = solved.curveAccel;
    ball.flightDuration = solved.flightTime;

    for (let i = 0; i < 180; i++) {
      stepBallPhysics(ball, 1 / 60);
    }

    expect(ball.touchedBackboard).toBe(true);
    expect(ball.scored).toBe(true);
  });
});

import {
  analyzeScreenStroke,
  computeShotTimingPhase,
  isCancelZone,
  isSwipeTargetingHoop,
  screenBendToCourtCurve,
} from '../engine/gesture.ts';

describe('Score! Hero Swipe Gesture Engine', () => {
  it('detects curved vs straight strokes accurately regardless of start position', () => {
    const straight = analyzeScreenStroke([
      { x: 400, y: 600 },
      { x: 450, y: 500 },
      { x: 500, y: 400 },
      { x: 550, y: 300 },
    ]);
    expect(straight.isCurved).toBe(false);
    expect(Math.abs(straight.bendRatio)).toBeLessThan(0.1);

    const curved = analyzeScreenStroke([
      { x: 400, y: 600 },
      { x: 485, y: 520 },
      { x: 530, y: 420 },
      { x: 490, y: 320 },
      { x: 420, y: 240 },
    ]);
    expect(curved.isCurved).toBe(true);
    expect(Math.abs(curved.bendRatio)).toBeGreaterThan(0.35);

    const courtBend = screenBendToCourtCurve(curved.bendRatio, { x: -2, y: 8 }, { x: 2, y: 4 });
    expect(Math.hypot(courtBend.x, courtBend.y)).toBeGreaterThan(0.5);
  });

  it('keeps high-arc shots above the rim locked to hoop without dropping back into dribble', () => {
    const rim = { x: 640, y: 220 };
    const holder = { x: 520, y: 560 };
    const highPointer = { x: 660, y: 90 }; // 130px above rim!
    expect(
      isSwipeTargetingHoop({
        pointer: highPointer,
        strokeStart: holder,
        rimScreen: rim,
        holderScreen: holder,
        wasTargetingHoop: false,
        isFreeThrow: false,
        dragDistPx: 490,
      }),
    ).toBe(true);
  });

  it('recognizes deadzone and pull-back cancel gestures cleanly', () => {
    expect(isCancelZone({ pointer: { x: 305, y: 504 }, strokeStart: { x: 300, y: 500 }, maxReachedDistPx: 8 })).toBe(true);
    expect(isCancelZone({ pointer: { x: 315, y: 510 }, strokeStart: { x: 300, y: 500 }, maxReachedDistPx: 140 })).toBe(true);
    expect(isCancelZone({ pointer: { x: 420, y: 350 }, strokeStart: { x: 300, y: 500 }, maxReachedDistPx: 192 })).toBe(false);
  });

  it('supports dual-mode shooting: quick Score! Hero swipe (<0.16s) and smooth Hold-to-Green meter', () => {
    const quick = computeShotTimingPhase(0.10);
    expect(quick.holdMeterActive).toBe(false);

    const holdMid = computeShotTimingPhase(0.16 + 0.72 / 0.94);
    expect(holdMid.holdMeterActive).toBe(true);
    expect(holdMid.phase).toBeGreaterThan(0.65);
    expect(holdMid.phase).toBeLessThan(0.8);
  });
});

