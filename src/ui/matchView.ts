import type {
  CareerState,
  CourtActor,
  MatchFixture,
  PlayOutcome,
  PlayScenario,
  SpecialEventInvite,
  Team,
  Vec2,
  Vec3,
} from '../types/game.ts';
import { audio } from '../engine/audio.ts';
import {
  COURT_HALF_WIDTH,
  COURT_LENGTH,
  HOOP_POS,
  clamp,
  dist2D,
  isThreePointer,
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
import { createPlayScenario } from '../engine/plays.ts';
import { createLiveMatch, recordPlayOutcome, type LiveMatchState } from '../sim/match.ts';
import { COUNTRIES, WORLD_LEAGUES, getActiveLeague, getCountryById, getTeamInCareer } from '../data/leagues.ts';
import { BADGE_DEFS } from '../data/realism.ts';
import { COACH_PLAYBOOK_OPTIONS } from '../data/v5Data.ts';
import { applyMatchResult, resolveSpecialEvent } from '../sim/career.ts';
import { isDerbyMatchup, resolveArenaStyle } from '../sim/v5Systems.ts';

export function renderMatchView(
  root: HTMLElement,
  career: CareerState,
  onMatchFinished: (toastMsg?: string) => void,
  specialInvite?: SpecialEventInvite,
): () => void {
  const league = getActiveLeague(career);
  let fixture: MatchFixture;
  let homeTeam: Team;
  let awayTeam: Team;
  let playerTeamId = career.teamId;

  if (
    specialInvite &&
    (specialInvite.kind === 'copa_final' ||
      specialInvite.kind === 'national_fiba' ||
      specialInvite.kind === 'fiba_tournament_match' ||
      specialInvite.kind === 'continental_midweek')
  ) {
    if (specialInvite.kind === 'national_fiba' || specialInvite.kind === 'fiba_tournament_match') {
      const myCountry = getCountryById(career.countryId);
      const natOpp =
        (specialInvite.opponentId ? COUNTRIES.find((c) => c.id === specialInvite.opponentId) : undefined) ??
        COUNTRIES.find((c) => c.name === specialInvite.opponentName) ??
        COUNTRIES.find((c) => c.id !== myCountry.id) ??
        COUNTRIES[0];
      const myShort = myCountry.id.toUpperCase().slice(0, 3);
      const oppShort = natOpp.id.toUpperCase().slice(0, 3);

      homeTeam = {
        id: `${myCountry.id}_national`,
        name: `${myCountry.flag} Selección de ${myCountry.name}`,
        shortName: myShort,
        city: career.hometown || myCountry.popularCities[0] || myCountry.name,
        primaryColor: myCountry.nationalColors.primary,
        secondaryColor: myCountry.nationalColors.secondary,
        rating: clamp(career.player.ovr + 4, 80, 94),
        arenaName: specialInvite.kind === 'fiba_tournament_match' ? `FIBA Arena · ${career.activeFibaTournament?.name ?? 'Torneo'}` : `FIBA Arena · ${myCountry.name}`,
        starName: career.player.name,
        starPos: career.player.position,
      };
      awayTeam = {
        id: 'fiba_opp',
        name: `${natOpp.flag} ${natOpp.name}`,
        shortName: oppShort,
        city: natOpp.popularCities[0] ?? natOpp.name,
        primaryColor: natOpp.nationalColors.primary,
        secondaryColor: natOpp.nationalColors.secondary,
        rating: natOpp.nationalRating,
        arenaName: 'FIBA Arena',
        starName: `Estrella ${oppShort}`,
        starPos: 'SF',
      };
      playerTeamId = homeTeam.id;
      fixture = {
        round: career.currentRound,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        isNational: true,
        nationalOpponent: natOpp.name,
        played: false,
      };
    } else if (specialInvite.kind === 'continental_midweek') {
      const myTeam = getTeamInCareer(career, career.teamId).team;
      const euroOpp =
        WORLD_LEAGUES.euroleague.teams.find((t) => t.id === specialInvite.opponentId || t.name === specialInvite.opponentName) ??
        WORLD_LEAGUES.euroleague.teams[0];
      homeTeam = myTeam;
      awayTeam = euroOpp;
      fixture = {
        round: career.currentRound,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        isContinental: true,
        played: false,
      };
    } else {
      const myTeam = getTeamInCareer(career, career.teamId).team;
      const cupOpp =
        league.teams.find((t) => t.name === specialInvite.opponentName) ??
        league.teams.find((t) => t.id !== career.teamId)!;
      homeTeam = myTeam;
      awayTeam = cupOpp;
      fixture = {
        round: career.currentRound,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        isCup: true,
        played: false,
      };
    }
  } else {
    fixture = career.inPlayoffs
      ? career.playoffMatches.find(
          (m) => !m.played && (m.homeTeamId === career.teamId || m.awayTeamId === career.teamId),
        )!
      : career.schedule.find(
          (m) =>
            m.round === career.currentRound &&
            !m.played &&
            (m.homeTeamId === career.teamId || m.awayTeamId === career.teamId),
        )!;
    homeTeam = getTeamInCareer(career, fixture.homeTeamId).team;
    awayTeam = getTeamInCareer(career, fixture.awayTeamId).team;
  }

  const isDerby = !specialInvite && isDerbyMatchup(career, fixture.homeTeamId, fixture.awayTeamId);
  fixture.isDerby = isDerby;
  const arenaStyle = resolveArenaStyle(career, Boolean(fixture.isNational), Boolean(fixture.isContinental));

  const match: LiveMatchState = createLiveMatch({
    fixture,
    homeTeam,
    awayTeam,
    playerTeamId,
    player: career.player,
    roster: career.roster,
    league,
    attitude: career.attitude,
    seedOffset: career.season * 13 + career.currentRound * 7 + career.careerTotals.games,
  });

  const attLabel =
    career.attitude === 'all_out'
      ? 'A Tope'
      : career.attitude === 'conservative'
        ? 'Conservador'
        : 'Equilibrado';

  const subTitle = specialInvite
    ? specialInvite.title
    : fixture.isPlayoff
      ? `PLAYOFFS · ${fixture.playoffStage}`
      : `${isDerby ? '🔥 DERBI · ' : ''}${league.name} · Jornada ${fixture.round}`;

  root.innerHTML = `
    <main class="match-fullscreen">
      <div class="canvas-container match-fullscreen-stage" id="court-canvas-wrap"></div>

      <!-- Top Floating Score! Hero Broadcast Bar -->
      <header class="match-float-top">
        <div class="scorebug-glass">
          <span class="team-pill"><span class="dot" style="background:${homeTeam.primaryColor}"></span>${homeTeam.shortName} <strong id="hud-home-score">${match.homeScore}</strong></span>
          <span class="score-sep">—</span>
          <span class="team-pill"><strong id="hud-away-score">${match.awayScore}</strong> ${awayTeam.shortName}<span class="dot" style="background:${awayTeam.primaryColor}"></span></span>
          <span class="clock-pill" id="hud-quarter">Q1</span>
          <span class="clock-pill shot-pill" id="hud-shotclock">24s</span>
          <span class="meta-pill" id="hud-play-num">Jugada 1/${match.plays.length}</span>
          <span class="meta-pill" id="hud-stars-inline" title="Objetivos 3 Estrellas">☆☆☆</span>
        </div>

        <div class="match-float-actions">
          <span class="meta-pill" id="hud-fouls" title="Faltas personales">Faltas 0/${league.foulLimit}</span>
          <span class="meta-pill gold" id="hud-rewinds" title="Rewinds disponibles">↺ ${match.rewindsLeft}</span>
          <button type="button" id="camera-mode-btn" class="hud-pill-btn" title="Cambiar ángulo de cámara 3D">Cámara: Score! Hero</button>
          <button type="button" id="pump-fake-btn" class="hud-pill-btn" title="Haz saltar al defensor cercano [Tecla F]">Finta [F]</button>
          <button type="button" id="coach-playbook-btn" class="hud-pill-btn accent" title="Tiempo Muerto: elige el sistema ofensivo">Pizarra</button>
          <button type="button" id="rewind-play-btn" class="hud-pill-btn gold" style="display:none;">↺ Repetir Jugada</button>
          <button type="button" id="toggle-stats-btn" class="hud-pill-btn">Stats</button>
          <button type="button" id="match-mute-btn" class="hud-pill-btn">${audio.isMuted() ? 'Audio: OFF' : 'Audio: ON'}</button>
        </div>
      </header>

      <!-- Floating Coach Playbook Drawer -->
      <div id="playbook-drawer" class="match-float-drawer" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.65rem;">
          <strong style="font-size:0.95rem;color:var(--accent-gold);">TIEMPO MUERTO · PIZARRA DEL ENTRENADOR</strong>
          <button type="button" id="close-playbook-btn" class="hud-pill-btn">Cerrar</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:0.5rem;">
          ${COACH_PLAYBOOK_OPTIONS.map(
            (opt) => `
            <button type="button" class="btn btn-ghost playbook-opt-btn" data-play-kind="${opt.kind}" style="text-align:left;padding:0.6rem 0.75rem;display:grid;gap:0.18rem;border-color:var(--border-strong);background:rgba(15,20,30,0.85);">
              <strong style="color:var(--ink-primary);font-size:0.86rem;">${opt.name}</strong>
              <span style="color:var(--accent-gold);font-size:0.74rem;">${opt.tag}</span>
            </button>`,
          ).join('')}
        </div>
      </div>

      <!-- Collapsible Floating Live Stats & Play-by-Play Drawer -->
      <aside id="match-stats-drawer" class="match-stats-drawer" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
          <h2 class="panel-title" style="margin:0;">#${career.player.number} ${career.player.name} · ${subTitle} (${attLabel})</h2>
          <button type="button" id="close-stats-btn" class="hud-pill-btn">Cerrar</button>
        </div>
        <div class="live-box-grid" id="live-box-grid"></div>
        <div style="margin-top:0.75rem;">
          <h3 class="panel-title" style="font-size:0.9rem;">Objetivos 3 Estrellas</h3>
          <ul id="star-goals-list" style="list-style:none;margin:0;padding:0;display:grid;gap:0.35rem;font-size:0.82rem;"></ul>
        </div>
        <div style="margin-top:0.75rem;">
          <h3 class="panel-title" style="font-size:0.9rem;">Retransmisión en Vivo</h3>
          <ul class="pbp-list" id="pbp-list"></ul>
        </div>
      </aside>

      <!-- Bottom Floating Score! Hero Play Prompt -->
      <div class="match-float-bottom" id="match-float-bottom" style="transition: opacity 0.2s ease, transform 0.2s ease;">
        <div class="play-banner-glass">
          <div>
            <h2 id="play-title"></h2>
            <p id="play-instruction"></p>
          </div>
          <span class="bonus-tag" id="play-bonus"></span>
        </div>
      </div>
    </main>
  `;

  const canvasWrap = root.querySelector('#court-canvas-wrap') as HTMLElement;
  const floatBottom = root.querySelector('#match-float-bottom') as HTMLElement;
  const stage = new CourtStage3D(canvasWrap, {
    homeColor: homeTeam.primaryColor,
    awayColor: awayTeam.primaryColor,
    homeShort: homeTeam.shortName,
    arenaStyle,
    isDerby,
    cameraMode: 'score_hero',
  });
  const canvas = stage.getInputCanvas();
  const hudHomeScore = root.querySelector('#hud-home-score') as HTMLElement;
  const hudAwayScore = root.querySelector('#hud-away-score') as HTMLElement;
  const hudPlayNum = root.querySelector('#hud-play-num') as HTMLElement;
  const hudStarsInline = root.querySelector('#hud-stars-inline') as HTMLElement;
  const hudFouls = root.querySelector('#hud-fouls') as HTMLElement;
  const hudRewinds = root.querySelector('#hud-rewinds') as HTMLElement;
  const hudQuarter = root.querySelector('#hud-quarter') as HTMLElement;
  const hudShotClock = root.querySelector('#hud-shotclock') as HTMLElement;
  const cameraModeBtn = root.querySelector('#camera-mode-btn') as HTMLButtonElement;
  const rewindBtn = root.querySelector('#rewind-play-btn') as HTMLButtonElement;
  const pumpFakeBtn = root.querySelector('#pump-fake-btn') as HTMLButtonElement;
  const coachPlaybookBtn = root.querySelector('#coach-playbook-btn') as HTMLButtonElement;
  const playbookDrawer = root.querySelector('#playbook-drawer') as HTMLElement;
  const statsDrawer = root.querySelector('#match-stats-drawer') as HTMLElement;
  const toggleStatsBtn = root.querySelector('#toggle-stats-btn') as HTMLButtonElement;
  const playTitleEl = root.querySelector('#play-title') as HTMLElement;
  const playInstEl = root.querySelector('#play-instruction') as HTMLElement;
  const playBonusEl = root.querySelector('#play-bonus') as HTMLElement;
  const liveBoxGrid = root.querySelector('#live-box-grid') as HTMLElement;
  const starGoalsList = root.querySelector('#star-goals-list') as HTMLElement;
  const pbpList = root.querySelector('#pbp-list') as HTMLElement;
  const muteBtn = root.querySelector('#match-mute-btn') as HTMLButtonElement;

  toggleStatsBtn.addEventListener('click', () => {
    audio.uiClick();
    statsDrawer.style.display = statsDrawer.style.display === 'none' ? 'block' : 'none';
  });
  root.querySelector('#close-stats-btn')?.addEventListener('click', () => {
    audio.uiClick();
    statsDrawer.style.display = 'none';
  });

  cameraModeBtn.addEventListener('click', () => {
    audio.uiClick();
    const next = stage.getCameraMode() === 'score_hero' ? 'broadcast' : 'score_hero';
    stage.setCameraMode(next);
    cameraModeBtn.textContent = next === 'score_hero' ? 'Cámara: Score! Hero' : 'Cámara: TV';
  });

  muteBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    muteBtn.textContent = muted ? 'Audio: OFF' : 'Audio: ON';
  });

  // ====== Play Simulation Runtime State ======
  let activePlay: PlayScenario = clonePlay(match.plays[0]);
  let ball: BallState = initBallForPlay(activePlay);
  let aim: AimPreview | null = null;
  let callout: FloatingCallout | null = null;
  let shotClock = activePlay.shotClockSec;
  let playElapsed = 0;
  let playResolved = false;
  let resolveHoldTimer = 0;
  let replayActive = false;
  let pendingOutcome: PlayOutcome | null = null;
  let hitStopTimer = 0;
  let crowdExcitement = isDerby ? 0.55 : 0.25;
  let cameraZoomTarget = 1.0;
  let cameraShakeMag = 0;
  let lastPasserWasHero = false;
  let lastShooterId = 'hero';
  let lastShotOrigin: Vec2 = { x: 0, y: 6 };
  let lastShotContest = 99;
  let lastShotWasThree = false;
  let lastShotWasFreeThrow = false;
  let dribblesUsed = 0;
  let driveTarget: Vec2 | null = null;
  let dunkState: { actorId: string; startPos: Vec2; progress: number; isAlleyOop: boolean } | null = null;
  let pumpFakeUsedThisPlay = false;
  let pumpFakeBonusActive = false;
  let coachTimeoutUsed = false;

  const hasBadge = (id: CareerState['player']['badges'][number]) => career.player.badges.includes(id);

  let defenseProgress = 0;
  let defenseTriggered = false;
  const defenseSweetStart = 0.54;
  const defenseSweetEnd = clamp(
    0.72 +
      (career.player.skills.defense - 55) * 0.0028 +
      (hasBadge('lockdown_wall') ? 0.06 : 0) -
      (league.difficultyScale - 0.9) * 0.08,
    0.66,
    0.88,
  );

  const camera: Camera25D = {
    width: 800,
    height: 500,
    panX: 0,
    panY: 0,
    zoom: 1.0,
    shakeX: 0,
    shakeY: 0,
  };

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

  let dragging = false;
  let dragPointerId: number | null = null;
  let strokeScreenPoints: Vec2[] = [];
  let strokeFloorPoints: Vec2[] = [];

  rewindBtn.addEventListener('click', () => {
    if (!playResolved || !pendingOutcome || pendingOutcome.success || match.rewindsLeft <= 0) return;
    audio.unlock();
    audio.uiClick();
    match.rewindsLeft -= 1;
    rewindBtn.style.display = 'none';
    loadPlay(match.currentPlayIndex);
    triggerCallout('↺ REWIND', '¡Inténtalo con otro ángulo o curva!', '#e6b325');
  });

  function triggerPumpFake(): void {
    if (playResolved || pumpFakeUsedThisPlay || activePlay.kind === 'defense_stop' || activePlay.kind === 'free_throw') return;
    const hero = activePlay.actors.find((a) => a.isHero && a.hasBall);
    if (!hero || ball.mode !== 'held') return;
    audio.unlock();
    audio.squeak();
    pumpFakeUsedThisPlay = true;
    pumpFakeBonusActive = true;
    hero.pose = 'shoot';
    hero.poseTimer = 0.28;

    // Make the closest defender bite on the pump fake and leap into the air!
    let closestDef: CourtActor | null = null;
    let bestD = 99;
    for (const a of activePlay.actors) {
      if (a.team !== 'defense') continue;
      const d = dist2D(a.pos, hero.pos);
      if (d < bestD) {
        bestD = d;
        closestDef = a;
      }
    }
    if (closestDef && bestD < 3.6) {
      closestDef.pose = 'jump_block';
      closestDef.poseTimer = 0.85;
      closestDef.vz = 4.4;
      closestDef.pos.x += (closestDef.pos.x >= hero.pos.x ? 1 : -1) * 0.45;
      triggerCallout('¡FINTA DE TIRO!', '¡El defensor muerde el engaño! Tira ahora para +precisión o 2+1', '#27c96d');
    } else {
      triggerCallout('¡FINTA!', 'Amasas espacio para el lanzamiento', '#e6b325');
    }
    updateHud();
  }

  pumpFakeBtn.addEventListener('click', () => triggerPumpFake());

  coachPlaybookBtn.addEventListener('click', () => {
    if (coachTimeoutUsed || playResolved) return;
    audio.unlock();
    audio.whistle();
    playbookDrawer.style.display = playbookDrawer.style.display === 'none' ? 'block' : 'none';
  });

  root.querySelector('#close-playbook-btn')?.addEventListener('click', () => {
    playbookDrawer.style.display = 'none';
  });

  root.querySelectorAll<HTMLButtonElement>('.playbook-opt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (coachTimeoutUsed || playResolved) return;
      const chosenKind = btn.dataset.playKind as PlayScenario['kind'];
      coachTimeoutUsed = true;
      playbookDrawer.style.display = 'none';
      const myClub = fixture.homeTeamId === playerTeamId ? homeTeam : awayTeam;
      const oppClub = fixture.homeTeamId === playerTeamId ? awayTeam : homeTeam;
      const customPlay = createPlayScenario({
        index: match.currentPlayIndex,
        kind: chosenKind,
        quarter: activePlay.quarter,
        gameClockSec: activePlay.gameClockSec,
        player: career.player,
        team: myClub,
        opponent: oppClub,
        league,
        seed: career.season * 97 + match.currentPlayIndex * 23 + Date.now() % 100,
        roster: career.roster,
      });
      match.plays[match.currentPlayIndex] = customPlay;
      loadPlay(match.currentPlayIndex);
      triggerCallout('📋 PIZARRA EJECUTADA', `${customPlay.title} listo tras Tiempo Muerto`, '#e6b325');
    });
  });

  function clonePlay(src: PlayScenario): PlayScenario {
    return {
      ...src,
      bonusObjective: { ...src.bonusObjective },
      actors: src.actors.map((a) => ({
        ...a,
        pos: { ...a.pos },
        vel: { ...a.vel },
        targetPos: { ...a.targetPos },
        secondaryTarget: a.secondaryTarget ? { ...a.secondaryTarget } : undefined,
      })),
    };
  }

  function initBallForPlay(play: PlayScenario): BallState {
    const holder = play.actors.find((a) => a.hasBall) ?? play.actors[0];
    return createInitialBall(holder.id, {
      x: holder.pos.x + holder.facing * 0.36,
      y: holder.pos.y + 0.1,
      z: 1.0,
    });
  }

  function loadPlay(index: number): void {
    activePlay = clonePlay(match.plays[index]);
    ball = initBallForPlay(activePlay);
    aim = null;
    callout = null;
    replayActive = false;
    shotClock = activePlay.shotClockSec;
    playElapsed = 0;
    playResolved = false;
    resolveHoldTimer = 0;
    pendingOutcome = null;
    hitStopTimer = 0;
    cameraZoomTarget = activePlay.isClutch ? 1.05 : 1.0;
    crowdExcitement = activePlay.isClutch ? 0.68 : isDerby ? 0.55 : 0.25;
    lastPasserWasHero = false;
    lastShooterId = 'hero';
    lastShotWasThree = false;
    lastShotWasFreeThrow = activePlay.kind === 'free_throw';
    dribblesUsed = 0;
    driveTarget = null;
    dunkState = null;
    pumpFakeUsedThisPlay = false;
    pumpFakeBonusActive = false;
    defenseProgress = 0;
    defenseTriggered = false;
    dragging = false;
    strokeScreenPoints = [];
    strokeFloorPoints = [];
    rewindBtn.style.display = 'none';
    playbookDrawer.style.display = 'none';
    updateHud();
  }

  function updateHud(): void {
    hudHomeScore.textContent = String(match.homeScore);
    hudAwayScore.textContent = String(match.awayScore);
    hudPlayNum.textContent = `${Math.min(match.currentPlayIndex + 1, match.plays.length)} / ${match.plays.length}`;
    hudFouls.textContent = `${match.box.fouls}/${league.foulLimit}`;
    hudFouls.style.color = match.box.fouls >= league.foulLimit - 1 ? 'var(--accent-danger)' : 'var(--ink-primary)';
    hudRewinds.textContent = `↺ ${match.rewindsLeft}`;
    hudQuarter.textContent = `Q${activePlay.quarter}`;
    hudShotClock.textContent = `${Math.max(0, Math.ceil(shotClock))}s`;
    const heroHasBall = activePlay.actors.some((a) => a.isHero && a.hasBall) && ball.mode === 'held';
    pumpFakeBtn.disabled =
      playResolved || pumpFakeUsedThisPlay || !heroHasBall || activePlay.kind === 'defense_stop' || activePlay.kind === 'free_throw';
    coachPlaybookBtn.disabled = coachTimeoutUsed || playResolved;
    coachPlaybookBtn.textContent = coachTimeoutUsed ? 'Pizarra (Usada)' : 'Pizarra (TM)';
    playTitleEl.textContent = `${activePlay.title} · ${activePlay.subtitle}`;
    playInstEl.textContent = activePlay.instruction;
    playBonusEl.textContent = `Bonus ★: ${activePlay.bonusObjective.description}`;

    const b = match.box;
    liveBoxGrid.innerHTML = `
      <div class="live-stat-cell"><strong>${b.points}</strong><span>PTS</span></div>
      <div class="live-stat-cell"><strong>${b.assists}</strong><span>AST</span></div>
      <div class="live-stat-cell"><strong>${b.rebounds}</strong><span>REB</span></div>
      <div class="live-stat-cell"><strong>${b.steals}/${b.blocks}</strong><span>ROB/TAP</span></div>
      <div class="live-stat-cell"><strong>${b.fgMade}/${b.fgAttempted}</strong><span>TC</span></div>
      <div class="live-stat-cell"><strong style="color:var(--accent-gold)">${b.rating.toFixed(1)}</strong><span>NOTA</span></div>
    `;

    const earnedStars = match.starGoals.filter((g) => g.achieved).length;
    hudStarsInline.textContent = '★'.repeat(earnedStars) + '☆'.repeat(3 - earnedStars);
    hudStarsInline.style.color = earnedStars > 0 ? 'var(--accent-gold)' : 'var(--ink-secondary)';

    starGoalsList.innerHTML = match.starGoals
      .map(
        (g) => `
        <li style="display:flex;align-items:center;gap:0.45rem;color:${g.achieved ? 'var(--ink-primary)' : 'var(--ink-secondary)'}">
          <span style="color:${g.achieved ? 'var(--accent-gold)' : 'rgba(255,255,255,0.22)'};font-size:1rem;">★</span>
          <span>${g.label}</span>
        </li>`,
      )
      .join('');

    pbpList.innerHTML = match.log
      .slice(0, 8)
      .map(
        (line) => `
        <li class="pbp-item ${line.highlight ?? 'neutral'}">
          <span class="pbp-time">Q${line.quarter} ${line.clock}</span>${line.text}
        </li>`,
      )
      .join('');
  }

  function triggerCallout(text: string, subtext: string, color: string): void {
    callout = { text, subtext, color, age: 0, duration: 1.65 };
  }

  function finishCurrentPlay(outcome: PlayOutcome): void {
    if (playResolved) return;
    playResolved = true;
    pendingOutcome = outcome;
    const isHighlight = outcome.dunk || outcome.heroBlock || (outcome.swish && (outcome.threePointer || activePlay.isClutch)) || outcome.andOne;
    replayActive = Boolean(isHighlight);
    const canRewind = !outcome.success && match.rewindsLeft > 0;
    resolveHoldTimer = canRewind ? 2.5 : isHighlight ? 1.85 : 1.45;
    if (canRewind) {
      rewindBtn.textContent = `↺ Repetir Jugada (${match.rewindsLeft})`;
      rewindBtn.style.display = 'inline-flex';
    }
    dragging = false;
    aim = null;
    if (outcome.success) {
      crowdExcitement = 1.0;
      for (const a of activePlay.actors) {
        if (a.isHero) a.pose = 'celebrate';
      }
    }
  }

  function evaluateBonus(outcome: PlayOutcome): boolean {
    switch (activePlay.bonusObjective.checkType) {
      case 'assist':
        return outcome.heroAssisted || outcome.swish;
      case 'dunk_or_oop':
        return outcome.dunk || outcome.swish;
      case 'three_pt':
        return outcome.success && outcome.threePointer;
      case 'swish':
        return outcome.swish || outcome.dunk;
      case 'defend_stop':
        return outcome.success && (outcome.heroBlock || outcome.heroSteal);
      case 'score_play':
      default:
        return outcome.success;
    }
  }

  function getNearestDefenderDist(pos: Vec2): number {
    let minD = 99;
    for (const a of activePlay.actors) {
      if (a.team !== 'defense') continue;
      minD = Math.min(minD, dist2D(pos, a.pos));
    }
    return minD;
  }

  function computeAimPreview(pointerScreen: Vec2): AimPreview | null {
    if (playResolved || activePlay.kind === 'defense_stop' || ball.mode !== 'held' || !ball.holderId) {
      return null;
    }
    const holder = activePlay.actors.find((a) => a.id === ball.holderId);
    if (!holder || holder.team !== 'offense') return null;

    const rimScreen = toScreen(HOOP_POS);
    const distToRimPx = Math.hypot(pointerScreen.x - rimScreen.x, pointerScreen.y - rimScreen.y);
    const floorTarget = toFloor(pointerScreen);
    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.75 };

    // 1. Pass / Curved Pass / Alley-Oop
    if (activePlay.kind !== 'free_throw' && activePlay.passesMade < activePlay.maxPasses) {
      let bestMate: CourtActor | null = null;
      let bestMatePx = 70;
      for (const a of activePlay.actors) {
        if (a.team !== 'offense' || a.id === holder.id) continue;
        const ms = toScreen({ x: a.pos.x, y: a.pos.y, z: 1.1 });
        const dPx = Math.hypot(pointerScreen.x - ms.x, pointerScreen.y - ms.y);
        const leadDist = dist2D(floorTarget, a.targetPos);
        const scorePx = Math.min(dPx, leadDist * 30);
        if (scorePx < bestMatePx) {
          bestMatePx = scorePx;
          bestMate = a;
        }
      }

      if (bestMate) {
        const leadTarget: Vec2 = {
          x: lerp(bestMate.pos.x, bestMate.targetPos.x, 0.5),
          y: lerp(bestMate.pos.y, bestMate.targetPos.y, 0.5),
        };
        const isAlleyOop =
          dist2D(leadTarget, { x: HOOP_POS.x, y: HOOP_POS.y }) < 3.45 &&
          dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) > 2.7;
        const curveOffset = isAlleyOop
          ? { x: 0, y: 0 }
          : extractStrokeCurve(strokeFloorPoints, holder.pos, leadTarget);
        const isCurved = Math.hypot(curveOffset.x, curveOffset.y) > 0.25;

        const target3: Vec3 = isAlleyOop
          ? { x: lerp(leadTarget.x, HOOP_POS.x, 0.52), y: lerp(leadTarget.y, HOOP_POS.y, 0.52), z: 2.95 }
          : { x: leadTarget.x, y: leadTarget.y, z: 1.35 };
        const { vel, curveAccel, flightTime } = solveBallisticVelocity(
          startBall,
          target3,
          isAlleyOop ? 1.55 : 0.48,
          curveOffset,
        );

        const label = isAlleyOop
          ? `¡ALLEY-OOP A ${bestMate.name.split(' ')[0].toUpperCase()} #${bestMate.number}!`
          : isCurved
            ? `CURVA A ${bestMate.name.split(' ')[0].toUpperCase()} #${bestMate.number}`
            : `PASE A ${bestMate.name.split(' ')[0].toUpperCase()} #${bestMate.number}`;

        return {
          kind: isAlleyOop ? 'lob' : 'pass',
          points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
          drawnStroke: [...strokeScreenPoints],
          curveOffset,
          targetPos: leadTarget,
          targetActorId: bestMate.id,
          quality: isCurved ? 0.96 : 0.88,
          label,
        };
      }
    }

    // 2. Shot or Dunk toward Rim
    const aimingAtRim =
      activePlay.kind === 'free_throw' ||
      distToRimPx < 105 ||
      (floorTarget.y < 3.4 && Math.abs(floorTarget.x) < 2.6);

    if (aimingAtRim) {
      const holderDistToHoop = dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y });
      const nearestDef = getNearestDefenderDist(holder.pos);
      const dunkRange = holder.isHero && hasBadge('aerial_finisher') ? 4.7 : 4.15;
      const canDunk =
        activePlay.kind !== 'free_throw' &&
        holderDistToHoop < dunkRange &&
        nearestDef > 1.05 &&
        (holder.isHero ? career.player.skills.athleticism >= 54 : true);

      if (canDunk) {
        const solved = solveBallisticVelocity(
          { x: holder.pos.x, y: holder.pos.y, z: 1.5 },
          { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z + 0.1 },
          0.95,
        );
        return {
          kind: 'dunk',
          points: sampleTrajectory({ x: holder.pos.x, y: holder.pos.y, z: 1.5 }, solved.vel, 0.45, 12),
          drawnStroke: [...strokeScreenPoints],
          targetPos: { x: HOOP_POS.x, y: HOOP_POS.y },
          quality: 0.98,
          label: nearestDef < 1.8 ? '¡POSTER DUNK (OPC. 2+1)!' : '¡ENTRADA A MATE!',
        };
      }

      const normErrX = clamp((pointerScreen.x - rimScreen.x) / 95, -1, 1);
      const normErrY = clamp((pointerScreen.y - rimScreen.y) / 95, -1, 1);
      const aimPrecision = clamp(1 - Math.hypot(normErrX, normErrY) * 0.72, 0.25, 1);
      const is3 = activePlay.kind !== 'free_throw' && isThreePointer(holder.pos);
      const contestPenalty = nearestDef < 1.35 ? 0.28 : nearestDef < 2.1 ? 0.12 : 0;
      const quality = clamp(aimPrecision - contestPenalty, 0.22, 0.98);

      const previewTarget: Vec3 = {
        x: HOOP_POS.x + normErrX * 0.34,
        y: HOOP_POS.y + normErrY * 0.28,
        z: HOOP_POS.z,
      };
      const arcBoost = is3 ? 2.15 : activePlay.kind === 'free_throw' ? 1.55 : 1.78;
      const shotCurve = extractStrokeCurve(strokeFloorPoints, holder.pos, { x: previewTarget.x, y: previewTarget.y });
      const dampCurve = { x: shotCurve.x * 0.35, y: shotCurve.y * 0.2 };
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(startBall, previewTarget, arcBoost, dampCurve);

      const shotLabel =
        activePlay.kind === 'free_throw'
          ? quality > 0.78
            ? 'TIRO LIBRE · SWISH'
            : 'TIRO LIBRE'
          : is3
            ? nearestDef < 1.5
              ? 'TRIPLE PUNTEADO'
              : quality > 0.78
                ? 'TRIPLE · ZONA SWISH'
                : 'TRIPLE (3 PTS)'
            : nearestDef < 1.5
              ? 'TIRO PUNTEADO'
              : quality > 0.78
                ? 'TIRO · ZONA SWISH'
                : 'TIRO EN SUSPENSIÓN';

      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, vel, flightTime, 20, curveAccel),
        drawnStroke: [...strokeScreenPoints],
        curveOffset: dampCurve,
        targetPos: { x: previewTarget.x, y: previewTarget.y },
        quality,
        label: shotLabel,
      };
    }

    // 3. Open Space Dribble / Crossover
    if (activePlay.kind !== 'free_throw' && dribblesUsed < 2 && dist2D(holder.pos, floorTarget) > 1.1) {
      const clampedDest: Vec2 = {
        x: clamp(floorTarget.x, -COURT_HALF_WIDTH + 0.8, COURT_HALF_WIDTH - 0.8),
        y: clamp(floorTarget.y, 1.8, COURT_LENGTH - 1.5),
      };
      const pts: Vec3[] = [];
      for (let i = 0; i <= 10; i++) {
        pts.push({
          x: lerp(holder.pos.x, clampedDest.x, i / 10),
          y: lerp(holder.pos.y, clampedDest.y, i / 10),
          z: 0.15,
        });
      }
      return {
        kind: 'drive',
        points: pts,
        drawnStroke: [...strokeScreenPoints],
        targetPos: clampedDest,
        quality: 0.85,
        label: 'BOTAR / ROMPER',
      };
    }

    return null;
  }

  function executeAim(selected: AimPreview, pointerScreen: Vec2): void {
    const holder = activePlay.actors.find((a) => a.id === ball.holderId);
    if (!holder) return;

    audio.unlock();
    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.85 };

    if (selected.kind === 'drive' && selected.targetPos) {
      dribblesUsed += 1;
      driveTarget = { ...selected.targetPos };
      holder.pose = 'dribble';
      audio.squeak();
      audio.bounce(0.75);
      return;
    }

    if ((selected.kind === 'pass' || selected.kind === 'lob') && selected.targetActorId) {
      const mate = activePlay.actors.find((a) => a.id === selected.targetActorId);
      if (!mate) return;
      activePlay.passesMade += 1;
      lastPasserWasHero = holder.isHero;

      if (holder.isHero && holder.secondaryTarget) {
        holder.targetPos = { ...holder.secondaryTarget };
        holder.cutDelay = 0;
      }

      const leadTarget: Vec2 = {
        x: lerp(mate.pos.x, mate.targetPos.x, 0.55),
        y: lerp(mate.pos.y, mate.targetPos.y, 0.55),
      };
      const isLob = selected.kind === 'lob';
      const curveOffset = isLob ? { x: 0, y: 0 } : selected.curveOffset ?? { x: 0, y: 0 };
      const target3: Vec3 = isLob
        ? { x: lerp(leadTarget.x, HOOP_POS.x, 0.5), y: lerp(leadTarget.y, HOOP_POS.y, 0.5), z: 2.85 }
        : { x: leadTarget.x, y: leadTarget.y, z: 1.35 };

      const { vel, curveAccel, flightTime } = solveBallisticVelocity(
        startBall,
        target3,
        isLob ? 1.55 : 0.45,
        curveOffset,
      );
      holder.hasBall = false;
      holder.pose = 'pass';
      holder.poseTimer = 0.45;
      ball.mode = isLob ? 'lob' : 'pass';
      ball.holderId = null;
      ball.targetActorId = mate.id;
      ball.pos = { ...startBall };
      ball.vel = vel;
      ball.curveAccel = curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = flightTime;
      audio.pass();

      if (!isLob) {
        const passSkill = holder.isHero ? career.player.skills.passing : holder.skillRating;
        const badgeBonus = holder.isHero && hasBadge('floor_general') ? 0.08 : 0;
        const interceptRadius = clamp(
          0.62 - (passSkill - 60) * 0.0042 - badgeBonus + (league.difficultyScale - 0.9) * 0.12,
          0.32,
          0.66,
        );
        const sampledPts = sampleTrajectory(startBall, vel, flightTime, 20, curveAccel);
        for (const def of activePlay.actors) {
          if (def.team !== 'defense') continue;
          let hitStep = -1;
          for (let i = 3; i < sampledPts.length - 2; i++) {
            const p = sampledPts[i];
            if (p.z < 2.25 && dist2D({ x: p.x, y: p.y }, def.pos) < interceptRadius) {
              hitStep = i;
              break;
            }
          }
          if (hitStep >= 0) {
            const hitRatio = hitStep / sampledPts.length;
            setTimeout(() => {
              if (playResolved || !alive) return;
              audio.whistle();
              ball.mode = 'loose';
              ball.curveAccel = { x: 0, y: 0 };
              ball.vel = { x: (def.pos.x >= 0 ? 1 : -1) * 2.5, y: 2.2, z: 2.6 };
              triggerCallout('¡PASE INTERCEPTADO!', `Prueba a curvar el trazo alrededor de ${def.name}`, '#e54d42');
              finishCurrentPlay({
                success: false,
                pointsScored: 0,
                heroScored: false,
                heroAssisted: false,
                heroSteal: false,
                heroBlock: false,
                heroRebound: false,
                turnover: true,
                swish: false,
                dunk: false,
                threePointer: false,
                freeThrow: false,
                summary: `Pérdida: pase interceptado por ${def.name}.`,
                ratingDelta: -0.7,
                bonusAchieved: false,
              });
            }, Math.round(flightTime * hitRatio * 950));
            return;
          }
        }
      }
      return;
    }

    if (selected.kind === 'dunk') {
      lastShooterId = holder.id;
      lastShotOrigin = { ...holder.pos };
      lastShotContest = getNearestDefenderDist(holder.pos);
      lastShotWasThree = false;
      lastShotWasFreeThrow = false;
      dunkState = {
        actorId: holder.id,
        startPos: { ...holder.pos },
        progress: 0,
        isAlleyOop: false,
      };
      holder.pose = 'dunk';
      audio.squeak();
      cameraZoomTarget = 1.14;
      return;
    }

    if (selected.kind === 'shot') {
      lastShooterId = holder.id;
      lastShotOrigin = { ...holder.pos };
      lastShotWasFreeThrow = activePlay.kind === 'free_throw';
      lastShotWasThree = !lastShotWasFreeThrow && isThreePointer(holder.pos);

      const rimScreen = toScreen(HOOP_POS);
      const normErrX = clamp((pointerScreen.x - rimScreen.x) / 95, -1, 1);
      const normErrY = clamp((pointerScreen.y - rimScreen.y) / 95, -1, 1);
      const nearestDef = getNearestDefenderDist(holder.pos);
      lastShotContest = nearestDef;

      const shooterSkill = holder.isHero
        ? lastShotWasThree
          ? career.player.skills.threePoint
          : career.player.skills.finishing
        : holder.skillRating;

      const badgePrecision =
        holder.isHero && lastShotWasThree && hasBadge('sniper_675')
          ? 0.90
          : holder.isHero && activePlay.isClutch && hasBadge('clutch_gene')
            ? 0.86
            : 1.0;
      const attitudePrecision = career.attitude === 'all_out' ? 0.86 : career.attitude === 'conservative' ? 1.08 : 1.0;
      const moraleFactor = career.player.morale >= 80 ? 0.92 : career.player.morale < 40 ? 1.12 : 1.0;
      const fatigueFactor = career.player.energy < 35 ? 0.14 : 0;
      const contestNoise = nearestDef < 1.35 ? 0.24 : nearestDef < 2.0 ? 0.10 : 0.02;
      const skillVariance = clamp(
        (96 - shooterSkill) * 0.0042 * league.difficultyScale * attitudePrecision * moraleFactor * badgePrecision,
        0.022,
        0.26,
      );
      const totalSpread = skillVariance + contestNoise + fatigueFactor;

      const jitterX = (Math.random() * 2 - 1) * totalSpread;
      const jitterY = (Math.random() * 2 - 1) * totalSpread * 0.85;
      const targetX = HOOP_POS.x + normErrX * 0.23 + jitterX;
      const targetY = HOOP_POS.y + normErrY * 0.18 + jitterY;

      const arcBoost = lastShotWasThree ? 2.15 : lastShotWasFreeThrow ? 1.55 : 1.78;
      const { vel, curveAccel, flightTime } = solveBallisticVelocity(
        startBall,
        { x: targetX, y: targetY, z: HOOP_POS.z },
        arcBoost,
        selected.curveOffset ?? { x: 0, y: 0 },
      );

      holder.hasBall = false;
      holder.pose = 'shoot';
      holder.poseTimer = 0.7;
      holder.vz = lastShotWasFreeThrow ? 0.8 : 2.9;

      ball.mode = 'shot';
      ball.holderId = null;
      ball.pos = { ...startBall };
      ball.vel = vel;
      ball.curveAccel = curveAccel;
      ball.flightElapsed = 0;
      ball.flightDuration = flightTime;
      ball.touchedRim = false;
      ball.touchedBackboard = false;
      ball.scored = false;
      ball.swish = false;
      ball.missed = false;
      audio.pass();
      cameraZoomTarget = 1.07;
    }
  }

  function handleDefenseAttempt(): void {
    if (playResolved || activePlay.kind !== 'defense_stop' || defenseTriggered) return;
    audio.unlock();
    defenseTriggered = true;
    const hero = activePlay.actors.find((a) => a.isHero)!;
    const driver = activePlay.actors.find((a) => a.id === 'opp_driver')!;
    const inSweet = defenseProgress >= defenseSweetStart && defenseProgress <= defenseSweetEnd;

    hero.pose = 'jump_block';
    hero.vz = 3.6;

    if (inSweet) {
      const isBig = career.player.position === 'C' || career.player.position === 'PF' || career.player.position === 'SF';
      hitStopTimer = 0.075;
      cameraShakeMag = 7.5;
      cameraZoomTarget = 1.12;
      audio.dunkBoom();
      audio.crowdCheer(0.95);
      driver.hasBall = false;
      ball.mode = 'loose';
      ball.holderId = null;
      ball.vel = { x: (hero.pos.x >= 0 ? -1 : 1) * 4.2, y: 3.4, z: 2.8 };
      triggerCallout(
        isBig ? '¡TAPÓN DESCOMUNAL!' : '¡ROBO DE LIBRO!',
        isBig ? '¡En mi zona no entra nadie!' : 'Balón recuperado para correr',
        '#27c96d',
      );
      finishCurrentPlay({
        success: true,
        pointsScored: 0,
        heroScored: false,
        heroAssisted: false,
        heroSteal: !isBig,
        heroBlock: isBig,
        heroRebound: isBig,
        turnover: false,
        swish: false,
        dunk: false,
        threePointer: false,
        freeThrow: false,
        summary: isBig
          ? `¡Tapón descomunal de ${career.player.name} sobre ${driver.name}!`
          : `¡Robo perfecto de ${career.player.name} cortando la penetración!`,
        ratingDelta: 0.9,
        bonusAchieved: true,
      });
    } else {
      const committedFoul = defenseProgress < 0.42 || career.attitude === 'all_out';
      if (committedFoul) audio.whistle();
      audio.rimClank(0.7);
      audio.swish();
      ball.netVel = 9;
      triggerCallout(
        committedFoul ? '¡FALTA PERSONAL!' : '¡LLEGASTE TARDE!',
        committedFoul ? 'Contacto en defensa + canasta rival' : 'El rival anota la bandeja (2 pts)',
        '#e54d42',
      );
      finishCurrentPlay({
        success: false,
        pointsScored: 0,
        heroScored: false,
        heroAssisted: false,
        heroSteal: false,
        heroBlock: false,
        heroRebound: false,
        turnover: false,
        foulCommitted: committedFoul,
        swish: false,
        dunk: false,
        threePointer: false,
        freeThrow: false,
        summary: committedFoul
          ? `Falta personal de ${career.player.name} sobre ${driver.name} (${match.box.fouls + 1}/${league.foulLimit}).`
          : `${driver.name} supera la defensa y anota 2 puntos.`,
        ratingDelta: committedFoul ? -0.65 : -0.45,
        bonusAchieved: false,
      });
    }
  }

  function getCanvasCoords(e: PointerEvent): Vec2 {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  const onPointerDown = (e: PointerEvent) => {
    audio.unlock();
    if (playResolved) return;
    if (activePlay.kind === 'defense_stop') {
      handleDefenseAttempt();
      return;
    }
    if (ball.mode !== 'held' || dunkState) return;
    dragging = true;
    dragPointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasCoords(e);
    strokeScreenPoints = [pt];
    strokeFloorPoints = [toFloor(pt)];
    aim = computeAimPreview(pt);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || dragPointerId !== e.pointerId) return;
    const pt = getCanvasCoords(e);
    const prev = strokeScreenPoints[strokeScreenPoints.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 5) {
      strokeScreenPoints.push(pt);
      strokeFloorPoints.push(toFloor(pt));
    }
    aim = computeAimPreview(pt);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragging || dragPointerId !== e.pointerId) return;
    dragging = false;
    dragPointerId = null;
    const pt = getCanvasCoords(e);
    const finalAim = computeAimPreview(pt);
    aim = null;
    strokeScreenPoints = [];
    strokeFloorPoints = [];
    if (finalAim) {
      executeAim(finalAim, pt);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' && activePlay.kind === 'defense_stop' && !playResolved) {
      e.preventDefault();
      handleDefenseAttempt();
    } else if (e.code === 'KeyF' && !playResolved) {
      e.preventDefault();
      triggerPumpFake();
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  let rafId = 0;
  let alive = true;
  let lastNow = performance.now();
  let totalTime = 0;

  function stepFrame(now: number): void {
    if (!alive) return;
    const rawDt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;
    totalTime += rawDt;

    const rect = canvasWrap.getBoundingClientRect();
    camera.width = Math.max(320, Math.round(rect.width));
    camera.height = Math.max(240, Math.round(rect.height));

    if (floatBottom) {
      const hideBanner = dragging && !playResolved;
      floatBottom.style.opacity = hideBanner ? '0' : '1';
      floatBottom.style.transform = hideBanner ? 'translateY(14px)' : 'translateY(0)';
    }

    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
    } else {
      const timeScale = replayActive ? 0.42 : dragging && !playResolved ? 0.08 : 1.0;
      const dt = rawDt * timeScale;
      updateSimulation(dt, rawDt);
    }

    const focusX = clamp(ball.pos.x * 0.22, -1.6, 1.6);
    camera.panX = lerp(camera.panX, focusX, clamp(rawDt * 4.5, 0, 1));
    camera.zoom = lerp(camera.zoom, cameraZoomTarget, clamp(rawDt * 4.2, 0, 1));
    if (cameraShakeMag > 0.1) {
      camera.shakeX = (Math.random() * 2 - 1) * cameraShakeMag;
      camera.shakeY = (Math.random() * 2 - 1) * cameraShakeMag;
      cameraShakeMag = Math.max(0, cameraShakeMag - rawDt * 24);
    } else {
      camera.shakeX = 0;
      camera.shakeY = 0;
    }

    crowdExcitement = Math.max(isDerby ? 0.42 : 0.18, crowdExcitement - rawDt * 0.28);

    if (callout) {
      callout.age += rawDt;
      if (callout.age >= callout.duration) callout = null;
    }

    stage.render(
      {
        time: totalTime,
        actors: activePlay.actors,
        ball,
        aim,
        callout,
        crowdExcitement,
        onFireStreak: match.onFireStreak,
        homeColor: homeTeam.primaryColor,
        awayColor: awayTeam.primaryColor,
        arenaName: homeTeam.arenaName,
        homeShort: homeTeam.shortName,
        awayShort: awayTeam.shortName,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        quarter: activePlay.quarter,
        shotClock,
        camera,
        arenaStyle,
        isDerby,
        replayActive,
        defenseTimingWindow:
          activePlay.kind === 'defense_stop' && !defenseTriggered && !playResolved
            ? {
                active: true,
                progress: defenseProgress,
                sweetStart: defenseSweetStart,
                sweetEnd: defenseSweetEnd,
                targetPos: activePlay.actors.find((a) => a.id === 'opp_driver')?.pos ?? { x: 0, y: 2.5 },
              }
            : null,
      },
      { isAiming: dragging && !playResolved, dt: rawDt },
    );

    rafId = requestAnimationFrame(stepFrame);
  }

  function updateSimulation(dt: number, realDt: number): void {
    playElapsed += dt;

    if (playResolved) {
      resolveHoldTimer -= realDt;
      stepBallPhysics(ball, replayActive ? realDt * 0.42 : realDt);
      updateActorJumps(replayActive ? realDt * 0.42 : realDt);
      if (resolveHoldTimer <= 0 && pendingOutcome) {
        const outcome = pendingOutcome;
        pendingOutcome = null;
        replayActive = false;
        rewindBtn.style.display = 'none';
        recordPlayOutcome(match, outcome, career.player);
        if (match.finished) {
          alive = false;
          stage.dispose();
          renderPostMatchSummary();
          return;
        }
        loadPlay(match.currentPlayIndex);
      }
      return;
    }

    shotClock -= dt;
    hudShotClock.textContent = `${Math.max(0, Math.ceil(shotClock))}s`;
    if (shotClock <= 0 && ball.mode === 'held') {
      audio.buzzer();
      triggerCallout('¡POSESIÓN AGOTADA!', 'Violación de reloj de tiro', '#e54d42');
      finishCurrentPlay({
        success: false,
        pointsScored: 0,
        heroScored: false,
        heroAssisted: false,
        heroSteal: false,
        heroBlock: false,
        heroRebound: false,
        turnover: true,
        swish: false,
        dunk: false,
        threePointer: false,
        freeThrow: false,
        summary: 'Se agotó el reloj de posesión sin lanzar a canasta.',
        ratingDelta: -0.6,
        bonusAchieved: false,
      });
      return;
    }

    if (activePlay.kind === 'defense_stop') {
      const driver = activePlay.actors.find((a) => a.id === 'opp_driver')!;
      const hero = activePlay.actors.find((a) => a.isHero)!;
      defenseProgress += dt * (0.48 * league.difficultyScale);
      driver.pos.x = lerp(driver.pos.x, driver.targetPos.x, clamp(dt * 1.9, 0, 1));
      driver.pos.y = lerp(driver.pos.y, driver.targetPos.y, clamp(dt * 1.9, 0, 1));
      hero.pos.x = lerp(hero.pos.x, driver.pos.x * 0.72, clamp(dt * 2.5, 0, 1));
      hero.pos.y = lerp(hero.pos.y, Math.max(1.9, driver.pos.y - 0.65), clamp(dt * 2.5, 0, 1));
      ball.pos = { x: driver.pos.x + 0.3, y: driver.pos.y, z: 0.4 + Math.abs(Math.sin(totalTime * 9)) * 0.7 };
      if (defenseProgress >= 1.0 && !defenseTriggered) {
        handleDefenseAttempt();
      }
      return;
    }

    if (dunkState) {
      const dunker = activePlay.actors.find((a) => a.id === dunkState!.actorId)!;
      dunkState.progress += realDt * 2.35;
      const p = clamp(dunkState.progress, 0, 1);
      dunker.pos.x = lerp(dunkState.startPos.x, HOOP_POS.x, p);
      dunker.pos.y = lerp(dunkState.startPos.y, HOOP_POS.y + 0.35, p);
      dunker.z = Math.sin(p * Math.PI * 0.85) * 1.42;
      dunker.pose = 'dunk';
      ball.pos = {
        x: lerp(dunker.pos.x, HOOP_POS.x, p),
        y: lerp(dunker.pos.y, HOOP_POS.y, p),
        z: 1.75 + dunker.z * 0.98,
      };
      if (p >= 1) {
        const wasOop = dunkState.isAlleyOop;
        dunkState = null;
        dunker.hasBall = false;
        hitStopTimer = 0.085;
        cameraShakeMag = 9.5;
        ball.mode = 'loose';
        ball.holderId = null;
        ball.pos = { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z - 0.12 };
        ball.vel = { x: 0, y: 0.25, z: -4.2 };
        ball.scored = true;
        ball.netVel = 16.5;
        ball.rimRattle = 1.0;
        audio.dunkBoom();
        audio.crowdCheer(1.0);

        const heroScored = dunker.isHero;
        const heroAssisted = !dunker.isHero && lastPasserWasHero;
        // Authentic 2+1 And-One on contested poster dunk!
        const andOne = heroScored && !wasOop && lastShotContest < 1.9 && Math.random() < 0.4;
        if (andOne) setTimeout(() => audio.whistle(), 140);

        const pts = andOne ? 3 : 2;
        triggerCallout(
          andOne ? '¡2+1 · MATE Y FALTA!' : wasOop ? '¡ALLEY-OOP BRUTAL!' : '¡MATE EN LA CARA!',
          andOne
            ? '+3 PTS (Mate + adicional) · ¡El árbitro pita falta!'
            : heroAssisted
              ? `Asistencia mágica de ${career.player.name}`
              : '+2 PTS · ¡El pabellón se viene abajo!',
          '#ff6a1a',
        );
        const outcome: PlayOutcome = {
          success: true,
          pointsScored: pts,
          heroScored,
          heroAssisted,
          heroSteal: false,
          heroBlock: false,
          heroRebound: false,
          turnover: false,
          andOne,
          swish: false,
          dunk: true,
          threePointer: false,
          freeThrow: false,
          shotPoint: heroScored
            ? { x: HOOP_POS.x, y: HOOP_POS.y + 0.5, made: true, isThree: false, swish: false }
            : undefined,
          summary: andOne
            ? `¡2+1 ESPECTACULAR! ${dunker.name} machaca con falta y suma el tiro libre adicional.`
            : wasOop
              ? `¡Alley-Oop espectacular culminado por ${dunker.name}!`
              : `¡Mate atronador de ${dunker.name} atacando el aro!`,
          ratingDelta: andOne ? 1.2 : wasOop ? 1.1 : 0.95,
          bonusAchieved: false,
        };
        outcome.bonusAchieved = evaluateBonus(outcome);
        finishCurrentPlay(outcome);
      }
      return;
    }

    const holder = activePlay.actors.find((a) => a.id === ball.holderId) ?? null;

    if (driveTarget && holder) {
      const d = dist2D(holder.pos, driveTarget);
      if (d < 0.22) {
        driveTarget = null;
        holder.pose = 'dribble';
      } else {
        const step = Math.min(d, holder.speed * 1.15 * dt);
        holder.pos.x += ((driveTarget.x - holder.pos.x) / d) * step;
        holder.pos.y += ((driveTarget.y - holder.pos.y) / d) * step;
        holder.facing = driveTarget.x >= holder.pos.x ? 1 : -1;
        holder.pose = 'dribble';
      }
    }

    for (const actor of activePlay.actors) {
      if (actor.poseTimer > 0) actor.poseTimer -= dt;

      if (actor.team === 'offense' && !actor.hasBall && activePlay.kind !== 'free_throw') {
        if (playElapsed >= actor.cutDelay) {
          const d = dist2D(actor.pos, actor.targetPos);
          if (d > 0.14) {
            const step = Math.min(d, actor.speed * dt);
            actor.pos.x += ((actor.targetPos.x - actor.pos.x) / d) * step;
            actor.pos.y += ((actor.targetPos.y - actor.pos.y) / d) * step;
            actor.facing = actor.targetPos.x >= actor.pos.x ? 1 : -1;
            actor.pose = 'run';
          } else {
            actor.pose = 'idle';
            actor.facing = HOOP_POS.x >= actor.pos.x ? 1 : -1;
          }
        }
      } else if (actor.team === 'defense' && activePlay.kind !== 'free_throw') {
        const target = holder && dist2D(actor.pos, holder.pos) < 3.4 ? holder.pos : actor.targetPos;
        const guardPoint: Vec2 = {
          x: lerp(target.x, HOOP_POS.x, 0.22),
          y: lerp(target.y, HOOP_POS.y, 0.22),
        };
        const d = dist2D(actor.pos, guardPoint);
        if (d > 0.18) {
          const step = Math.min(d, actor.speed * 0.78 * dt);
          actor.pos.x += ((guardPoint.x - actor.pos.x) / d) * step;
          actor.pos.y += ((guardPoint.y - actor.pos.y) / d) * step;
          actor.facing = target.x >= actor.pos.x ? 1 : -1;
        }
        actor.pose = 'defend';
      }
    }

    updateActorJumps(dt);

    if (ball.mode === 'held' && holder) {
      const dribZ = activePlay.kind === 'free_throw' ? 1.15 : 0.24 + Math.abs(Math.sin(totalTime * 6.5)) * 0.85;
      ball.pos = {
        x: holder.pos.x + holder.facing * 0.38,
        y: holder.pos.y + 0.08,
        z: dribZ,
      };
    } else {
      stepBallPhysics(ball, dt, {
        onSwish: () => {
          hitStopTimer = 0.05;
          audio.swish();
          audio.crowdCheer(lastShotWasThree ? 1.0 : 0.8);
        },
        onScoreRim: () => {
          audio.rimClank(0.6);
          setTimeout(() => audio.swish(), 60);
          audio.crowdCheer(0.75);
        },
        onRimBounce: () => audio.rimClank(0.95),
        onBackboard: () => audio.backboard(),
        onFloorBounce: (spd) => audio.bounce(clamp(spd / 5, 0.25, 1)),
      });

      if ((ball.mode === 'pass' || ball.mode === 'lob') && ball.targetActorId) {
        const receiver = activePlay.actors.find((a) => a.id === ball.targetActorId);
        if (receiver && ball.flightElapsed >= ball.flightDuration * 0.92) {
          if (ball.mode === 'lob' && dist2D(receiver.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) < 3.6) {
            lastShooterId = receiver.id;
            receiver.hasBall = true;
            ball.mode = 'dunk';
            ball.holderId = receiver.id;
            dunkState = {
              actorId: receiver.id,
              startPos: { ...receiver.pos },
              progress: 0.28,
              isAlleyOop: true,
            };
            return;
          }
          receiver.hasBall = true;
          receiver.pose = 'dribble';
          ball.mode = 'held';
          ball.holderId = receiver.id;
          ball.targetActorId = null;
          audio.bounce(0.5);
        }
      }

      if (ball.scored && !playResolved) {
        const shooter = activePlay.actors.find((a) => a.id === lastShooterId) ?? activePlay.actors[0];
        const basePts = lastShotWasFreeThrow ? 1 : lastShotWasThree ? 3 : 2;
        const heroScored = shooter.isHero;
        const heroAssisted = !shooter.isHero && lastPasserWasHero;
        // Authentic 2+1 / 3+1 And-One on contested jumpshot or right after a Pump Fake!
        const andOneChance = pumpFakeBonusActive ? 0.62 : 0.34;
        const andOne = heroScored && !lastShotWasFreeThrow && (lastShotContest < 1.75 || pumpFakeBonusActive) && Math.random() < andOneChance;
        if (andOne) setTimeout(() => audio.whistle(), 140);
        const pts = basePts + (andOne ? 1 : 0);

        const title = andOne
          ? `¡${basePts}+1 · CANASTA Y FALTA!`
          : ball.swish
            ? lastShotWasThree
              ? '¡TRIPLE LIMPIO · SWISH!'
              : '¡SOLO RED · SWISH!'
            : activePlay.isClutch
              ? '¡CANASTA DECISIVA!'
              : lastShotWasThree
                ? '¡TRIPLAZO!'
                : '¡CANASTA!';
        triggerCallout(
          title,
          andOne
            ? `+${pts} PTS · ¡Tiro libre adicional dentro!`
            : heroAssisted
              ? `+${pts} PTS · Asistencia de ${career.player.name}`
              : `+${pts} PTS${ball.touchedBackboard ? ' a tablero' : ''}`,
          ball.swish || andOne ? '#27c96d' : '#e6b325',
        );
        const outcome: PlayOutcome = {
          success: true,
          pointsScored: pts,
          heroScored,
          heroAssisted,
          heroSteal: false,
          heroBlock: false,
          heroRebound: false,
          turnover: false,
          andOne,
          swish: ball.swish,
          dunk: false,
          threePointer: lastShotWasThree,
          freeThrow: lastShotWasFreeThrow,
          shotPoint:
            heroScored && !lastShotWasFreeThrow
              ? {
                  x: lastShotOrigin.x,
                  y: lastShotOrigin.y,
                  made: true,
                  isThree: lastShotWasThree,
                  swish: ball.swish,
                }
              : undefined,
          summary: andOne
            ? `¡${basePts}+1! ${career.player.name} anota al contacto y convierte el tiro libre adicional.`
            : heroScored
              ? `${career.player.name} anota ${pts} pts${ball.swish ? ' (Swish limpio)' : ''}.`
              : `${shooter.name} anota ${pts} pts tras asistencia de ${career.player.name}.`,
          ratingDelta: (lastShotWasThree ? 0.85 : 0.65) + (ball.swish ? 0.2 : 0) + (andOne ? 0.3 : 0) + (activePlay.isClutch ? 0.35 : 0),
          bonusAchieved: false,
        };
        outcome.bonusAchieved = evaluateBonus(outcome);
        finishCurrentPlay(outcome);
      } else if (ball.missed && ball.flightElapsed > ball.flightDuration + 0.45 && !playResolved) {
        const shooter = activePlay.actors.find((a) => a.id === lastShooterId);
        triggerCallout('¡AL ARO Y FUERA!', 'El balón escupe el hierro', '#e54d42');
        finishCurrentPlay({
          success: false,
          pointsScored: 0,
          heroScored: false,
          heroAssisted: false,
          heroSteal: false,
          heroBlock: false,
          heroRebound: false,
          turnover: false,
          swish: false,
          dunk: false,
          threePointer: lastShotWasThree,
          freeThrow: lastShotWasFreeThrow,
          shotPoint:
            shooter?.isHero && !lastShotWasFreeThrow
              ? {
                  x: lastShotOrigin.x,
                  y: lastShotOrigin.y,
                  made: false,
                  isThree: lastShotWasThree,
                  swish: false,
                }
              : undefined,
          summary: `Fallo en el tiro (${lastShotWasThree ? 'triple' : 'tiro de campo'}). Rebote defensivo rival.`,
          ratingDelta: -0.45,
          bonusAchieved: false,
        });
      }
    }
  }

  function updateActorJumps(dt: number): void {
    for (const a of activePlay.actors) {
      if (a.z > 0 || a.vz !== 0) {
        a.z += a.vz * dt;
        a.vz -= 9.81 * dt;
        if (a.z <= 0) {
          a.z = 0;
          a.vz = 0;
        }
      }
    }
  }

  function renderPostMatchSummary(): void {
    audio.buzzer();
    const isHome = fixture.homeTeamId === playerTeamId;
    const myScore = isHome ? match.homeScore : match.awayScore;
    const oppScore = isHome ? match.awayScore : match.homeScore;
    const won = myScore > oppScore;

    let toastAfter: string | undefined;
    let paycheckHtml = '';
    let newBadgesHtml = '';
    let injuryHtml = '';
    let championText = '';

    if (specialInvite) {
      const spRes = resolveSpecialEvent(career, won, `${myScore}-${oppScore}`, myScore, oppScore);
      toastAfter = spRes.message;
      if (won) championText = ` · 🏆 ${specialInvite.trophyTitle}`;
      paycheckHtml = `<span class="stat-chip money"><span class="label">Premio</span> ${won ? `+$${specialInvite.rewardCash.toLocaleString('es-ES')}` : '$0'}</span>`;
    } else {
      const res = applyMatchResult(career, fixture, match.homeScore, match.awayScore, match.box, match.starsEarned, {
        shots: match.shots,
        dunksInMatch: match.dunksInMatch,
        swishesInMatch: match.swishesInMatch,
        clutchMade: match.clutchMade,
      });
      if (res.championTrophy) championText = ` · 🏆 ${res.championTrophy}`;
      if (res.newInjury) {
        injuryHtml = `<p style="margin:0;padding:0.6rem 0.85rem;background:rgba(229,77,66,0.16);border:1px solid var(--accent-danger);border-radius:6px;color:var(--ink-primary);font-size:0.88rem;">
          <strong>Parte médico:</strong> Has sufrido una <strong>${res.newInjury}</strong> (${career.player.injuryGamesLeft} partido(s) de baja — elige Plan de Rehabilitación en el vestuario).
        </p>`;
      }
      if (res.newBadges.length > 0) {
        const names = res.newBadges
          .map((id) => BADGE_DEFS.find((d) => d.id === id)?.name ?? id)
          .join(', ');
        newBadgesHtml = `<p style="margin:0;padding:0.6rem 0.85rem;background:rgba(39,201,109,0.14);border:1px solid var(--accent-swish);border-radius:6px;color:var(--ink-primary);font-size:0.88rem;">
          <strong>🏅 Nueva Insignia Desbloqueada:</strong> ${names}
        </p>`;
      }
      const pc = res.paycheck;
      paycheckHtml = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:0.45rem;background:var(--bg-arena);padding:0.7rem;border-radius:6px;border:1px solid var(--border-subtle);font-size:0.8rem;">
          <div><span style="color:var(--ink-secondary)">Ficha + Primas</span><br><strong>+$${(pc.grossSalary + pc.winBonus + pc.pointBonus).toLocaleString('es-ES')}</strong></div>
          <div><span style="color:var(--ink-secondary)">Patroc. + Negocios</span><br><strong>+$${(pc.sponsorBonus + pc.investmentDividends).toLocaleString('es-ES')}</strong></div>
          <div><span style="color:var(--ink-secondary)">Agente (8%) + IRPF</span><br><strong style="color:var(--accent-danger)">-$${(pc.agentFee + pc.taxes).toLocaleString('es-ES')}</strong></div>
          <div><span style="color:var(--ink-secondary)">Neto Ingresado</span><br><strong style="color:var(--accent-gold)">+$${pc.netEarned.toLocaleString('es-ES')}</strong></div>
        </div>
      `;
    }

    const oppTeam = isHome ? awayTeam : homeTeam;
    const b = match.box;
    const fgPct = b.fgAttempted > 0 ? Math.round((b.fgMade / b.fgAttempted) * 100) : 0;

    root.innerHTML = `
      <header class="topbar">
        <div class="brand-lockup">
          <div class="brand-mark">COURT <span>HERO</span></div>
          <span class="brand-sub">Acta Oficial · ${subTitle}</span>
        </div>
      </header>

      <main class="hub-layout" style="max-width:880px;">
        <section class="next-match-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
            <div>
              <p class="dialog-kicker" style="margin-bottom:0.25rem;">${won ? 'VICTORIA FINAL' : 'DERROTA FINAL'}${championText}${match.fouledOut ? ' · ELIMINADO POR FALTAS' : ''}</p>
              <h1 class="dialog-title" style="font-size:2.3rem;">${homeTeam.name} ${match.homeScore} — ${match.awayScore} ${awayTeam.name}</h1>
            </div>
            <div class="stars-row" aria-label="${match.starsEarned} de 3 estrellas">
              ${[1, 2, 3]
                .map((n) => `<span class="${n <= match.starsEarned ? 'star-on' : 'star-off'}">★</span>`)
                .join('')}
            </div>
          </div>

          ${injuryHtml}
          ${newBadgesHtml}

          <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="boxscore-caption">
            <table class="arena-table">
              <caption id="boxscore-caption">Hoja Estadística · #${career.player.number} ${career.player.name} vs ${oppTeam.name}</caption>
              <thead>
                <tr>
                  <th>Jugador</th>
                  <th class="num">MIN</th>
                  <th class="num">PTS</th>
                  <th class="num">AST</th>
                  <th class="num">REB</th>
                  <th class="num">ROB</th>
                  <th class="num">TAP</th>
                  <th class="num">TC (%)</th>
                  <th class="num">3PT</th>
                  <th class="num">FAL</th>
                  <th class="num">NOTA</th>
                </tr>
              </thead>
              <tbody>
                <tr class="is-player-team">
                  <th>#${career.player.number} ${career.player.name}</th>
                  <td class="num">${b.minutes}</td>
                  <td class="num"><strong>${b.points}</strong></td>
                  <td class="num">${b.assists}</td>
                  <td class="num">${b.rebounds}</td>
                  <td class="num">${b.steals}</td>
                  <td class="num">${b.blocks}</td>
                  <td class="num">${b.fgMade}/${b.fgAttempted} (${fgPct}%)</td>
                  <td class="num">${b.threeMade}/${b.threeAttempted}</td>
                  <td class="num">${b.fouls}</td>
                  <td class="num"><strong style="color:var(--accent-gold)">${b.rating.toFixed(1)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>

          ${paycheckHtml}

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.85rem;">
            <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
              <span class="stat-chip"><span class="label">Marcador</span> ${myScore} - ${oppScore}</span>
              <span class="stat-chip"><span class="label">Energía</span> ${career.player.energy}%</span>
            </div>
            <button type="button" id="return-hub-btn" class="btn btn-primary btn-lg">
              Continuar Carrera
            </button>
          </div>
        </section>
      </main>
    `;

    root.querySelector('#return-hub-btn')?.addEventListener('click', () => {
      audio.uiClick();
      onMatchFinished(toastAfter);
    });
  }

  loadPlay(0);
  rafId = requestAnimationFrame(stepFrame);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    stage.dispose();
  };
}
