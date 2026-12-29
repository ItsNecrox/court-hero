import type { CareerState, SkillKey } from '../types/game.ts';
import { getActiveLeague, getTeamInCareer } from '../data/leagues.ts';
import { clamp } from '../engine/math.ts';

export interface GoatLegendEntry {
  id: string;
  name: string;
  era: string;
  rings: number;
  mvps: number;
  points: number;
  fanScore: number;
  mediaScore: number;
  isHero?: boolean;
}

export interface AwardRaceRow {
  award: 'MVP' | 'DPOY' | 'ROY' | '6MOTY';
  title: string;
  leader: string;
  heroRank: number;
  heroNote: string;
}

export interface NemesisProfile {
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  position: string;
  ppg: number;
  ovr: number;
}

export interface LegacyMilestoneDef {
  id: string;
  label: string;
  desc: string;
  check: (career: CareerState) => boolean;
}

const ALL_TIME_LEGENDS: Omit<GoatLegendEntry, 'isHero'>[] = [
  { id: 'lg_1', name: 'Michael Jordan', era: '1984–2003', rings: 6, mvps: 5, points: 32292, fanScore: 99, mediaScore: 99 },
  { id: 'lg_2', name: 'LeBron James', era: '2003–Presente', rings: 4, mvps: 4, points: 41200, fanScore: 96, mediaScore: 98 },
  { id: 'lg_3', name: 'Kareem Abdul-Jabbar', era: '1969–1989', rings: 6, mvps: 6, points: 38387, fanScore: 91, mediaScore: 97 },
  { id: 'lg_4', name: 'Kobe Bryant', era: '1996–2016', rings: 5, mvps: 1, points: 33643, fanScore: 97, mediaScore: 92 },
  { id: 'lg_5', name: 'Magic Johnson', era: '1979–1996', rings: 5, mvps: 3, points: 17707, fanScore: 92, mediaScore: 95 },
  { id: 'lg_6', name: 'Larry Bird', era: '1979–1992', rings: 3, mvps: 3, points: 21791, fanScore: 90, mediaScore: 94 },
  { id: 'lg_7', name: 'Stephen Curry', era: '2009–Presente', rings: 4, mvps: 2, points: 24500, fanScore: 96, mediaScore: 93 },
  { id: 'lg_8', name: 'Tim Duncan', era: '1997–2016', rings: 5, mvps: 2, points: 26496, fanScore: 86, mediaScore: 94 },
  { id: 'lg_9', name: 'Pau Gasol', era: '1998–2021', rings: 2, mvps: 0, points: 20894, fanScore: 88, mediaScore: 87 },
  { id: 'lg_10', name: 'Luka Dončić', era: '2015–Presente', rings: 1, mvps: 1, points: 15800, fanScore: 92, mediaScore: 88 },
  { id: 'lg_11', name: 'Vassilis Spanoulis', era: '1999–2021', rings: 3, mvps: 1, points: 11200, fanScore: 85, mediaScore: 84 },
  { id: 'lg_12', name: 'Juan Carlos Navarro', era: '1997–2018', rings: 2, mvps: 1, points: 10800, fanScore: 84, mediaScore: 83 },
];

export const LEGACY_MILESTONES: LegacyMilestoneDef[] = [
  { id: 'ms_first_win', label: 'Primera Victoria', desc: 'Consigue tu primer triunfo oficial.', check: (c) => c.careerTotals.wins >= 1 },
  { id: 'ms_100_pts', label: 'Club de los 100 PTS', desc: 'Supera los 100 puntos en tu carrera.', check: (c) => c.careerTotals.points >= 100 },
  { id: 'ms_500_pts', label: 'Anotador Consagrado (500 PTS)', desc: 'Alcanza los 500 puntos totales.', check: (c) => c.careerTotals.points >= 500 },
  { id: 'ms_1000_pts', label: 'Leyenda de los 1.000 PTS', desc: 'Supera la barrera histórica de los 1.000 puntos.', check: (c) => c.careerTotals.points >= 1000 },
  { id: 'ms_50_ast', label: 'Director de Orquesta (50 AST)', desc: 'Reparte 50 asistencias en carrera.', check: (c) => c.careerTotals.assists >= 50 },
  { id: 'ms_ovr_85', label: 'Estatus All-Star (85+ OVR)', desc: 'Alcanza una media general de 85 o superior.', check: (c) => c.player.ovr >= 85 },
  { id: 'ms_trophy', label: 'Campeón Oficial', desc: 'Levanta tu primer título de liga, copa o torneo.', check: (c) => c.trophies.length >= 1 },
  { id: 'ms_sig_shoe', label: 'Icono Global (Signature Shoe)', desc: 'Lanza tu propia línea exclusiva de zapatillas.', check: (c) => Boolean(c.signatureShoe) },
  { id: 'ms_retired_jersey', label: 'Dorsal en el Techo', desc: 'Consigue que un club retire tu camiseta.', check: (c) => c.retiredJerseys.length >= 1 },
];

