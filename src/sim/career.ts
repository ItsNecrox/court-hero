import type {
  BadgeId,
  BoxScore,
  CareerEvent,
  CareerEventChoice,
  CareerState,
  LeagueTierId,
  MatchAttitude,
  MatchFixture,
  PlayerAppearance,
  PlayerSkills,
  Position,
  RivalStar,
  ShotChartPoint,
  SkillKey,
  SocialFeedPost,
  StandingEntry,
  Team,
  TeammateProfile,
  TransferOffer,
} from '../types/game.ts';
import { CAREER_EVENTS } from '../data/events.ts';
import { ENERGY_DRINK_PRICE, SHOP_ITEMS, SPONSOR_DEALS } from '../data/items.ts';
import {
  COUNTRIES,
  POSITION_META,
  WORLD_LEAGUES,
  createCustomHometownTeam,
  getActiveLeague,
  getCountryById,
  getLeagueById,
  getLeagueFlagAndRegion,
  getLeagueWithCustomTeam,
  getNextLeagueForCountry,
  getTeamById,
  getTeamInCareer,
} from '../data/leagues.ts';
import { BADGE_DEFS, INVESTMENTS } from '../data/realism.ts';
import { buildPressConferencePrompt } from '../data/v5Data.ts';
import { clamp, seededRandom } from '../engine/math.ts';
import {
  advanceContinentalCampaign,
  advanceFibaTournament,
  buildContinentalInvite,
  buildFibaTournamentInvite,
  checkJerseyRetirement,
  createContinentalCampaign,
  createFibaTournament,
  generateDraftNightState,
  getHomePassiveBonuses,
  isDerbyMatchup,
  relocateHomeValue,
  simulateAiMarketMoves,
} from './v5Systems.ts';
import {
  getActiveNemesisForOpponent,
  getMentorTrainingMultiplier,
  recordSeasonAwardsGala,
  syncLegacyMilestones,
} from './v6Systems.ts';

export const CAREER_SCHEMA_VERSION = 5;

const ROSTER_NAMES: Record<Position, string[]> = {
  PG: ['Sergio Núñez', 'Luca Vildoza', 'Theo Maledon', 'Marcus Zegarowski', 'Yuki Kawamura', 'Carlos Alocén', 'Stefan Jović'],
  SG: ['Darío Brizuela', 'Marco Spissu', 'Nando De Colo', 'Jalen Adams', 'Nicolás Laprovittola', 'Francis Alonso', 'Tyler Dorsey'],
  SF: ['Joel Parra', 'Gabriele Procida', 'Isaac Bonga', 'Gabriel Deck', 'Yuta Watanabe', 'Santi Yusta', 'Rokas Giedraitis'],
  PF: ['Jaime Pradilla', 'Tornike Shengelia', 'Johannes Voigtmann', 'Bruno Caboclo', 'Tyson Pérez', 'Achille Polonara', 'Luke Travers'],
  C: ['Yankuba Sima', 'Mathias Lessort', 'Nikola Milutinov', 'Walter Tavares', 'Aday Mara', 'Josh Hawkinson', 'Moustapha Fall'],
};

const ARCHETYPES: Record<Position, string> = {
  PG: 'Base Director',
  SG: 'Tirador 3&D',
  SF: 'Alero Vertical',
  PF: 'Cuatro Abierto',
  C: 'Pívot Intimidador',
};

const SKINS = ['#f1c7a4', '#d89d72', '#a86b42', '#734427', '#e5b38c'];
const HAIRS = ['#1d1917', '#3d281a', '#5c4028', '#111216', '#7a5a36'];

export function buildTeamRoster(
  teamId: string,
  heroPosition: Position,
  heroNumber: number,
  customTeam: Team | null = null,
  hometownLeagueId: string | null = null,
): TeammateProfile[] {
  const { team } = getTeamById(teamId, customTeam, hometownLeagueId);
  const allPos: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const needed = allPos.filter((p) => p !== heroPosition);
  const seedBase = teamId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) + team.name.length * 7;
  const usedNums = new Set<number>([heroNumber]);

  return needed.map((pos, idx) => {
    const names = ROSTER_NAMES[pos];
    const name = names[(seedBase + idx * 3) % names.length];
    let num = ((seedBase + idx * 11) % 44) + 2;
    while (usedNums.has(num)) num = (num + 1) % 99;
    usedNums.add(num);
    const ovr = clamp(Math.round(team.rating + (seededRandom(seedBase + idx * 19) * 8 - 4)), 56, 94);
    return {
      id: `mate_${idx + 1}`,
      name,
      number: num,
      position: pos,
      ovr,
      archetype: ARCHETYPES[pos],
      skinTone: SKINS[(seedBase + idx) % SKINS.length],
      hairColor: HAIRS[(seedBase + idx * 2) % HAIRS.length],
    };
  });
}

export function calculateOvr(skills: PlayerSkills, position: Position): number {
  const weights: Record<Position, Record<SkillKey, number>> = {
    PG: { threePoint: 0.20, finishing: 0.12, passing: 0.26, handling: 0.22, athleticism: 0.10, defense: 0.10 },
    SG: { threePoint: 0.27, finishing: 0.20, passing: 0.13, handling: 0.16, athleticism: 0.14, defense: 0.10 },
    SF: { threePoint: 0.18, finishing: 0.22, passing: 0.12, handling: 0.14, athleticism: 0.18, defense: 0.16 },
    PF: { threePoint: 0.10, finishing: 0.26, passing: 0.10, handling: 0.08, athleticism: 0.24, defense: 0.22 },
    C:  { threePoint: 0.05, finishing: 0.30, passing: 0.08, handling: 0.05, athleticism: 0.22, defense: 0.30 },
  };
  const w = weights[position];
  const raw =
    skills.threePoint * w.threePoint +
    skills.finishing * w.finishing +
    skills.passing * w.passing +
    skills.handling * w.handling +
    skills.athleticism * w.athleticism +
    skills.defense * w.defense;
  return Math.round(clamp(raw, 40, 99));
}

export function determineRole(coachRel: number, ovr: number, teamRating: number): CareerState['player']['role'] {
  if (coachRel >= 76 && ovr >= teamRating + 2) return 'Estrella';
  if (coachRel >= 56 && ovr >= teamRating - 4) return 'Titular';
  if (coachRel >= 36) return 'Sexto Hombre';
  return 'Suplente';
}

export function buildLeagueRivalStars(
  leagueId: LeagueTierId,
  excludeTeamId?: string,
  customTeam: Team | null = null,
  hometownLeagueId: string | null = null,
): RivalStar[] {
  const league = getLeagueWithCustomTeam(leagueId, customTeam, hometownLeagueId);
  return league.teams
    .filter((t) => t.id !== excludeTeamId)
    .map((t) => ({
      id: `star_${t.id}`,
      name: t.starName,
      teamId: t.id,
      position: t.starPos,
      ovr: clamp(t.rating + 3, 60, 97),
      gamesPlayed: 0,
      points: 0,
      assists: 0,
      rebounds: 0,
      mvpPoints: 0,
    }));
}

export function generateRoundRobinSchedule(teamIds: string[], totalRounds: number): MatchFixture[] {
  const list = [...teamIds];
  if (list.length % 2 !== 0) list.push('BYE');
  const n = list.length;
  const fixtures: MatchFixture[] = [];

  for (let r = 0; r < totalRounds; r++) {
    const roundNum = r + 1;
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a === 'BYE' || b === 'BYE') continue;
      const flip = (r + i) % 2 === 1;
      fixtures.push({
        round: roundNum,
        homeTeamId: flip ? b : a,
        awayTeamId: flip ? a : b,
        played: false,
      });
    }
    const last = list.pop()!;
    list.splice(1, 0, last);
  }
  return fixtures;
}

