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
  resolvePlayerCollisions,
  sampleBouncePassTrajectory,
  sampleTrajectory,
  solveBallisticVelocity,
  solveBankShotVelocity,
  solveBouncePassVelocity,
  stepBallPhysics,
  type BallState,
} from '../engine/physics.ts';
import type { AimPreview, FloatingCallout } from '../engine/renderer.ts';
import { CourtStage3D, type CameraMode3D } from '../engine/scene3d.ts';
import { createPlayScenario } from '../engine/plays.ts';
import { createLiveMatch, recordPlayOutcome, type LiveMatchState } from '../sim/match.ts';
import { COUNTRIES, WORLD_LEAGUES, getActiveLeague, getCountryById, getTeamInCareer } from '../data/leagues.ts';
import { BADGE_DEFS } from '../data/realism.ts';
import { COACH_PLAYBOOK_OPTIONS } from '../data/v5Data.ts';
import { applyMatchResult, resolveSpecialEvent } from '../sim/career.ts';
import { isDerbyMatchup, resolveArenaStyle } from '../sim/v5Systems.ts';
import {
  analyzeScreenStroke,
  computeShotTimingPhase,
  detectRhythmTempoShot,
  isCancelZone,
  isSwipeTargetingHoop,
  screenBendToCourtCurve,
} from '../engine/gesture.ts';
import { getDifficultyModifiers, loadGameSettings, triggerHaptic } from '../sim/settings.ts';
import { ReplayRecorder, applyReplayFrame, recordHighlightClipWebM, type ReplaySnapshot } from '../engine/replay.ts';
import { GamepadController } from '../engine/gamepad.ts';
import { LiveCommentaryEngine, type CommentaryEventKind } from '../engine/commentary.ts';
import { openInteractiveTacticalBoard } from './tacticalBoard.ts';
import { getActiveDynamicDuo, isPointInHotZone, updateLivingWorldAfterMatch } from '../sim/livingWorld.ts';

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

      <!-- Pre-Game Broadcast TV Arena Fly-In Banner (auto-fades in 2.0s or on tap) -->
      <div id="broadcast-intro-overlay" style="position:absolute;inset:0;z-index:28;display:flex;align-items:flex-end;justify-content:center;padding-bottom:4.5rem;pointer-events:none;transition:opacity 0.45s ease;">
        <div style="display:flex;align-items:center;gap:1.1rem;padding:0.85rem 1.55rem;border-radius:10px;background:linear-gradient(110deg, rgba(6,10,18,0.92), rgba(14,20,34,0.88));border:1px solid rgba(255,255,255,0.18);border-left:4px solid ${homeTeam.primaryColor};border-right:4px solid ${awayTeam.primaryColor};box-shadow:0 20px 55px rgba(0,0,0,0.68);backdrop-filter:blur(12px);">
          <div style="text-align:right;">
            <div style="font-size:0.68rem;letter-spacing:0.14em;color:#fbbf24;font-weight:800;text-transform:uppercase;">EN DIRECTO · ${homeTeam.arenaName}</div>
            <div style="font-family:var(--font-display);font-size:1.55rem;font-weight:800;letter-spacing:0.04em;color:#f8fafc;">${homeTeam.name.toUpperCase()} <span style="color:#f97316;margin:0 0.35rem;">VS</span> ${awayTeam.name.toUpperCase()}</div>
            <div style="font-size:0.74rem;color:rgba(244,239,230,0.72);">${subTitle} · Desliza o usa WASD + Espacio / Q</div>
          </div>
        </div>
      </div>

      <!-- Top Floating ESPN / NBA 2K Broadcast Bar (Clean, Zero Clutter!) -->
      <header class="match-float-top">
        <div class="scorebug-glass scorebug-broadcast">
          <span class="team-pill"><span class="team-stripe" style="background:${homeTeam.primaryColor}"></span>${homeTeam.shortName} <strong id="hud-home-score">${match.homeScore}</strong></span>
          <span class="score-sep">—</span>
          <span class="team-pill"><strong id="hud-away-score">${match.awayScore}</strong> ${awayTeam.shortName}<span class="team-stripe" style="background:${awayTeam.primaryColor}"></span></span>
          <span class="clock-pill" id="hud-quarter">Q1</span>
          <span class="clock-pill shot-pill" id="hud-shotclock">24s</span>
          <span class="meta-pill" id="hud-play-num">1/${match.plays.length}</span>
          <span class="meta-pill" id="hud-stars-inline" title="Objetivos 3 Estrellas">☆☆☆</span>
        </div>

        <div class="match-float-actions broadcast-compact-bar">
          <button type="button" id="camera-mode-btn" class="hud-pill-btn" title="Cambiar ángulo de cámara 3D">🎥 Score! Hero</button>
          <button type="button" id="coach-playbook-btn" class="hud-pill-btn accent" title="Tiempo Muerto: elige o dibuja tu jugada">📋 Pizarra</button>
          <button type="button" id="toggle-stats-btn" class="hud-pill-btn" title="Estadísticas en vivo">📊 Stats</button>
          <button type="button" id="toggle-broadcast-menu-btn" class="hud-pill-btn" title="Menú Broadcast, Audio, Voz y Clip">☰ Menú</button>
        </div>
      </header>

      <!-- Clean Frosted Glass Broadcast Menu Drawer (holds secondary tools cleanly off the court!) -->
      <div id="broadcast-menu-drawer" style="display:none;position:absolute;top:3.8rem;right:1rem;z-index:32;width:236px;padding:0.7rem;border-radius:12px;background:rgba(8,12,20,0.94);border:1px solid rgba(255,255,255,0.16);backdrop-filter:blur(14px);box-shadow:0 18px 46px rgba(0,0,0,0.65);flex-direction:column;gap:0.45rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.74rem;color:rgba(244,239,230,0.7);padding-bottom:0.35rem;border-bottom:1px solid rgba(255,255,255,0.1);">
          <span id="hud-fouls">Faltas 0/${league.foulLimit}</span>
          <span id="hud-rewinds" style="color:#fbbf24;font-weight:700;">↺ ${match.rewindsLeft}</span>
        </div>
        <button type="button" id="save-clip-btn" class="hud-pill-btn" style="justify-content:flex-start;" title="Grabar 2.6s de vídeo Highlight (.webm)">🎬 Guardar Clip (.webm)</button>
        <button type="button" id="voice-commentary-btn" class="hud-pill-btn" style="justify-content:flex-start;" title="Narración por voz en español">🎙️ Voz: OFF</button>
        <button type="button" id="match-mute-btn" class="hud-pill-btn" style="justify-content:flex-start;">${audio.isMuted() ? '🔇 Audio: OFF' : '🔊 Audio: ON'}</button>
        <div style="font-size:0.68rem;color:rgba(244,239,230,0.58);line-height:1.35;padding-top:0.25rem;border-top:1px solid rgba(255,255,255,0.08);">
          <strong>Controles:</strong> Desliza (Score! Hero) o <strong>WASD</strong> mover · <strong>Espacio</strong> tiro verde · <strong>Q</strong> pase · <strong>E</strong> bloqueo · <strong>F</strong> finta · <strong>T</strong> Takeover
        </div>
      </div>

      <!-- Floating Coach Playbook Drawer -->
      <div id="playbook-drawer" class="match-float-drawer" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.65rem;gap:0.5rem;flex-wrap:wrap;">
          <strong style="font-size:0.95rem;color:var(--accent-gold);">TIEMPO MUERTO · PIZARRA DEL ENTRENADOR</strong>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" id="open-draw-board-btn" class="hud-pill-btn accent">✏️ Dibujar mi propia jugada</button>
            <button type="button" id="close-playbook-btn" class="hud-pill-btn">Cerrar</button>
          </div>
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

      <!-- Live TV Broadcast Commentary Ticker (clean single-line pill below top bar, never overlapping court!) -->
      <div id="tv-commentary-bar" style="display:none;position:absolute;left:50%;top:4.25rem;transform:translateX(-50%);z-index:22;max-width:min(680px,88vw);padding:0.38rem 0.9rem;border-radius:999px;background:rgba(6,10,18,0.88);border:1px solid rgba(255,255,255,0.18);backdrop-filter:blur(8px);font-size:0.78rem;color:#f4efe6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,0.48);"></div>

      <!-- Interactive Putback Dunk / Offensive Rebound Prompt -->
      <button type="button" id="putback-rebound-btn" class="hud-pill-btn gold" style="display:none;position:absolute;left:50%;bottom:5.2rem;transform:translateX(-50%);z-index:26;padding:0.65rem 1.3rem;font-size:0.95rem;font-weight:800;letter-spacing:0.04em;box-shadow:0 10px 30px rgba(255,106,26,0.55);border:2px solid #fbbf24;background:rgba(20,16,10,0.92);color:#fef08a;">
        🔥 ¡REBOTE OFENSIVO! TOCA O PULSA [ESPACIO] PARA PALMEAR
      </button>

      <!-- Sleek Corner Broadcast Objective Pill (NEVER blocks the center court or players!) -->
      <div class="match-float-bottom broadcast-corner-objective" id="match-float-bottom" style="transition: opacity 0.22s ease, transform 0.22s ease;">
        <div class="play-banner-compact">
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <h2 id="play-title"></h2>
            <span class="bonus-tag" id="play-bonus"></span>
          </div>
          <p id="play-instruction" class="play-inst-sub"></p>
          <p id="play-controls-hint" style="display:none;"></p>
        </div>
      </div>

      <!-- Bottom-Right Console Tactical Action Pad (NBA 2K / Dunk City Dynasty style!) -->
      <div class="match-action-pad">
        <button type="button" id="rewind-play-btn" class="action-pad-btn gold" style="display:none;" title="Repetir Jugada">↺</button>
        <button type="button" id="call-screen-btn" class="action-pad-btn" title="Pedir Bloqueo Pick & Roll [E]">🧱<span>Bloqueo [E]</span></button>
        <button type="button" id="pump-fake-btn" class="action-pad-btn" title="Finta de Tiro [F]">🌀<span>Finta [F]</span></button>
        <button type="button" id="takeover-btn" class="action-pad-btn takeover" title="Activa tu Takeover al 100% [T]" disabled>🔥 0%</button>
      </div>
    </main>
  `;

  const gameSettings = loadGameSettings();
  const diffMod = getDifficultyModifiers(gameSettings.difficultyMode);

  const canvasWrap = root.querySelector('#court-canvas-wrap') as HTMLElement;
  const floatBottom = root.querySelector('#match-float-bottom') as HTMLElement;
  const introOverlay = root.querySelector('#broadcast-intro-overlay') as HTMLElement;
  const broadcastMenuBtn = root.querySelector('#toggle-broadcast-menu-btn') as HTMLButtonElement;
  const broadcastMenuDrawer = root.querySelector('#broadcast-menu-drawer') as HTMLElement;
  const putbackBtn = root.querySelector('#putback-rebound-btn') as HTMLButtonElement;
  const stage = new CourtStage3D(canvasWrap, {
    homeColor: homeTeam.primaryColor,
    awayColor: awayTeam.primaryColor,
    homeShort: homeTeam.shortName,
    arenaStyle,
    isDerby,
    cameraMode: 'score_hero',
    graphicsQuality: gameSettings.graphicsQuality,
  });
  stage.triggerIntroFlyIn(2.0);
  let introOverlayVisible = true;
  const dismissIntro = () => {
    if (!introOverlayVisible) return;
    introOverlayVisible = false;
    stage.skipIntro();
    introOverlay.style.opacity = '0';
    setTimeout(() => {
      introOverlay.style.display = 'none';
    }, 450);
  };
  const introTimeoutId = window.setTimeout(dismissIntro, 2100);

  broadcastMenuBtn.addEventListener('click', () => {
    audio.uiClick();
    broadcastMenuDrawer.style.display = broadcastMenuDrawer.style.display === 'none' ? 'flex' : 'none';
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
  const takeoverBtn = root.querySelector('#takeover-btn') as HTMLButtonElement;
  const cameraModeBtn = root.querySelector('#camera-mode-btn') as HTMLButtonElement;
  const callScreenBtn = root.querySelector('#call-screen-btn') as HTMLButtonElement;
  const rewindBtn = root.querySelector('#rewind-play-btn') as HTMLButtonElement;
  const pumpFakeBtn = root.querySelector('#pump-fake-btn') as HTMLButtonElement;
  const coachPlaybookBtn = root.querySelector('#coach-playbook-btn') as HTMLButtonElement;
  const openDrawBoardBtn = root.querySelector('#open-draw-board-btn') as HTMLButtonElement;
  const saveClipBtn = root.querySelector('#save-clip-btn') as HTMLButtonElement;
  const voiceCommentaryBtn = root.querySelector('#voice-commentary-btn') as HTMLButtonElement;
  const commentaryBar = root.querySelector('#tv-commentary-bar') as HTMLElement;
  const playbookDrawer = root.querySelector('#playbook-drawer') as HTMLElement;
  const statsDrawer = root.querySelector('#match-stats-drawer') as HTMLElement;
  const toggleStatsBtn = root.querySelector('#toggle-stats-btn') as HTMLButtonElement;
  const playTitleEl = root.querySelector('#play-title') as HTMLElement;
  const playInstEl = root.querySelector('#play-instruction') as HTMLElement;
  const playControlsHint = root.querySelector('#play-controls-hint') as HTMLElement;
  const playBonusEl = root.querySelector('#play-bonus') as HTMLElement;
  const liveBoxGrid = root.querySelector('#live-box-grid') as HTMLElement;
  const starGoalsList = root.querySelector('#star-goals-list') as HTMLElement;
  const pbpList = root.querySelector('#pbp-list') as HTMLElement;
  const muteBtn = root.querySelector('#match-mute-btn') as HTMLButtonElement;

  const replayRecorder = new ReplayRecorder(9);
  const gamepad = new GamepadController();
  const commentary = new LiveCommentaryEngine();
  const activeDuo = getActiveDynamicDuo(career);
  let commentaryHideTimer = 0;

  function pushCommentary(kind: CommentaryEventKind): void {
    const oppTeam = fixture.homeTeamId === playerTeamId ? awayTeam : homeTeam;
    const line = commentary.buildLine(kind, career.player.name, oppTeam.name, match.box.points);
    commentaryBar.innerHTML = `<strong style="color:${line.accent};margin-right:0.45rem;">${line.speaker}</strong>${line.text}`;
    commentaryBar.style.display = 'block';
    commentaryHideTimer = 3.6;
  }

  toggleStatsBtn.addEventListener('click', () => {
    audio.uiClick();
    broadcastMenuDrawer.style.display = 'none';
    statsDrawer.style.display = statsDrawer.style.display === 'none' ? 'block' : 'none';
  });
  root.querySelector('#close-stats-btn')?.addEventListener('click', () => {
    audio.uiClick();
    statsDrawer.style.display = 'none';
  });

  const camOrder: CameraMode3D[] = ['score_hero', 'courtside', 'broadcast', 'backboard_replay'];
  const camLabels: Record<CameraMode3D, string> = {
    score_hero: '🎥 Score! Hero',
    courtside: '🎥 Pie de Pista',
    broadcast: '🎥 TV Broadcast',
    backboard_replay: '🎥 Tablero TV',
    preview: '🎥 Vista',
    hub_showcase: '🎥 Showcase',
  };
  let savedUserCamMode: CameraMode3D = 'score_hero';
  cameraModeBtn.addEventListener('click', () => {
    audio.uiClick();
    const curIdx = camOrder.indexOf(stage.getCameraMode());
    const next = camOrder[(curIdx + 1) % camOrder.length];
    savedUserCamMode = next;
    stage.setCameraMode(next);
    cameraModeBtn.textContent = camLabels[next];
  });

  voiceCommentaryBtn.addEventListener('click', () => {
    audio.uiClick();
    const next = !commentary.isVoiceEnabled();
    commentary.setVoiceEnabled(next);
    voiceCommentaryBtn.textContent = next ? '🎙️ Voz: ON' : '🎙️ Voz: OFF';
    voiceCommentaryBtn.classList.toggle('accent', next);
  });

  saveClipBtn.addEventListener('click', async () => {
    audio.uiClick();
    saveClipBtn.disabled = true;
    saveClipBtn.textContent = '⏺ Grabando...';
    const ok = await recordHighlightClipWebM(
      canvas,
      2600,
      `court-hero-${career.player.name.toLowerCase().replace(/\s+/g, '-')}-Q${activePlay.quarter}.webm`,
    );
    saveClipBtn.disabled = false;
    saveClipBtn.textContent = ok ? '✓ Guardado' : '🎬 Clip';
    if (ok) {
      triggerCallout('🎬 HIGHLIGHT GUARDADO', 'Vídeo .webm descargado en tu dispositivo', '#4ade80');
      setTimeout(() => {
        saveClipBtn.textContent = '🎬 Clip';
      }, 2200);
    }
  });

  muteBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    muteBtn.textContent = muted ? 'Audio: OFF' : 'Audio: ON';
    if (!muted) audio.startArenaAmbience(crowdExcitement);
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
  let replayClip: ReplaySnapshot[] = [];
  let replayElapsed = 0;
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
  let lastShotWasGreen = false;
  let dribblesUsed = 0;
  let driveQueue: Vec2[] = [];
  let driveTarget: Vec2 | null = null;
  let ankleBreakerBonus = false;
  let rimHoldElapsed = 0;
  let maxDragDistPx = 0;
  let lastAimKind: AimPreview['kind'] | null = null;
  let lastTargetMateId: string | null = null;
  let lastPointerScreen: Vec2 | null = null;
  let dribbleBounceTimer = 0;
  let defDragStart: Vec2 | null = null;
  let defDragBaseOffsetX = 0;
  let defManualOffsetX = 0;
  let reboundWindowTimer = 0;
  let reboundWindowDone = false;
  let doubleTeamNotified = false;
  let screenHitCooldown = 0;
  let screenCalledThisPlay = false;
  let driveSpacingTriggered = false;
  let squeakCooldown = 0;
  const keysDown = new Set<string>();
  let dunkState: { actorId: string; startPos: Vec2; progress: number; isAlleyOop: boolean; isPutback?: boolean } | null =
    null;
  let pumpFakeUsedThisPlay = false;
  let pumpFakeBonusActive = false;
  let catchAndShootTimer = 0;
  let takeoverCharge = 35; // Starts at 35% so players can earn & fire Takeover inside any match!
  let takeoverPlaysLeft = 0;
  let coachTimeoutUsed = false;

  function triggerTakeover(): void {
    if (takeoverCharge < 100 || takeoverPlaysLeft > 0 || playResolved) return;
    takeoverCharge = 0;
    takeoverPlaysLeft = 2;
    audio.unlock();
    audio.takeoverIgnite();
    triggerHaptic([30, 20, 40]);
    gamepad.rumble(0.85, 0.45, 220);
    stage.setShotTrailAccent('fire');
    stage.triggerJuice('confetti');
    triggerCallout('🔥 ¡TAKEOVER ACTIVADO!', 'Modo Superestrella · +22% precisión durante 2 posesiones', '#ff6a1a');
    pushCommentary('takeover');
    updateHud();
  }
  takeoverBtn.addEventListener('click', () => triggerTakeover());

  openDrawBoardBtn.addEventListener('click', () => {
    if (playResolved) return;
    audio.uiClick();
    playbookDrawer.style.display = 'none';
    openInteractiveTacticalBoard(
      activePlay.actors,
      (routes) => {
        for (const r of routes) {
          const actor = activePlay.actors.find((a) => a.id === r.actorId);
          if (!actor) continue;
          actor.targetPos = { ...r.targetPos };
          actor.isScreener = r.isScreener;
          actor.secondaryTarget = r.secondaryTarget ? { ...r.secondaryTarget } : undefined;
          actor.cutDelay = r.isScreener ? playElapsed + 2.0 : 0;
          actor.pose = 'run';
        }
        coachTimeoutUsed = true;
        audio.whistle();
        triggerCallout('✏️ JUGADA PERSONALIZADA ACTIVA', 'Tus compañeros ejecutan exactamente tus flechas en 3D', '#4ade80');
        pushCommentary('custom_play');
        updateHud();
      },
      () => {},
    );
  });

  const hasBadge = (id: CareerState['player']['badges'][number]) => career.player.badges.includes(id);

  let defenseProgress = 0;
  let defenseTriggered = false;
  const defenseSweetStart = 0.54;
  const defenseSweetEnd = clamp(
    0.72 +
      (career.player.skills.defense - 55) * 0.0028 +
      (hasBadge('lockdown_wall') ? 0.06 : 0) -
      (league.difficultyScale - 0.9) * 0.08 +
      (diffMod.sweetWindowScale - 1) * 0.09,
    0.64,
    0.90,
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

  function triggerCallScreen(): void {
    if (playResolved || screenCalledThisPlay || activePlay.kind === 'defense_stop' || activePlay.kind === 'free_throw') return;
    const holder = activePlay.actors.find((a) => a.hasBall && a.team === 'offense');
    if (!holder || ball.mode !== 'held') return;
    const mates = activePlay.actors.filter((a) => a.team === 'offense' && a.id !== holder.id);
    if (mates.length === 0) return;

    // Pick closest teammate to come set a physical Pick & Roll screen right beside the nearest defender!
    mates.sort((a, b) => dist2D(a.pos, holder.pos) - dist2D(b.pos, holder.pos));
    const screener = mates[0];
    let nearestDef: CourtActor | null = null;
    let bestD = 99;
    for (const def of activePlay.actors) {
      if (def.team !== 'defense') continue;
      const d = dist2D(def.pos, holder.pos);
      if (d < bestD) {
        bestD = d;
        nearestDef = def;
      }
    }

    screenCalledThisPlay = true;
    const sideDir = holder.pos.x >= 0 ? -1 : 1;
    const screenX = clamp((nearestDef ? nearestDef.pos.x : holder.pos.x) + sideDir * 0.95, -5.8, 5.8);
    const screenY = clamp((nearestDef ? nearestDef.pos.y : holder.pos.y - 1.1) + 0.15, 2.2, 10.4);
    screener.isScreener = true;
    screener.targetPos = { x: screenX, y: screenY };
    screener.secondaryTarget = { x: clamp(sideDir * 0.8, -2.2, 2.2), y: 2.15 }; // Roll to rim after screen!
    screener.cutDelay = playElapsed + 2.1;
    screener.pose = 'run';
    audio.unlock();
    audio.squeak(0.8);
    triggerHaptic(16);
    triggerCallout('🧱 ¡BLOQUEO EN CAMINO!', `${screener.name} sube a bloquearte · Rodea su pantalla`, '#38bdf8');
    updateHud();
  }

  callScreenBtn.addEventListener('click', () => triggerCallScreen());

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

  function triggerPutbackAttempt(): void {
    if (playResolved || reboundWindowTimer <= 0 || dunkState) return;
    const hero = activePlay.actors.find((a) => a.isHero);
    if (!hero) return;
    reboundWindowTimer = 0;
    reboundWindowDone = true;
    putbackBtn.style.display = 'none';
    audio.unlock();
    triggerHaptic([30, 20, 45]);
    lastShooterId = hero.id;
    hero.hasBall = true;
    ball.mode = 'dunk';
    ball.holderId = hero.id;
    ball.missed = false;
    dunkState = {
      actorId: hero.id,
      startPos: { x: lerp(hero.pos.x, HOOP_POS.x, 0.55), y: lerp(hero.pos.y, HOOP_POS.y + 1.1, 0.55) },
      progress: 0.22,
      isAlleyOop: false,
      isPutback: true,
    };
  }
  putbackBtn.addEventListener('click', triggerPutbackAttempt);

  function loadPlay(index: number): void {
    activePlay = clonePlay(match.plays[index]);
    // Apply custom 3D Sneakers, Shooting Sleeve, Headband & Signature Shot Form!
    const heroActor = activePlay.actors.find((a) => a.isHero);
    if (heroActor) {
      heroActor.shotStyle = career.shotStyle ?? 'classic';
      if (career.signatureShoe) {
        heroActor.shoePrimary = career.signatureShoe.primaryColor;
        heroActor.shoeAccent = career.signatureShoe.accentColor;
      } else if (career.visualGear) {
        heroActor.shoePrimary = career.visualGear.shoePrimary;
        heroActor.shoeAccent = career.visualGear.shoeAccent;
      }
      if (career.visualGear) {
        heroActor.sleeveColor = career.visualGear.sleeveColor;
        if (career.visualGear.headbandColor !== undefined) {
          heroActor.headbandColor = career.visualGear.headbandColor;
        }
      }
    }
    ball = initBallForPlay(activePlay);
    aim = null;
    callout = null;
    replayActive = false;
    replayClip = [];
    replayElapsed = 0;
    replayRecorder.clear();
    stage.setCameraMode(savedUserCamMode);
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
    lastShotWasGreen = false;
    dribblesUsed = 0;
    driveQueue = [];
    driveTarget = null;
    ankleBreakerBonus = false;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    lastAimKind = null;
    lastTargetMateId = null;
    lastPointerScreen = null;
    dribbleBounceTimer = 0;
    defDragStart = null;
    defDragBaseOffsetX = 0;
    defManualOffsetX = 0;
    reboundWindowTimer = 0;
    reboundWindowDone = false;
    doubleTeamNotified = false;
    screenHitCooldown = 0;
    screenCalledThisPlay = false;
    driveSpacingTriggered = false;
    dunkState = null;
    pumpFakeUsedThisPlay = false;
    pumpFakeBonusActive = false;
    catchAndShootTimer = 0;
    defenseProgress = 0;
    defenseTriggered = false;
    dragging = false;
    strokeScreenPoints = [];
    strokeFloorPoints = [];
    rewindBtn.style.display = 'none';
    playbookDrawer.style.display = 'none';
    putbackBtn.style.display = 'none';
    stage.setShotTrailAccent(takeoverPlaysLeft > 0 || match.onFireStreak >= 2 ? 'fire' : 'normal');
    if (activePlay.kind === 'defense_stop') {
      if (arenaStyle === 'european' || isDerby) audio.euroDrumChant();
      else audio.organDefense();
    } else if (isDerby || activePlay.isClutch) {
      if (arenaStyle === 'european') audio.euroDrumChant();
    }
    updateHud();
  }

  function updateHud(): void {
    hudHomeScore.textContent = String(match.homeScore);
    hudAwayScore.textContent = String(match.awayScore);
    hudPlayNum.textContent = `${Math.min(match.currentPlayIndex + 1, match.plays.length)} / ${match.plays.length}`;
    hudFouls.textContent = `${match.box.fouls}/${league.foulLimit}`;
    hudFouls.style.color = match.box.fouls >= league.foulLimit - 1 ? 'var(--accent-danger)' : 'var(--ink-primary)';
    hudRewinds.textContent = `↺ ${match.rewindsLeft}`;
    hudQuarter.textContent = activePlay.quarter > 4 ? `OT${activePlay.quarter - 4}` : `Q${activePlay.quarter}`;
    hudShotClock.textContent = `${Math.max(0, Math.ceil(shotClock))}s`;

    // Takeover HUD button state
    if (takeoverPlaysLeft > 0) {
      takeoverBtn.disabled = true;
      takeoverBtn.classList.add('gold');
      takeoverBtn.textContent = `🔥 ACTIVO (${takeoverPlaysLeft})`;
    } else if (takeoverCharge >= 100 && !playResolved) {
      takeoverBtn.disabled = false;
      takeoverBtn.classList.add('gold');
      takeoverBtn.textContent = '🔥 TAKEOVER [T]';
    } else {
      takeoverBtn.disabled = true;
      takeoverBtn.classList.remove('gold');
      takeoverBtn.textContent = `🔥 ${Math.min(100, Math.round(takeoverCharge))}%`;
    }

    const heroHasBall = activePlay.actors.some((a) => a.isHero && a.hasBall) && ball.mode === 'held';
    const hasOffenseMate = activePlay.actors.some((a) => a.team === 'offense' && !a.hasBall);
    callScreenBtn.disabled =
      playResolved || screenCalledThisPlay || !heroHasBall || !hasOffenseMate || activePlay.kind === 'defense_stop' || activePlay.kind === 'free_throw';
    callScreenBtn.textContent = screenCalledThisPlay ? 'Bloqueo (Activo)' : 'Bloqueo [E]';
    pumpFakeBtn.disabled =
      playResolved || pumpFakeUsedThisPlay || !heroHasBall || activePlay.kind === 'defense_stop' || activePlay.kind === 'free_throw';
    coachPlaybookBtn.disabled = coachTimeoutUsed || playResolved;
    coachPlaybookBtn.textContent = coachTimeoutUsed ? 'Pizarra (Usada)' : 'Pizarra (TM)';
    playTitleEl.textContent = `${activePlay.title} · ${activePlay.subtitle}`;
    playInstEl.textContent = activePlay.instruction;
    if (activePlay.kind === 'defense_stop') {
      playControlsHint.innerHTML =
        '🛡️ <strong>Desliza ↔</strong>: Seguir al atacante · 🖐️ <strong>Desliza ↑ o [Espacio]</strong> en aro <span style="color:#4ade80;">VERDE</span>: Tapón · ⚡ <strong>Lateral rápido</strong>: Robo';
    } else if (activePlay.kind === 'free_throw') {
      playControlsHint.innerHTML =
        '🎯 <strong>Desliza hacia el aro</strong>: Tiro libre rápido o mantén y suelta en <span style="color:#4ade80;">ZONA VERDE</span> · ✕ Vuelve atrás para cancelar';
    } else {
      playControlsHint.innerHTML =
        '🎯 <strong>Desliza al aro</strong>: Rápido / <span style="color:#4ade80;">VERDE</span> / <strong>Ritmo ↓↑</strong> · ⚡ <strong>Compañero</strong>: Pase · 👟 <strong>Parqué</strong>: Botar · 🧱 <strong>[E]</strong> Bloqueo · 🌀 <strong>[F]</strong> Finta · 🔥 <strong>[T]</strong> Takeover';
    }
    playBonusEl.textContent = `Bonus ★: ${activePlay.bonusObjective.description}${activeDuo ? ` · 🤝 ${activeDuo.nickname}` : ''}`;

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
    if (takeoverPlaysLeft > 0) {
      takeoverPlaysLeft = Math.max(0, takeoverPlaysLeft - 1);
    } else if (outcome.success) {
      const bonusCharge = outcome.dunk || outcome.threePointer || outcome.heroBlock || outcome.heroSteal ? 20 : 0;
      takeoverCharge = clamp(takeoverCharge + 34 + bonusCharge, 0, 100);
    }

    const isHighlight = outcome.dunk || outcome.heroBlock || (outcome.swish && (outcome.threePointer || activePlay.isClutch)) || outcome.andOne;
    replayActive = Boolean(isHighlight);
    if (replayActive) {
      replayClip = replayRecorder.getClip(2.35);
      replayElapsed = 0;
      if (replayClip.length >= 10) {
        stage.setCameraMode('backboard_replay');
      }
    }

    // Live Spanish TV Broadcast Commentary!
    if (outcome.success) {
      if (activePlay.isClutch) pushCommentary('clutch_winner');
      else if (outcome.andOne) pushCommentary('and_one');
      else if (outcome.dunk && outcome.heroRebound) pushCommentary('putback');
      else if (outcome.dunk && outcome.heroAssisted) pushCommentary('alley_oop');
      else if (outcome.dunk) pushCommentary('dunk');
      else if (outcome.heroBlock) pushCommentary('block');
      else if (outcome.heroSteal) pushCommentary('steal');
      else if (outcome.heroAssisted) pushCommentary('assist');
      else if (outcome.threePointer && outcome.swish) pushCommentary('three_swish');
      else if (outcome.threePointer) pushCommentary('three_make');
      gamepad.rumble(outcome.dunk ? 0.9 : 0.45, 0.35, outcome.dunk ? 220 : 120);
    } else {
      pushCommentary('miss');
    }

    const canRewind = !outcome.success && match.rewindsLeft > 0;
    resolveHoldTimer = canRewind ? 2.5 : isHighlight ? 2.15 : 1.45;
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
    updateHud();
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

  function hasDefenderInDirectLane(from: Vec2, to: Vec2): CourtActor | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1.2) return null;
    for (const def of activePlay.actors) {
      if (def.team !== 'defense') continue;
      if (def.pose === 'screen' && def.poseTimer > 0) continue; // stumbled defender can't intercept!
      const relX = def.pos.x - from.x;
      const relY = def.pos.y - from.y;
      const t = clamp((relX * dx + relY * dy) / (len * len), 0.14, 0.88);
      const projX = from.x + dx * t;
      const projY = from.y + dy * t;
      if (Math.hypot(def.pos.x - projX, def.pos.y - projY) < 0.82) {
        return def;
      }
    }
    return null;
  }

  function computeAimPreview(pointerScreen: Vec2): AimPreview | null {
    if (playResolved || activePlay.kind === 'defense_stop' || ball.mode !== 'held' || !ball.holderId) {
      return null;
    }
    const holder = activePlay.actors.find((a) => a.id === ball.holderId);
    if (!holder || holder.team !== 'offense') return null;

    const strokeStart = strokeScreenPoints[0] ?? pointerScreen;
    const strokeStats = analyzeScreenStroke(strokeScreenPoints);
    maxDragDistPx = Math.max(maxDragDistPx, strokeStats.dragDistPx);

    // 0. Deadzone / Cancel Gesture (pull finger back to starting spot -> zero accidental shots!)
    if (isCancelZone({ pointer: pointerScreen, strokeStart, maxReachedDistPx: maxDragDistPx })) {
      lastAimKind = 'cancel';
      lastTargetMateId = null;
      rimHoldElapsed = 0;
      if (maxDragDistPx >= 46) {
        return {
          kind: 'cancel',
          points: [{ x: holder.pos.x, y: holder.pos.y, z: 1.5 }, { x: holder.pos.x, y: holder.pos.y, z: 1.55 }],
          drawnStroke: [...strokeScreenPoints],
          quality: 0.45,
          label: '✕ SUELTA PARA CANCELAR',
          subLabel: 'SIN TIRO NI PÉRDIDA DE BALÓN',
        };
      }
      return null;
    }

    const rimScreen = toScreen(HOOP_POS);
    const holderScreen = toScreen({ x: holder.pos.x, y: holder.pos.y, z: 1.15 });
    const floorTarget = toFloor(pointerScreen);
    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.75 };

    // Determine hoop-lock cleanly with hysteresis BEFORE falling through to dribble!
    const wasHoop = lastAimKind === 'shot' || lastAimKind === 'dunk';
    const targetingHoop = isSwipeTargetingHoop({
      pointer: pointerScreen,
      strokeStart,
      rimScreen,
      holderScreen,
      wasTargetingHoop: wasHoop,
      isFreeThrow: activePlay.kind === 'free_throw',
      dragDistPx: strokeStats.dragDistPx,
    });

    // 1. Smart Passing with Magnetic Snap & Hysteresis (Quick / Curved / Bounce / Alley-Oop!)
    if (activePlay.kind !== 'free_throw' && activePlay.passesMade < activePlay.maxPasses) {
      let bestMate: CourtActor | null = null;
      let bestScore = Infinity;

      for (const a of activePlay.actors) {
        if (a.team !== 'offense' || a.id === holder.id) continue;
        const ms = toScreen({ x: a.pos.x, y: a.pos.y, z: 1.1 });
        const leadPos: Vec2 = { x: lerp(a.pos.x, a.targetPos.x, 0.52), y: lerp(a.pos.y, a.targetPos.y, 0.52) };
        const leadScreen = toScreen({ x: leadPos.x, y: leadPos.y, z: 1.0 });
        const dNow = Math.hypot(pointerScreen.x - ms.x, pointerScreen.y - ms.y);
        const dLead = Math.hypot(pointerScreen.x - leadScreen.x, pointerScreen.y - leadScreen.y);
        const scorePx = Math.min(dNow, dLead + 8);
        const isSticky = lastTargetMateId === a.id;
        const threshold = isSticky ? 104 : 82;
        if (scorePx < threshold && scorePx < bestScore) {
          // If player is clearly aiming directly at the rim AND teammate isn't cutting for an Alley-Oop, let shot win!
          const mateNearHoop = dist2D(leadPos, { x: HOOP_POS.x, y: HOOP_POS.y }) < 3.85;
          const distToRim = Math.hypot(pointerScreen.x - rimScreen.x, pointerScreen.y - rimScreen.y);
          if (targetingHoop && distToRim < scorePx - 14 && !mateNearHoop) continue;
          bestScore = scorePx;
          bestMate = a;
        }
      }

      if (bestMate) {
        lastTargetMateId = bestMate.id;
        rimHoldElapsed = 0;

        const leadTarget: Vec2 = {
          x: lerp(bestMate.pos.x, bestMate.targetPos.x, 0.52),
          y: lerp(bestMate.pos.y, bestMate.targetPos.y, 0.52),
        };
        const isAlleyOop =
          dist2D(leadTarget, { x: HOOP_POS.x, y: HOOP_POS.y }) < 3.85 &&
          dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) > 2.4;

        // Curve is computed cleanly from the user's OWN screen stroke (independent of start anchor!)
        const curveOffset = isAlleyOop
          ? { x: 0, y: 0 }
          : screenBendToCourtCurve(strokeStats.bendRatio, holder.pos, leadTarget, 1.95);
        const isCurved = !isAlleyOop && strokeStats.isCurved && Math.hypot(curveOffset.x, curveOffset.y) > 0.25;
        const laneBlocker = hasDefenderInDirectLane(holder.pos, leadTarget);
        const mateFootScreen = toScreen({ x: bestMate.pos.x, y: bestMate.pos.y, z: 0.28 });
        const aimedLowForBounce = pointerScreen.y > mateFootScreen.y + 8;
        const isBouncePass = !isAlleyOop && !isCurved && (Boolean(laneBlocker) || aimedLowForBounce);
        const mateName = bestMate.name.split(' ')[0].toUpperCase();

        if (isBouncePass) {
          lastAimKind = 'bounce_pass';
          const bp = solveBouncePassVelocity(
            { x: holder.pos.x, y: holder.pos.y, z: 1.25 },
            { x: leadTarget.x, y: leadTarget.y, z: 1.15 },
          );
          return {
            kind: 'bounce_pass',
            points: sampleBouncePassTrajectory({ x: holder.pos.x, y: holder.pos.y, z: 1.25 }, bp.vel, bp.flightTime, 18),
            drawnStroke: [...strokeScreenPoints],
            targetPos: leadTarget,
            targetActorId: bestMate.id,
            quality: 0.94,
            label: `PASE PICADO A ${mateName} #${bestMate.number}`,
            subLabel: 'ESQUIVA MANOS DEFENSIVAS · MUY SEGURO',
          };
        }

        lastAimKind = isAlleyOop ? 'lob' : 'pass';
        const target3: Vec3 = isAlleyOop
          ? { x: lerp(leadTarget.x, HOOP_POS.x, 0.52), y: lerp(leadTarget.y, HOOP_POS.y, 0.52), z: 2.95 }
          : { x: leadTarget.x, y: leadTarget.y, z: 1.35 };
        const { vel, curveAccel, flightTime } = solveBallisticVelocity(
          startBall,
          target3,
          isAlleyOop ? 1.55 : 0.44,
          curveOffset,
        );

        const label = isAlleyOop
          ? `¡ALLEY-OOP A ${mateName} #${bestMate.number}!`
          : isCurved
            ? `PASE CON CURVA A ${mateName} #${bestMate.number}`
            : `PASE RÁPIDO A ${mateName} #${bestMate.number}`;
        const subLabel = isAlleyOop
          ? 'GLOBO AL ARO · MATE EN EL AIRE'
          : isCurved
            ? 'RODEA AL DEFENSOR AL ESTILO SCORE! HERO'
            : 'LÍNEA LIMPIA · RECEPCIÓN INMEDIATA';

        return {
          kind: isAlleyOop ? 'lob' : 'pass',
          points: sampleTrajectory(startBall, vel, flightTime, 18, curveAccel),
          drawnStroke: [...strokeScreenPoints],
          curveOffset,
          targetPos: leadTarget,
          targetActorId: bestMate.id,
          quality: isCurved || isAlleyOop ? 0.96 : 0.92,
          label,
          subLabel,
        };
      }
    }

    lastTargetMateId = null;

    // 2. Skill-Based Shot / Floater (Bomba) / Bank Shot / High Arc / Fadeaway / Poster Dunk
    if (targetingHoop) {
      const holderDistToHoop = dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y });
      const nearestDef = getNearestDefenderDist(holder.pos);
      const isHighPointer = activePlay.kind !== 'free_throw' && pointerScreen.y < rimScreen.y - 38;
      const isFloater =
        activePlay.kind !== 'free_throw' &&
        holderDistToHoop >= 2.2 &&
        holderDistToHoop <= 4.9 &&
        isHighPointer &&
        nearestDef < 2.2;

      const dunkRange = holder.isHero && hasBadge('aerial_finisher') ? 4.85 : 4.35;
      const canDunk =
        activePlay.kind !== 'free_throw' &&
        !isFloater &&
        holderDistToHoop < dunkRange &&
        (nearestDef > 0.92 || ankleBreakerBonus || pumpFakeBonusActive) &&
        (holder.isHero ? career.player.skills.athleticism >= 52 : true);

      if (canDunk) {
        lastAimKind = 'dunk';
        rimHoldElapsed = 0;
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
          label: nearestDef < 1.85 ? '¡POSTER DUNK (OPC. 2+1)!' : '¡ENTRADA A MATE!',
          subLabel: nearestDef < 1.85 ? '96% · ATAQUE EXPLOSIVO AL ARO' : '99% · CAMINO LIBRE AL ARO',
        };
      }

      lastAimKind = 'shot';
      const normErrX = clamp((pointerScreen.x - rimScreen.x) / 135, -1, 1);
      const normErrY = clamp((pointerScreen.y - rimScreen.y) / 145, -1, 1);
      const aimPrecision = clamp(1 - Math.hypot(normErrX * 0.72, normErrY * 0.42) * 0.52, 0.52, 1);
      const is3 = activePlay.kind !== 'free_throw' && isThreePointer(holder.pos);
      const isHighArc = !isFloater && activePlay.kind !== 'free_throw' && pointerScreen.y < rimScreen.y - 46;
      const isBankShot =
        activePlay.kind !== 'free_throw' &&
        !is3 &&
        !isFloater &&
        pointerScreen.y <= rimScreen.y - 14 &&
        pointerScreen.y >= rimScreen.y - 46 &&
        Math.abs(holder.pos.x) > 1.15;

      const isCatchAndShoot = activePlay.kind !== 'free_throw' && catchAndShootTimer > 0;
      const rhythmCheck = detectRhythmTempoShot(strokeScreenPoints);
      const inHotZone = holder.isHero && activePlay.kind !== 'free_throw' && isPointInHotZone(career.shotChart, holder.pos);
      const isTakeover = takeoverPlaysLeft > 0;
      const bonusBoost =
        (pumpFakeBonusActive ? 0.18 : 0) +
        (ankleBreakerBonus ? 0.18 : 0) +
        (isCatchAndShoot ? 0.14 : 0) +
        (rhythmCheck.isRhythmShot ? 0.16 * rhythmCheck.tempoQuality : 0) +
        (inHotZone ? 0.08 : 0) +
        (isTakeover ? 0.22 : 0) +
        (isFloater ? 0.12 : 0);
      const contestPenalty =
        pumpFakeBonusActive || ankleBreakerBonus
          ? 0.01
          : nearestDef < 1.35
            ? isFloater
              ? 0.07
              : isHighArc
                ? 0.14
                : 0.24
            : nearestDef < 2.1
              ? isFloater
                ? 0.03
                : 0.09
              : 0;

      // Dual-Mode Shooting: Quick Score! Hero Swipe (<0.16s) OR NBA 2K Hold-to-Green Meter!
      const shooterSkill = holder.isHero
        ? is3
          ? career.player.skills.threePoint
          : career.player.skills.finishing
        : holder.skillRating;
      const sweetWidth = clamp(
        (0.22 + (shooterSkill - 60) * 0.003 + bonusBoost * 0.45 - contestPenalty * 0.30) * diffMod.sweetWindowScale,
        0.12,
        0.52,
      );
      const sweetCenter = 0.72;
      const timingSweetStart = clamp(sweetCenter - sweetWidth * 0.5, 0.38, 0.76);
      const timingSweetEnd = clamp(sweetCenter + sweetWidth * 0.5, 0.64, 0.96);
      const timing = computeShotTimingPhase(rimHoldElapsed);
      const showMeterNow = gameSettings.showShotMeter && timing.holdMeterActive;
      const inGreen = showMeterNow && timing.phase >= timingSweetStart && timing.phase <= timingSweetEnd;

      const quality = clamp(aimPrecision - contestPenalty + bonusBoost + (inGreen ? 0.20 : 0.04), 0.30, 0.99);
      const shotChancePct = Math.round(clamp(48 + quality * 49, 30, 99));

      const previewTarget: Vec3 = {
        x: HOOP_POS.x + normErrX * 0.22,
        y: HOOP_POS.y + clamp(normErrY, -0.5, 0.5) * 0.18,
        z: HOOP_POS.z,
      };
      const baseArc = isFloater ? 2.55 : is3 ? 2.18 : activePlay.kind === 'free_throw' ? 1.55 : 1.78;
      const arcBoost = isHighArc ? baseArc + 0.65 : baseArc;

      const rawShotCurve = screenBendToCourtCurve(strokeStats.bendRatio, holder.pos, { x: previewTarget.x, y: previewTarget.y }, 1.15);
      const isFadeaway = activePlay.kind !== 'free_throw' && !isFloater && !isBankShot && strokeStats.isCurved && Math.abs(strokeStats.bendRatio) > 0.34;
      const dampCurve = isFadeaway ? { x: rawShotCurve.x * 0.42, y: rawShotCurve.y * 0.25 } : { x: 0, y: 0 };

      const solved = isBankShot
        ? solveBankShotVelocity(startBall, previewTarget, 1.62)
        : solveBallisticVelocity(startBall, previewTarget, arcBoost, dampCurve);

      const shotLabel =
        activePlay.kind === 'free_throw'
          ? inGreen
            ? 'TIRO LIBRE · ¡ZONA VERDE!'
            : 'TIRO LIBRE'
          : isFloater
            ? 'BOMBA · FLOATER (2 PTS)'
            : isBankShot
              ? 'TIRO A TABLERO (2 PTS)'
              : is3
                ? isFadeaway
                  ? 'TRIPLE FADEAWAY (3 PTS)'
                  : isHighArc
                    ? 'TRIPLE PARÁBOLA ALTA'
                    : 'TRIPLE (3 PTS)'
                : isFadeaway
                  ? 'FADEAWAY MEDIA DISTANCIA'
                  : isHighArc
                    ? 'TIRO BOMBEADO'
                    : 'TIRO EN SUSPENSIÓN';

      const defStatus = isTakeover
        ? '🔥 TAKEOVER ACTIVO (+22%)'
        : rhythmCheck.isRhythmShot
          ? '⚡ RITMO TEMPO PERFECTO (+16%)'
          : ankleBreakerBonus
            ? '¡ROMPETOBILLOS · LIBRE!'
            : pumpFakeBonusActive
              ? '¡FINTA · SIN DEFENSA!'
              : isCatchAndShoot
                ? '⚡ CATCH & SHOOT (+14%)'
                : inHotZone
                  ? '🎯 ZONA CALIENTE (+8%)'
                  : isFloater
                    ? 'POR ENCIMA DEL PÍVOT'
                    : nearestDef < 1.45
                      ? 'PUNTEADO'
                      : nearestDef < 2.2
                        ? 'SEMI-ABIERTO'
                        : 'LIBRE';

      const subLabel = showMeterNow
        ? inGreen
          ? `${shotChancePct}% · ¡SUELTA EN VERDE!`
          : `${shotChancePct}% · ${defStatus} · ESPERA AL VERDE`
        : `${shotChancePct}% · ${defStatus} · SUELTA O MANTÉN PARA VERDE`;

      return {
        kind: 'shot',
        points: sampleTrajectory(startBall, solved.vel, solved.flightTime, 20, solved.curveAccel),
        drawnStroke: [...strokeScreenPoints],
        curveOffset: isBankShot ? { x: 0, y: 0 } : dampCurve,
        targetPos: { x: previewTarget.x, y: previewTarget.y },
        isBankShot,
        isFadeaway,
        isHighArc,
        isFloater,
        shotChancePct,
        timingPhase: showMeterNow ? timing.phase : undefined,
        timingSweetStart: showMeterNow ? timingSweetStart : undefined,
        timingSweetEnd: showMeterNow ? timingSweetEnd : undefined,
        quality,
        label: shotLabel,
        subLabel,
      };
    }

    // 3. Agile Freeform Dribble / Eurostep Drive / Crossover / Step-Back (up to 5 moves per play!)
    rimHoldElapsed = 0;
    if (activePlay.kind !== 'free_throw' && dribblesUsed < 5) {
      const clampFloor = (p: Vec2): Vec2 => ({
        x: clamp(p.x, -COURT_HALF_WIDTH + 0.72, COURT_HALF_WIDTH - 0.72),
        y: clamp(p.y, 1.45, COURT_LENGTH - 1.15),
      });

      // Support both direct-to-spot AND relative-direction swipes anywhere on screen!
      const rawDestDist = dist2D(holder.pos, floorTarget);
      let clampedDest = clampFloor(floorTarget);
      if (rawDestDist < 0.85 && strokeStats.dragDistPx >= 28) {
        // User swiped near/below the player: project a crisp 2.6m move along their swipe vector!
        const scale = clamp(strokeStats.dragDistPx / 52, 1.4, 3.8);
        clampedDest = clampFloor({
          x: holder.pos.x + strokeStats.dirX * scale,
          y: holder.pos.y + strokeStats.dirY * scale,
        });
      }
      if (dist2D(holder.pos, clampedDest) < 0.7) {
        return null;
      }

      // Build clean multi-waypoint path from the player's actual drawn curve (only if stroke started near player)
      const pathWaypoints: Vec2[] = [];
      const startedNearHolder = strokeFloorPoints.length > 0 && dist2D(strokeFloorPoints[0], holder.pos) < 3.4;
      if (startedNearHolder && strokeFloorPoints.length >= 4) {
        const stride = Math.max(1, Math.floor(strokeFloorPoints.length / 5));
        for (let i = stride; i < strokeFloorPoints.length - 1; i += stride) {
          const wp = clampFloor(strokeFloorPoints[i]);
          if (pathWaypoints.length === 0 || dist2D(pathWaypoints[pathWaypoints.length - 1], wp) > 0.52) {
            pathWaypoints.push(wp);
          }
        }
      } else if (strokeStats.isCurved) {
        // Synthesize a crisp curved midpoint matching the user's screen bend!
        const midBase: Vec2 = { x: lerp(holder.pos.x, clampedDest.x, 0.5), y: lerp(holder.pos.y, clampedDest.y, 0.5) };
        const bendVec = screenBendToCourtCurve(strokeStats.bendRatio, holder.pos, clampedDest, 1.35);
        pathWaypoints.push(clampFloor({ x: midBase.x + bendVec.x, y: midBase.y + bendVec.y }));
      }
      pathWaypoints.push(clampedDest);

      const distBefore = dist2D(holder.pos, { x: HOOP_POS.x, y: HOOP_POS.y });
      const distAfter = dist2D(clampedDest, { x: HOOP_POS.x, y: HOOP_POS.y });
      const isStepBack = distAfter > distBefore + 0.72 && distAfter > 4.8;
      const isDrivingIn = distAfter < distBefore - 0.9 && distAfter < 5.2;
      const isEurostep = isDrivingIn && (strokeStats.isCurved || strokeStats.hasZigZag);
      const nearestDef = getNearestDefenderDist(holder.pos);
      const lateralShift = Math.abs(clampedDest.x - holder.pos.x);
      const canBreakAnkles =
        (strokeStats.isCurved || strokeStats.hasZigZag || isStepBack || isEurostep || lateralShift > 1.65) &&
        nearestDef < 2.85;

      const pts: Vec3[] = [{ x: holder.pos.x, y: holder.pos.y, z: 0.14 }];
      let prevPt = holder.pos;
      for (const wp of pathWaypoints) {
        for (let s = 1; s <= 4; s++) {
          pts.push({
            x: lerp(prevPt.x, wp.x, s / 4),
            y: lerp(prevPt.y, wp.y, s / 4),
            z: 0.14,
          });
        }
        prevPt = wp;
      }

      lastAimKind = 'drive';
      const label = isStepBack
        ? 'STEP-BACK · CREAR ESPACIO'
        : isEurostep
          ? 'EUROSTEP · ESQUIVAR AL ARO'
          : canBreakAnkles
            ? 'CROSSOVER · ¡ROMPETOBILLOS!'
            : distAfter < 3.8
              ? 'PENETRACIÓN EXPLOSIVA'
              : 'BOTAR / CAMBIO DE RITMO';
      const subLabel = canBreakAnkles
        ? 'DESEQUILIBRA AL DEFENSOR (+18% TIRO)'
        : isStepBack
          ? 'SEPARACIÓN PARA TRIPLE LIBRE'
          : isEurostep
            ? 'CAMBIO DE DIRECCIÓN HACIA LA ZONA'
            : `BOTE ${dribblesUsed + 1}/5 · ENCADENA CON TIRO O PASE`;

      return {
        kind: 'drive',
        points: pts,
        drawnStroke: [...strokeScreenPoints],
        drivePath: pathWaypoints,
        isStepBack,
        isEurostep,
        targetPos: clampedDest,
        quality: canBreakAnkles || isStepBack || isEurostep ? 0.95 : 0.86,
        label,
        subLabel,
      };
    }

    return null;
  }

  function executeAim(selected: AimPreview, pointerScreen: Vec2): void {
    if (selected.kind === 'cancel') return;
    const holder = activePlay.actors.find((a) => a.id === ball.holderId);
    if (!holder) return;

    audio.unlock();
    const startBall: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.85 };

    if (selected.kind === 'drive' && selected.targetPos) {
      dribblesUsed += 1;
      catchAndShootTimer = 0;
      driveQueue = selected.drivePath && selected.drivePath.length > 0 ? [...selected.drivePath] : [{ ...selected.targetPos }];
      driveTarget = driveQueue.shift() ?? { ...selected.targetPos };
      holder.pose = 'dribble';
      audio.squeak();
      audio.bounce(0.8);

      // Check for authentic Crossover / Eurostep / Step-Back Ankle-Breaker against nearby defender!
      let closestDef: CourtActor | null = null;
      let bestD = 99;
      for (const a of activePlay.actors) {
        if (a.team !== 'defense') continue;
        const d = dist2D(a.pos, holder.pos);
        if (d < bestD) {
          bestD = d;
          closestDef = a;
        }
      }
      const ballHandleSkill = holder.isHero ? career.player.skills.handling : holder.skillRating;
      const moveShakeChance = clamp(0.48 + (ballHandleSkill - 55) * 0.011, 0.42, 0.94);
      if (
        closestDef &&
        bestD < 2.85 &&
        (selected.isStepBack || selected.isEurostep || selected.quality >= 0.92) &&
        Math.random() < moveShakeChance
      ) {
        closestDef.pose = 'screen';
        closestDef.poseTimer = 0.98;
        const pushDir = selected.targetPos.x >= holder.pos.x ? -1 : 1;
        closestDef.pos.x = clamp(closestDef.pos.x + pushDir * 0.72, -COURT_HALF_WIDTH + 0.6, COURT_HALF_WIDTH - 0.6);
        ankleBreakerBonus = true;
        stage.triggerJuice('crossover', { x: holder.pos.x, y: holder.pos.y, z: 0.1 });
        audio.crowdOoooh();
        triggerHaptic(24);
        triggerCallout(
          selected.isStepBack ? '¡STEP-BACK LETAL!' : selected.isEurostep ? '¡EUROSTEP MÁGICO!' : '¡ROMPETOBILLOS!',
          'El defensor pierde el equilibrio · +18% precisión en tu tiro',
          '#27c96d',
        );
      }
      return;
    }

    if ((selected.kind === 'pass' || selected.kind === 'bounce_pass' || selected.kind === 'lob') && selected.targetActorId) {
      const mate = activePlay.actors.find((a) => a.id === selected.targetActorId);
      if (!mate) return;
      activePlay.passesMade += 1;
      lastPasserWasHero = holder.isHero;
      driveQueue = [];
      driveTarget = null;
      ankleBreakerBonus = false;

      if (holder.isHero && holder.secondaryTarget) {
        holder.targetPos = { ...holder.secondaryTarget };
        holder.cutDelay = 0;
      }

      const leadTarget: Vec2 = {
        x: lerp(mate.pos.x, mate.targetPos.x, 0.52),
        y: lerp(mate.pos.y, mate.targetPos.y, 0.52),
      };
      const isLob = selected.kind === 'lob';
      const isBounce = selected.kind === 'bounce_pass';

      if (isBounce) {
        const bpStart: Vec3 = { x: holder.pos.x, y: holder.pos.y, z: 1.25 };
        const bp = solveBouncePassVelocity(bpStart, { x: leadTarget.x, y: leadTarget.y, z: 1.15 });
        holder.hasBall = false;
        holder.pose = 'pass';
        holder.poseTimer = 0.45;
        ball.mode = 'bounce_pass';
        ball.bouncedOnFloor = false;
        ball.holderId = null;
        ball.targetActorId = mate.id;
        ball.pos = { ...bpStart };
        ball.vel = bp.vel;
        ball.curveAccel = { x: 0, y: 0 };
        ball.flightElapsed = 0;
        ball.flightDuration = bp.flightTime;
        audio.pass();

        // Bounce passes slip cleanly under high arms (55% smaller intercept radius!)
        const passSkill = holder.isHero ? career.player.skills.passing : holder.skillRating;
        const interceptRadius = clamp(0.28 - (passSkill - 60) * 0.002 + (league.difficultyScale - 0.9) * 0.06, 0.15, 0.32);
        const sampledPts = sampleBouncePassTrajectory(bpStart, bp.vel, bp.flightTime, 18);
        for (const def of activePlay.actors) {
          if (def.team !== 'defense' || (def.pose === 'screen' && def.poseTimer > 0)) continue;
          let hitStep = -1;
          for (let i = 4; i < sampledPts.length - 3; i++) {
            const p = sampledPts[i];
            if (dist2D({ x: p.x, y: p.y }, def.pos) < interceptRadius) {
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
              ball.vel = { x: (def.pos.x >= 0 ? 1 : -1) * 2.2, y: 2.0, z: 2.4 };
              triggerCallout('¡PASE CORTADO!', `${def.name} metió el pie en el pase picado`, '#e54d42');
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
                summary: `Pérdida: pase picado interceptado por ${def.name}.`,
                ratingDelta: -0.65,
                bonusAchieved: false,
              });
            }, Math.round(bp.flightTime * hitRatio * 950));
            return;
          }
        }
        return;
      }

      const curveOffset = isLob ? { x: 0, y: 0 } : selected.curveOffset ?? { x: 0, y: 0 };
      const target3: Vec3 = isLob
        ? { x: lerp(leadTarget.x, HOOP_POS.x, 0.5), y: lerp(leadTarget.y, HOOP_POS.y, 0.5), z: 2.85 }
        : { x: leadTarget.x, y: leadTarget.y, z: 1.35 };

      const { vel, curveAccel, flightTime } = solveBallisticVelocity(
        startBall,
        target3,
        isLob ? 1.55 : 0.44,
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
          0.56 - (passSkill - 60) * 0.0042 - badgeBonus + (league.difficultyScale - 0.9) * 0.12,
          0.28,
          0.60,
        );
        const sampledPts = sampleTrajectory(startBall, vel, flightTime, 20, curveAccel);
        for (const def of activePlay.actors) {
          if (def.team !== 'defense' || (def.pose === 'screen' && def.poseTimer > 0)) continue;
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
              triggerCallout('¡PASE INTERCEPTADO!', `Curva el trazo o usa pase picado ante ${def.name}`, '#e54d42');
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
      driveQueue = [];
      driveTarget = null;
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
      driveQueue = [];
      driveTarget = null;

      const rimScreen = toScreen(HOOP_POS);
      const normErrX = clamp((pointerScreen.x - rimScreen.x) / 135, -1, 1);
      const normErrY = clamp((pointerScreen.y - rimScreen.y) / 145, -1, 1);
      const nearestDef = getNearestDefenderDist(holder.pos);
      lastShotContest = nearestDef;

      const shooterSkill = holder.isHero
        ? lastShotWasThree
          ? career.player.skills.threePoint
          : career.player.skills.finishing
        : holder.skillRating;

      const usedHoldMeter = typeof selected.timingPhase === 'number';
      const inGreenRelease =
        usedHoldMeter &&
        typeof selected.timingSweetStart === 'number' &&
        typeof selected.timingSweetEnd === 'number' &&
        selected.timingPhase! >= selected.timingSweetStart &&
        selected.timingPhase! <= selected.timingSweetEnd;

      const timingCenter =
        typeof selected.timingSweetStart === 'number' && typeof selected.timingSweetEnd === 'number'
          ? (selected.timingSweetStart + selected.timingSweetEnd) * 0.5
          : 0.72;
      const timingError = usedHoldMeter ? Math.abs(selected.timingPhase! - timingCenter) : 0;

      const badgePrecision =
        holder.isHero && lastShotWasThree && hasBadge('sniper_675')
          ? 0.88
          : holder.isHero && activePlay.isClutch && hasBadge('clutch_gene')
            ? 0.84
            : 1.0;
      const attitudePrecision = career.attitude === 'all_out' ? 0.86 : career.attitude === 'conservative' ? 1.06 : 1.0;
      const moraleFactor = career.player.morale >= 80 ? 0.92 : career.player.morale < 40 ? 1.10 : 1.0;
      const fatigueFactor = career.player.energy < 35 ? 0.10 : 0;
      const contestNoise =
        pumpFakeBonusActive || ankleBreakerBonus
          ? 0.008
          : nearestDef < 1.35
            ? selected.isFloater
              ? 0.055
              : selected.isHighArc
                ? 0.12
                : 0.21
            : nearestDef < 2.0
              ? selected.isFloater
                ? 0.025
                : 0.08
              : 0.012;
      const chemBoost = !holder.isHero && lastPasserWasHero ? clamp(1.10 - career.player.relationships.teammates * 0.0024, 0.82, 1.10) : 1.0;
      const skillVariance = clamp(
        (96 - shooterSkill) *
          0.0036 *
          league.difficultyScale *
          diffMod.spreadScale *
          attitudePrecision *
          moraleFactor *
          badgePrecision *
          chemBoost,
        0.016,
        0.25,
      );

      // Quick Score! Hero Swipe rewards clean aim without punishing for not holding the meter!
      const isCatchAndShoot = !lastShotWasFreeThrow && catchAndShootTimer > 0;
      const rhythmCheck = detectRhythmTempoShot(strokeScreenPoints);
      const inHotZone = holder.isHero && !lastShotWasFreeThrow && isPointInHotZone(career.shotChart, holder.pos);
      const isTakeover = takeoverPlaysLeft > 0;
      const catchAndShootMult = isCatchAndShoot ? 0.72 : 1.0;
      const rhythmMult = rhythmCheck.isRhythmShot ? 0.62 : 1.0;
      const hotZoneMult = inHotZone ? 0.85 : 1.0;
      const takeoverMult = isTakeover ? 0.45 : 1.0;
      const timingSpread = inGreenRelease
        ? 0.20
        : usedHoldMeter
          ? clamp((0.74 + timingError * 1.35) * diffMod.greenOrMissPenalty, 0.68, 1.85)
          : clamp(0.66 * diffMod.spreadScale, 0.55, 0.95);
      const totalSpread =
        (skillVariance + contestNoise + fatigueFactor) *
        timingSpread *
        catchAndShootMult *
        rhythmMult *
        hotZoneMult *
        takeoverMult;

      const jitterX = (Math.random() * 2 - 1) * totalSpread;
      const jitterY = (Math.random() * 2 - 1) * totalSpread * 0.78;
      const aimWeight = inGreenRelease || rhythmCheck.isRhythmShot ? 0.06 : 0.14;
      const targetX = HOOP_POS.x + normErrX * aimWeight + jitterX;
      const targetY = HOOP_POS.y + clamp(normErrY, -0.5, 0.5) * (aimWeight * 0.75) + jitterY;

      const baseArc = selected.isFloater ? 2.55 : lastShotWasThree ? 2.18 : lastShotWasFreeThrow ? 1.55 : 1.78;
      const arcBoost = selected.isHighArc ? baseArc + 0.65 : baseArc;

      const solved = selected.isBankShot
        ? solveBankShotVelocity(startBall, { x: targetX, y: targetY, z: HOOP_POS.z }, 1.62)
        : solveBallisticVelocity(
            startBall,
            { x: targetX, y: targetY, z: HOOP_POS.z },
            arcBoost,
            selected.curveOffset ?? { x: 0, y: 0 },
          );

      holder.hasBall = false;
      holder.pose = 'shoot';
      holder.poseTimer = 0.72;
      holder.vz = lastShotWasFreeThrow ? 0.85 : 3.05;
      ankleBreakerBonus = false;
      catchAndShootTimer = 0;
      lastShotWasGreen = inGreenRelease || rhythmCheck.isRhythmShot;

      if (inGreenRelease) {
        audio.greenRelease();
        triggerHaptic(18);
        stage.setShotTrailAccent(isTakeover || match.onFireStreak >= 2 ? 'fire' : 'green');
        triggerCallout(
          isCatchAndShoot ? '⚡ ¡CATCH & SHOOT VERDE!' : '¡RELEASE VERDE!',
          isCatchAndShoot ? 'Recepción y tiro letal · Precisión máxima' : 'Timing perfecto · Máxima precisión',
          '#27c96d',
        );
      } else if (rhythmCheck.isRhythmShot) {
        audio.greenRelease();
        triggerHaptic(18);
        stage.setShotTrailAccent(isTakeover || match.onFireStreak >= 2 ? 'fire' : 'green');
        triggerCallout('⚡ ¡RITMO TEMPO PERFECTO!', 'Gesto ↓↑ estilo NBA 2K · Máximo toque de aro', '#4ade80');
        pushCommentary('rhythm_green');
      } else if (isCatchAndShoot) {
        audio.greenRelease();
        stage.setShotTrailAccent(isTakeover || match.onFireStreak >= 2 ? 'fire' : 'green');
        triggerCallout('⚡ ¡CATCH & SHOOT!', 'Tiro inmediato tras pase (+precisión)', '#4ade80');
        pushCommentary('catch_and_shoot');
      } else if (selected.isFloater) {
        stage.setShotTrailAccent(isTakeover || match.onFireStreak >= 2 ? 'fire' : 'normal');
        triggerCallout('¡BOMBA · FLOATER!', 'Parábola alta sobre la defensa interior', '#38bdf8');
      } else {
        stage.setShotTrailAccent(isTakeover || match.onFireStreak >= 2 ? 'fire' : 'normal');
      }

      ball.mode = 'shot';
      ball.holderId = null;
      ball.pos = { ...startBall };
      ball.vel = solved.vel;
      ball.curveAccel = solved.curveAccel;
      ball.backspin = inGreenRelease || rhythmCheck.isRhythmShot || isTakeover ? 2.0 : selected.isFloater ? 1.65 : 1.05;
      ball.flightElapsed = 0;
      ball.flightDuration = solved.flightTime;
      ball.touchedRim = false;
      ball.touchedBackboard = false;
      ball.bouncedOnFloor = false;
      ball.rimBounces = 0;
      ball.scored = false;
      ball.swish = false;
      ball.missed = false;
      audio.pass();
      cameraZoomTarget = 1.07;
    }
  }

  function handleDefenseAttempt(gesture: 'auto' | 'block' | 'steal' = 'auto'): void {
    if (playResolved || activePlay.kind !== 'defense_stop' || defenseTriggered) return;
    audio.unlock();
    defenseTriggered = true;
    const hero = activePlay.actors.find((a) => a.isHero)!;
    const driver = activePlay.actors.find((a) => a.id === 'opp_driver')!;
    // Staying squarely in front of the driver widens your defensive timing window!
    const lateralGap = Math.abs(hero.pos.x - driver.pos.x);
    const posBonus = lateralGap < 0.7 ? 0.08 : 0;
    const inSweet =
      defenseProgress >= defenseSweetStart - posBonus && defenseProgress <= defenseSweetEnd + posBonus;

    hero.pose = 'jump_block';
    hero.vz = gesture === 'steal' ? 1.8 : 3.8;

    if (inSweet) {
      const isBlock =
        gesture === 'block'
          ? true
          : gesture === 'steal'
            ? false
            : career.player.position === 'C' || career.player.position === 'PF' || career.player.position === 'SF';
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
        isBlock ? '¡TAPÓN DESCOMUNAL!' : '¡ROBO DE LIBRO!',
        isBlock ? '¡En mi zona no entra nadie!' : 'Balón recuperado para correr',
        '#27c96d',
      );
      finishCurrentPlay({
        success: true,
        pointsScored: 0,
        heroScored: false,
        heroAssisted: false,
        heroSteal: !isBlock,
        heroBlock: isBlock,
        heroRebound: isBlock,
        turnover: false,
        swish: false,
        dunk: false,
        threePointer: false,
        freeThrow: false,
        summary: isBlock
          ? `¡Tapón descomunal de ${career.player.name} sobre ${driver.name}!`
          : `¡Robo perfecto de ${career.player.name} cortando la penetración!`,
        ratingDelta: 0.9,
        bonusAchieved: true,
      });
    } else {
      const committedFoul = defenseProgress < 0.40 || career.attitude === 'all_out';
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

  const cancelActiveDrag = () => {
    if (!dragging) return;
    dragging = false;
    dragPointerId = null;
    lastPointerScreen = null;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    lastAimKind = null;
    lastTargetMateId = null;
    aim = null;
    strokeScreenPoints = [];
    strokeFloorPoints = [];
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (dragging) {
      cancelActiveDrag();
      return;
    }
    if (!playResolved) {
      triggerPumpFake();
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button === 2) return; // handled by contextmenu (cancel drag or Pump Fake)
    audio.unlock();
    audio.startArenaAmbience(crowdExcitement);
    if (playResolved) return;
    if (reboundWindowTimer > 0) {
      triggerPutbackAttempt();
      return;
    }
    const pt = getCanvasCoords(e);
    if (activePlay.kind === 'defense_stop') {
      defDragStart = pt;
      defDragBaseOffsetX = defManualOffsetX;
      dragPointerId = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (ball.mode !== 'held' || dunkState) return;
    dragging = true;
    dragPointerId = e.pointerId;
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    lastAimKind = null;
    lastTargetMateId = null;
    lastPointerScreen = pt;
    canvas.setPointerCapture(e.pointerId);
    strokeScreenPoints = [pt];
    strokeFloorPoints = [toFloor(pt)];
    aim = computeAimPreview(pt);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePlay.kind === 'defense_stop' && defDragStart && dragPointerId === e.pointerId) {
      const pt = getCanvasCoords(e);
      const dx = pt.x - defDragStart.x;
      const dy = pt.y - defDragStart.y;
      // Smooth 1:1 lateral defensive slide without snapping back!
      defManualOffsetX = clamp(defDragBaseOffsetX + dx * 0.022, -2.8, 2.8);
      // Swipe UP sharply = instant BLOCK!
      if (dy < -38 && !defenseTriggered) {
        defDragStart = null;
        handleDefenseAttempt('block');
      }
      return;
    }
    if (!dragging || dragPointerId !== e.pointerId) return;
    const pt = getCanvasCoords(e);
    lastPointerScreen = pt;
    const prev = strokeScreenPoints[strokeScreenPoints.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 4) {
      strokeScreenPoints.push(pt);
      strokeFloorPoints.push(toFloor(pt));
    }
    aim = computeAimPreview(pt);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (activePlay.kind === 'defense_stop' && defDragStart && dragPointerId === e.pointerId) {
      const pt = getCanvasCoords(e);
      const dx = pt.x - defDragStart.x;
      const dy = pt.y - defDragStart.y;
      defDragStart = null;
      dragPointerId = null;
      if (!defenseTriggered) {
        const gesture = dy < -22 ? 'block' : Math.abs(dx) > 44 ? 'steal' : 'auto';
        handleDefenseAttempt(gesture);
      }
      return;
    }
    if (!dragging || dragPointerId !== e.pointerId) return;
    dragging = false;
    dragPointerId = null;
    const pt = getCanvasCoords(e);
    lastPointerScreen = null;
    const finalAim = computeAimPreview(pt);
    aim = null;
    strokeScreenPoints = [];
    strokeFloorPoints = [];
    rimHoldElapsed = 0;
    maxDragDistPx = 0;
    lastAimKind = null;
    lastTargetMateId = null;
    if (finalAim && finalAim.kind !== 'cancel') {
      executeAim(finalAim, pt);
    }
  };

  let spaceShotCharging = false;
  let wasdSqueakCooldown = 0;

  const triggerSmartPassToOpenMate = () => {
    const activeHolder = activePlay.actors.find((a) => a.id === ball.holderId);
    if (!activeHolder || ball.mode !== 'held' || playResolved) return;
    const mates = activePlay.actors.filter((a) => a.team === 'offense' && a.id !== activeHolder.id);
    if (mates.length === 0) return;
    const defenders = activePlay.actors.filter((a) => a.team === 'defense');
    // Pick the teammate with the most defensive separation (real basketball IQ!)
    let bestMate = mates[0];
    let bestOpenness = -1;
    for (const m of mates) {
      let nearestDef = 99;
      for (const d of defenders) {
        const dd = dist2D(m.pos, d.pos);
        if (dd < nearestDef) nearestDef = dd;
      }
      if (nearestDef > bestOpenness) {
        bestOpenness = nearestDef;
        bestMate = m;
      }
    }
    const mateScr = toScreen({ x: bestMate.pos.x, y: bestMate.pos.y, z: 1.1 });
    strokeScreenPoints = [toScreen({ x: activeHolder.pos.x, y: activeHolder.pos.y, z: 1.2 }), mateScr];
    const passAim = computeAimPreview(mateScr);
    if (passAim) executeAim(passAim, mateScr);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    dismissIntro();
    keysDown.add(e.code);
    if (e.code === 'Escape' && dragging) {
      e.preventDefault();
      cancelActiveDrag();
    } else if (e.code === 'Space' && reboundWindowTimer > 0 && !playResolved) {
      e.preventDefault();
      triggerPutbackAttempt();
    } else if (e.code === 'Space' && activePlay.kind === 'defense_stop' && !playResolved) {
      e.preventDefault();
      handleDefenseAttempt('block');
    } else if (
      e.code === 'Space' &&
      !e.repeat &&
      !playResolved &&
      !dragging &&
      ball.mode === 'held' &&
      activePlay.kind !== 'defense_stop'
    ) {
      e.preventDefault();
      spaceShotCharging = true;
      rimHoldElapsed = 0.17; // Engage visible NBA 2K Green Shot Meter immediately!
      lastAimKind = 'shot';
    } else if (e.code === 'KeyQ' && !playResolved && !dragging) {
      e.preventDefault();
      triggerSmartPassToOpenMate();
    } else if (e.code === 'KeyF' && !playResolved) {
      e.preventDefault();
      triggerPumpFake();
    } else if (e.code === 'KeyE' && !playResolved) {
      e.preventDefault();
      triggerCallScreen();
    } else if (e.code === 'KeyT' && !playResolved) {
      e.preventDefault();
      triggerTakeover();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keysDown.delete(e.code);
    if (e.code === 'Space' && spaceShotCharging) {
      spaceShotCharging = false;
      const activeHolder = activePlay.actors.find((a) => a.id === ball.holderId);
      if (activeHolder && ball.mode === 'held' && !playResolved) {
        const rimScr = toScreen(HOOP_POS);
        strokeScreenPoints = [toScreen({ x: activeHolder.pos.x, y: activeHolder.pos.y, z: 1.2 }), rimScr];
        const shotAim = computeAimPreview(rimScr);
        aim = null;
        if (shotAim) executeAim(shotAim, rimScr);
      }
      rimHoldElapsed = 0;
      lastAimKind = null;
    }
  };

  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('pointerdown', (e) => {
    dismissIntro();
    broadcastMenuDrawer.style.display = 'none';
    onPointerDown(e);
  });
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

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

    // Auto-fade TV Broadcast Commentary Ticker
    if (commentaryHideTimer > 0) {
      commentaryHideTimer -= rawDt;
      if (commentaryHideTimer <= 0) {
        commentaryBar.style.display = 'none';
      }
    }

    // Dual Control: Real-Time WASD / Arrow Keys Dribble Drive + Shift Sprint + Space Hold-to-Green Shot!
    if (wasdSqueakCooldown > 0) wasdSqueakCooldown -= rawDt;
    if (!playResolved && !dragging && activePlay.kind !== 'free_throw' && activePlay.kind !== 'defense_stop') {
      const activeHolder = activePlay.actors.find((a) => a.id === ball.holderId);
      if (activeHolder && ball.mode === 'held') {
        let kx = 0;
        let ky = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) kx -= 1;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) kx += 1;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) ky -= 1;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) ky += 1;
        if (kx !== 0 || ky !== 0) {
          const len = Math.hypot(kx, ky);
          const sprinting = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
          const spd = activeHolder.speed * (sprinting ? 1.48 : 1.15);
          const vx = (kx / len) * spd;
          const vy = (ky / len) * spd;
          activeHolder.pos.x = clamp(activeHolder.pos.x + vx * rawDt, -6.9, 6.9);
          activeHolder.pos.y = clamp(activeHolder.pos.y + vy * rawDt, 1.35, 13.0);
          activeHolder.vel.x = vx;
          activeHolder.vel.y = vy;
          activeHolder.pose = 'dribble';
          if (sprinting && wasdSqueakCooldown <= 0) {
            audio.squeak(0.65);
            wasdSqueakCooldown = 0.55;
          }
        }
        if (spaceShotCharging) {
          rimHoldElapsed += rawDt;
          const rimScr = toScreen(HOOP_POS);
          strokeScreenPoints = [toScreen({ x: activeHolder.pos.x, y: activeHolder.pos.y, z: 1.2 }), rimScr];
          aim = computeAimPreview(rimScr);
        }
      }
    }

    // Plug-and-play Gamepad API polling (Xbox / DualSense / Switch Pro)
    const gp = gamepad.poll();
    if (gp.connected && !playResolved) {
      if (gp.pumpFakeJustPressed) triggerPumpFake();
      if (gp.screenJustPressed) triggerCallScreen();
      if (gp.takeoverJustPressed) triggerTakeover();
      if (gp.blockOrReboundJustPressed) {
        if (reboundWindowTimer > 0) triggerPutbackAttempt();
        else if (activePlay.kind === 'defense_stop') handleDefenseAttempt('block');
      }
      const activeHolder = activePlay.actors.find((a) => a.id === ball.holderId);
      if (activeHolder && ball.mode === 'held' && !dragging) {
        if (Math.abs(gp.moveX) > 0.1 || Math.abs(gp.moveY) > 0.1) {
          activeHolder.pos.x = clamp(activeHolder.pos.x + gp.moveX * activeHolder.speed * 1.25 * rawDt, -6.8, 6.8);
          activeHolder.pos.y = clamp(activeHolder.pos.y + gp.moveY * activeHolder.speed * 1.25 * rawDt, 1.35, 13.0);
          activeHolder.pose = 'dribble';
        }
        if (gp.shootJustReleased) {
          const rimScr = toScreen(HOOP_POS);
          strokeScreenPoints = [toScreen({ x: activeHolder.pos.x, y: activeHolder.pos.y, z: 1.2 }), rimScr];
          const shotAim = computeAimPreview(rimScr);
          if (shotAim) executeAim(shotAim, rimScr);
        } else if (gp.passJustPressed) {
          triggerSmartPassToOpenMate();
        }
      }
    }

    if (floatBottom) {
      const hideBanner = dragging && !playResolved;
      floatBottom.style.opacity = hideBanner ? '0.12' : '1';
      floatBottom.style.transform = hideBanner ? 'translateY(10px)' : 'translateY(0)';
    }

    if (dragging && !playResolved && lastPointerScreen) {
      if (lastAimKind === 'shot') {
        rimHoldElapsed += rawDt;
      } else {
        rimHoldElapsed = 0;
      }
      aim = computeAimPreview(lastPointerScreen);
    }

    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
    } else {
      const timeScale = replayActive ? 0.42 : dragging && !playResolved ? 0.07 : 1.0;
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
        onFireStreak: takeoverPlaysLeft > 0 ? Math.max(2, match.onFireStreak) : match.onFireStreak,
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
      if (replayActive && replayClip.length >= 10) {
        replayElapsed += realDt;
        const progress = clamp(replayElapsed / 1.95, 0, 1);
        applyReplayFrame(replayClip, progress, activePlay.actors, ball);
      } else {
        stepBallPhysics(ball, replayActive ? realDt * 0.42 : realDt);
        updateActorJumps(replayActive ? realDt * 0.42 : realDt);
        for (const a of activePlay.actors) {
          a.vel.x *= 0.85;
          a.vel.y *= 0.85;
        }
      }
      if (resolveHoldTimer <= 0 && pendingOutcome) {
        const outcome = pendingOutcome;
        pendingOutcome = null;
        replayActive = false;
        replayClip = [];
        stage.setCameraMode(savedUserCamMode);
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

    replayRecorder.record(realDt, totalTime, activePlay.actors, ball);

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
      const prevDriverX = driver.pos.x;
      const prevDriverY = driver.pos.y;
      const prevHeroX = hero.pos.x;
      const prevHeroY = hero.pos.y;

      // Active lateral slide via A/D or Arrow keys in addition to drag!
      const defKbX =
        (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) -
        (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      if (defKbX !== 0) {
        defManualOffsetX = clamp(defManualOffsetX + defKbX * realDt * 4.4, -2.4, 2.4);
      }

      defenseProgress += dt * (0.48 * league.difficultyScale);
      driver.pos.x = lerp(driver.pos.x, driver.targetPos.x, clamp(dt * 1.9, 0, 1));
      driver.pos.y = lerp(driver.pos.y, driver.targetPos.y, clamp(dt * 1.9, 0, 1));
      const heroTargetX = clamp(driver.pos.x * 0.72 + defManualOffsetX, -6.2, 6.2);
      hero.pos.x = lerp(hero.pos.x, heroTargetX, clamp(dt * 4.6, 0, 1));
      hero.pos.y = lerp(hero.pos.y, Math.max(1.9, driver.pos.y - 0.65), clamp(dt * 2.8, 0, 1));
      hero.pose = 'defend';
      driver.pose = 'dribble';

      if (dt > 0.0004) {
        driver.vel = { x: (driver.pos.x - prevDriverX) / dt, y: (driver.pos.y - prevDriverY) / dt };
        hero.vel = { x: (hero.pos.x - prevHeroX) / dt, y: (hero.pos.y - prevHeroY) / dt };
      }
      ball.pos = { x: driver.pos.x + 0.3, y: driver.pos.y, z: 0.4 + Math.abs(Math.sin(totalTime * 9)) * 0.7 };
      if (defenseProgress >= 1.0 && !defenseTriggered) {
        handleDefenseAttempt('auto');
      }
      return;
    }

    if (dunkState) {
      const dunker = activePlay.actors.find((a) => a.id === dunkState!.actorId)!;
      const prevX = dunker.pos.x;
      const prevY = dunker.pos.y;
      dunkState.progress += realDt * 2.35;
      const p = clamp(dunkState.progress, 0, 1);
      dunker.pos.x = lerp(dunkState.startPos.x, HOOP_POS.x, p);
      dunker.pos.y = lerp(dunkState.startPos.y, HOOP_POS.y + 0.35, p);
      dunker.z = Math.sin(p * Math.PI * 0.85) * 1.42;
      dunker.pose = 'dunk';
      if (realDt > 0.0004) {
        dunker.vel = { x: (dunker.pos.x - prevX) / realDt, y: (dunker.pos.y - prevY) / realDt };
      }
      ball.pos = {
        x: lerp(dunker.pos.x, HOOP_POS.x, p),
        y: lerp(dunker.pos.y, HOOP_POS.y, p),
        z: 1.75 + dunker.z * 0.98,
      };
      if (p >= 1) {
        const wasOop = dunkState.isAlleyOop;
        const wasPutback = Boolean(dunkState.isPutback);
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
        audio.organFanfare();
        triggerHaptic([35, 25, 45]);
        stage.triggerJuice('dunk', { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z });
        if (activePlay.isClutch || isDerby) stage.triggerJuice('confetti');

        const heroScored = dunker.isHero;
        const heroAssisted = !dunker.isHero && lastPasserWasHero;
        // Authentic 2+1 And-One on contested poster dunk!
        const andOne = heroScored && !wasOop && lastShotContest < 1.9 && Math.random() < 0.4;
        if (andOne) setTimeout(() => audio.whistle(), 140);

        const pts = andOne ? 3 : 2;
        triggerCallout(
          wasPutback
            ? '¡PUTBACK DUNK · PALMEO!'
            : andOne
              ? '¡2+1 · MATE Y FALTA!'
              : wasOop
                ? '¡ALLEY-OOP BRUTAL!'
                : '¡MATE EN LA CARA!',
          wasPutback
            ? '+2 PTS + Rebote ofensivo · ¡Segunda oportunidad!'
            : andOne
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
          heroRebound: wasPutback,
          turnover: false,
          andOne,
          swish: false,
          dunk: true,
          threePointer: false,
          freeThrow: false,
          shotPoint: heroScored
            ? { x: HOOP_POS.x, y: HOOP_POS.y + 0.5, made: true, isThree: false, swish: false }
            : undefined,
          summary: wasPutback
            ? `¡PUTBACK DUNK! ${dunker.name} caza el rebote ofensivo en el aire y la hunde para 2 puntos.`
            : andOne
              ? `¡2+1 ESPECTACULAR! ${dunker.name} machaca con falta y suma el tiro libre adicional.`
              : wasOop
                ? `¡Alley-Oop espectacular culminado por ${dunker.name}!`
                : `¡Mate atronador de ${dunker.name} atacando el aro!`,
          ratingDelta: wasPutback ? 1.25 : andOne ? 1.2 : wasOop ? 1.1 : 0.95,
          bonusAchieved: false,
        };
        outcome.bonusAchieved = evaluateBonus(outcome);
        finishCurrentPlay(outcome);
      }
      return;
    }

    const holder = activePlay.actors.find((a) => a.id === ball.holderId) ?? null;
    if (screenHitCooldown > 0) screenHitCooldown = Math.max(0, screenHitCooldown - dt);
    if (squeakCooldown > 0) squeakCooldown = Math.max(0, squeakCooldown - realDt);
    if (catchAndShootTimer > 0 && !dragging) {
      catchAndShootTimer = Math.max(0, catchAndShootTimer - dt);
    }

    // Snapshot previous positions to compute authentic court velocities for Rocketbox running/stride animations
    const prevPositions = new Map<string, Vec2>();
    for (const actor of activePlay.actors) {
      prevPositions.set(actor.id, { x: actor.pos.x, y: actor.pos.y });
    }

    // Direct live keyboard dribbling (WASD / Arrow keys) for full court mobility!
    if (ball.mode === 'held' && holder && !dragging && activePlay.kind !== 'free_throw') {
      const kbX =
        (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) -
        (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      const kbY =
        (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0) -
        (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0);
      if (kbX !== 0 || kbY !== 0) {
        driveTarget = null;
        driveQueue = [];
        catchAndShootTimer = 0;
        const len = Math.hypot(kbX, kbY);
        const step = holder.speed * 1.28 * dt;
        holder.pos.x = clamp(holder.pos.x + (kbX / len) * step, -6.8, 6.8);
        holder.pos.y = clamp(holder.pos.y + (kbY / len) * step, 1.35, 13.0);
        if (kbX !== 0) holder.facing = kbX > 0 ? 1 : -1;
        holder.pose = 'dribble';
      }
    }

    // Agile Multi-Point Drawn Path Dribbling (Score! Hero + NBA dribble curves)
    if (driveTarget && holder) {
      const d = dist2D(holder.pos, driveTarget);
      if (d < 0.24) {
        driveTarget = driveQueue.shift() ?? null;
        holder.pose = 'dribble';
      } else {
        const step = Math.min(d, holder.speed * 1.48 * dt);
        holder.pos.x = clamp(holder.pos.x + ((driveTarget.x - holder.pos.x) / d) * step, -6.8, 6.8);
        holder.pos.y = clamp(holder.pos.y + ((driveTarget.y - holder.pos.y) / d) * step, 1.35, 13.0);
        holder.facing = driveTarget.x >= holder.pos.x ? 1 : -1;
        holder.pose = 'dribble';
      }
    }

    // Live Drive-and-Kick Off-Ball Spacing: when ball-handler penetrates the paint, weak-side shooter flares to corner 3!
    if (
      !driveSpacingTriggered &&
      holder &&
      activePlay.kind !== 'free_throw' &&
      holder.pos.y < 5.0 &&
      Math.abs(holder.pos.x) < 3.4
    ) {
      driveSpacingTriggered = true;
      const weakSideSign = holder.pos.x >= 0 ? -1 : 1;
      const shooterMate = activePlay.actors.find(
        (a) => a.team === 'offense' && !a.hasBall && !a.isScreener,
      );
      if (shooterMate) {
        shooterMate.targetPos = { x: weakSideSign * 6.45, y: 2.55 };
        shooterMate.cutDelay = 0;
      }
    }

    // Adaptive Double-Team AI: when hero is ON FIRE (2+ streak) or Hall of Fame clutch, 2nd defender traps!
    const shouldDoubleTeam =
      Boolean(holder?.isHero) &&
      activePlay.kind !== 'free_throw' &&
      (match.onFireStreak >= 2 || (gameSettings.difficultyMode === 'hall_of_fame' && activePlay.isClutch));
    const sortedDefsByHolder =
      shouldDoubleTeam && holder
        ? activePlay.actors
            .filter((a) => a.team === 'defense' && !(a.pose === 'screen' && a.poseTimer > 0))
            .sort((a, b) => dist2D(a.pos, holder.pos) - dist2D(b.pos, holder.pos))
        : [];
    const trapperId = sortedDefsByHolder.length >= 2 ? sortedDefsByHolder[1].id : null;
    if (trapperId && !doubleTeamNotified && playElapsed > 0.35) {
      doubleTeamNotified = true;
      triggerCallout('¡DOBLE MARCAJE 2x1!', 'Al estar ON FIRE te mandan ayuda · Dobla al libre', '#f59e0b');
    }

    // Paint Help-Defense Rotation: if holder attacks the rim, closest rim protector steps in to help!
    const paintHelperId =
      holder && holder.pos.y < 4.6 && Math.abs(holder.pos.x) < 3.2
        ? activePlay.actors
            .filter((a) => a.team === 'defense' && !(a.pose === 'screen' && a.poseTimer > 0))
            .sort((a, b) => dist2D(a.pos, { x: HOOP_POS.x, y: HOOP_POS.y + 1.4 }) - dist2D(b.pos, { x: HOOP_POS.x, y: HOOP_POS.y + 1.4 }))[0]
            ?.id ?? null
        : null;

    const activeScreeners = activePlay.actors.filter(
      (a) => a.team === 'offense' && a.isScreener && playElapsed < a.cutDelay + 0.4,
    );

    for (const actor of activePlay.actors) {
      if (actor.poseTimer > 0) actor.poseTimer = Math.max(0, actor.poseTimer - dt);

      if (actor.team === 'offense' && !actor.hasBall && activePlay.kind !== 'free_throw') {
        if (actor.isScreener && playElapsed < actor.cutDelay) {
          // Run to screen spot first, then plant solid physical screen!
          const ds = dist2D(actor.pos, actor.targetPos);
          if (ds > 0.25) {
            const step = Math.min(ds, actor.speed * 1.18 * dt);
            actor.pos.x += ((actor.targetPos.x - actor.pos.x) / ds) * step;
            actor.pos.y += ((actor.targetPos.y - actor.pos.y) / ds) * step;
            actor.facing = actor.targetPos.x >= actor.pos.x ? 1 : -1;
            actor.pose = 'run';
          } else {
            actor.pose = 'screen';
          }
        } else if (playElapsed >= actor.cutDelay) {
          if (actor.isScreener && actor.secondaryTarget) {
            actor.targetPos = { ...actor.secondaryTarget };
            actor.secondaryTarget = undefined;
          }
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
        // Respect ankle-breaker / physical screen stun so screened defenders pause cleanly
        if (actor.pose === 'screen' && actor.poseTimer > 0) {
          continue;
        }
        const isTrapping = trapperId === actor.id && holder;
        const isHelpingPaint = !isTrapping && paintHelperId === actor.id && holder;
        const target =
          isTrapping && holder
            ? { x: holder.pos.x + (actor.pos.x >= holder.pos.x ? 0.85 : -0.85), y: holder.pos.y - 0.55 }
            : isHelpingPaint && holder
              ? { x: lerp(holder.pos.x, HOOP_POS.x, 0.35), y: clamp(holder.pos.y - 0.75, 1.85, 4.2) }
              : holder && dist2D(actor.pos, holder.pos) < 3.4
                ? holder.pos
                : actor.targetPos;
        const guardPoint: Vec2 = {
          x: lerp(target.x, HOOP_POS.x, isTrapping ? 0.08 : isHelpingPaint ? 0.12 : 0.22),
          y: lerp(target.y, HOOP_POS.y, isTrapping ? 0.08 : isHelpingPaint ? 0.12 : 0.22),
        };
        const d = dist2D(actor.pos, guardPoint);
        if (d > 0.18) {
          const step = Math.min(d, actor.speed * 0.78 * diffMod.defenseSpeedScale * dt);
          actor.pos.x += ((guardPoint.x - actor.pos.x) / d) * step;
          actor.pos.y += ((guardPoint.y - actor.pos.y) / d) * step;
          actor.facing = target.x >= actor.pos.x ? 1 : -1;
        }
        // Physical Pick & Roll Screen Collision!
        if (screenHitCooldown <= 0 && holder && dist2D(actor.pos, holder.pos) < 3.2) {
          for (const scr of activeScreeners) {
            if (dist2D(actor.pos, scr.pos) < 1.05) {
              actor.pose = 'screen';
              actor.poseTimer = 0.95;
              const awayX = actor.pos.x >= scr.pos.x ? 1 : -1;
              actor.pos.x = clamp(actor.pos.x + awayX * 0.55, -COURT_HALF_WIDTH + 0.5, COURT_HALF_WIDTH - 0.5);
              screenHitCooldown = 1.6;
              audio.squeak(0.95);
              triggerHaptic(20);
              triggerCallout('¡BLOQUEO SÓLIDO!', `${scr.name} frena a tu defensor · Espacio abierto`, '#38bdf8');
              break;
            }
          }
        }
        if (actor.pose !== 'screen') {
          actor.pose = 'defend';
        }
      }
    }

    // Physical body-to-body collisions so players never ghost through screens or drives!
    if (activePlay.kind !== 'free_throw') {
      resolvePlayerCollisions(activePlay.actors);
    }

    // Update true court velocity on every actor so Rocketbox stride & lean react naturally + sneaker squeaks on cuts!
    if (dt > 0.0004) {
      for (const actor of activePlay.actors) {
        const prev = prevPositions.get(actor.id);
        if (prev) {
          const oldVx = actor.vel.x;
          const oldVy = actor.vel.y;
          const newVx = (actor.pos.x - prev.x) / dt;
          const newVy = (actor.pos.y - prev.y) / dt;
          actor.vel = { x: newVx, y: newVy };
          const accel = Math.hypot(newVx - oldVx, newVy - oldVy);
          if (accel > 4.2 && squeakCooldown <= 0 && !dragging) {
            audio.squeak(0.55);
            squeakCooldown = 0.55;
          }
        }
      }
    }

    updateActorJumps(dt);

    if (ball.mode === 'held' && holder) {
      const holderSpeed = Math.hypot(holder.vel.x, holder.vel.y);
      const isMovingDribble = holderSpeed > 0.65 && activePlay.kind !== 'free_throw';
      if (isMovingDribble) {
        dribbleBounceTimer += dt;
        if (dribbleBounceTimer >= 0.34) {
          dribbleBounceTimer = 0;
          audio.bounce(0.28);
        }
      } else {
        dribbleBounceTimer = 0;
      }
      const dribZ =
        activePlay.kind === 'free_throw'
          ? 1.15
          : isMovingDribble
            ? 0.16 + Math.abs(Math.sin(totalTime * 11.4)) * 0.74
            : 0.22 + Math.abs(Math.sin(totalTime * 6.5)) * 0.84;
      ball.pos = {
        x: holder.pos.x + holder.facing * 0.36,
        y: holder.pos.y + 0.08,
        z: dribZ,
      };
    } else {
      stepBallPhysics(ball, dt, {
        onSwish: () => {
          hitStopTimer = 0.05;
          audio.swish();
          audio.crowdCheer(lastShotWasThree ? 1.0 : 0.8);
          if (lastShotWasThree || activePlay.isClutch) audio.organFanfare();
          triggerHaptic([15, 30, 20]);
          stage.triggerJuice('green_swish', { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z });
          if (activePlay.isClutch || isDerby) stage.triggerJuice('confetti');
        },
        onScoreRim: () => {
          audio.rimClank(0.6);
          setTimeout(() => audio.swish(), 60);
          audio.crowdCheer(0.75);
          triggerHaptic(22);
          if (lastShotWasGreen) stage.triggerJuice('green_swish', { x: HOOP_POS.x, y: HOOP_POS.y, z: HOOP_POS.z });
        },
        onRimBounce: () => audio.rimClank(0.95),
        onBackboard: () => audio.backboard(),
        onFloorBounce: (spd) => audio.bounce(clamp(spd / 5, 0.25, 1)),
      });

      if ((ball.mode === 'pass' || ball.mode === 'bounce_pass' || ball.mode === 'lob') && ball.targetActorId) {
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
          catchAndShootTimer = 1.15;
          audio.bounce(0.5);
        }
      }

      if (ball.scored && !playResolved) {
        reboundWindowTimer = 0;
        putbackBtn.style.display = 'none';
        const shooter = activePlay.actors.find((a) => a.id === lastShooterId) ?? activePlay.actors[0];
        const basePts = lastShotWasFreeThrow ? 1 : lastShotWasThree ? 3 : 2;
        const heroScored = shooter.isHero;
        const heroAssisted = !shooter.isHero && lastPasserWasHero;
        // Authentic 2+1 / 3+1 And-One on contested jumpshot or right after a Pump Fake!
        const andOneChance = pumpFakeBonusActive ? 0.62 : 0.34;
        const andOne =
          heroScored && !lastShotWasFreeThrow && (lastShotContest < 1.75 || pumpFakeBonusActive) && Math.random() < andOneChance;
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
          ratingDelta:
            (lastShotWasThree ? 0.85 : 0.65) + (ball.swish ? 0.2 : 0) + (andOne ? 0.3 : 0) + (activePlay.isClutch ? 0.35 : 0),
          bonusAchieved: false,
        };
        outcome.bonusAchieved = evaluateBonus(outcome);
        finishCurrentPlay(outcome);
      } else if (ball.missed && !playResolved) {
        // Open Interactive Offensive Rebound / Putback Window when a rim miss bounces loose!
        const hero = activePlay.actors.find((a) => a.isHero);
        if (
          !reboundWindowDone &&
          reboundWindowTimer <= 0 &&
          !lastShotWasFreeThrow &&
          (ball.touchedRim || ball.touchedBackboard) &&
          hero &&
          dist2D(hero.pos, { x: HOOP_POS.x, y: HOOP_POS.y }) < 7.5
        ) {
          reboundWindowTimer = 0.95;
          putbackBtn.style.display = 'inline-flex';
          audio.crowdOoooh();
        }
        if (reboundWindowTimer > 0) {
          reboundWindowTimer -= realDt;
          if (reboundWindowTimer <= 0) {
            reboundWindowDone = true;
            putbackBtn.style.display = 'none';
          }
          return;
        }
        if (ball.flightElapsed > ball.flightDuration + 0.45) {
          putbackBtn.style.display = 'none';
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
    const worldHeadlines = updateLivingWorldAfterMatch(
      career,
      { points: b.points, threeMade: b.threeMade, assists: b.assists },
      oppTeam.starName,
      oppTeam.name,
      oppTeam.primaryColor,
    );
    const worldNewsHtml =
      worldHeadlines.length > 0
        ? `<div style="display:grid;gap:0.35rem;padding:0.65rem 0.85rem;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.45);border-radius:6px;font-size:0.84rem;color:var(--ink-primary);">
            ${worldHeadlines.map((h) => `<div>${h}</div>`).join('')}
          </div>`
        : '';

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
          ${worldNewsHtml}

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
    window.clearTimeout(introTimeoutId);
    cancelAnimationFrame(rafId);
    audio.stopArenaAmbience();
    commentary.dispose();
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    stage.dispose();
  };
}