/**
 * Computes the live Dynamic GOAT Ranking (Fan Rank vs Media Rank) and Hall of Fame probability
 * throughout the career instead of waiting until retirement.
 */
export function getDynamicGoatRanking(career: CareerState): {
  entries: GoatLegendEntry[];
  heroFanRank: number;
  heroMediaRank: number;
  hofProbabilityPct: number;
} {
  const rings = career.trophies.length;
  const mvps = (career.seasonAwardsHistory ?? []).filter((a) => a.heroAwards.includes('MVP')).length;
  const pts = career.careerTotals.points;
  const followersFactor = Math.min(18, Math.log10(Math.max(100, career.player.followers)) * 2.8);

  const heroFanScore = Math.round(
    clamp(26 + career.player.ovr * 0.34 + rings * 5.2 + mvps * 4.5 + pts / 420 + followersFactor, 25, 99),
  );
  const heroMediaScore = Math.round(
    clamp(22 + career.player.ovr * 0.36 + rings * 6.5 + mvps * 6.0 + pts / 360 + career.careerTotals.wins * 0.25, 22, 99),
  );

  const heroEntry: GoatLegendEntry = {
    id: 'hero',
    name: `${career.player.name} (TÚ)`,
    era: `Temp. ${career.season} · En activo`,
    rings,
    mvps,
    points: pts,
    fanScore: heroFanScore,
    mediaScore: heroMediaScore,
    isHero: true,
  };

  const entries: GoatLegendEntry[] = [...ALL_TIME_LEGENDS.map((l) => ({ ...l, isHero: false })), heroEntry].sort(
    (a, b) => b.fanScore + b.mediaScore - (a.fanScore + a.mediaScore),
  );

  const byFan = [...entries].sort((a, b) => b.fanScore - a.fanScore);
  const byMedia = [...entries].sort((a, b) => b.mediaScore - a.mediaScore);
  const heroFanRank = byFan.findIndex((e) => e.isHero) + 1;
  const heroMediaRank = byMedia.findIndex((e) => e.isHero) + 1;
  const hofProbabilityPct = Math.round(
    clamp(career.player.ovr * 0.45 + rings * 14 + mvps * 18 + pts / 65 + career.retiredJerseys.length * 22 - 22, 4, 100),
  );

  return { entries, heroFanRank, heroMediaRank, hofProbabilityPct };
}

/**
 * Evaluates and unlocks career legacy milestones after each match or action.
 */
export function syncLegacyMilestones(career: CareerState): string[] {
  const unlocked = new Set(career.legacyMilestones ?? []);
  const newlyUnlocked: string[] = [];
  for (const ms of LEGACY_MILESTONES) {
    if (!unlocked.has(ms.id) && ms.check(career)) {
      unlocked.add(ms.id);
      newlyUnlocked.push(ms.label);
    }
  }
  career.legacyMilestones = [...unlocked];
  return newlyUnlocked;
}

/**
 * Veteran Mentorship System (inspired by Hoop Land / NBA 2K):
 * Pair your player with a veteran teammate (age >= 27 or highest OVR teammate) for 1.5x training boost!
 */
export function getAvailableMentors(career: CareerState): Array<{
  id: string;
  name: string;
  number: number;
  position: string;
  ovr: number;
  specialty: SkillKey;
  specialtyLabel: string;
}> {
  const specMap: Record<string, { key: SkillKey; label: string }> = {
    PG: { key: 'passing', label: 'Pase y Visión (+50% entreno)' },
    SG: { key: 'threePoint', label: 'Triple 6,75m (+50% entreno)' },
    SF: { key: 'finishing', label: 'Finalización (+50% entreno)' },
    PF: { key: 'defense', label: 'Defensa y Tapones (+50% entreno)' },
    C: { key: 'defense', label: 'Pintura y Bloqueos (+50% entreno)' },
  };
  return (career.roster ?? [])
    .slice(0, 4)
    .map((m) => {
      const sp = specMap[m.position] ?? { key: 'handling' as SkillKey, label: 'Manejo (+50% entreno)' };
      return {
        id: m.id,
        name: m.name,
        number: m.number,
        position: m.position,
        ovr: m.ovr,
        specialty: sp.key,
        specialtyLabel: sp.label,
      };
    });
}