export function createNewCareer(params: {
  name: string;
  number: number;
  position: Position;
  appearance: PlayerAppearance;
  countryId?: string;
  hometown?: string;
  startStage?: 'youth' | 'pro';
  useCustomClub?: boolean;
  customClubName?: string;
  customPrimaryColor?: string;
  customSecondaryColor?: string;
  startingTeamId?: string;
}): CareerState {
  const country = getCountryById(params.countryId ?? 'es');
  const startLeagueBase = getLeagueById(country.startLeagueId);
  const hometown = (params.hometown?.trim() || country.popularCities[0] || 'Madrid');
  const startStage = params.startStage ?? 'pro';

  let customTeam: Team | null = null;
  let hometownLeagueId: string | null = null;

  if (params.useCustomClub) {
    const avgRating = Math.round(
      startLeagueBase.teams.reduce((sum, t) => sum + t.rating, 0) / Math.max(1, startLeagueBase.teams.length),
    );
    customTeam = createCustomHometownTeam({
      city: hometown,
      clubName: params.customClubName?.trim() || `CB ${hometown}`,
      primaryColor: params.customPrimaryColor || country.nationalColors.primary,
      secondaryColor: params.customSecondaryColor || country.nationalColors.secondary,
      baseRating: avgRating,
    });
    hometownLeagueId = startLeagueBase.id;
  }

  const league = getLeagueWithCustomTeam(startLeagueBase.id, customTeam, hometownLeagueId);
  const team = customTeam
    ? customTeam
    : league.teams.find((t) => t.id === params.startingTeamId) ?? league.teams[0];

  const baseSkills = { ...POSITION_META[params.position].baseSkills };
  const ovr = calculateOvr(baseSkills, params.position);
  const playerName = params.name.trim() || 'Álex Vega';
  const playerNum = clamp(Math.round(params.number) || 7, 0, 99);

  const standings: StandingEntry[] = league.teams.map((t) => ({
    teamId: t.id,
    wins: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
  }));

  const state: CareerState = {
    version: CAREER_SCHEMA_VERSION,
    careerStage: startStage,
    countryId: country.id,
    hometown,
    customTeam,
    hometownLeagueId,
    player: {
      name: playerName,
      number: playerNum,
      position: params.position,
      age: startStage === 'youth' ? 16 : 18,
      appearance: { ...params.appearance },
      skills: baseSkills,
      relationships: {
        coach: 52,
        teammates: 55,
        fans: customTeam ? 54 : 42,
        agent: 50,
        partner: 62,
      },
      energy: 95,
      morale: 76,
      money: startStage === 'youth' ? 350 : 520,
      followers: startStage === 'youth' ? 680 : 1240,
      salaryPerGame: startStage === 'youth' ? Math.max(85, Math.round(league.baseSalary * 0.5)) : league.baseSalary,
      winBonus: Math.round(league.baseSalary * (startStage === 'youth' ? 0.25 : 0.45)),
      pointBonus: startStage === 'youth' ? 5 : 8,
      sponsorBonus: 0,
      energyDrinks: 2,
      injuryGamesLeft: 0,
      injuryName: null,
      ownedItems: [],
      investments: [],
      badges: [],
      activeSponsor: null,
      role: 'Sexto Hombre',
      ovr,
    },
    season: 1,
    leagueId: league.id,
    teamId: team.id,
    roster: buildTeamRoster(team.id, params.position, playerNum, customTeam, hometownLeagueId),
    currentRound: 1,
    attitude: 'balanced',
    standings,
    rivalStars: buildLeagueRivalStars(league.id, team.id, customTeam, hometownLeagueId),
    schedule: generateRoundRobinSchedule(
      league.teams.map((t) => t.id),
      league.gamesPerSeason,
    ),
    inPlayoffs: false,
    playoffMatches: [],
    seasonStats: {
      gamesPlayed: 0,
      points: 0,
      assists: 0,
      rebounds: 0,
      steals: 0,
      blocks: 0,
      fgMade: 0,
      fgAttempted: 0,
      threeMade: 0,
      threeAttempted: 0,
      turnovers: 0,
      ratingSum: 0,
      mvpPoints: 0,
      starsEarned: 0,
      dunksCount: 0,
      swishCount: 0,
      clutchMakes: 0,
    },
    shotChart: [],
    socialFeed: [
      {
        id: 'feed_init_1',
        author: 'Basket Global',
        handle: `@Basket${country.id.toUpperCase()}`,
        role: 'press',
        text:
          startStage === 'youth'
            ? `${country.flag} CANTERA SUB-18: ${team.name} sube al joven talento de ${hometown} #${playerNum} ${playerName} (16 años). ¡Camino al Draft Mundial y el salto profesional!`
            : `${country.flag} OFICIAL: ${team.name} (${league.shortName}) hace debutar a la joven promesa de ${hometown} #${playerNum} ${playerName} (${params.position}, 18 años) en ${team.arenaName}.`,
        likes: 184,
        roundLabel: 'Pretemporada',
      },
      {
        id: 'feed_init_2',
        author: `Grada ${team.shortName}`,
        handle: `@Aficion_${team.shortName}`,
        role: 'fan',
        text: customTeam
          ? `¡Orgullo de ${hometown}! ${playerName} defiende el escudo de su ciudad desde la jornada 1 🔥🏀`
          : `¡Mucha suerte ${playerName}! A dejarte la piel por ${team.name} desde la jornada 1 🔥🏀`,
        likes: 92,
        roundLabel: 'Pretemporada',
      },
    ],
    pendingSpecialEvent: null,
    pendingDraft: null,
    activeFibaTournament: null,
    continentalCampaign: null,
    pendingPressConference: null,
    allStarDoneThisSeason: false,
    cupDoneThisSeason: false,
    nationalCaps: 0,
    familyStage: 'single',
    childrenCount: 0,
    home: {
      tier: 'shared_flat',
      city: team.city,
      countryId: country.id,
      purchasePrice: 0,
      currentValue: 0,
    },
    clubSeasonsMap: {},
    retiredJerseys: [],
    postRetirement: null,
    injurySeverity: 'none',
    rehabDoneThisRound: false,
    careerTotals: {
      games: 0,
      points: 0,
      assists: 0,
      rebounds: 0,
      steals: 0,
      blocks: 0,
      stars: 0,
      wins: 0,
    },
    trophies: [],
    recentMatches: [],
    pendingEvent: null,
    pendingOffers: [],
    trainedThisRound: false,
    socialUsedThisRound: false,
    goatScore: 10,
  };

  state.continentalCampaign = createContinentalCampaign(state);
  return state;
}

export function getNextFixtureForPlayer(career: CareerState): MatchFixture | null {
  if (career.inPlayoffs) {
    return (
      career.playoffMatches.find(
        (m) => !m.played && (m.homeTeamId === career.teamId || m.awayTeamId === career.teamId),
      ) ?? null
    );
  }
  return (
    career.schedule.find(
      (m) =>
        m.round === career.currentRound &&
        !m.played &&
        (m.homeTeamId === career.teamId || m.awayTeamId === career.teamId),
    ) ?? null
  );
}

export function sortStandings(standings: StandingEntry[]): StandingEntry[] {
  return [...standings].sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    return b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst);
  });
}

function updateStanding(standings: StandingEntry[], homeId: string, awayId: string, homeScore: number, awayScore: number): void {
  const home = standings.find((s) => s.teamId === homeId);
  const away = standings.find((s) => s.teamId === awayId);
  if (!home || !away) return;
  home.pointsFor += homeScore;
  home.pointsAgainst += awayScore;
  away.pointsFor += awayScore;
  away.pointsAgainst += homeScore;
  if (homeScore >= awayScore) {
    home.wins += 1;
    away.losses += 1;
  } else {
    away.wins += 1;
    home.losses += 1;
  }
}

function simulateRivalStarsRound(career: CareerState): void {
  const league = getActiveLeague(career);
  const basePts = league.tier === 4 ? 22 : league.tier === 3 ? 16 : league.tier === 2 ? 14 : 12;
  for (const star of career.rivalStars) {
    const ovrBoost = (star.ovr - (58 + league.tier * 8)) * 0.4;
    const pts = Math.max(6, Math.round(basePts + ovrBoost + (Math.random() * 10 - 5)));
    const ast = Math.max(1, Math.round((star.position === 'PG' ? 6.5 : star.position === 'SG' ? 3.5 : 2.2) + (Math.random() * 4 - 2)));
    const reb = Math.max(1, Math.round((star.position === 'C' ? 9.5 : star.position === 'PF' ? 7.2 : 3.4) + (Math.random() * 4 - 2)));
    const teamRow = career.standings.find((s) => s.teamId === star.teamId);
    const winBonus = teamRow && teamRow.wins >= teamRow.losses ? 6 : 2;
    star.gamesPlayed += 1;
    star.points += pts;
    star.assists += ast;
    star.rebounds += reb;
    star.mvpPoints += Math.round(pts + ast * 1.55 + reb * 1.1 + winBonus);
  }
}

export function getMvpLeaderboard(career: CareerState): Array<{
  name: string;
  teamShort: string;
  position: Position;
  isHero: boolean;
  ppg: string;
  apg: string;
  rpg: string;
  mvpPoints: number;
}> {
  const myTeam = getTeamInCareer(career, career.teamId).team;
  const g = Math.max(1, career.seasonStats.gamesPlayed);
  const rows = career.rivalStars.map((s) => {
    const sg = Math.max(1, s.gamesPlayed);
    const t = getTeamInCareer(career, s.teamId).team;
    return {
      name: s.name,
      teamShort: t.shortName,
      position: s.position,
      isHero: false,
      ppg: (s.points / sg).toFixed(1),
      apg: (s.assists / sg).toFixed(1),
      rpg: (s.rebounds / sg).toFixed(1),
      mvpPoints: s.mvpPoints,
    };
  });
  rows.push({
    name: career.player.name,
    teamShort: myTeam.shortName,
    position: career.player.position,
    isHero: true,
    ppg: (career.seasonStats.points / g).toFixed(1),
    apg: (career.seasonStats.assists / g).toFixed(1),
    rpg: (career.seasonStats.rebounds / g).toFixed(1),
    mvpPoints: career.seasonStats.mvpPoints,
  });
  return rows.sort((a, b) => b.mvpPoints - a.mvpPoints);
}

export function getPassiveBonuses(career: CareerState): { energyRecovery: number; incomePerGame: number } {
  const homeBonus = getHomePassiveBonuses(career);
  let energyRecovery = 14 + homeBonus.energyBonus;
  let incomePerGame = 0;
  for (const id of career.player.ownedItems) {
    const item = SHOP_ITEMS.find((i) => i.id === id);
    if (!item) continue;
    energyRecovery += item.energyRecoveryBonus ?? 0;
    incomePerGame += item.incomePerGameBonus ?? 0;
  }
  return { energyRecovery, incomePerGame };
}

export function getNetWorth(career: CareerState): number {
  const invVal = career.player.investments.reduce((sum, i) => sum + i.currentValue, 0);
  const assetsVal = career.player.ownedItems.reduce((sum, id) => {
    const it = SHOP_ITEMS.find((s) => s.id === id);
    return sum + (it?.category === 'lifestyle' ? Math.round(it.price * 0.85) : 0);
  }, 0);
  const homeVal = career.home?.currentValue ?? 0;
  return Math.round(career.player.money + invVal + assetsVal + homeVal);
}

