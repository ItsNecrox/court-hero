import type { FamilyStage, HousingTier, PlayKind, PressConferencePrompt } from '../types/game.ts';

export interface HousingDef {
  tier: HousingTier;
  name: string;
  cost: number;
  energyBonus: number;
  moraleBonus: number;
  description: string;
}

export const HOUSING_DEFS: HousingDef[] = [
  {
    tier: 'shared_flat',
    name: 'Piso Compartido de Canterano',
    cost: 0,
    energyBonus: 0,
    moraleBonus: 0,
    description: 'Alojamiento modesto cerca del pabellón. Cumple para tus primeros pasos.',
  },
  {
    tier: 'city_penthouse',
    name: 'Ático Céntrico con Gimnasio',
    cost: 4200,
    energyBonus: 4,
    moraleBonus: 4,
    description: 'Descanso profesional, vistas a la ciudad y espacio para recuperación privada.',
  },
  {
    tier: 'luxury_villa',
    name: 'Villa Privada con Media Pista',
    cost: 16500,
    energyBonus: 8,
    moraleBonus: 8,
    description: 'Residencia de superestrella con pista propia, sauna y estabilidad familiar total.',
  },
];

export const FAMILY_STAGE_META: Record<
  FamilyStage,
  { label: string; nextLabel: string | null; nextCost: number; minPartner: number; moralePerGame: number }
> = {
  single: {
    label: 'Soltero / Enfocado en pista',
    nextLabel: 'Formalizar Noviazgo',
    nextCost: 450,
    minPartner: 58,
    moralePerGame: 0,
  },
  dating: {
    label: 'En pareja estable',
    nextLabel: 'Pedir Matrimonio / Compromiso',
    nextCost: 2200,
    minPartner: 75,
    moralePerGame: 1,
  },
  engaged: {
    label: 'Prometido · Hogar en común',
    nextLabel: 'Boda y Formar Familia',
    nextCost: 6500,
    minPartner: 85,
    moralePerGame: 2,
  },
  family: {
    label: 'Familia formada · Legado en casa',
    nextLabel: null,
    nextCost: 0,
    minPartner: 0,
    moralePerGame: 3,
  },
};

/** Historic basketball rivalries (unordered pairs of team IDs) */
export const HISTORIC_RIVALRIES: Array<[string, string]> = [
  ['acb_mad', 'acb_bar'],
  ['el_rmc', 'el_bar'],
  ['el_pao', 'el_oly'],
  ['gr_pao', 'gr_oly'],
  ['nba_bos', 'nba_la'],
  ['nba_ny', 'nba_mia'],
  ['aba_par', 'aba_czv'],
  ['ar_boc', 'ar_obr'],
  ['tr_fen', 'tr_efe'],
  ['it_mil', 'it_vir'],
  ['de_bay', 'de_alb'],
  ['lt_zal', 'lt_ryt'],
];

export function isHistoricRivalry(teamA: string, teamB: string): boolean {
  return HISTORIC_RIVALRIES.some(
    ([a, b]) => (a === teamA && b === teamB) || (a === teamB && b === teamA),
  );
}

export interface CoachPlayOption {
  kind: PlayKind;
  name: string;
  tag: string;
  desc: string;
}

export const COACH_PLAYBOOK_OPTIONS: CoachPlayOption[] = [
  {
    kind: 'pick_and_roll',
    name: 'Pick & Roll Central',
    tag: '2 opciones: pase al roll o tiro',
    desc: 'Tu pívot pone bloqueo alto. Lee la ayuda: dobla al corte interior o levántate tras bote.',
  },
  {
    kind: 'corner_three',
    name: 'Sistema Floppy · Triple Esquina',
    tag: '+3 PTS · Tiro abierto',
    desc: 'Salida tras doble bloqueo indirecto hacia el perímetro para clavar el triple decisivo.',
  },
  {
    kind: 'alley_oop',
    name: 'Pizarra de Fondo · Alley-Oop',
    tag: 'Espectacular · Alta eficacia',
    desc: 'Pase bombeado por encima de la defensa al compañero que vuela hacia el aro.',
  },
  {
    kind: 'iso_drive',
    name: 'Aclarado 1 vs 1 (ISO)',
    tag: 'Finta [F] + ataque al aro',
    desc: 'Todos abiertos en las esquinas. Usa una finta de tiro para hacer saltar al rival o penetra.',
  },
  {
    kind: 'ato_inbound',
    name: 'Saque de Fondo · Pizarra ATO',
    tag: 'Bloqueo indirecto + Catch & Shoot',
    desc: 'Saque tras tiempo muerto: sal del bloqueo indirecto en el codo para recibir y tirar al instante.',
  },
  {
    kind: 'post_up_fade',
    name: 'Poste Bajo · Gancho / Fadeaway',
    tag: 'Tiro a tablero o pase a esquina',
    desc: 'Recibes en el poste bajo. Usa finta + fadeaway con curva, gira al mate o dobla a la esquina si llega ayuda.',
  },
];

