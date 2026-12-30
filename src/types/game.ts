export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export type SkillKey =
  | 'threePoint'
  | 'finishing'
  | 'passing'
  | 'handling'
  | 'athleticism'
  | 'defense';

export type RelationshipKey = 'coach' | 'teammates' | 'fans' | 'agent' | 'partner';

export type LeagueTierId = string;

export type MatchAttitude = 'conservative' | 'balanced' | 'all_out';

export type BadgeId =
  | 'clutch_gene'
  | 'floor_general'
  | 'aerial_finisher'
  | 'lockdown_wall'
  | 'sniper_675'
  | 'iron_man';

export interface BadgeDef {
  id: BadgeId;
  name: string;
  description: string;
  bonusText: string;
  requirementText: string;
}

export interface TeammateProfile {
  id: string;
  name: string;
  number: number;
  position: Position;
  ovr: number;
  archetype: string;
  skinTone: string;
  hairColor: string;
}

export interface ShotChartPoint {
  x: number; // logical court x [-7.5, 7.5]
  y: number; // logical court y [0, 14]
  made: boolean;
  isThree: boolean;
  swish: boolean;
}

export interface SocialFeedPost {
  id: string;
  author: string;
  handle: string;
  role: 'press' | 'fan' | 'teammate' | 'rival' | 'scout' | 'national';
  text: string;
  likes: number;
  roundLabel: string;
}

export interface InvestmentDef {
  id: string;
  name: string;
  sector: string;
  cost: number;
  baseReturnPerGame: number;
  volatility: number; // 0 = fixed income, >0 = market swing
  fanBonusPerGame?: number;
  description: string;
}

export interface OwnedInvestment {
  id: string;
  currentValue: number;
  totalEarned: number;
}

export interface SpecialEventInvite {
  kind: 'all_star_3pt' | 'copa_final' | 'national_fiba' | 'fiba_tournament_match' | 'continental_midweek';
  title: string;
  subtitle: string;
  opponentName: string;
  opponentId?: string;
  rewardCash: number;
  trophyTitle: string;
}

export interface PlayerAppearance {
  skinTone: string;
  hairColor: string;
  headbandColor: string | null;
  shoeColor: string;
}

export interface PlayerSkills {
  threePoint: number;
  finishing: number;
  passing: number;
  handling: number;
  athleticism: number;
  defense: number;
}

export interface Relationships {
  coach: number;
  teammates: number;
  fans: number;
  agent: number;
  partner: number;
}

export interface BoxScore {
  points: number;
  assists: number;
  rebounds: number;
  steals: number;
  blocks: number;
  fgMade: number;
  fgAttempted: number;
  threeMade: number;
  threeAttempted: number;
  ftMade: number;
  ftAttempted: number;
  turnovers: number;
  fouls: number;
  minutes: number;
  rating: number; // 1.0 - 10.0
}

export interface SeasonStats {
  gamesPlayed: number;
  points: number;
  assists: number;
  rebounds: number;
  steals: number;
  blocks: number;
  fgMade: number;
  fgAttempted: number;
  threeMade: number;
  threeAttempted: number;
  turnovers: number;
  ratingSum: number;
  mvpPoints: number;
  starsEarned: number;
  dunksCount: number;
  swishCount: number;
  clutchMakes: number;
}

export interface RivalStar {
  id: string;
  name: string;
  teamId: string;
  position: Position;
  ovr: number;
  gamesPlayed: number;
  points: number;
  assists: number;
  rebounds: number;
  mvpPoints: number;
}

export interface SponsorDeal {
  id: string;
  brand: string;
  title: string;
  description: string;
  minFans: number;
  minTier: number;
  bonusPerGame: number;
  signingCash: number;
  minAvgRating: number;
  durationGames: number;
}

export interface ActiveSponsor {
  dealId: string;
  brand: string;
  bonusPerGame: number;
  gamesLeft: number;
  minFans: number;
}

export interface CareerTrophy {
  season: number;
  leagueName: string;
  title: string;
  teamName: string;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  rating: number;
  arenaName: string;
  starName: string;
  starPos: Position;
}

