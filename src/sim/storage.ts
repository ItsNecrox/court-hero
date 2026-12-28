import type { CareerState } from '../types/game.ts';
import { WORLD_LEAGUES, getLeagueWithCustomTeam } from '../data/leagues.ts';
import {
  CAREER_SCHEMA_VERSION,
  buildLeagueRivalStars,
  buildTeamRoster,
  generateRoundRobinSchedule,
} from './career.ts';

const STORAGE_KEY = 'court_hero_career_v1';

const LEGACY_LEAGUE_MAP: Record<string, string> = {
  cantera: 'es_feb',
  leb: 'es_feb',
  acb: 'es_acb',
  elite: 'nba_pro',
};

export function saveCareer(state: CareerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export function migrateCareerSave(rawObj: Partial<CareerState>): CareerState | null {
  if (!rawObj || !rawObj.player || !rawObj.leagueId || !rawObj.teamId) {
    return null;
  }

  const player = rawObj.player;
  const parsed: Partial<CareerState> = { ...rawObj, player };

  if ((parsed.version ?? 1) < CAREER_SCHEMA_VERSION) {
    parsed.version = CAREER_SCHEMA_VERSION;
    parsed.countryId = parsed.countryId ?? 'es';
    parsed.hometown = parsed.hometown ?? 'Madrid';
    parsed.customTeam = parsed.customTeam ?? null;
    parsed.hometownLeagueId = parsed.hometownLeagueId ?? null;

    // Map legacy v1-v3 league IDs to the new 29-league global pyramid
    if (!WORLD_LEAGUES[parsed.leagueId!]) {
      parsed.leagueId = LEGACY_LEAGUE_MAP[parsed.leagueId!] ?? 'es_feb';
    }

    const activeLeague = getLeagueWithCustomTeam(parsed.leagueId!, parsed.customTeam, parsed.hometownLeagueId);
    const teamExists = activeLeague.teams.some((t) => t.id === parsed.teamId);
    if (!teamExists) {
      parsed.teamId = activeLeague.teams[0].id;
      parsed.currentRound = 1;
      parsed.inPlayoffs = false;
      parsed.playoffMatches = [];
      parsed.standings = activeLeague.teams.map((t) => ({
        teamId: t.id,
        wins: 0,
        losses: 0,
        pointsFor: 0,
        pointsAgainst: 0,
      }));
      parsed.schedule = generateRoundRobinSchedule(
        activeLeague.teams.map((t) => t.id),
        activeLeague.gamesPerSeason,
      );
      parsed.rivalStars = buildLeagueRivalStars(
        activeLeague.id,
        parsed.teamId,
        parsed.customTeam,
        parsed.hometownLeagueId,
      );
    }

    parsed.attitude = parsed.attitude ?? 'balanced';
    parsed.socialUsedThisRound = parsed.socialUsedThisRound ?? false;
    parsed.rivalStars =
      parsed.rivalStars ??
      buildLeagueRivalStars(parsed.leagueId!, parsed.teamId!, parsed.customTeam, parsed.hometownLeagueId);
    parsed.roster =
      parsed.roster ??
      buildTeamRoster(
        parsed.teamId!,
        player.position,
        player.number,
        parsed.customTeam,
        parsed.hometownLeagueId,
      );
    parsed.shotChart = parsed.shotChart ?? [];
    parsed.socialFeed = parsed.socialFeed ?? [];
    parsed.pendingSpecialEvent = parsed.pendingSpecialEvent ?? null;
    parsed.pendingDraft = parsed.pendingDraft ?? null;
    parsed.activeFibaTournament = parsed.activeFibaTournament ?? null;
    parsed.continentalCampaign = parsed.continentalCampaign ?? null;
    parsed.pendingPressConference = parsed.pendingPressConference ?? null;
    parsed.careerStage = parsed.careerStage ?? 'pro';
    parsed.allStarDoneThisSeason = parsed.allStarDoneThisSeason ?? false;
    parsed.cupDoneThisSeason = parsed.cupDoneThisSeason ?? false;
    parsed.nationalCaps = parsed.nationalCaps ?? 0;
    parsed.familyStage = parsed.familyStage ?? 'single';
    parsed.childrenCount = parsed.childrenCount ?? 0;
    parsed.home = parsed.home ?? {
      tier: 'shared_flat',
      city: parsed.hometown ?? 'Madrid',
      countryId: parsed.countryId ?? 'es',
      purchasePrice: 0,
      currentValue: 0,
    };
    parsed.clubSeasonsMap = parsed.clubSeasonsMap ?? {};
    parsed.retiredJerseys = parsed.retiredJerseys ?? [];
    parsed.postRetirement = parsed.postRetirement ?? null;
    parsed.injurySeverity = parsed.injurySeverity ?? 'none';
    parsed.rehabDoneThisRound = parsed.rehabDoneThisRound ?? false;

    player.relationships.partner = player.relationships.partner ?? 62;
    player.pointBonus = player.pointBonus ?? 8;
    player.energyDrinks = player.energyDrinks ?? 2;
    player.injuryName = player.injuryName ?? null;
    player.activeSponsor = player.activeSponsor ?? null;
    player.followers = player.followers ?? 1500;
    player.investments = player.investments ?? [];
    player.badges = player.badges ?? [];

    if (parsed.seasonStats) {
      parsed.seasonStats.dunksCount = parsed.seasonStats.dunksCount ?? 0;
      parsed.seasonStats.swishCount = parsed.seasonStats.swishCount ?? 0;
      parsed.seasonStats.clutchMakes = parsed.seasonStats.clutchMakes ?? 0;
    }
  }

  return parsed as CareerState;
}

export function loadCareer(): CareerState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CareerState>;
    return migrateCareerSave(parsed);
  } catch {
    return null;
  }
}

export function clearCareer(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
