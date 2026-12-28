import type { BadgeDef, InvestmentDef } from '../types/game.ts';

export const BADGE_DEFS: BadgeDef[] = [
  {
    id: 'sniper_675',
    name: 'Francotirador 6,75',
    description: 'Tu mecánica exterior aterroriza a las defensas rivales.',
    bonusText: '+8% precisión en triples',
    requirementText: 'Anota 6 triples en una temporada',
  },
  {
    id: 'floor_general',
    name: 'Director de Juego',
    description: 'Ves el pase antes de que el defensor gire la cabeza.',
    bonusText: 'Menor riesgo de pase interceptado',
    requirementText: 'Reparte 25 asistencias en carrera',
  },
  {
    id: 'aerial_finisher',
    name: 'Finalizador Aéreo',
    description: 'Vuelas por encima del aro en contraataques y alley-oops.',
    bonusText: 'Mayor rango de entrada a mate',
    requirementText: 'Consigue 4 mates o alley-oops en temporada',
  },
  {
    id: 'lockdown_wall',
    name: 'Cerrojo Defensivo',
    description: 'Intimidas cada penetración y cierras la pintura.',
    bonusText: '+12% ventana verde en Defensa Clave',
    requirementText: 'Suma 8 robos/tapones en carrera',
  },
  {
    id: 'clutch_gene',
    name: 'Gen Clutch',
    description: 'Cuando el reloj agoniza, tu pulso ni tiembla.',
    bonusText: '+12% precisión en el 4.º cuarto y Buzzer Beaters',
    requirementText: 'Anota 3 jugadas decisivas (Clutch) en temporada',
  },
  {
    id: 'iron_man',
    name: 'Hombre de Hierro',
    description: 'Físico profesional a prueba de calendarios exigentes.',
    bonusText: '-4% gasto de energía por partido',
    requirementText: 'Disputa 10 partidos oficiales',
  },
];

export const INVESTMENTS: InvestmentDef[] = [
  {
    id: 'inv_campus',
    name: 'Campus de Baloncesto de Verano',
    sector: 'Formación Deportiva',
    cost: 1600,
    baseReturnPerGame: 140,
    volatility: 0.15,
    fanBonusPerGame: 1,
    description: 'Campus juvenil con tu nombre. Genera ingresos estables y dispara tu cariño entre la afición.',
  },
  {
    id: 'inv_index_fund',
    name: 'Cartera Indexada Global',
    sector: 'Finanzas',
    cost: 4200,
    baseReturnPerGame: 360,
    volatility: 0.35,
    description: 'Dividendos reales que fluctúan con el mercado entre jornadas y revalorizan tu patrimonio.',
  },
  {
    id: 'inv_training_center',
    name: 'Centro de Alto Rendimiento',
    sector: 'Inmobiliaria Deportiva',
    cost: 9500,
    baseReturnPerGame: 820,
    volatility: 0.12,
    description: 'Pistas cubiertas y gimnasio de alquiler profesional en tu ciudad. Flujo de caja sólido.',
  },
  {
    id: 'inv_streetwear',
    name: 'Marca Propia de Ropa Urbana',
    sector: 'Moda y Cultura Basket',
    cost: 18500,
    baseReturnPerGame: 1750,
    volatility: 0.45,
    fanBonusPerGame: 2,
    description: 'Sudaderas y camisetas inspiradas en el baloncesto callejero. Alta rentabilidad y explosión de seguidores.',
  },
];

export const NATIONAL_TEAMS = [
  { name: 'Francia', short: 'FRA', primaryColor: '#194596', secondaryColor: '#f4efe6', rating: 86 },
  { name: 'Serbia', short: 'SRB', primaryColor: '#b8252a', secondaryColor: '#1d3666', rating: 88 },
  { name: 'Estados Unidos', short: 'USA', primaryColor: '#142b5c', secondaryColor: '#d93636', rating: 93 },
  { name: 'Alemania', short: 'GER', primaryColor: '#181b21', secondaryColor: '#e6b325', rating: 87 },
  { name: 'Grecia', short: 'GRE', primaryColor: '#1565b8', secondaryColor: '#f4efe6', rating: 84 },
];