export function getScoutingReport(career: CareerState): {
  projection: string;
  tierNote: string;
  injuryRiskPct: number;
  formLabel: string;
} {
  const ovr = career.player.ovr;
  const avgRat = career.seasonStats.gamesPlayed > 0
    ? career.seasonStats.ratingSum / career.seasonStats.gamesPlayed
    : 6.5;
  const nextLid = getNextLeagueForCountry(career.leagueId, career.countryId);
  const nextLeague = nextLid ? getLeagueById(nextLid) : null;
  const country = getCountryById(career.countryId);

  let projection = `Promesa Local · ${country.flag} ${career.hometown}`;
  let tierNote = nextLeague
    ? `Suma minutos y entrena fundamentos para dar el salto a ${nextLeague.name} o recibir ofertas internacionales.`
    : 'Consolidado en la cima mundial: pelea por el anillo y el estatus GOAT.';

  if (ovr >= 86 || (career.leagueId === 'nba_pro' && avgRat >= 7.8)) {
    projection = 'Superestrella Franquicia Mundial (NBA / GOAT)';
    tierNote = `Candidato anual a MVP y líder absoluto de ${country.flag} ${country.name} en torneos FIBA.`;
  } else if (ovr >= 80 || (career.leagueId === 'euroleague' && avgRat >= 7.5)) {
    projection = 'Proyección 1.ª Ronda · NBA / EuroLeague';
    tierNote = 'Franquicias NBA y gigantes de EuroLeague siguen cada partido tuyo en directo.';
  } else if (ovr >= 72 || avgRat >= 7.3) {
    projection = nextLeague ? `Radar ${nextLeague.shortName} y Mercado Global` : 'Estrella Continental';
    tierNote = 'Clubes extranjeros y de 1.ª división ya tienen informes tuyos sobre la mesa.';
  } else if (ovr >= 64 || avgRat >= 6.9) {
    projection = nextLeague ? `Objetivo Ascenso · ${nextLeague.shortName}` : 'Titular Consolidado';
    tierNote = 'Tu rendimiento destaca en la categoría; mantén el ritmo para escalar de división.';
  }

  const hasPhysio = career.player.ownedItems.includes('physio_private');
  const baseRisk =
    career.player.energy < 28
      ? career.attitude === 'all_out'
        ? 38
        : 22
      : career.attitude === 'all_out' && career.player.energy < 45
        ? 14
        : 3;
  const injuryRiskPct = Math.round(baseRisk * (hasPhysio ? 0.5 : 1));

  const recent3 = career.recentMatches.slice(0, 3);
  const recentAvg = recent3.length > 0 ? recent3.reduce((s, m) => s + m.box.rating, 0) / recent3.length : 6.8;
  const formLabel =
    recentAvg >= 8.2 ? 'Imparable 🔥' : recentAvg >= 7.2 ? 'En Racha' : recentAvg >= 6.2 ? 'Estable' : 'Irregular';

  return { projection, tierNote, injuryRiskPct, formLabel };
}

export function evaluateBadges(career: CareerState): BadgeId[] {
  const newlyUnlocked: BadgeId[] = [];
  const p = career.player;
  const ss = career.seasonStats;
  const ct = career.careerTotals;

  const tryUnlock = (id: BadgeId, cond: boolean) => {
    if (cond && !p.badges.includes(id)) {
      p.badges.push(id);
      newlyUnlocked.push(id);
      const def = BADGE_DEFS.find((b) => b.id === id);
      if (def) {
        pushFeedPost(career, {
          author: 'Scouting Pro',
          handle: '@ScoutingHoops',
          role: 'scout',
          text: `NUEVA INSIGNIA DESBLOQUEADA: #${p.number} ${p.name} obtiene «${def.name}» (${def.bonusText}).`,
          likes: 340 + Math.round(p.followers * 0.05),
          roundLabel: `T${career.season} · J${career.currentRound}`,
        });
      }
    }
  };

  tryUnlock('sniper_675', ss.threeMade >= 6);
  tryUnlock('floor_general', ct.assists >= 25);
  tryUnlock('aerial_finisher', ss.dunksCount >= 4);
  tryUnlock('lockdown_wall', ct.steals + ct.blocks >= 8);
  tryUnlock('clutch_gene', ss.clutchMakes >= 3);
  tryUnlock('iron_man', ct.games >= 10);

  return newlyUnlocked;
}

export function pushFeedPost(career: CareerState, post: Omit<SocialFeedPost, 'id'>): void {
  career.socialFeed.unshift({
    ...post,
    id: `post_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
  });
  career.socialFeed = career.socialFeed.slice(0, 20);
}

export function buyInvestment(career: CareerState, invId: string): { ok: boolean; message: string } {
  const def = INVESTMENTS.find((i) => i.id === invId);
  if (!def) return { ok: false, message: 'Inversión no encontrada.' };
  if (career.player.investments.some((i) => i.id === invId)) {
    return { ok: false, message: 'Ya participas en este negocio.' };
  }
  if (career.player.money < def.cost) {
    return { ok: false, message: `Necesitas $${def.cost.toLocaleString('es-ES')} para invertir.` };
  }
  career.player.money -= def.cost;
  career.player.investments.push({
    id: def.id,
    currentValue: def.cost,
    totalEarned: 0,
  });
  pushFeedPost(career, {
    author: 'Economía Deportiva',
    handle: '@NegocioBasket',
    role: 'press',
    text: `${career.player.name} diversifica su patrimonio e invierte $${def.cost.toLocaleString('es-ES')} en ${def.name}.`,
    likes: 210 + Math.round(career.player.followers * 0.03),
    roundLabel: `T${career.season} · J${career.currentRound}`,
  });
  return { ok: true, message: `¡Inversión en ${def.name} formalizada!` };
}

export function sellInvestment(career: CareerState, invId: string): { ok: boolean; message: string } {
  const idx = career.player.investments.findIndex((i) => i.id === invId);
  if (idx < 0) return { ok: false, message: 'No posees esta inversión.' };
  const owned = career.player.investments[idx];
  const def = INVESTMENTS.find((i) => i.id === invId);
  career.player.money += owned.currentValue;
  career.player.investments.splice(idx, 1);
  return {
    ok: true,
    message: `Vendiste ${def?.name ?? 'inversión'} por $${owned.currentValue.toLocaleString('es-ES')}.`,
  };
}

export function setMatchAttitude(career: CareerState, attitude: MatchAttitude): void {
  career.attitude = attitude;
}

export function buyEnergyDrink(career: CareerState): { ok: boolean; message: string } {
  if (career.player.money < ENERGY_DRINK_PRICE) {
    return { ok: false, message: `Necesitas $${ENERGY_DRINK_PRICE} para comprar una Bebida Isotónica.` };
  }
  career.player.money -= ENERGY_DRINK_PRICE;
  career.player.energyDrinks += 1;
  return { ok: true, message: `Bebida Isotónica comprada (Tienes ${career.player.energyDrinks}).` };
}

export function consumeEnergyDrink(career: CareerState): { ok: boolean; message: string } {
  if (career.player.energyDrinks <= 0) {
    return { ok: false, message: 'No tienes bebidas isotónicas. Compra una primero.' };
  }
  if (career.player.energy >= 98) {
    return { ok: false, message: 'Tu energía ya está al máximo.' };
  }
  career.player.energyDrinks -= 1;
  career.player.energy = clamp(career.player.energy + 32, 0, 100);
  return { ok: true, message: `¡+32% Energía recuperada! (${career.player.energy}%)` };
}

export function payPrivatePhysioForInjury(career: CareerState): { ok: boolean; message: string } {
  if (career.player.injuryGamesLeft <= 0) return { ok: false, message: 'No estás lesionado.' };
  const cost = getActiveLeague(career).baseSalary * 2;
  if (career.player.money < cost) {
    return { ok: false, message: `La recuperación exprés cuesta $${cost}.` };
  }
  career.player.money -= cost;
  career.player.injuryGamesLeft = 0;
  career.player.injuryName = null;
  career.player.energy = clamp(career.player.energy + 25, 0, 100);
  return { ok: true, message: '¡Alta médica exprés! Estás listo para saltar a la pista.' };
}

export function skipInjuredRound(career: CareerState): { message: string } {
  const fixture = getNextFixtureForPlayer(career);
  if (!fixture) return { message: 'No hay partido pendiente.' };
  const league = getActiveLeague(career);
  const ht = league.teams.find((t) => t.id === fixture.homeTeamId) ?? getTeamInCareer(career, fixture.homeTeamId).team;
  const at = league.teams.find((t) => t.id === fixture.awayTeamId) ?? getTeamInCareer(career, fixture.awayTeamId).team;
  const base = league.tier === 4 ? 98 : league.tier === 3 ? 80 : 72;
  let hs = Math.round(base + (ht.rating - at.rating) * 0.45 + 2 + (Math.random() * 14 - 7));
  let as = Math.round(base + (at.rating - ht.rating) * 0.45 + (Math.random() * 14 - 7));
  if (hs === as) hs += 2;

  career.player.injuryGamesLeft = Math.max(0, career.player.injuryGamesLeft - 1);
  if (career.player.injuryGamesLeft === 0) career.player.injuryName = null;
  career.player.energy = clamp(career.player.energy + 35, 0, 100);

  const zeroBox: BoxScore = {
    points: 0, assists: 0, rebounds: 0, steals: 0, blocks: 0,
    fgMade: 0, fgAttempted: 0, threeMade: 0, threeAttempted: 0,
    ftMade: 0, ftAttempted: 0, turnovers: 0, fouls: 0, minutes: 0, rating: 6.0,
  };
  applyMatchResult(career, fixture, hs, as, zeroBox, 0, { wasInjuredSkip: true });
  return { message: `Partido simulado desde la grada (${ht.shortName} ${hs} - ${as} ${at.shortName}).` };
}

export function signSponsorDeal(career: CareerState, dealId: string): { ok: boolean; message: string } {
  const deal = SPONSOR_DEALS.find((d) => d.id === dealId);
  if (!deal) return { ok: false, message: 'Patrocinio no encontrado.' };
  const league = getActiveLeague(career);
  if (league.tier < deal.minTier) return { ok: false, message: `Requiere competir en Nivel ${deal.minTier} o superior.` };
  if (career.player.relationships.fans < deal.minFans) {
    return { ok: false, message: `Requiere al menos ${deal.minFans} de relación con la Afición.` };
  }
  career.player.money += deal.signingCash;
  career.player.followers += Math.round(deal.signingCash * 1.4);
  career.player.activeSponsor = {
    dealId: deal.id,
    brand: deal.brand,
    bonusPerGame: deal.bonusPerGame,
    gamesLeft: deal.durationGames,
    minFans: deal.minFans,
  };
  career.player.relationships.agent = clamp(career.player.relationships.agent + 5, 5, 100);
  pushFeedPost(career, {
    author: deal.brand,
    handle: `@${deal.brand.replace(/\s+/g, '')}`,
    role: 'press',
    text: `¡Orgullosos de anunciar a #${career.player.number} ${career.player.name} como nuestro nuevo ${deal.title}! 🏀✨`,
    likes: 410 + Math.round(career.player.followers * 0.06),
    roundLabel: `T${career.season} · J${career.currentRound}`,
  });
  return { ok: true, message: `¡Patrocinio firmado con ${deal.brand}! +$${deal.signingCash} de firma.` };
}

