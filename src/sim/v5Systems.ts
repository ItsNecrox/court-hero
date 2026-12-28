import type {
  ArenaStyle,
  CareerState,
  ContinentalCampaignState,
  DraftNightOffer,
  DraftNightState,
  FamilyStage,
  FibaTournamentMatch,
  FibaTournamentState,
  HousingTier,
  PostRetirementState,
  RehabPlan,
  SpecialEventInvite,
} from '../types/game.ts';
import {
  COUNTRIES,
  WORLD_LEAGUES,
  getActiveLeague,
  getCountryById,
  getLeagueById,
  getLeagueFlagAndRegion,
  getLeagueWithCustomTeam,
  getTeamInCareer,
} from '../data/leagues.ts';
import { FAMILY_STAGE_META, HOUSING_DEFS, isHistoricRivalry } from '../data/v5Data.ts';
import { clamp } from '../engine/math.ts';
import {
  buildLeagueRivalStars,
  buildTeamRoster,
  generateRoundRobinSchedule,
  pushFeedPost,
  sortStandings,
} from './career.ts';

/** Determines the visual 2.5D arena architecture based on league tier, youth stage, and competition. */
export function resolveArenaStyle(
  career: CareerState,
  isNational = false,
  isContinental = false,
): ArenaStyle {
  if (career.careerStage === 'youth') return 'neighborhood';
  if (isNational || isContinental) return 'european';
  if (career.leagueId === 'nba_pro') return 'nba';
  const league = getActiveLeague(career);
  if (league.tier <= 1) return 'neighborhood';
  return 'european';
}

/** Detects whether a matchup is a high-stakes Derby / Classic (same city, historic rivalry, or top-2 clash). */
export function isDerbyMatchup(career: CareerState, homeTeamId: string, awayTeamId: string): boolean {
  if (isHistoricRivalry(homeTeamId, awayTeamId)) return true;
  const home = getTeamInCareer(career, homeTeamId).team;
  const away = getTeamInCareer(career, awayTeamId).team;
  if (home.city.toLowerCase() === away.city.toLowerCase()) return true;
  const sorted = sortStandings(career.standings);
  if (sorted.length >= 2 && career.currentRound >= 4) {
    const top2 = new Set([sorted[0].teamId, sorted[1].teamId]);
    if (top2.has(homeTeamId) && top2.has(awayTeamId)) return true;
  }
  return false;
}

/* ====== 1. YOUTH STAGE & DRAFT NIGHT / COMBINE ====== */

export function generateDraftNightState(career: CareerState): DraftNightState {
  const avgRat =
    career.seasonStats.gamesPlayed > 0
      ? career.seasonStats.ratingSum / career.seasonStats.gamesPlayed
      : 7.0;
  const combineScore = clamp(
    Math.round(career.player.ovr * 0.72 + avgRat * 3.1 + career.trophies.length * 3),
    55,
    99,
  );
  const projectedPick = clamp(Math.round(32 - (combineScore - 58) * 0.78), 1, 30);

  const country = getCountryById(career.countryId);
  const topDomestic = getLeagueById(country.topLeagueId);
  const nbaLeague = getLeagueById('nba_pro');
  const gLeague = getLeagueById('us_gleague');
  const euroLeague = getLeagueById('euroleague');

  const offers: DraftNightOffer[] = [];

  // Path A: NBA Draft or G-League Showcase
  if (projectedPick <= 14 || career.player.ovr >= 74) {
    const nbaTeam = nbaLeague.teams[(projectedPick + career.player.number) % nbaLeague.teams.length];
    offers.push({
      id: 'draft_nba',
      kind: 'nba_draft',
      pickNumber: projectedPick,
      teamId: nbaTeam.id,
      leagueId: nbaLeague.id,
      headline: `Pick #${projectedPick} del Draft NBA · ${nbaTeam.name}`,
      salaryPerGame: Math.round(nbaLeague.baseSalary * (projectedPick <= 5 ? 1.1 : 0.85)),
      signingBonus: Math.round(nbaLeague.baseSalary * 3.5),
      role: projectedPick <= 5 ? 'Titular' : 'Sexto Hombre',
    });
  } else {
    const glTeam = gLeague.teams[(projectedPick + career.player.number) % gLeague.teams.length];
    offers.push({
      id: 'draft_gleague',
      kind: 'nba_draft',
      pickNumber: projectedPick,
      teamId: glTeam.id,
      leagueId: gLeague.id,
      headline: `Pick #${projectedPick} · Contrato Two-Way (${glTeam.name})`,
      salaryPerGame: Math.round(gLeague.baseSalary * 1.1),
      signingBonus: Math.round(gLeague.baseSalary * 3.0),
      role: 'Titular',
    });
  }

  // Path B: Professional leap in home country's top league
  const domTeam = topDomestic.teams[(career.player.ovr + 1) % topDomestic.teams.length];
  offers.push({
    id: 'draft_domestic',
    kind: 'domestic_pro',
    teamId: domTeam.id,
    leagueId: topDomestic.id,
    headline: `${country.flag} Contrato Profesional en ${topDomestic.shortName} · ${domTeam.name}`,
    salaryPerGame: Math.round(topDomestic.baseSalary * 1.05),
    signingBonus: Math.round(topDomestic.baseSalary * 3.0),
    role: 'Titular',
  });

  // Path C: European Giant (EuroLeague or ACB)
  const euroTargetLeague = career.player.ovr >= 72 ? euroLeague : getLeagueById('es_acb');
  const euroTeam = euroTargetLeague.teams[(career.player.number + 2) % euroTargetLeague.teams.length];
  offers.push({
    id: 'draft_euro',
    kind: 'euro_pro',
    teamId: euroTeam.id,
    leagueId: euroTargetLeague.id,
    headline: `🇪🇺 Proyecto Europeo · ${euroTeam.name} (${euroTargetLeague.shortName})`,
    salaryPerGame: Math.round(euroTargetLeague.baseSalary * 0.95),
    signingBonus: Math.round(euroTargetLeague.baseSalary * 2.8),
    role: 'Sexto Hombre',
  });

  return {
    combineScore,
    projectedPick,
    headline:
      projectedPick <= 5
        ? `¡LOTERÍA TOP-5! Combine ${combineScore}/99 — Toda la prensa mundial habla de ${career.player.name}.`
        : projectedPick <= 14
          ? `Primera Ronda de Lotería (Pick #${projectedPick}) · Combine ${combineScore}/99.`
          : `Prospecto Internacional (Pick #${projectedPick}) · Combine ${combineScore}/99.`,
    offers,
  };
}

