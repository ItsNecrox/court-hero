import type { LeagueConfig, Position, Team } from '../types/game.ts';

export interface CountryConfig {
  id: string;
  name: string;
  flag: string;
  region: 'Europa' | 'América' | 'Asia-Oceanía';
  nationalColors: { primary: string; secondary: string };
  nationalRating: number;
  startLeagueId: string;
  topLeagueId: string;
  popularCities: string[];
}

function makeTeam(
  id: string,
  name: string,
  shortName: string,
  city: string,
  primaryColor: string,
  secondaryColor: string,
  rating: number,
  arenaName: string,
  starName: string,
  starPos: Position,
): Team {
  return { id, name, shortName, city, primaryColor, secondaryColor, rating, arenaName, starName, starPos };
}

export const COUNTRIES: CountryConfig[] = [
  {
    id: 'es', name: 'España', flag: '🇪🇸', region: 'Europa',
    nationalColors: { primary: '#c61f26', secondary: '#f2c12e' }, nationalRating: 88,
    startLeagueId: 'es_feb', topLeagueId: 'es_acb',
    popularCities: ['Madrid', 'Barcelona', 'Valencia', 'Málaga', 'Sevilla', 'Bilbao', 'Zaragoza', 'Murcia', 'Granada', 'A Coruña'],
  },
  {
    id: 'us', name: 'Estados Unidos', flag: '🇺🇸', region: 'América',
    nationalColors: { primary: '#142b5c', secondary: '#d93636' }, nationalRating: 94,
    startLeagueId: 'us_ncaa', topLeagueId: 'nba_pro',
    popularCities: ['Los Ángeles', 'Nueva York', 'Chicago', 'Miami', 'Boston', 'Dallas', 'Houston', 'Phoenix', 'Seattle', 'Atlanta'],
  },
  {
    id: 'ar', name: 'Argentina', flag: '🇦🇷', region: 'América',
    nationalColors: { primary: '#54a8e8', secondary: '#f5f7fa' }, nationalRating: 84,
    startLeagueId: 'ar_asc', topLeagueId: 'ar_lnb',
    popularCities: ['Buenos Aires', 'Córdoba', 'Rosario', 'Bahía Blanca', 'Mar del Plata', 'Santiago del Estero', 'Mendoza'],
  },
  {
    id: 'fr', name: 'Francia', flag: '🇫🇷', region: 'Europa',
    nationalColors: { primary: '#194596', secondary: '#f4efe6' }, nationalRating: 89,
    startLeagueId: 'fr_prob', topLeagueId: 'fr_elite',
    popularCities: ['París', 'Lyon', 'Mónaco', 'Marsella', 'Estrasburgo', 'Limoges', 'Dijon'],
  },
  {
    id: 'it', name: 'Italia', flag: '🇮🇹', region: 'Europa',
    nationalColors: { primary: '#1b5cb8', secondary: '#f5f5f5' }, nationalRating: 85,
    startLeagueId: 'it_a2', topLeagueId: 'it_seriea',
    popularCities: ['Milán', 'Bolonia', 'Roma', 'Venecia', 'Nápoles', 'Brescia', 'Turín'],
  },
  {
    id: 'de', name: 'Alemania', flag: '🇩🇪', region: 'Europa',
    nationalColors: { primary: '#1a1d24', secondary: '#e6b325' }, nationalRating: 89,
    startLeagueId: 'de_proa', topLeagueId: 'de_bbl',
    popularCities: ['Múnich', 'Berlín', 'Ulm', 'Bonn', 'Hamburgo', 'Fráncfort'],
  },
  {
    id: 'gr', name: 'Grecia', flag: '🇬🇷', region: 'Europa',
    nationalColors: { primary: '#1665b8', secondary: '#f4efe6' }, nationalRating: 86,
    startLeagueId: 'gr_a2', topLeagueId: 'gr_gbl',
    popularCities: ['Atenas', 'El Pireo', 'Salónica', 'Patras', 'Rodas'],
  },
  {
    id: 'tr', name: 'Turquía', flag: '🇹🇷', region: 'Europa',
    nationalColors: { primary: '#c81f2a', secondary: '#f5f5f5' }, nationalRating: 84,
    startLeagueId: 'tr_tbl', topLeagueId: 'tr_bsl',
    popularCities: ['Estambul', 'Esmirna', 'Ankara', 'Bursa', 'Antalya'],
  },
  {
    id: 'rs', name: 'Serbia / Balcanes', flag: '🇷🇸', region: 'Europa',
    nationalColors: { primary: '#b8222a', secondary: '#1b3d78' }, nationalRating: 90,
    startLeagueId: 'rs_kls', topLeagueId: 'aba_liga',
    popularCities: ['Belgrado', 'Liubliana', 'Zagreb', 'Podgorica', 'Novi Sad'],
  },
  {
    id: 'lt', name: 'Lituania', flag: '🇱🇹', region: 'Europa',
    nationalColors: { primary: '#157a44', secondary: '#e6b325' }, nationalRating: 86,
    startLeagueId: 'lt_nkl', topLeagueId: 'lt_lkl',
    popularCities: ['Kaunas', 'Vilna', 'Klaipėda', 'Panevėžys'],
  },
  {
    id: 'br', name: 'Brasil', flag: '🇧🇷', region: 'América',
    nationalColors: { primary: '#e5b822', secondary: '#147a42' }, nationalRating: 82,
    startLeagueId: 'br_ouro', topLeagueId: 'br_nbb',
    popularCities: ['Río de Janeiro', 'São Paulo', 'Franca', 'Minas', 'Brasilia'],
  },
  {
    id: 'mx', name: 'México', flag: '🇲🇽', region: 'América',
    nationalColors: { primary: '#147842', secondary: '#c92a2a' }, nationalRating: 78,
    startLeagueId: 'mx_ciba', topLeagueId: 'mx_lnbp',
    popularCities: ['Ciudad de México', 'Monterrey', 'Guadalajara', 'Xalapa', 'Tijuana', 'Chihuahua'],
  },
  {
    id: 'au', name: 'Australia', flag: '🇦🇺', region: 'Asia-Oceanía',
    nationalColors: { primary: '#e6b325', secondary: '#136b3c' }, nationalRating: 87,
    startLeagueId: 'au_nbl1', topLeagueId: 'au_nbl',
    popularCities: ['Sídney', 'Melbourne', 'Perth', 'Brisbane', 'Adelaida'],
  },
  {
    id: 'jp', name: 'Japón', flag: '🇯🇵', region: 'Asia-Oceanía',
    nationalColors: { primary: '#c8202b', secondary: '#f5f5f5' }, nationalRating: 80,
    startLeagueId: 'jp_b2', topLeagueId: 'jp_b1',
    popularCities: ['Tokio', 'Chiba', 'Okinawa', 'Osaka', 'Yokohama', 'Nagoya'],
  },
];

