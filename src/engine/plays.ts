import type {
  CourtActor,
  LeagueConfig,
  PlayKind,
  PlayScenario,
  PlayerProfile,
  Team,
  TeammateProfile,
} from '../types/game.ts';
import { clamp } from './math.ts';

const TEAMMATE_NAMES = [
  'Navarro', 'Rudy', 'Garuba', 'Llull', 'Abrines', 'Aldama', 'Pradilla',
  'Mirotic', 'Tavares', 'Campazzo', 'Brizuela', 'Parra', 'Núñez', 'Sima',
];
const DEFENDER_NAMES = [
  'Kovacs', 'Miller', 'Diop', 'Carter', 'Vukcevic', 'Brooks', 'Ndiaye',
  'Mekel', 'Grant', 'Hayes', 'Baldwin', 'Lessort', 'Punter', 'Okobo',
];
const SKIN_TONES = ['#f1c7a4', '#d89d72', '#a86b42', '#734427', '#e5b38c'];
const HAIR_COLORS = ['#1d1917', '#3d281a', '#5c4028', '#111216', '#7a5a36'];

function pick<T>(arr: T[], idx: number): T {
  return arr[Math.abs(Math.floor(idx)) % arr.length];
}

function makeActor(params: {
  id: string;
  name: string;
  number: number;
  team: 'offense' | 'defense';
  isHero: boolean;
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  secondaryX?: number;
  secondaryY?: number;
  hasBall?: boolean;
  pose?: CourtActor['pose'];
  jerseyColor: string;
  accentColor: string;
  skinTone?: string;
  hairColor?: string;
  headbandColor?: string | null;
  position?: PlayerProfile['position'];
  speed?: number;
  cutDelay?: number;
  skillRating?: number;
}): CourtActor {
  return {
    id: params.id,
    name: params.name,
    number: params.number,
    team: params.team,
    isHero: params.isHero,
    pos: { x: params.x, y: params.y },
    vel: { x: 0, y: 0 },
    targetPos: { x: params.targetX ?? params.x, y: params.targetY ?? params.y },
    secondaryTarget:
      params.secondaryX !== undefined && params.secondaryY !== undefined
        ? { x: params.secondaryX, y: params.secondaryY }
        : undefined,
    z: 0,
    vz: 0,
    facing: params.x > 0.2 ? -1 : 1,
    hasBall: Boolean(params.hasBall),
    pose: params.pose ?? (params.hasBall ? 'dribble' : params.team === 'defense' ? 'defend' : 'idle'),
    poseTimer: 0,
    skinTone: params.skinTone ?? pick(SKIN_TONES, params.number + 1),
    hairColor: params.hairColor ?? pick(HAIR_COLORS, params.number + 3),
    headbandColor: params.headbandColor ?? null,
    jerseyColor: params.jerseyColor,
    accentColor: params.accentColor,
    position: params.position,
    speed: params.speed ?? 3.6,
    cutDelay: params.cutDelay ?? 0.25,
    skillRating: params.skillRating ?? 72,
  };
}

/**
 * Generates an ordered deck of 6 diverse, realistic basketball moments across 4 quarters,
 * populated with your actual club teammates from `roster`.
 */
export function buildMatchPlayPlan(
  player: PlayerProfile,
  team: Team,
  opponent: Team,
  league: LeagueConfig,
  seedOffset = 0,
  roster?: TeammateProfile[],
): PlayScenario[] {
  const pos = player.position;
  const positionPools: Record<PlayerProfile['position'], PlayKind[]> = {
    PG: ['pick_and_roll', 'ato_inbound', 'give_and_go', 'spain_swing', 'fast_break', 'alley_oop', 'defense_stop', 'corner_three'],
    SG: ['corner_three', 'ato_inbound', 'give_and_go', 'spain_swing', 'fast_break', 'iso_drive', 'defense_stop', 'free_throw'],
    SF: ['fast_break', 'post_up_fade', 'ato_inbound', 'give_and_go', 'alley_oop', 'iso_drive', 'defense_stop', 'corner_three'],
    PF: ['post_up_fade', 'pick_and_roll', 'alley_oop', 'give_and_go', 'defense_stop', 'free_throw', 'fast_break', 'iso_drive'],
    C: ['post_up_fade', 'alley_oop', 'pick_and_roll', 'defense_stop', 'give_and_go', 'free_throw', 'fast_break', 'iso_drive'],
  };

  const baseOrder = positionPools[pos];
  const quarters = [1, 2, 2, 3, 4, 4];
  const clocks = [245, 315, 78, 210, 185, 8];
  const plays: PlayScenario[] = [];

  for (let i = 0; i < 6; i++) {
    const kind: PlayKind = i === 5 ? 'clutch_buzzer' : baseOrder[(i + seedOffset) % baseOrder.length];
    plays.push(
      createPlayScenario({
        index: i,
        kind,
        quarter: quarters[i],
        gameClockSec: clocks[i],
        player,
        team,
        opponent,
        league,
        seed: seedOffset * 31 + i * 17,
        roster,
      }),
    );
  }
  return plays;
}