export function acceptDraftOffer(career: CareerState, offerId: string): { ok: boolean; message: string } {
  const draft = career.pendingDraft;
  if (!draft) return { ok: false, message: 'No hay ceremonia de Draft activa.' };
  const offer = draft.offers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, message: 'Elección de Draft no encontrada.' };

  const newLeague = getLeagueWithCustomTeam(offer.leagueId, career.customTeam, career.hometownLeagueId);
  career.careerStage = 'pro';
  career.pendingDraft = null;
  career.pendingOffers = [];
  career.season += 1;
  career.player.age = Math.max(18, career.player.age + 1);
  career.leagueId = newLeague.id;
  career.teamId = offer.teamId;
  career.player.salaryPerGame = offer.salaryPerGame;
  career.player.winBonus = Math.round(newLeague.baseSalary * 0.5);
  career.player.pointBonus = Math.round(8 + newLeague.tier * 6);
  career.player.money += offer.signingBonus;
  career.player.role = offer.role;
  career.player.energy = 100;
  career.player.morale = 92;
  career.player.followers += offer.kind === 'nba_draft' ? 28000 : 12000;
  career.currentRound = 1;
  career.inPlayoffs = false;
  career.playoffMatches = [];
  career.allStarDoneThisSeason = false;
  career.cupDoneThisSeason = false;
  career.trainedThisRound = false;
  career.socialUsedThisRound = false;
  career.shotChart = [];

  career.roster = buildTeamRoster(offer.teamId, career.player.position, career.player.number, career.customTeam, career.hometownLeagueId);
  career.rivalStars = buildLeagueRivalStars(newLeague.id, offer.teamId, career.customTeam, career.hometownLeagueId);
  career.standings = newLeague.teams.map((t) => ({
    teamId: t.id,
    wins: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
  }));
  career.schedule = generateRoundRobinSchedule(
    newLeague.teams.map((t) => t.id),
    newLeague.gamesPerSeason,
  );
  career.continentalCampaign = createContinentalCampaign(career);

  const pickedTeam = getTeamInCareer(career, offer.teamId).team;
  if (offer.pickNumber) {
    career.trophies.push({
      season: career.season,
      leagueName: 'Noche del Draft',
      title: `Elegido Pick #${offer.pickNumber} (${pickedTeam.shortName})`,
      teamName: pickedTeam.name,
    });
  }

  pushFeedPost(career, {
    author: 'Draft Night Live',
    handle: '@DraftCentral',
    role: 'press',
    text: `🎤 ¡OFICIAL EN LA NOCHE DEL DRAFT! ${career.player.name} da el salto profesional y ficha por ${pickedTeam.name} (${offer.headline})!`,
    likes: 8500 + Math.round(career.player.followers * 0.15),
    roundLabel: `Draft · T${career.season}`,
  });

  return { ok: true, message: `¡Bienvenido al profesionalismo! Has firmado con ${pickedTeam.name}.` };
}

/* ====== 2. FULL FIBA INTERNATIONAL TOURNAMENT BRACKETS ====== */