export function performSocialActivity(
  career: CareerState,
  kind: 'partner_date' | 'team_dinner' | 'fan_autographs' | 'coach_film',
): { ok: boolean; message: string } {
  if (career.socialUsedThisRound) {
    return { ok: false, message: 'Ya realizaste una actividad social antes de esta jornada.' };
  }
  const p = career.player;
  if (kind === 'partner_date') {
    if (p.money < 140) return { ok: false, message: 'Necesitas $140 para la cita.' };
    p.money -= 140;
    p.relationships.partner = clamp(p.relationships.partner + 14, 5, 100);
    p.morale = clamp(p.morale + 8, 10, 100);
    career.socialUsedThisRound = true;
    return { ok: true, message: 'Cita perfecta: +14 Pareja y +8 Moral.' };
  }
  if (kind === 'team_dinner') {
    if (p.money < 180) return { ok: false, message: 'Necesitas $180 para invitar al vestuario.' };
    p.money -= 180;
    p.relationships.teammates = clamp(p.relationships.teammates + 12, 5, 100);
    p.morale = clamp(p.morale + 5, 10, 100);
    career.socialUsedThisRound = true;
    return { ok: true, message: 'Cena de equipo: +12 Compañeros y +5 Moral.' };
  }
  if (kind === 'fan_autographs') {
    p.energy = clamp(p.energy - 6, 10, 100);
    p.relationships.fans = clamp(p.relationships.fans + 11, 5, 100);
    p.followers += 450 * getActiveLeague(career).tier;
    career.socialUsedThisRound = true;
    return { ok: true, message: 'Firma de autógrafos: +11 Afición y nuevos seguidores (-6% Energía).' };
  }
  p.energy = clamp(p.energy - 6, 10, 100);
  p.relationships.coach = clamp(p.relationships.coach + 10, 5, 100);
  career.socialUsedThisRound = true;
  return { ok: true, message: 'Sesión táctica con el míster: +10 Entrenador (-6% Energía).' };
}

export function requestMidSeasonTrade(career: CareerState): { ok: boolean; message: string } {
  if (career.inPlayoffs) return { ok: false, message: 'No puedes pedir traspaso durante los Playoffs.' };
  const league = getActiveLeague(career);
  const options = league.teams.filter((t) => t.id !== career.teamId);
  const target = options[Math.floor(Math.random() * options.length)];
  if (!target) return { ok: false, message: 'No hay clubes disponibles ahora.' };

  career.teamId = target.id;
  career.roster = buildTeamRoster(target.id, career.player.position, career.player.number, career.customTeam, career.hometownLeagueId);
  career.rivalStars = buildLeagueRivalStars(career.leagueId, target.id, career.customTeam, career.hometownLeagueId);
  career.player.relationships.coach = 55;
  career.player.relationships.teammates = 50;
  career.player.relationships.fans = clamp(career.player.relationships.fans - 8, 15, 100);
  career.player.relationships.agent = clamp(career.player.relationships.agent + 4, 5, 100);
  pushFeedPost(career, {
    author: 'Mercado Basket',
    handle: '@WojBasketGlobal',
    role: 'press',
    text: `BOMBAZO: ${career.player.name} fuerza su salida y firma hoy mismo por ${target.name}. Debut inminente en ${target.arenaName}.`,
    likes: 880 + Math.round(career.player.followers * 0.08),
    roundLabel: `T${career.season} · J${career.currentRound}`,
  });
  return { ok: true, message: `¡Traspaso completado! Ahora defiendes la camiseta de ${target.name}.` };
}

export function getMinOvrForLeague(leagueId: LeagueTierId): number {
  const lg = getLeagueById(leagueId);
  if (lg.tier <= 1) return 55;
  if (lg.tier === 2) return 63;
  if (lg.tier === 3) return 72;
  if (lg.id === 'euroleague') return 80;
  return 84;
}

/** Allows the player to request an immediate international transfer to another league in the World Explorer. */
export function requestWorldLeagueTransfer(
  career: CareerState,
  targetLeagueId: LeagueTierId,
): { ok: boolean; message: string } {
  if (career.inPlayoffs) {
    return { ok: false, message: 'Termina primero los Playoffs antes de cambiar de país.' };
  }
  if (targetLeagueId === career.leagueId) {
    return { ok: false, message: 'Ya compites en esta liga.' };
  }
  const targetLeague = getLeagueWithCustomTeam(targetLeagueId, career.customTeam, career.hometownLeagueId);
  const minOvr = getMinOvrForLeague(targetLeagueId);
  if (career.player.ovr < minOvr) {
    return {
      ok: false,
      message: `Los ojeadores de ${targetLeague.shortName} piden al menos OVR ${minOvr} (tienes OVR ${career.player.ovr}).`,
    };
  }

  const pickTeam =
    targetLeague.id === career.hometownLeagueId && career.customTeam
      ? career.customTeam
      : targetLeague.teams[Math.floor(Math.random() * targetLeague.teams.length)];
  const meta = getLeagueFlagAndRegion(targetLeague);

  career.leagueId = targetLeague.id;
  career.teamId = pickTeam.id;
  career.currentRound = 1;
  career.inPlayoffs = false;
  career.playoffMatches = [];
  career.pendingSpecialEvent = null;
  career.allStarDoneThisSeason = false;
  career.cupDoneThisSeason = false;
  career.trainedThisRound = false;
  career.socialUsedThisRound = false;
  career.player.salaryPerGame = Math.round(targetLeague.baseSalary * (1 + (career.player.ovr - 60) * 0.01));
  career.player.winBonus = Math.round(targetLeague.baseSalary * 0.5);
  career.player.pointBonus = Math.round(6 + targetLeague.tier * 6);
  career.player.energy = 100;
  career.player.relationships.coach = 56;
  career.player.relationships.teammates = 54;
  career.player.role = determineRole(56, career.player.ovr, pickTeam.rating);

  career.roster = buildTeamRoster(pickTeam.id, career.player.position, career.player.number, career.customTeam, career.hometownLeagueId);
  career.rivalStars = buildLeagueRivalStars(targetLeague.id, pickTeam.id, career.customTeam, career.hometownLeagueId);
  career.standings = targetLeague.teams.map((t) => ({
    teamId: t.id,
    wins: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
  }));
  career.schedule = generateRoundRobinSchedule(
    targetLeague.teams.map((t) => t.id),
    targetLeague.gamesPerSeason,
  );
  career.continentalCampaign = createContinentalCampaign(career);
  relocateHomeValue(career);

  pushFeedPost(career, {
    author: 'Mercado Internacional',
    handle: '@GlobalHoopsWire',
    role: 'press',
    text: `${meta.flag} TRASPASO INTERNACIONAL: ${career.player.name} cruza fronteras y ficha por ${pickTeam.name} (${targetLeague.name}).`,
    likes: 1450 + Math.round(career.player.followers * 0.1),
    roundLabel: `T${career.season} · Nuevo Destino`,
  });
  return {
    ok: true,
    message: `${meta.flag} ¡Fichaje cerrado! Nuevo reto en ${pickTeam.name} (${targetLeague.shortName}).`,
  };
}