export function selectVeteranMentor(career: CareerState, mentorId: string): { ok: boolean; message: string } {
  const mentors = getAvailableMentors(career);
  const chosen = mentors.find((m) => m.id === mentorId);
  if (!chosen) return { ok: false, message: 'Mentor no disponible en la plantilla actual.' };
  career.mentorId = chosen.id;
  career.player.relationships.teammates = clamp(career.player.relationships.teammates + 6, 0, 100);
  return {
    ok: true,
    message: `${chosen.name} (#${chosen.number}) es ahora tu Mentor Veterano: ${chosen.specialtyLabel}.`,
  };
}

export function getMentorTrainingMultiplier(career: CareerState, skill: SkillKey): number {
  if (!career.mentorId) return 1.0;
  const mentor = getAvailableMentors(career).find((m) => m.id === career.mentorId);
  if (!mentor) return 1.0;
  return mentor.specialty === skill ? 1.5 : 1.15;
}

/**
 * Personal Head-to-Head Nemesis Rivalries in your active league!
 */
export function getLeagueNemesisList(career: CareerState): NemesisProfile[] {
  const stars = career.rivalStars ?? [];
  const samePos = stars.filter((s) => s.position === career.player.position);
  const picked = (samePos.length >= 2 ? samePos : stars).slice(0, 2);
  career.nemesisIds = picked.map((p) => p.id);
  return picked.map((s) => ({
    id: s.id,
    name: s.name,
    teamId: s.teamId,
    teamName: getTeamInCareer(career, s.teamId).team.name,
    position: s.position,
    ppg: Number((s.points / Math.max(1, s.gamesPlayed)).toFixed(1)) || Math.round(s.ovr * 0.24),
    ovr: s.ovr,
  }));
}

export function getActiveNemesisForOpponent(career: CareerState, opponentTeamId: string): NemesisProfile | null {
  return getLeagueNemesisList(career).find((n) => n.teamId === opponentTeamId) ?? null;
}

/**
 * Live Season Awards Race (MVP, DPOY, ROY, 6MOTY) updated every round!
 */
export function getSeasonAwardsRace(career: CareerState): AwardRaceRow[] {
  const g = Math.max(1, career.seasonStats.gamesPlayed);
  const ppg = career.seasonStats.points / g;
  const apg = career.seasonStats.assists / g;
  const defPerGame = (career.seasonStats.steals + career.seasonStats.blocks) / g;
  const avgRating = career.seasonStats.ratingSum / g;
  const topRival = [...(career.rivalStars ?? [])].sort((a, b) => b.mvpPoints - a.mvpPoints)[0];
  const rivalPpg = topRival ? topRival.points / Math.max(1, topRival.gamesPlayed) : 18;
  const rivalApg = topRival ? topRival.assists / Math.max(1, topRival.gamesPlayed) : 4;
  const heroMvpScore = ppg * 1.15 + apg * 1.4 + avgRating * 2.2;
  const rivalMvpScore = rivalPpg * 1.15 + rivalApg * 1.4 + 16.5;

  const mvpRank = heroMvpScore >= rivalMvpScore ? 1 : heroMvpScore >= rivalMvpScore * 0.85 ? 2 : 4;
  const dpoyRank = defPerGame >= 1.8 ? 1 : defPerGame >= 1.0 ? 2 : 5;
  const royRank = career.season === 1 ? (avgRating >= 7.2 ? 1 : 2) : 0;
  const sixthRank = career.player.role === 'Sexto Hombre' ? (ppg >= 10 ? 1 : 2) : 0;

  return [
    {
      award: 'MVP',
      title: 'MVP de la Temporada',
      leader: mvpRank === 1 ? `${career.player.name} (TÚ)` : topRival?.name ?? 'Estrella Rival',
      heroRank: mvpRank,
      heroNote: `${ppg.toFixed(1)} PPG · ${apg.toFixed(1)} APG · Nota ${avgRating.toFixed(1)}`,
    },
    {
      award: 'DPOY',
      title: 'Mejor Defensor (DPOY)',
      leader: dpoyRank === 1 ? `${career.player.name} (TÚ)` : 'Walter Tavares / Élite Def.',
      heroRank: dpoyRank,
      heroNote: `${defPerGame.toFixed(1)} Robos+Tapones por partido`,
    },
    {
      award: 'ROY',
      title: 'Rookie del Año (ROY)',
      leader: career.season === 1 && royRank === 1 ? `${career.player.name} (TÚ)` : 'Joven Promesa de Liga',
      heroRank: royRank,
      heroNote: career.season === 1 ? 'Elegible en tu temporada de debut' : 'Ya eres veterano (Temp. 2+)',
    },
    {
      award: '6MOTY',
      title: 'Mejor Sexto Hombre',
      leader: sixthRank === 1 ? `${career.player.name} (TÚ)` : 'Revulsivo de Banquillo',
      heroRank: sixthRank,
      heroNote: career.player.role === 'Sexto Hombre' ? 'Liderando la segunda unidad' : `Rol actual: ${career.player.role}`,
    },
  ];
}