export function createFibaTournament(career: CareerState): FibaTournamentState {
  const myCountry = getCountryById(career.countryId);
  const cycle = career.season % 6;
  const kind: FibaTournamentState['kind'] =
    cycle === 0 ? 'olympics' : cycle === 4 ? 'world_cup' : 'continental';
  const continentalTitle =
    myCountry.region === 'Europa'
      ? 'EuroBasket FIBA'
      : myCountry.region === 'América'
        ? 'FIBA AmeriCup'
        : 'FIBA Asia-Oceanía Cup';
  const name =
    kind === 'olympics'
      ? `Juegos Olímpicos · Baloncesto`
      : kind === 'world_cup'
        ? `Copa del Mundo FIBA`
        : continentalTitle;

  const others = COUNTRIES.filter((c) => c.id !== myCountry.id);
  const pool = [...others].sort((a, b) => b.nationalRating - a.nationalRating).slice(0, 7);
  // Seed deterministic bracket order
  const qfOpp = pool[(career.season + career.nationalCaps) % pool.length];
  const rem = pool.filter((c) => c.id !== qfOpp.id);

  const matches: FibaTournamentMatch[] = [
    { stage: 'quarterfinal', homeCountryId: myCountry.id, awayCountryId: qfOpp.id, played: false },
    { stage: 'quarterfinal', homeCountryId: rem[0].id, awayCountryId: rem[1].id, played: false },
    { stage: 'quarterfinal', homeCountryId: rem[2].id, awayCountryId: rem[3].id, played: false },
    { stage: 'quarterfinal', homeCountryId: rem[4].id, awayCountryId: rem[5].id, played: false },
  ];

  // Simulate the other 3 QFs right away so the bracket looks alive!
  for (let i = 1; i < 4; i++) {
    const m = matches[i];
    const hc = getCountryById(m.homeCountryId);
    const ac = getCountryById(m.awayCountryId);
    let hs = Math.round(78 + (hc.nationalRating - ac.nationalRating) * 0.5 + (Math.random() * 14 - 7));
    let as = Math.round(78 + (ac.nationalRating - hc.nationalRating) * 0.5 + (Math.random() * 14 - 7));
    if (hs === as) hs += 2;
    m.homeScore = hs;
    m.awayScore = as;
    m.played = true;
  }

  return {
    kind,
    name,
    season: career.season,
    stage: 'quarterfinal',
    matches,
    medal: null,
    opponentCountryId: qfOpp.id,
  };
}

export function buildFibaTournamentInvite(career: CareerState): SpecialEventInvite | null {
  const t = career.activeFibaTournament;
  if (!t || t.stage === 'completed') return null;
  const myCountry = getCountryById(career.countryId);
  const opp = getCountryById(t.opponentCountryId);
  const stageLabel =
    t.stage === 'quarterfinal'
      ? 'Cuartos de Final'
      : t.stage === 'semifinal'
        ? 'Semifinal'
        : 'GRAN FINAL POR EL ORO';
  return {
    kind: 'fiba_tournament_match',
    title: `${myCountry.flag} ${t.name} · ${stageLabel}`,
    subtitle: `${myCountry.flag} ${myCountry.name} vs ${opp.flag} ${opp.name} — Eliminatoria directa`,
    opponentName: opp.name,
    opponentId: opp.id,
    rewardCash: getActiveLeague(career).baseSalary * (t.stage === 'final' ? 6 : 3),
    trophyTitle: `Medalla de Oro · ${t.name}`,
  };
}

export function advanceFibaTournament(
  career: CareerState,
  won: boolean,
  myScore: number,
  oppScore: number,
): { message: string } {
  const t = career.activeFibaTournament;
  if (!t) return { message: '' };
  const myCountry = getCountryById(career.countryId);
  const oppCountry = getCountryById(t.opponentCountryId);

  career.nationalCaps += 1;
  career.player.followers += won ? 7500 : 2500;

  // Record player's current match result
  const curMatch = t.matches.find(
    (m) => m.stage === t.stage && !m.played && (m.homeCountryId === myCountry.id || m.awayCountryId === myCountry.id),
  );
  if (curMatch) {
    curMatch.homeScore = myScore;
    curMatch.awayScore = oppScore;
    curMatch.played = true;
  }

  if (t.stage === 'quarterfinal') {
    if (!won) {
      t.stage = 'completed';
      t.medal = null;
      return {
        message: `${myCountry.flag} Eliminados en Cuartos de ${t.name} ante ${oppCountry.flag} ${oppCountry.name} (${myScore}-${oppScore}).`,
      };
    }
    const qfs = t.matches.filter((m) => m.stage === 'quarterfinal');
    const winners = qfs.slice(1).map((m) => ((m.homeScore ?? 0) >= (m.awayScore ?? 0) ? m.homeCountryId : m.awayCountryId));
    const semiOppId = winners[0];
    const otherSemi: FibaTournamentMatch = {
      stage: 'semifinal',
      homeCountryId: winners[1],
      awayCountryId: winners[2],
      played: true,
      homeScore: 84,
      awayScore: 79,
    };
    const hc = getCountryById(otherSemi.homeCountryId);
    const ac = getCountryById(otherSemi.awayCountryId);
    let ohs = Math.round(80 + (hc.nationalRating - ac.nationalRating) * 0.45 + (Math.random() * 10 - 5));
    let oas = Math.round(80 + (ac.nationalRating - hc.nationalRating) * 0.45 + (Math.random() * 10 - 5));
    if (ohs === oas) ohs += 2;
    otherSemi.homeScore = ohs;
    otherSemi.awayScore = oas;

    t.matches.push(
      { stage: 'semifinal', homeCountryId: myCountry.id, awayCountryId: semiOppId, played: false },
      otherSemi,
    );
    t.stage = 'semifinal';
    t.opponentCountryId = semiOppId;
    career.pendingSpecialEvent = buildFibaTournamentInvite(career);
    return {
      message: `${myCountry.flag} ¡A SEMIFINALES de ${t.name}! Próximo rival: ${getCountryById(semiOppId).flag} ${getCountryById(semiOppId).name}.`,
    };
  }

  if (t.stage === 'semifinal') {
    if (!won) {
      t.stage = 'completed';
      t.medal = 'Bronce';
      career.trophies.push({
        season: career.season,
        leagueName: t.name,
        title: `🥉 Medalla de Bronce · ${t.name}`,
        teamName: `${myCountry.flag} Selección de ${myCountry.name}`,
      });
      return {
        message: `🥉 ¡Medalla de Bronce en ${t.name} con ${myCountry.flag} ${myCountry.name}!`,
      };
    }
    const otherSemi = t.matches.find(
      (m) => m.stage === 'semifinal' && m.homeCountryId !== myCountry.id && m.awayCountryId !== myCountry.id,
    );
    const finalOppId =
      otherSemi && (otherSemi.homeScore ?? 0) >= (otherSemi.awayScore ?? 0)
        ? otherSemi.homeCountryId
        : otherSemi?.awayCountryId ?? COUNTRIES.find((c) => c.id !== myCountry.id)!.id;
    t.matches.push({ stage: 'final', homeCountryId: myCountry.id, awayCountryId: finalOppId, played: false });
    t.stage = 'final';
    t.opponentCountryId = finalOppId;
    career.pendingSpecialEvent = buildFibaTournamentInvite(career);
    return {
      message: `🔥 ¡A LA GRAN FINAL DE ${t.name.toUpperCase()}! Rival por el Oro: ${getCountryById(finalOppId).flag} ${getCountryById(finalOppId).name}.`,
    };
  }

  // Final match completed!
  t.stage = 'completed';
  if (won) {
    t.medal = 'Oro';
    const reward = getActiveLeague(career).baseSalary * 6;
    career.player.money += reward;
    career.player.relationships.fans = clamp(career.player.relationships.fans + 18, 5, 100);
    career.trophies.push({
      season: career.season,
      leagueName: t.name,
      title: `🥇 Campeón y Oro · ${t.name}`,
      teamName: `${myCountry.flag} Selección de ${myCountry.name}`,
    });
    pushFeedPost(career, {
      author: `${t.name} Oficial`,
      handle: '@FIBA_World',
      role: 'national',
      text: `🥇 ¡CAMPEONES! ${myCountry.flag} ${myCountry.name} conquista el ORO en ${t.name} venciendo ${myScore}-${oppScore} a ${oppCountry.flag} ${oppCountry.name} con #${career.player.number} ${career.player.name} en modo leyenda!`,
      likes: 18500 + Math.round(career.player.followers * 0.25),
      roundLabel: t.name,
    });
    return { message: `🥇 ¡MEDALLA DE ORO EN ${t.name.toUpperCase()}! +$${reward.toLocaleString('es-ES')} y legado eterno.` };
  }

  t.medal = 'Plata';
  career.trophies.push({
    season: career.season,
    leagueName: t.name,
    title: `🥈 Medalla de Plata · ${t.name}`,
    teamName: `${myCountry.flag} Selección de ${myCountry.name}`,
  });
  return { message: `🥈 ¡Subcampeón y Medalla de Plata en ${t.name} (${myScore}-${oppScore})!` };
}