export const WORLD_LEAGUES: Record<string, LeagueConfig> = {
  // === ESPAÑA ===
  es_feb: {
    id: 'es_feb', tier: 1, countryId: 'es',
    name: 'España · Primera FEB / Cantera', shortName: '1.ª FEB',
    description: 'Pabellones llenos, canteras históricas y baloncesto táctico rumbo a la Liga Endesa.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 320, difficultyScale: 0.82, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('es_est', 'Club Magariños Madrid', 'MAG', 'Madrid', '#1c5fb8', '#f2f6fb', 64, 'Arena Goya', 'Jayson Granger', 'PG'),
      makeTeam('es_bur', 'Castilla Burgos BC', 'BUR', 'Burgos', '#1a56a8', '#e3b228', 65, 'Coliseum Burgos', 'Gonzalo Corbalán', 'SG'),
      makeTeam('es_jov', 'Badalona Cantera', 'BAD', 'Badalona', '#167a44', '#141920', 63, 'Olímpic Sur', 'Pol Vives', 'PG'),
      makeTeam('es_sev', 'Sevilla San Pablo', 'SEV', 'Sevilla', '#157d46', '#f4efe6', 62, 'Palacio San Pablo', 'Mark Hughes', 'SF'),
      makeTeam('es_cor', 'Atlántico Coruña', 'COR', 'A Coruña', '#e85d22', '#12263a', 63, 'Coliseum Norte', 'Yunio Barrueta', 'SF'),
      makeTeam('es_ali', 'Lucentum Alicante', 'ALI', 'Alicante', '#1c4d8c', '#f4efe6', 61, 'Centro Tecnificación', 'Kevin Larsen', 'C'),
    ],
  },
  es_acb: {
    id: 'es_acb', tier: 3, countryId: 'es',
    name: 'España · Liga Endesa (ACB)', shortName: 'Liga ACB',
    description: 'La liga doméstica más exigente de Europa: ritmo, pizarra y pabellones míticos.',
    gamesPerSeason: 14, playoffTeams: 4, baseSalary: 2400, difficultyScale: 1.06, minOvrToPromote: 82, foulLimit: 5,
    teams: [
      makeTeam('acb_mad', 'Real Capital Madrid', 'RMC', 'Madrid', '#f0ece3', '#1b3d78', 86, 'Palacio Central', 'Facu Campazzo', 'PG'),
      makeTeam('acb_bar', 'Condal Blaugrana', 'BAR', 'Barcelona', '#193b75', '#a81c36', 85, 'Palau Mediterráneo', 'Kevin Punter', 'SG'),
      makeTeam('acb_mal', 'Málaga Verdes', 'MAL', 'Málaga', '#157a44', '#f5efe6', 83, 'Martín Carpena', 'Kendrick Perry', 'PG'),
      makeTeam('acb_val', 'Taronja Valencia', 'VBC', 'Valencia', '#ea5c1f', '#1c1f26', 82, 'Roig Dome', 'Jean Montero', 'PG'),
      makeTeam('acb_bas', 'Vitoria Baskon', 'BAS', 'Vitoria', '#a81c2e', '#1d3666', 81, 'Buesa Dome', 'Markus Howard', 'SG'),
      makeTeam('acb_ten', 'Teide Tenerife', 'TEN', 'Tenerife', '#e8b01e', '#17191f', 81, 'Santiago Martín', 'Marcelinho Huertas', 'PG'),
      makeTeam('acb_mur', 'Segura Murcia', 'MUR', 'Murcia', '#b8252a', '#e5b832', 79, 'Palacio de Deportes', 'Dylan Ennis', 'SG'),
      makeTeam('acb_bil', 'Miribilla Bilbao', 'BIL', 'Bilbao', '#1d1f24', '#e03e2d', 78, 'Bilbao Arena', 'Melwin Pantzar', 'PG'),
    ],
  },

  // === ESTADOS UNIDOS ===
  us_ncaa: {
    id: 'us_ncaa', tier: 1, countryId: 'us',
    name: 'EE. UU. · College & G-League', shortName: 'NCAA / G',
    description: 'Baloncesto universitario eléctrico, March Madness y trampolín directo al Draft mundial.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 420, difficultyScale: 0.85, minOvrToPromote: 72, foulLimit: 5,
    teams: [
      makeTeam('us_duk', 'Durham Blue Devils', 'DUR', 'Durham', '#13469e', '#f4f6fa', 68, 'Cameron Indoor', 'Cooper Miller', 'SF'),
      makeTeam('us_unc', 'Chapel Hill Tar', 'CHP', 'Chapel Hill', '#569bd6', '#f5f7fa', 67, 'Dean Dome', 'RJ Brooks', 'PG'),
      makeTeam('us_ucla', 'Westwood Bruins', 'WST', 'Los Ángeles', '#2473b8', '#e6b325', 66, 'Pauley Pavilion', 'Tyler Vance', 'SG'),
      makeTeam('us_kan', 'Lawrence Jayhawks', 'LAW', 'Lawrence', '#1453a8', '#c92a2a', 67, 'Allen Fieldhouse', 'Hunter Cole', 'C'),
      makeTeam('us_ign', 'Metro G-Ignite', 'IGN', 'Las Vegas', '#1c1f26', '#e85d22', 69, 'Henderson Arena', 'Jaden Reed', 'SG'),
      makeTeam('us_aus', 'Austin Spurs G', 'AUS', 'Austin', '#242730', '#dce2ea', 65, 'Cedar Park Center', 'Malaki Grant', 'PF'),
    ],
  },

  // === ARGENTINA ===
  ar_asc: {
    id: 'ar_asc', tier: 1, countryId: 'ar',
    name: 'Argentina · Liga Federal / Ascenso', shortName: 'Liga Arg.',
    description: 'Pura pasión basquetbolera, clubes de barrio con hinchadas volcadas y talento callejero.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 220, difficultyScale: 0.80, minOvrToPromote: 66, foulLimit: 5,
    teams: [
      makeTeam('ar_bah', 'Bahía Basket Norte', 'BAH', 'Bahía Blanca', '#194596', '#f4efe6', 63, 'Dow Center', 'Bautista Lugarini', 'SF'),
      makeTeam('ar_ros', 'Rosario Provincial', 'ROS', 'Rosario', '#c8202b', '#f5f5f5', 61, 'Estadio Bonilla', 'Lucas Reyes', 'PG'),
      makeTeam('ar_lan', 'Lanús Granate', 'LAN', 'Buenos Aires', '#7d1e32', '#f4efe6', 64, 'Rotili Arena', 'Martín Franchino', 'PF'),
      makeTeam('ar_cor', 'Atenas Córdoba B', 'ATC', 'Córdoba', '#157a44', '#f4efe6', 64, 'Polideportivo Cerutti', 'Nicolás Zurschmitten', 'PG'),
      makeTeam('ar_mdp', 'Quilmes Mar del Plata', 'QMD', 'Mar del Plata', '#1c1f26', '#d93636', 62, 'Polideportivo Islas', 'Agustín Ecker', 'SF'),
      makeTeam('ar_men', 'Rivadavia Mendoza', 'MDZ', 'Mendoza', '#e86820', '#181c24', 60, 'Estadio Leopoldo', 'Alejo Andrés', 'SG'),
    ],
  },
  ar_lnb: {
    id: 'ar_lnb', tier: 2, countryId: 'ar',
    name: 'Argentina · Liga Nacional (LNB)', shortName: 'LNB Arg.',
    description: 'Cuna de la Generación Dorada: intensidad táctica, estadios calientes y gran escuela de pases.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 980, difficultyScale: 0.94, minOvrToPromote: 76, foulLimit: 5,
    teams: [
      makeTeam('lnb_boca', 'Xeneize Basket', 'XEN', 'Buenos Aires', '#14418a', '#e6b325', 75, 'Bombonerita', 'José Vildoza', 'PG'),
      makeTeam('lnb_qui', 'Quimsa Santiago', 'QUI', 'Santiago del Estero', '#1a3875', '#d93232', 75, 'Estadio Ciudad', 'Brandon Robinson', 'SF'),
      makeTeam('lnb_ins', 'Instituto Córdoba', 'INS', 'Córdoba', '#c8202b', '#f5f5f5', 74, 'Ángel Sandrín', 'Nicolás Copello', 'PG'),
      makeTeam('lnb_obr', 'Obras Sanitarias', 'OBR', 'Buenos Aires', '#e6b325', '#151820', 72, 'Templo del Rock', 'Pedro Barral', 'PG'),
      makeTeam('lnb_pen', 'Peñarol Mar Plata', 'PEN', 'Mar del Plata', '#154b9e', '#f5f5f5', 71, 'Polideportivo MDP', 'Al Thornton', 'PF'),
      makeTeam('lnb_reg', 'Regatas Corrientes', 'REG', 'Corrientes', '#3c8cd6', '#f5f5f5', 71, 'Estadio Contte', 'Fabián Ramírez', 'PF'),
    ],
  },

  // === FRANCIA ===
  fr_prob: {
    id: 'fr_prob', tier: 1, countryId: 'fr',
    name: 'Francia · Pro B', shortName: 'Pro B',
    description: 'Fábrica mundial de talento atlético y largos brazos en defensa.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 350, difficultyScale: 0.83, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('fr_or', 'Orléans Loiret', 'ORL', 'Orleans', '#e86820', '#181c24', 65, 'CO’Met Arena', 'Ludovic Negrobar', 'PF'),
      makeTeam('fr_po', 'Pau-Lacq-Orthez', 'PAU', 'Pau', '#157a44', '#f4efe6', 65, 'Palais des Sports', 'Bastien Pinault', 'SG'),
      makeTeam('fr_ro', 'Chorale Roanne', 'ROA', 'Roanne', '#1b5cb8', '#f5f5f5', 64, 'Halle Vacheresse', 'Antoine Diot', 'PG'),
      makeTeam('fr_bo', 'Boulazac Basket', 'BOU', 'Boulazac', '#14418a', '#e6b325', 64, 'Le Palio', 'Angelo Warner', 'PG'),
      makeTeam('fr_an', 'Antibes Sharks', 'ANT', 'Antibes', '#1766a8', '#f5f5f5', 62, 'Azurarena', 'Samir Gbetkom', 'SG'),
      makeTeam('fr_na', 'Nantes Hermine', 'NAN', 'Nantes', '#1b3d78', '#e6b325', 61, 'La Trocardière', 'Kyle Riddley', 'SG'),
    ],
  },
  fr_elite: {
    id: 'fr_elite', tier: 3, countryId: 'fr',
    name: 'Francia · Betclic Élite', shortName: 'Betclic',
    description: 'Potencia física, transiciones relámpago y cantera de futuras estrellas del Draft.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 2100, difficultyScale: 1.03, minOvrToPromote: 81, foulLimit: 5,
    teams: [
      makeTeam('fr_mon', 'Roca Team Mónaco', 'MON', 'Mónaco', '#c81f2a', '#e6b325', 85, 'Salle Gaston Médecin', 'Mike James', 'PG'),
      makeTeam('fr_par', 'Paris Basketball', 'PAR', 'París', '#181b22', '#e85d22', 83, 'Adidas Arena', 'TJ Shorts', 'PG'),
      makeTeam('fr_asv', 'ASVEL Lyon', 'ASV', 'Lyon', '#1c1f26', '#f2f4f8', 81, 'LDLC Arena', 'Nando De Colo', 'SG'),
      makeTeam('fr_bou', 'JL Bourg Basket', 'JLB', 'Bourg', '#c8202b', '#f5f5f5', 79, 'Ekinox', 'Xavier Castaneda', 'PG'),
      makeTeam('fr_cho', 'Cholet Basket', 'CHO', 'Cholet', '#c92a2a', '#181c24', 78, 'La Meilleraie', 'Bastien Vautier', 'C'),
      makeTeam('fr_str', 'SIG Estrasburgo', 'SIG', 'Estrasburgo', '#b8252a', '#f4efe6', 77, 'Rhénus Sport', 'Dominic Artis', 'PG'),
    ],
  },

  // === ITALIA ===
  it_a2: {
    id: 'it_a2', tier: 1, countryId: 'it',
    name: 'Italia · Serie A2', shortName: 'Serie A2',
    description: 'Clásicos pabellones italianos con tácticas afiladas y tiradores letales.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 320, difficultyScale: 0.82, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('it_for', 'Fortitudo Bolonia', 'FOR', 'Bolonia', '#194596', '#f5f5f5', 66, 'PalaDozza', 'Pietro Aradori', 'SG'),
      makeTeam('it_udi', 'Apu Udine', 'UDI', 'Udine', '#181b21', '#e85d22', 65, 'PalaCarnera', 'Anthony Hickey', 'PG'),
      makeTeam('it_can', 'Pallacanestro Cantù', 'CAN', 'Cantù', '#1957a8', '#f5f5f5', 65, 'PalaDesio', 'Tyrus McGee', 'SG'),
      makeTeam('it_ver', 'Scaligera Verona', 'VER', 'Verona', '#e6b325', '#194596', 63, 'Pala AGSM', 'Lorenzo Penna', 'PG'),
      makeTeam('it_pes', 'VL Pesaro', 'PES', 'Pesaro', '#c8202b', '#f5f5f5', 63, 'Vitrifrigo Arena', 'Khalil Ahmad', 'SG'),
      makeTeam('it_tor', 'Reale Mutua Torino', 'TOR', 'Turín', '#e6b325', '#1a3875', 62, 'PalaRuffini', 'Kevion Taylor', 'SF'),
    ],
  },
  it_seriea: {
    id: 'it_seriea', tier: 3, countryId: 'it',
    name: 'Italia · Lega Basket Serie A', shortName: 'LBA Serie A',
    description: 'Elegancia táctica, derbis históricos y clubes con tradición europea.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 2050, difficultyScale: 1.02, minOvrToPromote: 81, foulLimit: 5,
    teams: [
      makeTeam('it_mil', 'Olimpia Milano', 'MIL', 'Milán', '#c81f2a', '#f5f5f5', 84, 'Forum Assago', 'Nikola Mirotic', 'PF'),
      makeTeam('it_vir', 'Virtus Bolonia', 'VIR', 'Bolonia', '#17191f', '#f4efe6', 84, 'Segafredo Arena', 'Tornike Shengelia', 'PF'),
      makeTeam('it_bre', 'Germani Brescia', 'BRE', 'Brescia', '#1957a8', '#f5f5f5', 79, 'PalaLeonessa', 'Amedeo Della Valle', 'SG'),
      makeTeam('it_ven', 'Reyer Venecia', 'VEN', 'Venecia', '#7d1e32', '#e6b325', 79, 'Palasport Taliercio', 'Mfiondu Kabengele', 'C'),
      makeTeam('it_tre', 'Aquila Trento', 'TRE', 'Trento', '#181b22', '#f4efe6', 78, 'Il T Quotidiano', 'Jordan Ford', 'PG'),
      makeTeam('it_nap', 'Napoli Basket', 'NAP', 'Nápoles', '#3b96db', '#f5f5f5', 76, 'Fruit Village Arena', 'Erick Green', 'SG'),
    ],
  },

  // === ALEMANIA ===
  de_proa: {
    id: 'de_proa', tier: 1, countryId: 'de',
    name: 'Alemania · ProA', shortName: 'ProA',
    description: 'Ritmo moderno, transición rápida y organización impecable.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 320, difficultyScale: 0.82, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('de_jen', 'Science City Jena', 'JEN', 'Jena', '#194596', '#e85d22', 64, 'Sparkassen Arena', 'Robin Christen', 'PF'),
      makeTeam('de_tri', 'Gladiators Trier', 'TRI', 'Tréveris', '#157a44', '#f4efe6', 64, 'SWT Arena', 'Jordan Roland', 'SG'),
      makeTeam('de_gie', 'Gießen 46ers', 'GIE', 'Gießen', '#c8202b', '#f5f5f5', 63, 'Ost-Halle', 'Robin Benzing', 'PF'),
      makeTeam('de_hag', 'Phoenix Hagen', 'HAG', 'Hagen', '#e85d22', '#17191f', 62, 'Ischelandhalle', 'Devonte McCall', 'SF'),
      makeTeam('de_bre', 'Eisbären Bremerhaven', 'BRE', 'Bremerhaven', '#1b5cb8', '#f5f5f5', 62, 'Stadthalle', 'Elijah Miller', 'PG'),
      makeTeam('de_dre', 'Dresden Titans', 'DRE', 'Dresde', '#181b21', '#e6b325', 61, 'Margon Arena', 'Daniel Kirchner', 'PG'),
    ],
  },
  de_bbl: {
    id: 'de_bbl', tier: 3, countryId: 'de',
    name: 'Alemania · EasyCredit BBL', shortName: 'BBL',
    description: 'El baloncesto de los vigentes referentes mundiales: orden, triples y dureza.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1950, difficultyScale: 1.01, minOvrToPromote: 80, foulLimit: 5,
    teams: [
      makeTeam('de_bay', 'Bayern Múnich BC', 'BAY', 'Múnich', '#c81f2a', '#f5f5f5', 84, 'SAP Garden', 'Carsen Edwards', 'SG'),
      makeTeam('de_alb', 'ALBA Berlín', 'ALB', 'Berlín', '#e6b325', '#17408b', 81, 'Uber Arena', 'Martin Hermannsson', 'PG'),
      makeTeam('de_ulm', 'Ratiopharm Ulm', 'ULM', 'Ulm', '#e85d22', '#181b21', 79, 'Ratiopharm Arena', 'Ben Saraf', 'PG'),
      makeTeam('de_che', 'Niners Chemnitz', 'CHE', 'Chemnitz', '#e86820', '#181b21', 78, 'Messe Chemnitz', 'Victor Bailey', 'SG'),
      makeTeam('de_bon', 'Telekom Bonn', 'BON', 'Bonn', '#b82568', '#f4efe6', 77, 'Telekom Dome', 'Darius McGhee', 'PG'),
      makeTeam('de_lud', 'Riesen Ludwigsburg', 'LUD', 'Ludwigsburg', '#e6b325', '#17191f', 77, 'MHP Arena', 'Ezra Manjon', 'PG'),
    ],
  },

  // === GRECIA ===
  gr_a2: {
    id: 'gr_a2', tier: 1, countryId: 'gr',
    name: 'Grecia · Elite League A2', shortName: 'Grecia A2',
    description: 'Baloncesto físico y defensas cerradas en pabellones helenos.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 280, difficultyScale: 0.82, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('gr_ira', 'Iraklis Salónica', 'IRA', 'Salónica', '#1b5cb8', '#f5f5f5', 64, 'Ivanofeio', 'Nikos Paparegkas', 'SF'),
      makeTeam('gr_myk', 'AO Mykonou', 'MYK', 'Míkonos', '#184e9e', '#e6b325', 64, 'Ano Mera', 'Colin Slater', 'PG'),
      makeTeam('gr_meg', 'Megarida BC', 'MEG', 'Mégara', '#e85d22', '#181b21', 63, 'Megara Hall', 'Dimitris Geromichalos', 'PG'),
      makeTeam('gr_kor', 'Koroivos Amaliada', 'KOR', 'Amaliada', '#194596', '#f5f5f5', 62, 'Ilida Arena', 'RJ Glasper', 'PG'),
      makeTeam('gr_psy', 'Psychiko Atenas', 'PSY', 'Atenas', '#157a44', '#e6b325', 61, 'Psychiko Hall', 'Joe Bryant', 'SG'),
      makeTeam('gr_pan', 'Panerythraikos', 'PAN', 'Atenas', '#c8202b', '#f5f5f5', 61, 'Stelios Kalaitzis', 'Ioannis Athinaiou', 'PG'),
    ],
  },
  gr_gbl: {
    id: 'gr_gbl', tier: 3, countryId: 'gr',
    name: 'Grecia · Basket League (GBL)', shortName: 'Grecia GBL',
    description: 'Las gradas más intensas del planeta y gigantes campeones de Europa.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 2000, difficultyScale: 1.03, minOvrToPromote: 81, foulLimit: 5,
    teams: [
      makeTeam('gr_pao', 'Trébol Atenas PAO', 'PAO', 'Atenas', '#127342', '#f5f5f5', 86, 'OAKA Arena', 'Kendrick Nunn', 'SG'),
      makeTeam('gr_oly', 'Pireo Olympiakos', 'OLY', 'El Pireo', '#c81f2a', '#f5f5f5', 86, 'Peace & Friendship', 'Sasha Vezenkov', 'PF'),
      makeTeam('gr_aek', 'AEK Atenas BC', 'AEK', 'Atenas', '#e6b325', '#17191f', 78, 'SUNEL Arena', 'Hunter Hale', 'SG'),
      makeTeam('gr_ari', 'Aris Salónica', 'ARI', 'Salónica', '#e6b325', '#181b21', 77, 'Nick Galis Hall', 'Vassilis Toliopoulos', 'PG'),
      makeTeam('gr_pro', 'Promitheas Patras', 'PRO', 'Patras', '#e85d22', '#17191f', 77, 'Tofalos Arena', 'Jordan Walker', 'PG'),
      makeTeam('gr_pao2', 'PAOK Salónica', 'PKT', 'Salónica', '#181b21', '#f4efe6', 76, 'PAOK Sports Arena', 'Frank Bartley', 'SG'),
    ],
  },

  // === TURQUÍA ===
  tr_tbl: {
    id: 'tr_tbl', tier: 1, countryId: 'tr',
    name: 'Turquía · TBL Ascenso', shortName: 'TBL',
    description: 'Liga exigente en busca de la élite turca.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 320, difficultyScale: 0.83, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('tr_tra', 'Trabzonspor BC', 'TRA', 'Trebisonda', '#7d1e32', '#3b96db', 65, 'Hayri Gür', 'Ty Gordon', 'PG'),
      makeTeam('tr_ese', 'Esenler Erokspor', 'ERO', 'Estambul', '#157a44', '#e6b325', 64, 'Ahmet Cömert', 'Jeremy Simmons', 'C'),
      makeTeam('tr_gaz', 'Gaziantep Basket', 'GAZ', 'Gaziantep', '#c8202b', '#17191f', 63, 'Karataş Şahinbey', 'Marquis Wright', 'PG'),
      makeTeam('tr_ank', 'Ankaragücü BC', 'ANK', 'Ankara', '#e6b325', '#194596', 63, 'TOBB Arena', 'CJ Elleby', 'SF'),
      makeTeam('tr_ban', 'Bandırma Bordo', 'BAN', 'Bandırma', '#7d1e32', '#f4efe6', 62, 'Kara Ali Acar', 'JJ Frazier', 'PG'),
      makeTeam('tr_kon', 'Konya BBSK', 'KON', 'Konya', '#157a44', '#f5f5f5', 61, 'Selçuklu Arena', 'New Williams', 'SG'),
    ],
  },
  tr_bsl: {
    id: 'tr_bsl', tier: 3, countryId: 'tr',
    name: 'Turquía · Süper Ligi (BSL)', shortName: 'Turquía BSL',
    description: 'Presupuestos gigantes, estrellas NBA y pabellones atronadores en Estambul.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 2250, difficultyScale: 1.05, minOvrToPromote: 82, foulLimit: 5,
    teams: [
      makeTeam('tr_fen', 'Fenerbahçe Estambul', 'FEN', 'Estambul', '#e6b325', '#142b5c', 86, 'Ülker Sports Arena', 'Nigel Hayes-Davis', 'PF'),
      makeTeam('tr_efe', 'Anadolu Efes', 'EFE', 'Estambul', '#194596', '#f5f5f5', 85, 'Basket Development', 'Shane Larkin', 'PG'),
      makeTeam('tr_bes', 'Beşiktaş Fibabanka', 'BES', 'Estambul', '#181b21', '#f4efe6', 80, 'Akatlar Arena', 'Jonah Mathews', 'SG'),
      makeTeam('tr_gal', 'Galatasaray BC', 'GAL', 'Estambul', '#c8202b', '#e6b325', 79, 'Basket Arena', 'Otis Livingston', 'PG'),
      makeTeam('tr_kar', 'Pınar Karşıyaka', 'KAR', 'Esmirna', '#157a44', '#c8202b', 78, 'Mustafa Kemal', 'Errick McCollum', 'SG'),
      makeTeam('tr_tof', 'Tofaş Bursa', 'TOF', 'Bursa', '#1b5cb8', '#f5f5f5', 78, 'Tofaş Spor', 'Alex Pérez', 'PG'),
    ],
  },

  // === SERBIA / BALCANES ===
  rs_kls: {
    id: 'rs_kls', tier: 1, countryId: 'rs',
    name: 'Serbia · Liga KLS', shortName: 'Serbia KLS',
    description: 'La mayor escuela de fundamentos y lectura de juego del baloncesto mundial.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 260, difficultyScale: 0.84, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('rs_voj', 'Vojvodina Novi Sad', 'VOJ', 'Novi Sad', '#c8202b', '#f5f5f5', 65, 'SPENS Arena', 'Scoochie Smith', 'PG'),
      makeTeam('rs_zla', 'Zlatibor Mozzart', 'ZLA', 'Čajetina', '#157a44', '#e6b325', 64, 'Wai Tai Hall', 'Brano Đukanović', 'SG'),
      makeTeam('rs_vrs', 'KK Vršac', 'VRS', 'Vršac', '#194596', '#f5f5f5', 63, 'Millennium Hall', 'Nemanja Popović', 'PF'),
      makeTeam('rs_slo', 'Sloboda Užice', 'SLO', 'Užice', '#c8202b', '#181b21', 62, 'Veliki Park', 'Đorđe Božić', 'SF'),
      makeTeam('rs_dyn', 'Dynamic Belgrado', 'DYN', 'Belgrado', '#e85d22', '#17191f', 62, 'Ranko Žeravica', 'Stefan Lakić', 'PF'),
      makeTeam('rs_rad', 'Radnički Kragujevac', 'RAD', 'Kragujevac', '#c8202b', '#f5f5f5', 61, 'Jezero Hall', 'Uroš Nikolić', 'C'),
    ],
  },
  aba_liga: {
    id: 'aba_liga', tier: 3, countryId: 'rs',
    name: 'Balcanes · ABA Liga', shortName: 'ABA Liga',
    description: 'Calderas de 20.000 aficionados en Belgrado y cuna de genios del baloncesto.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1900, difficultyScale: 1.04, minOvrToPromote: 81, foulLimit: 5,
    teams: [
      makeTeam('aba_par', 'Partizan Belgrado', 'PAR', 'Belgrado', '#181b21', '#f4efe6', 84, 'Belgrade Arena', 'Carlik Jones', 'PG'),
      makeTeam('aba_czv', 'Estrella Roja CZV', 'CZV', 'Belgrado', '#c81f2a', '#f5f5f5', 84, 'Pionir / Arena', 'Codi Miller-M', 'PG'),
      makeTeam('aba_bud', 'Budućnost Voli', 'BUD', 'Podgorica', '#1957a8', '#f5f5f5', 80, 'Morača Sports', 'McKinley Wright', 'PG'),
      makeTeam('aba_ced', 'Cedevita Olimpija', 'CED', 'Liubliana', '#157a44', '#e85d22', 79, 'Arena Stožice', 'Devin Robinson', 'PF'),
      makeTeam('aba_meg', 'Mega MIS Belgrado', 'MEG', 'Belgrado', '#e85d8a', '#3b96db', 77, 'Hala Sportova', 'Bogoljub Marković', 'PF'),
      makeTeam('aba_zad', 'KK Zadar', 'ZAD', 'Zadar', '#1b5cb8', '#f5f5f5', 76, 'Krešimir Ćosić', 'Vladimir Mihailović', 'SG'),
    ],
  },

  // === LITUANIA ===
  lt_nkl: {
    id: 'lt_nkl', tier: 1, countryId: 'lt',
    name: 'Lituania · NKL', shortName: 'NKL',
    description: 'El país donde el baloncesto es religión: tiro puro y disciplina táctica.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 250, difficultyScale: 0.82, minOvrToPromote: 66, foulLimit: 5,
    teams: [
      makeTeam('lt_tel', 'Telšiai BC', 'TEL', 'Telšiai', '#157a44', '#f5f5f5', 64, 'Telšiai Arena', 'Ovidijus Kaminskis', 'SF'),
      makeTeam('lt_zal2', 'Žalgiris II Kaunas', 'ZA2', 'Kaunas', '#147842', '#f4efe6', 64, 'Žalgiris Center', 'Mantas Juzėnas', 'SG'),
      makeTeam('lt_jur', 'Jurbarkas-Karys', 'JUR', 'Jurbarkas', '#194596', '#e6b325', 63, 'Jurbarkas Hall', 'Tomas Delininkaitis', 'SG'),
      makeTeam('lt_pal', 'Olimpas Palanga', 'PAL', 'Palanga', '#1b5cb8', '#f5f5f5', 62, 'Palanga Arena', 'Mindaugas Stašys', 'PG'),
      makeTeam('lt_kre', 'Kretinga BC', 'KRE', 'Kretinga', '#c8202b', '#f5f5f5', 61, 'Kretinga Hall', 'Rytis Zabita', 'C'),
      makeTeam('lt_sud', 'Sūduva-Mantinga', 'SUD', 'Marijampolė', '#e85d22', '#17191f', 62, 'Marijampolė Arena', 'Žygimantas Šimonis', 'SG'),
    ],
  },
  lt_lkl: {
    id: 'lt_lkl', tier: 2, countryId: 'lt',
    name: 'Lituania · Betsafe LKL', shortName: 'LKL',
    description: 'Duelos intensos entre Kaunas y Vilna con gran nivel de lanzamiento exterior.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1450, difficultyScale: 0.98, minOvrToPromote: 78, foulLimit: 5,
    teams: [
      makeTeam('lkl_zal', 'Žalgiris Kaunas', 'ZAL', 'Kaunas', '#147842', '#f4efe6', 83, 'Žalgirio Arena', 'Sylvain Francisco', 'PG'),
      makeTeam('lkl_ryt', 'Rytas Vilna', 'RYT', 'Vilna', '#181b21', '#c8202b', 80, 'Twinsbet Arena', 'Gytis Radzevičius', 'SF'),
      makeTeam('lkl_wol', 'Wolves Vilna', 'WOL', 'Vilna', '#157a68', '#181b21', 78, 'Avia Arena', 'Anthony Cowan', 'PG'),
      makeTeam('lkl_lie', 'Lietkabelis Panevėžys', 'LIE', 'Panevėžys', '#7d1e32', '#f4efe6', 77, 'Kalnapilio Arena', 'Mantas Rubštavičius', 'SG'),
      makeTeam('lkl_nep', 'Neptūnas Klaipėda', 'NEP', 'Klaipėda', '#1957a8', '#f5f5f5', 75, 'Švyturio Arena', 'Desure Buie', 'PG'),
      makeTeam('lkl_jon', 'CBet Jonava', 'JON', 'Jonava', '#1b5cb8', '#e6b325', 74, 'Jonava Arena', 'Brandon Childress', 'PG'),
    ],
  },

  // === BRASIL ===
  br_ouro: {
    id: 'br_ouro', tier: 1, countryId: 'br',
    name: 'Brasil · Liga Ouro', shortName: 'Liga Ouro',
    description: 'Talento físico sudamericano en busca de plaza en la élite NBB.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 230, difficultyScale: 0.80, minOvrToPromote: 66, foulLimit: 5,
    teams: [
      makeTeam('br_cru', 'Cruzeiro Basquete', 'CRU', 'Belo Horizonte', '#194596', '#f5f5f5', 64, 'Mineirinho', 'Cassiano Bueno', 'PG'),
      makeTeam('br_vit', 'Vitória Basquete', 'VIT', 'Salvador', '#c8202b', '#17191f', 62, 'Cajazeiras', 'Pedro Mendonça', 'SF'),
      makeTeam('br_pin', 'Liga Sorocabana', 'SOR', 'Sorocaba', '#157a44', '#e6b325', 61, 'Gualberto Moreira', 'Lucas Faggiano', 'PG'),
      makeTeam('br_bot', 'Blumenau BC', 'BLU', 'Blumenau', '#e85d22', '#181b21', 61, 'Galegão', 'Rafael Paulichi', 'PF'),
      makeTeam('br_cam', 'Campo Mourão', 'CAM', 'Paraná', '#147842', '#f4efe6', 62, 'Belin Carolo', 'Matheus Weber', 'SG'),
      makeTeam('br_join', 'Joinville Black', 'JOI', 'Joinville', '#181b21', '#e6b325', 60, 'Centreventos', 'Tiago Dias', 'C'),
    ],
  },
  br_nbb: {
    id: 'br_nbb', tier: 2, countryId: 'br',
    name: 'Brasil · NBB Caixa', shortName: 'NBB Brasil',
    description: 'La gran liga profesional brasileña con espectáculo aéreo y tradición.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1050, difficultyScale: 0.94, minOvrToPromote: 76, foulLimit: 5,
    teams: [
      makeTeam('nbb_fla', 'Flamengo Basquete', 'FLA', 'Río de Janeiro', '#c81f2a', '#17191f', 76, 'Maracanãzinho', 'Alexey Borges', 'PG'),
      makeTeam('nbb_fra', 'SESI Franca', 'FRA', 'Franca', '#c8202b', '#f5f5f5', 76, 'Pedrocão', 'Lucas Dias', 'PF'),
      makeTeam('nbb_min', 'Minas Tênis Clube', 'MIN', 'Belo Horizonte', '#1b5cb8', '#f5f5f5', 75, 'Arena UniBH', 'Franco Baralle', 'PG'),
      makeTeam('nbb_sp', 'São Paulo FC BC', 'SPF', 'São Paulo', '#c8202b', '#181b21', 73, 'Morumbis', 'Corderro Bennett', 'SG'),
      makeTeam('nbb_bau', 'Bauru Basket', 'BAU', 'Bauru', '#157a44', '#f4efe6', 72, 'Panela de Pressão', 'Dontrell Brite', 'PG'),
      makeTeam('nbb_pau', 'Paulistano BC', 'PAU', 'São Paulo', '#c8202b', '#f5f5f5', 72, 'Antônio Prado', 'Kevin Crescenzi', 'SG'),
    ],
  },

  // === MÉXICO ===
  mx_ciba: {
    id: 'mx_ciba', tier: 1, countryId: 'mx',
    name: 'México · CIBACOPA', shortName: 'CIBACOPA',
    description: 'Baloncesto veloz y espectacular del Pacífico mexicano.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 260, difficultyScale: 0.81, minOvrToPromote: 66, foulLimit: 5,
    teams: [
      makeTeam('mx_her', 'Rayos Hermosillo', 'HER', 'Hermosillo', '#194596', '#e6b325', 64, 'Arena Sonora', 'Jimond Ivey', 'SG'),
      makeTeam('mx_jal', 'Astros Jalisco B', 'AST', 'Guadalajara', '#1b5cb8', '#e85d22', 65, 'Arena Astros', 'Mikh McKinney', 'PG'),
      makeTeam('mx_tij', 'Zonkeys Tijuana', 'TIJ', 'Tijuana', '#181b21', '#f4efe6', 63, 'Auditorio Zonkeys', 'Cameron Mitchell', 'SF'),
      makeTeam('mx_cul', 'Caballeros Culiacán', 'CUL', 'Culiacán', '#7d1e32', '#e6b325', 62, 'Polideportivo JSM', 'Michael Jackson', 'SF'),
      makeTeam('mx_maz', 'Venados Mazatlán', 'MAZ', 'Mazatlán', '#c8202b', '#f5f5f5', 62, 'Lobodome', 'Jeff Ledbetter', 'SG'),
      makeTeam('mx_moc', 'Pioneros Los Mochis', 'MOC', 'Los Mochis', '#e85d22', '#17191f', 61, 'CUM Los Mochis', 'Jordan Stevens', 'PG'),
    ],
  },
  mx_lnbp: {
    id: 'mx_lnbp', tier: 2, countryId: 'mx',
    name: 'México · Liga Caliente LNBP', shortName: 'LNBP',
    description: 'Arenas modernas, ritmo anotador altísimo y gran afición en todo México.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1150, difficultyScale: 0.93, minOvrToPromote: 75, foulLimit: 5,
    teams: [
      makeTeam('lnbp_dia', 'Diablos Rojos CDMX', 'DIA', 'Ciudad de México', '#c81f2a', '#17191f', 75, 'Gimnasio Juan Escutia', 'Avry Holmes', 'SG'),
      makeTeam('lnbp_fue', 'Fuerza Regia MTY', 'MTY', 'Monterrey', '#e6b325', '#17191f', 75, 'Gimnasio Nuevo León', 'Paul Stoll', 'PG'),
      makeTeam('lnbp_xal', 'Halcones Xalapa', 'XAL', 'Xalapa', '#1b5cb8', '#e6b325', 74, 'Nido del Halcón', 'Clevin Hannah', 'PG'),
      makeTeam('lnbp_ast', 'Astros de Jalisco', 'JAL', 'Guadalajara', '#194596', '#e85d22', 74, 'Arena Astros', 'Moisés Andriassi', 'SG'),
      makeTeam('lnbp_dor', 'Dorados Chihuahua', 'CHI', 'Chihuahua', '#e6b325', '#181b21', 72, 'MBA Chihuahua', 'Charles Mitchell', 'C'),
      makeTeam('lnbp_pan', 'Panteras Aguascalientes', 'PAN', 'Aguascalientes', '#181b21', '#e6b325', 71, 'Hermanos Carreón', 'Gary Ricks', 'SG'),
    ],
  },

  // === AUSTRALIA ===
  au_nbl1: {
    id: 'au_nbl1', tier: 1, countryId: 'au',
    name: 'Australia · NBL1', shortName: 'NBL1',
    description: 'Físico implacable y juego directo australiano camino a la NBL.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 320, difficultyScale: 0.83, minOvrToPromote: 67, foulLimit: 5,
    teams: [
      makeTeam('au_kno', 'Knox Raiders', 'KNO', 'Melbourne', '#194596', '#e6b325', 65, 'State Basketball', 'KJ Feagin', 'PG'),
      makeTeam('au_man', 'Mandurah Magic', 'MAN', 'Perth', '#157a44', '#f4efe6', 64, 'Mandurah ARC', 'Joel Murray', 'PG'),
      makeTeam('au_nor', 'Norths Bears', 'NOR', 'Sídney', '#c8202b', '#17191f', 63, 'North Sydney Indoor', 'Brennan Rymer', 'SG'),
      makeTeam('au_log', 'Logan Thunder', 'LOG', 'Brisbane', '#e6b325', '#181b21', 63, 'Cornubia Park', 'Mitch Young', 'PF'),
      makeTeam('au_for', 'Forestville Eagles', 'FOR', 'Adelaida', '#194596', '#e6b325', 62, 'Wayville Sports', 'Greg Mays', 'PF'),
      makeTeam('au_hob', 'Hobart Chargers', 'HOB', 'Hobart', '#c8202b', '#f5f5f5', 62, 'Hobart Netball', 'Jacob Richards', 'SF'),
    ],
  },
  au_nbl: {
    id: 'au_nbl', tier: 3, countryId: 'au',
    name: 'Australia · NBL Pro', shortName: 'NBL Aus',
    description: 'Una de las ligas más físicas y televisivas del mundo, puerta directa hacia la NBA.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1950, difficultyScale: 1.02, minOvrToPromote: 81, foulLimit: 5,
    teams: [
      makeTeam('nbl_mel', 'Melbourne United', 'MEL', 'Melbourne', '#194596', '#f5f5f5', 81, 'John Cain Arena', 'Chris Goulding', 'SG'),
      makeTeam('nbl_per', 'Perth Wildcats', 'PER', 'Perth', '#c81f2a', '#17191f', 81, 'RAC Arena', 'Bryce Cotton', 'SG'),
      makeTeam('nbl_syd', 'Sydney Kings', 'SYD', 'Sídney', '#e6b325', '#232030', 80, 'Qudos Bank Arena', 'Jaylen Adams', 'PG'),
      makeTeam('nbl_ill', 'Illawarra Hawks', 'ILL', 'Wollongong', '#c8202b', '#17191f', 80, 'WIN Centre', 'Trey Kell', 'SG'),
      makeTeam('nbl_tas', 'Tasmania JackJumpers', 'TAS', 'Hobart', '#157a44', '#e6b325', 79, 'MyState Bank', 'Milton Doyle', 'SG'),
      makeTeam('nbl_ade', 'Adelaide 36ers', 'ADE', 'Adelaida', '#194596', '#e6b325', 78, 'Adelaide Centre', 'Kendric Davis', 'PG'),
    ],
  },

  // === JAPÓN ===
  jp_b2: {
    id: 'jp_b2', tier: 1, countryId: 'jp',
    name: 'Japón · B2 League', shortName: 'B2 Japón',
    description: 'Velocidad vertiginosa, disciplina y pabellones impecables.',
    gamesPerSeason: 10, playoffTeams: 4, baseSalary: 310, difficultyScale: 0.81, minOvrToPromote: 66, foulLimit: 5,
    teams: [
      makeTeam('jp_alt', 'Altiri Chiba', 'ALT', 'Chiba', '#181b21', '#e6b325', 65, 'Chiba Port Arena', 'Brandon Ashley', 'PF'),
      makeTeam('jp_shi', 'Shinshu Brave', 'SHI', 'Nagano', '#e6b325', '#17191f', 64, 'White Ring', 'Perrin Buford', 'SF'),
      makeTeam('jp_kob', 'Kobe Storks', 'KOB', 'Kobe', '#157a44', '#f4efe6', 63, 'World Hall', 'Trey Porter', 'C'),
      makeTeam('jp_toy', 'Toyama Grouses', 'TOY', 'Toyama', '#c8202b', '#17191f', 63, 'Toyama City Gym', 'Aaron White', 'PF'),
      makeTeam('jp_fuk', 'Rizing Zephyr Fukuoka', 'FUK', 'Fukuoka', '#194596', '#f5f5f5', 62, 'Teriha Sekisui', 'Joshua Smith', 'C'),
      makeTeam('jp_yam', 'Yamagata Wyverns', 'YAM', 'Yamagata', '#7a2648', '#f5f5f5', 61, 'Yamagata Park', 'Roosevelt Adams', 'SF'),
    ],
  },
  jp_b1: {
    id: 'jp_b1', tier: 2, countryId: 'jp',
    name: 'Japón · B.League B1', shortName: 'B.League',
    description: 'La liga asiática de mayor crecimiento: triples rápidos y espectáculo total.',
    gamesPerSeason: 12, playoffTeams: 4, baseSalary: 1550, difficultyScale: 0.96, minOvrToPromote: 78, foulLimit: 5,
    teams: [
      makeTeam('b1_chi', 'Chiba Jets', 'CHB', 'Chiba', '#c81f2a', '#f5f5f5', 79, 'LaLa Arena', 'Yuta Watanabe', 'SF'),
      makeTeam('b1_ryu', 'Ryukyu Golden Kings', 'RYU', 'Okinawa', '#e6b325', '#17191f', 78, 'Okinawa Arena', 'Keita Imamura', 'SG'),
      makeTeam('b1_alv', 'Alvark Tokyo', 'TOK', 'Tokio', '#181b21', '#c8202b', 78, 'Yoyogi National', 'Leonardo Meindl', 'SF'),
      makeTeam('b1_uts', 'Utsunomiya Brex', 'UTS', 'Utsunomiya', '#194596', '#e6b325', 78, 'Brex Arena', 'Makoto Hiejima', 'SG'),
      makeTeam('b1_yok', 'Yokohama B-Corsairs', 'YOK', 'Yokohama', '#142b5c', '#e6b325', 75, 'Yokohama Arena', 'Damien Inglis', 'PF'),
      makeTeam('b1_osa', 'Osaka Evessa', 'OSA', 'Osaka', '#c8202b', '#181b21', 75, 'Ookini Arena', 'Matt Bonds', 'PF'),
    ],
  },

  // === SUPERLIGAS MUNDIALES (DESTINOS DE ÉLITE) ===
  euroleague: {
    id: 'euroleague', tier: 4, countryId: 'eu',
    name: 'EuroLeague · Élite Continental', shortName: 'EuroLeague',
    description: 'La cumbre táctica del baloncesto mundial: Final Four, presión máxima y cada posesión cuenta.',
    gamesPerSeason: 14, playoffTeams: 4, baseSalary: 4800, difficultyScale: 1.15, minOvrToPromote: 87, foulLimit: 5,
    teams: [
      makeTeam('el_rmc', 'Real Capital Madrid', 'RMC', 'Madrid', '#f0ece3', '#1b3d78', 88, 'Palacio Central', 'Facu Campazzo', 'PG'),
      makeTeam('el_pao', 'Panathinaikos Atenas', 'PAO', 'Atenas', '#127342', '#f5f5f5', 89, 'OAKA Arena', 'Kendrick Nunn', 'SG'),
      makeTeam('el_oly', 'Olympiakos El Pireo', 'OLY', 'El Pireo', '#c81f2a', '#f5f5f5', 89, 'Peace & Friendship', 'Sasha Vezenkov', 'PF'),
      makeTeam('el_fen', 'Fenerbahçe Estambul', 'FEN', 'Estambul', '#e6b325', '#142b5c', 88, 'Ülker Sports Arena', 'Nigel Hayes-Davis', 'PF'),
      makeTeam('el_bar', 'Condal Barcelona', 'BAR', 'Barcelona', '#193b75', '#a81c36', 87, 'Palau Blaugrana', 'Kevin Punter', 'SG'),
      makeTeam('el_mon', 'AS Mónaco Roca', 'MON', 'Mónaco', '#c81f2a', '#e6b325', 87, 'Gaston Médecin', 'Mike James', 'PG'),
      makeTeam('el_par', 'Partizan Belgrado', 'PAR', 'Belgrado', '#181b21', '#f4efe6', 86, 'Belgrade Arena', 'Carlik Jones', 'PG'),
      makeTeam('el_zal', 'Žalgiris Kaunas', 'ZAL', 'Kaunas', '#147842', '#f4efe6', 85, 'Žalgirio Arena', 'Sylvain Francisco', 'PG'),
    ],
  },
  nba_pro: {
    id: 'nba_pro', tier: 4, countryId: 'us',
    name: 'NBA · World Pro League', shortName: 'NBA Pro',
    description: 'La gran liga norteamericana y mundial: superestrellas atléticas, 6 faltas, anillo y legado GOAT.',
    gamesPerSeason: 16, playoffTeams: 4, baseSalary: 9500, difficultyScale: 1.22, minOvrToPromote: 99, foulLimit: 6,
    teams: [
      makeTeam('nba_bos', 'Boston Shamrocks', 'BOS', 'Boston', '#137a45', '#f2efe9', 92, 'North Garden', 'Jayson Mercer', 'SF'),
      makeTeam('nba_okc', 'Oklahoma Storm', 'OKC', 'Oklahoma City', '#1474b8', '#e85d22', 92, 'Plains Arena', 'Shai Alexander', 'PG'),
      makeTeam('nba_den', 'Denver Summit', 'DEN', 'Denver', '#182f5c', '#e3ad24', 91, 'Mile High Arena', 'Nikola Kovac', 'C'),
      makeTeam('nba_la', 'Los Angeles Crown', 'LAC', 'Los Ángeles', '#e3ab1c', '#232030', 90, 'Pacific Forum', 'Luka Valdés', 'PG'),
      makeTeam('nba_dal', 'Dallas Mavericks Pro', 'DAL', 'Dallas', '#12599e', '#dce3ed', 90, 'Lone Star Center', 'Kyrie Vance', 'SG'),
      makeTeam('nba_ny', 'New York Empire', 'NYE', 'Nueva York', '#1c53a8', '#eb6521', 89, 'Midtown Square', 'Jalen Brooks', 'PG'),
      makeTeam('nba_bay', 'Golden Bay Bridge', 'GBB', 'San Francisco', '#1d56b5', '#ebba28', 89, 'Bay Chase Center', 'Stephen Ward', 'PG'),
      makeTeam('nba_mia', 'Miami Blaze', 'MIA', 'Miami', '#b81d2c', '#14171c', 88, 'Biscayne Dome', 'Bam Holloway', 'PF'),
    ],
  },
};

export function getCountryById(countryId: string): CountryConfig {
  return COUNTRIES.find((c) => c.id === countryId) ?? COUNTRIES[0];
}

export function getLeagueById(leagueId: string): LeagueConfig {
  return WORLD_LEAGUES[leagueId] ?? WORLD_LEAGUES.es_feb;
}

export function createCustomHometownTeam(params: {
  city: string;
  clubName: string;
  primaryColor: string;
  secondaryColor: string;
  baseRating: number;
}): Team {
  const cleanCity = params.city.trim() || 'Tu Ciudad';
  const cleanName = params.clubName.trim() || `CB ${cleanCity}`;
  const short = cleanCity
    .replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñ]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'LOC';
  return {
    id: 'custom_hometown',
    name: cleanName,
    shortName: short,
    city: cleanCity,
    primaryColor: params.primaryColor,
    secondaryColor: params.secondaryColor,
    rating: params.baseRating,
    arenaName: `Pabellón de ${cleanCity}`,
    starName: 'Capitán Local',
    starPos: 'SG',
  };
}
