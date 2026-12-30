import { describe, expect, it } from 'vitest';
import { COUNTRIES, WORLD_LEAGUES, getActiveLeague, getTeamInCareer } from '../data/leagues.ts';
import {
  CAREER_SCHEMA_VERSION,
  acceptTransferOffer,
  applyMatchResult,
  buyEnergyDrink,
  buyInvestment,
  buyShopItem,
  consumeEnergyDrink,
  createNewCareer,
  evaluateBadges,
  getMvpLeaderboard,
  getNetWorth,
  getNextFixtureForPlayer,
  getScoutingReport,
  negotiateOffer,
  performSocialActivity,
  requestMidSeasonTrade,
  requestWorldLeagueTransfer,
  resolveSpecialEvent,
  sellInvestment,
  signSponsorDeal,
  trainSkill,
} from '../sim/career.ts';
import { createLiveMatch, recordPlayOutcome } from '../sim/match.ts';
import { migrateCareerSave } from '../sim/storage.ts';

describe('Career RPG & Live Match Simulation (v4 Global + Hometown Club)', () => {
  it('ships 14 playable countries and 29 global leagues including EuroLeague and NBA Pro', () => {
    expect(COUNTRIES.length).toBe(14);
    expect(Object.keys(WORLD_LEAGUES).length).toBe(29);
    expect(WORLD_LEAGUES.euroleague).toBeDefined();
    expect(WORLD_LEAGUES.nba_pro).toBeDefined();
  });

  it('creates a rookie career with a custom hometown club in any country (e.g. Argentina / Rosario)', () => {
    const career = createNewCareer({
      name: 'Manu Ríos',
      number: 20,
      position: 'SG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'ar',
      hometown: 'Rosario',
      useCustomClub: true,
      customClubName: 'Rosario Basket Club',
      customPrimaryColor: '#54a8e8',
      customSecondaryColor: '#f5f7fa',
    });

    expect(career.countryId).toBe('ar');
    expect(career.hometown).toBe('Rosario');
    expect(career.leagueId).toBe('ar_asc');
    expect(career.teamId).toBe('custom_hometown');
    expect(career.customTeam?.name).toBe('Rosario Basket Club');
    expect(career.customTeam?.arenaName).toBe('Pabellón de Rosario');

    const activeLeague = getActiveLeague(career);
    expect(activeLeague.teams.some((t) => t.id === 'custom_hometown')).toBe(true);
    expect(getTeamInCareer(career, 'custom_hometown').team.name).toBe('Rosario Basket Club');
    expect(career.roster.length).toBe(4);
    expect(career.roster.every((r) => r.position !== 'SG')).toBe(true);
    expect(career.socialFeed.length).toBeGreaterThanOrEqual(2);
    expect(career.rivalStars.length).toBe(activeLeague.teams.length - 1);
    expect(getScoutingReport(career).projection).toContain('Rosario');
  });

  it('supports drills, drinks, social life, sponsors, investments, net worth, trades, and world transfers', () => {
    const career = createNewCareer({
      name: 'Test Player',
      number: 11,
      position: 'SG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Sevilla',
    });
    const before3pt = career.player.skills.threePoint;
    const t1 = trainSkill(career, 'threePoint', 3);
    expect(t1.gained).toBe(4);
    expect(career.player.skills.threePoint).toBe(before3pt + 4);

    const drinkBefore = career.player.energy;
    expect(consumeEnergyDrink(career).ok).toBe(true);
    expect(career.player.energy).toBeGreaterThan(drinkBefore);

    career.player.money = 5000;
    expect(buyEnergyDrink(career).ok).toBe(true);
    expect(buyShopItem(career, 'shoes_grip').ok).toBe(true);

    expect(buyInvestment(career, 'inv_campus').ok).toBe(true);
    expect(getNetWorth(career)).toBeGreaterThanOrEqual(career.player.money);
    expect(sellInvestment(career, 'inv_campus').ok).toBe(true);

    const partnerBefore = career.player.relationships.partner;
    expect(performSocialActivity(career, 'partner_date').ok).toBe(true);
    expect(career.player.relationships.partner).toBeGreaterThan(partnerBefore);

    career.player.relationships.fans = 65;
    expect(signSponsorDeal(career, 'sp_local_shop').ok).toBe(true);
    expect(career.player.activeSponsor?.brand).toBe('Deportes Barrio');

    const oldTeam = career.teamId;
    expect(requestMidSeasonTrade(career).ok).toBe(true);
    expect(career.teamId).not.toBe(oldTeam);

    // Direct cross-border transfer to Japan B2 (OVR 55+) should succeed, while NBA Pro (OVR 84+) is gated
    expect(requestWorldLeagueTransfer(career, 'nba_pro').ok).toBe(false);
    expect(requestWorldLeagueTransfer(career, 'jp_b2').ok).toBe(true);
    expect(career.leagueId).toBe('jp_b2');
  });

  it('records shot chart, paycheck taxes/fees, CourtFeed posts, and unlocks badges', () => {
    const career = createNewCareer({
      name: 'Marc Gasolito',
      number: 33,
      position: 'C',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Barcelona',
    });
    const fixture = getNextFixtureForPlayer(career)!;
    const league = getActiveLeague(career);
    const home = getTeamInCareer(career, fixture.homeTeamId).team;
    const away = getTeamInCareer(career, fixture.awayTeamId).team;

    const match = createLiveMatch({
      fixture,
      homeTeam: home,
      awayTeam: away,
      playerTeamId: career.teamId,
      player: career.player,
      roster: career.roster,
      league,
      attitude: 'all_out',
      seedOffset: 1,
    });

    while (!match.finished) {
      recordPlayOutcome(
        match,
        {
          success: true,
          pointsScored: 3,
          heroScored: true,
          heroAssisted: false,
          heroSteal: false,
          heroBlock: false,
          heroRebound: false,
          turnover: false,
          andOne: true,
          swish: true,
          dunk: true,
          threePointer: false,
          freeThrow: false,
          shotPoint: { x: 0.4, y: 2.1, made: true, isThree: false, swish: true },
          summary: '2+1 brutal.',
          ratingDelta: 0.8,
          bonusAchieved: true,
        },
        career.player,
      );
    }

    const res = applyMatchResult(career, fixture, match.homeScore, match.awayScore, match.box, match.starsEarned, {
      shots: match.shots,
      dunksInMatch: match.dunksInMatch,
      swishesInMatch: match.swishesInMatch,
      clutchMade: match.clutchMade,
    });

    expect(res.paycheck.taxes).toBeGreaterThan(0);
    expect(res.paycheck.agentFee).toBeGreaterThan(0);
    expect(res.paycheck.netEarned).toBeGreaterThan(0);
    expect(career.shotChart.length).toBeGreaterThan(0);
    expect(career.socialFeed.length).toBeGreaterThan(2);
    expect(career.player.followers).toBeGreaterThan(1240);

    career.seasonStats.threeMade = 8;
    const unlocked = evaluateBadges(career);
    expect(unlocked).toContain('sniper_675');

    const mvpBoard = getMvpLeaderboard(career);
    expect(mvpBoard.length).toBe(league.teams.length);
  });

  it('resolves country-specific FIBA national team matches and global cross-border season-end offers', () => {
    const career = createNewCareer({
      name: 'Facu Camp',
      number: 7,
      position: 'PG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'ar',
      hometown: 'Córdoba',
      useCustomClub: true,
      customClubName: 'CB Córdoba',
    });
    career.pendingSpecialEvent = {
      kind: 'national_fiba',
      title: '🇦🇷 Convocatoria Selección de Argentina (FIBA)',
      subtitle: 'Argentina vs España',
      opponentName: 'España',
      rewardCash: 1000,
      trophyTitle: 'Ventana FIBA vs España',
    };
    const natRes = resolveSpecialEvent(career, true, '84-78');
    expect(career.nationalCaps).toBe(1);
    expect(natRes.message).toContain('Argentina');
    expect(career.trophies[0].teamName).toContain('Argentina');

    career.player.skills.passing = 86;
    career.player.skills.threePoint = 84;
    career.player.skills.handling = 84;
    career.player.ovr = 84;

    let guard = 0;
    while (career.pendingOffers.length === 0 && guard < 20) {
      guard++;
      const fix = getNextFixtureForPlayer(career)!;
      const isHome = fix.homeTeamId === career.teamId;
      applyMatchResult(
        career,
        fix,
        isHome ? 88 : 74,
        isHome ? 74 : 88,
        {
          points: 22,
          assists: 8,
          rebounds: 5,
          steals: 2,
          blocks: 0,
          fgMade: 9,
          fgAttempted: 15,
          threeMade: 3,
          threeAttempted: 5,
          ftMade: 1,
          ftAttempted: 1,
          turnovers: 1,
          fouls: 2,
          minutes: 32,
          rating: 8.8,
        },
        3,
      );
    }

    // Should offer renewal + domestic promotion (ar_lnb) + foreign international offer + elite offer
    expect(career.pendingOffers.length).toBeGreaterThanOrEqual(3);
    expect(career.pendingOffers.some((o) => o.leagueId === 'ar_lnb')).toBe(true);
    expect(career.pendingOffers.some((o) => o.id.startsWith('offer_intl_'))).toBe(true);

    const promoOffer = career.pendingOffers.find((o) => o.leagueId === 'ar_lnb')!;
    const startPatience = promoOffer.patience;
    negotiateOffer(career, promoOffer.id, 'salary');
    expect(promoOffer.patience).toBe(startPatience - 1);

    expect(acceptTransferOffer(career, promoOffer.id)).toBe(true);
    expect(career.season).toBe(2);
    expect(career.leagueId).toBe('ar_lnb');
    expect(career.roster.length).toBe(4);
  });

  it('migrates legacy v3 saves (cantera/leb/acb/elite) cleanly to v4 global schema', () => {
    const legacy = createNewCareer({
      name: 'Old Save',
      number: 8,
      position: 'SF',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
    });
    const fakeV3 = {
      ...legacy,
      version: 3,
      leagueId: 'acb',
      teamId: 'a_madrid',
      countryId: undefined,
      hometown: undefined,
    } as unknown as Parameters<typeof migrateCareerSave>[0];

    const migrated = migrateCareerSave(fakeV3)!;
    expect(migrated.version).toBe(CAREER_SCHEMA_VERSION);
    expect(migrated.leagueId).toBe('es_acb');
    expect(migrated.countryId).toBe('es');
    expect(migrated.hometown).toBe('Madrid');
    expect(migrated.careerStage).toBe('pro');
    expect(migrated.home.tier).toBe('shared_flat');
    expect(getActiveLeague(migrated).teams.some((t) => t.id === migrated.teamId)).toBe(true);
  });

  it('runs Youth (16yo) -> Draft Night Combine -> Pro transition cleanly', async () => {
    const v5 = await import('../sim/v5Systems.ts');
    const career = createNewCareer({
      name: 'Luka Jr',
      number: 77,
      position: 'PG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Málaga',
      startStage: 'youth',
      useCustomClub: true,
      customClubName: 'CB Málaga Sur',
    });
    expect(career.careerStage).toBe('youth');
    expect(career.player.age).toBe(16);
    expect(v5.resolveArenaStyle(career)).toBe('neighborhood');

    career.pendingDraft = v5.generateDraftNightState(career);
    expect(career.pendingDraft.offers.length).toBe(3);
    expect(career.pendingDraft.projectedPick).toBeGreaterThanOrEqual(1);
    expect(career.pendingDraft.projectedPick).toBeLessThanOrEqual(30);

    const draftRes = v5.acceptDraftOffer(career, career.pendingDraft.offers[0].id);
    expect(draftRes.ok).toBe(true);
    expect(career.careerStage).toBe('pro');
    expect(career.player.age).toBeGreaterThanOrEqual(18);
    expect(career.pendingDraft).toBeNull();
  });

  it('plays full FIBA tournament bracket (QF -> SF -> Final -> Gold) and Continental Final Four', async () => {
    const v5 = await import('../sim/v5Systems.ts');
    const career = createNewCareer({
      name: 'Pau Leyenda',
      number: 16,
      position: 'PF',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Sant Boi',
      startStage: 'pro',
    });

    // Full FIBA tournament QF -> SF -> Final
    career.activeFibaTournament = v5.createFibaTournament(career);
    career.pendingSpecialEvent = v5.buildFibaTournamentInvite(career);
    expect(career.activeFibaTournament.stage).toBe('quarterfinal');
    resolveSpecialEvent(career, true, '88-79', 88, 79);
    expect(career.activeFibaTournament.stage).toBe('semifinal');
    resolveSpecialEvent(career, true, '84-80', 84, 80);
    expect(career.activeFibaTournament.stage).toBe('final');
    resolveSpecialEvent(career, true, '92-85', 92, 85);
    expect(career.activeFibaTournament.stage).toBe('completed');
    expect(career.activeFibaTournament.medal).toBe('Oro');
    expect(career.trophies.some((t) => t.title.includes('Oro'))).toBe(true);

    // Continental double competition -> Final Four Champion
    career.leagueId = 'es_acb';
    career.teamId = 'acb_mad';
    career.continentalCampaign = v5.createContinentalCampaign(career);
    expect(career.continentalCampaign).not.toBeNull();
    career.pendingSpecialEvent = v5.buildContinentalInvite(career);
    resolveSpecialEvent(career, true, '82-74', 82, 74);
    career.pendingSpecialEvent = v5.buildContinentalInvite(career);
    resolveSpecialEvent(career, true, '85-77', 85, 77);
    expect(career.continentalCampaign?.stage).toBe('final_four_semi');
    career.pendingSpecialEvent = v5.buildContinentalInvite(career);
    resolveSpecialEvent(career, true, '81-76', 81, 76);
    expect(career.continentalCampaign?.stage).toBe('final_four_final');
    career.pendingSpecialEvent = v5.buildContinentalInvite(career);
    resolveSpecialEvent(career, true, '89-84', 89, 84);
    expect(career.continentalCampaign?.stage).toBe('champion');
    expect(career.trophies.some((t) => t.title.includes('Final Four'))).toBe(true);
  });

  it('supports Live AI Market, Derbies, Rehab, Press Conferences, Housing, Family, Jersey Retirement & Post-Retirement', async () => {
    const v5 = await import('../sim/v5Systems.ts');
    const career = createNewCareer({
      name: 'Sergio Maestro',
      number: 23,
      position: 'SG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Madrid',
      startStage: 'pro',
    });

    // Historic derby detection
    expect(v5.isDerbyMatchup(career, 'acb_mad', 'acb_bar')).toBe(true);
    expect(v5.isDerbyMatchup(career, 'nba_bos', 'nba_la')).toBe(true);

    // Live AI transfer market
    const moveHeadline = v5.simulateAiMarketMoves(career);
    expect(moveHeadline).toContain('TRASPASO IA');

    // Injury rehabilitation plans
    career.player.injuryName = 'Esguince grado II de tobillo';
    career.player.injuryGamesLeft = 2;
    career.injurySeverity = 'major';
    career.player.money = 12000;
    expect(v5.applyRehabPlan(career, 'intensive').ok).toBe(true);
    expect(career.player.injuryGamesLeft).toBe(1);
    career.rehabDoneThisRound = false;
    expect(v5.applyRehabPlan(career, 'infiltration').ok).toBe(true);
    expect(career.player.injuryGamesLeft).toBe(0);

    // Housing upgrade & Family milestones
    expect(v5.upgradeHousing(career, 'city_penthouse').ok).toBe(true);
    expect(career.home.tier).toBe('city_penthouse');
    career.player.relationships.partner = 90;
    expect(v5.advanceFamilyStage(career).ok).toBe(true);
    expect(career.familyStage).toBe('dating');

    // Jersey retirement & Post-Retirement President mode
    const retRes = v5.retireAndStartSecondCareer(career, 'president');
    expect(retRes.ok).toBe(true);
    expect(career.careerStage).toBe('retired');
    expect(career.retiredJerseys.length).toBeGreaterThanOrEqual(1);
    expect(career.postRetirement?.role).toBe('president');

    expect(v5.runPostRetirementAction(career, 'sign_star').ok).toBe(true);
    expect(v5.runPostRetirementAction(career, 'sim_season').ok).toBe(true);
    expect(career.postRetirement?.season).toBe(2);
  });

  it('supports Dynamic GOAT Ranking, Veteran Mentors, Nemesis Rivalries, Season Awards, Signature Shoe & JSON Export/Import', async () => {
    const v6 = await import('../sim/v6Systems.ts');
    const storage = await import('../sim/storage.ts');
    const settings = await import('../sim/settings.ts');

    const career = createNewCareer({
      name: 'Lucas Estelar',
      number: 11,
      position: 'PG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: '#f4efe6', shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Valencia',
      startStage: 'pro',
    });

    // Dynamic GOAT Ranking (Fan vs Media + HoF %)
    const goat = v6.getDynamicGoatRanking(career);
    expect(goat.entries.some((e) => e.isHero)).toBe(true);
    expect(goat.heroFanRank).toBeGreaterThanOrEqual(1);
    expect(goat.hofProbabilityPct).toBeGreaterThanOrEqual(4);

    // Veteran Mentor selection & 1.5x XP multiplier
    const mentors = v6.getAvailableMentors(career);
    expect(mentors.length).toBeGreaterThan(0);
    const chosen = mentors[0];
    expect(v6.selectVeteranMentor(career, chosen.id).ok).toBe(true);
    expect(v6.getMentorTrainingMultiplier(career, chosen.specialty)).toBe(1.5);

    // Nemesis Rivalries & Season Awards Race
    const nemeses = v6.getLeagueNemesisList(career);
    expect(nemeses.length).toBeGreaterThan(0);
    expect(v6.getActiveNemesisForOpponent(career, nemeses[0].teamId)?.id).toBe(nemeses[0].id);

    const awards = v6.getSeasonAwardsRace(career);
    expect(awards.map((a) => a.award)).toEqual(['MVP', 'DPOY', 'ROY', '6MOTY']);

    // Signature Shoe creation & 3D gear sync
    career.player.ovr = 78;
    const shoeRes = v6.createSignatureShoe(career, {
      name: 'Estelar Air 1',
      brand: 'AeroKicks',
      primaryColor: '#111827',
      accentColor: '#e6b325',
    });
    expect(shoeRes.ok).toBe(true);
    expect(career.signatureShoe?.name).toBe('Estelar Air 1');
    expect(career.visualGear?.shoePrimary).toBe('#111827');

    // JSON export/import round-trip
    const exported = storage.exportCareerJson(career);
    const imported = storage.importCareerJson(exported);
    expect(imported.ok).toBe(true);
    expect(imported.career?.player.name).toBe('Lucas Estelar');
    expect(imported.career?.signatureShoe?.name).toBe('Estelar Air 1');

    // Difficulty modifiers check
    expect(settings.getDifficultyModifiers('arcade').sweetWindowScale).toBeGreaterThan(1);
    expect(settings.getDifficultyModifiers('hall_of_fame').sweetWindowScale).toBeLessThan(1);
  });

  it('appends playable Overtime sudden-death play when regulation ends tied', async () => {
    const matchSim = await import('../sim/match.ts');
    const career = createNewCareer({
      name: 'Clutch Hero',
      number: 7,
      position: 'SG',
      appearance: { skinTone: '#e0a97f', hairColor: '#181617', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Madrid',
      startStage: 'pro',
    });
    const league = getActiveLeague(career);
    const fixture = getNextFixtureForPlayer(career)!;
    const home = league.teams.find((t) => t.id === fixture.homeTeamId)!;
    const away = league.teams.find((t) => t.id === fixture.awayTeamId)!;
    const live = matchSim.createLiveMatch({
      fixture,
      homeTeam: home,
      awayTeam: away,
      playerTeamId: career.teamId,
      player: career.player,
      roster: career.roster,
      league,
      attitude: 'balanced',
      seedOffset: 1,
    });

    // Jump to final regulation play with tied score
    live.currentPlayIndex = live.plays.length - 1;
    live.homeScore = 78;
    live.awayScore = 78;
    matchSim.recordPlayOutcome(
      live,
      {
        success: false,
        pointsScored: 0,
        heroScored: false,
        heroAssisted: false,
        heroSteal: false,
        heroBlock: false,
        heroRebound: false,
        turnover: false,
        swish: false,
        dunk: false,
        threePointer: false,
        freeThrow: false,
        summary: 'Fallo al límite',
        ratingDelta: -0.2,
        bonusAchieved: false,
      },
      career.player,
    );

    expect(live.finished).toBe(false);
    expect(live.overtimeCount).toBe(1);
    expect(live.plays.length).toBe(7);
    expect(live.plays[6].quarter).toBe(5);
  });

  it('generates valid ato_inbound and post_up_fade scenarios and exposes them in the coach playbook', async () => {
    const playsMod = await import('../engine/plays.ts');
    const v5Mod = await import('../data/v5Data.ts');
    const career = createNewCareer({
      name: 'Pau Test',
      number: 16,
      position: 'PF',
      appearance: { skinTone: '#e8b691', hairColor: '#2a1c14', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Barcelona',
      startStage: 'pro',
    });
    const league = getActiveLeague(career);
    const myTeam = getTeamInCareer(career, career.teamId).team;
    const oppTeam = league.teams.find((t) => t.id !== myTeam.id) ?? league.teams[0];

    const ato = playsMod.createPlayScenario({
      index: 1,
      kind: 'ato_inbound',
      quarter: 4,
      gameClockSec: 18,
      player: career.player,
      team: myTeam,
      opponent: oppTeam,
      league,
      seed: 42,
      roster: career.roster,
    });
    expect(ato.kind).toBe('ato_inbound');
    expect(ato.actors.some((a) => a.isHero && !a.hasBall)).toBe(true);
    expect(ato.actors.some((a) => a.team === 'offense' && !a.isHero && a.hasBall)).toBe(true);
    expect(ato.actors.some((a) => a.team === 'offense' && a.isScreener)).toBe(true);

    const postUp = playsMod.createPlayScenario({
      index: 2,
      kind: 'post_up_fade',
      quarter: 3,
      gameClockSec: 95,
      player: career.player,
      team: myTeam,
      opponent: oppTeam,
      league,
      seed: 99,
      roster: career.roster,
    });
    expect(postUp.kind).toBe('post_up_fade');
    expect(postUp.actors.some((a) => a.isHero && a.hasBall)).toBe(true);
    expect(postUp.actors.filter((a) => a.team === 'defense').length).toBe(3);

    const playbookKinds = v5Mod.COACH_PLAYBOOK_OPTIONS.map((o) => o.kind);
    expect(playbookKinds).toContain('ato_inbound');
    expect(playbookKinds).toContain('post_up_fade');
  });

  it('tracks v9 Living World Hot Zones, Record Book, Dynamic Duos, Jersey Swaps, and deterministic Daily Challenge', async () => {
    const lw = await import('../sim/livingWorld.ts');
    const career = createNewCareer({
      name: 'Luka NextGen',
      number: 77,
      position: 'PG',
      appearance: { skinTone: '#e8b691', hairColor: '#2a1c14', headbandColor: null, shoeColor: '#fff' },
      countryId: 'es',
      hometown: 'Madrid',
      startStage: 'pro',
    });
    lw.ensureLivingWorldState(career);
    expect(career.shotStyle).toBe('classic');
    expect(career.recordBook?.singleGamePoints.value).toBe(38);

    // Hot Zones: 3/3 in top of the key -> hot!
    career.shotChart.push(
      { x: 0.2, y: 8.6, made: true, isThree: true, swish: true },
      { x: -0.4, y: 8.5, made: true, isThree: true, swish: false },
      { x: 0.1, y: 8.8, made: true, isThree: true, swish: true },
    );
    const zones = lw.computeHotZones(career.shotChart);
    expect(zones.find((z) => z.id === 'top_key')?.isHot).toBe(true);
    expect(lw.isPointInHotZone(career.shotChart, { x: 0, y: 8.7 })).toBe(true);

    // Break league record + grow Dynamic Duo + collect Jersey Swap
    career.duoChemistry![career.roster[0].id] = 60;
    const headlines = lw.updateLivingWorldAfterMatch(
      career,
      { points: 44, threeMade: 9, assists: 12 },
      'Nikola Rival',
      'Belgrado Black',
      '#18181b',
    );
    expect(headlines.length).toBeGreaterThanOrEqual(4);
    expect(career.recordBook!.singleGamePoints.value).toBe(44);
    expect(career.recordBook!.singleGameThrees.value).toBe(9);
    expect(career.recordBook!.singleGameAssists.value).toBe(12);
    expect(career.jerseySwaps!.some((j) => j.playerName === 'Nikola Rival')).toBe(true);
    expect(lw.getActiveDynamicDuo(career)?.mateName).toBe(career.roster[0].name);

    // Deterministic Daily Clutch Challenge for same date
    const d1 = lw.getDailyClutchChallenge(new Date('2026-12-30T09:00:00Z'));
    const d2 = lw.getDailyClutchChallenge(new Date('2026-12-30T21:30:00Z'));
    expect(d1.dateKey).toBe(d2.dateKey);
    expect(d1.title).toBe(d2.title);
    expect(d1.rewardCash).toBeGreaterThan(1000);
  });
});