/* ====== 3. DOUBLE COMPETITION · MIDWEEK EUROLEAGUE / CONTINENTAL & FINAL FOUR ====== */

export function createContinentalCampaign(career: CareerState): ContinentalCampaignState | null {
  if (career.careerStage !== 'pro') return null;
  const league = getActiveLeague(career);
  // Active for domestic top leagues (tier 2-3), not when already inside NBA or pure EuroLeague
  if (league.id === 'nba_pro' || league.id === 'euroleague' || league.tier < 2) return null;

  const country = getCountryById(career.countryId);
  const euroTeams = WORLD_LEAGUES.euroleague.teams.filter((t) => t.id !== career.teamId);
  const opp = euroTeams[(career.season + career.player.number) % euroTeams.length];
  const compName =
    country.region === 'Europa'
      ? 'EuroLeague · Doble Jornada'
      : country.region === 'América'
        ? 'BCL Américas · Copa Continental'
        : 'Champions League Asia-Pacífico';

  return {
    name: compName,
    stage: 'group',
    wins: 0,
    losses: 0,
    nextOpponentId: opp.id,
    nextOpponentName: opp.name,
    nextMatchDueRound: 3,
  };
}

export function buildContinentalInvite(career: CareerState): SpecialEventInvite | null {
  const c = career.continentalCampaign;
  if (!c || c.stage === 'eliminated' || c.stage === 'champion') return null;
  const stageLabel =
    c.stage === 'group'
      ? `Jornada Europea (${c.wins}V-${c.losses}D)`
      : c.stage === 'final_four_semi'
        ? 'FINAL FOUR · Semifinal'
        : 'FINAL FOUR · Gran Final';
  return {
    kind: 'continental_midweek',
    title: `🇪🇺 ${c.name} · ${stageLabel}`,
    subtitle: `Doble competición entre semana frente a ${c.nextOpponentName} (Fatiga de viaje -4% energía)`,
    opponentName: c.nextOpponentName,
    opponentId: c.nextOpponentId,
    rewardCash: getActiveLeague(career).baseSalary * (c.stage === 'final_four_final' ? 6 : 3),
    trophyTitle: `Campeón Final Four · ${c.name}`,
  };
}