/** Completes All-Star 3PT Contest, Copa Final, Continental Midweek, FIBA Window, or Full FIBA Tournament match */
export function resolveSpecialEvent(
  career: CareerState,
  won: boolean,
  scoreSummary: string,
  myScore?: number,
  oppScore?: number,
): { message: string } {
  const invite = career.pendingSpecialEvent;
  if (!invite) return { message: '' };
  career.pendingSpecialEvent = null;
  const league = getActiveLeague(career);
  const myTeam = getTeamInCareer(career, career.teamId).team;
  const myCountry = getCountryById(career.countryId);

  if (invite.kind === 'fiba_tournament_match') {
    return advanceFibaTournament(
      career,
      won,
      myScore ?? (won ? 86 : 75),
      oppScore ?? (won ? 75 : 86),
    );
  }

  if (invite.kind === 'continental_midweek') {
    return advanceContinentalCampaign(career, won, scoreSummary);
  }

  if (invite.kind === 'all_star_3pt') {
    career.allStarDoneThisSeason = true;
    if (won) {
      career.player.money += invite.rewardCash;
      career.player.followers += 3500 * league.tier;
      career.player.relationships.fans = clamp(career.player.relationships.fans + 12, 5, 100);
      career.trophies.push({
        season: career.season,
        leagueName: league.name,
        title: invite.trophyTitle,
        teamName: myTeam.name,
      });
      pushFeedPost(career, {
        author: 'All-Star Live',
        handle: '@AllStarBasket',
        role: 'press',
        text: `🏆 ¡${career.player.name} conquista el ${invite.trophyTitle}! (${scoreSummary}). ¡Muñeca de oro!`,
        likes: 2100 + Math.round(career.player.followers * 0.12),
        roundLabel: `All-Star T${career.season}`,
      });
      return { message: `¡Campeón del ${invite.trophyTitle}! +$${invite.rewardCash.toLocaleString('es-ES')} y trofeo.` };
    }
    return { message: `Participación en el All-Star completada (${scoreSummary}). ¡El año que viene será tuyo!` };
  }

  if (invite.kind === 'copa_final') {
    career.cupDoneThisSeason = true;
    if (won) {
      career.player.money += invite.rewardCash;
      career.player.followers += 4800 * league.tier;
      career.player.relationships.fans = clamp(career.player.relationships.fans + 14, 5, 100);
      career.player.relationships.coach = clamp(career.player.relationships.coach + 10, 5, 100);
      career.trophies.push({
        season: career.season,
        leagueName: league.name,
        title: invite.trophyTitle,
        teamName: myTeam.name,
      });
      pushFeedPost(career, {
        author: 'Copa Oficial',
        handle: '@CopaBasket',
        role: 'press',
        text: `🏆 ¡${myTeam.name} levanta la ${invite.trophyTitle} con ${career.player.name} como estrella (${scoreSummary})!`,
        likes: 3200 + Math.round(career.player.followers * 0.15),
        roundLabel: `Copa T${career.season}`,
      });
      return { message: `¡CAMPEÓN DE LA ${invite.trophyTitle.toUpperCase()}! +$${invite.rewardCash.toLocaleString('es-ES')}.` };
    }
    return { message: `Subcampeón de Copa (${scoreSummary}). Gran experiencia en partido único.` };
  }

  // FIBA National Team match representing the player's chosen country!
  career.nationalCaps += 1;
  career.player.followers += 6200;
  const selName = `Selección de ${myCountry.name}`;
  if (won) {
    career.player.money += invite.rewardCash;
    career.player.relationships.fans = clamp(career.player.relationships.fans + 15, 5, 100);
    career.trophies.push({
      season: career.season,
      leagueName: 'Ventana FIBA',
      title: `Victoria Internacional vs ${invite.opponentName}`,
      teamName: `${myCountry.flag} ${selName}`,
    });
    pushFeedPost(career, {
      author: selName,
      handle: `@FIBA_${myCountry.id.toUpperCase()}`,
      role: 'national',
      text: `${myCountry.flag} ¡VICTORIA INTERNACIONAL frente a ${invite.opponentName}! #${career.player.number} ${career.player.name} suma su internacionalidad nº ${career.nationalCaps} (${scoreSummary}).`,
      likes: 5400 + Math.round(career.player.followers * 0.2),
      roundLabel: `FIBA T${career.season}`,
    });
    return { message: `${myCountry.flag} ¡Victoria con ${selName} ante ${invite.opponentName}! Internacionalidad #${career.nationalCaps}.` };
  }
  return { message: `${myCountry.flag} Partido internacional ante ${invite.opponentName} disputado (Internacionalidad #${career.nationalCaps}).` };
}

export interface PaycheckBreakdown {
  grossSalary: number;
  winBonus: number;
  pointBonus: number;
  sponsorBonus: number;
  investmentDividends: number;
  agentFee: number;
  taxes: number;
  netEarned: number;
}