/**
 * Records end-of-season Award Gala trophies when a season wraps up.
 */
export function recordSeasonAwardsGala(career: CareerState): string[] {
  const league = getActiveLeague(career);
  const { team } = getTeamInCareer(career, career.teamId);
  const race = getSeasonAwardsRace(career);
  const heroAwards: string[] = [];
  for (const row of race) {
    if (row.heroRank === 1) {
      heroAwards.push(row.award);
    }
  }
  const history = career.seasonAwardsHistory ?? [];
  history.push({
    season: career.season,
    leagueName: league.shortName,
    mvp: race[0].leader,
    dpoy: race[1].leader,
    roy: race[2].leader,
    sixthMan: race[3].leader,
    heroAwards,
  });
  career.seasonAwardsHistory = history;
  for (const aw of heroAwards) {
    if (aw === 'MVP') continue; // MVP already awarded in career.ts
    career.trophies.push({
      season: career.season,
      title: `${aw} · ${league.shortName}`,
      leagueName: league.name,
      teamName: team.name,
    });
  }
  return heroAwards;
}

/**
 * Custom Signature Shoe Designer (unlocked at 72+ OVR or 5,000+ followers):
 * Renders live on the player's 3D Rocketbox sneakers and pays royalties every game!
 */
export function createSignatureShoe(
  career: CareerState,
  params: { name: string; brand: string; primaryColor: string; accentColor: string },
): { ok: boolean; message: string } {
  if (career.player.ovr < 70 && career.player.followers < 4000) {
    return {
      ok: false,
      message: 'Necesitas al menos 70 OVR o 4.000 seguidores para firmar tu propia línea de zapatillas.',
    };
  }
  const cleanName = params.name.trim() || `${career.player.name.split(' ').slice(-1)[0]} Air 1`;
  const royaltyPerGame = Math.round(180 + career.player.ovr * 4 + Math.min(900, career.player.followers / 40));
  career.signatureShoe = {
    name: cleanName,
    brand: params.brand,
    primaryColor: params.primaryColor,
    accentColor: params.accentColor,
    royaltyPerGame,
    pairsSold: 1200,
  };
  career.visualGear = {
    shoePrimary: params.primaryColor,
    shoeAccent: params.accentColor,
    sleeveColor: career.visualGear?.sleeveColor ?? '#141821',
    headbandColor: career.visualGear?.headbandColor ?? career.player.appearance.headbandColor,
  };
  syncLegacyMilestones(career);
  return {
    ok: true,
    message: `¡Línea "${cleanName}" (${params.brand}) lanzada! Ya las llevas puestas en 3D (+$${royaltyPerGame}/partido en regalías).`,
  };
}

export function updateVisualGear(
  career: CareerState,
  gear: { shoePrimary: string; shoeAccent: string; sleeveColor: string | null; headbandColor: string | null },
): void {
  career.visualGear = { ...gear };
  career.player.appearance.headbandColor = gear.headbandColor;
  if (career.signatureShoe) {
    career.signatureShoe.primaryColor = gear.shoePrimary;
    career.signatureShoe.accentColor = gear.shoeAccent;
  }
}
