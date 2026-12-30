import type { CareerState, CourtActor, Vec2, Vec3 } from '../types/game.ts';
import { getTeamInCareer } from '../data/leagues.ts';
import { audio } from '../engine/audio.ts';
import {
  HOOP_POS,
  clamp,
  dist2D,
  lerp,
  projectCourtToScreen,
  screenToCourtFloor,
  type Camera25D,
} from '../engine/math.ts';
import {
  createInitialBall,
  resolvePlayerCollisions,
  sampleTrajectory,
  solveBallisticVelocity,
  stepBallPhysics,
  type BallState,
} from '../engine/physics.ts';
import {
  analyzeScreenStroke,
  computeShotTimingPhase,
  isCancelZone,
  isSwipeTargetingHoop,
  screenBendToCourtCurve,
} from '../engine/gesture.ts';
import type { AimPreview, FloatingCallout } from '../engine/renderer.ts';
import { CourtStage3D } from '../engine/scene3d.ts';
import { loadGameSettings, triggerHaptic } from '../sim/settings.ts';

/**
 * Outdoor Sunset Streetball 3v3 Pickup Game (Play to 7 points, 1s & 2s, zero energy cost!)
 * Showcases the golden-hour outdoor court, chain-link urban fences, 3v3 spacing & Verlet cloth net!
 */