export function applyMatchResult(
  career: CareerState,
  fixture: MatchFixture,
  homeScore: number,
  awayScore: number,
  box: BoxScore,
  stars: number,
  options: {
    wasInjuredSkip?: boolean;
    shots?: ShotChartPoint[];
    dunksInMatch?: number;
    swishesInMatch?: number;
    clutchMade?: boolean;
  } = {},
): {
  won: boolean;
  earnedMoney: number;
  paycheck: PaycheckBreakdown;
  seasonFinished: boolean;
  championTrophy: string | null;
  newInjury: string | null;
  newBadges: BadgeId[];
} {
  const { wasInjuredSkip = false, shots = [], dunksInMatch = 0, swishesInMatch = 0, clutchMade = false } = options;
  const league = getActiveLeague(career);
  const isHome = fixture.homeTeamId === career.teamId;
  const myScore = isHome ? homeScore : awayScore;
  const oppScore = isHome ? awayScore : homeScore;
  const won = myScore > oppScore;

  fixture.played = true;
  fixture.homeScore = homeScore;
  fixture.awayScore = awayScore;

  if (!fixture.isPlayoff) {
    updateStanding(career.standings, fixture.homeTeamId, fixture.awayTeamId, homeScore, awayScore);

    const otherGames = career.schedule.filter((m) => m.round === career.currentRound && !m.played);
    for (const g of otherGames) {
      const ht = league.teams.find((t) => t.id === g.homeTeamId) ?? getTeamInCareer(career, g.homeTeamId).team;
      const at = league.teams.find((t) => t.id === g.awayTeamId) ?? getTeamInCareer(career, g.awayTeamId).team;
      const base = league.tier === 4 ? 98 : league.tier === 3 ? 80 : 72;
      let hs = Math.round(base + (ht.rating - at.rating) * 0.45 + 3 + (Math.random() * 14 - 7));
      let as = Math.round(base + (at.rating - ht.rating) * 0.45 + (Math.random() * 14 - 7));
      if (hs === as) hs += 2;
      g.played = true;
      g.homeScore = hs;
      g.awayScore = as;
      updateStanding(career.standings, g.homeTeamId, g.awayTeamId, hs, as);
    }
    simulateRivalStarsRound(career);
  }

  let newInjury: string | null = null;
  let newBadges: BadgeId[] = [];
  const paycheck: PaycheckBreakdown = {
    grossSalary: 0,
    winBonus: 0,
    pointBonus: 0,
    sponsorBonus: 0,
    investmentDividends: 0,
    agentFee: 0,
    taxes: 0,
    netEarned: 0,
  };

  if (!wasInjuredSkip) {
    const ss = career.seasonStats;
    ss.gamesPlayed += 1;
    ss.points += box.points;
    ss.assists += box.assists;
    ss.rebounds += box.rebounds;
    ss.steals += box.steals;
    ss.blocks += box.blocks;
    ss.fgMade += box.fgMade;
    ss.fgAttempted += box.fgAttempted;
    ss.threeMade += box.threeMade;
    ss.threeAttempted += box.threeAttempted;
    ss.turnovers += box.turnovers;
    ss.ratingSum += box.rating;
    ss.starsEarned += stars;
    ss.dunksCount += dunksInMatch;
    ss.swishCount += swishesInMatch;
    if (clutchMade) ss.clutchMakes += 1;
    ss.mvpPoints += Math.round(box.points + box.assists * 1.6 + box.rebounds * 1.1 + (box.steals + box.blocks) * 2 + (won ? 8 : 0));

    // Store real shot coordinates for the season Shot Chart!
    if (shots.length > 0) {
      career.shotChart = [...shots, ...career.shotChart].slice(0, 120);
    }

    career.careerTotals.games += 1;
    career.careerTotals.points += box.points;
    career.careerTotals.assists += box.assists;
    career.careerTotals.rebounds += box.rebounds;
    career.careerTotals.steals += box.steals;
    career.careerTotals.blocks += box.blocks;
    career.careerTotals.stars += stars;
    if (won) career.careerTotals.wins += 1;

    // Economy: real investments fluctuation + dividends + agent commission + taxes
    const passive = getPassiveBonuses(career);
    let invDividends = 0;
    for (const inv of career.player.investments) {
      const def = INVESTMENTS.find((d) => d.id === inv.id);
      if (!def) continue;
      const swing = 1 + (Math.random() * 2 - 0.85) * def.volatility;
      const dividend = Math.max(20, Math.round(def.baseReturnPerGame * swing));
      inv.currentValue = Math.max(Math.round(def.cost * 0.65), Math.round(inv.currentValue * (1 + (Math.random() * 0.08 - 0.025) * (def.volatility + 0.3))));
      inv.totalEarned += dividend;
      invDividends += dividend;
      if (def.fanBonusPerGame) {
        career.player.relationships.fans = clamp(career.player.relationships.fans + def.fanBonusPerGame, 5, 100);
      }
    }

    let activeSponsorCash = 0;
    if (career.player.activeSponsor) {
      if (career.player.relationships.fans >= career.player.activeSponsor.minFans - 8) {
        activeSponsorCash = career.player.activeSponsor.bonusPerGame;
      }
      career.player.activeSponsor.gamesLeft -= 1;
      if (career.player.activeSponsor.gamesLeft <= 0) {
        career.player.activeSponsor = null;
      }
    }

    const fanSponsor = Math.round((career.player.relationships.fans / 100) * league.baseSalary * 0.25);
    const shoeRoyalty = career.signatureShoe ? career.signatureShoe.royaltyPerGame : 0;
    if (career.signatureShoe) {
      career.signatureShoe.pairsSold += Math.round(140 + box.points * 18 + (won ? 220 : 60));
    }
    paycheck.grossSalary = career.player.salaryPerGame;
    paycheck.winBonus = won ? career.player.winBonus : 0;
    paycheck.pointBonus = box.points * (career.player.pointBonus ?? 6);
    paycheck.sponsorBonus = activeSponsorCash + fanSponsor + passive.incomePerGame + shoeRoyalty;
    paycheck.investmentDividends = invDividends;

    const grossTotal =
      paycheck.grossSalary +
      paycheck.winBonus +
      paycheck.pointBonus +
      paycheck.sponsorBonus +
      paycheck.investmentDividends;
    paycheck.agentFee = Math.round(paycheck.grossSalary * 0.08);
    paycheck.taxes = Math.round(grossTotal * 0.14);
    paycheck.netEarned = Math.max(50, grossTotal - paycheck.agentFee - paycheck.taxes);
    career.player.money += paycheck.netEarned;

    // Followers growth (double hype when defeating your personal Nemesis rival!)
    const isDerby = fixture.isDerby ?? isDerbyMatchup(career, fixture.homeTeamId, fixture.awayTeamId);
    const oppIdForRival = isHome ? fixture.awayTeamId : fixture.homeTeamId;
    const nemesisMatchup = getActiveNemesisForOpponent(career, oppIdForRival);
    const followerGain = Math.round(
      (box.points * 24 +
        box.assists * 30 +
        stars * 140 +
        (clutchMade ? 450 : 0) +
        (won ? 180 : 40) +
        (isDerby && won ? 750 : 0) +
        (nemesisMatchup && won ? 900 : 0)) *
        league.tier,
    );
    career.player.followers += followerGain;

    // Relationships & Attitude Fatigue
    const rel = career.player.relationships;
    const ratingDelta = Math.round((box.rating - 6.5) * 3.5);
    rel.coach = clamp(rel.coach + ratingDelta + (won ? 3 : -2) - (box.fouls >= league.foulLimit ? 4 : 0), 5, 100);
    rel.teammates = clamp(rel.teammates + Math.round(box.assists * 1.4) + (won ? 2 : -1) - box.turnovers, 5, 100);
    rel.fans = clamp(
      rel.fans + Math.round((box.points - 10) * 0.45) + stars * 2 + (won ? (isDerby || nemesisMatchup ? 6 : 3) : -2),
      5,
      100,
    );
    rel.agent = clamp(rel.agent + (box.rating >= 7.8 ? 3 : 0), 5, 100);
    rel.partner = clamp(rel.partner - 2 + (won ? 1 : 0), 10, 100);

    const ironManDiscount = career.player.badges.includes('iron_man') ? 4 : 0;
    const attitudeDrain = (career.attitude === 'all_out' ? 30 : career.attitude === 'conservative' ? 15 : 22) - ironManDiscount;
    const preEnergy = career.player.energy;
    const homeBonus = getHomePassiveBonuses(career);
    career.player.energy = clamp(career.player.energy - attitudeDrain + passive.energyRecovery, 8, 100);
    career.player.morale = clamp(
      career.player.morale +
        (won ? 5 : -4) +
        (stars >= 2 ? 3 : 0) +
        (rel.partner < 35 ? -3 : 0) +
        Math.round(homeBonus.moraleBonus * 0.35),
      10,
      100,
    );

    const hasPhysio = career.player.ownedItems.includes('physio_private');
    const injuryChance =
      preEnergy < 26
        ? (career.attitude === 'all_out' ? 0.38 : 0.22) * (hasPhysio ? 0.5 : 1)
        : career.attitude === 'all_out' && preEnergy < 42
          ? 0.12 * (hasPhysio ? 0.5 : 1)
          : 0;
    if (Math.random() < injuryChance) {
      const isMajor = preEnergy < 18 && career.attitude === 'all_out';
      const minorInjuries = ['Sobrecarga en gemelo', 'Esguince leve de tobillo', 'Tendinitis rotuliana'];
      const majorInjuries = ['Esguince grado II de tobillo', 'Microrrotura fibrilar en isquios', 'Edema óseo en rodilla'];
      newInjury = isMajor
        ? majorInjuries[Math.floor(Math.random() * majorInjuries.length)]
        : minorInjuries[Math.floor(Math.random() * minorInjuries.length)];
      career.player.injuryName = newInjury;
      career.player.injuryGamesLeft = isMajor ? 2 + Math.floor(Math.random() * 2) : 1;
      career.injurySeverity = isMajor ? 'major' : 'minor';
    }

    if (box.threeMade >= 2) career.player.skills.threePoint = clamp(career.player.skills.threePoint + 1, 1, 99);
    if (box.assists >= 4) career.player.skills.passing = clamp(career.player.skills.passing + 1, 1, 99);
    if (box.steals + box.blocks >= 2) career.player.skills.defense = clamp(career.player.skills.defense + 1, 1, 99);
    if (box.points >= 20) career.player.skills.finishing = clamp(career.player.skills.finishing + 1, 1, 99);

    const { team } = getTeamInCareer(career, career.teamId);
    career.player.ovr = calculateOvr(career.player.skills, career.player.position);
    career.player.role = determineRole(rel.coach, career.player.ovr, team.rating);

    const oppId = isHome ? fixture.awayTeamId : fixture.homeTeamId;
    const oppTeam = league.teams.find((t) => t.id === oppId) ?? getTeamInCareer(career, oppId).team;
    career.recentMatches.unshift({
      round: fixture.round,
      opponentName: oppTeam.name,
      isHome,
      teamScore: myScore,
      oppScore,
      box,
      stars,
    });
    career.recentMatches = career.recentMatches.slice(0, 8);

    const rg = career.recentGames ?? [];
    rg.push({
      round: fixture.round,
      season: career.season,
      points: box.points,
      assists: box.assists,
      rebounds: box.rebounds,
      rating: box.rating,
      won,
      opponentShort: oppTeam.shortName,
    });
    career.recentGames = rg.slice(-10);
    syncLegacyMilestones(career);

    // Publish authentic reactive CourtFeed posts!
    const roundLabel = fixture.isPlayoff ? `PO ${fixture.playoffStage}` : `T${career.season} · J${fixture.round}`;
    pushFeedPost(career, {
      author: 'Basket Global',
      handle: `@Basket${career.countryId.toUpperCase()}`,
      role: 'press',
      text: won
        ? `${isDerby ? '🔥 DERBI ' : ''}FINAL (${myScore}-${oppScore}): ${team.name} tumba a ${oppTeam.name} con #${career.player.number} ${career.player.name} firmando ${box.points} PTS, ${box.assists} AST y ${box.rebounds} REB (Nota ${box.rating.toFixed(1)}).`
        : `${isDerby ? 'DERBI: ' : ''}${oppTeam.name} se impone ${oppScore}-${myScore} pese a los ${box.points} PTS y ${box.assists} AST de ${career.player.name}.`,
      likes: 150 + Math.round(career.player.followers * 0.04) + box.points * 12 + (isDerby ? 450 : 0),
      roundLabel,
    });

    if (dunksInMatch > 0 || clutchMade || box.points >= 18) {
      const mate = career.roster[0];
      pushFeedPost(career, {
        author: mate?.name ?? 'Compañero',
        handle: `@${(mate?.name ?? 'Vestuario').replace(/\s+/g, '')}`,
        role: 'teammate',
        text: clutchMade
          ? `¡HIELO EN LAS VENAS @${career.player.name.replace(/\s+/g, '')}! Vaya final de partido en ${isHome ? team.arenaName : oppTeam.arenaName} ❄️🔥`
          : `Qué recital hoy hermano (${box.points} pts, ${box.assists} ast). Así da gusto compartir pista 🏀💪`,
        likes: 95 + Math.round(career.player.followers * 0.025),
        roundLabel,
      });
    }

    newBadges = evaluateBadges(career);
  }

  career.trainedThisRound = false;
  career.socialUsedThisRound = false;
  career.rehabDoneThisRound = false;

  career.goatScore = Math.round(
    career.careerTotals.points * 0.22 +
      career.careerTotals.assists * 0.45 +
      career.careerTotals.rebounds * 0.35 +
      career.careerTotals.wins * 4 +
      career.trophies.length * 140 +
      career.player.badges.length * 35 +
      career.nationalCaps * 50 +
      career.retiredJerseys.length * 180 +
      league.tier * 25,
  );

  // Playoffs, Mid-Season Special Events, Live AI Market & Season End transitions
  let seasonFinished = false;
  let championTrophy: string | null = null;
  const oppId = isHome ? fixture.awayTeamId : fixture.homeTeamId;
  const { team } = getTeamInCareer(career, career.teamId);
  const oppTeamForPress = league.teams.find((t) => t.id === oppId) ?? getTeamInCareer(career, oppId).team;

  if (!career.inPlayoffs) {
    career.currentRound += 1;
    const midPoint = Math.floor(league.gamesPerSeason / 2);

    // Live AI Transfer Market every 3 rounds!
    if (career.currentRound % 3 === 0) {
      simulateAiMarketMoves(career);
    }

    // Mid-season real-world invitations: Continental Double-Header -> All-Star 3PT -> Copa -> Full FIBA Tournament / Window!
    if (!wasInjuredSkip && !career.pendingSpecialEvent) {
      if (
        career.continentalCampaign &&
        career.continentalCampaign.stage !== 'eliminated' &&
        career.continentalCampaign.stage !== 'champion' &&
        career.currentRound >= career.continentalCampaign.nextMatchDueRound
      ) {
        career.pendingSpecialEvent = buildContinentalInvite(career);
      } else if (career.currentRound === midPoint + 1 && !career.allStarDoneThisSeason) {
        career.pendingSpecialEvent = {
          kind: 'all_star_3pt',
          title: `All-Star · Concurso de Triples ${league.shortName}`,
          subtitle: '5 posiciones · El balón final vale DOBLE (Moneyball)',
          opponentName: 'Estrellas de la Liga',
          rewardCash: league.baseSalary * 3,
          trophyTitle: `Campeón Triples All-Star ${league.shortName}`,
        };
      } else if (career.currentRound === midPoint + 3 && !career.cupDoneThisSeason) {
        const sorted = sortStandings(career.standings);
        const myRank = sorted.findIndex((s) => s.teamId === career.teamId);
        if (myRank >= 0 && myRank < 4) {
          const rivalId = sorted.find((s) => s.teamId !== career.teamId)?.teamId ?? oppId;
          const rivalName = getTeamInCareer(career, rivalId).team.name;
          career.pendingSpecialEvent = {
            kind: 'copa_final',
            title: `Final de Copa · ${league.shortName}`,
            subtitle: 'Partido único por el título copero de mitad de temporada',
            opponentName: rivalName,
            rewardCash: league.baseSalary * 4,
            trophyTitle: `Copa ${league.shortName}`,
          };
        }
      } else if (
        career.currentRound === league.gamesPerSeason - 1 &&
        career.careerStage === 'pro' &&
        (career.player.ovr >= 68 || career.seasonStats.ratingSum / Math.max(1, career.seasonStats.gamesPlayed) >= 7.1)
      ) {
        // Every even season (or tier >= 2): Full FIBA International Bracket Tournament (EuroBasket / Mundial / JJOO)!
        if (career.season % 2 === 0 || league.tier >= 3) {
          career.activeFibaTournament = createFibaTournament(career);
          career.pendingSpecialEvent = buildFibaTournamentInvite(career);
        } else {
          const myCountry = getCountryById(career.countryId);
          const oppPool = COUNTRIES.filter((c) => c.id !== myCountry.id);
          const natOpp = oppPool[(career.season + career.nationalCaps) % oppPool.length];
          career.pendingSpecialEvent = {
            kind: 'national_fiba',
            title: `${myCountry.flag} Convocatoria Selección de ${myCountry.name} (FIBA)`,
            subtitle: `Viste la camiseta de ${myCountry.name} frente a ${natOpp.flag} ${natOpp.name}`,
            opponentName: natOpp.name,
            rewardCash: league.baseSalary * 3,
            trophyTitle: `Ventana FIBA vs ${natOpp.name}`,
          };
        }
      }
    }

    if (career.currentRound > league.gamesPerSeason) {
      const sorted = sortStandings(career.standings);
      const myRank = sorted.findIndex((s) => s.teamId === career.teamId);
      if (myRank >= 0 && myRank < league.playoffTeams) {
        career.inPlayoffs = true;
        const semiOpp = myRank === 0 ? sorted[3].teamId : myRank === 1 ? sorted[2].teamId : myRank === 2 ? sorted[1].teamId : sorted[0].teamId;
        career.playoffMatches = [
          {
            round: league.gamesPerSeason + 1,
            homeTeamId: myRank <= 1 ? career.teamId : semiOpp,
            awayTeamId: myRank <= 1 ? semiOpp : career.teamId,
            isPlayoff: true,
            playoffStage: 'Semifinal',
            played: false,
          },
        ];
      } else {
        seasonFinished = true;
      }
    }
  } else {
    if (fixture.playoffStage === 'Semifinal') {
      if (won) {
        const sorted = sortStandings(career.standings);
        const finalist = sorted.find((s) => s.teamId !== career.teamId && s.teamId !== oppId)?.teamId ?? sorted[0].teamId;
        career.playoffMatches.push({
          round: league.gamesPerSeason + 2,
          homeTeamId: career.teamId,
          awayTeamId: finalist,
          isPlayoff: true,
          playoffStage: 'Final',
          played: false,
        });
      } else {
        seasonFinished = true;
      }
    } else if (fixture.playoffStage === 'Final') {
      if (won) {
        championTrophy = `Campeón ${league.name}`;
        career.trophies.push({
          season: career.season,
          leagueName: league.name,
          title: championTrophy,
          teamName: team.name,
        });
        career.player.money += league.baseSalary * 4;
      }
      seasonFinished = true;
    }
  }

  if (seasonFinished) {
    const mvpBoard = getMvpLeaderboard(career);
    if (mvpBoard[0]?.isHero && career.seasonStats.gamesPlayed >= 5) {
      career.trophies.push({
        season: career.season,
        leagueName: league.name,
        title: `MVP ${league.shortName}`,
        teamName: team.name,
      });
    }
    recordSeasonAwardsGala(career);
    checkJerseyRetirement(career);
    syncLegacyMilestones(career);
    career.pendingEvent = null;
    career.pendingSpecialEvent = null;
    career.pendingPressConference = null;

    // Youth academy graduation -> World Draft Night & Combine!
    if (career.careerStage === 'youth' && career.player.age >= 17) {
      career.pendingDraft = generateDraftNightState(career);
      career.pendingOffers = [];
    } else {
      career.pendingOffers = generateTransferOffers(career);
    }
  } else if (!wasInjuredSkip) {
    const isDerbyNow = fixture.isDerby ?? isDerbyMatchup(career, fixture.homeTeamId, fixture.awayTeamId);
    if (isDerbyNow || fixture.isPlayoff || box.points >= 16) {
      career.pendingPressConference = buildPressConferencePrompt({
        playerName: career.player.name,
        teamName: team.name,
        oppName: oppTeamForPress.name,
        myScore,
        oppScore,
        points: box.points,
        assists: box.assists,
        won,
        isDerby: isDerbyNow,
      });
    } else if (!career.pendingSpecialEvent && Math.random() < 0.68) {
      const eligible = CAREER_EVENTS.filter((e) => !e.minTier || league.tier >= e.minTier);
      career.pendingEvent = eligible[Math.floor(Math.random() * eligible.length)] ?? null;
    }
  }

  return {
    won,
    earnedMoney: paycheck.netEarned,
    paycheck,
    seasonFinished,
    championTrophy,
    newInjury,
    newBadges,
  };
}

