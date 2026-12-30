import type { CareerState, PlayKind, ShotChartPoint, Vec2 } from '../types/game.ts';
import { HOOP_POS, clamp, dist2D } from '../engine/math.ts';

export type CourtZoneId = 'paint' | 'left_corner' | 'right_corner' | 'left_wing' | 'right_wing' | 'top_key';

export interface HotZoneStat {
  id: CourtZoneId;
  label: string;
  made: number;
  attempted: number;
  pct: number;
  isHot: boolean;
}

export interface DailyClutchChallenge {
  dateKey: string;
  title: string;
  subtitle: string;
  arenaName: string;
  homeName: string;
  homeShort: string;
  homeColor: string;
  awayColor: string;
  oppName: string;
  oppShort: string;
  homeScore: number;
  awayScore: number;
  playKind: PlayKind;
  rewardCash: number;
}

export function classifyCourtZone(pos: Vec2): CourtZoneId {
  const d = dist2D(pos, { x: HOOP_POS.x, y: HOOP_POS.y });
  if (d < 4.1) return 'paint';
  if (pos.y < 4.1) return pos.x < 0 ? 'left_corner' : 'right_corner';
  if (Math.abs(pos.x) < 2.5) return 'top_key';
  return pos.x < 0 ? 'left_wing' : 'right_wing';
}

/**
 * Analyzes the player's real shot chart to identify Hot Zones (>=50% FG on 2+ attempts),
 * granting a genuine +8% shooting confidence boost when firing from their favorite spots!
 */
export function computeHotZones(shotChart: ShotChartPoint[]): HotZoneStat[] {
  const labels: Record<CourtZoneId, string> = {
    paint: 'Pintura',
    left_corner: 'Esquina Izq.',
    right_corner: 'Esquina Der.',
    left_wing: 'Ala Izquierda',
    right_wing: 'Ala Derecha',
    top_key: 'Cabecera 6,75',
  };
  const tally: Record<CourtZoneId, { m: number; a: number }> = {
    paint: { m: 0, a: 0 },
    left_corner: { m: 0, a: 0 },
    right_corner: { m: 0, a: 0 },
    left_wing: { m: 0, a: 0 },
    right_wing: { m: 0, a: 0 },
    top_key: { m: 0, a: 0 },
  };
  for (const s of shotChart) {
    const z = classifyCourtZone({ x: s.x, y: s.y });
    tally[z].a += 1;
    if (s.made) tally[z].m += 1;
  }
  return (Object.keys(tally) as CourtZoneId[]).map((id) => {
    const { m, a } = tally[id];
    const pct = a > 0 ? Math.round((m / a) * 100) : 0;
    return { id, label: labels[id], made: m, attempted: a, pct, isHot: a >= 2 && pct >= 50 };
  });
}

export function isPointInHotZone(shotChart: ShotChartPoint[], pos: Vec2): boolean {
  const zoneId = classifyCourtZone(pos);
  const zones = computeHotZones(shotChart);
  return zones.some((z) => z.id === zoneId && z.isHot);
}

/**
 * Ensures recordBook, duoChemistry, jerseySwaps & shotStyle exist cleanly on any career (legacy saves included).
 */
export function ensureLivingWorldState(career: CareerState): void {
  if (!career.shotStyle) career.shotStyle = 'classic';
  if (!career.matchFormat) career.matchFormat = 'score_hero_chain';
  if (!career.duoChemistry) career.duoChemistry = {};
  if (!career.jerseySwaps) career.jerseySwaps = [];
  if (!career.recordBook) {
    career.recordBook = {
      singleGamePoints: { value: 38, holder: 'Leyenda de la Liga', season: 0 },
      singleGameThrees: { value: 7, holder: 'Francotirador Histórico', season: 0 },
      singleGameAssists: { value: 11, holder: 'Mago del Pase', season: 0 },
    };
  }
  for (const mate of career.roster) {
    if (career.duoChemistry[mate.id] === undefined) {
      career.duoChemistry[mate.id] = 35;
    }
  }
}

/**
 * Updates Dynamic Duo chemistry & League Record Book after a match, returning any headlines unlocked!
 */