export function createPlayScenario(params: {
  index: number;
  kind: PlayKind;
  quarter: number;
  gameClockSec: number;
  player: PlayerProfile;
  team: Team;
  opponent: Team;
  league: LeagueConfig;
  seed: number;
  roster?: TeammateProfile[];
}): PlayScenario {
  const { index, kind, quarter, gameClockSec, player, team, opponent, league, seed, roster } = params;
  const diff = league.difficultyScale;
  const chemistryFactor = 0.85 + (player.relationships.teammates / 100) * 0.32;
  const defSpeed = clamp(2.65 * diff + (opponent.rating - 65) * 0.025, 2.1, 4.3);
  const mateSpeed = clamp(3.35 * chemistryFactor, 2.75, 4.45);
  const heroSpeed = clamp(3.15 + player.skills.athleticism * 0.018, 3.2, 4.95);

  const parseRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return [128, 128, 128];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = parseRgb(team.primaryColor);
  const [r2, g2, b2] = parseRgb(opponent.primaryColor);
  const kitClash = Math.hypot(r1 - r2, g1 - g2, b1 - b2) < 145;

  const offJersey = team.primaryColor;
  const offAccent = team.secondaryColor;
  const defJersey = kitClash ? '#f2efe9' : opponent.primaryColor;
  const defAccent = kitClash ? opponent.primaryColor : opponent.secondaryColor;
  const side = seed % 2 === 0 ? 1 : -1;

  const makeHero = (
    x: number,
    y: number,
    hasBall: boolean,
    pose?: CourtActor['pose'],
    secondaryX?: number,
    secondaryY?: number,
  ) =>
    makeActor({
      id: 'hero',
      name: player.name,
      number: player.number,
      team: 'offense',
      isHero: true,
      x,
      y,
      secondaryX,
      secondaryY,
      hasBall,
      pose,
      jerseyColor: offJersey,
      accentColor: offAccent,
      skinTone: player.appearance.skinTone,
      hairColor: player.appearance.hairColor,
      headbandColor: player.appearance.headbandColor,
      position: player.position,
      speed: heroSpeed,
      skillRating: player.ovr,
    });

  const makeMate = (slot: number, x: number, y: number, tx: number, ty: number, hasBall = false) => {
    const realMate = roster && roster.length > 0 ? roster[(slot - 1) % roster.length] : null;
    const fallbackPositions: Array<PlayerProfile['position']> = ['PG', 'SG', 'SF', 'PF', 'C'];
    return makeActor({
      id: `mate_${slot}`,
      name: realMate ? realMate.name : pick(TEAMMATE_NAMES, seed + slot * 5),
      number: realMate ? realMate.number : ((slot * 7 + 4) % 45) + 1,
      team: 'offense',
      isHero: false,
      x,
      y,
      targetX: tx,
      targetY: ty,
      hasBall,
      jerseyColor: offJersey,
      accentColor: offAccent,
      skinTone: realMate?.skinTone,
      hairColor: realMate?.hairColor,
      position: realMate?.position ?? fallbackPositions[(slot + seed) % fallbackPositions.length],
      speed: mateSpeed,
      cutDelay: 0.18 + slot * 0.1,
      skillRating: realMate
        ? clamp(realMate.ovr + (player.relationships.teammates - 50) * 0.12, 58, 96)
        : clamp(team.rating + (player.relationships.teammates - 50) * 0.14, 58, 95),
    });
  };

  const makeDef = (slot: number, x: number, y: number, tx?: number, ty?: number) =>
    makeActor({
      id: `def_${slot}`,
      name: pick(DEFENDER_NAMES, seed + slot * 3),
      number: ((slot * 9 + 11) % 55) + 1,
      team: 'defense',
      isHero: false,
      x,
      y,
      targetX: tx ?? x,
      targetY: ty ?? y,
      jerseyColor: defJersey,
      accentColor: defAccent,
      speed: defSpeed,
      skillRating: opponent.rating,
    });

  switch (kind) {
    case 'give_and_go': {
      // Iconic Score! Hero wall-pass / Give & Go in authentic 5v5 spacing!
      const actors: CourtActor[] = [
        makeHero(-3.2 * side, 8.2, true, 'dribble', -0.4 * side, 2.3),
        makeMate(1, 2.4 * side, 6.2, 2.6 * side, 5.4),
        makeMate(2, -5.8 * side, 4.4, -6.5 * side, 2.5),
        makeMate(3, 6.4 * side, 2.6, 6.5 * side, 2.1),
        makeMate(4, 3.8 * side, 8.4, 4.4 * side, 7.6),
        makeDef(1, -2.0 * side, 6.7, -1.6 * side, 5.6),
        makeDef(2, 1.4 * side, 5.1, 1.8 * side, 4.5),
        makeDef(3, -1.2 * side, 3.6, -1.8 * side, 3.2),
        makeDef(4, 5.2 * side, 2.9, 5.4 * side, 2.5),
        makeDef(5, 2.9 * side, 7.2, 3.2 * side, 6.8),
      ];
      return {
        id: `play_${index}_gg`,
        kind,
        title: 'Pared y Corte · Give & Go',
        subtitle: 'Pasa al poste y corta al aro',
        instruction: `Pasa al poste alto (${actors[1].name} #${actors[1].number}): tu jugador cortará solo hacia el aro para devolverle un Alley-Oop o pase con curva.`,
        quarter,
        gameClockSec,
        shotClockSec: 12,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_gg_dunk',
          description: 'Completa la pared y remata con mate o swish',
          checkType: 'dunk_or_oop',
          achieved: false,
        },
      };
    }

    case 'spain_swing': {
      // Multi-pass Score! Hero 5-Out swing across a 5v5 defense to find the wide-open corner 3!
      const actors: CourtActor[] = [
        makeHero(-4.4 * side, 7.6, true, 'dribble', -5.4 * side, 4.8),
        makeMate(1, 0.2, 7.8, 1.2 * side, 6.9),
        makeMate(2, 5.2 * side, 5.4, 6.55 * side, 2.6),
        makeMate(3, -6.4 * side, 2.5, -6.5 * side, 2.1),
        makeMate(4, 1.6 * side, 3.8, 0.6 * side, 2.6),
        makeDef(1, -2.8 * side, 6.2, -2.2 * side, 5.6),
        makeDef(2, 0.4, 5.9, 1.2 * side, 5.3),
        makeDef(3, 3.3 * side, 4.6, 4.4 * side, 3.8),
        makeDef(4, -5.0 * side, 3.0, -5.2 * side, 2.6),
        makeDef(5, 0.9 * side, 3.2, 0.4 * side, 2.5),
      ];
      return {
        id: `play_${index}_swing`,
        kind,
        title: 'Extra-Pass · Circulación',
        subtitle: 'Mueve el balón más rápido que la defensa',
        instruction: 'Dibuja pases con curva para mover la defensa y liberar el triple en la esquina (hasta 3 pases).',
        quarter,
        gameClockSec,
        shotClockSec: 12,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 3,
        isClutch: false,
        bonusObjective: {
          id: 'obj_swing_3pt',
          description: 'Clava el triple tras mover el balón',
          checkType: 'three_pt',
          achieved: false,
        },
      };
    }

    case 'pick_and_roll': {
      const screener = makeMate(1, -0.5 * side, 6.9, 0.7 * side, 2.2);
      screener.isScreener = true;
      screener.pose = 'screen';
      screener.cutDelay = 1.05;
      const actors: CourtActor[] = [
        makeHero(-2.2 * side, 8.6, true, 'dribble', -2.8 * side, 6.5),
        screener,
        makeMate(2, 5.2 * side, 5.2, 6.5 * side, 2.8),
        makeMate(3, -6.3 * side, 3.0, -6.45 * side, 2.2),
        makeMate(4, 3.2 * side, 8.2, 4.6 * side, 6.8),
        makeDef(1, -1.6 * side, 7.1, -1.0 * side, 6.4),
        makeDef(2, 0.2 * side, 4.9, 0.4 * side, 3.6),
        makeDef(3, 4.2 * side, 4.5, 5.4 * side, 3.5),
        makeDef(4, -5.0 * side, 3.2, -5.2 * side, 2.7),
        makeDef(5, 2.4 * side, 6.8, 3.4 * side, 6.0),
      ];
      return {
        id: `play_${index}_pnr`,
        kind,
        title: 'Pick & Roll en Cabecera',
        subtitle: 'Usa el bloqueo físico y lee la ayuda',
        instruction: 'Rodea el bloqueo del pívot para frenar a tu defensor, dobla el balón al roll o lanza limpio.',
        quarter,
        gameClockSec,
        shotClockSec: 12,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_assist',
          description: 'Reparte una asistencia o encesta limpio (Swish)',
          checkType: 'assist',
          achieved: false,
        },
      };
    }

    case 'fast_break': {
      const actors: CourtActor[] = [
        makeHero(-2.8 * side, 9.6, true, 'dribble', -0.9 * side, 2.6),
        makeMate(1, 3.1 * side, 8.2, 2.0 * side, 2.4),
        makeDef(1, 0.3 * side, 5.4, -0.5 * side, 3.8),
        makeDef(2, -1.2 * side, 10.6, -0.6 * side, 6.2),
      ];
      return {
        id: `play_${index}_fb`,
        kind,
        title: 'Contraataque 2 vs 1',
        subtitle: 'Transición eléctrica',
        instruction: 'Ataca el espacio libre para entrar a mate, o dibuja el pase/alley-oop a tu compañero en carrera.',
        quarter,
        gameClockSec,
        shotClockSec: 9,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_dunk_oop',
          description: 'Culmina con mate o alley-oop',
          checkType: 'dunk_or_oop',
          achieved: false,
        },
      };
    }

    case 'alley_oop': {
      const isBig = player.position === 'C' || player.position === 'PF';
      const actors: CourtActor[] = isBig
        ? [
            makeHero(3.2 * side, 5.4, true, 'dribble', 0.4 * side, 2.0),
            makeMate(1, -3.4 * side, 5.8, -0.4 * side, 2.1),
            makeDef(1, 1.8 * side, 4.2, 1.4 * side, 3.3),
            makeDef(2, -1.4 * side, 3.8, -0.8 * side, 2.9),
          ]
        : [
            makeHero(-3.8 * side, 7.6, true, 'dribble', -1.8 * side, 5.0),
            makeMate(1, 3.8 * side, 5.6, 0.5 * side, 2.0),
            makeMate(2, -5.8 * side, 3.6, -6.5 * side, 2.2),
            makeDef(1, -2.2 * side, 6.1, -1.7 * side, 5.2),
            makeDef(2, 1.9 * side, 4.1, 0.9 * side, 3.1),
          ];
      return {
        id: `play_${index}_oop`,
        kind,
        title: 'Conexión Alley-Oop',
        subtitle: 'El corte a la espalda',
        instruction: 'Dibuja un pase bombeado hacia el aro para tu compañero que corta, o ataca tú mismo.',
        quarter,
        gameClockSec,
        shotClockSec: 10,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_oop',
          description: 'Conecta el Alley-Oop o finaliza con mate',
          checkType: 'dunk_or_oop',
          achieved: false,
        },
      };
    }

    case 'corner_three': {
      const actors: CourtActor[] = [
        makeHero(5.9 * side, 4.7, true, 'dribble', 6.5 * side, 2.5),
        makeMate(1, 0.2, 7.6, -2.4 * side, 7.1),
        makeMate(2, -4.6 * side, 4.4, -1.4 * side, 2.5),
        makeDef(1, 3.5 * side, 4.0, 4.8 * side, 4.3),
        makeDef(2, -0.2, 5.5, -1.0 * side, 4.7),
      ];
      return {
        id: `play_${index}_3pt`,
        kind,
        title: 'Triple desde el Ala',
        subtitle: 'Espacio de 6,75 m',
        instruction: 'Lanza directo al aro trazando un arco limpio antes de que cierre el defensor, o mueve el balón.',
        quarter,
        gameClockSec,
        shotClockSec: 10,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 3,
        isClutch: false,
        bonusObjective: {
          id: 'obj_3pt',
          description: 'Clava el triple desde fuera del arco',
          checkType: 'three_pt',
          achieved: false,
        },
      };
    }

    case 'iso_drive': {
      const actors: CourtActor[] = [
        makeHero(0.4 * side, 8.0, true, 'dribble', 0.2 * side, 4.0),
        makeMate(1, -5.6 * side, 3.8, -6.4 * side, 2.5),
        makeMate(2, 5.4 * side, 4.9, 6.3 * side, 3.1),
        makeDef(1, 0.2 * side, 6.2, 0.4 * side, 5.5),
        makeDef(2, -1.8 * side, 3.2, -0.8 * side, 2.6),
      ];
      return {
        id: `play_${index}_iso`,
        kind,
        title: 'Aclarado 1 vs 1',
        subtitle: 'Rompe a tu par',
        instruction: 'Arrastra hacia un lado libre para botar y superar a tu par, luego tira o entra a canasta.',
        quarter,
        gameClockSec,
        shotClockSec: 12,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_swish',
          description: 'Canasta limpia sin tocar aro (Swish) o Mate',
          checkType: 'swish',
          achieved: false,
        },
      };
    }

    case 'ato_inbound': {
      // Authentic After-Timeout (ATO) Baseline Inbound: pin-down screen frees Hero for a Catch & Shoot 3 or screener slip!
      const heroCurl = makeHero(0.45 * side, 2.95, false, 'run');
      heroCurl.targetPos = { x: 4.35 * side, y: 6.85 };
      heroCurl.cutDelay = 0.06;

      const inbounder = makeMate(1, -3.15 * side, 1.45, -2.95 * side, 2.25, true);
      inbounder.pose = 'dribble';

      const screener = makeMate(2, 1.75 * side, 4.75, 1.75 * side, 4.75, false);
      screener.isScreener = true;
      screener.pose = 'screen';
      screener.cutDelay = 2.0;
      screener.secondaryTarget = { x: 0.7 * side, y: 2.35 };

      const actors: CourtActor[] = [
        heroCurl,
        inbounder,
        screener,
        makeDef(1, 0.9 * side, 3.65, 2.35 * side, 5.6),
        makeDef(2, 1.55 * side, 3.3, 1.1 * side, 2.9),
        makeDef(3, -1.8 * side, 3.1, -1.2 * side, 2.8),
      ];
      return {
        id: `play_${index}_ato`,
        kind,
        title: 'Saque de Fondo · Pizarra ATO',
        subtitle: 'Bloqueo indirecto + Catch & Shoot',
        instruction: `Saca rápido hacia ${player.name} saliendo del bloqueo de ${screener.name} para activar ⚡ Catch & Shoot, o dobla al corte interior.`,
        quarter,
        gameClockSec,
        shotClockSec: 9,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 3,
        isClutch: quarter >= 4,
        bonusObjective: {
          id: 'obj_ato_three',
          description: 'Anota un triple limpio tras salir del bloqueo',
          checkType: 'three_pt',
          achieved: false,
        },
      };
    }

    case 'post_up_fade': {
      // Classic Low-Post isolation: Hero works the low block with weak-side corner spacer & high-post outlet!
      const actors: CourtActor[] = [
        makeHero(3.35 * side, 3.85, true, 'dribble', 1.2 * side, 2.2),
        makeMate(1, -6.1 * side, 2.85, -6.45 * side, 2.35),
        makeMate(2, -1.85 * side, 7.25, -1.1 * side, 6.2),
        makeDef(1, 2.35 * side, 3.15, 2.15 * side, 2.95),
        makeDef(2, -0.65 * side, 3.45, 0.65 * side, 2.95),
        makeDef(3, -3.9 * side, 4.9, -4.7 * side, 3.8),
      ];
      return {
        id: `play_${index}_post`,
        kind,
        title: 'Poste Bajo · Gancho / Fadeaway',
        subtitle: 'Domina la pintura o dobla fuera',
        instruction: `Recibes en el poste bajo. Usa finta [F] + fadeaway con curva o tiro a tablero, gira hacia el mate, o asiste a ${actors[1].name} en la esquina.`,
        quarter,
        gameClockSec,
        shotClockSec: 11,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 2,
        isClutch: false,
        bonusObjective: {
          id: 'obj_post_swish',
          description: 'Canasta limpia (Swish / Fadeaway) o Mate en la pintura',
          checkType: 'swish',
          achieved: false,
        },
      };
    }

    case 'free_throw': {
      const actors: CourtActor[] = [
        makeHero(0, 5.8, true, 'idle'),
        makeMate(1, -2.7, 3.5, -2.7, 3.5),
        makeMate(2, 2.7, 3.5, 2.7, 3.5),
        makeDef(1, -2.7, 2.5, -2.7, 2.5),
        makeDef(2, 2.7, 2.5, 2.7, 2.5),
      ];
      return {
        id: `play_${index}_ft`,
        kind,
        title: 'Línea de Tiros Libres',
        subtitle: 'Falta personal · Máxima concentración',
        instruction: 'Arrastra suavemente hacia el aro buscando un arco perfecto. ¡Puro tacto!',
        quarter,
        gameClockSec,
        shotClockSec: 14,
        actors,
        maxPasses: 0,
        passesMade: 0,
        pointsValue: 1,
        isClutch: quarter === 4,
        bonusObjective: {
          id: 'obj_ft_swish',
          description: '¡Solo red! (Swish)',
          checkType: 'swish',
          achieved: false,
        },
      };
    }

    case 'defense_stop': {
      const attackerStartX = 2.6 * side;
      const actors: CourtActor[] = [
        makeActor({
          id: 'hero',
          name: player.name,
          number: player.number,
          team: 'defense',
          isHero: true,
          x: 0.4 * side,
          y: 3.3,
          targetX: 0.3 * side,
          targetY: 2.5,
          pose: 'defend',
          jerseyColor: offJersey,
          accentColor: offAccent,
          skinTone: player.appearance.skinTone,
          hairColor: player.appearance.hairColor,
          headbandColor: player.appearance.headbandColor,
          speed: heroSpeed,
          skillRating: player.ovr,
        }),
        makeActor({
          id: 'opp_driver',
          name: pick(DEFENDER_NAMES, seed + 2),
          number: 23,
          team: 'offense',
          isHero: false,
          x: attackerStartX,
          y: 7.4,
          targetX: 0.5 * side,
          targetY: 2.1,
          hasBall: true,
          pose: 'dribble',
          jerseyColor: defJersey,
          accentColor: defAccent,
          speed: defSpeed * 1.1,
          skillRating: opponent.rating,
        }),
        makeActor({
          id: 'opp_wing',
          name: pick(DEFENDER_NAMES, seed + 6),
          number: 9,
          team: 'offense',
          isHero: false,
          x: -5.2 * side,
          y: 4.5,
          targetX: -5.8 * side,
          targetY: 3.2,
          pose: 'idle',
          jerseyColor: defJersey,
          accentColor: defAccent,
          speed: defSpeed,
          skillRating: opponent.rating,
        }),
      ];
      return {
        id: `play_${index}_def`,
        kind,
        title: 'Defensa Clave',
        subtitle: 'Protege el aro',
        instruction: 'El rival ataca la pintura: haz clic o toca en la pista cuando el anillo alcance la zona verde para taponar o robar.',
        quarter,
        gameClockSec,
        shotClockSec: 7,
        actors,
        maxPasses: 0,
        passesMade: 0,
        pointsValue: 2,
        isClutch: quarter >= 3,
        bonusObjective: {
          id: 'obj_def',
          description: 'Frena la penetración con tapón o robo limpio',
          checkType: 'defend_stop',
          achieved: false,
        },
      };
    }

    case 'clutch_buzzer':
    default: {
      const actors: CourtActor[] = [
        makeHero(-1.4 * side, 8.8, true, 'dribble', 0.4 * side, 2.4),
        makeMate(1, 5.2 * side, 5.8, 6.4 * side, 3.2),
        makeMate(2, -4.4 * side, 5.2, -0.7 * side, 2.3),
        makeDef(1, -0.9 * side, 7.0, -1.1 * side, 6.4),
        makeDef(2, 2.8 * side, 4.9, 4.5 * side, 4.0),
        makeDef(3, -1.8 * side, 3.7, -0.7 * side, 3.0),
      ];
      return {
        id: `play_${index}_clutch`,
        kind: 'clutch_buzzer',
        title: 'Última Posesión · Clutch Time',
        subtitle: 'El pabellón en pie · 6 segundos',
        instruction: 'El partido se decide ahora. Encuentra el tiro ganador o asiste al compañero liberado antes de la bocina.',
        quarter: 4,
        gameClockSec: 6,
        shotClockSec: 7,
        actors,
        maxPasses: 3,
        passesMade: 0,
        pointsValue: 3,
        isClutch: true,
        bonusObjective: {
          id: 'obj_clutch',
          description: 'Anota o asiste en la jugada decisiva',
          checkType: 'score_play',
          achieved: false,
        },
      };
    }
  }
}
