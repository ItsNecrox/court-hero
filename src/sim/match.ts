import type {
  BoxScore,
  LeagueConfig,
  MatchAttitude,
  MatchFixture,
  MatchStarGoal,
  PlayOutcome,
  PlayScenario,
  PlayerProfile,
  ShotChartPoint,
  Team,
  TeammateProfile,
} from '../types/game.ts';
import { buildMatchPlayPlan, createPlayScenario } from '../engine/plays.ts';
import { clamp } from '../engine/math.ts';

export interface PlayByPlayLine {
  quarter: number;
  clock: string;
  text: string;
  highlight?: 'good' | 'bad' | 'neutral';
}

export interface LiveMatchState {
  fixture: MatchFixture;
  homeTeam: Team;
  awayTeam: Team;
  playerTeamId: string;
  roster?: TeammateProfile[];
  league: LeagueConfig;
  attitude: MatchAttitude;
  homeScore: number;
  awayScore: number;
  currentPlayIndex: number;
  overtimeCount: number;
  plays: PlayScenario[];
  outcomes: PlayOutcome[];
  shots: ShotChartPoint[];
  dunksInMatch: number;
  swishesInMatch: number;
  clutchMade: boolean;
  log: PlayByPlayLine[];
  box: BoxScore;
  onFireStreak: number;
  rewindsLeft: number;
  starGoals: MatchStarGoal[];
  starsEarned: number;
  fouledOut: boolean;
  finished: boolean;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function createLiveMatch(params: {
  fixture: MatchFixture;
  homeTeam: Team;
  awayTeam: Team;
  playerTeamId: string;
  player: PlayerProfile;
  roster?: TeammateProfile[];
  league: LeagueConfig;
  attitude: MatchAttitude;
  seedOffset: number;
}): LiveMatchState {
  const { fixture, homeTeam, awayTeam, playerTeamId, player, roster, league, attitude, seedOffset } = params;
  const playerTeam = homeTeam.id === playerTeamId ? homeTeam : awayTeam;
  const oppTeam = homeTeam.id === playerTeamId ? awayTeam : homeTeam;

  const plays = buildMatchPlayPlan(player, playerTeam, oppTeam, league, seedOffset, roster);
  const attitudeMinDelta = attitude === 'all_out' ? 3 : attitude === 'conservative' ? -3 : 0;
  const baseMinutes = clamp(
    (player.role === 'Estrella'
      ? 34
      : player.role === 'Titular'
        ? 28
        : player.role === 'Sexto Hombre'
          ? 21
          : 15) + attitudeMinDelta,
    12,
    38,
  );

  const state: LiveMatchState = {
    fixture,
    homeTeam,
    awayTeam,
    playerTeamId,
    roster,
    league,
    attitude,
    homeScore: 0,
    awayScore: 0,
    currentPlayIndex: 0,
    overtimeCount: 0,
    plays,
    outcomes: [],
    shots: [],
    dunksInMatch: 0,
    swishesInMatch: 0,
    clutchMade: false,
    log: [
      {
        quarter: 1,
        clock: '10:00',
        text: `Salto inicial en ${homeTeam.arenaName}: ${homeTeam.name} vs ${awayTeam.name}.`,
        highlight: 'neutral',
      },
    ],
    box: {
      points: 0,
      assists: 0,
      rebounds: 0,
      steals: 0,
      blocks: 0,
      fgMade: 0,
      fgAttempted: 0,
      threeMade: 0,
      threeAttempted: 0,
      ftMade: 0,
      ftAttempted: 0,
      turnovers: 0,
      fouls: 0,
      minutes: baseMinutes,
      rating: 6.2,
    },
    onFireStreak: 0,
    rewindsLeft: 2,
    starGoals: [
      { star: 1, label: 'Gana el partido o alcanza nota 7.0', achieved: false },
      { star: 2, label: 'Completa al menos 3 jugadas con éxito', achieved: false },
      { star: 3, label: 'Logra un Swish, Mate/Alley-Oop o Tapón + nota ≥ 8.0', achieved: false },
    ],
    starsEarned: 0,
    fouledOut: false,
    finished: false,
  };

  simulateBetweenMoments(state, 0, player);
  return state;
}

export function evaluateStarGoals(match: LiveMatchState): void {
  const isHome = match.homeTeam.id === match.playerTeamId;
  const myScore = isHome ? match.homeScore : match.awayScore;
  const oppScore = isHome ? match.awayScore : match.homeScore;
  const winning = myScore > oppScore;
  const successes = match.outcomes.filter((o) => o.success).length;
  const hasHighlight = match.outcomes.some((o) => o.swish || o.dunk || o.heroBlock || o.heroSteal);

  match.starGoals[0].achieved = (match.finished ? winning : false) || match.box.rating >= 7.0;
  match.starGoals[1].achieved = successes >= 3;
  match.starGoals[2].achieved = hasHighlight && match.box.rating >= 8.0;
  match.starsEarned = match.starGoals.filter((g) => g.achieved).length;
}

export function simulateBetweenMoments(
  match: LiveMatchState,
  upcomingPlayIdx: number,
  player: PlayerProfile,
): void {
  const isHome = match.homeTeam.id === match.playerTeamId;
  const myTeam = isHome ? match.homeTeam : match.awayTeam;
  const oppTeam = isHome ? match.awayTeam : match.homeTeam;
  const tierPace = match.league.tier === 4 ? 17 : match.league.tier === 3 ? 14 : 12;

  const ratingEdge = (myTeam.rating + (player.ovr - myTeam.rating) * 0.28 - oppTeam.rating) * 0.12;
  const homeEdge = isHome ? 0.6 : -0.6;

  let myChunk = Math.max(6, Math.round(tierPace + ratingEdge + homeEdge + (Math.random() * 6 - 3)));
  let oppChunk = Math.max(6, Math.round(tierPace - ratingEdge * 0.5 + (Math.random() * 6 - 3)));

  if (upcomingPlayIdx === match.plays.length - 1) {
    const myCurrent = isHome ? match.homeScore : match.awayScore;
    const oppCurrent = isHome ? match.awayScore : match.homeScore;
    const diffAfter = myCurrent + myChunk - (oppCurrent + oppChunk);
    if (Math.abs(diffAfter) > 5 && Math.abs(diffAfter) < 13) {
      const pull = Math.sign(diffAfter) * (Math.abs(diffAfter) - 2);
      oppChunk += Math.round(pull * 0.65);
    }
  }

  if (isHome) {
    match.homeScore += myChunk;
    match.awayScore += oppChunk;
  } else {
    match.awayScore += myChunk;
    match.homeScore += oppChunk;
  }

  // Realistic off-screen personal foul accumulation
  const foulProb = match.attitude === 'all_out' ? 0.26 : match.attitude === 'conservative' ? 0.08 : 0.16;
  if (match.box.fouls < match.league.foulLimit - 1 && Math.random() < foulProb) {
    match.box.fouls += 1;
  }

  const minRatio = match.box.minutes / 34;
  const fatiguePenalty = player.energy < 35 ? 0.72 : 1.0;
  const attitudeBoost = match.attitude === 'all_out' ? 1.12 : match.attitude === 'conservative' ? 0.88 : 1.0;
  const skillFactor = (player.ovr / 82) * minRatio * fatiguePenalty * attitudeBoost;

  const offScreenShots = Math.random() < 0.72 * minRatio * attitudeBoost ? (Math.random() < 0.45 ? 2 : 1) : 0;
  for (let s = 0; s < offScreenShots; s++) {
    const is3 = Math.random() < (player.skills.threePoint > 68 ? 0.42 : 0.2);
    const hitChance = clamp(
      (is3 ? 0.31 + (player.skills.threePoint - 55) * 0.004 : 0.44 + (player.skills.finishing - 55) * 0.004) *
        fatiguePenalty,
      0.24,
      0.64,
    );
    match.box.fgAttempted += 1;
    if (is3) match.box.threeAttempted += 1;
    if (Math.random() < hitChance) {
      match.box.fgMade += 1;
      if (is3) match.box.threeMade += 1;
      match.box.points += is3 ? 3 : 2;
    }
  }

  const rebWeight = player.position === 'C' ? 1.7 : player.position === 'PF' ? 1.35 : player.position === 'SF' ? 0.9 : 0.55;
  const astWeight = player.position === 'PG' ? 1.5 : player.position === 'SG' ? 0.9 : 0.6;
  if (Math.random() < 0.58 * rebWeight * skillFactor) match.box.rebounds += 1;
  if (Math.random() < 0.35 * rebWeight * skillFactor) match.box.rebounds += 1;
  if (Math.random() < 0.42 * astWeight * skillFactor) match.box.assists += 1;

  const upcoming = match.plays[upcomingPlayIdx];
  if (upcoming) {
    match.log.unshift({
      quarter: upcoming.quarter,
      clock: formatClock(upcoming.gameClockSec),
      text: `${upcoming.title} — ${match.homeTeam.shortName} ${match.homeScore} - ${match.awayScore} ${match.awayTeam.shortName}`,
      highlight: 'neutral',
    });
  }
}

export function recordPlayOutcome(
  match: LiveMatchState,
  outcome: PlayOutcome,
  player: PlayerProfile,
): void {
  const play = match.plays[match.currentPlayIndex];
  if (!play) return;

  const isHome = match.homeTeam.id === match.playerTeamId;
  match.outcomes.push(outcome);
  if (outcome.shotPoint) match.shots.push(outcome.shotPoint);
  if (outcome.dunk) match.dunksInMatch += 1;
  if (outcome.swish) match.swishesInMatch += 1;
  if (play.isClutch && outcome.success) match.clutchMade = true;
  if (outcome.foulCommitted) match.box.fouls += 1;

  if (play.kind === 'defense_stop') {
    if (outcome.success) {
      if (outcome.heroBlock) match.box.blocks += 1;
      if (outcome.heroSteal) match.box.steals += 1;
      match.box.rebounds += outcome.heroRebound ? 1 : 0;
      match.onFireStreak += 1;
    } else {
      if (isHome) match.awayScore += 2;
      else match.homeScore += 2;
      match.onFireStreak = 0;
    }
  } else {
    if (outcome.pointsScored > 0) {
      if (isHome) match.homeScore += outcome.pointsScored;
      else match.awayScore += outcome.pointsScored;
    }
    if (outcome.heroRebound) {
      match.box.rebounds += 1;
    }
    if (outcome.heroScored) {
      match.box.points += outcome.pointsScored;
      if (outcome.freeThrow) {
        match.box.ftAttempted += 1;
        match.box.ftMade += 1;
      } else {
        match.box.fgAttempted += 1;
        match.box.fgMade += 1;
        if (outcome.threePointer) {
          match.box.threeAttempted += 1;
          match.box.threeMade += 1;
        }
        if (outcome.andOne) {
          match.box.ftAttempted += 1;
          match.box.ftMade += 1;
        }
      }
      match.onFireStreak += 1;
    } else if (outcome.heroAssisted) {
      match.box.assists += 1;
      match.onFireStreak += 1;
    } else {
      if (outcome.turnover) {
        match.box.turnovers += 1;
      } else if (outcome.freeThrow) {
        match.box.ftAttempted += 1;
      } else {
        match.box.fgAttempted += 1;
        if (outcome.threePointer) match.box.threeAttempted += 1;
      }
      match.onFireStreak = 0;
    }
  }

  match.box.rating = Number(clamp(match.box.rating + outcome.ratingDelta, 3.0, 10.0).toFixed(1));
  match.log.unshift({
    quarter: play.quarter,
    clock: formatClock(play.gameClockSec),
    text: outcome.summary,
    highlight: outcome.success ? 'good' : 'bad',
  });

  // Check real basketball Foul Out (5 fouls FIBA / 6 World Pro)!
  if (match.box.fouls >= match.league.foulLimit && match.currentPlayIndex < match.plays.length - 1) {
    match.fouledOut = true;
    match.log.unshift({
      quarter: play.quarter,
      clock: formatClock(play.gameClockSec),
      text: `¡ELIMINADO POR ${match.league.foulLimit} FALTAS PERSONALES! Ves el resto del partido desde el banquillo.`,
      highlight: 'bad',
    });
    // Simulate remaining match quickly
    while (match.currentPlayIndex < match.plays.length - 1) {
      match.currentPlayIndex += 1;
      simulateBetweenMoments(match, match.currentPlayIndex, player);
    }
  }

  match.currentPlayIndex += 1;

  if (match.currentPlayIndex >= match.plays.length) {
    if (match.homeScore === match.awayScore) {
      if (!match.fouledOut && match.overtimeCount < 3) {
        // Real playable Overtime sudden-death play!
        match.overtimeCount += 1;
        const playerTeam = isHome ? match.homeTeam : match.awayTeam;
        const oppTeam = isHome ? match.awayTeam : match.homeTeam;
        const otPlay = createPlayScenario({
          index: match.plays.length,
          kind: match.overtimeCount % 2 === 1 ? 'clutch_buzzer' : 'defense_stop',
          quarter: 4 + match.overtimeCount,
          gameClockSec: 6,
          player,
          team: playerTeam,
          opponent: oppTeam,
          league: match.league,
          seed: 700 + match.overtimeCount * 43,
          roster: match.roster,
        });
        otPlay.quarter = 4 + match.overtimeCount;
        otPlay.title = `PRÓRROGA OT${match.overtimeCount} · ¡MUERTE SÚBITA!`;
        otPlay.subtitle = `Empate ${match.homeScore}-${match.awayScore} · Todo se decide en esta posesión`;
        otPlay.isClutch = true;
        match.plays.push(otPlay);
        match.log.unshift({
          quarter: 4 + match.overtimeCount,
          clock: `OT${match.overtimeCount}`,
          text: `¡PRÓRROGA OT${match.overtimeCount}! Empate ${match.homeScore}-${match.awayScore}. Posesión decisiva en juego.`,
          highlight: 'neutral',
        });
        evaluateStarGoals(match);
        return;
      }
      const heroHot = match.box.rating >= 7.2 && !match.fouledOut;
      const myOt = 6 + (heroHot ? 3 : 0);
      const oppOt = 6 + (heroHot ? 0 : 2);
      if (isHome) {
        match.homeScore += myOt;
        match.awayScore += oppOt;
      } else {
        match.awayScore += myOt;
        match.homeScore += oppOt;
      }
      match.log.unshift({
        quarter: 4 + Math.max(1, match.overtimeCount),
        clock: 'PRÓR.',
        text: `Prórroga vibrante: final ${match.homeTeam.shortName} ${match.homeScore} - ${match.awayScore} ${match.awayTeam.shortName}.`,
        highlight: heroHot ? 'good' : 'bad',
      });
    }
    match.finished = true;
    evaluateStarGoals(match);
  } else {
    evaluateStarGoals(match);
    simulateBetweenMoments(match, match.currentPlayIndex, player);
  }
}