export function buildPressConferencePrompt(params: {
  playerName: string;
  teamName: string;
  oppName: string;
  myScore: number;
  oppScore: number;
  points: number;
  assists: number;
  won: boolean;
  isDerby: boolean;
}): PressConferencePrompt {
  const { playerName, teamName, oppName, myScore, oppScore, points, assists, won, isDerby } = params;
  const scoreStr = `${myScore}-${oppScore}`;

  if (isDerby) {
    return {
      matchSummary: `DERBI: ${teamName} ${scoreStr} ${oppName} (${points} PTS, ${assists} AST)`,
      isWin: won,
      isDerby: true,
      reporter: 'Elena Márquez · Zona Mixta TV',
      question: won
        ? `¡Victoria eléctrica en el derbi ante ${oppName} con ${points} puntos tuyos! ¿Sientes que hoy habéis mandado un mensaje a toda la liga?`
        : `Derrota dura en el derbi frente a ${oppName} (${scoreStr}). La grada está tocada, ¿qué autocrítica haces tras el choque?`,
      choices: [
        {
          id: 'press_humble',
          tone: 'Líder de equipo',
          quote: '«Un derbi se gana desde la defensa y el vestuario. El mérito es de mis compañeros y del míster.»',
          effects: { coach: 6, teammates: 7, fans: 4, morale: 4, followers: 650 },
          headline: `${playerName} apela al grupo tras el derbi ante ${oppName}: "El mérito es del vestuario".`,
        },
        {
          id: 'press_bold',
          tone: 'Declaración viral 🔥',
          quote: won
            ? `«Esta ciudad tiene un solo dueño y hoy lo hemos dejado claro en la pista. Que tomen nota.»`
            : `«Hoy se nos escapó por detalles, pero en la vuelta les vamos a pasar por encima. Apuntadlo.»`,
          effects: { coach: -3, teammates: 3, fans: 10, agent: 5, followers: 2200 },
          headline: `INCENDIO EN RUEDA DE PRENSA: ${playerName} enciende el derbi ante ${oppName} y dispara las redes.`,
        },
        {
          id: 'press_tactical',
          tone: 'Analítico y frío',
          quote: '«Hemos leído bien los bloqueos pero debemos cuidar mejor el balón en los últimos dos minutos.»',
          effects: { coach: 8, teammates: 2, agent: 3, morale: 2, followers: 400 },
          headline: `${playerName} analiza el derbi con madurez de veterano y se gana el elogio del cuerpo técnico.`,
        },
      ],
    };
  }

  return {
    matchSummary: `${teamName} ${scoreStr} ${oppName} (${points} PTS, ${assists} AST)`,
    isWin: won,
    isDerby: false,
    reporter: 'Carlos Pardo · Global Hoops Radio',
    question: won
      ? `Gran actuación con ${points} PTS y ${assists} AST para tumbar a ${oppName}. Los ojeadores hablan de ti, ¿dónde ves tu techo esta temporada?`
      : `Pese a tus ${points} puntos no bastó contra ${oppName}. ¿Crees que el equipo necesita un cambio táctico o más protagonismo para ti?`,
    choices: [
      {
        id: 'press_team',
        tone: 'Comprometido',
        quote: '«No pienso en estadísticas individuales. Trabajo cada día para ayudar a este club a pelear por títulos.»',
        effects: { coach: 6, teammates: 6, fans: 5, morale: 3, followers: 550 },
        headline: `${playerName} prioriza el colectivo tras sumar ${points} puntos frente a ${oppName}.`,
      },
      {
        id: 'press_ambitious',
        tone: 'Ambición máxima',
        quote: '«Juego para ser el mejor de la pista cada noche. Si me dan el balón al final, voy a decidir.»',
        effects: { coach: -2, fans: 8, agent: 7, morale: 5, followers: 1650 },
        headline: `"Si me dan el balón al final, voy a decidir": la ambición de ${playerName} enamora a los ojeadores.`,
      },
      {
        id: 'press_fans',
        tone: 'Guiño a la grada',
        quote: '«Escuchar a nuestra afición empujando así te da piernas cuando el físico no llega. Esto va por ellos.»',
        effects: { fans: 9, teammates: 3, morale: 4, followers: 1200 },
        headline: `${playerName} se rinde a su afición tras el duelo contra ${oppName}.`,
      },
    ],
  };
}
