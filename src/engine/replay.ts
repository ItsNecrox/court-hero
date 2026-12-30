import type { CourtActor, Vec3 } from '../types/game.ts';
import type { BallState } from './physics.ts';

export interface ReplayActorSnapshot {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  facing: number;
  hasBall: boolean;
  pose: CourtActor['pose'];
}

export interface ReplaySnapshot {
  time: number;
  ballPos: Vec3;
  ballVel: Vec3;
  ballSpin: number;
  netWave: number;
  rimRattle: number;
  ballMode: BallState['mode'];
  actors: ReplayActorSnapshot[];
}

/**
 * Lightweight 30Hz Ring Buffer storing the last ~9 seconds of gameplay for instant
 * slow-motion multi-camera TV Replays (Backboard Cam / Courtside Low Cam) and WebM Highlight export.
 */
export class ReplayRecorder {
  private readonly maxFrames: number;
  private frames: ReplaySnapshot[] = [];
  private sampleAccum = 0;
  private readonly sampleInterval = 1 / 30;

  constructor(maxSeconds = 9) {
    this.maxFrames = Math.max(60, Math.round(maxSeconds * 30));
  }

  public clear(): void {
    this.frames = [];
    this.sampleAccum = 0;
  }

  public record(dt: number, time: number, actors: CourtActor[], ball: BallState): void {
    this.sampleAccum += dt;
    if (this.sampleAccum < this.sampleInterval) return;
    this.sampleAccum = 0;

    this.frames.push({
      time,
      ballPos: { ...ball.pos },
      ballVel: { ...ball.vel },
      ballSpin: ball.spin,
      netWave: ball.netWave,
      rimRattle: ball.rimRattle,
      ballMode: ball.mode,
      actors: actors.map((a) => ({
        id: a.id,
        x: a.pos.x,
        y: a.pos.y,
        vx: a.vel.x,
        vy: a.vel.y,
        z: a.z,
        facing: a.facing,
        hasBall: a.hasBall,
        pose: a.pose,
      })),
    });

    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
  }

  public getClip(lastSeconds = 2.6): ReplaySnapshot[] {
    if (this.frames.length === 0) return [];
    const count = Math.min(this.frames.length, Math.max(12, Math.round(lastSeconds * 30)));
    return this.frames.slice(this.frames.length - count);
  }

  public getFrameCount(): number {
    return this.frames.length;
  }
}

/**
 * Applies an interpolated replay snapshot onto live actor/ball objects for smooth 0.42x slow-motion playback.
 */
export function applyReplayFrame(
  clip: ReplaySnapshot[],
  normalizedProgress: number,
  actors: CourtActor[],
  ball: BallState,
): void {
  if (clip.length === 0) return;
  const fIdx = Math.max(0, Math.min(clip.length - 1, normalizedProgress * (clip.length - 1)));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(clip.length - 1, i0 + 1);
  const alpha = fIdx - i0;
  const s0 = clip[i0];
  const s1 = clip[i1];

  const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;

  ball.pos.x = lerpN(s0.ballPos.x, s1.ballPos.x, alpha);
  ball.pos.y = lerpN(s0.ballPos.y, s1.ballPos.y, alpha);
  ball.pos.z = lerpN(s0.ballPos.z, s1.ballPos.z, alpha);
  ball.vel.x = lerpN(s0.ballVel.x, s1.ballVel.x, alpha);
  ball.vel.y = lerpN(s0.ballVel.y, s1.ballVel.y, alpha);
  ball.vel.z = lerpN(s0.ballVel.z, s1.ballVel.z, alpha);
  ball.spin = lerpN(s0.ballSpin, s1.ballSpin, alpha);
  ball.netWave = lerpN(s0.netWave, s1.netWave, alpha);
  ball.rimRattle = lerpN(s0.rimRattle, s1.rimRattle, alpha);
  ball.mode = s1.ballMode;

  const map0 = new Map(s0.actors.map((a) => [a.id, a]));
  const map1 = new Map(s1.actors.map((a) => [a.id, a]));
  for (const actor of actors) {
    const a0 = map0.get(actor.id);
    const a1 = map1.get(actor.id);
    if (!a0 || !a1) continue;
    actor.pos.x = lerpN(a0.x, a1.x, alpha);
    actor.pos.y = lerpN(a0.y, a1.y, alpha);
    actor.vel.x = lerpN(a0.vx, a1.vx, alpha);
    actor.vel.y = lerpN(a0.vy, a1.vy, alpha);
    actor.z = lerpN(a0.z, a1.z, alpha);
    actor.facing = a1.facing;
    actor.hasBall = a1.hasBall;
    actor.pose = a1.pose;
  }
}

/**
 * Records the live 3D canvas stream for `durationMs` and triggers a `.webm` Highlight download in the browser!
 */
export function recordHighlightClipWebM(
  canvas: HTMLCanvasElement,
  durationMs = 2600,
  fileName = 'court-hero-highlight.webm',
): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
        resolve(false);
        return;
      }
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        resolve(true);
      };
      recorder.start();
      setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, durationMs);
    } catch {
      resolve(false);
    }
  });
}