export function advanceContinentalCampaign(
  career: CareerState,
  won: boolean,
  scoreSummary: string,
): { message: string } {
  const c = career.continentalCampaign;
  if (!c) return { message: '' };
  const myTeam = getTeamInCareer(career, career.teamId).team;
  const euroTeams = WORLD_LEAGUES.euroleague.teams.filter((t) => t.id !== c.nextOpponentId);
  const nextOpp = euroTeams[(c.wins + c.losses + career.season) % euroTeams.length];

  // Realistic midweek travel fatigue
  career.player.energy = clamp(career.player.energy - 4, 8, 100);

  if (c.stage === 'group') {
    if (won) c.wins += 1;
    else c.losses += 1;

    if (c.wins >= 2) {
      c.stage = 'final_four_semi';
      c.nextOpponentId = nextOpp.id;
      c.nextOpponentName = nextOpp.name;
      c.nextMatchDueRound = career.currentRound + 2;
      return { message: `🔥 ¡Clasificados a la FINAL FOUR de ${c.name}! (${scoreSummary}).` };
    }
    if (c.losses >= 2) {
      c.stage = 'eliminated';
      return { message: `Eliminados en fase continental de ${c.name} (${c.wins}V-${c.losses}D). Toca centrarse en la liga.` };
    }
    c.nextOpponentId = nextOpp.id;
    c.nextOpponentName = nextOpp.name;
    c.nextMatchDueRound = career.currentRound + 3;
    return {
      message: won
        ? `🇪🇺 Victoria continental ante ${c.nextOpponentName ? 'rival europeo' : ''} (${scoreSummary}). Balance ${c.wins}V-${c.losses}D.`
        : `Derrota continental entre semana (${scoreSummary}). Balance ${c.wins}V-${c.losses}D.`,
    };
  }

  if (c.stage === 'final_four_semi') {
    if (won) {
      c.stage = 'final_four_final';
      c.nextOpponentId = nextOpp.id;
      c.nextOpponentName = nextOpp.name;
      c.nextMatchDueRound = career.currentRound + 1;
      return { message: `🏆 ¡A LA FINAL DE LA FINAL FOUR! Rival por el título: ${nextOpp.name}.` };
    }
    c.stage = 'eliminated';
    return { message: `Caísteis en Semifinal de la Final Four (${scoreSummary}). Gran campaña europea.` };
  }

  // Final Four Final
  if (won) {
    c.stage = 'champion';
    const reward = getActiveLeague(career).baseSalary * 6;
    career.player.money += reward;
    career.player.followers += 9500;
    career.trophies.push({
      season: career.season,
      leagueName: c.name,
      title: `🏆 Campeón Final Four · ${c.name}`,
      teamName: myTeam.name,
    });
    pushFeedPost(career, {
      author: 'EuroHoops Live',
      handle: '@EuroHoopsFinal4',
      role: 'press',
      text: `🏆 ¡${myTeam.name} CONQUISTA LA FINAL FOUR DE ${c.name.toUpperCase()}! #${career.player.number} ${career.player.name} brilla en Europa (${scoreSummary}).`,
      likes: 11200 + Math.round(career.player.followers * 0.2),
      roundLabel: `Final Four T${career.season}`,
    });
    return { message: `🏆 ¡CAMPEÓN DE LA FINAL FOUR! +$${reward.toLocaleString('es-ES')} y trofeo continental.` };
  }
  c.stage = 'eliminated';
  return { message: `Subcampeón de la Final Four (${scoreSummary}). ¡El próximo año cae!` };
}

/* ====== 4. LIVE AI TRANSFER MARKET, REHAB & PRESS CONFERENCES ====== */

export function simulateAiMarketMoves(career: CareerState): string | null {
  if (career.rivalStars.length < 2) return null;
  const league = getActiveLeague(career);
  const aiTeams = league.teams.filter((t) => t.id !== career.teamId);
  if (aiTeams.length < 2) return null;

  const star = career.rivalStars[(career.currentRound * 3 + career.season) % career.rivalStars.length];
  const dest = aiTeams.find((t) => t.id !== star.teamId);
  if (!dest) return null;

  const oldTeam = getTeamInCareer(career, star.teamId).team;
  star.teamId = dest.id;
  const headline = `TRASPASO IA EN ${league.shortName.toUpperCase()}: ${star.name} (${star.position}, OVR ${star.ovr}) deja ${oldTeam.name} y ficha por ${dest.name} para reforzar la pelea por el título.`;
  pushFeedPost(career, {
    author: 'Mercado Vivo IA',
    handle: '@TransferRadar',
    role: 'press',
    text: `🔄 ${headline}`,
    likes: 720 + league.tier * 350,
    roundLabel: `T${career.season} · J${career.currentRound}`,
  });
  return headline;
}

export function applyRehabPlan(career: CareerState, plan: RehabPlan): { ok: boolean; message: string } {
  if (career.player.injuryGamesLeft <= 0) {
    return { ok: false, message: 'No tienes ninguna lesión activa.' };
  }
  if (career.rehabDoneThisRound) {
    return { ok: false, message: 'Ya aplicaste un tratamiento médico en esta jornada.' };
  }
  const league = getActiveLeague(career);

  if (plan === 'rest') {
    career.player.energy = clamp(career.player.energy + 28, 0, 100);
    career.rehabDoneThisRound = true;
    return { ok: true, message: 'Reposo absoluto: +28% Energía. Simula la jornada desde la grada para sanar sin riesgo.' };
  }
  if (plan === 'intensive') {
    const cost = Math.max(200, league.baseSalary);
    if (career.player.money < cost) {
      return { ok: false, message: `La cámara hiperbárica + fisio cuesta $${cost.toLocaleString('es-ES')}.` };
    }
    career.player.money -= cost;
    career.player.injuryGamesLeft = Math.max(0, career.player.injuryGamesLeft - 1);
    if (career.player.injuryGamesLeft === 0) {
      career.player.injuryName = null;
      career.injurySeverity = 'none';
    }
    career.player.energy = clamp(career.player.energy + 18, 0, 100);
    career.rehabDoneThisRound = true;
    return {
      ok: true,
      message:
        career.player.injuryGamesLeft === 0
          ? '¡Rehabilitación intensiva completada! Ya tienes el alta médica para jugar hoy.'
          : `Rehabilitación intensiva: baja reducida a ${career.player.injuryGamesLeft} partido(s).`,
    };
  }

  // Infiltration: play immediately right now, at the cost of energy & coach/physio warning
  career.player.injuryGamesLeft = 0;
  career.player.injuryName = null;
  career.injurySeverity = 'none';
  career.player.energy = clamp(career.player.energy - 14, 15, 100);
  career.player.relationships.coach = clamp(career.player.relationships.coach + 4, 5, 100);
  career.rehabDoneThisRound = true;
  return {
    ok: true,
    message: '💉 Infiltración aplicada: juegas hoy infiltrado (-14% Energía). El míster valora tu sacrificio, ¡cuida las recaídas!',
  };
}