export function applyEventChoice(career: CareerState, event: CareerEvent, choiceId: string): CareerEventChoice | null {
  const choice = event.choices.find((c) => c.id === choiceId);
  if (!choice) return null;
  const eff = choice.effects;
  const p = career.player;

  if (eff.coach) p.relationships.coach = clamp(p.relationships.coach + eff.coach, 5, 100);
  if (eff.teammates) p.relationships.teammates = clamp(p.relationships.teammates + eff.teammates, 5, 100);
  if (eff.fans) p.relationships.fans = clamp(p.relationships.fans + eff.fans, 5, 100);
  if (eff.agent) p.relationships.agent = clamp(p.relationships.agent + eff.agent, 5, 100);
  if (eff.partner) p.relationships.partner = clamp(p.relationships.partner + eff.partner, 5, 100);
  if (eff.morale) p.morale = clamp(p.morale + eff.morale, 10, 100);
  if (eff.energy) p.energy = clamp(p.energy + eff.energy, 10, 100);
  if (eff.money) p.money = Math.max(0, p.money + eff.money);
  if (eff.skillXp) {
    p.skills[eff.skillXp.skill] = clamp(p.skills[eff.skillXp.skill] + eff.skillXp.amount, 1, 99);
    p.ovr = calculateOvr(p.skills, p.position);
  }
  career.pendingEvent = null;
  return choice;
}

export function trainSkill(career: CareerState, skill: SkillKey, drillBonus = 0): { gained: number; message: string } {
  if (career.trainedThisRound) {
    return { gained: 0, message: 'Ya entrenaste antes de esta jornada.' };
  }
  if (career.player.energy < 20) {
    return { gained: 0, message: 'Estás demasiado cansado para entrenar. Toma una bebida isotónica o descansa.' };
  }
  const current = career.player.skills[skill];
  const mentorMult = getMentorTrainingMultiplier(career, skill);
  const totalGain = clamp(Math.round((1 + drillBonus) * mentorMult), 1, 6);

  career.player.skills[skill] = clamp(current + totalGain, 1, 99);
  career.player.energy = clamp(career.player.energy - 14, 10, 100);
  career.player.relationships.coach = clamp(career.player.relationships.coach + 2, 5, 100);
  career.player.ovr = calculateOvr(career.player.skills, career.player.position);
  const { team } = getTeamInCareer(career, career.teamId);
  career.player.role = determineRole(career.player.relationships.coach, career.player.ovr, team.rating);
  career.trainedThisRound = true;
  const mentorNote = mentorMult > 1.2 ? ' (Bono Mentor x1,5)' : mentorMult > 1 ? ' (Bono Mentor)' : '';
  return { gained: totalGain, message: `+${totalGain} en entrenamiento completado${mentorNote}.` };
}

export function restPlayer(career: CareerState): { recovered: number } {
  const before = career.player.energy;
  career.player.energy = clamp(career.player.energy + 26, 0, 100);
  career.player.morale = clamp(career.player.morale + 4, 0, 100);
  career.trainedThisRound = true;
  return { recovered: career.player.energy - before };
}

export function buyShopItem(career: CareerState, itemId: string): { ok: boolean; message: string } {
  const item = SHOP_ITEMS.find((i) => i.id === itemId);
  if (!item) return { ok: false, message: 'Artículo no encontrado.' };
  if (career.player.ownedItems.includes(itemId)) return { ok: false, message: 'Ya posees este artículo.' };
  if (career.player.money < item.price) return { ok: false, message: 'Saldo insuficiente.' };

  career.player.money -= item.price;
  career.player.ownedItems.push(itemId);

  if (item.skillBoost) {
    for (const [k, v] of Object.entries(item.skillBoost)) {
      const sk = k as SkillKey;
      career.player.skills[sk] = clamp(career.player.skills[sk] + (v ?? 0), 1, 99);
    }
  }
  if (item.relationshipBoost) {
    for (const [k, v] of Object.entries(item.relationshipBoost)) {
      const rk = k as keyof CareerState['player']['relationships'];
      career.player.relationships[rk] = clamp(career.player.relationships[rk] + (v ?? 0), 5, 100);
    }
  }
  if (item.moraleBonus) {
    career.player.morale = clamp(career.player.morale + item.moraleBonus, 10, 100);
  }
  career.player.ovr = calculateOvr(career.player.skills, career.player.position);
  return { ok: true, message: `¡${item.name} adquirido!` };
}