export function renderStreetball3v3View(
  root: HTMLElement,
  career: CareerState,
  onFinish: (won: boolean, rewardCash: number, summary: string) => void,
  onExit: () => void,
): () => void {
  const { team } = getTeamInCareer(career, career.teamId);
  const settings = loadGameSettings();

  let myScore = 0;
  let oppScore = 0;
  const targetScore = 7;

  root.innerHTML = `
    <main class="match-fullscreen">
      <div class="canvas-container match-fullscreen-stage" id="sb-stage-wrap"></div>
      <header class="match-float-top">
        <div class="scorebug-glass">
          <span class="team-pill"><span class="dot" style="background:#f59e0b"></span>🌅 STREETBALL 3v3</span>
          <strong class="score-num" id="sb-my-score">0</strong>
          <span class="score-sep">—</span>
          <strong class="score-num" id="sb-opp-score">0</strong>
          <span class="meta-pill">A ${targetScore} PTS (1s y 2s)</span>
        </div>
        <div class="match-float-actions">
          <button type="button" id="sb-exit" class="hud-pill-btn">Volver al Hub</button>
        </div>
      </header>
      <div class="match-float-bottom">
        <div class="play-banner-glass">
          <div>
            <h2 id="sb-title">Cancha Callejera · Atardecer Urbano</h2>
            <p id="sb-desc">Partido callejero 3 contra 3 sin coste de energía. Anota de 1 (dentro) o de 2 (triple) hasta llegar a ${targetScore}. ¡Si ganas cobras +\$600 y +500 fans!</p>
          </div>
          <span class="bonus-tag" id="sb-tag">PREMIO: +\$600 · +500 FANS</span>
        </div>
      </div>
    </main>
  `;

  const wrap = root.querySelector('#sb-stage-wrap') as HTMLElement;
  const myScoreEl = root.querySelector('#sb-my-score') as HTMLElement;
  const oppScoreEl = root.querySelector('#sb-opp-score') as HTMLElement;
  const exitBtn = root.querySelector('#sb-exit') as HTMLButtonElement;

  const stage = new CourtStage3D(wrap, {
    homeColor: '#f59e0b',
    awayColor: '#38bdf8',
    homeShort: '3V3',
    arenaStyle: 'streetball',
    isDerby: false,
    cameraMode: 'score_hero',
    graphicsQuality: settings.graphicsQuality,
  });
  const canvas = stage.getInputCanvas();
  const camera: Camera25D = { width: 800, height: 500, panX: 0, panY: 0, zoom: 1, shakeX: 0, shakeY: 0 };

  const toScreen = (pos: Vec3): Vec2 => {
    if (stage.isWebGLActive()) {
      const p = stage.projectWorldToScreen(pos.x, pos.y, pos.z);
      return { x: p.x, y: p.y };
    }
    return projectCourtToScreen(pos, camera);
  };
  const toFloor = (pt: Vec2): Vec2 => {
    if (stage.isWebGLActive()) {
      const r = canvas.getBoundingClientRect();
      return stage.screenToCourtFloor(r.left + pt.x, r.top + pt.y);
    }
    return screenToCourtFloor(pt.x, pt.y, camera);
  };

  let actors: CourtActor[] = [];
  let ball: BallState = createInitialBall('hero', { x: 0, y: 7.4, z: 1.0 });
  let aim: AimPreview | null = null;
  let callout: FloatingCallout | null = null;
  let dragging = false;
  let strokePts: Vec2[] = [];
  let lastPtr: Vec2 | null = null;
  let rimHoldElapsed = 0;
  let maxDragDistPx = 0;
  let wasTargetingHoop = false;
  let driveTarget: Vec2 | null = null;
  let roundDone = false;
  let holdTimer = 0;
  let lastShotWasTwo = false;
  let roundNum = 0;

  function setupPossession(): void {
    roundNum++;
    roundDone = false;
    holdTimer = 0;
    dragging = false;
    aim = null;
    driveTarget = null;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    wasTargetingHoop = false;
    const side = roundNum % 2 === 0 ? 1 : -1;

    actors = [
      {
        id: 'hero',
        name: career.player.name,
        number: career.player.number,
        team: 'offense',
        isHero: true,
        position: career.player.position,
        shotStyle: career.shotStyle ?? 'classic',
        pos: { x: 0.4 * side, y: 7.9 },
        vel: { x: 0, y: 0 },
        targetPos: { x: 0.4 * side, y: 7.9 },
        z: 0,
        vz: 0,
        facing: -side,
        hasBall: true,
        pose: 'dribble',
        poseTimer: 0,
        skinTone: career.player.appearance.skinTone,
        hairColor: career.player.appearance.hairColor,
        headbandColor: career.visualGear?.headbandColor ?? '#f59e0b',
        jerseyColor: '#18181b',
        accentColor: '#f59e0b',
        shoePrimary: career.signatureShoe?.primaryColor ?? '#f59e0b',
        shoeAccent: career.signatureShoe?.accentColor ?? '#ffffff',
        sleeveColor: career.visualGear?.sleeveColor,
        speed: 4.2,
        cutDelay: 0,
        skillRating: career.player.ovr,
      },
      {
        id: 'sb_mate_1',
        name: 'Kiko Street',
        number: 3,
        team: 'offense',
        isHero: false,
        position: 'SG',
        pos: { x: -4.4 * side, y: 6.2 },
        vel: { x: 0, y: 0 },
        targetPos: { x: -5.6 * side, y: 3.1 },
        z: 0,
        vz: 0,
        facing: side,
        hasBall: false,
        pose: 'run',
        poseTimer: 0,
        skinTone: '#b07249',
        hairColor: '#111111',
        headbandColor: '#f59e0b',
        jerseyColor: '#18181b',
        accentColor: '#f59e0b',
        speed: 3.6,
        cutDelay: 0.15,
        skillRating: 78,
      },
      {
        id: 'sb_mate_2',
        name: 'Big Tone',
        number: 34,
        team: 'offense',
        isHero: false,
        position: 'C',
        pos: { x: 3.2 * side, y: 4.6 },
        vel: { x: 0, y: 0 },
        targetPos: { x: 1.4 * side, y: 2.3 },
        z: 0,
        vz: 0,
        facing: -side,
        hasBall: false,
        pose: 'run',
        poseTimer: 0,
        skinTone: '#7c4b2b',
        hairColor: '#111111',
        headbandColor: null,
        jerseyColor: '#18181b',
        accentColor: '#f59e0b',
        speed: 3.2,
        cutDelay: 0.25,
        skillRating: 80,
      },
      {
        id: 'sb_def_1',
        name: 'Rucker Ace',
        number: 1,
        team: 'defense',
        isHero: false,
        position: 'PG',
        pos: { x: 0.3 * side, y: 6.0 },
        vel: { x: 0, y: 0 },
        targetPos: { x: 0.3 * side, y: 5.5 },
        z: 0,
        vz: 0,
        facing: side,
        hasBall: false,
        pose: 'defend',
        poseTimer: 0,
        skinTone: '#8f5936',
        hairColor: '#141414',
        headbandColor: '#38bdf8',
        jerseyColor: '#f8fafc',
        accentColor: '#0284c7',
        speed: 3.1,
        cutDelay: 0,
        skillRating: 76,
      },
      {
        id: 'sb_def_2',
        name: 'Venice Guard',
        number: 8,
        team: 'defense',
        isHero: false,
        position: 'SF',
        pos: { x: -3.2 * side, y: 4.8 },
        vel: { x: 0, y: 0 },
        targetPos: { x: -3.9 * side, y: 3.6 },
        z: 0,
        vz: 0,
        facing: side,
        hasBall: false,
        pose: 'defend',
        poseTimer: 0,
        skinTone: '#e5b38c',
        hairColor: '#3d281a',
        headbandColor: null,
        jerseyColor: '#f8fafc',
        accentColor: '#0284c7',
        speed: 3.0,
        cutDelay: 0,
        skillRating: 74,
      },
      {
        id: 'sb_def_3',
        name: 'Tower',
        number: 50,
        team: 'defense',
        isHero: false,
        position: 'C',
        pos: { x: 1.5 * side, y: 3.1 },
        vel: { x: 0, y: 0 },
        targetPos: { x: 0.9 * side, y: 2.6 },
        z: 0,
        vz: 0,
        facing: -side,
        hasBall: false,
        pose: 'defend',
        poseTimer: 0,
        skinTone: '#6b3e22',
        hairColor: '#111111',
        headbandColor: null,
        jerseyColor: '#f8fafc',
        accentColor: '#0284c7',
        speed: 2.6,
        cutDelay: 0,
        skillRating: 77,
      },
    ];
    ball = createInitialBall('hero', { x: actors[0].pos.x + 0.34, y: actors[0].pos.y, z: 1.0 });
  }

  function computeAim(ptr: Vec2): AimPreview | null {
    if (roundDone || ball.mode !== 'held' || !ball.holderId) return null;
    const holder = actors.find((a) => a.id === ball.holderId);
    if (!holder) return null;
    const strokeStart = strokePts[0] ?? ptr;
    const stats = analyzeScreenStroke(strokePts);
    maxDragDistPx = Math.max(maxDragDistPx, stats.dragDistPx);
    if (isCancelZone({ pointer: ptr, strokeStart, maxReachedDistPx: maxDragDistPx })) {
      wasTargetingHoop = false;
      rimHoldElapsed = 0;
      return maxDragDistPx >= 46
        ? {
            kind: 'cancel',
            points: [{ x: holder.pos.x, y: holder.pos.y, z: 1.4 }, { x: holder.pos.x, y: holder.pos.y, z: 1.45 }],
            drawnStroke: [...strokePts],
            quality: 0.45,
            label: '✕ SUELTA PARA CANCELAR',
          }
        : null;
    }

    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.85 };
    const rimScr = toScreen(HOOP_POS);
    const holderScr = toScreen({ x: holder.pos.x, y: holder.pos.y, z: 1.15 });

    // Check pass to open streetball teammate
    for (const mate of actors) {
      if (mate.team !== 'offense' || mate.id === holder.id) continue;
      const ms = toScreen({ x: mate.pos.x, y: mate.pos.y, z: 1.1 });
      if (Math.hypot(ptr.x - ms.x, ptr.y - ms.y) < 88) {
        wasTargetingHoop = false;
        rimHoldElapsed = 0;
        const curveOffset = screenBendToCourtCurve(stats.bendRatio, holder.pos, mate.pos, 1.8);
        const solved = solveBallisticVelocity(startBall, { x: mate.pos.x, y: mate.pos.y, z: 1.35 }, 0.48, curveOffset);
        return {
          kind: 'pass',
          points: sampleTrajectory(startBall, solved.vel, solved.flightTime, 16, solved.curveAccel),
          drawnStroke: [...strokePts],
          curveOffset,
          targetActorId: mate.id,
          targetPos: { ...mate.pos },
          quality: 0.94,
          label: `PASE CALLEJERO A ${mate.name.toUpperCase()}`,
        };
      }
    }

    // Check shot
    if (
      isSwipeTargetingHoop({
        pointer: ptr,
        strokeStart,
        rimScreen: rimScr,
        holderScreen: holderScr,
        wasTargetingHoop,
        isFreeThrow: false,
        dragDistPx: stats.dragDistPx,
      })
    ) {
      wasTargetingHoop = true;
      const timing = computeShotTimingPhase(rimHoldElapsed);
      const sweetStart = 0.54;
      const sweetEnd = 0.88;
      const inGreen = timing.holdMeterActive && timing.phase >= sweetStart && timing.phase <= sweetEnd;
      const isTwo = dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) >= 6.4;
      const solved = solveBallisticVelocity(startBall, HOOP_POS, isTwo ? 2.15 : 1.85);
      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, solved.vel, solved.flightTime, 18, solved.curveAccel),
        drawnStroke: [...strokePts],
        targetPos: { x: HOOP_POS.x, y: HOOP_POS.y },
        timingPhase: timing.holdMeterActive ? timing.phase : undefined,
        timingSweetStart: timing.holdMeterActive ? sweetStart : undefined,
        timingSweetEnd: timing.holdMeterActive ? sweetEnd : undefined,
        quality: inGreen ? 0.98 : 0.82,
        label: isTwo ? 'TIRO DE 2 PTS (STREETBALL)' : 'TIRO DE 1 PT',
        subLabel: inGreen ? '¡SUELTA EN VERDE!' : 'Suelta rápido o mantén para verde',
      };
    }

    wasTargetingHoop = false;
    rimHoldElapsed = 0;
    const floorTgt = toFloor(ptr);
    const dest: Vec2 = { x: clamp(floorTgt.x, -6.4, 6.4), y: clamp(floorTgt.y, 1.8, 12.0) };
    if (dist2D(holder.pos, dest) > 0.75) {
      const pts: Vec3[] = [];
      for (let i = 0; i <= 8; i++) {
        pts.push({ x: lerp(holder.pos.x, dest.x, i / 8), y: lerp(holder.pos.y, dest.y, i / 8), z: 0.14 });
      }
      return {
        kind: 'drive',
        points: pts,
        drawnStroke: [...strokePts],
        targetPos: dest,
        quality: 0.92,
        label: 'CROSSOVER CALLEJERO',
      };
    }
    return null;
  }

  const getCoords = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: PointerEvent) => {
    audio.unlock();
    if (roundDone || ball.mode !== 'held') return;
    dragging = true;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    wasTargetingHoop = false;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    lastPtr = pt;
    strokePts = [pt];
    aim = computeAim(pt);
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const pt = getCoords(e);
    lastPtr = pt;
    strokePts.push(pt);
    aim = computeAim(pt);
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const pt = getCoords(e);
    lastPtr = null;
    const chosen = computeAim(pt);
    aim = null;
    strokePts = [];
    if (!chosen || chosen.kind === 'cancel' || !ball.holderId) return;
    const holder = actors.find((a) => a.id === ball.holderId)!;
    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.9 };

    if (chosen.kind === 'drive' && chosen.targetPos) {
      driveTarget = { ...chosen.targetPos };
      audio.squeak();
      audio.bounce(0.75);
      stage.triggerJuice('crossover', { x: holder.pos.x, y: holder.pos.y, z: 0.1 });
      return;
    }
    if (chosen.kind === 'pass' && chosen.targetActorId) {
      const mate = actors.find((a) => a.id === chosen.targetActorId)!;
      const solved = solveBallisticVelocity(startBall, { x: mate.pos.x, y: mate.pos.y, z: 1.35 }, 0.48, chosen.curveOffset);
      holder.hasBall = false;
      holder.pose = 'pass';
      ball.mode = 'pass';
      ball.holderId = null;
      ball.targetActorId = mate.id;
      ball.pos = { ...startBall };
      ball.vel = solved.vel;
      ball.curveAccel = solved.curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = solved.flightTime;
      audio.pass();
      return;
    }
    if (chosen.kind === 'shot') {
      const inGreen =
        typeof chosen.timingPhase === 'number' &&
        chosen.timingPhase >= (chosen.timingSweetStart ?? 0.54) &&
        chosen.timingPhase <= (chosen.timingSweetEnd ?? 0.88);
      lastShotWasTwo = dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) >= 6.4;
      const jitter = inGreen ? 0.03 : 0.11;
      const target: Vec3 = {
        x: HOOP_POS.x + (Math.random() * 2 - 1) * jitter,
        y: HOOP_POS.y + (Math.random() * 2 - 1) * jitter * 0.8,
        z: HOOP_POS.z,
      };
      const solved = solveBallisticVelocity(startBall, target, lastShotWasTwo ? 2.15 : 1.85);
      holder.hasBall = false;
      holder.pose = 'shoot';
      holder.vz = 2.9;
      ball.mode = 'shot';
      ball.holderId = null;
      ball.pos = { ...startBall };
      ball.vel = solved.vel;
      ball.curveAccel = solved.curveAccel;
      ball.backspin = inGreen ? 1.8 : 1.1;
      ball.flightElapsed = 0;
      ball.flightDuration = solved.flightTime;
      ball.scored = false;
      ball.missed = false;
      ball.swish = false;
      ball.touchedRim = false;
      ball.touchedBackboard = false;
      if (inGreen) {
        audio.greenRelease();
        stage.setShotTrailAccent('green');
      } else {
        stage.setShotTrailAccent('normal');
      }
      audio.pass();
    }
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  exitBtn.addEventListener('click', () => {
    alive = false;
    stage.dispose();
    onExit();
  });

  let alive = true;
  let rafId = 0;
  let lastNow = performance.now();
  let t = 0;

  function frame(now: number): void {
    if (!alive) return;
    const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;
    t += dt;

    const r = wrap.getBoundingClientRect();
    camera.width = Math.max(320, Math.round(r.width));
    camera.height = Math.max(240, Math.round(r.height));

    if (dragging && lastPtr && !roundDone) {
      if (wasTargetingHoop) rimHoldElapsed += dt;
      aim = computeAim(lastPtr);
    }

    if (callout) {
      callout.age += dt;
      if (callout.age >= callout.duration) callout = null;
    }

    const holder = actors.find((a) => a.id === ball.holderId) ?? null;

    if (roundDone) {
      holdTimer -= dt;
      stepBallPhysics(ball, dt);
      if (holdTimer <= 0) {
        if (myScore >= targetScore || oppScore >= targetScore) {
          const won = myScore >= targetScore;
          alive = false;
          stage.dispose();
          onFinish(
            won,
            won ? 600 : 120,
            won
              ? `🌅 ¡REY DE LA CANCHA! Ganaste el Streetball 3v3 (${myScore}-${oppScore}) y cobras +\$600 + 500 fans.`
              : `Streetball 3v3 finalizado (${myScore}-${oppScore}). ¡Vuelve a retarles cuando quieras!`,
          );
          return;
        }
        setupPossession();
      }
    } else {
      const simDt = dragging ? dt * 0.14 : dt;
      if (driveTarget && holder) {
        const d = dist2D(holder.pos, driveTarget);
        if (d < 0.22) driveTarget = null;
        else {
          const st = Math.min(d, holder.speed * 1.35 * simDt);
          holder.pos.x += ((driveTarget.x - holder.pos.x) / d) * st;
          holder.pos.y += ((driveTarget.y - holder.pos.y) / d) * st;
        }
      }
      for (const a of actors) {
        if (a.team === 'offense' && !a.hasBall) {
          const d = dist2D(a.pos, a.targetPos);
          if (d > 0.18) {
            const st = Math.min(d, a.speed * simDt);
            a.pos.x += ((a.targetPos.x - a.pos.x) / d) * st;
            a.pos.y += ((a.targetPos.y - a.pos.y) / d) * st;
          }
        } else if (a.team === 'defense' && holder) {
          const tgt = dist2D(a.pos, holder.pos) < 3.5 ? holder.pos : a.targetPos;
          const d = dist2D(a.pos, tgt);
          if (d > 0.65) {
            const st = Math.min(d, a.speed * 0.72 * simDt);
            a.pos.x += ((tgt.x - a.pos.x) / d) * st;
            a.pos.y += ((tgt.y - a.pos.y) / d) * st;
          }
        }
      }
      resolvePlayerCollisions(actors);

      if (ball.mode === 'held' && holder) {
        ball.pos = { x: holder.pos.x + 0.34, y: holder.pos.y + 0.08, z: 0.22 + Math.abs(Math.sin(t * 7)) * 0.78 };
      } else {
        stepBallPhysics(ball, dt, {
          onSwish: () => {
            audio.swish();
            stage.triggerJuice('green_swish', { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z });
          },
          onScoreRim: () => audio.rimClank(0.6),
          onRimBounce: () => audio.rimClank(0.85),
          onBackboard: () => audio.backboard(),
          onFloorBounce: () => audio.bounce(0.6),
        });
        if (ball.mode === 'pass' && ball.targetActorId && ball.flightElapsed >= ball.flightDuration * 0.92) {
          const recv = actors.find((a) => a.id === ball.targetActorId);
          if (recv) {
            recv.hasBall = true;
            ball.mode = 'held';
            ball.holderId = recv.id;
            ball.targetActorId = null;
          }
        } else if (ball.scored) {
          const pts = lastShotWasTwo ? 2 : 1;
          myScore += pts;
          myScoreEl.textContent = String(myScore);
          roundDone = true;
          holdTimer = 1.05;
          triggerHaptic([20, 20, 30]);
          callout = { text: lastShotWasTwo ? '¡DE DOS! +2' : '¡CANASTA! +1', subtext: `${myScore} - ${oppScore}`, color: '#4ade80', age: 0, duration: 1.05 };
        } else if (ball.missed && ball.flightElapsed > ball.flightDuration + 0.4) {
          const oppPts = Math.random() < 0.58 ? (Math.random() < 0.3 ? 2 : 1) : 0;
          oppScore += oppPts;
          oppScoreEl.textContent = String(oppScore);
          roundDone = true;
          holdTimer = 1.05;
          callout = {
            text: oppPts > 0 ? `FALLO · RIVAL ANOTA +${oppPts}` : 'FALLO · REBOTE DEFENSIVO',
            subtext: `${myScore} - ${oppScore}`,
            color: '#f59e0b',
            age: 0,
            duration: 1.05,
          };
        }
      }
    }

    for (const a of actors) {
      if (a.z > 0 || a.vz !== 0) {
        a.z += a.vz * dt;
        a.vz -= 9.81 * dt;
        if (a.z <= 0) {
          a.z = 0;
          a.vz = 0;
        }
      }
    }

    stage.render(
      {
        time: t,
        actors,
        ball,
        aim,
        callout,
        crowdExcitement: 0.45,
        onFireStreak: myScore >= 4 ? 2 : 0,
        homeColor: '#f59e0b',
        awayColor: '#38bdf8',
        arenaName: 'RUCKER SUNSET 3V3',
        homeShort: team.shortName,
        awayShort: 'STR',
        homeScore: myScore,
        awayScore: oppScore,
        quarter: 1,
        shotClock: 14,
        camera,
        arenaStyle: 'streetball',
        isDerby: false,
      },
      { isAiming: dragging && !roundDone, dt },
    );
    rafId = requestAnimationFrame(frame);
  }

  setupPossession();
  rafId = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    stage.dispose();
  };
}