export function applyPressConferenceChoice(career: CareerState, choiceId: string): { ok: boolean; message: string } {
  const prompt = career.pendingPressConference;
  if (!prompt) return { ok: false, message: '' };
  const chosen = prompt.choices.find((c) => c.id === choiceId);
  if (!chosen) return { ok: false, message: '' };

  const eff = chosen.effects;
  const p = career.player;
  if (eff.coach) p.relationships.coach = clamp(p.relationships.coach + eff.coach, 5, 100);
  if (eff.teammates) p.relationships.teammates = clamp(p.relationships.teammates + eff.teammates, 5, 100);
  if (eff.fans) p.relationships.fans = clamp(p.relationships.fans + eff.fans, 5, 100);
  if (eff.agent) p.relationships.agent = clamp(p.relationships.agent + eff.agent, 5, 100);
  if (eff.morale) p.morale = clamp(p.morale + eff.morale, 10, 100);
  if (eff.followers) p.followers += eff.followers;

  pushFeedPost(career, {
    author: prompt.reporter,
    handle: '@ZonaMixtaTV',
    role: 'press',
    text: `🎙️ ${chosen.headline}`,
    likes: 620 + Math.round(p.followers * 0.06),
    roundLabel: `Rueda de Prensa · T${career.season}`,
  });

  career.pendingPressConference = null;
  return { ok: true, message: `Titular publicado: ${chosen.headline}` };
}

/* ====== 5. LIFE, HOUSING, FAMILY, JERSEY RETIREMENT & POST-RETIREMENT ====== */

export function upgradeHousing(career: CareerState, targetTier: HousingTier): { ok: boolean; message: string } {
  const def = HOUSING_DEFS.find((h) => h.tier === targetTier);
  if (!def) return { ok: false, message: 'Vivienda no encontrada.' };
  const myTeam = getTeamInCareer(career, career.teamId).team;
  if (career.home.tier === targetTier && career.home.city === myTeam.city) {
    return { ok: false, message: `Ya vives en un ${def.name} en ${myTeam.city}.` };
  }
  const tradeInCredit = Math.round(career.home.currentValue * 0.85);
  const netCost = Math.max(0, def.cost - tradeInCredit);
  if (career.player.money < netCost) {
    return { ok: false, message: `Necesitas $${netCost.toLocaleString('es-ES')} netos (ya descontando tu vivienda actual).` };
  }

  career.player.money -= netCost;
  career.home = {
    tier: targetTier,
    city: myTeam.city,
    countryId: career.countryId,
    purchasePrice: def.cost,
    currentValue: def.cost,
  };
  career.player.morale = clamp(career.player.morale + def.moraleBonus, 10, 100);
  career.player.relationships.partner = clamp(career.player.relationships.partner + 8, 5, 100);
  return { ok: true, message: `🏡 ¡Mudanza completada! Estrenas ${def.name} en ${myTeam.city}.` };
}

export function advanceFamilyStage(career: CareerState): { ok: boolean; message: string } {
  const cur = career.familyStage;
  const meta = FAMILY_STAGE_META[cur];
  if (cur === 'family') {
    if (career.player.money < 1500) return { ok: false, message: 'Necesitas $1.500 para ampliar la familia.' };
    career.player.money -= 1500;
    career.childrenCount += 1;
    career.player.morale = clamp(career.player.morale + 14, 10, 100);
    career.player.relationships.partner = 100;
    pushFeedPost(career, {
      author: 'Vida de Estrella',
      handle: '@CourtLife',
      role: 'fan',
      text: `🍼 ¡Enhorabuena a #${career.player.number} ${career.player.name}! Da la bienvenida a su hijo/a nº ${career.childrenCount} en ${career.home.city} ❤️🏀`,
      likes: 4200 + Math.round(career.player.followers * 0.12),
      roundLabel: `T${career.season}`,
    });
    return { ok: true, message: `🍼 ¡Ha nacido tu hijo/a nº ${career.childrenCount}! +14 Moral y apoyo total en casa.` };
  }

  if (career.player.relationships.partner < meta.minPartner) {
    return { ok: false, message: `Necesitas al menos ${meta.minPartner} de relación con tu Pareja.` };
  }
  if (career.player.money < meta.nextCost) {
    return { ok: false, message: `Necesitas $${meta.nextCost.toLocaleString('es-ES')} para dar este paso.` };
  }

  career.player.money -= meta.nextCost;
  const order: FamilyStage[] = ['single', 'dating', 'engaged', 'family'];
  const next = order[order.indexOf(cur) + 1] ?? 'family';
  career.familyStage = next;
  if (next === 'family') career.childrenCount = Math.max(1, career.childrenCount);
  career.player.morale = clamp(career.player.morale + 10, 10, 100);
  career.player.relationships.partner = clamp(career.player.relationships.partner + 12, 5, 100);
  return { ok: true, message: `❤️ ¡Hito personal alcanzado! Ahora: ${FAMILY_STAGE_META[next].label}.` };
}

