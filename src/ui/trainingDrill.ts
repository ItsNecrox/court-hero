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
  extractStrokeCurve,
  sampleTrajectory,
  solveBallisticVelocity,
  stepBallPhysics,
  type BallState,
} from '../engine/physics.ts';
import type { AimPreview, FloatingCallout } from '../engine/renderer.ts';
import { CourtStage3D } from '../engine/scene3d.ts';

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
  let strokeFloor: Vec2[] = [];

  const camera: Camera25D = { width: 840, height: 500, panX: 0, panY: 0, zoom: 1.03, shakeX: 0, shakeY: 0 };

  const toScreen = (pos: Vec3): Vec2 => {
    if (stage.isWebGLActive()) {
      const sp = stage.projectWorldToScreen(pos.x, pos.y, pos.z);
      return { x: sp.x, y: sp.y };
    }
    return projectCourtToScreen(pos, camera);
  };

  const toFloor = (localPt: Vec2): Vec2 => {
    if (stage.isWebGLActive()) {
      const r = canvas.getBoundingClientRect();
      return stage.screenToCourtFloor(r.left + localPt.x, r.top + localPt.y);
    }
    return screenToCourtFloor(localPt.x, localPt.y, camera);
  };

  function setupRep(): void {
    repDone = false;
    holdTimer = 0;
    aim = null;
    dragging = false;
    strokeScreen = [];
    strokeFloor = [];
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

    if (mode === 'shoot') {
      const rimScreen = toScreen(HOOP_POS);
      const errX = clamp((pt.x - rimScreen.x) / 95, -1, 1);
      const errY = clamp((pt.y - rimScreen.y) / 95, -1, 1);
      const quality = clamp(1 - Math.hypot(errX, errY) * 0.78, 0.2, 0.98);
      const target: Vec3 = { x: HOOP_POS.x + errX * 0.34, y: HOOP_POS.y + errY * 0.25, z: HOOP_POS.z };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target, 1.9);
      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
        drawnStroke: [...strokeScreen],
        targetPos: { x: target.x, y: target.y },
        quality,
        label: quality > 0.78 ? '¡ARCO PERFECTO!' : 'APUNTA AL CENTRO',
      };
    }

    if (mode === 'pass') {
      const mate = actors.find((a) => a.id === 'target_mate')!;
      const curveOffset = extractStrokeCurve(strokeFloor, hero.pos, mate.pos);
      const target3: Vec3 = { x: mate.pos.x, y: mate.pos.y, z: 1.35 };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target3, 0.55, curveOffset);
      const curved = Math.hypot(curveOffset.x, curveOffset.y) > 0.3;
      return {
        kind: 'pass',
        points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
        drawnStroke: [...strokeScreen],
        curveOffset,
        targetPos: { ...mate.pos },
        quality: curved ? 0.94 : 0.6,
        label: curved ? '¡PASE CON CURVA!' : 'CURVA ALREDEDOR DEL DEFENSOR',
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
    canvas.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    strokeScreen = [pt];
    strokeFloor = [toFloor(pt)];
    aim = computeDrillAim(pt);
  };

  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const pt = getCoords(e);
    strokeScreen.push(pt);
    strokeFloor.push(toFloor(pt));
    aim = computeDrillAim(pt);
  };

  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const pt = getCoords(e);
    const selected = computeDrillAim(pt);
    aim = null;
    if (!selected) return;

    const hero = actors.find((a) => a.id === 'hero')!;
    const startBall: Vec3 = { x: hero.pos.x, y: hero.pos.y, z: 1.8 };

    if (mode === 'shoot') {
      const rimScreen = toScreen(HOOP_POS);
      const errX = clamp((pt.x - rimScreen.x) / 95, -1, 1);
      const errY = clamp((pt.y - rimScreen.y) / 95, -1, 1);
      const spread = clamp((95 - career.player.skills[skill]) * 0.0025, 0.02, 0.12);
      const target: Vec3 = {
        x: HOOP_POS.x + errX * 0.25 + (Math.random() * 2 - 1) * spread,
        y: HOOP_POS.y + errY * 0.18 + (Math.random() * 2 - 1) * spread,
        z: HOOP_POS.z,
      };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, target, 1.9);
      hero.hasBall = false;
      hero.pose = 'shoot';
      hero.vz = 2.6;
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
