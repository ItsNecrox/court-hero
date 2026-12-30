import type { ArenaStyle, CourtActor, Vec2, Vec3 } from '../types/game.ts';
import type { BallState } from './physics.ts';
import {
  BACKBOARD_Y,
  COURT_HALF_WIDTH,
  COURT_LENGTH,
  HOOP_POS,
  RIM_RADIUS,
  THREE_PT_RADIUS,
  clamp,
  lerp,
  projectCourtToScreen,
  seededRandom,
  solveIK2Bone,
  type Camera25D,
} from './math.ts';

export interface AimPreview {
  kind: 'pass' | 'bounce_pass' | 'lob' | 'shot' | 'dunk' | 'drive' | 'defend' | 'cancel';
  points: Vec3[];
  drawnStroke?: Vec2[];
  curveOffset?: Vec2;
  targetPos?: Vec2;
  targetActorId?: string;
  drivePath?: Vec2[];
  isBankShot?: boolean;
  isFadeaway?: boolean;
  isHighArc?: boolean;
  isFloater?: boolean;
  isEurostep?: boolean;
  isStepBack?: boolean;
  shotChancePct?: number;
  timingPhase?: number; // 0..1 live NBA 2K shot release timing sweep!
  timingSweetStart?: number;
  timingSweetEnd?: number;
  quality: number; // 0..1 visual confidence indicator
  label: string;
  subLabel?: string;
}

export interface FloatingCallout {
  text: string;
  subtext?: string;
  color: string;
  age: number;
  duration: number;
}

export interface RenderContextState {
  time: number;
  actors: CourtActor[];
  ball: BallState;
  aim: AimPreview | null;
  callout: FloatingCallout | null;
  crowdExcitement: number; // 0..1
  onFireStreak: number;
  homeColor: string;
  awayColor: string;
  arenaName: string;
  homeShort: string;
  awayShort: string;
  homeScore: number;
  awayScore: number;
  quarter: number;
  shotClock: number;
  camera: Camera25D;
  arenaStyle?: ArenaStyle;
  isDerby?: boolean;
  replayActive?: boolean;
  isMoneyball?: boolean;
  defenseTimingWindow?: {
    active: boolean;
    progress: number; // 0..1
    sweetStart: number;
    sweetEnd: number;
    targetPos: Vec2;
  } | null;
}

/**
 * Renders the complete 2.5D Basketball Arena with parallax depth layers,
 * varnished maple parquet, articulated 2-bone IK players, elastic net,
 * Score! Hero cut arrows & curved trajectory previews, and broadcast feedback.
 */
export function renderCourtScene(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const { width: w, height: h } = state.camera;
  ctx.save();

  // 1. Far background (Arena rafters & warm spotlights) - Depth 0.15
  drawArenaBackground(ctx, state, w, h);

  // 2. Midground tiered crowd silhouettes + Jumbotron scoreboard - Depth 0.40
  drawJumbotronAndCrowd(ctx, state, w, h);

  // 3. Hardwood Maple Parquet Court + Perspective Markings - Depth 1.0
  drawHardwoodCourt(ctx, state);

  // 4. Stanchion & Backboard support (behind hoop)
  drawBackboardAndHoopBack(ctx, state);

  // 5. Teammate Tactical Cut Arrows (Score! Hero visual cue) & Aiming Ground Indicators
  drawTeammateCutArrows(ctx, state);
  if (state.aim) {
    drawAimGroundMarkers(ctx, state);
  }

  // 6. Defense Timing Ring (when in defensive clutch stop)
  if (state.defenseTimingWindow?.active) {
    drawDefenseTimingRing(ctx, state);
  }

  // 7. Depth-sorted Actors & Ball (back to front by y)
  const renderItems: Array<{ y: number; draw: () => void }> = [];

  for (const actor of state.actors) {
    renderItems.push({
      y: actor.pos.y,
      draw: () => drawIKPlayer(ctx, actor, state),
    });
  }

  renderItems.push({
    y: state.ball.pos.y + 0.05,
    draw: () => drawBasketball(ctx, state),
  });

  renderItems.sort((a, b) => a.y - b.y);
  for (const item of renderItems) {
    item.draw();
  }

  // 8. Front of Rim & Elastic Net (draws over ball as ball drops into hoop)
  drawRimAndNetFront(ctx, state);

  // 9. Aiming Trajectory Arc (always legible above actors)
  if (state.aim && state.aim.points.length > 1) {
    drawAimTrajectory(ctx, state);
  }

  // 10. Crisp Broadcast Callout ("SWISH!", "ALLEY-OOP!", "TAPÓN!")
  if (state.callout) {
    drawCallout(ctx, state.callout, w, h);
  }

  // 11. Broadcast Slow-Motion Replay Overlay
  if (state.replayActive) {
    ctx.save();
    ctx.fillStyle = 'rgba(13, 16, 22, 0.84)';
    ctx.strokeStyle = '#e54d42';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(14, 14, 132, 26, 4);
    ctx.fill();
    ctx.stroke();

    const pulse = 0.5 + 0.5 * Math.sin(state.time * 12);
    ctx.fillStyle = `rgba(229, 77, 66, ${0.55 + 0.45 * pulse})`;
    ctx.beginPath();
    ctx.arc(28, 27, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 13px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillStyle = '#f4efe6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REPLAY · 0.4×', 40, 27);
    ctx.restore();
  }

  ctx.restore();
}