export function checkJerseyRetirement(career: CareerState): string | null {
  const team = getTeamInCareer(career, career.teamId).team;
  career.clubSeasonsMap[team.id] = (career.clubSeasonsMap[team.id] ?? 0) + 1;
  const seasonsHere = career.clubSeasonsMap[team.id];
  const titlesHere = career.trophies.filter((t) => t.teamName === team.name).length;
  const alreadyRetired = career.retiredJerseys.some((r) => r.teamId === team.id);

  if (!alreadyRetired && (seasonsHere >= 3 || (seasonsHere >= 2 && titlesHere >= 1) || titlesHere >= 2)) {
    career.retiredJerseys.push({
      teamId: team.id,
      teamName: team.name,
      number: career.player.number,
      seasonRetired: career.season,
    });
    career.goatScore += 220;
    pushFeedPost(career, {
      author: team.name,
      handle: `@${team.shortName}_Oficial`,
      role: 'press',
      text: `🏛️ ¡LEYENDA ETERNA! ${team.name} anuncia que colgará el dorsal #${career.player.number} de ${career.player.name} en el techo de ${team.arenaName}.`,
      likes: 15000 + Math.round(career.player.followers * 0.25),
      roundLabel: `Legado · T${career.season}`,
    });
    return `🏛️ ¡${team.name} retira tu dorsal #${career.player.number} en lo alto de ${team.arenaName}!`;
  }
  return null;
}

export function retireAndStartSecondCareer(
  career: CareerState,
  role: 'coach' | 'president',
): { ok: boolean; message: string } {
  const club = career.customTeam ?? getTeamInCareer(career, career.teamId).team;
  const league = getActiveLeague(career);

  // Auto-retire jersey at final/hometown club upon Hall of Fame retirement!
  if (!career.retiredJerseys.some((r) => r.teamId === club.id)) {
    career.retiredJerseys.push({
      teamId: club.id,
      teamName: club.name,
      number: career.player.number,
      seasonRetired: career.season,
    });
  }

  career.careerStage = 'retired';
  career.pendingOffers = [];
  career.pendingEvent = null;
  career.pendingSpecialEvent = null;
  career.pendingDraft = null;
  career.pendingPressConference = null;

  const startBudget = Math.max(12000, Math.round(career.player.money * 0.8 + league.baseSalary * 8));
  const state: PostRetirementState = {
    role,
    clubName: club.name,
    clubCity: club.city,
    clubPrimaryColor: club.primaryColor,
    clubSecondaryColor: club.secondaryColor,
    leagueName: league.name,
    tier: league.tier,
    budget: startBudget,
    rosterOvr: clamp(club.rating, 64, 90),
    arenaLevel: Math.min(3, Math.max(1, league.tier)),
    season: 1,
    wins: 0,
    losses: 0,
    titlesWon: 0,
    tactic: 'pace_and_space',
    log: [
      `🏛️ ${career.player.name} ingresa en el Hall of Fame (GOAT Score ${career.goatScore}) con su #${career.player.number} retirado en ${club.name}.`,
      role === 'coach'
        ? `📋 Toma el mando como Entrenador Jefe de ${club.name}.`
        : `🏢 Adquiere la presidencia y gestión deportiva de ${club.name} (${club.city}).`,
    ],
  };
  career.postRetirement = state;
  return {
    ok: true,
    message:
      role === 'coach'
        ? `¡Hall of Fame! Arranca tu nueva etapa como Entrenador Jefe de ${club.name}.`
        : `¡Hall of Fame! Ahora eres Presidente y Dueño de ${club.name}.`,
  };
}

