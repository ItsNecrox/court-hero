import type { CareerState, CourtActor, SkillKey, Vec2, Vec3 } from '../types/game.ts';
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
  sampleBouncePassTrajectory,
  sampleTrajectory,
  solveBallisticVelocity,
  solveBankShotVelocity,
  solveBouncePassVelocity,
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
import { loadGameSettings, saveGameSettings, triggerHaptic } from '../sim/settings.ts';

const SHOOT_SPOTS: Vec2[] = [
  { x: -5.4, y: 5.1 },
  { x: -3.2, y: 7.4 },
  { x: 0.0, y: 8.1 },
  { x: 3.2, y: 7.4 },
  { x: 5.4, y: 5.1 },
];

const FINISH_SPOTS: Vec2[] = [
  { x: -3.5, y: 4.5 },
  { x: -1.8, y: 5.6 },
  { x: 0.0, y: 5.8 },
  { x: 1.8, y: 5.6 },
  { x: 3.5, y: 4.5 },
];

export function renderTrainingDrillView(
  root: HTMLElement,
  career: CareerState,
  skill: SkillKey,
  onComplete: (bonus: number, scoreText: string, allStarWon?: boolean) => void,
  onCancel: () => void,
  isAllStar3pt = false,
): () => void {
  const { team } = getTeamInCareer(career, career.teamId);
  const mode: 'shoot' | 'pass' | 'defend' =
    isAllStar3pt || skill === 'threePoint' || skill === 'finishing'
      ? 'shoot'
      : skill === 'passing' || skill === 'handling'
        ? 'pass'
        : 'defend';

  const totalReps = isAllStar3pt ? 6 : mode === 'shoot' ? 5 : 4;
  const allStarTargetPts = 5;
  const drillTitle = isAllStar3pt
    ? 'All-Star · Concurso Oficial de Triples'
    : mode === 'shoot'
      ? skill === 'threePoint'
        ? 'Minijuego · Concurso de Triples'
        : 'Minijuego · Precisión de Tiro'
      : mode === 'pass'
        ? 'Minijuego · Pase con Curva'
        : 'Minijuego · Muro Defensivo';

  const drillHint = isAllStar3pt
    ? `6 lanzamientos desde 6,75 m (los 2 últimos son MONEYBALLS que valen 2 pts). Supera ${allStarTargetPts} puntos para ganar el trofeo.`
    : mode === 'shoot'
      ? 'Arrastra hacia el aro en las 5 posiciones. ¡Acierta 3+ para ganar hasta +4 puntos de habilidad!'
      : mode === 'pass'
        ? 'Dibuja un pase CON CURVA rodeando al defensor central para conectar con tu compañero (4 intentos).'
        : 'Pulsa en la pista (o Espacio) justo cuando el anillo esté en la zona verde para taponar (4 intentos).';

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-lockup">
        <div class="brand-mark">COURT <span>HERO</span></div>
        <span class="brand-sub">${isAllStar3pt ? 'ALL-STAR WEEKEND' : `Sesión Privada · ${team.arenaName}`}</span>
      </div>
      <div class="topbar-meta">
        <span class="stat-chip"><span class="label">${isAllStar3pt ? 'Puntos' : 'Aciertos'}</span><strong id="drill-hits" style="color:var(--accent-swish)">0 ${isAllStar3pt ? `/ Obj. ${allStarTargetPts}` : `/ ${totalReps}`}</strong></span>
        <span class="stat-chip"><span class="label">Tiro</span><strong id="drill-rep">1 / ${totalReps}</strong></span>
        <button type="button" id="drill-cancel-btn" class="btn btn-ghost">Volver</button>
      </div>
    </header>

    <main class="hub-layout" style="max-width:960px;">
      <div class="canvas-container" id="drill-stage-wrap" style="max-height:60dvh;"></div>
      <div class="play-banner">
        <div>
          <h2>${drillTitle}</h2>
          <p>${drillHint}</p>
        </div>
        <span class="bonus-tag">${isAllStar3pt ? `Meta campeón: ${allStarTargetPts}+ pts` : '3 aciertos = +2 · 4 = +3 · Pleno = +4'}</span>
      </div>
    </main>
  `;

  root.querySelector('#drill-cancel-btn')?.addEventListener('click', () => {
    audio.uiClick();
    onCancel();
  });

  const stageWrap = root.querySelector('#drill-stage-wrap') as HTMLElement;
  const stage = new CourtStage3D(stageWrap, {
    homeColor: team.primaryColor,
    awayColor: team.secondaryColor,
    homeShort: team.shortName,
    arenaStyle: isAllStar3pt ? 'nba' : 'european',
    isDerby: isAllStar3pt,
    cameraMode: 'score_hero',
  });
  const canvas = stage.getInputCanvas();
  const hitsEl = root.querySelector('#drill-hits') as HTMLElement;
  const repEl = root.querySelector('#drill-rep') as HTMLElement;

  let rep = 0;
  let hits = 0;
  let allStarPoints = 0;
  let actors: CourtActor[] = [];
  let ball: BallState = createInitialBall('hero', { x: 0, y: 6, z: 1 });
  let aim: AimPreview | null = null;
  let callout: FloatingCallout | null = null;
  let repDone = false;
  let holdTimer = 0;
  let defenseProgress = 0;
  let defenseTriggered = false;
  let dragging = false;
  let strokeScreen: Vec2[] = [];
  let maxDragDistPx = 0;
  let rimHoldElapsed = 0;
  let lastPtrScreen: Vec2 | null = null;
  let wasTargetingHoop = false;

  const camera: Camera25D = { width: 840, height: 500, panX: 0, panY: 0, zoom: 1.03, shakeX: 0, shakeY: 0 };

  const toScreen = (pos: Vec3): Vec2 => {
    if (stage.isWebGLActive()) {
      const sp = stage.projectWorldToScreen(pos.x, pos.y, pos.z);
      return { x: sp.x, y: sp.y };
    }
    return projectCourtToScreen(pos, camera);
  };

  function setupRep(): void {
    repDone = false;
    holdTimer = 0;
    aim = null;
    dragging = false;
    strokeScreen = [];
    maxDragDistPx = 0;
    rimHoldElapsed = 0;
    lastPtrScreen = null;
    wasTargetingHoop = false;
    defenseProgress = 0;
    defenseTriggered = false;
    hitsEl.textContent = isAllStar3pt ? `${allStarPoints} pts (Obj. ${allStarTargetPts})` : `${hits} / ${totalReps}`;
    repEl.textContent = `${Math.min(rep + 1, totalReps)} / ${totalReps}${isAllStar3pt && rep >= totalReps - 2 ? ' ★ MONEYBALL' : ''}`;

    const heroBase = {
      id: 'hero',
      name: career.player.name,
      number: career.player.number,
      team: 'offense' as const,
      isHero: true,
      vel: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      facing: 1,
      poseTimer: 0,
      skinTone: career.player.appearance.skinTone,
      hairColor: career.player.appearance.hairColor,
      headbandColor: career.player.appearance.headbandColor,
      jerseyColor: team.primaryColor,
      accentColor: team.secondaryColor,
      speed: 4.0,
      cutDelay: 0,
      skillRating: career.player.ovr,
    };

    if (mode === 'shoot') {
      const spots = skill === 'threePoint' ? SHOOT_SPOTS : FINISH_SPOTS;
      const spot = spots[rep % spots.length];
      actors = [
        { ...heroBase, pos: { ...spot }, targetPos: { ...spot }, hasBall: true, pose: 'dribble' },
      ];
      ball = createInitialBall('hero', { x: spot.x + 0.35, y: spot.y, z: 1.0 });
    } else if (mode === 'pass') {
      const side = rep % 2 === 0 ? 1 : -1;
      actors = [
        { ...heroBase, pos: { x: -3.2 * side, y: 8.6 }, targetPos: { x: -3.2 * side, y: 8.6 }, hasBall: true, pose: 'dribble' },
        {
          id: 'target_mate',
          name: 'Compañero',
          number: 14,
          team: 'offense',
          isHero: false,
          pos: { x: 2.6 * side, y: 4.2 },
          vel: { x: 0, y: 0 },
          targetPos: { x: 1.6 * side, y: 2.6 },
          z: 0,
          vz: 0,
          facing: -side,
          hasBall: false,
          pose: 'run',
          poseTimer: 0,
          skinTone: '#d89d72',
          hairColor: '#1d1917',
          headbandColor: null,
          jerseyColor: team.primaryColor,
          accentColor: team.secondaryColor,
          speed: 2.1,
          cutDelay: 0.1,
          skillRating: 75,
        },
        {
          id: 'cone_def',
          name: 'Defensor',
          number: 99,
          team: 'defense',
          isHero: false,
          pos: { x: -0.4 * side, y: 6.1 },
          vel: { x: 0, y: 0 },
          targetPos: { x: -0.4 * side, y: 6.1 },
          z: 0,
          vz: 0,
          facing: side,
          hasBall: false,
          pose: 'defend',
          poseTimer: 0,
          skinTone: '#a86b42',
          hairColor: '#111216',
          headbandColor: null,
          jerseyColor: '#2c3545',
          accentColor: '#e6b325',
          speed: 1.5,
          cutDelay: 0,
          skillRating: 75,
        },
      ];
      ball = createInitialBall('hero', { x: -2.9 * side, y: 8.6, z: 1.0 });
    } else {
      const side = rep % 2 === 0 ? 1 : -1;
      actors = [
        { ...heroBase, team: 'defense', pos: { x: 0.3 * side, y: 3.1 }, targetPos: { x: 0.3 * side, y: 2.4 }, hasBall: false, pose: 'defend' },
        {
          id: 'driver',
          name: 'Sparring',
          number: 22,
          team: 'offense',
          isHero: false,
          pos: { x: 2.8 * side, y: 7.4 },
          vel: { x: 0, y: 0 },
          targetPos: { x: 0.4 * side, y: 2.0 },
          z: 0,
          vz: 0,
          facing: -side,
          hasBall: true,
          pose: 'dribble',
          poseTimer: 0,
          skinTone: '#f1c7a4',
          hairColor: '#3d281a',
          headbandColor: null,
          jerseyColor: '#2c3545',
          accentColor: '#e85d22',
          speed: 3.2,
          cutDelay: 0,
          skillRating: 75,
        },
      ];
      ball = createInitialBall('driver', { x: 2.8 * side, y: 7.4, z: 1.0 });
    }
  }

  function resolveRep(success: boolean, label: string): void {
    if (repDone) return;
    repDone = true;
    holdTimer = 1.05;
    const isMoney = isAllStar3pt && rep >= totalReps - 2;
    if (success) {
      hits += 1;
      allStarPoints += isMoney ? 2 : 1;
    }
    hitsEl.textContent = isAllStar3pt ? `${allStarPoints} pts (Obj. ${allStarTargetPts})` : `${hits} / ${totalReps}`;
    callout = {
      text: isMoney && success ? '¡MONEYBALL +2!' : label,
      subtext: isAllStar3pt ? `${allStarPoints} puntos acumulados` : `${hits}/${totalReps} aciertos`,
      color: success ? (isMoney ? '#e6b325' : '#27c96d') : '#e54d42',
      age: 0,
      duration: 1.05,
    };
  }

  function finishDrill(): void {
    alive = false;
    if (isAllStar3pt) {
      const won = allStarPoints >= allStarTargetPts;
      onComplete(won ? 2 : 1, `${allStarPoints} pts en Concurso de Triples`, won);
      return;
    }
    const bonus = hits >= totalReps ? 3 : hits >= totalReps - 1 ? 2 : hits >= Math.ceil(totalReps * 0.5) ? 1 : 0;
    onComplete(bonus, `${hits}/${totalReps} en ${drillTitle}`);
  }

  function computeDrillAim(pt: Vec2): AimPreview | null {
    if (repDone || ball.mode !== 'held') return null;
    const hero = actors.find((a) => a.id === 'hero')!;
    const startBall: Vec3 = { x: hero.pos.x, y: hero.pos.y, z: 1.8 };
    const strokeStart = strokeScreen[0] ?? pt;
    const stats = analyzeScreenStroke(strokeScreen);
    maxDragDistPx = Math.max(maxDragDistPx, stats.dragDistPx);

    if (isCancelZone({ pointer: pt, strokeStart, maxReachedDistPx: maxDragDistPx })) {
      wasTargetingHoop = false;
      rimHoldElapsed = 0;
      if (maxDragDistPx >= 46) {
        return {
          kind: 'cancel',
          points: [{ x: hero.pos.x, y: hero.pos.y, z: 1.5 }, { x: hero.pos.x, y: hero.pos.y, z: 1.55 }],
          drawnStroke: [...strokeScreen],
          quality: 0.45,
          label: '✕ SUELTA PARA CANCELAR',
          subLabel: 'NO GASTARÁS ESTE INTENTO',
        };
      }
      return null;
    }

    if (mode === 'shoot') {
      const rimScreen = toScreen(HOOP_POS);
      const heroScreen = toScreen({ x: hero.pos.x, y: hero.pos.y, z: 1.1 });
      const targeting = isSwipeTargetingHoop({
        pointer: pt,
        strokeStart,
        rimScreen,
        holderScreen: heroScreen,
        wasTargetingHoop,
        isFreeThrow: false,
        dragDistPx: stats.dragDistPx,
      });
      wasTargetingHoop = targeting;
      if (!targeting) {
        rimHoldElapsed = 0;
      }
      const errX = clamp((pt.x - rimScreen.x) / 135, -1, 1);
      const errY = clamp((pt.y - rimScreen.y) / 145, -1, 1);
      const aimPrecision = clamp(1 - Math.hypot(errX * 0.72, errY * 0.42) * 0.55, 0.45, 0.98);
      const timing = computeShotTimingPhase(rimHoldElapsed);
      const sweetStart = 0.56;
      const sweetEnd = 0.88;
      const inGreen = timing.holdMeterActive && timing.phase >= sweetStart && timing.phase <= sweetEnd;
      const quality = clamp(aimPrecision + (inGreen ? 0.18 : 0), 0.35, 0.99);
      const target: Vec3 = { x: HOOP_POS.x + errX * 0.24, y: HOOP_POS.y + errY * 0.18, z: HOOP_POS.z };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target, 2.02);
      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
        drawnStroke: [...strokeScreen],
        targetPos: { x: target.x, y: target.y },
        timingPhase: timing.holdMeterActive ? timing.phase : undefined,
        timingSweetStart: timing.holdMeterActive ? sweetStart : undefined,
        timingSweetEnd: timing.holdMeterActive ? sweetEnd : undefined,
        quality,
        label: inGreen ? '¡ZONA VERDE · SUELTA YA!' : quality > 0.78 ? '¡ARCO PERFECTO!' : 'APUNTA AL ARO',
        subLabel: timing.holdMeterActive
          ? inGreen
            ? 'RELEASE PERFECTO'
            : 'ESPERA LA AGUJA EN VERDE'
          : 'SUELTA RÁPIDO O MANTÉN PARA VERDE',
      };
    }

    if (mode === 'pass') {
      const mate = actors.find((a) => a.id === 'target_mate')!;
      const curveOffset = screenBendToCourtCurve(stats.bendRatio, hero.pos, mate.pos, 2.15);
      const target3: Vec3 = { x: mate.pos.x, y: mate.pos.y, z: 1.35 };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target3, 0.55, curveOffset);
      const curved = stats.isCurved && Math.hypot(curveOffset.x, curveOffset.y) > 0.32;
      return {
        kind: 'pass',
        points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
        drawnStroke: [...strokeScreen],
        curveOffset,
        targetPos: { ...mate.pos },
        quality: curved ? 0.96 : 0.62,
        label: curved ? '¡PASE CON CURVA!' : 'DIBUJA UNA CURVA ALREDEDOR DEL DEFENSOR',
        subLabel: curved ? 'TRAYECTORIA LIMPIA · SUELTA' : 'CURVA TU TRAZO A IZQUIERDA O DERECHA',
      };
    }

    return null;
  }

  function handleDefenseTap(): void {
    if (repDone || mode !== 'defend' || defenseTriggered) return;
    defenseTriggered = true;
    audio.unlock();
    const hero = actors.find((a) => a.id === 'hero')!;
    hero.pose = 'jump_block';
    hero.vz = 3.5;
    const inSweet = defenseProgress >= 0.52 && defenseProgress <= 0.78;
    if (inSweet) {
      audio.dunkBoom();
      resolveRep(true, '¡TAPÓN PERFECTO!');
    } else {
      audio.rimClank();
      resolveRep(false, '¡DESTIEMPO!');
    }
  }

  function getCoords(e: PointerEvent): Vec2 {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  const onDown = (e: PointerEvent) => {
    audio.unlock();
    if (repDone) return;
    if (mode === 'defend') {
      handleDefenseTap();
      return;
    }
    if (ball.mode !== 'held') return;
    dragging = true;
    maxDragDistPx = 0;
    rimHoldElapsed = 0;
    wasTargetingHoop = false;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    lastPtrScreen = pt;
    strokeScreen = [pt];
    aim = computeDrillAim(pt);
  };

  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const pt = getCoords(e);
    lastPtrScreen = pt;
    const prev = strokeScreen[strokeScreen.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 3) {
      strokeScreen.push(pt);
    }
    aim = computeDrillAim(pt);
  };

  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const pt = getCoords(e);
    lastPtrScreen = null;
    const selected = computeDrillAim(pt);
    aim = null;
    strokeScreen = [];
    if (!selected || selected.kind === 'cancel') return;

    const hero = actors.find((a) => a.id === 'hero')!;
    const startBall: Vec3 = { x: hero.pos.x, y: hero.pos.y, z: 1.8 };

    if (mode === 'shoot') {
      const rimScreen = toScreen(HOOP_POS);
      const errX = clamp((pt.x - rimScreen.x) / 135, -1, 1);
      const errY = clamp((pt.y - rimScreen.y) / 145, -1, 1);
      const usedMeter = typeof selected.timingPhase === 'number';
      const inGreen =
        usedMeter &&
        selected.timingPhase! >= (selected.timingSweetStart ?? 0.56) &&
        selected.timingPhase! <= (selected.timingSweetEnd ?? 0.88);
      const baseSpread = clamp((95 - career.player.skills[skill]) * 0.0024, 0.018, 0.11);
      const spread = inGreen ? baseSpread * 0.22 : usedMeter ? baseSpread * 1.15 : baseSpread * 0.72;
      const aimWeight = inGreen ? 0.06 : 0.15;
      const target: Vec3 = {
        x: HOOP_POS.x + errX * aimWeight + (Math.random() * 2 - 1) * spread,
        y: HOOP_POS.y + errY * (aimWeight * 0.75) + (Math.random() * 2 - 1) * spread,
        z: HOOP_POS.z,
      };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target, 2.02);
      hero.hasBall = false;
      hero.pose = 'shoot';
      hero.vz = 2.6;
      if (inGreen) {
        audio.greenRelease();
        stage.setShotTrailAccent('green');
      } else {
        stage.setShotTrailAccent('normal');
      }
      ball.mode = 'shot';
      ball.holderId = null;
      ball.pos = { ...startBall };
      ball.vel = vel;
      ball.curveAccel = curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = flightTime;
      ball.scored = false;
      ball.missed = false;
      ball.touchedRim = false;
      ball.touchedBackboard = false;
      audio.pass();
    } else if (mode === 'pass') {
      const mate = actors.find((a) => a.id === 'target_mate')!;
      const def = actors.find((a) => a.id === 'cone_def')!;
      const curveOffset = selected.curveOffset ?? { x: 0, y: 0 };
      const target3: Vec3 = { x: mate.pos.x, y: mate.pos.y, z: 1.35 };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target3, 0.55, curveOffset);
      const pts = sampleTrajectory(startBall, vel, flightTime, 18, curveAccel);
      const intercepted = pts.some((p) => dist2D({ x: p.x, y: p.y }, def.pos) < 0.72);

      hero.hasBall = false;
      hero.pose = 'pass';
      ball.mode = 'pass';
      ball.holderId = null;
      ball.targetActorId = mate.id;
      ball.pos = { ...startBall };
      ball.vel = vel;
      ball.curveAccel = curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = flightTime;
      audio.pass();

      setTimeout(() => {
        if (repDone || !alive) return;
        if (intercepted) {
          audio.whistle();
          resolveRep(false, '¡INTERCEPTADO! USA MÁS CURVA');
        } else {
          audio.swish();
          resolveRep(true, '¡PASE DE FANTASÍA!');
        }
      }, Math.round(flightTime * 900));
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' && mode === 'defend') {
      e.preventDefault();
      handleDefenseTap();
    }
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKey);

  let rafId = 0;
  let alive = true;
  let lastNow = performance.now();
  let t = 0;

  function frame(now: number): void {
    if (!alive) return;
    const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;
    t += dt;

    const rect = stageWrap.getBoundingClientRect();
    camera.width = Math.max(320, Math.round(rect.width));
    camera.height = Math.max(240, Math.round(rect.height));

    if (dragging && !repDone && lastPtrScreen && mode === 'shoot') {
      if (wasTargetingHoop) rimHoldElapsed += dt;
      aim = computeDrillAim(lastPtrScreen);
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

    if (callout) {
      callout.age += dt;
      if (callout.age >= callout.duration) callout = null;
    }

    if (repDone) {
      holdTimer -= dt;
      stepBallPhysics(ball, dt);
      if (holdTimer <= 0) {
        rep += 1;
        if (rep >= totalReps) {
          finishDrill();
          return;
        }
        setupRep();
      }
    } else if (mode === 'defend') {
      const driver = actors.find((a) => a.id === 'driver')!;
      defenseProgress += dt * 0.56;
      driver.pos.x = lerp(driver.pos.x, driver.targetPos.x, clamp(dt * 1.8, 0, 1));
      driver.pos.y = lerp(driver.pos.y, driver.targetPos.y, clamp(dt * 1.8, 0, 1));
      ball.pos = { x: driver.pos.x + 0.3, y: driver.pos.y, z: 0.35 + Math.abs(Math.sin(t * 8)) * 0.65 };
      if (defenseProgress >= 1) handleDefenseTap();
    } else if (ball.mode === 'held') {
      const hero = actors.find((a) => a.id === 'hero')!;
      ball.pos = { x: hero.pos.x + 0.36, y: hero.pos.y + 0.08, z: 0.25 + Math.abs(Math.sin(t * 6)) * 0.8 };
    } else {
      stepBallPhysics(ball, dt, {
        onSwish: () => audio.swish(),
        onScoreRim: () => {
          audio.rimClank(0.6);
          setTimeout(() => audio.swish(), 60);
        },
        onRimBounce: () => audio.rimClank(0.85),
        onBackboard: () => audio.backboard(),
        onFloorBounce: (spd) => audio.bounce(clamp(spd / 5, 0.2, 0.9)),
      });
      if (mode === 'shoot') {
        if (ball.scored) resolveRep(true, ball.swish ? '¡SWISH LIMPIO!' : '¡CANASTA!');
        else if (ball.missed && ball.flightElapsed > ball.flightDuration + 0.35) resolveRep(false, '¡FALLO!');
      }
    }

    stage.render(
      {
        time: t,
        actors,
        ball,
        aim,
        callout,
        crowdExcitement: isAllStar3pt ? 0.62 : 0.14,
        onFireStreak: hits >= 3 ? 2 : 0,
        homeColor: team.primaryColor,
        awayColor: team.secondaryColor,
        arenaName: isAllStar3pt ? 'ALL-STAR 3PT CONTEST' : 'ENTRENAMIENTO PRIVADO',
        homeShort: team.shortName,
        awayShort: isAllStar3pt ? 'ALL' : 'LAB',
        homeScore: isAllStar3pt ? allStarPoints : hits,
        awayScore: isAllStar3pt ? allStarTargetPts : totalReps,
        quarter: 1,
        shotClock: 24,
        camera,
        arenaStyle: isAllStar3pt ? 'nba' : 'european',
        isDerby: isAllStar3pt,
        isMoneyball: isAllStar3pt && rep >= totalReps - 2,
        defenseTimingWindow:
          mode === 'defend' && !defenseTriggered && !repDone
            ? {
                active: true,
                progress: defenseProgress,
                sweetStart: 0.52,
                sweetEnd: 0.78,
                targetPos: actors.find((a) => a.id === 'driver')?.pos ?? { x: 0, y: 2.5 },
              }
            : null,
      },
      { isAiming: dragging && !repDone, dt },
    );

    rafId = requestAnimationFrame(frame);
  }

  setupRep();
  rafId = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKey);
    stage.dispose();
  };
}

/**
 * Interactive 60-second 3D Tutorial (4 guided drills: Green Shot, Bounce/Curve Pass, Crossover, Block)
 * OR Free 3D Shootaround (unlimited no-energy practice with WASD movement, bank shots & green timing).
 */
export function renderInteractiveTutorialOrShootaround(
  root: HTMLElement,
  career: CareerState,
  mode: 'tutorial' | 'shootaround',
  onExit: (toastMsg?: string) => void,
): () => void {
  const { team } = getTeamInCareer(career, career.teamId);
  const settings = loadGameSettings();

  const TUTORIAL_STEPS = [
    {
      title: 'Paso 1/4 · Tiro con Release Verde',
      desc: 'Arrastra desde tu jugador hacia el aro y suelta justo cuando la aguja entre en la zona VERDE del arco.',
      badge: 'OBJETIVO: ANOTA 1 TIRO',
    },
    {
      title: 'Paso 2/4 · Pase Picado / Con Efecto',
      desc: 'Arrastra hacia tu compañero (#23) para pasar el balón sorteando al defensor en línea.',
      badge: 'OBJETIVO: COMPLETA EL PASE',
    },
    {
      title: 'Paso 3/4 · Regate y Crossover',
      desc: 'Dibuja una ruta por el parqué (o usa W/A/S/D) para botar alrededor del defensor y ganar espacio.',
      badge: 'OBJETIVO: SUPERA AL DEFENSOR',
    },
    {
      title: 'Paso 4/4 · Tapón Defensivo',
      desc: 'Desliza hacia ARRIBA (o pulsa ESPACIO) justo cuando el anillo de defensa entre en la zona verde.',
      badge: 'OBJETIVO: TAPONA LA PENETRACIÓN',
    },
  ];

  let stepIdx = 0;
  let makes = 0;
  let attempts = 0;
  let streak = 0;
  let bestStreak = 0;

  root.innerHTML = `
    <main class="match-fullscreen">
      <div class="canvas-container match-fullscreen-stage" id="practice-canvas-wrap"></div>
      <header class="match-float-top">
        <div class="scorebug-glass">
          <span class="team-pill"><span class="dot" style="background:${team.primaryColor}"></span>${mode === 'tutorial' ? 'TUTORIAL 3D' : 'PISTA LIBRE · SHOOTAROUND'}</span>
          <span class="meta-pill" id="prac-stat">${mode === 'tutorial' ? 'Paso 1 / 4' : '0/0 · Racha 0'}</span>
        </div>
        <div class="match-float-actions">
          ${mode === 'shootaround' ? '<button type="button" id="prac-reset-spot" class="hud-pill-btn">Cambiar Posición</button>' : ''}
          <button type="button" id="prac-exit" class="hud-pill-btn accent">${mode === 'tutorial' ? 'Saltar Tutorial' : 'Volver al Hub'}</button>
        </div>
      </header>
      <div class="match-float-bottom" id="prac-bottom">
        <div class="play-banner-glass">
          <div>
            <h2 id="prac-title"></h2>
            <p id="prac-desc"></p>
          </div>
          <span class="bonus-tag" id="prac-badge"></span>
        </div>
      </div>
    </main>
  `;

  const wrap = root.querySelector('#practice-canvas-wrap') as HTMLElement;
  const statEl = root.querySelector('#prac-stat') as HTMLElement;
  const titleEl = root.querySelector('#prac-title') as HTMLElement;
  const descEl = root.querySelector('#prac-desc') as HTMLElement;
  const badgeEl = root.querySelector('#prac-badge') as HTMLElement;
  const exitBtn = root.querySelector('#prac-exit') as HTMLButtonElement;
  const resetSpotBtn = root.querySelector('#prac-reset-spot') as HTMLButtonElement | null;

  const stage = new CourtStage3D(wrap, {
    homeColor: team.primaryColor,
    awayColor: team.secondaryColor,
    homeShort: team.shortName,
    arenaStyle: 'european',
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
  let ball: BallState = createInitialBall('hero', { x: 0, y: 6.4, z: 1.0 });
  let aim: AimPreview | null = null;
  let callout: FloatingCallout | null = null;
  let dragging = false;
  let strokePts: Vec2[] = [];
  let lastPtr: Vec2 | null = null;
  let rimHoldElapsed = 0;
  let maxDragDistPx = 0;
  let wasTargetingHoop = false;
  let driveTarget: Vec2 | null = null;
  let defenseProgress = 0;
  let stepResolved = false;
  let holdTimer = 0;
  const keysDown = new Set<string>();

  const makeHeroActor = (x: number, y: number, hasBall: boolean): CourtActor => ({
    id: 'hero',
    name: career.player.name,
    number: career.player.number,
    team: 'offense',
    isHero: true,
    pos: { x, y },
    vel: { x: 0, y: 0 },
    targetPos: { x, y },
    z: 0,
    vz: 0,
    facing: x >= 0 ? -1 : 1,
    hasBall,
    pose: hasBall ? 'dribble' : 'defend',
    poseTimer: 0,
    skinTone: career.player.appearance.skinTone,
    hairColor: career.player.appearance.hairColor,
    headbandColor: career.visualGear?.headbandColor ?? career.player.appearance.headbandColor,
    jerseyColor: team.primaryColor,
    accentColor: team.secondaryColor,
    shoePrimary: career.signatureShoe?.primaryColor ?? career.visualGear?.shoePrimary,
    shoeAccent: career.signatureShoe?.accentColor ?? career.visualGear?.shoeAccent,
    sleeveColor: career.visualGear?.sleeveColor,
    speed: 4.1,
    cutDelay: 0,
    skillRating: career.player.ovr,
  });

  function setupScenario(): void {
    stepResolved = false;
    holdTimer = 0;
    dragging = false;
    aim = null;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    wasTargetingHoop = false;
    driveTarget = null;
    defenseProgress = 0;

    if (mode === 'shootaround') {
      const spot = SHOOT_SPOTS[attempts % SHOOT_SPOTS.length];
      actors = [makeHeroActor(spot.x, spot.y, true)];
      ball = createInitialBall('hero', { x: spot.x + 0.32, y: spot.y, z: 1.0 });
      titleEl.textContent = 'Pista Libre 3D · Sin coste de energía';
      descEl.textContent =
        'Muévete con W/A/S/D o dibuja regates · Desliza al aro (tiro rápido o mantén en VERDE) · Vuelve atrás para cancelar.';
      badgeEl.textContent = `Mejor racha: ${bestStreak}`;
      statEl.textContent = `${makes}/${attempts} · Racha ${streak}`;
      return;
    }

    const st = TUTORIAL_STEPS[stepIdx];
    titleEl.textContent = st.title;
    descEl.textContent = st.desc;
    badgeEl.textContent = st.badge;
    statEl.textContent = `Paso ${stepIdx + 1} / 4`;

    if (stepIdx === 0) {
      actors = [makeHeroActor(0, 6.2, true)];
      ball = createInitialBall('hero', { x: 0.32, y: 6.2, z: 1.0 });
    } else if (stepIdx === 1) {
      actors = [
        makeHeroActor(-2.8, 7.6, true),
        {
          ...makeHeroActor(2.6, 5.1, false),
          id: 'mate',
          name: 'Compañero',
          number: 23,
          isHero: false,
          pose: 'idle',
        },
        {
          ...makeHeroActor(-0.1, 6.4, false),
          id: 'def',
          name: 'Defensor',
          number: 30,
          team: 'defense',
          isHero: false,
          jerseyColor: '#f2efe9',
          accentColor: '#1e293b',
          pose: 'defend',
        },
      ];
      ball = createInitialBall('hero', { x: -2.48, y: 7.6, z: 1.0 });
    } else if (stepIdx === 2) {
      actors = [
        makeHeroActor(-1.6, 7.4, true),
        {
          ...makeHeroActor(-0.8, 5.8, false),
          id: 'def',
          name: 'Defensor',
          number: 15,
          team: 'defense',
          isHero: false,
          jerseyColor: '#f2efe9',
          accentColor: '#1e293b',
          pose: 'defend',
        },
      ];
      ball = createInitialBall('hero', { x: -1.28, y: 7.4, z: 1.0 });
    } else {
      actors = [
        makeHeroActor(0, 3.0, false),
        {
          ...makeHeroActor(0.5, 7.5, true),
          id: 'driver',
          name: 'Atacante',
          number: 10,
          team: 'defense',
          isHero: false,
          targetPos: { x: 0, y: 1.85 },
          jerseyColor: '#f2efe9',
          accentColor: '#dc2626',
          pose: 'dribble',
        },
      ];
      ball = createInitialBall('driver', { x: 0.8, y: 7.5, z: 0.8 });
      audio.organDefense();
    }
  }

  function showCallout(title: string, subtitle: string, color: string): void {
    callout = { text: title, subtext: subtitle, color, age: 0, duration: 1.35 };
  }

  function completeTutorialStep(msg: string): void {
    stepResolved = true;
    holdTimer = 1.25;
    audio.crowdCheer(0.85);
    triggerHaptic([20, 25, 25]);
    showCallout('¡COMPLETADO!', msg, '#27c96d');
  }

  function computeAim(ptr: Vec2): AimPreview | null {
    if (stepResolved || (mode === 'tutorial' && stepIdx === 3)) return null;
    const hero = actors.find((a) => a.isHero);
    if (!hero || !hero.hasBall) return null;
    const startBall: Vec3 = { x: hero.pos.x, y: hero.pos.y, z: 1.95 };
    const strokeStart = strokePts[0] ?? ptr;
    const stats = analyzeScreenStroke(strokePts);
    maxDragDistPx = Math.max(maxDragDistPx, stats.dragDistPx);

    if (isCancelZone({ pointer: ptr, strokeStart, maxReachedDistPx: maxDragDistPx })) {
      wasTargetingHoop = false;
      rimHoldElapsed = 0;
      if (maxDragDistPx >= 46) {
        return {
          kind: 'cancel',
          points: [{ x: hero.pos.x, y: hero.pos.y, z: 1.5 }, { x: hero.pos.x, y: hero.pos.y, z: 1.55 }],
          drawnStroke: [...strokePts],
          quality: 0.45,
          label: '✕ SUELTA PARA CANCELAR',
          subLabel: 'SIN LANZAMIENTO',
        };
      }
      return null;
    }

    const floorTgt = toFloor(ptr);
    const rimScr = toScreen(HOOP_POS);
    const heroScr = toScreen({ x: hero.pos.x, y: hero.pos.y, z: 1.15 });

    // Pass target in tutorial step 2 (magnetic screen-space snap)
    const mate = actors.find((a) => a.id === 'mate');
    if (mate) {
      const mateScr = toScreen({ x: mate.pos.x, y: mate.pos.y, z: 1.1 });
      if (Math.hypot(ptr.x - mateScr.x, ptr.y - mateScr.y) < 105 || dist2D(floorTgt, mate.pos) < 2.2) {
        wasTargetingHoop = false;
        rimHoldElapsed = 0;
        const targetPos: Vec3 = { x: mate.pos.x, y: mate.pos.y, z: 1.3 };
        const solved = solveBouncePassVelocity(startBall, targetPos);
        return {
          kind: 'bounce_pass',
          points: sampleBouncePassTrajectory(startBall, solved.vel, solved.flightTime, 22),
          drawnStroke: [...strokePts],
          targetActorId: mate.id,
          targetPos: { ...mate.pos },
          quality: 0.94,
          label: 'PASE PICADO A COMPAÑERO #23',
          subLabel: 'Bote limpio por debajo del defensor',
        };
      }
    }

    // Shot toward rim with unified Score! Hero hysteresis + dual-mode Quick / Hold-to-Green
    const targetingHoop = isSwipeTargetingHoop({
      pointer: ptr,
      strokeStart,
      rimScreen: rimScr,
      holderScreen: heroScr,
      wasTargetingHoop,
      isFreeThrow: false,
      dragDistPx: stats.dragDistPx,
    });
    if (targetingHoop) {
      wasTargetingHoop = true;
      const isBank = Math.abs(hero.pos.x) > 1.8 && hero.pos.y > 2.2 && hero.pos.y < 6.6;
      const timing = computeShotTimingPhase(rimHoldElapsed);
      const sweetStart = 0.56;
      const sweetEnd = 0.88;
      const inGreen = timing.holdMeterActive && timing.phase >= sweetStart && timing.phase <= sweetEnd;
      const errX = clamp((ptr.x - rimScr.x) / 135, -1, 1);
      const errY = clamp((ptr.y - rimScr.y) / 145, -1, 1);
      const aimPrec = clamp(1 - Math.hypot(errX * 0.72, errY * 0.42) * 0.52, 0.52, 0.98);
      const solved = isBank
        ? solveBankShotVelocity(startBall, HOOP_POS, 1.62)
        : solveBallisticVelocity(startBall, HOOP_POS, 1.95);
      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, solved.vel, solved.flightTime, 20, solved.curveAccel),
        drawnStroke: [...strokePts],
        targetPos: { x: HOOP_POS.x, y: HOOP_POS.y },
        isBankShot: isBank,
        timingPhase: timing.holdMeterActive ? timing.phase : undefined,
        timingSweetStart: timing.holdMeterActive ? sweetStart : undefined,
        timingSweetEnd: timing.holdMeterActive ? sweetEnd : undefined,
        shotChancePct: Math.round(clamp(54 + (inGreen ? 43 : aimPrec * 38), 45, 98)),
        quality: inGreen ? 0.97 : aimPrec,
        label: isBank ? 'TIRO A TABLERO' : 'TIRO EN SUSPENSIÓN',
        subLabel: timing.holdMeterActive
          ? inGreen
            ? '97% ACIERTO · ¡SUELTA EN VERDE!'
            : 'Espera la aguja en la zona verde'
          : 'Suelta rápido o mantén para medidor VERDE',
      };
    }

    wasTargetingHoop = false;
    rimHoldElapsed = 0;

    // Floor dribble / crossover (direct or relative swipe direction)
    let dest: Vec2 = { x: clamp(floorTgt.x, -6.5, 6.5), y: clamp(floorTgt.y, 1.8, 12.2) };
    if (dist2D(hero.pos, dest) < 0.85 && stats.dragDistPx >= 28) {
      const scale = clamp(stats.dragDistPx / 52, 1.4, 3.6);
      dest = {
        x: clamp(hero.pos.x + stats.dirX * scale, -6.5, 6.5),
        y: clamp(hero.pos.y + stats.dirY * scale, 1.8, 12.2),
      };
    }
    if (dist2D(hero.pos, dest) > 0.72) {
      const pts: Vec3[] = [];
      for (let i = 0; i <= 10; i++) {
        pts.push({ x: lerp(hero.pos.x, dest.x, i / 10), y: lerp(hero.pos.y, dest.y, i / 10), z: 0.14 });
      }
      return {
        kind: 'drive',
        points: pts,
        drawnStroke: [...strokePts],
        targetPos: dest,
        quality: stats.isCurved ? 0.96 : 0.92,
        label: stats.isCurved ? 'CROSSOVER CON CURVA' : 'CROSSOVER / REGATE',
        subLabel: 'Suelta para botar hacia este punto',
      };
    }
    return null;
  }

  function triggerDefenseBlock(): void {
    if (stepResolved || mode !== 'tutorial' || stepIdx !== 3) return;
    const hero = actors.find((a) => a.isHero);
    if (!hero) return;
    hero.pose = 'jump_block';
    hero.vz = 3.8;
    if (defenseProgress >= 0.44 && defenseProgress <= 0.86) {
      audio.dunkBoom();
      stage.triggerJuice('dunk', { x: hero.pos.x, y: hero.pos.y, z: 2.2 });
      completeTutorialStep('¡Tapón perfecto! Ya dominas la defensa.');
    } else {
      audio.rimClank(0.6);
      defenseProgress = 0.05;
      showCallout('CASI · INTÉNTALO DE NUEVO', 'Espera a que el anillo entre en la zona verde', '#f59e0b');
    }
  }

  const getCoords = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: PointerEvent) => {
    audio.unlock();
    if (stepResolved) return;
    if (mode === 'tutorial' && stepIdx === 3) {
      triggerDefenseBlock();
      return;
    }
    if (ball.mode !== 'held') return;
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
    const prev = strokePts[strokePts.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 3) {
      strokePts.push(pt);
    }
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
    if (!chosen || chosen.kind === 'cancel') return;

    const hero = actors.find((a) => a.isHero)!;
    const startBall: Vec3 = { x: hero.pos.x, y: hero.pos.y, z: 2.0 };

    if (chosen.kind === 'drive' && chosen.targetPos) {
      driveTarget = { x: chosen.targetPos.x, y: chosen.targetPos.y };
      audio.squeak();
      audio.bounce(0.75);
      stage.triggerJuice('crossover', { x: hero.pos.x, y: hero.pos.y, z: 0.1 });
      if (mode === 'tutorial' && stepIdx === 2) {
        completeTutorialStep('¡Crossover limpio! Puedes combinar regates y tiros.');
      }
      return;
    }

    if (chosen.kind === 'bounce_pass' && chosen.targetActorId) {
      const mate = actors.find((a) => a.id === chosen.targetActorId)!;
      const solved = solveBouncePassVelocity(startBall, { x: mate.pos.x, y: mate.pos.y, z: 1.3 });
      hero.hasBall = false;
      hero.pose = 'pass';
      hero.poseTimer = 0.5;
      ball.mode = 'bounce_pass';
      ball.holderId = null;
      ball.targetActorId = mate.id;
      ball.pos = { ...startBall };
      ball.vel = solved.vel;
      ball.flightElapsed = 0;
      ball.flightDuration = solved.flightTime;
      ball.bouncedOnFloor = false;
      audio.pass();
      return;
    }

    if (chosen.kind === 'shot') {
      const usedMeter = typeof chosen.timingPhase === 'number';
      const inGreen =
        usedMeter &&
        chosen.timingPhase! >= (chosen.timingSweetStart ?? 0.56) &&
        chosen.timingPhase! <= (chosen.timingSweetEnd ?? 0.88);
      const jitter = inGreen ? 0.03 : usedMeter ? 0.15 : 0.09;
      const target: Vec3 = {
        x: HOOP_POS.x + (Math.random() * 2 - 1) * jitter,
        y: HOOP_POS.y + (Math.random() * 2 - 1) * jitter * 0.8,
        z: HOOP_POS.z,
      };
      const solved = chosen.isBankShot
        ? solveBankShotVelocity(startBall, target, 1.62)
        : solveBallisticVelocity(startBall, target, 1.95);
      hero.hasBall = false;
      hero.pose = 'shoot';
      hero.poseTimer = 0.7;
      hero.vz = 2.95;
      attempts += 1;
      if (inGreen) {
        audio.greenRelease();
        stage.setShotTrailAccent('green');
        showCallout('¡RELEASE VERDE!', 'Timing perfecto', '#27c96d');
      } else {
        stage.setShotTrailAccent('normal');
      }
      ball.mode = 'shot';
      ball.holderId = null;
      ball.pos = { ...startBall };
      ball.vel = solved.vel;
      ball.curveAccel = solved.curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = solved.flightTime;
      ball.scored = false;
      ball.missed = false;
      ball.swish = false;
      ball.touchedRim = false;
      ball.touchedBackboard = false;
      audio.pass();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    keysDown.add(e.code);
    if (e.code === 'Space' && mode === 'tutorial' && stepIdx === 3) {
      e.preventDefault();
      triggerDefenseBlock();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keysDown.delete(e.code);
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  resetSpotBtn?.addEventListener('click', () => {
    attempts += 1;
    setupScenario();
  });
  exitBtn.addEventListener('click', () => {
    audio.uiClick();
    if (mode === 'tutorial') saveGameSettings({ tutorialCompleted: true });
    onExit(mode === 'tutorial' ? 'Tutorial cerrado · Puedes repetirlo cuando quieras desde el Hub.' : undefined);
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

    if (dragging && lastPtr && !stepResolved) {
      if (wasTargetingHoop) rimHoldElapsed += dt;
      aim = computeAim(lastPtr);
    }

    if (callout) {
      callout.age += dt;
      if (callout.age >= callout.duration) callout = null;
    }

    const hero = actors.find((a) => a.isHero);

    if (stepResolved) {
      holdTimer -= dt;
      stepBallPhysics(ball, dt);
      if (holdTimer <= 0) {
        if (mode === 'tutorial') {
          stepIdx += 1;
          if (stepIdx >= TUTORIAL_STEPS.length) {
            saveGameSettings({ tutorialCompleted: true });
            alive = false;
            stage.dispose();
            onExit('¡Tutorial 3D completado! Ya dominas todos los controles pro.');
            return;
          }
          setupScenario();
        } else {
          setupScenario();
        }
      }
    } else if (mode === 'tutorial' && stepIdx === 3) {
      const drv = actors.find((a) => a.id === 'driver');
      if (drv) {
        defenseProgress += dt * 0.44;
        drv.pos.y = lerp(7.5, 1.9, clamp(defenseProgress, 0, 1));
        ball.pos = { x: drv.pos.x + 0.28, y: drv.pos.y, z: 0.35 + Math.abs(Math.sin(t * 9)) * 0.65 };
        if (defenseProgress >= 1.0) {
          defenseProgress = 0;
          drv.pos.y = 7.5;
        }
      }
    } else if (hero) {
      const prevX = hero.pos.x;
      const prevY = hero.pos.y;
      if (ball.mode === 'held' && !dragging) {
        const kx = (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) - (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
        const ky = (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0) - (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0);
        if (kx !== 0 || ky !== 0) {
          driveTarget = null;
          const len = Math.hypot(kx, ky);
          hero.pos.x = clamp(hero.pos.x + (kx / len) * 4.4 * dt, -6.5, 6.5);
          hero.pos.y = clamp(hero.pos.y + (ky / len) * 4.4 * dt, 1.6, 12.4);
          hero.pose = 'dribble';
          if (mode === 'tutorial' && stepIdx === 2 && dist2D(hero.pos, { x: -1.6, y: 7.4 }) > 1.8) {
            completeTutorialStep('¡Dominas el movimiento libre!');
          }
        } else if (driveTarget) {
          const d = dist2D(hero.pos, driveTarget);
          if (d < 0.2) driveTarget = null;
          else {
            hero.pos.x += ((driveTarget.x - hero.pos.x) / d) * Math.min(d, 4.6 * dt);
            hero.pos.y += ((driveTarget.y - hero.pos.y) / d) * Math.min(d, 4.6 * dt);
            hero.pose = 'dribble';
          }
        }
      }
      hero.vel = { x: (hero.pos.x - prevX) / dt, y: (hero.pos.y - prevY) / dt };

      if (ball.mode === 'held') {
        ball.pos = { x: hero.pos.x + hero.facing * 0.34, y: hero.pos.y + 0.08, z: 0.2 + Math.abs(Math.sin(t * 7)) * 0.8 };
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
        if (ball.mode === 'bounce_pass' && ball.flightElapsed >= ball.flightDuration * 0.9) {
          ball.mode = 'held';
          completeTutorialStep('¡Pase picado completado con éxito!');
        } else if (ball.scored) {
          makes += 1;
          streak += 1;
          bestStreak = Math.max(bestStreak, streak);
          if (mode === 'tutorial' && stepIdx === 0) {
            completeTutorialStep('¡Canasta! Pasamos al pase picado.');
          } else {
            stepResolved = true;
            holdTimer = 0.95;
            showCallout(ball.swish ? '¡SWISH!' : '¡CANASTA!', `Racha: ${streak}`, '#27c96d');
            statEl.textContent = `${makes}/${attempts} · Racha ${streak}`;
            badgeEl.textContent = `Mejor racha: ${bestStreak}`;
          }
        } else if (ball.missed && ball.flightElapsed > ball.flightDuration + 0.45) {
          streak = 0;
          stepResolved = true;
          holdTimer = 0.8;
          showCallout('FALLO · PRUEBA EN VERDE', 'Suelta la aguja en la zona verde', '#f59e0b');
          statEl.textContent = `${makes}/${attempts} · Racha ${streak}`;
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
        crowdExcitement: 0.25,
        onFireStreak: streak >= 3 ? 2 : 0,
        homeColor: team.primaryColor,
        awayColor: team.secondaryColor,
        arenaName: mode === 'tutorial' ? 'ACADEMIA COURT HERO' : 'PISTA LIBRE 3D',
        homeShort: team.shortName,
        awayShort: 'LAB',
        homeScore: makes,
        awayScore: attempts,
        quarter: 1,
        shotClock: 24,
        camera,
        arenaStyle: 'european',
        isDerby: false,
        defenseTimingWindow:
          mode === 'tutorial' && stepIdx === 3 && !stepResolved
            ? {
                active: true,
                progress: defenseProgress,
                sweetStart: 0.44,
                sweetEnd: 0.86,
                targetPos: actors.find((a) => a.id === 'driver')?.pos ?? { x: 0, y: 2.5 },
              }
            : null,
      },
      { isAiming: dragging && !stepResolved, dt },
    );

    rafId = requestAnimationFrame(frame);
  }

  setupScenario();
  rafId = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    stage.dispose();
  };
}