function drawArenaBackground(
  ctx: CanvasRenderingContext2D,
  state: RenderContextState,
  w: number,
  h: number,
): void {
  const style: ArenaStyle = state.arenaStyle ?? 'european';
  const horizonY = h * 0.36;
  const bg = ctx.createLinearGradient(0, 0, 0, horizonY);
  if (style === 'neighborhood') {
    bg.addColorStop(0, '#1a1714');
    bg.addColorStop(0.55, '#2a241e');
    bg.addColorStop(1, '#362e26');
  } else if (style === 'nba') {
    bg.addColorStop(0, '#07090e');
    bg.addColorStop(0.5, '#111622');
    bg.addColorStop(1, '#1b2232');
  } else {
    bg.addColorStop(0, '#0d1016');
    bg.addColorStop(0.55, '#171c26');
    bg.addColorStop(1, '#232733');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const px = -state.camera.panX * 8;

  // Neighborhood polideportivo clerestory gym windows
  if (style === 'neighborhood') {
    ctx.fillStyle = 'rgba(255, 228, 175, 0.08)';
    for (let i = 0; i < 6; i++) {
      const wx = ((i + 0.3) / 6) * w + px * 0.7;
      ctx.fillRect(wx, 14, w * 0.1, 22);
    }
  }

  // Arena roof rafters (parallax 0.15)
  ctx.strokeStyle = style === 'neighborhood' ? 'rgba(220, 175, 115, 0.08)' : 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = style === 'neighborhood' ? 3 : 2;
  for (let i = -2; i <= 6; i++) {
    const x = (i / 5) * w + px;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(w * 0.5 + (x - w * 0.5) * 0.68, horizonY * 0.55);
    ctx.stroke();
  }

  // NBA sweeping spotlight cones
  if (style === 'nba') {
    const beamOffsets = [0.16, 0.36, 0.64, 0.84];
    for (let i = 0; i < beamOffsets.length; i++) {
      const bx = beamOffsets[i] * w + px;
      const sway = Math.sin(state.time * 0.9 + i * 1.7) * 32;
      const beamGrad = ctx.createLinearGradient(bx, 0, bx + sway, horizonY * 1.2);
      beamGrad.addColorStop(0, 'rgba(255, 236, 188, 0.14)');
      beamGrad.addColorStop(1, 'rgba(255, 236, 188, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 6, 0);
      ctx.lineTo(bx + 6, 0);
      ctx.lineTo(bx + sway + 54, horizonY * 1.2);
      ctx.lineTo(bx + sway - 54, horizonY * 1.2);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Warm overhead stadium spotlights
  const spots = style === 'nba' ? [0.15, 0.38, 0.62, 0.85] : [0.22, 0.5, 0.78];
  for (const sx of spots) {
    const cx = sx * w + px * 1.1;
    const grad = ctx.createRadialGradient(cx, 12, 4, cx, 12, w * 0.24);
    grad.addColorStop(0, style === 'nba' ? 'rgba(255, 245, 215, 0.26)' : 'rgba(255, 238, 200, 0.20)');
    grad.addColorStop(0.4, 'rgba(255, 214, 150, 0.06)');
    grad.addColorStop(1, 'rgba(255, 214, 150, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - w * 0.25, 0, w * 0.5, horizonY * 1.1);
  }
}

function drawJumbotronAndCrowd(
  ctx: CanvasRenderingContext2D,
  state: RenderContextState,
  w: number,
  h: number,
): void {
  const style: ArenaStyle = state.arenaStyle ?? 'european';
  const horizonY = h * 0.34;
  const crowdParallax = -state.camera.panX * 16;

  // Tiered arena seating backdrop
  const standTop = h * 0.13;
  ctx.fillStyle = style === 'neighborhood' ? '#1c1815' : '#12151d';
  ctx.fillRect(0, standTop, w, horizonY - standTop + 14);

  // NBA Upper Deck LED Ribbon
  if (style === 'nba') {
    ctx.fillStyle = 'rgba(230, 179, 37, 0.22)';
    ctx.fillRect(0, standTop + 4, w, 3);
  }

  // Crowd silhouettes reacting to excitement & derby energy
  const rows = style === 'neighborhood' ? 2 : style === 'nba' ? 4 : 3;
  const cols = style === 'neighborhood' ? 24 : style === 'nba' ? 42 : 34;
  const exciteBoost = state.crowdExcitement + (state.isDerby ? 0.28 : 0);

  for (let r = 0; r < rows; r++) {
    const rowY = lerp(standTop + 18, horizonY - 14, r / Math.max(1, rows - 1));
    const headR = lerp(3.8, 6.0, r / Math.max(1, rows - 1)) * (w / 900);
    for (let c = -1; c <= cols; c++) {
      const seed = r * 101 + c * 17 + 7;
      const jitterX = (seededRandom(seed) - 0.5) * 8;
      const x = (c / cols) * w + jitterX + crowdParallax * (0.6 + r * 0.2);
      const jumpPhase = state.time * (5.5 + seededRandom(seed + 1) * 4) + seed;
      const bounce = exciteBoost > 0.12
        ? Math.abs(Math.sin(jumpPhase)) * Math.min(1, exciteBoost) * (7 + r * 2.6)
        : Math.sin(state.time * 1.5 + seed) * 0.7;

      const isHomeFan = seededRandom(seed + 2) > 0.35;
      ctx.fillStyle = isHomeFan
        ? (r === rows - 1 ? 'rgba(232, 93, 34, 0.34)' : 'rgba(220, 210, 195, 0.16)')
        : 'rgba(130, 145, 170, 0.14)';

      // Shoulders
      ctx.beginPath();
      ctx.arc(x, rowY - bounce + headR * 1.4, headR * 1.35, Math.PI, 0);
      ctx.fill();
      // Head
      ctx.beginPath();
      ctx.arc(x, rowY - bounce, headR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // European Cauldron / Derby animated club flags & banners in the stands
  if (style === 'european' || state.isDerby) {
    const flagSpots = state.isDerby ? [0.1, 0.22, 0.34, 0.66, 0.78, 0.9] : [0.14, 0.28, 0.72, 0.86];
    for (let i = 0; i < flagSpots.length; i++) {
      const fx = flagSpots[i] * w + crowdParallax * 0.85;
      const fy = horizonY - 22;
      const wave = Math.sin(state.time * 5.2 + i * 1.9) * 5;
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 239, 230, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(fx, fy + 10);
      ctx.lineTo(fx + wave * 0.35, fy - 18);
      ctx.stroke();

      ctx.fillStyle = i % 2 === 0 ? state.homeColor : state.awayColor;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(fx + wave * 0.35, fy - 18);
      ctx.quadraticCurveTo(fx + 14 + wave, fy - 14, fx + 22 + wave * 0.6, fy - 12);
      ctx.lineTo(fx + 20 + wave * 0.4, fy - 2);
      ctx.quadraticCurveTo(fx + 10, fy - 6, fx + wave * 0.2, fy - 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Hanging Arena Jumbotron (center top)
  const jbW = style === 'nba' ? Math.min(310, w * 0.4) : Math.min(260, w * 0.34);
  const jbH = style === 'nba' ? 48 : 44;
  const jbX = w * 0.5 - jbW * 0.5 + crowdParallax * 0.4;
  const jbY = 10;

  ctx.fillStyle = '#0c0f15';
  ctx.strokeStyle = state.isDerby
    ? '#e54d42'
    : style === 'nba'
      ? '#e6b325'
      : 'rgba(244, 239, 230, 0.22)';
  ctx.lineWidth = style === 'nba' || state.isDerby ? 2 : 1.5;
  ctx.beginPath();
  ctx.roundRect(jbX, jbY, jbW, jbH, 6);
  ctx.fill();
  ctx.stroke();

  // Scoreboard text on jumbotron
  ctx.font = '700 13px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4efe6';
  ctx.fillText(
    `${state.isDerby ? 'DERBI · ' : ''}${state.homeShort} ${state.homeScore}  ·  Q${state.quarter}  ·  ${state.awayScore} ${state.awayShort}`,
    jbX + jbW * 0.5,
    jbY + 16,
  );
  ctx.font = '600 10px "Inter", system-ui, sans-serif';
  ctx.fillStyle = state.shotClock <= 5 ? '#ff5940' : '#e6b325';
  ctx.fillText(
    `${state.arenaName.toUpperCase()}  |  POSESIÓN ${Math.max(0, Math.ceil(state.shotClock))}s`,
    jbX + jbW * 0.5,
    jbY + 32,
  );

  // Courtside LED baseline ribbon
  const leftBL = projectCourtToScreen({ x: -COURT_HALF_WIDTH - 1.5, y: -0.4, z: 0 }, state.camera);
  const rightBL = projectCourtToScreen({ x: COURT_HALF_WIDTH + 1.5, y: -0.4, z: 0 }, state.camera);
  const ribbonH = Math.max(12, h * 0.032);
  const ledGrad = ctx.createLinearGradient(leftBL.x, 0, rightBL.x, 0);
  ledGrad.addColorStop(0, '#171c26');
  ledGrad.addColorStop(0.25, state.homeColor);
  ledGrad.addColorStop(0.5, '#191f2a');
  ledGrad.addColorStop(0.75, state.homeColor);
  ledGrad.addColorStop(1, '#171c26');
  ctx.fillStyle = ledGrad;
  ctx.fillRect(0, leftBL.y - ribbonH, w, ribbonH);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, leftBL.y - ribbonH, w, 2);
}

function drawHardwoodCourt(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const cam = state.camera;
  const pTL = projectCourtToScreen({ x: -COURT_HALF_WIDTH - 1.4, y: -0.4, z: 0 }, cam);
  const pTR = projectCourtToScreen({ x: COURT_HALF_WIDTH + 1.4, y: -0.4, z: 0 }, cam);
  const pBR = projectCourtToScreen({ x: COURT_HALF_WIDTH + 2.2, y: COURT_LENGTH + 1.4, z: 0 }, cam);
  const pBL = projectCourtToScreen({ x: -COURT_HALF_WIDTH - 2.2, y: COURT_LENGTH + 1.4, z: 0 }, cam);

  // Outer dark apron around court
  ctx.fillStyle = '#1b1f27';
  ctx.beginPath();
  ctx.moveTo(0, pTL.y);
  ctx.lineTo(cam.width, pTR.y);
  ctx.lineTo(cam.width, cam.height);
  ctx.lineTo(0, cam.height);
  ctx.closePath();
  ctx.fill();

  // Apron border in home team color
  ctx.fillStyle = state.homeColor;
  ctx.globalAlpha = 0.82;
  ctx.beginPath();
  ctx.moveTo(pTL.x, pTL.y);
  ctx.lineTo(pTR.x, pTR.y);
  ctx.lineTo(pBR.x, pBR.y);
  ctx.lineTo(pBL.x, pBL.y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Inner playing floor (varnished maple hardwood)
  const cTL = projectCourtToScreen({ x: -COURT_HALF_WIDTH, y: 0, z: 0 }, cam);
  const cTR = projectCourtToScreen({ x: COURT_HALF_WIDTH, y: 0, z: 0 }, cam);
  const cBR = projectCourtToScreen({ x: COURT_HALF_WIDTH, y: COURT_LENGTH, z: 0 }, cam);
  const cBL = projectCourtToScreen({ x: -COURT_HALF_WIDTH, y: COURT_LENGTH, z: 0 }, cam);

  const floorGrad = ctx.createLinearGradient(0, cTL.y, 0, cBL.y);
  floorGrad.addColorStop(0, '#be7e3e');
  floorGrad.addColorStop(0.45, '#d49654');
  floorGrad.addColorStop(1, '#c38343');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cTL.x, cTL.y);
  ctx.lineTo(cTR.x, cTR.y);
  ctx.lineTo(cBR.x, cBR.y);
  ctx.lineTo(cBL.x, cBL.y);
  ctx.closePath();
  ctx.fillStyle = floorGrad;
  ctx.fill();
  ctx.clip();

  // Subtle maple wood plank stripes in perspective
  const plankStripes = 16;
  for (let i = 0; i < plankStripes; i++) {
    const x0 = lerp(-COURT_HALF_WIDTH, COURT_HALF_WIDTH, i / plankStripes);
    const x1 = lerp(-COURT_HALF_WIDTH, COURT_HALF_WIDTH, (i + 1) / plankStripes);
    if (i % 2 === 0) {
      const a = projectCourtToScreen({ x: x0, y: 0, z: 0 }, cam);
      const b = projectCourtToScreen({ x: x1, y: 0, z: 0 }, cam);
      const c = projectCourtToScreen({ x: x1, y: COURT_LENGTH, z: 0 }, cam);
      const d = projectCourtToScreen({ x: x0, y: COURT_LENGTH, z: 0 }, cam);
      ctx.fillStyle = 'rgba(255, 240, 210, 0.045)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Painted Key / Lane (4.9m wide, 5.8m deep)
  const kTL = projectCourtToScreen({ x: -2.45, y: 0, z: 0 }, cam);
  const kTR = projectCourtToScreen({ x: 2.45, y: 0, z: 0 }, cam);
  const kBR = projectCourtToScreen({ x: 2.45, y: 5.8, z: 0 }, cam);
  const kBL = projectCourtToScreen({ x: -2.45, y: 5.8, z: 0 }, cam);
  ctx.fillStyle = state.homeColor;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.moveTo(kTL.x, kTL.y);
  ctx.lineTo(kTR.x, kTR.y);
  ctx.lineTo(kBR.x, kBR.y);
  ctx.lineTo(kBL.x, kBL.y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Varnished arena spotlight gloss reflection
  const sheen = ctx.createRadialGradient(
    cam.width * 0.5,
    lerp(cTL.y, cBL.y, 0.42),
    20,
    cam.width * 0.5,
    lerp(cTL.y, cBL.y, 0.42),
    cam.width * 0.48,
  );
  sheen.addColorStop(0, 'rgba(255, 245, 224, 0.14)');
  sheen.addColorStop(1, 'rgba(255, 245, 224, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, cTL.y, cam.width, cBL.y - cTL.y);

  // Court crisp white markings
  ctx.strokeStyle = 'rgba(248, 244, 236, 0.88)';
  ctx.lineWidth = 2.2;

  // Outer boundary
  ctx.beginPath();
  ctx.moveTo(cTL.x, cTL.y);
  ctx.lineTo(cTR.x, cTR.y);
  ctx.lineTo(cBR.x, cBR.y);
  ctx.lineTo(cBL.x, cBL.y);
  ctx.closePath();
  ctx.stroke();

  // Key outline
  ctx.beginPath();
  ctx.moveTo(kTL.x, kTL.y);
  ctx.lineTo(kTR.x, kTR.y);
  ctx.lineTo(kBR.x, kBR.y);
  ctx.lineTo(kBL.x, kBL.y);
  ctx.closePath();
  ctx.stroke();

  // Free throw circle (radius 1.8m centered at (0, 5.8))
  drawCourtArc(ctx, cam, 0, 5.8, 1.8, 0, Math.PI, false);
  ctx.save();
  ctx.setLineDash([6, 6]);
  drawCourtArc(ctx, cam, 0, 5.8, 1.8, Math.PI, Math.PI * 2, false);
  ctx.restore();

  // Restricted area arc under basket (radius 1.25m)
  drawCourtArc(ctx, cam, HOOP_POS.x, HOOP_POS.y, 1.25, 0.1, Math.PI - 0.1, false);

  // 3-Point Arc (FIBA 6.75m with corner straightaways)
  const cornerX = 6.6;
  const cornerYEnd = HOOP_POS.y + Math.sqrt(Math.max(0.1, THREE_PT_RADIUS ** 2 - cornerX ** 2));
  const cLeft0 = projectCourtToScreen({ x: -cornerX, y: 0, z: 0 }, cam);
  const cLeft1 = projectCourtToScreen({ x: -cornerX, y: cornerYEnd, z: 0 }, cam);
  const cRight0 = projectCourtToScreen({ x: cornerX, y: 0, z: 0 }, cam);
  const cRight1 = projectCourtToScreen({ x: cornerX, y: cornerYEnd, z: 0 }, cam);

  ctx.beginPath();
  ctx.moveTo(cLeft0.x, cLeft0.y);
  ctx.lineTo(cLeft1.x, cLeft1.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cRight0.x, cRight0.y);
  ctx.lineTo(cRight1.x, cRight1.y);
  ctx.stroke();

  const startAngle = Math.atan2(cornerYEnd - HOOP_POS.y, cornerX);
  const endAngle = Math.PI - startAngle;
  drawCourtArc(ctx, cam, HOOP_POS.x, HOOP_POS.y, THREE_PT_RADIUS, startAngle, endAngle, false);

  ctx.restore();
}

function drawCourtArc(
  ctx: CanvasRenderingContext2D,
  cam: Camera25D,
  cx: number,
  cy: number,
  radius: number,
  a0: number,
  a1: number,
  close: boolean,
): void {
  const steps = 36;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps);
    const p = projectCourtToScreen(
      { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, z: 0 },
      cam,
    );
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  if (close) ctx.closePath();
  ctx.stroke();
}

function drawBackboardAndHoopBack(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const cam = state.camera;
  const rattle = Math.sin(state.time * 55) * state.ball.rimRattle * 3.5;

  // Stanchion base & neck behind baseline
  const baseFoot = projectCourtToScreen({ x: 0, y: -0.35, z: 0 }, cam);
  const poleTop = projectCourtToScreen({ x: 0, y: 0.4, z: 3.45 }, cam);
  const boardCenter = projectCourtToScreen({ x: 0, y: BACKBOARD_Y, z: 3.42 }, cam);

  ctx.strokeStyle = '#1b202b';
  ctx.lineWidth = Math.max(6, poleTop.scale * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseFoot.x, baseFoot.y);
  ctx.lineTo(poleTop.x, poleTop.y);
  ctx.lineTo(boardCenter.x, boardCenter.y + rattle * 0.3);
  ctx.stroke();

  // Tempered glass backboard (1.8m x 1.05m)
  const bbL = projectCourtToScreen({ x: -0.92, y: BACKBOARD_Y, z: 3.95 }, cam);
  const bbR = projectCourtToScreen({ x: 0.92, y: BACKBOARD_Y, z: 2.90 }, cam);
  const bw = bbR.x - bbL.x;
  const bh = bbR.y - bbL.y;

  ctx.save();
  ctx.translate(0, rattle * 0.4);
  ctx.fillStyle = 'rgba(225, 240, 255, 0.22)';
  ctx.strokeStyle = '#f4efe6';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(bbL.x, bbL.y, bw, bh, 3);
  ctx.fill();
  ctx.stroke();

  // Shooter's inner red-orange target square
  const sqW = bw * 0.34;
  const sqH = bh * 0.42;
  ctx.strokeStyle = '#e85d22';
  ctx.lineWidth = 2.1;
  ctx.strokeRect(bbL.x + (bw - sqW) * 0.5, bbL.y + bh - sqH - 4, sqW, sqH);

  // Back half of orange iron rim
  const rim = projectCourtToScreen(HOOP_POS, cam);
  const rimRx = RIM_RADIUS * rim.scale * 1.15;
  const rimRy = rimRx * 0.36;
  ctx.strokeStyle = '#d94814';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.ellipse(rim.x, rim.y + rattle * 0.6, rimRx, rimRy, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawRimAndNetFront(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const cam = state.camera;
  const rim = projectCourtToScreen(HOOP_POS, cam);
  const rattle = Math.sin(state.time * 55) * state.ball.rimRattle * 3.5;
  const rimRx = RIM_RADIUS * rim.scale * 1.15;
  const rimRy = rimRx * 0.36;
  const netH = rimRx * 1.55;
  const wave = state.ball.netWave;

  ctx.save();
  ctx.translate(0, rattle * 0.6);

  // Elastic nylon net mesh with spring-wave swish deformation!
  ctx.strokeStyle = 'rgba(248, 246, 240, 0.86)';
  ctx.lineWidth = 1.45;
  const strands = 7;
  const topPts: Vec2[] = [];
  const midPts: Vec2[] = [];
  const botPts: Vec2[] = [];
  for (let i = 0; i <= strands; i++) {
    const t = i / strands;
    const angle = lerp(0.08, Math.PI - 0.08, t);
    const tx = rim.x + Math.cos(angle) * rimRx;
    const ty = rim.y + Math.sin(angle) * rimRy;
    // Net flares out and snaps upward on swish
    const flare = 1 + clamp(wave * 0.14, -0.18, 0.42);
    const lift = clamp(wave * 3.2, -3, 11);
    const mx = rim.x + Math.cos(angle) * rimRx * 0.78 * flare + Math.sin(t * 9 + state.time * 22) * wave * 0.8;
    const my = rim.y + netH * 0.52 - lift * 0.5;
    const bx = rim.x + Math.cos(angle) * rimRx * 0.58 * flare;
    const by = rim.y + netH - lift;
    topPts.push({ x: tx, y: ty });
    midPts.push({ x: mx, y: my });
    botPts.push({ x: bx, y: by });
  }

  // Criss-cross diamond net lines
  ctx.beginPath();
  for (let i = 0; i < strands; i++) {
    ctx.moveTo(topPts[i].x, topPts[i].y);
    ctx.lineTo(midPts[i + 1].x, midPts[i + 1].y);
    ctx.lineTo(botPts[i].x, botPts[i].y);

    ctx.moveTo(topPts[i + 1].x, topPts[i + 1].y);
    ctx.lineTo(midPts[i].x, midPts[i].y);
    ctx.lineTo(botPts[i + 1].x, botPts[i + 1].y);
  }
  ctx.stroke();

  // Front half of rim
  ctx.strokeStyle = '#ff5a1f';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(rim.x, rim.y, rimRx, rimRy, 0, 0, Math.PI);
  ctx.stroke();

  ctx.restore();
}

function drawAimGroundMarkers(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const aim = state.aim;
  if (!aim || !aim.targetPos) return;
  const p = projectCourtToScreen({ x: aim.targetPos.x, y: aim.targetPos.y, z: 0.02 }, state.camera);
  const pulse = 1 + Math.sin(state.time * 9) * 0.08;
  const radius = p.scale * 0.58 * pulse;
  const color =
    aim.kind === 'lob'
      ? '#f5b82e'
      : aim.kind === 'pass'
        ? '#39d98a'
        : aim.kind === 'dunk'
          ? '#ff5a1f'
          : aim.kind === 'drive'
            ? '#52b8ff'
            : '#f5b82e';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, radius, radius * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.globalAlpha = 0.16;
  ctx.fill();
  ctx.restore();
}

function drawDefenseTimingRing(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const def = state.defenseTimingWindow;
  if (!def || !def.active) return;
  const p = projectCourtToScreen({ x: def.targetPos.x, y: def.targetPos.y, z: 1.55 }, state.camera);
  const outerR = 46;
  const currentR = lerp(outerR, 14, clamp(def.progress, 0, 1));
  const inSweet = def.progress >= def.sweetStart && def.progress <= def.sweetEnd;

  ctx.save();
  // Sweet spot zone ring
  const sweetOuter = lerp(outerR, 14, def.sweetStart);
  const sweetInner = lerp(outerR, 14, def.sweetEnd);
  ctx.strokeStyle = 'rgba(39, 201, 109, 0.55)';
  ctx.lineWidth = Math.max(4, sweetOuter - sweetInner);
  ctx.beginPath();
  ctx.arc(p.x, p.y, (sweetOuter + sweetInner) * 0.5, 0, Math.PI * 2);
  ctx.stroke();

  // Shrinking pulse ring
  ctx.strokeStyle = inSweet ? '#27c96d' : '#f4efe6';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, currentR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = '700 13px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = inSweet ? '#27c96d' : '#f4efe6';
  ctx.fillText(inSweet ? '¡PULSA AHORA!' : 'ESPERA...', p.x, p.y - outerR - 8);
  ctx.restore();
}

/**
 * Draws an articulated 2-bone IK basketball player (inspired by @Nik7517 shadow-starter).
 * Keeps planted feet grounded on parquet, bends elbows/knees naturally for shooting,
 * dribbling, defending, dunking, and celebrating.
 */
function drawIKPlayer(ctx: CanvasRenderingContext2D, actor: CourtActor, state: RenderContextState): void {
  const cam = state.camera;
  const footGround = projectCourtToScreen({ x: actor.pos.x, y: actor.pos.y, z: 0 }, cam);
  const s = footGround.scale * 0.0175; // normalized visual size factor
  const jumpPx = actor.z * footGround.scale * 0.88;

  // Soft floor shadow (shrinks slightly as player jumps higher)
  const shadowScale = clamp(1 - actor.z * 0.28, 0.45, 1);
  ctx.save();
  ctx.fillStyle = 'rgba(10, 12, 16, 0.36)';
  ctx.beginPath();
  ctx.ellipse(
    footGround.x,
    footGround.y,
    20 * s * shadowScale,
    7.5 * s * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Hero highlight ring on parquet (clean, subtle, always legible)
  if (actor.isHero) {
    ctx.strokeStyle = state.onFireStreak >= 2 ? '#ff6a1a' : '#e6b325';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(footGround.x, footGround.y, 26 * s, 10.5 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (actor.team === 'offense' && !actor.hasBall) {
    // Open teammate subtle pass-target ring
    ctx.strokeStyle = 'rgba(57, 217, 138, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(footGround.x, footGround.y, 22 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const cx = footGround.x;
  const cy = footGround.y - jumpPx;
  const f = actor.facing >= 0 ? 1 : -1;
  const t = state.time;

  // Compute dynamic IK targets for hips, shoulders, feet, and hands
  const stride = actor.pose === 'run' || actor.pose === 'dribble'
    ? Math.sin(t * 11 + actor.number)
    : 0;
  const crouch =
    actor.pose === 'defend'
      ? 9
      : actor.pose === 'dribble'
        ? 5 + Math.abs(Math.sin(t * 8)) * 2.5
        : actor.pose === 'shoot' || actor.pose === 'dunk'
          ? -3
          : 1.5;

  const hip: Vec2 = { x: cx, y: cy - (44 - crouch) * s };
  const neck: Vec2 = {
    x: cx + (actor.pose === 'run' ? f * 6 * s : actor.pose === 'dunk' ? f * 8 * s : 0),
    y: hip.y - 31 * s,
  };
  const head: Vec2 = { x: neck.x + f * 1.5 * s, y: neck.y - 13 * s };

  // Feet targets (planted when grounded, tucked/extended when jumping)
  const leftFoot: Vec2 =
    actor.z > 0.12
      ? { x: cx - 10 * s, y: cy - 4 * s }
      : { x: cx - (11 + stride * 12) * s, y: cy - Math.max(0, -stride * 5) * s };
  const rightFoot: Vec2 =
    actor.z > 0.12
      ? { x: cx + 11 * s, y: cy + 3 * s }
      : { x: cx + (11 + stride * 12) * s, y: cy - Math.max(0, stride * 5) * s };

  // Hands targets based on pose
  let backHand: Vec2;
  let frontHand: Vec2;

  if (actor.pose === 'shoot') {
    // Classic gooseneck jump-shot release!
    frontHand = { x: neck.x + f * 12 * s, y: head.y - 26 * s };
    backHand = { x: neck.x + f * 4 * s, y: head.y - 14 * s };
  } else if (actor.pose === 'dunk') {
    // Explosive overhead jam
    frontHand = { x: neck.x + f * 16 * s, y: head.y - 30 * s };
    backHand = { x: neck.x - f * 14 * s, y: neck.y + 8 * s };
  } else if (actor.pose === 'pass') {
    frontHand = { x: neck.x + f * 28 * s, y: neck.y + 4 * s };
    backHand = { x: neck.x + f * 22 * s, y: neck.y + 8 * s };
  } else if (actor.pose === 'defend' || actor.pose === 'jump_block') {
    const raise = actor.pose === 'jump_block' ? -30 * s : -14 * s;
    frontHand = { x: neck.x + f * 20 * s, y: neck.y + raise };
    backHand = { x: neck.x - f * 18 * s, y: neck.y + raise * 0.7 };
  } else if (actor.pose === 'celebrate') {
    frontHand = { x: neck.x + f * 16 * s, y: head.y - 24 * s };
    backHand = { x: neck.x - f * 16 * s, y: head.y - 22 * s };
  } else if (actor.pose === 'dribble' || actor.hasBall) {
    const dribBob = Math.sin(t * 10) * 8 * s;
    frontHand = { x: neck.x + f * 19 * s, y: hip.y + 6 * s + dribBob };
    backHand = { x: neck.x - f * 14 * s, y: hip.y - 2 * s };
  } else {
    frontHand = { x: neck.x + f * (13 - stride * 10) * s, y: hip.y + 4 * s };
    backHand = { x: neck.x - f * (12 - stride * 10) * s, y: hip.y + 4 * s };
  }

  const legLen = 24 * s;
  const armLen = 18 * s;
  const leftKnee = solveIK2Bone(hip, leftFoot, legLen, legLen, -f);
  const rightKnee = solveIK2Bone(hip, rightFoot, legLen, legLen, -f);
  const backElbow = solveIK2Bone(neck, backHand, armLen, armLen, f);
  const frontElbow = solveIK2Bone(neck, frontHand, armLen, armLen, f);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Back arm
  drawLimb(ctx, neck, backElbow, backHand, 6.2 * s, actor.skinTone);

  // Legs (skin + sneakers)
  drawLimb(ctx, hip, leftKnee, leftFoot, 7.2 * s, actor.skinTone);
  drawLimb(ctx, hip, rightKnee, rightFoot, 7.2 * s, actor.skinTone);

  // Sneakers
  ctx.strokeStyle = actor.isHero ? '#f4efe6' : '#1b1f27';
  ctx.lineWidth = 6.2 * s;
  ctx.beginPath();
  ctx.moveTo(leftFoot.x - 2 * s, leftFoot.y);
  ctx.lineTo(leftFoot.x + f * 8 * s, leftFoot.y);
  ctx.moveTo(rightFoot.x - 2 * s, rightFoot.y);
  ctx.lineTo(rightFoot.x + f * 8 * s, rightFoot.y);
  ctx.stroke();

  // Basketball Shorts
  ctx.strokeStyle = actor.jerseyColor;
  ctx.lineWidth = 13.5 * s;
  ctx.beginPath();
  ctx.moveTo(hip.x, hip.y - 2 * s);
  ctx.lineTo(lerp(hip.x, leftKnee.x, 0.55), lerp(hip.y, leftKnee.y, 0.55));
  ctx.moveTo(hip.x, hip.y - 2 * s);
  ctx.lineTo(lerp(hip.x, rightKnee.x, 0.55), lerp(hip.y, rightKnee.y, 0.55));
  ctx.stroke();

  // Torso / Jersey
  ctx.strokeStyle = actor.jerseyColor;
  ctx.lineWidth = 17.5 * s;
  ctx.beginPath();
  ctx.moveTo(hip.x, hip.y - 3 * s);
  ctx.lineTo(neck.x, neck.y + 3 * s);
  ctx.stroke();

  // Jersey trim stripe
  ctx.strokeStyle = actor.accentColor;
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.moveTo(neck.x - 7 * s, neck.y + 4 * s);
  ctx.lineTo(neck.x + 7 * s, neck.y + 4 * s);
  ctx.stroke();

  // Jersey Number
  ctx.font = `800 ${Math.max(9, Math.round(11.5 * s))}px "Barlow Condensed", system-ui, sans-serif`;
  ctx.fillStyle = getContrastInk(actor.jerseyColor);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(actor.number), lerp(hip.x, neck.x, 0.54), lerp(hip.y, neck.y, 0.54));

  // Head
  const headR = 10.5 * s;
  ctx.fillStyle = actor.skinTone;
  ctx.beginPath();
  ctx.arc(head.x, head.y, headR, 0, Math.PI * 2);
  ctx.fill();

  // Hair cap
  ctx.fillStyle = actor.hairColor;
  ctx.beginPath();
  ctx.arc(head.x - f * 1.2 * s, head.y - 2.5 * s, headR * 0.96, Math.PI * 1.05, Math.PI * 2.02);
  ctx.fill();

  // Optional headband
  if (actor.headbandColor) {
    ctx.strokeStyle = actor.headbandColor;
    ctx.lineWidth = 3.2 * s;
    ctx.beginPath();
    ctx.moveTo(head.x - headR * 0.92, head.y - 2.8 * s);
    ctx.lineTo(head.x + headR * 0.92, head.y - 2.8 * s);
    ctx.stroke();
  }

  // Front arm
  drawLimb(ctx, neck, frontElbow, frontHand, 6.6 * s, actor.skinTone);

  // Subtle hero & real teammate name tags for instant court readability
  if (actor.isHero) {
    ctx.font = '700 11px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillStyle = '#e6b325';
    ctx.textAlign = 'center';
    ctx.fillText('TÚ', head.x, head.y - headR - 8);
  } else if (actor.team === 'offense') {
    const surname = actor.name.split(' ').pop()?.toUpperCase() ?? `#${actor.number}`;
    ctx.font = '600 9.5px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(244, 239, 230, 0.78)';
    ctx.textAlign = 'center';
    ctx.fillText(`${surname} #${actor.number}`, head.x, head.y - headR - 7);
  }

  ctx.restore();
}

function drawLimb(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  mid: Vec2,
  b: Vec2,
  width: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(mid.x, mid.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function drawBasketball(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const { ball, camera } = state;

  // Motion trail (single clean focal effect — @Nik7517 rule 09)
  if (ball.trail.length > 1) {
    const isFire = state.onFireStreak >= 2 && ball.mode === 'shot';
    for (let i = 1; i < ball.trail.length; i++) {
      const a = projectCourtToScreen(ball.trail[i - 1].pos, camera);
      const b = projectCourtToScreen(ball.trail[i].pos, camera);
      const alpha = clamp(1 - ball.trail[i].age / 0.34, 0, 1);
      ctx.strokeStyle = isFire
        ? `rgba(255, 115, 25, ${alpha * 0.65})`
        : `rgba(245, 184, 46, ${alpha * 0.42})`;
      ctx.lineWidth = Math.max(2, a.scale * 0.16 * alpha);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  // Ground shadow directly beneath ball
  const ground = projectCourtToScreen({ x: ball.pos.x, y: ball.pos.y, z: 0 }, camera);
  const shFactor = clamp(1 - ball.pos.z * 0.18, 0.35, 1);
  ctx.fillStyle = `rgba(10, 12, 16, ${0.34 * shFactor})`;
  ctx.beginPath();
  ctx.ellipse(
    ground.x,
    ground.y,
    ground.scale * 0.22 * shFactor,
    ground.scale * 0.09 * shFactor,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Ball sphere in 2.5D
  const p = projectCourtToScreen(ball.pos, camera);
  const r = clamp(p.scale * 0.19, 6.5, 16);

  ctx.save();
  ctx.translate(p.x, p.y);
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.15, 0, 0, r);
  grad.addColorStop(0, '#ff8e47');
  grad.addColorStop(0.55, '#e85d22');
  grad.addColorStop(1, '#9c320b');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Classic basketball seams rotating with ball.spin
  ctx.rotate(ball.spin);
  ctx.strokeStyle = 'rgba(28, 16, 10, 0.72)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.lineTo(r, 0);
  ctx.moveTo(0, -r);
  ctx.lineTo(0, r);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-r * 0.55, 0, r * 0.72, -0.9, 0.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(r * 0.55, 0, r * 0.72, Math.PI - 0.9, Math.PI + 0.9);
  ctx.stroke();

  ctx.restore();
}

function drawTeammateCutArrows(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const cam = state.camera;
  for (const a of state.actors) {
    if (a.team !== 'offense' || a.hasBall) continue;
    const dist = Math.hypot(a.targetPos.x - a.pos.x, a.targetPos.y - a.pos.y);
    if (dist < 0.75) continue;
    const p0 = projectCourtToScreen({ x: a.pos.x, y: a.pos.y, z: 0.03 }, cam);
    const p1 = projectCourtToScreen({ x: a.targetPos.x, y: a.targetPos.y, z: 0.03 }, cam);

    ctx.save();
    ctx.strokeStyle = a.isHero ? 'rgba(230, 179, 37, 0.55)' : 'rgba(57, 217, 138, 0.42)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small arrowhead pointing toward cut destination
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const headLen = 8;
    ctx.fillStyle = a.isHero ? 'rgba(230, 179, 37, 0.72)' : 'rgba(57, 217, 138, 0.65)';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p1.x - headLen * Math.cos(ang - 0.45), p1.y - headLen * Math.sin(ang - 0.45));
    ctx.lineTo(p1.x - headLen * Math.cos(ang + 0.45), p1.y - headLen * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawAimTrajectory(ctx: CanvasRenderingContext2D, state: RenderContextState): void {
  const aim = state.aim;
  if (!aim || aim.points.length < 2) return;
  const cam = state.camera;

  const color =
    aim.kind === 'lob'
      ? '#f5b82e'
      : aim.kind === 'pass'
        ? '#39d98a'
        : aim.kind === 'dunk'
          ? '#ff5a1f'
          : aim.kind === 'drive'
            ? '#52b8ff'
            : aim.quality > 0.76
              ? '#39d98a'
              : aim.quality > 0.48
                ? '#f5b82e'
                : '#ff5940';

  ctx.save();

  // Subtle translucent Score! Hero finger-drawn path underneath the 3D arc
  if (aim.drawnStroke && aim.drawnStroke.length > 2) {
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    aim.drawnStroke.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  for (let i = 1; i < aim.points.length; i++) {
    const p = projectCourtToScreen(aim.points[i], cam);
    const t = i / aim.points.length;
    const dotR = lerp(4.8, 2.5, t);
    ctx.fillStyle = color;
    ctx.globalAlpha = lerp(0.95, 0.38, t);
    ctx.beginPath();
    ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Action pill label near midpoint of drag arc
  const mid = projectCourtToScreen(aim.points[Math.floor(aim.points.length * 0.5)], cam);
  ctx.globalAlpha = 1;
  ctx.font = '700 13px "Barlow Condensed", system-ui, sans-serif';
  const tw = ctx.measureText(aim.label).width + 18;
  ctx.fillStyle = 'rgba(13, 16, 22, 0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(mid.x - tw * 0.5, mid.y - 30, tw, 22, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(aim.label, mid.x, mid.y - 19);

  ctx.restore();
}

function drawCallout(
  ctx: CanvasRenderingContext2D,
  callout: FloatingCallout,
  w: number,
  h: number,
): void {
  const t = clamp(callout.age / callout.duration, 0, 1);
  const pop = t < 0.14 ? lerp(0.65, 1.06, t / 0.14) : t < 0.24 ? lerp(1.06, 1, (t - 0.14) / 0.1) : 1;
  const alpha = t > 0.78 ? lerp(1, 0, (t - 0.78) / 0.22) : 1;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(w * 0.5, h * 0.45 - t * 14);
  ctx.scale(pop, pop);

  ctx.font = '800 38px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(10, 12, 16, 0.88)';
  ctx.strokeText(callout.text, 0, 0);
  ctx.fillStyle = callout.color;
  ctx.fillText(callout.text, 0, 0);

  if (callout.subtext) {
    ctx.font = '600 15px "Inter", system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeText(callout.subtext, 0, 28);
    ctx.fillStyle = '#f4efe6';
    ctx.fillText(callout.subtext, 0, 28);
  }
  ctx.restore();
}

function getContrastInk(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.65 ? '#12151c' : '#f8f5ef';
}