/**
 * All-Star 3D Slam Dunk Contest (3 Rounds, 5 Judges scoring up to 50 points!)
 * Choose your dunk difficulty (Tomahawk / Windmill / Self-Lob Off Glass) & hit the green takeoff timing!
 */
export function renderSlamDunkContestView(
  root: HTMLElement,
  career: CareerState,
  onComplete: (won: boolean, totalScore: number, summary: string) => void,
  onExit: () => void,
): () => void {
  const { team } = getTeamInCareer(career, career.teamId);
  const settings = loadGameSettings();

  const DUNKS = [
    { id: 'tomahawk', name: 'Tomahawk Explosivo', difficulty: 1.0, maxPts: 45, sweetW: 0.34 },
    { id: 'windmill', name: 'Molino 360° (Windmill)', difficulty: 1.15, maxPts: 48, sweetW: 0.26 },
    { id: 'self_lob', name: 'Alley-Oop a Tablero', difficulty: 1.32, maxPts: 50, sweetW: 0.21 },
  ];

  let selectedDunkIdx = 0;
  let round = 1;
  let totalScore = 0;
  const targetToWin = 128;

  root.innerHTML = `
    <main class="match-fullscreen">
      <div class="canvas-container match-fullscreen-stage" id="dk-stage-wrap"></div>
      <header class="match-float-top">
        <div class="scorebug-glass">
          <span class="team-pill"><span class="dot" style="background:#ff6a1a"></span>🏆 CONCURSO DE MATES 3D</span>
          <strong class="score-num" id="dk-score">0</strong>
          <span class="meta-pill" id="dk-round">Ronda 1 / 3 · Meta ${targetToWin}</span>
        </div>
        <div class="match-float-actions">
          <button type="button" id="dk-exit" class="hud-pill-btn">Salir</button>
        </div>
      </header>
      <div class="match-float-bottom">
        <div class="play-banner-glass" style="flex-direction:column;align-items:stretch;gap:0.55rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.6rem;flex-wrap:wrap;">
            <div>
              <h2 id="dk-title">Elige tu mate y pulsa [ESPACIO] o TOCA la pista en la zona VERDE</h2>
              <p id="dk-judges" style="color:#fbbf24;font-weight:700;">5 Jueces listos · Mayor dificultad = hasta 50 puntos perfectos</p>
            </div>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;" id="dk-choices">
              ${DUNKS.map(
                (d, i) => `<button type="button" class="hud-pill-btn ${i === 0 ? 'accent' : ''}" data-dunk-idx="${i}">${d.name} (${d.maxPts})</button>`,
              ).join('')}
            </div>
          </div>
          <div style="height:12px;border-radius:999px;background:rgba(255,255,255,0.12);position:relative;overflow:hidden;">
            <div id="dk-sweet" style="position:absolute;top:0;bottom:0;left:56%;width:28%;background:linear-gradient(90deg,#16a34a,#4ade80,#16a34a);opacity:0.85;"></div>
            <div id="dk-needle" style="position:absolute;top:-2px;bottom:-2px;width:6px;background:#ffffff;box-shadow:0 0 10px #fff;left:0%;"></div>
          </div>
        </div>
      </div>
    </main>
  `;

  const wrap = root.querySelector('#dk-stage-wrap') as HTMLElement;
  const scoreEl = root.querySelector('#dk-score') as HTMLElement;
  const roundEl = root.querySelector('#dk-round') as HTMLElement;
  const judgesEl = root.querySelector('#dk-judges') as HTMLElement;
  const sweetEl = root.querySelector('#dk-sweet') as HTMLElement;
  const needleEl = root.querySelector('#dk-needle') as HTMLElement;
  const exitBtn = root.querySelector('#dk-exit') as HTMLButtonElement;
  const choiceBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-dunk-idx]'));

  const stage = new CourtStage3D(wrap, {
    homeColor: team.primaryColor,
    awayColor: team.secondaryColor,
    homeShort: 'ALL',
    arenaStyle: 'nba',
    isDerby: true,
    cameraMode: 'courtside',
    graphicsQuality: settings.graphicsQuality,
  });
  const canvas = stage.getInputCanvas();
  const camera: Camera25D = { width: 800, height: 500, panX: 0, panY: 0, zoom: 1, shakeX: 0, shakeY: 0 };

  const hero: CourtActor = {
    id: 'hero',
    name: career.player.name,
    number: career.player.number,
    team: 'offense',
    isHero: true,
    position: career.player.position,
    pos: { x: 0, y: 7.4 },
    vel: { x: 0, y: 0 },
    targetPos: { x: 0, y: 1.8 },
    z: 0,
    vz: 0,
    facing: 1,
    hasBall: true,
    pose: 'dribble',
    poseTimer: 0,
    skinTone: career.player.appearance.skinTone,
    hairColor: career.player.appearance.hairColor,
    headbandColor: career.visualGear?.headbandColor ?? career.player.appearance.headbandColor,
    jerseyColor: team.primaryColor,
    accentColor: team.secondaryColor,
    shoePrimary: career.signatureShoe?.primaryColor ?? '#ff6a1a',
    shoeAccent: career.signatureShoe?.accentColor ?? '#ffffff',
    speed: 4.5,
    cutDelay: 0,
    skillRating: career.player.ovr,
  };
  const ball: BallState = createInitialBall('hero', { x: 0.35, y: 7.4, z: 1.0 });
  let callout: FloatingCallout | null = null;
  let meterPhase = 0;
  let dunkState: 'ready' | 'flying' | 'scored' = 'ready';
  let flyProgress = 0;
  let holdTimer = 0;
  let currentRoundSuccess = true;

  function syncSweetBar(): void {
    const d = DUNKS[selectedDunkIdx];
    const start = (0.72 - d.sweetW * 0.5) * 100;
    sweetEl.style.left = `${start}%`;
    sweetEl.style.width = `${d.sweetW * 100}%`;
  }

  function resetRound(): void {
    dunkState = 'ready';
    flyProgress = 0;
    meterPhase = 0;
    hero.pos = { x: 0, y: 7.4 };
    hero.z = 0;
    hero.pose = 'dribble';
    hero.hasBall = true;
    ball.mode = 'held';
    ball.holderId = 'hero';
    roundEl.textContent = `Ronda ${round} / 3 · Meta ${targetToWin}`;
    syncSweetBar();
  }

  function triggerDunkTakeoff(): void {
    if (dunkState !== 'ready') return;
    audio.unlock();
    const d = DUNKS[selectedDunkIdx];
    const sweetStart = 0.72 - d.sweetW * 0.5;
    const sweetEnd = 0.72 + d.sweetW * 0.5;
    const distFromCenter = Math.abs(meterPhase - 0.72);
    const inGreen = meterPhase >= sweetStart && meterPhase <= sweetEnd;
    currentRoundSuccess = inGreen || distFromCenter < d.sweetW * 0.9;
    dunkState = 'flying';
    flyProgress = 0;
    hero.pose = 'dunk';
    audio.squeak(0.9);
    if (inGreen) audio.greenRelease();
  }

  choiceBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (dunkState !== 'ready') return;
      selectedDunkIdx = Number(btn.dataset.dunkIdx);
      choiceBtns.forEach((b) => b.classList.toggle('accent', b === btn));
      syncSweetBar();
    });
  });

  const onCanvasDown = () => triggerDunkTakeoff();
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      e.preventDefault();
      triggerDunkTakeoff();
    }
  };
  canvas.addEventListener('pointerdown', onCanvasDown);
  window.addEventListener('keydown', onKey);
  exitBtn.addEventListener('click', () => {
    alive = false;
    stage.dispose();
    onExit();
  });

  let alive = true;
  let rafId = 0;
  let lastNow = performance.now();
  let t = 0;

  function frame(now: number): void {
    if (!alive) return;
    const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;
    t += dt;

    if (callout) {
      callout.age += dt;
      if (callout.age >= callout.duration) callout = null;
    }

    if (dunkState === 'ready') {
      const speed = 1.15 * DUNKS[selectedDunkIdx].difficulty;
      const cyc = (t * speed) % 2;
      meterPhase = cyc <= 1 ? cyc : 2 - cyc;
      needleEl.style.left = `${meterPhase * 100}%`;
      ball.pos = { x: hero.pos.x + 0.34, y: hero.pos.y, z: 0.25 + Math.abs(Math.sin(t * 7)) * 0.78 };
    } else if (dunkState === 'flying') {
      flyProgress += dt * 1.65;
      const p = clamp(flyProgress, 0, 1);
      hero.pos.y = lerp(7.4, HOOP_POS.y + 0.35, p);
      hero.z = Math.sin(p * Math.PI * 0.88) * (1.45 + selectedDunkIdx * 0.14);
      ball.pos = { x: HOOP_POS.x, y: lerp(hero.pos.y, HOOP_POS.y, p), z: 1.75 + hero.z * 0.98 };
      if (p >= 1) {
        dunkState = 'scored';
        holdTimer = 1.6;
        const d = DUNKS[selectedDunkIdx];
        const accuracy = clamp(1 - Math.abs(meterPhase - 0.72) / 0.36, 0.35, 1.0);
        const rawScore = currentRoundSuccess ? Math.round(clamp(32 + (d.maxPts - 32) * accuracy, 34, d.maxPts)) : 28;
        const jAvg = rawScore / 5;
        const jScores = [0, 1, 2, 3, 4].map((i) => clamp(Math.round(jAvg + (i % 2 === 0 ? 0.3 : -0.3)), 5, 10));
        const finalRoundPts = jScores.reduce((a, b) => a + b, 0);
        totalScore += finalRoundPts;
        scoreEl.textContent = String(totalScore);
        judgesEl.textContent = `Jueces Ronda ${round}: [ ${jScores.join(' · ')} ] = ${finalRoundPts} PTS`;

        if (currentRoundSuccess) {
          ball.mode = 'loose';
          ball.pos = { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z - 0.1 };
          ball.vel = { x: 0, y: 0.3, z: -4.2 };
          ball.netVel = 18;
          ball.rimRattle = 1.0;
          audio.dunkBoom();
          audio.crowdCheer(1.0);
          triggerHaptic([35, 25, 45]);
          stage.triggerJuice('dunk', { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z });
          if (finalRoundPts >= 48) stage.triggerJuice('confetti');
          callout = {
            text: finalRoundPts === 50 ? '🔥 ¡50 PUNTOS PERFECTO!' : `¡${finalRoundPts} PUNTOS!`,
            subtext: `${d.name} · Jueces: ${jScores.join('-')}`,
            color: finalRoundPts >= 46 ? '#fbbf24' : '#4ade80',
            age: 0,
            duration: 1.5,
          };
        } else {
          ball.mode = 'loose';
          ball.vel = { x: 1.6, y: 2.5, z: 2.4 };
          ball.rimRattle = 1.0;
          audio.rimClank(1.0);
          callout = { text: '¡SE SALIÓ DEL ARO!', subtext: `${finalRoundPts} pts de consolación`, color: '#ef4444', age: 0, duration: 1.4 };
        }
      }
    } else {
      holdTimer -= dt;
      stepBallPhysics(ball, dt);
      if (hero.z > 0) hero.z = Math.max(0, hero.z - dt * 3.8);
      if (holdTimer <= 0) {
        round += 1;
        if (round > 3) {
          const won = totalScore >= targetToWin;
          alive = false;
          stage.dispose();
          onComplete(
            won,
            totalScore,
            won
              ? `🏆 ¡CAMPEÓN DEL CONCURSO DE MATES 3D con ${totalScore}/150 pts! (+2.500 fans y +\$1.200)`
              : `Concurso de Mates terminado con ${totalScore}/150 pts (meta ${targetToWin}). ¡Gran espectáculo!`,
          );
          return;
        }
        resetRound();
      }
    }

    stage.render(
      {
        time: t,
        actors: [hero],
        ball,
        aim: null,
        callout,
        crowdExcitement: dunkState === 'scored' ? 0.95 : 0.6,
        onFireStreak: totalScore >= 90 ? 2 : 0,
        homeColor: team.primaryColor,
        awayColor: team.secondaryColor,
        arenaName: 'ALL-STAR SLAM DUNK CONTEST',
        homeShort: team.shortName,
        awayShort: 'ALL',
        homeScore: totalScore,
        awayScore: targetToWin,
        quarter: round,
        shotClock: 24,
        camera,
        arenaStyle: 'nba',
        isDerby: true,
      },
      { isAiming: false, dt },
    );
    rafId = requestAnimationFrame(frame);
  }

  resetRound();
  rafId = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onCanvasDown);
    window.removeEventListener('keydown', onKey);
    stage.dispose();
  };
}