export function runPostRetirementAction(
  career: CareerState,
  action: 'sign_star' | 'develop_youth' | 'upgrade_arena' | 'set_tactic_pace' | 'set_tactic_grit' | 'set_tactic_pnr' | 'sim_season',
): { ok: boolean; message: string } {
  const pr = career.postRetirement;
  if (!pr) return { ok: false, message: 'No estás en modo post-retirada.' };

  if (action === 'set_tactic_pace' || action === 'set_tactic_grit' || action === 'set_tactic_pnr') {
    pr.tactic = action === 'set_tactic_pace' ? 'pace_and_space' : action === 'set_tactic_grit' ? 'grit_defense' : 'pick_and_roll';
    const label = pr.tactic === 'pace_and_space' ? 'Pace & Space (Triples)' : pr.tactic === 'grit_defense' ? 'Defensa Férrea Europea' : 'Pick & Roll Clásico';
    return { ok: true, message: `Sistema táctico actualizado a ${label}.` };
  }

  if (action === 'sign_star') {
    const cost = 4500 * pr.tier;
    if (pr.budget < cost) return { ok: false, message: `Necesitas $${cost.toLocaleString('es-ES')} de presupuesto.` };
    pr.budget -= cost;
    pr.rosterOvr = clamp(pr.rosterOvr + 3, 60, 98);
    pr.log.unshift(`✍️ Fichaje estrella para ${pr.clubName}: plantilla sube a OVR ${pr.rosterOvr}.`);
    pr.log = pr.log.slice(0, 10);
    return { ok: true, message: `¡Estrella fichada! Plantilla ahora en OVR ${pr.rosterOvr}.` };
  }

  if (action === 'develop_youth') {
    const cost = 1800 * pr.tier;
    if (pr.budget < cost) return { ok: false, message: `Necesitas $${cost.toLocaleString('es-ES')} para el programa de cantera.` };
    pr.budget -= cost;
    pr.rosterOvr = clamp(pr.rosterOvr + 2, 60, 98);
    pr.log.unshift(`🌱 Canterano local de ${pr.clubCity} promovido al primer equipo (+2 OVR).`);
    pr.log = pr.log.slice(0, 10);
    return { ok: true, message: `¡Joven promesa de ${pr.clubCity} promovida! (+2 OVR de plantilla).` };
  }

  if (action === 'upgrade_arena') {
    const cost = 6000 * pr.arenaLevel;
    if (pr.arenaLevel >= 5) return { ok: false, message: 'Tu pabellón ya es una catedral de nivel máximo (Nv. 5).' };
    if (pr.budget < cost) return { ok: false, message: `Ampliar el pabellón cuesta $${cost.toLocaleString('es-ES')}.` };
    pr.budget -= cost;
    pr.arenaLevel += 1;
    pr.log.unshift(`🏟️ Pabellón de ${pr.clubCity} ampliado a Nivel ${pr.arenaLevel} (+taquilla anual).`);
    pr.log = pr.log.slice(0, 10);
    return { ok: true, message: `¡Pabellón ampliado a Nivel ${pr.arenaLevel}! Más ingresos por temporada.` };
  }

  // Simulate full season as Head Coach or Club President!
  const games = 16;
  const targetOvr = 62 + pr.tier * 7;
  const winProb = clamp(0.46 + (pr.rosterOvr - targetOvr) * 0.032 + (pr.tactic === 'grit_defense' ? 0.03 : 0.02), 0.22, 0.88);
  let seasonW = 0;
  for (let i = 0; i < games; i++) {
    if (Math.random() < winProb) seasonW++;
  }
  const seasonL = games - seasonW;
  pr.wins += seasonW;
  pr.losses += seasonL;

  const wonTitle = seasonW >= 11 && Math.random() < winProb + 0.08;
  const ticketIncome = 3800 * pr.arenaLevel + seasonW * 450 + (wonTitle ? 9000 : 0);
  pr.budget += ticketIncome;

  if (wonTitle) {
    pr.titlesWon += 1;
    career.trophies.push({
      season: career.season + pr.season,
      leagueName: pr.leagueName,
      title: `${pr.role === 'coach' ? 'Entrenador' : 'Presidente'} Campeón · ${pr.leagueName}`,
      teamName: pr.clubName,
    });
    career.goatScore += 180;
    if (pr.tier < 4) {
      pr.tier += 1;
      pr.leagueName = pr.tier === 4 ? 'EuroLeague / Élite Mundial' : pr.tier === 3 ? '1.ª División Nacional' : 'Liga Profesional';
      pr.log.unshift(`🏆 ¡CAMPEONES Y ASCENSO (${seasonW}V-${seasonL}D)! ${pr.clubName} sube a ${pr.leagueName}.`);
    } else {
      pr.log.unshift(`🏆 ¡DINASTÍA! ${pr.clubName} conquista ${pr.leagueName} (${seasonW}V-${seasonL}D).`);
    }
  } else {
    pr.log.unshift(`📊 Temporada ${pr.season} cerrada (${seasonW}V-${seasonL}D) · Ingresos +$${ticketIncome.toLocaleString('es-ES')}.`);
  }

  pr.season += 1;
  pr.rosterOvr = clamp(pr.rosterOvr - 1, 60, 98); // natural aging/offseason turnover
  pr.log = pr.log.slice(0, 10);
  return {
    ok: true,
    message: wonTitle
      ? `🏆 ¡CAMPEÓN DE LIGA (${seasonW}V-${seasonL}D) como ${pr.role === 'coach' ? 'Entrenador' : 'Presidente'}!`
      : `Temporada completada (${seasonW}V-${seasonL}D). +$${ticketIncome.toLocaleString('es-ES')} en caja.`,
  };
}

export function getHomePassiveBonuses(career: CareerState): { energyBonus: number; moraleBonus: number } {
  const def = HOUSING_DEFS.find((h) => h.tier === career.home.tier);
  const fam = FAMILY_STAGE_META[career.familyStage];
  return {
    energyBonus: def?.energyBonus ?? 0,
    moraleBonus: (def?.moraleBonus ?? 0) + (fam?.moralePerGame ?? 0),
  };
}

export function relocateHomeValue(career: CareerState): void {
  const newTeam = getTeamInCareer(career, career.teamId).team;
  if (career.home.city !== newTeam.city) {
    // Re-value owned home slightly on relocation
    career.home.currentValue = Math.round(career.home.currentValue * 1.06);
  }
}

export function getCountryFlag(countryId: string): string {
  return getLeagueFlagAndRegion(getLeagueById(getCountryById(countryId).startLeagueId)).flag;
}