export interface StandingEntry {
  teamId: string;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface LeagueConfig {
  id: LeagueTierId;
  tier: number;
  countryId: string;
  name: string;
  shortName: string;
  description: string;
  gamesPerSeason: number;
  playoffTeams: number;
  baseSalary: number;
  difficultyScale: number;
  minOvrToPromote: number;
  foulLimit: number;
  teams: Team[];
}

export interface MatchFixture {
  round: number;
  homeTeamId: string;
  awayTeamId: string;
  isPlayoff?: boolean;
  playoffStage?: 'Semifinal' | 'Final';
  isCup?: boolean;
  isNational?: boolean;
  isDerby?: boolean;
  isContinental?: boolean;
  nationalOpponent?: string;
  played: boolean;
  homeScore?: number;
  awayScore?: number;
}

export interface ShopItem {
  id: string;
  name: string;
  category: 'gear' | 'staff' | 'lifestyle';
  price: number;
  description: string;
  effectText: string;
  skillBoost?: Partial<PlayerSkills>;
  relationshipBoost?: Partial<Relationships>;
  energyRecoveryBonus?: number;
  moraleBonus?: number;
  incomePerGameBonus?: number;
}

export interface CareerEventChoice {
  id: string;
  label: string;
  hint: string;
  effects: {
    coach?: number;
    teammates?: number;
    fans?: number;
    agent?: number;
    partner?: number;
    morale?: number;
    energy?: number;
    money?: number;
    skillXp?: { skill: SkillKey; amount: number };
  };
  outcomeText: string;
}

export interface CareerEvent {
  id: string;
  category: 'press' | 'locker' | 'sponsor' | 'rival' | 'national' | 'personal';
  title: string;
  speaker: string;
  body: string;
  minTier?: number;
  choices: CareerEventChoice[];
}

export interface TransferOffer {
  id: string;
  teamId: string;
  leagueId: LeagueTierId;
  salaryPerGame: number;
  winBonus: number;
  pointBonus: number;
  role: 'Estrella' | 'Titular' | 'Sexto Hombre';
  signingBonus: number;
  seasons: number;
  patience: number;
  tag?: string;
}

export interface PlayerProfile {
  name: string;
  number: number;
  position: Position;
  age: number;
  appearance: PlayerAppearance;
  skills: PlayerSkills;
  relationships: Relationships;
  energy: number;
  morale: number;
  money: number;
  followers: number;
  salaryPerGame: number;
  winBonus: number;
  pointBonus: number;
  sponsorBonus: number;
  energyDrinks: number;
  injuryGamesLeft: number;
  injuryName: string | null;
  ownedItems: string[];
  investments: OwnedInvestment[];
  badges: BadgeId[];
  activeSponsor: ActiveSponsor | null;
  role: 'Suplente' | 'Sexto Hombre' | 'Titular' | 'Estrella';
  ovr: number;
}

export type CareerStage = 'youth' | 'pro' | 'retired';
export type ArenaStyle = 'neighborhood' | 'european' | 'nba' | 'streetball';
export type FamilyStage = 'single' | 'dating' | 'engaged' | 'family';
export type HousingTier = 'shared_flat' | 'city_penthouse' | 'luxury_villa';
export type RehabPlan = 'rest' | 'intensive' | 'infiltration';

export interface OwnedHome {
  tier: HousingTier;
  city: string;
  countryId: string;
  purchasePrice: number;
  currentValue: number;
}

export interface RetiredJersey {
  teamId: string;
  teamName: string;
  number: number;
  seasonRetired: number;
}

export interface DraftNightOffer {
  id: string;
  kind: 'nba_draft' | 'euro_pro' | 'domestic_pro';
  pickNumber?: number;
  teamId: string;
  leagueId: LeagueTierId;
  headline: string;
  salaryPerGame: number;
  signingBonus: number;
  role: 'Estrella' | 'Titular' | 'Sexto Hombre';
}

export interface DraftNightState {
  combineScore: number;
  projectedPick: number;
  headline: string;
  offers: DraftNightOffer[];
}

export interface FibaTournamentMatch {
  stage: 'quarterfinal' | 'semifinal' | 'final';
  homeCountryId: string;
  awayCountryId: string;
  homeScore?: number;
  awayScore?: number;
  played: boolean;
}

export interface FibaTournamentState {
  kind: 'continental' | 'world_cup' | 'olympics';
  name: string;
  season: number;
  stage: 'quarterfinal' | 'semifinal' | 'final' | 'completed';
  matches: FibaTournamentMatch[];
  medal?: 'Oro' | 'Plata' | 'Bronce' | null;
  opponentCountryId: string;
}

export interface ContinentalCampaignState {
  name: string;
  stage: 'group' | 'final_four_semi' | 'final_four_final' | 'eliminated' | 'champion';
  wins: number;
  losses: number;
  nextOpponentId: string;
  nextOpponentName: string;
  nextMatchDueRound: number;
}

export interface PressConferenceChoice {
  id: string;
  tone: string;
  quote: string;
  effects: {
    coach?: number;
    teammates?: number;
    fans?: number;
    agent?: number;
    morale?: number;
    followers?: number;
  };
  headline: string;
}

export interface PressConferencePrompt {
  matchSummary: string;
  isWin: boolean;
  isDerby: boolean;
  question: string;
  reporter: string;
  choices: PressConferenceChoice[];
}

export interface PostRetirementState {
  role: 'coach' | 'president';
  clubName: string;
  clubCity: string;
  clubPrimaryColor: string;
  clubSecondaryColor: string;
  leagueName: string;
  tier: number;
  budget: number;
  rosterOvr: number;
  arenaLevel: number;
  season: number;
  wins: number;
  losses: number;
  titlesWon: number;
  tactic: 'pace_and_space' | 'grit_defense' | 'pick_and_roll';
  log: string[];
}

export interface CareerState {
  version: number;
  careerStage: CareerStage;
  countryId: string;
  hometown: string;
  customTeam: Team | null;
  hometownLeagueId: string | null;
  player: PlayerProfile;
  season: number;
  leagueId: LeagueTierId;
  teamId: string;
  roster: TeammateProfile[];
  currentRound: number;
  attitude: MatchAttitude;
  standings: StandingEntry[];
  rivalStars: RivalStar[];
  schedule: MatchFixture[];
  inPlayoffs: boolean;
  playoffMatches: MatchFixture[];
  seasonStats: SeasonStats;
  shotChart: ShotChartPoint[];
  socialFeed: SocialFeedPost[];
  pendingSpecialEvent: SpecialEventInvite | null;
  pendingDraft: DraftNightState | null;
  activeFibaTournament: FibaTournamentState | null;
  continentalCampaign: ContinentalCampaignState | null;
  pendingPressConference: PressConferencePrompt | null;
  allStarDoneThisSeason: boolean;
  cupDoneThisSeason: boolean;
  nationalCaps: number;
  familyStage: FamilyStage;
  childrenCount: number;
  home: OwnedHome;
  clubSeasonsMap: Record<string, number>;
  retiredJerseys: RetiredJersey[];
  postRetirement: PostRetirementState | null;
  injurySeverity: 'none' | 'minor' | 'major';
  rehabDoneThisRound: boolean;
  careerTotals: {
    games: number;
    points: number;
    assists: number;
    rebounds: number;
    steals: number;
    blocks: number;
    stars: number;
    wins: number;
  };
  trophies: CareerTrophy[];
  recentMatches: Array<{
    round: number;
    opponentName: string;
    isHome: boolean;
    teamScore: number;
    oppScore: number;
    box: BoxScore;
    stars: number;
  }>;
  pendingEvent: CareerEvent | null;
  pendingOffers: TransferOffer[];
  trainedThisRound: boolean;
  socialUsedThisRound: boolean;
  goatScore: number;
  /* ====== v6 Deep Career RPG, Legacy & Custom Gear ====== */
  mentorId?: string | null;
  nemesisIds?: string[];
  signatureShoe?: {
    name: string;
    brand: string;
    primaryColor: string;
    accentColor: string;
    royaltyPerGame: number;
    pairsSold: number;
  } | null;
  recentGames?: Array<{
    round: number;
    season: number;
    points: number;
    assists: number;
    rebounds: number;
    rating: number;
    won: boolean;
    opponentShort: string;
  }>;
  seasonAwardsHistory?: Array<{
    season: number;
    leagueName: string;
    mvp: string;
    dpoy: string;
    roy: string;
    sixthMan: string;
    heroAwards: string[];
  }>;
  legacyMilestones?: string[];
  visualGear?: {
    shoePrimary: string;
    shoeAccent: string;
    sleeveColor: string | null;
    headbandColor: string | null;
  };
  /* ====== v9 Next-Gen Living World, Signature Form & Extra Modes ====== */
  shotStyle?: 'classic' | 'quick_curry' | 'high_durant' | 'fade_dirk';
  matchFormat?: 'score_hero_chain' | 'full_5v5';
  duoChemistry?: Record<string, number>;
  jerseySwaps?: Array<{
    playerName: string;
    teamName: string;
    teamColor: string;
    number: number;
    season: number;
  }>;
  recordBook?: {
    singleGamePoints: { value: number; holder: string; season: number };
    singleGameThrees: { value: number; holder: string; season: number };
    singleGameAssists: { value: number; holder: string; season: number };
  };
  streetballWins?: number;
  dunkContestTrophies?: number;
}

/* ====== On-Court 2.5D Tactical Play Types ====== */

export type PlayKind =
  | 'pick_and_roll'
  | 'give_and_go'
  | 'fast_break'
  | 'alley_oop'
  | 'corner_three'
  | 'spain_swing'
  | 'iso_drive'
  | 'ato_inbound'
  | 'post_up_fade'
  | 'clutch_buzzer'
  | 'free_throw'
  | 'defense_stop';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CourtActor {
  id: string;
  name: string;
  number: number;
  team: 'offense' | 'defense';
  isHero: boolean;
  pos: Vec2;
  vel: Vec2;
  targetPos: Vec2;
  secondaryTarget?: Vec2;
  z: number;
  vz: number;
  facing: number;
  hasBall: boolean;
  pose: 'idle' | 'dribble' | 'run' | 'pass' | 'shoot' | 'dunk' | 'defend' | 'jump_block' | 'celebrate' | 'screen';
  poseTimer: number;
  skinTone: string;
  hairColor: string;
  headbandColor: string | null;
  jerseyColor: string;
  accentColor: string;
  shoePrimary?: string;
  shoeAccent?: string;
  sleeveColor?: string | null;
  isScreener?: boolean;
  position?: Position;
  shotStyle?: 'classic' | 'quick_curry' | 'high_durant' | 'fade_dirk';
  speed: number;
  cutDelay: number;
  skillRating: number;
}

export interface PlayObjective {
  id: string;
  description: string;
  checkType: 'score_play' | 'swish' | 'assist' | 'dunk_or_oop' | 'three_pt' | 'clean_play' | 'defend_stop';
  achieved: boolean;
}

export interface MatchStarGoal {
  star: 1 | 2 | 3;
  label: string;
  achieved: boolean;
}

export interface PlayScenario {
  id: string;
  kind: PlayKind;
  title: string;
  subtitle: string;
  instruction: string;
  quarter: number;
  gameClockSec: number;
  shotClockSec: number;
  actors: CourtActor[];
  maxPasses: number;
  passesMade: number;
  pointsValue: 1 | 2 | 3;
  isClutch: boolean;
  bonusObjective: PlayObjective;
}

export interface PlayOutcome {
  success: boolean;
  pointsScored: number;
  heroScored: boolean;
  heroAssisted: boolean;
  heroSteal: boolean;
  heroBlock: boolean;
  heroRebound: boolean;
  turnover: boolean;
  foulCommitted?: boolean;
  andOne?: boolean;
  swish: boolean;
  dunk: boolean;
  threePointer: boolean;
  freeThrow: boolean;
  shotPoint?: ShotChartPoint;
  summary: string;
  ratingDelta: number;
  bonusAchieved: boolean;
}