export function updateLivingWorldAfterMatch(
  career: CareerState,
  box: { points: number; threeMade: number; assists: number },
  oppStarName: string,
  oppTeamName: string,
  oppColor: string,
): string[] {
  ensureLivingWorldState(career);
  const headlines: string[] = [];
  const rb = career.recordBook!;

  if (box.points > rb.singleGamePoints.value) {
    rb.singleGamePoints = { value: box.points, holder: career.player.name, season: career.season };
    career.player.followers += 3500;
    headlines.push(`🏆 ¡RÉCORD HISTÓRICO! ${career.player.name} anota ${box.points} PTS en un partido.`);
  }
  if (box.threeMade > rb.singleGameThrees.value) {
    rb.singleGameThrees = { value: box.threeMade, holder: career.player.name, season: career.season };
    career.player.followers += 2200;
    headlines.push(`🎯 ¡RÉCORD DE TRIPLES! ${box.threeMade} triples en una sola noche.`);
  }
  if (box.assists > rb.singleGameAssists.value) {
    rb.singleGameAssists = { value: box.assists, holder: career.player.name, season: career.season };
    career.player.followers += 2000;
    headlines.push(`⚡ ¡RÉCORD DE ASISTENCIAS! ${box.assists} pases de canasta en el partido.`);
  }

  // Grow Dynamic Duo chemistry with your top co-star in the locker room
  if (career.roster.length > 0 && (box.assists >= 1 || box.points >= 12)) {
    const coStar = career.roster[0];
    const prev = career.duoChemistry![coStar.id] ?? 35;
    const next = clamp(prev + 6 + box.assists * 3, 0, 100);
    career.duoChemistry![coStar.id] = next;
    if (prev < 65 && next >= 65) {
      headlines.push(`🤝 ¡DÚO DINÁMICO DESBLOQUEADO! ${career.player.name} & ${coStar.name} son imparables en pista.`);
    }
  }

  // Unlock memorable Jersey Swap if you dropped 18+ pts or 5+ ast against a rival star!
  if ((box.points >= 18 || box.assists >= 5) && !career.jerseySwaps!.some((j) => j.playerName === oppStarName)) {
    career.jerseySwaps!.unshift({
      playerName: oppStarName,
      teamName: oppTeamName,
      teamColor: oppColor,
      number: (oppStarName.length * 7) % 34 + 1,
      season: career.season,
    });
    if (career.jerseySwaps!.length > 12) career.jerseySwaps!.pop();
    headlines.push(`👕 Intercambio de camiseta tras el partido con ${oppStarName} (${oppTeamName}).`);
  }

  return headlines;
}

export function getActiveDynamicDuo(career: CareerState): { mateName: string; mateNumber: number; level: number; nickname: string } | null {
  ensureLivingWorldState(career);
  let bestId: string | null = null;
  let bestVal = 0;
  for (const mate of career.roster) {
    const val = career.duoChemistry?.[mate.id] ?? 0;
    if (val > bestVal) {
      bestVal = val;
      bestId = mate.id;
    }
  }
  if (!bestId || bestVal < 65) return null;
  const mate = career.roster.find((m) => m.id === bestId);
  if (!mate) return null;
  const nickname =
    bestVal >= 90
      ? 'Dúo Legendario (Hall of Fame)'
      : bestVal >= 78
        ? 'Conexión Eléctrica'
        : 'Dúo Dinámico';
  return { mateName: mate.name, mateNumber: mate.number, level: bestVal, nickname };
}

/**
 * Deterministic Daily Clutch Challenge ("Momento Histórico del Día") seeded by YYYY-MM-DD
 * so every player worldwide gets the exact same legendary scenario each day!
 */
export function getDailyClutchChallenge(date = new Date()): DailyClutchChallenge {
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }

  const scenarios: Array<Omit<DailyClutchChallenge, 'dateKey'>> = [
    {
      title: 'Reto Diario · El Milagro del Palau',
      subtitle: 'Final Europea · 5,2 segundos · 2 abajo · Pizarra ATO',
      arenaName: 'PALAU CLUTCH ARENA',
      homeName: 'BC Catalunya',
      homeShort: 'CAT',
      homeColor: '#1d4ed8',
      awayColor: '#e11d48',
      oppName: 'Atenas Greens',
      oppShort: 'ATE',
      homeScore: 84,
      awayScore: 86,
      playKind: 'ato_inbound',
      rewardCash: 1500,
    },
    {
      title: 'Reto Diario · Game 7 en el Garden',
      subtitle: 'Finales NBA · Empate a 108 · Última posesión',
      arenaName: 'BOSTON WORLD GARDEN',
      homeName: 'Boston Clovers',
      homeShort: 'BOS',
      homeColor: '#15803d',
      awayColor: '#7e22ce',
      oppName: 'LA Royals',
      oppShort: 'LAR',
      homeScore: 108,
      awayScore: 108,
      playKind: 'clutch_buzzer',
      rewardCash: 1800,
    },
    {
      title: 'Reto Diario · Infierno en Belgrado',
      subtitle: 'Derbi Balcánico · 1 abajo · Poste Bajo Decisivo',
      arenaName: 'BELGRADE ARENA',
      homeName: 'Belgrado Black',
      homeShort: 'BEL',
      homeColor: '#18181b',
      awayColor: '#dc2626',
      oppName: 'Estrella Roja',
      oppShort: 'CZV',
      homeScore: 79,
      awayScore: 80,
      playKind: 'post_up_fade',
      rewardCash: 1600,
    },
    {
      title: 'Reto Diario · Noche de Alley-Oop',
      subtitle: 'Semifinal FIBA · 2 abajo · Conexión Aérea al límite',
      arenaName: 'FIBA WORLD ARENA',
      homeName: 'Selección Local',
      homeShort: 'LOC',
      homeColor: '#dc2626',
      awayColor: '#1e3a8a',
      oppName: 'USA Stars',
      oppShort: 'USA',
      homeScore: 91,
      awayScore: 93,
      playKind: 'alley_oop',
      rewardCash: 2000,
    },
  ];

  const picked = scenarios[hash % scenarios.length];
  return { dateKey, ...picked };
}

export function isDailyChallengeCompletedToday(): boolean {
  try {
    const key = getDailyClutchChallenge().dateKey;
    return localStorage.getItem('court_hero_daily_done') === key;
  } catch {
    return false;
  }
}

export function markDailyChallengeCompletedToday(): void {
  try {
    const key = getDailyClutchChallenge().dateKey;
    localStorage.setItem('court_hero_daily_done', key);
  } catch {
    // ignore storage errors
  }
}
