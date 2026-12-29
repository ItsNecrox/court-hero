import type { CareerState } from '../types/game.ts';
import { WORLD_LEAGUES, getLeagueWithCustomTeam, getTeamInCareer } from '../data/leagues.ts';
import {
  CAREER_SCHEMA_VERSION,
  buildLeagueRivalStars,
  buildTeamRoster,
  generateRoundRobinSchedule,
} from './career.ts';

const LEGACY_STORAGE_KEY = 'court_hero_career_v1';
const SLOT_KEY_PREFIX = 'court_hero_slot_';
const ACTIVE_SLOT_KEY = 'court_hero_active_slot';
export const CAREER_SLOT_COUNT = 3;

export type CareerSlotIndex = 0 | 1 | 2;

export interface CareerSlotSummary {
  slot: CareerSlotIndex;
  empty: boolean;
  playerName?: string;
  position?: string;
  ovr?: number;
  teamName?: string;
  leagueName?: string;
  season?: number;
  round?: number;
}

const LEGACY_LEAGUE_MAP: Record<string, string> = {
  cantera: 'es_feb',
  leb: 'es_feb',
  acb: 'es_acb',
  elite: 'nba_pro',
};

function slotStorageKey(slot: CareerSlotIndex): string {
  return `${SLOT_KEY_PREFIX}${slot}`;
}

export function getActiveSlotIndex(): CareerSlotIndex {
  try {
    const raw = localStorage.getItem(ACTIVE_SLOT_KEY);
    if (raw === '1') return 1;
    if (raw === '2') return 2;
  } catch {
    // Ignore storage access errors
  }
  return 0;
}

export function setActiveSlotIndex(slot: CareerSlotIndex): void {
  try {
    localStorage.setItem(ACTIVE_SLOT_KEY, String(slot));
  } catch {
    // Ignore storage access errors
  }
}

export function saveCareer(state: CareerState, slot: CareerSlotIndex = getActiveSlotIndex()): void {
  try {
    const serialized = JSON.stringify(state);
    localStorage.setItem(slotStorageKey(slot), serialized);
    if (slot === 0) {
      // Keep legacy key synced for backwards compatibility
      localStorage.setItem(LEGACY_STORAGE_KEY, serialized);
    }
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

  // Ensure v6 fields exist seamlessly across all loaded saves
  parsed.mentorId = parsed.mentorId ?? null;
  parsed.nemesisIds = parsed.nemesisIds ?? [];
  parsed.signatureShoe = parsed.signatureShoe ?? null;
  parsed.recentGames = parsed.recentGames ?? [];
  parsed.seasonAwardsHistory = parsed.seasonAwardsHistory ?? [];
  parsed.legacyMilestones = parsed.legacyMilestones ?? [];
  parsed.visualGear = parsed.visualGear ?? {
    shoePrimary: '#ffffff',
    shoeAccent: '#ff6a1a',
    sleeveColor: null,
    headbandColor: player.appearance.headbandColor ?? '#f4efe6',
  };

  return parsed as CareerState;
}

export function loadCareer(slot: CareerSlotIndex = getActiveSlotIndex()): CareerState | null {
  try {
    let raw = localStorage.getItem(slotStorageKey(slot));
    if (!raw && slot === 0) {
      // Seamless migration of existing single-slot save into Slot 0
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        localStorage.setItem(slotStorageKey(0), raw);
      }
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CareerState>;
    return migrateCareerSave(parsed);
  } catch {
    return null;
  }
}

export function clearCareer(slot: CareerSlotIndex = getActiveSlotIndex()): void {
  try {
    localStorage.removeItem(slotStorageKey(slot));
    if (slot === 0) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function listCareerSlots(): CareerSlotSummary[] {
  const slots: CareerSlotIndex[] = [0, 1, 2];
  return slots.map((slot) => {
    const state = loadCareer(slot);
    if (!state) {
      return { slot, empty: true };
    }
    const league = getLeagueWithCustomTeam(state.leagueId, state.customTeam, state.hometownLeagueId);
    const { team } = getTeamInCareer(state, state.teamId);
    return {
      slot,
      empty: false,
      playerName: state.player.name,
      position: state.player.position,
      ovr: state.player.ovr,
      teamName: team.name,
      leagueName: league.shortName,
      season: state.season,
      round: state.currentRound,
    };
  });
}

export function exportCareerJson(state: CareerState): string {
  return JSON.stringify(
    {
      app: 'court-hero',
      exportedAt: new Date().toISOString(),
      career: state,
    },
    null,
    2,
  );
}

export function importCareerJson(rawText: string): { ok: boolean; career?: CareerState; error?: string } {
  try {
    const parsed = JSON.parse(rawText) as { career?: Partial<CareerState> } & Partial<CareerState>;
    const candidate = parsed.career ?? parsed;
    const migrated = migrateCareerSave(candidate);
    if (!migrated) {
      return { ok: false, error: 'El archivo JSON no contiene una carrera válida de Court Hero.' };
    }
    return { ok: true, career: migrated };
  } catch {
    return { ok: false, error: 'Formato JSON inválido. Asegúrate de subir un archivo exportado desde Court Hero.' };
  }
}
