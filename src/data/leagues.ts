import type { CareerState, LeagueConfig, LeagueTierId, Position, PlayerSkills, Team } from '../types/game.ts';
import {
  COUNTRIES,
  WORLD_LEAGUES,
  createCustomHometownTeam,
  getCountryById,
  getLeagueById,
  type CountryConfig,
} from './worldLeagues.ts';

export { COUNTRIES, WORLD_LEAGUES, createCustomHometownTeam, getCountryById, getLeagueById };
export type { CountryConfig };

export const POSITION_META: Record<
  Position,
  {
    label: string;
    short: string;
    roleDesc: string;
    baseSkills: PlayerSkills;
  }
> = {
  PG: {
    label: 'Base',
    short: 'PG',
    roleDesc: 'Cerebro del equipo. Domina el pick & roll, los pases con curva y el tiro exterior tras bote.',
    baseSkills: { threePoint: 62, finishing: 54, passing: 68, handling: 68, athleticism: 58, defense: 55 },
  },
  SG: {
    label: 'Escolta',
    short: 'SG',
    roleDesc: 'Anotador letal desde el perímetro y en transición. Especialista en triples y tiros decisivos.',
    baseSkills: { threePoint: 68, finishing: 62, passing: 55, handling: 62, athleticism: 62, defense: 56 },
  },
  SF: {
    label: 'Alero',
    short: 'SF',
    roleDesc: 'Versátil en ambos lados de la pista. Ataca el aro con potencia, tira de tres y defiende exteriores.',
    baseSkills: { threePoint: 60, finishing: 65, passing: 56, handling: 58, athleticism: 66, defense: 62 },
  },
  PF: {
    label: 'Ala-Pívot',
    short: 'PF',
    roleDesc: 'Fuerza en la pintura y amenaza en el corte. Especialista en alley-oops, rebotes y tapones.',
    baseSkills: { threePoint: 52, finishing: 68, passing: 52, handling: 50, athleticism: 67, defense: 65 },
  },
  C: {
    label: 'Pívot',
    short: 'C',
    roleDesc: 'Ancla interior. Mates contundentes, intimidación cerca del aro y dominio absoluto del rebote.',
    baseSkills: { threePoint: 42, finishing: 72, passing: 50, handling: 44, athleticism: 64, defense: 72 },
  },
};

export const LEAGUES: Record<string, LeagueConfig> = WORLD_LEAGUES;

/** Returns a league definition with the player's custom hometown team injected when applicable. */
export function getLeagueWithCustomTeam(
  leagueId: LeagueTierId,
  customTeam: Team | null = null,
  hometownLeagueId: string | null = null,
): LeagueConfig {
  const base = getLeagueById(leagueId);
  if (customTeam && hometownLeagueId === base.id) {
    const teams = [...base.teams.slice(0, Math.max(1, base.teams.length - 1)), customTeam];
    return { ...base, teams };
  }
  return base;
}

/** Returns the active LeagueConfig for a CareerState, injecting any custom hometown team. */
export function getActiveLeague(career: Pick<CareerState, 'leagueId' | 'customTeam' | 'hometownLeagueId'>): LeagueConfig {
  return getLeagueWithCustomTeam(career.leagueId, career.customTeam, career.hometownLeagueId);
}

/** Looks up any team globally, honoring the player's custom hometown club if present. */
export function getTeamById(
  teamId: string,
  customTeam: Team | null = null,
  hometownLeagueId: string | null = null,
): { team: Team; league: LeagueConfig } {
  if (customTeam && teamId === customTeam.id) {
    const league = getLeagueWithCustomTeam(hometownLeagueId ?? 'es_feb', customTeam, hometownLeagueId);
    return { team: customTeam, league };
  }
  for (const league of Object.values(WORLD_LEAGUES)) {
    const found = league.teams.find((t) => t.id === teamId);
    if (found) return { team: found, league };
  }
  const fallback = WORLD_LEAGUES.es_feb;
  return { team: fallback.teams[0], league: fallback };
}

export function getTeamInCareer(
  career: Pick<CareerState, 'customTeam' | 'hometownLeagueId'>,
  teamId: string,
): { team: Team; league: LeagueConfig } {
  return getTeamById(teamId, career.customTeam, career.hometownLeagueId);
}

/** Computes the next natural league step in the player's global pyramid. */
export function getNextLeagueForCountry(currentLeagueId: LeagueTierId, countryId: string): LeagueTierId | null {
  const current = getLeagueById(currentLeagueId);
  const country = getCountryById(countryId);

  if (current.id === 'nba_pro') return null;
  if (current.id === 'euroleague') return 'nba_pro';

  // If in country's starting league, promote to country's top domestic league (e.g. es_feb -> es_acb, ar_asc -> ar_lnb, us_ncaa -> nba_pro)
  if (current.id === country.startLeagueId && country.topLeagueId !== current.id) {
    return country.topLeagueId;
  }

  // If in another country's lower league (tier 1-2), promote to that country's top league
  const leagueCountry = COUNTRIES.find((c) => c.id === current.countryId);
  if (leagueCountry && current.id === leagueCountry.startLeagueId && leagueCountry.topLeagueId !== current.id) {
    return leagueCountry.topLeagueId;
  }

  // From top domestic leagues (tier 2-3): European players target EuroLeague first; Americas/Asia-Oceania can step to EuroLeague or NBA
  if (current.tier <= 3) {
    return current.countryId === 'us' ? 'nba_pro' : 'euroleague';
  }
  return 'nba_pro';
}

export function getLeagueFlagAndRegion(league: LeagueConfig): { flag: string; label: string } {
  if (league.id === 'euroleague') return { flag: '🇪🇺', label: 'Europa · Élite' };
  if (league.id === 'nba_pro') return { flag: '🌎', label: 'EE. UU. / Mundial' };
  const c = COUNTRIES.find((co) => co.id === league.countryId);
  return { flag: c?.flag ?? '🌍', label: c?.name ?? 'Internacional' };
}