export function generateTransferOffers(career: CareerState): TransferOffer[] {
  const currentLeague = getActiveLeague(career);
  const nextLeagueId = getNextLeagueForCountry(career.leagueId, career.countryId);
  const agentBonus = 1 + (career.player.relationships.agent - 50) * 0.005;
  const offers: TransferOffer[] = [];
  const isHometownClub = career.customTeam !== null && career.teamId === career.customTeam.id;

  // 1. Renewal offer with current club (loyalty bonus if hometown club)
  offers.push({
    id: `offer_renew_${career.season}`,
    teamId: career.teamId,
    leagueId: career.leagueId,
    salaryPerGame: Math.round(currentLeague.baseSalary * (1.12 + (career.player.ovr - 60) * 0.015) * agentBonus),
    winBonus: Math.round(currentLeague.baseSalary * 0.55),
    pointBonus: Math.round(6 + currentLeague.tier * 6),
    role: career.player.ovr >= 74 ? 'Estrella' : 'Titular',
    signingBonus: Math.round(currentLeague.baseSalary * (isHometownClub ? 3.2 : 2.5)),
    seasons: 1,
    patience: 3,
    tag: isHometownClub ? '🏠 Club de tu Ciudad · Fidelidad' : 'Renovación',
  });

  const avgRating = career.seasonStats.gamesPlayed > 0
    ? career.seasonStats.ratingSum / career.seasonStats.gamesPlayed
    : 6.5;

  // 2. Promotion / Next natural pyramid step (domestic top league -> EuroLeague -> NBA Pro)
  if (nextLeagueId && (career.player.ovr >= currentLeague.minOvrToPromote - 3 || avgRating >= 7.2)) {
    const nextLeague = getLeagueWithCustomTeam(nextLeagueId, career.customTeam, career.hometownLeagueId);
    const scoutedTeams = [...nextLeague.teams].sort((a, b) => a.rating - b.rating);
    const targetTeam = scoutedTeams[Math.min(scoutedTeams.length - 1, avgRating >= 8.0 ? 3 : 1)];
    offers.push({
      id: `offer_promo_${career.season}`,
      teamId: targetTeam.id,
      leagueId: nextLeagueId,
      salaryPerGame: Math.round(nextLeague.baseSalary * agentBonus),
      winBonus: Math.round(nextLeague.baseSalary * 0.5),
      pointBonus: Math.round(10 + nextLeague.tier * 9),
      role: career.player.ovr >= targetTeam.rating ? 'Titular' : 'Sexto Hombre',
      signingBonus: Math.round(nextLeague.baseSalary * 2.8),
      seasons: 1,
      patience: 2,
      tag: nextLeague.tier > currentLeague.tier ? '★ ASCENSO' : 'Salto de Categoría',
    });
  } else {
    // Same-league rival contender
    const sameRivals = currentLeague.teams.filter((t) => t.id !== career.teamId);
    const topRival = sameRivals.sort((a, b) => b.rating - a.rating)[0];
    if (topRival) {
      offers.push({
        id: `offer_rival_${career.season}`,
        teamId: topRival.id,
        leagueId: career.leagueId,
        salaryPerGame: Math.round(currentLeague.baseSalary * 1.28 * agentBonus),
        winBonus: Math.round(currentLeague.baseSalary * 0.65),
        pointBonus: Math.round(8 + currentLeague.tier * 7),
        role: 'Titular',
        signingBonus: Math.round(currentLeague.baseSalary * 3.2),
        seasons: 1,
        patience: 2,
        tag: 'Rival Directo',
      });
    }
  }

  // 3. Cross-border International Offer from another country!
  const foreignLeagues = Object.values(WORLD_LEAGUES).filter(
    (lg) =>
      lg.id !== career.leagueId &&
      lg.id !== nextLeagueId &&
      lg.countryId !== currentLeague.countryId &&
      lg.id !== 'euroleague' &&
      lg.id !== 'nba_pro' &&
      lg.tier >= Math.max(1, currentLeague.tier - 1) &&
      lg.tier <= Math.min(3, currentLeague.tier + 1),
  );
  if (foreignLeagues.length > 0) {
    const picked = foreignLeagues[(career.season * 3 + career.player.ovr) % foreignLeagues.length];
    const targetTeam = picked.teams[(career.season + picked.teams.length) % picked.teams.length];
    const meta = getLeagueFlagAndRegion(picked);
    offers.push({
      id: `offer_intl_${career.season}`,
      teamId: targetTeam.id,
      leagueId: picked.id,
      salaryPerGame: Math.round(picked.baseSalary * 1.08 * agentBonus),
      winBonus: Math.round(picked.baseSalary * 0.55),
      pointBonus: Math.round(8 + picked.tier * 7),
      role: career.player.ovr >= targetTeam.rating ? 'Titular' : 'Sexto Hombre',
      signingBonus: Math.round(picked.baseSalary * 3.0),
      seasons: 1,
      patience: 2,
      tag: `${meta.flag} Oferta Internacional`,
    });
  }

  // 4. Direct Elite World Offer (EuroLeague or NBA Pro) if player is dominating!
  const eliteId = career.leagueId === 'euroleague' ? 'nba_pro' : career.player.ovr >= 84 ? 'nba_pro' : 'euroleague';
  if (
    career.leagueId !== eliteId &&
    nextLeagueId !== eliteId &&
    (career.player.ovr >= (eliteId === 'nba_pro' ? 83 : 78) || avgRating >= 8.2)
  ) {
    const eliteLeague = getLeagueById(eliteId);
    const targetTeam = eliteLeague.teams[(career.season + 2) % eliteLeague.teams.length];
    offers.push({
      id: `offer_elite_${career.season}`,
      teamId: targetTeam.id,
      leagueId: eliteLeague.id,
      salaryPerGame: Math.round(eliteLeague.baseSalary * agentBonus),
      winBonus: Math.round(eliteLeague.baseSalary * 0.55),
      pointBonus: Math.round(12 + eliteLeague.tier * 9),
      role: career.player.ovr >= targetTeam.rating ? 'Titular' : 'Sexto Hombre',
      signingBonus: Math.round(eliteLeague.baseSalary * 3.0),
      seasons: 1,
      patience: 2,
      tag: eliteId === 'nba_pro' ? '🌎 Draft / Oferta NBA Pro' : '🇪🇺 Gigante EuroLeague',
    });
  }

  return offers;
}

export function negotiateOffer(
  career: CareerState,
  offerId: string,
  demandType: 'salary' | 'point_bonus',
): { accepted: boolean; message: string } {
  const offer = career.pendingOffers.find((o) => o.id === offerId);
  if (!offer) return { accepted: false, message: 'Oferta no encontrada.' };
  if (offer.patience <= 0) return { accepted: false, message: 'El club ya no admite más contraofertas.' };

  const leverage = clamp(0.45 + (career.player.relationships.agent / 100) * 0.35 + (career.player.ovr - 65) * 0.008, 0.35, 0.88);
  offer.patience -= 1;

  if (Math.random() < leverage) {
    if (demandType === 'salary') {
      const bump = Math.round(offer.salaryPerGame * 0.16);
      offer.salaryPerGame += bump;
      return { accepted: true, message: `¡El club cede! Suben tu salario en +$${bump}/partido.` };
    }
    const bump = Math.max(4, Math.round(offer.pointBonus * 0.45));
    offer.pointBonus += bump;
    return { accepted: true, message: `¡Acuerdo mejorado! Ahora cobras +$${bump} extra por punto anotado.` };
  }

  offer.signingBonus = Math.round(offer.signingBonus * 0.85);
  return {
    accepted: false,
    message: 'El presidente se planta: no suben la ficha y recortan un 15% la prima de fichaje.',
  };
}

export function acceptTransferOffer(career: CareerState, offerId: string): boolean {
  const offer = career.pendingOffers.find((o) => o.id === offerId);
  if (!offer) return false;

  const newLeague = getLeagueWithCustomTeam(offer.leagueId, career.customTeam, career.hometownLeagueId);
  career.season += 1;
  career.player.age += 1;
  career.leagueId = newLeague.id;
  career.teamId = offer.teamId;
  career.roster = buildTeamRoster(offer.teamId, career.player.position, career.player.number, career.customTeam, career.hometownLeagueId);
  career.player.salaryPerGame = offer.salaryPerGame;
  career.player.winBonus = offer.winBonus;
  career.player.pointBonus = offer.pointBonus;
  career.player.money += offer.signingBonus;
  career.player.role = offer.role;
  career.player.energy = 100;
  career.player.injuryGamesLeft = 0;
  career.player.injuryName = null;
  career.player.morale = clamp(career.player.morale + 10, 20, 100);
  career.player.relationships.coach = Math.max(55, career.player.relationships.coach);
  career.currentRound = 1;
  career.inPlayoffs = false;
  career.playoffMatches = [];
  career.pendingOffers = [];
  career.pendingSpecialEvent = null;
  career.allStarDoneThisSeason = false;
  career.cupDoneThisSeason = false;
  career.trainedThisRound = false;
  career.socialUsedThisRound = false;
  career.rivalStars = buildLeagueRivalStars(newLeague.id, offer.teamId, career.customTeam, career.hometownLeagueId);
  career.shotChart = [];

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
  career.activeFibaTournament = null;
  career.pendingPressConference = null;
  career.injurySeverity = 'none';
  career.rehabDoneThisRound = false;
  career.continentalCampaign = createContinentalCampaign(career);
  relocateHomeValue(career);
  career.seasonStats = {
    gamesPlayed: 0,
    points: 0,
    assists: 0,
    rebounds: 0,
    steals: 0,
    blocks: 0,
    fgMade: 0,
    fgAttempted: 0,
    threeMade: 0,
    threeAttempted: 0,
    turnovers: 0,
    ratingSum: 0,
    mvpPoints: 0,
    starsEarned: 0,
    dunksCount: 0,
    swishCount: 0,
    clutchMakes: 0,
  };
  const newTeam = getTeamInCareer(career, offer.teamId).team;
  const meta = getLeagueFlagAndRegion(newLeague);
  pushFeedPost(career, {
    author: 'Mercado Internacional',
    handle: '@GlobalHoopsWire',
    role: 'press',
    text: `${meta.flag} OFICIAL: ${career.player.name} firma con ${newTeam.name} (${newLeague.name}) por $${offer.salaryPerGame}/partido. ¡Arranca la Temporada ${career.season}!`,
    likes: 1200 + Math.round(career.player.followers * 0.1),
    roundLabel: `Temporada ${career.season}`,
  });
  return true;
}
