import type { CareerState, MatchAttitude, ShotChartPoint, SkillKey, SpecialEventInvite } from '../types/game.ts';
import menuHeroBgUrl from '../assets/textures/menu_hero_bg.jpg';
import { ENERGY_DRINK_PRICE, SHOP_ITEMS, SPONSOR_DEALS } from '../data/items.ts';
import {
  COUNTRIES,
  WORLD_LEAGUES,
  getActiveLeague,
  getCountryById,
  getLeagueById,
  getLeagueFlagAndRegion,
  getTeamInCareer,
} from '../data/leagues.ts';
import { BADGE_DEFS, INVESTMENTS } from '../data/realism.ts';
import { FAMILY_STAGE_META, HOUSING_DEFS } from '../data/v5Data.ts';
import { audio } from '../engine/audio.ts';
import {
  acceptTransferOffer,
  applyEventChoice,
  buyEnergyDrink,
  buyInvestment,
  buyShopItem,
  consumeEnergyDrink,
  getMinOvrForLeague,
  getMvpLeaderboard,
  getNetWorth,
  getNextFixtureForPlayer,
  getScoutingReport,
  payPrivatePhysioForInjury,
  performSocialActivity,
  requestMidSeasonTrade,
  requestWorldLeagueTransfer,
  restPlayer,
  sellInvestment,
  setMatchAttitude,
  signSponsorDeal,
  skipInjuredRound,
  sortStandings,
  trainSkill,
} from '../sim/career.ts';
import {
  acceptDraftOffer,
  advanceFamilyStage,
  applyPressConferenceChoice,
  applyRehabPlan,
  isDerbyMatchup,
  retireAndStartSecondCareer,
  runPostRetirementAction,
  upgradeHousing,
} from '../sim/v5Systems.ts';
import {
  openConfirmResetModal,
  openDraftNightModal,
  openEventModal,
  openHelpModal,
  openPressConferenceModal,
  openSettingsAndSlotsModal,
  openTransferOffersModal,
  showToast,
} from './modals.ts';
import { loadGameSettings } from '../sim/settings.ts';
import type { CareerSlotIndex } from '../sim/storage.ts';
import {
  LEGACY_MILESTONES,
  createSignatureShoe,
  getActiveNemesisForOpponent,
  getAvailableMentors,
  getDynamicGoatRanking,
  getSeasonAwardsRace,
  selectVeteranMentor,
  updateVisualGear,
} from '../sim/v6Systems.ts';
import {
  computeHotZones,
  ensureLivingWorldState,
  getActiveDynamicDuo,
  getDailyClutchChallenge,
  isDailyChallengeCompletedToday,
} from '../sim/livingWorld.ts';

export type HubTab = 'matchday' | 'training' | 'shop' | 'league' | 'career';

const SKILL_META: Array<{ key: SkillKey; label: string; desc: string; drillLabel: string }> = [
  { key: 'threePoint', label: 'Tiro Exterior (3PT)', desc: 'Reduce la dispersión en triples y tiros tras salida de bloqueo.', drillLabel: 'Concurso de Triples' },
  { key: 'finishing', label: 'Finalización / Media', desc: 'Mejora bandejas, tiros libres, tiros a tablero y eficacia en la pintura.', drillLabel: 'Precisión Media Distancia' },
  { key: 'passing', label: 'Pase y Visión', desc: 'Aumenta precisión de pases con curva y reduce interceptaciones.', drillLabel: 'Pase con Curva' },
  { key: 'handling', label: 'Bote y Agilidad', desc: 'Rompe a tu par más rápido en aclarados y contraataques.', drillLabel: 'Circuito de Pase/Bote' },
  { key: 'athleticism', label: 'Físico y Salto', desc: 'Amplía el rango para mates, alley-oops y velocidad en pista.', drillLabel: 'Muro Atlético' },
  { key: 'defense', label: 'Defensa y Robo', desc: 'Agranda la ventana verde para tapones y robos clave.', drillLabel: 'Muro Defensivo' },
];

function formatFollowers(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function renderTrendChartSvg(career: CareerState): string {
  const games = career.recentGames ?? [];
  if (games.length < 2) {
    return `<p style="margin:0;font-size:0.82rem;color:var(--ink-secondary);">Juega al menos 2 partidos para ver tu curva de evolución (Puntos y Nota media).</p>`;
  }
  const w = 320;
  const h = 115;
  const padX = 24;
  const padY = 16;
  const maxPts = Math.max(20, ...games.map((g) => g.points));
  const stepX = (w - padX * 2) / Math.max(1, games.length - 1);

  const ptsLine = games
    .map((g, i) => `${(padX + i * stepX).toFixed(1)},${(h - padY - (g.points / maxPts) * (h - padY * 2)).toFixed(1)}`)
    .join(' ');
  const ratLine = games
    .map((g, i) => `${(padX + i * stepX).toFixed(1)},${(h - padY - ((g.rating - 3) / 7) * (h - padY * 2)).toFixed(1)}`)
    .join(' ');

  const circles = games
    .map((g, i) => {
      const cx = (padX + i * stepX).toFixed(1);
      const cy = (h - padY - (g.points / maxPts) * (h - padY * 2)).toFixed(1);
      return `<circle cx="${cx}" cy="${cy}" r="3.4" fill="${g.won ? '#27c96d' : '#f59e0b'}" stroke="#0f1217" stroke-width="1"/>`;
    })
    .join('');

  return `
    <div style="display:grid;gap:0.4rem;">
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:360px;background:#121620;border:1px solid var(--border-subtle);border-radius:8px;" role="img" aria-label="Tendencia últimos partidos">
        <polyline fill="none" stroke="#ff6a1a" stroke-width="2.2" points="${ptsLine}" />
        <polyline fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="4 3" points="${ratLine}" />
        ${circles}
      </svg>
      <div style="display:flex;gap:0.9rem;font-size:0.74rem;color:var(--ink-secondary);flex-wrap:wrap;">
        <span><strong style="color:#ff6a1a;">━━</strong> Puntos (máx ${maxPts})</span>
        <span><strong style="color:#38bdf8;">- -</strong> Valoración (3–10)</span>
        <span><strong style="color:#27c96d;">●</strong> Victoria · <strong style="color:#f59e0b;">●</strong> Derrota</span>
      </div>
    </div>
  `;
}

function renderShotChartSvg(shots: ShotChartPoint[]): string {
  // SVG half-court mapping: x in [-7.5, 7.5] -> [15, 285], y in [0, 11] -> [18, 210]
  const mapX = (x: number) => 150 + (x / 7.5) * 135;
  const mapY = (y: number) => 18 + (Math.min(y, 11.2) / 11.2) * 192;

  const paintShots = shots.filter((s) => Math.hypot(s.x, s.y - 1.575) < 3.4);
  const midShots = shots.filter((s) => !s.isThree && Math.hypot(s.x, s.y - 1.575) >= 3.4);
  const threeShots = shots.filter((s) => s.isThree);
  const pct = (arr: ShotChartPoint[]) =>
    arr.length > 0 ? `${Math.round((arr.filter((s) => s.made).length / arr.length) * 100)}% (${arr.filter((s) => s.made).length}/${arr.length})` : '—';

  const dots = shots
    .slice(0, 60)
    .map((s) => {
      const cx = mapX(s.x).toFixed(1);
      const cy = mapY(s.y).toFixed(1);
      if (s.made) {
        return `<circle cx="${cx}" cy="${cy}" r="${s.swish ? 4.8 : 4}" fill="#27c96d" stroke="#0f1217" stroke-width="1" />`;
      }
      return `<g stroke="#e54d42" stroke-width="1.8"><line x1="${Number(cx) - 3.5}" y1="${Number(cy) - 3.5}" x2="${Number(cx) + 3.5}" y2="${Number(cy) + 3.5}"/><line x1="${Number(cx) + 3.5}" y1="${Number(cy) - 3.5}" x2="${Number(cx) - 3.5}" y2="${Number(cy) + 3.5}"/></g>`;
    })
    .join('');

  return `
    <div style="display:grid;gap:0.75rem;">
      <svg viewBox="0 0 300 220" style="width:100%;max-width:340px;margin:0 auto;display:block;background:#151922;border:1px solid var(--border-subtle);border-radius:8px;" role="img" aria-label="Mapa de tiro real en media pista">
        <rect x="15" y="18" width="270" height="190" fill="#232936" stroke="rgba(244,239,230,0.45)" stroke-width="1.5" />
        <rect x="106" y="18" width="88" height="98" fill="rgba(232,93,34,0.16)" stroke="rgba(244,239,230,0.5)" stroke-width="1.3" />
        <circle cx="150" cy="116" r="32" fill="none" stroke="rgba(244,239,230,0.45)" stroke-width="1.2" />
        <path d="M 32 18 L 32 76 A 120 120 0 0 0 268 76 L 268 18" fill="none" stroke="rgba(244,239,230,0.55)" stroke-width="1.4" />
        <line x1="132" y1="32" x2="168" y2="32" stroke="#f4efe6" stroke-width="2" />
        <circle cx="150" cy="40" r="6" fill="none" stroke="#e85d22" stroke-width="2" />
        ${dots}
      </svg>
      <div class="live-box-grid">
        <div class="live-stat-cell"><strong style="font-size:1rem;">${pct(paintShots)}</strong><span>Pintura</span></div>
        <div class="live-stat-cell"><strong style="font-size:1rem;">${pct(midShots)}</strong><span>Media Dist.</span></div>
        <div class="live-stat-cell"><strong style="font-size:1rem;color:var(--accent-gold)">${pct(threeShots)}</strong><span>Triples 6,75</span></div>
      </div>
    </div>
  `;
}

export function renderCareerHub(
  root: HTMLElement,
  career: CareerState,
  initialTab: HubTab,
  callbacks: {
    onPlayMatch: () => void;
    onPlaySpecialEvent: (invite: SpecialEventInvite) => void;
    onPlayDrill: (skill: SkillKey) => void;
    onPlayShootaround: () => void;
    onPlayTutorial: () => void;
    onPlayStreetball: () => void;
    onPlayDunkContest: () => void;
    onPlayDailyChallenge: () => void;
    onSwitchSlot: (slot: CareerSlotIndex) => void;
    onImportCareer: (imported: CareerState) => void;
    onStateChanged: () => void;
    onResetCareer: () => void;
  },
): () => void {
  ensureLivingWorldState(career);
  let activeTab: HubTab = initialTab;
  let explorerFilter: 'ruta' | 'Europa' | 'América' | 'Asia-Oceanía' | 'elite' = 'ruta';
  let hubAlive = true;
  let showcaseCleanup: (() => void) | null = null;
  let showcaseToken = 0;

  const disposeShowcase = () => {
    showcaseToken++;
    showcaseCleanup?.();
    showcaseCleanup = null;
  };

  const paint = () => {
    disposeShowcase();
    const p = career.player;
    const myCountry = getCountryById(career.countryId);

    // ====== POST-RETIREMENT MODE: HEAD COACH / CLUB PRESIDENT ======
    if (career.careerStage === 'retired' && career.postRetirement) {
      const pr = career.postRetirement;
      const roleTitle = pr.role === 'coach' ? 'Entrenador Jefe' : 'Presidente y Dueño';
      const starCost = 4500 * pr.tier;
      const youthCost = 1800 * pr.tier;
      const arenaCost = 6000 * pr.arenaLevel;

      root.innerHTML = `
        <header class="topbar">
          <div class="brand-lockup">
            <div class="brand-mark">COURT <span>HERO</span></div>
            <span class="brand-sub">🏛️ Hall of Fame · ${roleTitle} · ${pr.clubName}</span>
          </div>
          <div class="topbar-meta">
            <span class="stat-chip"><span class="label">GOAT</span><strong style="color:var(--accent-gold)">${career.goatScore}</strong></span>
            <span class="stat-chip money"><span class="label">Presupuesto Club</span>$${pr.budget.toLocaleString('es-ES')}</span>
            <button type="button" id="hub-reset-btn" class="btn btn-ghost">Nueva Carrera</button>
          </div>
        </header>

        <main class="hub-layout">
          <div class="hub-grid-main">
            <div style="display:flex;flex-direction:column;gap:1rem;">
              <section class="next-match-card">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
                  <div>
                    <p class="dialog-kicker" style="margin:0 0 0.2rem;color:var(--accent-gold);">SEGUNDA CARRERA · ${roleTitle.toUpperCase()}</p>
                    <h1 class="panel-title" style="margin:0;font-size:2rem;">${pr.clubName} (${pr.clubCity})</h1>
                    <p style="margin:0.25rem 0 0;font-size:0.86rem;color:var(--ink-secondary);">${pr.leagueName} · Temporada ${pr.season} en el cargo · Balance histórico ${pr.wins}V-${pr.losses}D</p>
                  </div>
                  <div class="team-badge" style="background:${pr.clubPrimaryColor};color:${pr.clubSecondaryColor};width:56px;height:56px;font-size:1.1rem;">#${p.number}</div>
                </div>

                <div class="live-box-grid" style="grid-template-columns:repeat(4,1fr);">
                  <div class="live-stat-cell"><strong style="color:var(--accent-swish)">${pr.rosterOvr}</strong><span>Media Club</span></div>
                  <div class="live-stat-cell"><strong>Nv. ${pr.arenaLevel}/5</strong><span>Pabellón</span></div>
                  <div class="live-stat-cell"><strong style="color:var(--accent-gold)">${pr.titlesWon}</strong><span>Títulos Cargo</span></div>
                  <div class="live-stat-cell"><strong>${career.trophies.length}</strong><span>Trofeos Total</span></div>
                </div>

                <div style="display:grid;gap:0.5rem;">
                  <span style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);">Sistema Táctico del Equipo</span>
                  <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                    <button type="button" class="btn btn-ghost pr-action-btn" data-pr="set_tactic_pace" style="${pr.tactic === 'pace_and_space' ? 'border-color:var(--accent-leather);color:var(--ink-primary);' : ''}">Pace & Space (Triples)</button>
                    <button type="button" class="btn btn-ghost pr-action-btn" data-pr="set_tactic_grit" style="${pr.tactic === 'grit_defense' ? 'border-color:var(--accent-leather);color:var(--ink-primary);' : ''}">Defensa Férrea Europea</button>
                    <button type="button" class="btn btn-ghost pr-action-btn" data-pr="set_tactic_pnr" style="${pr.tactic === 'pick_and_roll' ? 'border-color:var(--accent-leather);color:var(--ink-primary);' : ''}">Pick & Roll Clásico</button>
                  </div>
                </div>

                <div style="display:flex;gap:0.55rem;flex-wrap:wrap;padding-top:0.45rem;border-top:1px solid var(--border-subtle);">
                  <button type="button" class="btn btn-secondary pr-action-btn" data-pr="sign_star" ${pr.budget < starCost ? 'disabled' : ''}>Fichar Estrella ($${starCost.toLocaleString('es-ES')} · +3 OVR)</button>
                  <button type="button" class="btn btn-secondary pr-action-btn" data-pr="develop_youth" ${pr.budget < youthCost ? 'disabled' : ''}>Subir Canterano ($${youthCost.toLocaleString('es-ES')} · +2 OVR)</button>
                  <button type="button" class="btn btn-secondary pr-action-btn" data-pr="upgrade_arena" ${pr.arenaLevel >= 5 || pr.budget < arenaCost ? 'disabled' : ''}>Ampliar Pabellón ($${arenaCost.toLocaleString('es-ES')})</button>
                  <button type="button" class="btn btn-primary btn-lg pr-action-btn" data-pr="sim_season" style="margin-left:auto;">Disputar Temporada ${pr.season}</button>
                </div>
              </section>

              <section class="panel">
                <h2 class="panel-title">Diario del Despacho y Crónica</h2>
                <div style="display:grid;gap:0.45rem;">
                  ${pr.log.map((line) => `<div style="padding:0.55rem 0.7rem;background:var(--bg-arena);border-radius:6px;font-size:0.84rem;color:var(--ink-primary);">${line}</div>`).join('')}
                </div>
              </section>
            </div>

            <div style="display:flex;flex-direction:column;gap:1rem;">
              <section class="panel">
                <h2 class="panel-title">Dorsales Retirados en el Techo</h2>
                <div style="display:grid;gap:0.5rem;">
                  ${career.retiredJerseys
                    .map(
                      (rj) => `
                    <div style="padding:0.65rem 0.8rem;background:var(--bg-arena);border:1px solid var(--accent-gold);border-radius:6px;display:flex;justify-content:space-between;align-items:center;">
                      <strong>#${rj.number} · ${rj.teamName}</strong>
                      <span style="font-size:0.78rem;color:var(--accent-gold);">Temp. ${rj.seasonRetired}</span>
                    </div>`,
                    )
                    .join('')}
                </div>
              </section>
              <section class="panel">
                <h2 class="panel-title">Vitrina Hall of Fame (${career.trophies.length})</h2>
                <div style="display:grid;gap:0.45rem;max-height:340px;overflow-y:auto;">
                  ${career.trophies.length === 0
                    ? `<p style="color:var(--ink-secondary);margin:0;">Consigue títulos dirigiendo a ${pr.clubName} para ampliar tu vitrina eterna.</p>`
                    : career.trophies
                        .map(
                          (tr) => `<div style="padding:0.55rem 0.7rem;background:var(--bg-arena);border-radius:6px;font-size:0.82rem;"><strong style="color:var(--accent-gold)">🏆 ${tr.title}</strong><div style="color:var(--ink-secondary)">${tr.teamName}</div></div>`,
                        )
                        .join('')}
                </div>
              </section>
            </div>
          </div>
        </main>
      `;

      root.querySelector('#hub-reset-btn')?.addEventListener('click', () => {
        audio.uiClick();
        openConfirmResetModal(callbacks.onResetCareer);
      });
      root.querySelectorAll<HTMLButtonElement>('.pr-action-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          audio.uiClick();
          const res = runPostRetirementAction(career, btn.dataset.pr as Parameters<typeof runPostRetirementAction>[1]);
          callbacks.onStateChanged();
          showToast(res.message);
          paint();
        });
      });
      return;
    }

    const league = getActiveLeague(career);
    const { team } = getTeamInCareer(career, career.teamId);
    const leagueMeta = getLeagueFlagAndRegion(league);
    const nextFixture = getNextFixtureForPlayer(career);
    const stageTag = career.careerStage === 'youth' ? `Cantera Sub-18 · ${p.age} años` : `Profesional · ${p.age} años`;
    const energyColor = p.energy < 35 ? '#ff4d40' : p.energy < 65 ? '#f5b700' : '#22e58b';
    const ovrTier = p.ovr >= 88 ? 'gold' : p.ovr >= 76 ? 'emerald' : 'bronze';

    root.innerHTML = `
      <header class="topbar topbar-sleek">
        <div class="brand-lockup">
          <div class="brand-mark">COURT <span>HERO</span></div>
          <span class="brand-pill-tag">3D PRO</span>
        </div>
        <div class="topbar-meta">
          <span class="stat-chip money"><span class="label">Saldo</span>$${p.money.toLocaleString('es-ES')}</span>
          <span class="stat-chip"><span class="label">Fans</span><strong>${formatFollowers(p.followers)}</strong></span>
          <button type="button" id="hub-settings-btn" class="btn btn-ghost">⚙️ Ajustes / Slots</button>
          <button type="button" id="hub-mute-btn" class="btn btn-ghost" aria-label="Alternar audio">${audio.isMuted() ? '🔇 OFF' : '🔊 ON'}</button>
          <button type="button" id="hub-help-btn" class="btn btn-ghost">❓ Ayuda</button>
          <button type="button" id="hub-reset-btn" class="btn btn-ghost">↺ Nueva</button>
        </div>
      </header>

      <section class="hub-hero-banner" style="--hero-bg: url('${menuHeroBgUrl}')">
        <div class="hub-hero-inner">
          <div class="player-ovr-card tier-${ovrTier}">
            <div class="ovr-shield">
              <span class="ovr-num">${p.ovr}</span>
              <span class="ovr-pos">${p.position}</span>
              <span class="ovr-flag">${myCountry.flag}</span>
            </div>
            <div class="ovr-info">
              <div class="ovr-kicker">${leagueMeta.flag} ${league.name} · Temp. ${career.season}</div>
              <h1 class="ovr-name"><span class="jersey-pill" style="background:${team.primaryColor};color:${team.secondaryColor}">#${p.number}</span> ${p.name}</h1>
              <div class="ovr-club">${team.name} · ${stageTag}</div>
              <div class="ovr-bars">
                <div class="ovr-mini-bar">
                  <span>Energía <strong>${p.energy}%</strong></span>
                  <div class="mini-track"><div class="mini-fill" style="width:${p.energy}%;background:${energyColor}"></div></div>
                </div>
                <div class="ovr-mini-bar">
                  <span>Moral <strong>${p.morale}%</strong></span>
                  <div class="mini-track"><div class="mini-fill" style="width:${p.morale}%;background:#f5b700"></div></div>
                </div>
              </div>
            </div>
          </div>

          <div style="position:relative;width:236px;height:186px;border-radius:14px;overflow:hidden;border:1px solid rgba(255,140,48,0.45);background:radial-gradient(circle at 50% 25%, rgba(255,140,48,0.2), rgba(5,8,15,0.96));box-shadow:0 16px 40px rgba(0,0,0,0.6);flex-shrink:0;">
            <div id="hub-3d-player-stage" style="position:absolute;inset:0;width:100%;height:100%;"></div>
            <span style="position:absolute;top:0.45rem;left:0.55rem;z-index:5;font-size:0.64rem;font-weight:800;letter-spacing:0.08em;padding:0.14rem 0.44rem;border-radius:999px;background:rgba(6,10,18,0.82);border:1px solid rgba(251,191,36,0.55);color:#fde68a;pointer-events:none;">● 3D EN VIVO</span>
          </div>

          <div class="hub-hero-cta-box">
            <div class="hero-quick-stats">
              <div class="hq-stat"><strong>${career.careerTotals.games}</strong><span>Partidos</span></div>
              <div class="hq-stat"><strong>${career.careerTotals.games > 0 ? (career.careerTotals.points / career.careerTotals.games).toFixed(1) : '0.0'}</strong><span>PPP</span></div>
              <div class="hq-stat"><strong style="color:var(--accent-gold)">${career.trophies.length}</strong><span>Títulos</span></div>
            </div>
            <div style="display:flex;gap:0.45rem;flex-wrap:wrap;justify-content:flex-end;">
              ${
                !loadGameSettings().tutorialCompleted
                  ? `<button type="button" id="hero-tutorial-btn" class="btn btn-gold" style="font-size:0.78rem;">🎓 Tutorial 3D</button>`
                  : `<button type="button" id="hero-tutorial-btn" class="btn btn-ghost" style="font-size:0.76rem;">🎓 Tutorial</button>`
              }
              <button type="button" id="hero-shootaround-btn" class="btn btn-secondary" style="font-size:0.78rem;">🏀 Pista Libre</button>
              <button type="button" id="hero-streetball-btn" class="btn btn-secondary" style="font-size:0.78rem;border-color:rgba(245,158,11,0.55);color:#fde68a;">🌅 Streetball 3v3</button>
              <button type="button" id="hero-dunk-btn" class="btn btn-secondary" style="font-size:0.78rem;border-color:rgba(232,93,34,0.55);">🏆 Mates 3D</button>
              <button type="button" id="hero-daily-btn" class="btn ${isDailyChallengeCompletedToday() ? 'btn-ghost' : 'btn-gold'}" style="font-size:0.78rem;" title="${getDailyClutchChallenge().title}: ${getDailyClutchChallenge().subtitle}">${isDailyChallengeCompletedToday() ? '⚡ Reto Diario ✓' : '⚡ Reto Diario'}</button>
              ${
                activeTab !== 'matchday'
                  ? `<button type="button" id="hero-go-matchday-btn" class="btn btn-primary hero-play-cta">Ir a Partido</button>`
                  : ''
              }
            </div>
          </div>
        </div>
      </section>

      <main class="hub-layout">
        <nav class="hub-nav hub-nav-visual" role="tablist" aria-label="Secciones de carrera">
          <button type="button" role="tab" aria-selected="${activeTab === 'matchday'}" class="tab-btn ${activeTab === 'matchday' ? 'active' : ''}" data-tab="matchday">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 0 0 18M12 3a14 14 0 0 1 0 18"/></svg>
            <span>Jornada</span>
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === 'training'}" class="tab-btn ${activeTab === 'training' ? 'active' : ''}" data-tab="training">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
            <span>Entreno 3D</span>
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === 'shop'}" class="tab-btn ${activeTab === 'shop' ? 'active' : ''}" data-tab="shop">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            <span>Vida y Tienda</span>
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === 'league'}" class="tab-btn ${activeTab === 'league' ? 'active' : ''}" data-tab="league">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            <span>Ligas del Mundo</span>
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === 'career'}" class="tab-btn ${activeTab === 'career' ? 'active' : ''}" data-tab="career">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>
            <span>Legado y GOAT</span>
          </button>
        </nav>

        <div id="hub-tab-content"></div>
      </main>
    `;

    // Lazily mount the Live 3D Athlete Showcase inside the Console Hero Banner!
    const showcaseHost = root.querySelector('#hub-3d-player-stage') as HTMLElement | null;
    if (showcaseHost) {
      const myTok = ++showcaseToken;
      void import('./hubShowcase3d.ts').then(({ mountHubPlayerShowcase3D }) => {
        if (!hubAlive || myTok !== showcaseToken || !showcaseHost.isConnected) return;
        showcaseCleanup = mountHubPlayerShowcase3D(showcaseHost, career);
      });
    }

    root.querySelector('#hero-go-matchday-btn')?.addEventListener('click', () => {
      audio.uiClick();
      activeTab = 'matchday';
      paint();
    });

    root.querySelector('#hero-tutorial-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayTutorial();
    });

    root.querySelector('#hero-shootaround-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayShootaround();
    });

    root.querySelector('#hero-streetball-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayStreetball();
    });

    root.querySelector('#hero-dunk-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayDunkContest();
    });

    root.querySelector('#hero-daily-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.whistle();
      callbacks.onPlayDailyChallenge();
    });

    root.querySelector('#hub-settings-btn')?.addEventListener('click', () => {
      audio.uiClick();
      openSettingsAndSlotsModal(career, {
        onSwitchSlot: callbacks.onSwitchSlot,
        onImportCareer: callbacks.onImportCareer,
      });
    });

    root.querySelector('#hub-mute-btn')?.addEventListener('click', () => {
      const m = audio.toggleMute();
      const b = root.querySelector('#hub-mute-btn')!;
      b.textContent = m ? '🔇 OFF' : '🔊 ON';
    });

    root.querySelector('#hub-help-btn')?.addEventListener('click', () => {
      audio.uiClick();
      openHelpModal();
    });

    root.querySelector('#hub-reset-btn')?.addEventListener('click', () => {
      audio.uiClick();
      openConfirmResetModal(callbacks.onResetCareer);
    });

    root.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        activeTab = btn.dataset.tab as HubTab;
        paint();
      });
    });

    const content = root.querySelector('#hub-tab-content') as HTMLElement;
    if (activeTab === 'matchday') renderMatchdayTab(content, team.name, nextFixture);
    else if (activeTab === 'training') renderTrainingTab(content);
    else if (activeTab === 'shop') renderShopTab(content);
    else if (activeTab === 'league') renderLeagueTab(content);
    else renderCareerTab(content);

    if (career.pendingDraft) {
      openDraftNightModal(career.pendingDraft, (offerId) => {
        const res = acceptDraftOffer(career, offerId);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    } else if (career.pendingOffers.length > 0) {
      openTransferOffersModal(
        career,
        career.pendingOffers,
        (offerId) => {
          if (acceptTransferOffer(career, offerId)) {
            callbacks.onStateChanged();
            showToast('¡Nuevo contrato firmado! Arranca la temporada.');
            paint();
          }
        },
        () => callbacks.onStateChanged(),
      );
    } else if (career.pendingPressConference) {
      openPressConferenceModal(career.pendingPressConference, (choiceId) => {
        const res = applyPressConferenceChoice(career, choiceId);
        callbacks.onStateChanged();
        if (res.message) showToast(res.message);
        paint();
      });
    } else if (career.pendingEvent) {
      const ev = career.pendingEvent;
      openEventModal(ev, (choiceId) => {
        const chosen = applyEventChoice(career, ev, choiceId);
        callbacks.onStateChanged();
        if (chosen) showToast(chosen.outcomeText);
        paint();
      });
    }
  };

  function renderMatchdayTab(
    container: HTMLElement,
    teamName: string,
    nextFixture: ReturnType<typeof getNextFixtureForPlayer>,
  ): void {
    const p = career.player;
    const league = getActiveLeague(career);
    const physioCost = league.baseSalary * 2;
    const scouting = getScoutingReport(career);
    const special = career.pendingSpecialEvent;

    const specialBannerHtml = special
      ? `
      <section class="panel" style="border-color:var(--accent-gold);background:linear-gradient(135deg, rgba(230,179,37,0.14), rgba(23,27,34,0.98));display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;">
        <div>
          <p class="dialog-kicker" style="color:var(--accent-gold);margin:0 0 0.15rem;">EVENTO ESPECIAL OFICIAL</p>
          <h2 class="panel-title" style="margin:0 0 0.2rem;font-size:1.5rem;">${special.title}</h2>
          <p style="margin:0;font-size:0.86rem;color:var(--ink-secondary);">${special.subtitle} · Premio: <strong style="color:var(--accent-gold)">$${special.rewardCash.toLocaleString('es-ES')}</strong></p>
        </div>
        <button type="button" id="play-special-event-btn" class="btn btn-gold btn-lg">Disputar Ahora</button>
      </section>`
      : '';

    const fibaBracketHtml =
      career.activeFibaTournament
        ? (() => {
            const ft = career.activeFibaTournament;
            const stageLabel =
              ft.stage === 'quarterfinal'
                ? 'Cuartos de Final'
                : ft.stage === 'semifinal'
                  ? 'Semifinal'
                  : ft.stage === 'final'
                    ? 'Gran Final por el Oro'
                    : ft.medal
                      ? `Finalizado · Medalla de ${ft.medal}`
                      : 'Finalizado';
            return `
            <section class="panel" style="border-color:rgba(230,179,37,0.45);">
              <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.55rem;">
                <h2 class="panel-title" style="margin:0;">🌍 Cuadro Oficial · ${ft.name}</h2>
                <span style="font-size:0.78rem;color:var(--accent-gold);font-weight:700;">${stageLabel}</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:0.45rem;">
                ${ft.matches
                  .map((m) => {
                    const hc = getCountryById(m.homeCountryId);
                    const ac = getCountryById(m.awayCountryId);
                    const isMine = m.homeCountryId === career.countryId || m.awayCountryId === career.countryId;
                    const st = m.stage === 'quarterfinal' ? 'CF' : m.stage === 'semifinal' ? 'SF' : 'FINAL';
                    return `
                    <div style="padding:0.45rem 0.6rem;background:var(--bg-arena);border:1px solid ${isMine ? 'var(--accent-gold)' : 'var(--border-subtle)'};border-radius:6px;font-size:0.78rem;">
                      <div style="color:var(--ink-muted);font-size:0.7rem;margin-bottom:0.15rem;">${st}</div>
                      <div style="display:flex;justify-content:space-between;"><span>${hc.flag} ${hc.name}</span><strong>${m.played ? m.homeScore : '-'}</strong></div>
                      <div style="display:flex;justify-content:space-between;"><span>${ac.flag} ${ac.name}</span><strong>${m.played ? m.awayScore : '-'}</strong></div>
                    </div>`;
                  })
                  .join('')}
              </div>
            </section>`;
          })()
        : '';

    const continentalHtml =
      career.continentalCampaign && career.continentalCampaign.stage !== 'eliminated'
        ? (() => {
            const cc = career.continentalCampaign;
            const stText =
              cc.stage === 'champion'
                ? '🏆 ¡CAMPEÓN FINAL FOUR!'
                : cc.stage === 'final_four_final'
                  ? `FINAL FOUR · Final vs ${cc.nextOpponentName} (J${cc.nextMatchDueRound})`
                  : cc.stage === 'final_four_semi'
                    ? `FINAL FOUR · Semifinal vs ${cc.nextOpponentName} (J${cc.nextMatchDueRound})`
                    : `Fase de Grupos (${cc.wins}V-${cc.losses}D) · Próximo: ${cc.nextOpponentName} en J${cc.nextMatchDueRound}`;
            return `
            <div style="padding:0.55rem 0.8rem;background:rgba(28,77,140,0.18);border:1px solid rgba(84,168,232,0.35);border-radius:6px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;font-size:0.82rem;">
              <strong>🇪🇺 Doble Competición · ${cc.name}</strong>
              <span style="color:var(--accent-gold);">${stText}</span>
            </div>`;
          })()
        : '';

    let matchupHtml = `<p>No quedan partidos en esta temporada. Revisa las ofertas de contrato.</p>`;
    if (nextFixture) {
      const home = getTeamInCareer(career, nextFixture.homeTeamId).team;
      const away = getTeamInCareer(career, nextFixture.awayTeamId).team;
      const isInjured = p.injuryGamesLeft > 0;
      const isDerby = isDerbyMatchup(career, nextFixture.homeTeamId, nextFixture.awayTeamId);
      const oppTeamId = nextFixture.homeTeamId === career.teamId ? nextFixture.awayTeamId : nextFixture.homeTeamId;
      const nemesis = getActiveNemesisForOpponent(career, oppTeamId);
      const intensiveCost = Math.max(200, league.baseSalary);
      matchupHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
          <div>
            <p class="dialog-kicker" style="margin:0 0 0.15rem;color:${isDerby || nemesis ? 'var(--accent-danger)' : 'var(--accent-gold)'};">
              ${isDerby ? '🔥 DERBI HISTÓRICO (+45% GRADA) · ' : ''}${nemesis ? `⚔️ DUELO NÉMESIS vs ${nemesis.name} (${nemesis.ppg} PPG) · ` : ''}${nextFixture.isPlayoff ? `PLAYOFFS · ${nextFixture.playoffStage}` : `${league.name} · JORNADA ${nextFixture.round} DE ${league.gamesPerSeason}`}
            </p>
            <h1 class="panel-title" style="margin:0;font-size:1.75rem;">${home.arenaName}</h1>
          </div>
          <span class="stat-chip"><span class="label">Rol</span><strong>${p.role}</strong></span>
        </div>
        ${
          nemesis
            ? `<div style="margin:0.55rem 0;padding:0.55rem 0.85rem;background:rgba(229,77,66,0.14);border:1px solid rgba(229,77,66,0.45);border-radius:8px;font-size:0.82rem;color:var(--ink-primary);">
                ⚔️ <strong>Rivalidad Directa (${nemesis.position}):</strong> Te enfrentas a <strong>${nemesis.name}</strong> (${nemesis.ovr} OVR · ${nemesis.ppg} PPG). ¡Gana el partido para llevarte <strong>+900 seguidores extra</strong> y subir en el debate MVP!
              </div>`
            : ''
        }

        <div class="matchup-banner">
          <div class="team-side">
            <div class="team-badge" style="background:${home.primaryColor};color:${home.secondaryColor}">${home.shortName}</div>
            <div>
              <div class="team-name">${home.name}</div>
              <div class="team-sub">Local · Media ${home.rating}</div>
            </div>
          </div>
          <div class="vs-pill">VS</div>
          <div class="team-side away">
            <div>
              <div class="team-name">${away.name}</div>
              <div class="team-sub">Visitante · Media ${away.rating}</div>
            </div>
            <div class="team-badge" style="background:${away.primaryColor};color:${away.secondaryColor}">${away.shortName}</div>
          </div>
        </div>

        ${
          isInjured
            ? `<div style="padding:0.8rem;background:rgba(229,77,66,0.14);border:1px solid var(--accent-danger);border-radius:6px;display:grid;gap:0.65rem;">
                 <div>
                   <strong>🏥 Parte Médico (${career.injurySeverity === 'major' ? 'Lesión Media/Larga' : 'Molestia Leve'}): ${p.injuryName ?? 'Sobrecarga'}</strong>
                   <div style="font-size:0.82rem;color:var(--ink-secondary);">Baja estimada: <strong>${p.injuryGamesLeft} partido(s)</strong>. Elige tu Plan de Rehabilitación antes de avanzar:</div>
                 </div>
                 <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                   <button type="button" class="btn btn-secondary rehab-btn" data-rehab="rest" ${career.rehabDoneThisRound ? 'disabled' : ''}>Reposo (+28% En)</button>
                   <button type="button" class="btn btn-gold rehab-btn" data-rehab="intensive" ${career.rehabDoneThisRound || p.money < intensiveCost ? 'disabled' : ''}>Hiperbárica -1p ($${intensiveCost})</button>
                   <button type="button" class="btn btn-ghost rehab-btn" data-rehab="infiltration" ${career.rehabDoneThisRound ? 'disabled' : ''}>💉 Infiltración (Jugar Hoy · -14% En)</button>
                   <button type="button" id="pay-physio-btn" class="btn btn-gold">Alta Total ($${physioCost})</button>
                   <button type="button" id="skip-injured-btn" class="btn btn-primary">Simular desde la Grada</button>
                 </div>
               </div>`
            : `<div style="display:flex;flex-direction:column;gap:0.65rem;">
                 <div style="display:flex;align-items:center;justify-content:space-between;gap:0.6rem;flex-wrap:wrap;">
                   <span style="font-size:0.78rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-secondary);">Actitud Táctica · Riesgo lesión: ${scouting.injuryRiskPct}%</span>
                   <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                     ${(
                       [
                         ['conservative', 'Conservador (-Energía)'],
                         ['balanced', 'Equilibrado'],
                         ['all_out', 'A Tope (+Acierto / +Fatiga)'],
                       ] as Array<[MatchAttitude, string]>
                     )
                       .map(
                         ([att, lbl]) => `
                       <button type="button" class="btn btn-ghost att-btn" data-att="${att}" style="${career.attitude === att ? 'border-color:var(--accent-leather);color:var(--ink-primary);background:rgba(232,93,34,0.16);' : ''}">${lbl}</button>`,
                       )
                       .join('')}
                   </div>
                 </div>

                 <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;padding-top:0.35rem;border-top:1px solid var(--border-subtle);">
                   <div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center;">
                     <button type="button" id="drink-energy-btn" class="btn btn-secondary" ${p.energyDrinks <= 0 || p.energy >= 98 ? 'disabled' : ''}>⚡ Beber Isotónica (${p.energyDrinks})</button>
                     <button type="button" id="buy-drink-btn" class="btn btn-ghost">+⚡ ($${ENERGY_DRINK_PRICE})</button>
                   </div>
                   <button type="button" id="play-next-match-btn" class="btn btn-primary btn-lg">
                     Saltar a la Pista
                   </button>
                 </div>
               </div>`
        }
      `;
    }

    const relBar = (label: string, val: number) => `
      <div class="meter-row">
        <span>${label}</span>
        <div class="meter-track"><div class="meter-fill ${val >= 70 ? 'good' : val < 40 ? 'low' : 'gold'}" style="width:${val}%"></div></div>
        <span class="meter-val">${val}</span>
      </div>`;

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:1rem;">
        ${specialBannerHtml}
        ${fibaBracketHtml}
        ${continentalHtml}
        <div class="hub-grid-main">
          <div style="display:flex;flex-direction:column;gap:1rem;">
            <section class="next-match-card">${matchupHtml}</section>

            <section class="panel">
              <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:0.65rem;flex-wrap:wrap;gap:0.5rem;">
                <h2 class="panel-title" style="margin:0;">Vida Personal y Vestuario</h2>
                <span style="font-size:0.78rem;color:var(--ink-secondary);">${career.socialUsedThisRound ? 'Actividad completada esta jornada' : '1 actividad disponible antes del partido'}</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.55rem;">
                <button type="button" class="btn btn-secondary social-btn" data-social="partner_date" style="flex-direction:column;gap:0.15rem;padding:0.55rem 0.65rem;" ${career.socialUsedThisRound || p.money < 140 ? 'disabled' : ''}>
                  <span>Cita Pareja</span>
                  <span style="font-size:0.74rem;color:var(--accent-gold);">-$140 · +14 Pareja</span>
                </button>
                <button type="button" class="btn btn-secondary social-btn" data-social="team_dinner" style="flex-direction:column;gap:0.15rem;padding:0.55rem 0.65rem;" ${career.socialUsedThisRound || p.money < 180 ? 'disabled' : ''}>
                  <span>Cena de Equipo</span>
                  <span style="font-size:0.74rem;color:var(--accent-gold);">-$180 · +12 Quím.</span>
                </button>
                <button type="button" class="btn btn-secondary social-btn" data-social="fan_autographs" style="flex-direction:column;gap:0.15rem;padding:0.55rem 0.65rem;" ${career.socialUsedThisRound ? 'disabled' : ''}>
                  <span>Firma Autógrafos</span>
                  <span style="font-size:0.74rem;color:var(--accent-swish);">-6% En · +11 Afición</span>
                </button>
                <button type="button" class="btn btn-secondary social-btn" data-social="coach_film" style="flex-direction:column;gap:0.15rem;padding:0.55rem 0.65rem;" ${career.socialUsedThisRound ? 'disabled' : ''}>
                  <span>Vídeo con Míster</span>
                  <span style="font-size:0.74rem;color:var(--accent-swish);">-6% En · +10 Entren.</span>
                </button>
              </div>
            </section>

            <section class="panel">
              <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:0.7rem;">
                <h2 class="panel-title" style="margin:0;">CourtFeed · Prensa y Redes</h2>
                <span style="font-size:0.78rem;color:var(--accent-gold);font-weight:600;">${formatFollowers(p.followers)} seguidores</span>
              </div>
              <div style="display:grid;gap:0.55rem;max-height:260px;overflow-y:auto;">
                ${career.socialFeed
                  .slice(0, 6)
                  .map(
                    (post) => `
                  <article style="padding:0.65rem 0.75rem;background:var(--bg-arena);border-radius:6px;border-left:3px solid ${
                    post.role === 'press'
                      ? 'var(--accent-leather)'
                      : post.role === 'national'
                        ? 'var(--accent-gold)'
                        : post.role === 'scout'
                          ? 'var(--accent-swish)'
                          : 'var(--border-strong)'
                  };">
                    <div style="display:flex;justify-content:space-between;font-size:0.76rem;color:var(--ink-secondary);margin-bottom:0.2rem;">
                      <span><strong style="color:var(--ink-primary)">${post.author}</strong> ${post.handle}</span>
                      <span>${post.roundLabel}</span>
                    </div>
                    <p style="margin:0;font-size:0.84rem;color:var(--ink-primary);">${post.text}</p>
                    <div style="margin-top:0.25rem;font-size:0.74rem;color:var(--ink-muted);">♥ ${post.likes.toLocaleString('es-ES')}</div>
                  </article>`,
                  )
                  .join('')}
              </div>
            </section>
          </div>

          <div style="display:flex;flex-direction:column;gap:1rem;">
            <section class="panel">
              <h2 class="panel-title">Las 5 Relaciones + Estado</h2>
              <div class="meter-list">
                ${relBar('Entrenador', p.relationships.coach)}
                ${relBar('Compañeros', p.relationships.teammates)}
                ${relBar('Afición', p.relationships.fans)}
                ${relBar('Agente', p.relationships.agent)}
                ${relBar('Pareja', p.relationships.partner)}
                ${relBar('Energía', p.energy)}
                ${relBar('Moral', p.morale)}
              </div>
            </section>

            <section class="panel">
              <h2 class="panel-title">Informe de Ojeadores</h2>
              <div style="font-size:0.98rem;font-weight:700;color:var(--accent-gold);margin-bottom:0.25rem;">${scouting.projection}</div>
              <p style="margin:0 0 0.7rem;font-size:0.83rem;color:var(--ink-secondary);">${scouting.tierNote}</p>
              <div class="live-box-grid">
                <div class="live-stat-cell"><strong style="font-size:1.05rem;">${scouting.formLabel}</strong><span>Forma</span></div>
                <div class="live-stat-cell"><strong style="font-size:1.05rem;">${career.nationalCaps}</strong><span>FIBA ${getCountryById(career.countryId).id.toUpperCase()}</span></div>
                <div class="live-stat-cell"><strong style="font-size:1.05rem;color:var(--accent-gold)">$${getNetWorth(career).toLocaleString('es-ES')}</strong><span>Patrimonio</span></div>
              </div>
            </section>

            <section class="panel">
              <h2 class="panel-title">Últimos Resultados</h2>
              ${
                career.recentMatches.length === 0
                  ? `<p style="color:var(--ink-secondary);margin:0;font-size:0.88rem;">Aún no has debutado esta temporada con ${teamName}.</p>`
                  : `<div style="display:grid;gap:0.45rem;">
                      ${career.recentMatches
                        .slice(0, 4)
                        .map((m) => {
                          const won = m.teamScore > m.oppScore;
                          return `
                          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.48rem 0.65rem;background:var(--bg-arena);border-radius:6px;border-left:3px solid ${won ? 'var(--accent-swish)' : 'var(--accent-danger)'};font-size:0.8rem;">
                            <span><strong>${won ? 'V' : 'D'} ${m.teamScore}-${m.oppScore}</strong> ${m.isHome ? 'vs' : '@'} ${m.opponentName}</span>
                            <span style="color:var(--accent-gold)">${m.box.points}p · ${'★'.repeat(m.stars)}</span>
                          </div>`;
                        })
                        .join('')}
                    </div>`
              }
            </section>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#play-special-event-btn')?.addEventListener('click', () => {
      if (!special) return;
      audio.unlock();
      audio.whistle();
      callbacks.onPlaySpecialEvent(special);
    });

    container.querySelectorAll<HTMLButtonElement>('.att-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        setMatchAttitude(career, btn.dataset.att as MatchAttitude);
        callbacks.onStateChanged();
        paint();
      });
    });

    container.querySelector('#drink-energy-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = consumeEnergyDrink(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelector('#buy-drink-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = buyEnergyDrink(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelectorAll<HTMLButtonElement>('.rehab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = applyRehabPlan(career, btn.dataset.rehab as 'rest' | 'intensive' | 'infiltration');
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelector('#pay-physio-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = payPrivatePhysioForInjury(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelector('#skip-injured-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = skipInjuredRound(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelectorAll<HTMLButtonElement>('.social-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = performSocialActivity(
          career,
          btn.dataset.social as 'partner_date' | 'team_dinner' | 'fan_autographs' | 'coach_film',
        );
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelector('#play-next-match-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.whistle();
      callbacks.onPlayMatch();
    });
  }

  function renderTrainingTab(container: HTMLElement): void {
    const p = career.player;
    const mentors = getAvailableMentors(career);
    container.innerHTML = `
      <div class="panel" style="margin-bottom:1rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.8rem;">
        <div>
          <h2 class="panel-title" style="margin-bottom:0.2rem;">Entrenamiento en Pista 3D</h2>
          <p style="margin:0;color:var(--ink-secondary);font-size:0.88rem;">
            ${career.trainedThisRound ? 'Ya completaste tu sesión previa a esta jornada. ¡Puedes practicar gratis en Pista Libre 3D o saltar al partido!' : 'Juega el minijuego en pista para ganar hasta +6 puntos (con Mentor), haz entreno rápido o descansa (+26% Energía).'}
          </p>
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" id="train-shootaround-btn" class="btn btn-secondary">🏀 Pista Libre 3D (Sin Energía)</button>
          <button type="button" id="train-tutorial-btn" class="btn btn-ghost">🎓 Tutorial 3D</button>
          <button type="button" id="rest-recovery-btn" class="btn btn-gold" ${career.trainedThisRound ? 'disabled' : ''}>
            Descanso y Fisio (+26% Energía)
          </button>
        </div>
      </div>

      ${
        mentors.length > 0
          ? `<section class="panel" style="margin-bottom:1rem;border-color:rgba(56,189,248,0.35);">
              <h3 class="panel-title" style="font-size:1.05rem;margin-bottom:0.35rem;">🤝 Mentor Veterano de Vestuario (Bono x1,5 de Entrenamiento)</h3>
              <p style="margin:0 0 0.65rem;font-size:0.8rem;color:var(--ink-secondary);">
                Elige a un compañero experimentado para entrenar juntos: multiplicará x1,5 tu ganancia en su especialidad y mejorará la química del equipo en pista.
              </p>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:0.5rem;">
                ${mentors
                  .map((m) => {
                    const active = career.mentorId === m.id;
                    return `
                    <button type="button" class="btn ${active ? 'btn-primary' : 'btn-ghost'} pick-mentor-btn" data-mentor="${m.id}" style="text-align:left;padding:0.55rem 0.7rem;display:grid;gap:0.15rem;">
                      <strong style="font-size:0.84rem;">#${m.number} ${m.name} (${m.position} · ${m.ovr} OVR) ${active ? '✓' : ''}</strong>
                      <span style="font-size:0.73rem;opacity:0.85;font-weight:400;">${m.specialtyLabel}</span>
                    </button>`;
                  })
                  .join('')}
              </div>
            </section>`
          : ''
      }

      <div class="cards-grid">
        ${SKILL_META.map(
          (s) => `
          <article class="item-card">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:0.35rem;">
                <h3>${s.label}</h3>
                <span class="price-tag">${p.skills[s.key]}</span>
              </div>
              <p>${s.desc}</p>
            </div>
            <div class="meter-track"><div class="meter-fill ${p.skills[s.key] >= 75 ? 'good' : ''}" style="width:${p.skills[s.key]}%"></div></div>
            <div class="item-footer" style="flex-wrap:wrap;">
              <button type="button" class="btn btn-primary drill-skill-btn" data-skill="${s.key}" ${career.trainedThisRound || p.energy < 20 ? 'disabled' : ''}>
                Jugar ${s.drillLabel}
              </button>
              <button type="button" class="btn btn-ghost quick-train-btn" data-skill="${s.key}" ${career.trainedThisRound || p.energy < 20 ? 'disabled' : ''}>
                Rápido (+1)
              </button>
            </div>
          </article>`,
        ).join('')}
      </div>
    `;

    container.querySelector('#train-shootaround-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayShootaround();
    });

    container.querySelector('#train-tutorial-btn')?.addEventListener('click', () => {
      audio.unlock();
      audio.uiClick();
      callbacks.onPlayTutorial();
    });

    container.querySelectorAll<HTMLButtonElement>('.pick-mentor-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = selectVeteranMentor(career, btn.dataset.mentor!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelector('#rest-recovery-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const { recovered } = restPlayer(career);
      callbacks.onStateChanged();
      showToast(`Recuperación completada: +${recovered}% Energía y +4 Moral.`);
      paint();
    });

    container.querySelectorAll<HTMLButtonElement>('.drill-skill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.whistle();
        callbacks.onPlayDrill(btn.dataset.skill as SkillKey);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.quick-train-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = trainSkill(career, btn.dataset.skill as SkillKey, 0);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });
  }

  function renderShopTab(container: HTMLElement): void {
    const p = career.player;
    const league = getActiveLeague(career);
    const netWorth = getNetWorth(career);
    const groups: Array<{ key: 'gear' | 'staff' | 'lifestyle'; title: string }> = [
      { key: 'gear', title: 'Equipamiento Técnico' },
      { key: 'staff', title: 'Cuerpo Técnico y Agencia' },
      { key: 'lifestyle', title: 'Estilo de Vida y Marca Personal' },
    ];

    const curGear = career.visualGear ?? {
      shoePrimary: career.signatureShoe?.primaryColor ?? '#ffffff',
      shoeAccent: career.signatureShoe?.accentColor ?? '#ff6a1a',
      sleeveColor: '#141821',
      headbandColor: p.appearance.headbandColor ?? '#f4efe6',
    };
    const sigShoe = career.signatureShoe;
    const signatureShoeHtml = `
      <section class="panel" style="margin-bottom:1.25rem;border-color:rgba(255,106,26,0.45);background:linear-gradient(135deg, rgba(255,106,26,0.10), rgba(16,20,28,0.96));">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.7rem;">
          <div>
            <h2 class="panel-title" style="margin:0 0 0.15rem;">👟 Signature Shoe & Vestuario 3D en Pista</h2>
            <p style="margin:0;font-size:0.82rem;color:var(--ink-secondary);">
              ${
                sigShoe
                  ? `Tu línea activa: <strong style="color:var(--accent-gold);">${sigShoe.name} (${sigShoe.brand})</strong> · ${sigShoe.pairsSold.toLocaleString('es-ES')} pares vendidos · <strong>+$${sigShoe.royaltyPerGame}/partido</strong> en regalías.`
                  : 'Personaliza los colores de tus zapatillas, manga de tiro y cinta visibles en el jugador 3D (y al llegar a 70 OVR lanza tu propia línea Signature Shoe con regalías).'
              }
            </p>
          </div>
          ${sigShoe ? `<span class="stat-chip money"><span class="label">Regalías</span>+$${sigShoe.royaltyPerGame}/p</span>` : ''}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.6rem;align-items:end;">
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Nombre Zapatilla</span>
            <input type="text" id="sig-shoe-name" value="${sigShoe?.name ?? `${p.name.split(' ').slice(-1)[0]} Pro 1`}" style="padding:0.42rem 0.6rem;border-radius:6px;border:1px solid var(--border-strong);background:var(--bg-arena);color:var(--ink-primary);" />
          </label>
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Marca</span>
            <select id="sig-shoe-brand" style="padding:0.42rem 0.6rem;border-radius:6px;border:1px solid var(--border-strong);background:var(--bg-arena);color:var(--ink-primary);">
              ${['AeroKicks', 'Volt Sport', 'Apex Court', 'Nova Hoops']
                .map((b) => `<option value="${b}" ${sigShoe?.brand === b ? 'selected' : ''}>${b}</option>`)
                .join('')}
            </select>
          </label>
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Base Zapatilla 3D</span>
            <input type="color" id="gear-shoe-primary" value="${curGear.shoePrimary}" style="width:100%;height:34px;border:none;border-radius:6px;background:transparent;cursor:pointer;" />
          </label>
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Detalle / Swoosh 3D</span>
            <input type="color" id="gear-shoe-accent" value="${curGear.shoeAccent}" style="width:100%;height:34px;border:none;border-radius:6px;background:transparent;cursor:pointer;" />
          </label>
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Manga de Tiro 3D</span>
            <select id="gear-sleeve-color" style="padding:0.42rem 0.6rem;border-radius:6px;border:1px solid var(--border-strong);background:var(--bg-arena);color:var(--ink-primary);">
              <option value="#141821" ${curGear.sleeveColor === '#141821' ? 'selected' : ''}>Negro Pro</option>
              <option value="#f4efe6" ${curGear.sleeveColor === '#f4efe6' ? 'selected' : ''}>Blanco Clásico</option>
              <option value="#e85d22" ${curGear.sleeveColor === '#e85d22' ? 'selected' : ''}>Naranja Fuego</option>
              <option value="#2563eb" ${curGear.sleeveColor === '#2563eb' ? 'selected' : ''}>Azul Eléctrico</option>
              <option value="#e6b325" ${curGear.sleeveColor === '#e6b325' ? 'selected' : ''}>Dorado MVP</option>
            </select>
          </label>
          <label style="display:grid;gap:0.25rem;font-size:0.78rem;">
            <span>Cinta de Cabeza 3D</span>
            <select id="gear-headband-color" style="padding:0.42rem 0.6rem;border-radius:6px;border:1px solid var(--border-strong);background:var(--bg-arena);color:var(--ink-primary);">
              <option value="#f4efe6" ${curGear.headbandColor === '#f4efe6' ? 'selected' : ''}>Blanca</option>
              <option value="#141821" ${curGear.headbandColor === '#141821' ? 'selected' : ''}>Negra</option>
              <option value="#e6b325" ${curGear.headbandColor === '#e6b325' ? 'selected' : ''}>Dorada</option>
              <option value="#dc2626" ${curGear.headbandColor === '#dc2626' ? 'selected' : ''}>Roja</option>
              <option value="" ${!curGear.headbandColor ? 'selected' : ''}>Sin cinta</option>
            </select>
          </label>
        </div>
        <div style="display:flex;gap:0.55rem;flex-wrap:wrap;margin-top:0.75rem;">
          <button type="button" id="apply-gear-3d-btn" class="btn btn-secondary">Aplicar Equipamiento 3D</button>
          <button type="button" id="launch-sig-shoe-btn" class="btn btn-gold">${sigShoe ? 'Actualizar Signature Shoe' : '🚀 Lanzar Mi Signature Shoe (70+ OVR)'}</button>
        </div>
      </section>
    `;

    const financeBanner = `
      <section class="panel" style="margin-bottom:1.2rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.8rem;">
        <div>
          <h2 class="panel-title" style="margin:0 0 0.2rem;">Gestión Financiera Real</h2>
          <p style="margin:0;font-size:0.85rem;color:var(--ink-secondary);">
            Ficha: <strong>$${p.salaryPerGame}/p</strong> + <strong>$${p.pointBonus}/pto</strong> · Retención agente (8%) + IRPF (14%) aplicada en nómina.
          </p>
        </div>
        <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
          <span class="stat-chip money"><span class="label">Efectivo</span>$${p.money.toLocaleString('es-ES')}</span>
          <span class="stat-chip"><span class="label">Patrimonio Neto</span><strong style="color:var(--accent-swish)">$${netWorth.toLocaleString('es-ES')}</strong></span>
        </div>
      </section>
      ${signatureShoeHtml}
    `;

    const investmentsHtml = `
      <section style="margin-bottom:1.35rem;">
        <h2 class="panel-title">Inversiones y Negocios (Dividendos por Jornada)</h2>
        <div class="cards-grid">
          ${INVESTMENTS.map((inv) => {
            const owned = p.investments.find((o) => o.id === inv.id);
            const canAfford = p.money >= inv.cost;
            return `
            <article class="item-card">
              <div>
                <div style="font-size:0.74rem;text-transform:uppercase;color:var(--accent-leather);font-weight:700;">${inv.sector}</div>
                <h3>${inv.name}</h3>
                <p style="margin-top:0.3rem;">${inv.description}</p>
              </div>
              <div class="item-effect">
                ${
                  owned
                    ? `Valor actual: $${owned.currentValue.toLocaleString('es-ES')} · Ganado: +$${owned.totalEarned.toLocaleString('es-ES')}`
                    : `~+$${inv.baseReturnPerGame}/partido${inv.fanBonusPerGame ? ` · +${inv.fanBonusPerGame} Afición/p` : ''}`
                }
              </div>
              <div class="item-footer">
                <span class="price-tag">$${(owned ? owned.currentValue : inv.cost).toLocaleString('es-ES')}</span>
                ${
                  owned
                    ? `<button type="button" class="btn btn-secondary sell-inv-btn" data-inv="${inv.id}">Vender</button>`
                    : `<button type="button" class="btn btn-gold buy-inv-btn" data-inv="${inv.id}" ${!canAfford ? 'disabled' : ''}>${canAfford ? 'Invertir' : 'Sin saldo'}</button>`
                }
              </div>
            </article>`;
          }).join('')}
        </div>
      </section>
    `;

    const sponsorsHtml = `
      <section style="margin-bottom:1.35rem;">
        <h2 class="panel-title">Contratos de Patrocinio ${p.activeSponsor ? `· Activo: ${p.activeSponsor.brand} (${p.activeSponsor.gamesLeft} part. restantes)` : ''}</h2>
        <div class="cards-grid">
          ${SPONSOR_DEALS.map((deal) => {
            const active = p.activeSponsor?.dealId === deal.id;
            const unlocked = league.tier >= deal.minTier && p.relationships.fans >= deal.minFans;
            return `
            <article class="item-card">
              <div>
                <h3>${deal.brand} · ${deal.title}</h3>
                <p style="margin-top:0.3rem;">${deal.description}</p>
              </div>
              <div class="item-effect">+$${deal.bonusPerGame}/partido (${deal.durationGames} part.) · Firma: +$${deal.signingCash}</div>
              <div class="item-footer">
                <span style="font-size:0.78rem;color:var(--ink-secondary);">Req: Afición ${deal.minFans}+ · Niv. ${deal.minTier}+</span>
                <button type="button" class="btn ${active ? 'btn-ghost' : 'btn-gold'} sign-sponsor-btn" data-deal="${deal.id}" ${active || !unlocked ? 'disabled' : ''}>
                  ${active ? 'Activo ✓' : unlocked ? 'Firmar' : 'Bloqueado'}
                </button>
              </div>
            </article>`;
          }).join('')}
        </div>
      </section>
    `;

    container.innerHTML =
      financeBanner +
      investmentsHtml +
      sponsorsHtml +
      groups
        .map(
          (g) => `
          <section style="margin-bottom:1.35rem;">
            <h2 class="panel-title">${g.title}</h2>
            <div class="cards-grid">
              ${SHOP_ITEMS.filter((i) => i.category === g.key)
                .map((item) => {
                  const owned = p.ownedItems.includes(item.id);
                  const canAfford = p.money >= item.price;
                  return `
                  <article class="item-card">
                    <div>
                      <h3>${item.name}</h3>
                      <p style="margin-top:0.35rem;">${item.description}</p>
                    </div>
                    <div class="item-effect">${item.effectText}</div>
                    <div class="item-footer">
                      <span class="price-tag">$${item.price.toLocaleString('es-ES')}</span>
                      <button type="button" class="btn ${owned ? 'btn-ghost' : 'btn-primary'} buy-item-btn" data-item="${item.id}" ${owned || !canAfford ? 'disabled' : ''}>
                        ${owned ? 'Adquirido ✓' : canAfford ? 'Comprar' : 'Sin saldo'}
                      </button>
                    </div>
                  </article>`;
                })
                .join('')}
            </div>
          </section>`,
        )
        .join('');

    container.querySelector('#apply-gear-3d-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const shoePrimary = (container.querySelector('#gear-shoe-primary') as HTMLInputElement)?.value || '#ffffff';
      const shoeAccent = (container.querySelector('#gear-shoe-accent') as HTMLInputElement)?.value || '#ff6a1a';
      const sleeveColor = (container.querySelector('#gear-sleeve-color') as HTMLSelectElement)?.value || '#141821';
      const hbVal = (container.querySelector('#gear-headband-color') as HTMLSelectElement)?.value ?? '';
      updateVisualGear(career, {
        shoePrimary,
        shoeAccent,
        sleeveColor,
        headbandColor: hbVal || null,
      });
      callbacks.onStateChanged();
      showToast('Equipamiento 3D actualizado · ¡Se verá en tu atleta en el próximo partido!');
      paint();
    });

    container.querySelector('#launch-sig-shoe-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const name = (container.querySelector('#sig-shoe-name') as HTMLInputElement)?.value || '';
      const brand = (container.querySelector('#sig-shoe-brand') as HTMLSelectElement)?.value || 'AeroKicks';
      const primaryColor = (container.querySelector('#gear-shoe-primary') as HTMLInputElement)?.value || '#ffffff';
      const accentColor = (container.querySelector('#gear-shoe-accent') as HTMLInputElement)?.value || '#ff6a1a';
      const res = createSignatureShoe(career, { name, brand, primaryColor, accentColor });
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelectorAll<HTMLButtonElement>('.buy-inv-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = buyInvestment(career, btn.dataset.inv!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.sell-inv-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = sellInvestment(career, btn.dataset.inv!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.sign-sponsor-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = signSponsorDeal(career, btn.dataset.deal!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.buy-item-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = buyShopItem(career, btn.dataset.item!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });
  }

  function renderLeagueTab(container: HTMLElement): void {
    const league = getActiveLeague(career);
    const myTeam = getTeamInCareer(career, career.teamId).team;
    const myCountry = getCountryById(career.countryId);
    const sorted = sortStandings(career.standings);
    const mvpBoard = getMvpLeaderboard(career);

    const allLeagues = Object.values(WORLD_LEAGUES);
    const filteredLeagues = (() => {
      if (explorerFilter === 'ruta') {
        const ids = Array.from(
          new Set([myCountry.startLeagueId, myCountry.topLeagueId, career.leagueId, 'euroleague', 'nba_pro']),
        );
        return ids.map((id) => getLeagueById(id));
      }
      if (explorerFilter === 'elite') {
        return allLeagues.filter((lg) => lg.id === 'euroleague' || lg.id === 'nba_pro' || lg.tier >= 3);
      }
      return allLeagues.filter((lg) => {
        if (lg.id === 'euroleague' || lg.id === 'nba_pro') return false;
        const c = COUNTRIES.find((co) => co.id === lg.countryId);
        return c?.region === explorerFilter;
      });
    })();

    container.innerHTML = `
      <div class="hub-grid-main">
        <div style="display:flex;flex-direction:column;gap:1rem;">
          <section class="panel">
            <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="standings-caption">
              <table class="arena-table">
                <caption id="standings-caption">${getLeagueFlagAndRegion(league).flag} ${league.name} · Temporada ${career.season} (Top ${league.playoffTeams} a Playoffs)</caption>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Equipo</th>
                    <th class="num">PJ</th>
                    <th class="num">V</th>
                    <th class="num">D</th>
                    <th class="num">PF</th>
                    <th class="num">PC</th>
                    <th class="num">DIF</th>
                  </tr>
                </thead>
                <tbody>
                  ${sorted
                    .map((row, idx) => {
                      const t = getTeamInCareer(career, row.teamId).team;
                      const diff = row.pointsFor - row.pointsAgainst;
                      const isMine = row.teamId === career.teamId;
                      return `
                      <tr class="${isMine ? 'is-player-team' : ''}">
                        <td>${idx + 1}${idx < league.playoffTeams ? ' · PO' : ''}</td>
                        <th>${t.name}${t.id === 'custom_hometown' ? ' 🏠' : ''}</th>
                        <td class="num">${row.wins + row.losses}</td>
                        <td class="num"><strong>${row.wins}</strong></td>
                        <td class="num">${row.losses}</td>
                        <td class="num">${row.pointsFor}</td>
                        <td class="num">${row.pointsAgainst}</td>
                        <td class="num">${diff >= 0 ? `+${diff}` : diff}</td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel">
            <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="mvp-caption">
              <table class="arena-table">
                <caption id="mvp-caption">Carrera al MVP · Estrellas de ${league.shortName}</caption>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Jugador</th>
                    <th>Club</th>
                    <th class="num">PTS</th>
                    <th class="num">AST</th>
                    <th class="num">REB</th>
                    <th class="num">VAL MVP</th>
                  </tr>
                </thead>
                <tbody>
                  ${mvpBoard
                    .slice(0, 7)
                    .map(
                      (row, idx) => `
                      <tr class="${row.isHero ? 'is-player-team' : ''}">
                        <td>${idx + 1}</td>
                        <th>${row.name} (${row.position})</th>
                        <td>${row.teamShort}</td>
                        <td class="num"><strong>${row.ppg}</strong></td>
                        <td class="num">${row.apg}</td>
                        <td class="num">${row.rpg}</td>
                        <td class="num" style="color:var(--accent-gold)"><strong>${row.mvpPoints}</strong></td>
                      </tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div style="display:flex;flex-direction:column;gap:1rem;">
          <section class="panel">
            <h2 class="panel-title">Quinteto Titular · ${myTeam.name}</h2>
            <p style="margin:0 0 0.65rem;font-size:0.8rem;color:var(--ink-secondary);">
              ${myCountry.flag} Origen: <strong>${career.hometown}</strong> · Pabellón: <strong>${myTeam.arenaName}</strong>
            </p>
            <div style="display:grid;gap:0.45rem;">
              <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0.7rem;background:rgba(232,93,34,0.16);border:1px solid var(--accent-leather);border-radius:6px;font-size:0.86rem;">
                <span><strong>#${career.player.number} ${career.player.name}</strong> (${career.player.position}) · ${career.player.role}</span>
                <strong style="color:var(--accent-swish)">OVR ${career.player.ovr}</strong>
              </div>
              ${career.roster
                .map(
                  (tm) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0.7rem;background:var(--bg-arena);border-radius:6px;font-size:0.84rem;">
                  <span><strong>#${tm.number} ${tm.name}</strong> (${tm.position}) · <span style="color:var(--ink-secondary)">${tm.archetype}</span></span>
                  <strong>OVR ${tm.ovr}</strong>
                </div>`,
                )
                .join('')}
            </div>
          </section>

          <section class="panel">
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.5rem;">
              <h2 class="panel-title" style="margin:0;">Explorador Mundial · 14 Países</h2>
              <span style="font-size:0.76rem;color:var(--ink-secondary);">${allLeagues.length} ligas jugables</span>
            </div>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;margin-bottom:0.75rem;" id="world-filter-bar">
              ${(
                [
                  ['ruta', 'Tu Ruta'],
                  ['Europa', 'Europa'],
                  ['América', 'América'],
                  ['Asia-Oceanía', 'Asia-Oceanía'],
                  ['elite', 'Élite Top'],
                ] as const
              )
                .map(
                  ([key, label]) => `
                <button
                  type="button"
                  class="btn ${explorerFilter === key ? 'btn-secondary' : 'btn-ghost'} world-filter-btn"
                  data-filter="${key}"
                  style="padding:0.32rem 0.6rem;font-size:0.78rem;${explorerFilter === key ? 'border-color:var(--accent-leather);color:var(--ink-primary);' : ''}"
                >${label}</button>`,
                )
                .join('')}
            </div>
            <div style="display:grid;gap:0.5rem;max-height:340px;overflow-y:auto;padding-right:0.2rem;">
              ${filteredLeagues
                .map((lg) => {
                  const meta = getLeagueFlagAndRegion(lg);
                  const isCurrent = lg.id === career.leagueId;
                  const minOvr = getMinOvrForLeague(lg.id);
                  const canTransfer = !isCurrent && !career.inPlayoffs && career.player.ovr >= minOvr;
                  return `
                  <div style="padding:0.65rem;border-radius:6px;background:var(--bg-arena);border:1px solid ${isCurrent ? 'var(--accent-leather)' : 'var(--border-subtle)'};display:grid;gap:0.3rem;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                      <strong style="font-size:0.88rem;">${meta.flag} ${lg.name}</strong>
                      <span style="font-size:0.76rem;color:var(--accent-gold);">${isCurrent ? 'ACTUAL' : `$${lg.baseSalary}/p · Nv.${lg.tier}`}</span>
                    </div>
                    <p style="margin:0;font-size:0.76rem;color:var(--ink-secondary);">${lg.description}</p>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;margin-top:0.15rem;">
                      <span style="font-size:0.74rem;color:var(--ink-muted);">${lg.teams.length} clubes · ${lg.foulLimit} faltas · OVR ${minOvr}+</span>
                      ${
                        isCurrent
                          ? `<span style="font-size:0.74rem;color:var(--accent-swish);font-weight:700;">En curso</span>`
                          : `<button type="button" class="btn btn-ghost world-transfer-btn" data-league-id="${lg.id}" ${canTransfer ? '' : 'disabled'} style="padding:0.26rem 0.55rem;font-size:0.75rem;">${career.player.ovr >= minOvr ? 'Fichar Aquí' : `Req. OVR ${minOvr}`}</button>`
                      }
                    </div>
                  </div>`;
                })
                .join('')}
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">Despacho del Agente</h2>
            <p style="margin:0 0 0.65rem;font-size:0.84rem;color:var(--ink-secondary);">
              Pide un traspaso inmediato a otro club de <strong>${league.shortName}</strong> o usa el Explorador Mundial para cruzar fronteras.
            </p>
            <button type="button" id="request-trade-btn" class="btn btn-secondary" ${career.inPlayoffs ? 'disabled' : ''}>
              Pedir Traspaso en ${league.shortName}
            </button>
          </section>
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('.world-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        explorerFilter = btn.dataset.filter as typeof explorerFilter;
        paint();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.world-transfer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = requestWorldLeagueTransfer(career, btn.dataset.leagueId!);
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelector('#request-trade-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = requestMidSeasonTrade(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });
  }

  function renderCareerTab(container: HTMLElement): void {
    ensureLivingWorldState(career);
    const ct = career.careerTotals;
    const p = career.player;
    const fam = FAMILY_STAGE_META[career.familyStage];
    const currentHomeDef = HOUSING_DEFS.find((h) => h.tier === career.home.tier) ?? HOUSING_DEFS[0];
    const myTeam = getTeamInCareer(career, career.teamId).team;
    const hotZones = computeHotZones(career.shotChart);
    const duo = getActiveDynamicDuo(career);
    const rb = career.recordBook!;
    const swaps = career.jerseySwaps ?? [];
    const shotStyles: Array<{ id: NonNullable<CareerState['shotStyle']>; label: string; desc: string }> = [
      { id: 'classic', label: 'Clásico Pro', desc: 'Equilibrado y fluido' },
      { id: 'quick_curry', label: 'Rápido Curry', desc: 'Suelta relámpago 1-tiempo' },
      { id: 'high_durant', label: 'Arco Alto Durant', desc: 'Punto alto casi intaponable' },
      { id: 'fade_dirk', label: 'Fadeaway Dirk', desc: 'Un pie atrás + arco suave' },
    ];

    container.innerHTML = `
      <div class="hub-grid-main">
        <div style="display:flex;flex-direction:column;gap:1rem;">
          <section class="panel" style="border-color:rgba(56,189,248,0.4);background:linear-gradient(135deg, rgba(56,189,248,0.08), rgba(16,20,28,0.96));">
            <h2 class="panel-title">🔥 Mecánica de Tiro 3D y Universo Vivo</h2>
            <div style="display:grid;gap:0.75rem;">
              <div>
                <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);margin-bottom:0.35rem;">Estilo de Lanzamiento Signature (Animación 3D en Pista)</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:0.45rem;">
                  ${shotStyles
                    .map(
                      (st) => `
                    <button type="button" class="btn ${career.shotStyle === st.id ? 'btn-secondary' : 'btn-ghost'} shot-style-btn" data-shot-style="${st.id}" style="flex-direction:column;gap:0.1rem;padding:0.45rem 0.55rem;${career.shotStyle === st.id ? 'border-color:var(--accent-leather);color:var(--ink-primary);background:rgba(232,93,34,0.16);' : ''}">
                      <strong style="font-size:0.8rem;">${st.label}</strong>
                      <span style="font-size:0.7rem;color:var(--ink-secondary);">${st.desc}</span>
                    </button>`,
                    )
                    .join('')}
                </div>
              </div>

              <div class="live-box-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
                <div class="live-stat-cell">
                  <strong style="font-size:0.95rem;color:${duo ? 'var(--accent-swish)' : 'var(--ink-secondary)'};">${duo ? `${duo.nickname} (${duo.level}%)` : 'Sin Dúo Activo'}</strong>
                  <span>${duo ? `Con #${duo.mateNumber} ${duo.mateName}` : 'Asiste y juega con tus estrellas'}</span>
                </div>
                <div class="live-stat-cell">
                  <strong style="font-size:0.95rem;color:#fbbf24;">🌅 ${career.streetballWins ?? 0}V · 🏆 ${career.dunkContestTrophies ?? 0}</strong>
                  <span>Streetball 3v3 · Mates 3D</span>
                </div>
              </div>

              <div>
                <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);margin-bottom:0.35rem;">Zonas Calientes (Hot Zones · +8% Acierto en Pista)</div>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                  ${hotZones
                    .map(
                      (z) => `<span style="font-size:0.73rem;padding:0.25rem 0.55rem;border-radius:999px;border:1px solid ${z.isHot ? '#f97316' : 'var(--border-subtle)'};background:${z.isHot ? 'rgba(249,115,22,0.18)' : 'var(--bg-arena)'};color:${z.isHot ? '#fdba74' : 'var(--ink-secondary)'};">${z.isHot ? '🔥 ' : ''}${z.label}: ${z.attempted > 0 ? `${z.pct}% (${z.made}/${z.attempted})` : '—'}</span>`,
                    )
                    .join('')}
                </div>
              </div>

              <div>
                <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);margin-bottom:0.35rem;">📖 Libro de Récords de la Liga</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.45rem;">
                  <div style="padding:0.45rem 0.6rem;background:var(--bg-arena);border-radius:6px;border:1px solid var(--border-subtle);font-size:0.78rem;">
                    <strong>${rb.singleGamePoints.value} PTS</strong> · Puntos/Partido
                    <div style="font-size:0.72rem;color:var(--accent-gold);">${rb.singleGamePoints.holder}${rb.singleGamePoints.season > 0 ? ` (T${rb.singleGamePoints.season})` : ''}</div>
                  </div>
                  <div style="padding:0.45rem 0.6rem;background:var(--bg-arena);border-radius:6px;border:1px solid var(--border-subtle);font-size:0.78rem;">
                    <strong>${rb.singleGameThrees.value} 3PT</strong> · Triples/Partido
                    <div style="font-size:0.72rem;color:var(--accent-gold);">${rb.singleGameThrees.holder}${rb.singleGameThrees.season > 0 ? ` (T${rb.singleGameThrees.season})` : ''}</div>
                  </div>
                  <div style="padding:0.45rem 0.6rem;background:var(--bg-arena);border-radius:6px;border:1px solid var(--border-subtle);font-size:0.78rem;">
                    <strong>${rb.singleGameAssists.value} AST</strong> · Asistencias/Partido
                    <div style="font-size:0.72rem;color:var(--accent-gold);">${rb.singleGameAssists.holder}${rb.singleGameAssists.season > 0 ? ` (T${rb.singleGameAssists.season})` : ''}</div>
                  </div>
                </div>
              </div>

              <div>
                <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--ink-secondary);margin-bottom:0.35rem;">👕 Colección de Camisetas Intercambiadas (${swaps.length})</div>
                ${
                  swaps.length === 0
                    ? `<p style="margin:0;font-size:0.78rem;color:var(--ink-secondary);">Firma 18+ puntos o 5+ asistencias en un partido para intercambiar camiseta con la estrella rival.</p>`
                    : `<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                        ${swaps
                          .map(
                            (sw) => `<span style="font-size:0.74rem;padding:0.28rem 0.55rem;border-radius:6px;background:var(--bg-arena);border-left:3px solid ${sw.teamColor};"><strong>#${sw.number} ${sw.playerName}</strong> <span style="color:var(--ink-muted);">(${sw.teamName} · T${sw.season})</span></span>`,
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">🏡 Vida Personal, Vivienda y Familia</h2>
            <div style="display:grid;gap:0.65rem;">
              <div style="padding:0.7rem;background:var(--bg-arena);border-radius:6px;border:1px solid var(--border-subtle);">
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem;flex-wrap:wrap;">
                  <strong>${currentHomeDef.name} (${career.home.city})</strong>
                  <span style="font-size:0.78rem;color:var(--accent-swish);">+${currentHomeDef.energyBonus}% En · +${currentHomeDef.moraleBonus} Moral</span>
                </div>
                <p style="margin:0.25rem 0 0.55rem;font-size:0.8rem;color:var(--ink-secondary);">${currentHomeDef.description}</p>
                <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                  ${HOUSING_DEFS.filter((h) => h.cost > 0)
                    .map((h) => {
                      const netCost = Math.max(0, h.cost - Math.round(career.home.currentValue * 0.85));
                      const isSame = career.home.tier === h.tier && career.home.city === myTeam.city;
                      return `<button type="button" class="btn btn-secondary home-buy-btn" data-home="${h.tier}" ${isSame || p.money < netCost ? 'disabled' : ''} style="font-size:0.78rem;padding:0.35rem 0.65rem;">${isSame ? `✓ ${h.name}` : `Mudarse a ${h.name} ($${netCost.toLocaleString('es-ES')})`}</button>`;
                    })
                    .join('')}
                </div>
              </div>

              <div style="padding:0.7rem;background:var(--bg-arena);border-radius:6px;border:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;">
                <div>
                  <strong>❤️ ${fam.label}${career.childrenCount > 0 ? ` · ${career.childrenCount} hijo(s)` : ''}</strong>
                  <div style="font-size:0.78rem;color:var(--ink-secondary);">Relación Pareja: ${p.relationships.partner}/100 · Moral pasiva +${fam.moralePerGame}/partido</div>
                </div>
                <button type="button" id="advance-family-btn" class="btn btn-gold" style="font-size:0.8rem;">
                  ${fam.nextLabel ? `${fam.nextLabel} ($${fam.nextCost.toLocaleString('es-ES')})` : 'Ampliar Familia ($1.500)'}
                </button>
              </div>
            </div>
          </section>

          <section class="panel" style="border-color:rgba(230,179,37,0.45);background:linear-gradient(135deg, rgba(230,179,37,0.09), rgba(16,20,28,0.96));">
            ${(() => {
              const goat = getDynamicGoatRanking(career);
              const awards = getSeasonAwardsRace(career);
              const unlockedMs = new Set(career.legacyMilestones ?? []);
              return `
                <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.5rem;">
                  <h2 class="panel-title" style="margin:0;">👑 Ranking GOAT Dinámico y Hall of Fame</h2>
                  <span class="stat-chip"><span class="label">Hall of Fame</span><strong style="color:var(--accent-gold);">${goat.hofProbabilityPct}%</strong></span>
                </div>
                <div style="display:flex;gap:0.85rem;flex-wrap:wrap;font-size:0.82rem;margin-bottom:0.65rem;color:var(--ink-secondary);">
                  <span>🔥 Ranking Afición: <strong style="color:var(--ink-primary);">#${goat.heroFanRank}</strong></span>
                  <span>📰 Ranking Prensa: <strong style="color:var(--ink-primary);">#${goat.heroMediaRank}</strong></span>
                </div>
                <div class="meter-track" style="margin-bottom:0.85rem;"><div class="meter-fill good" style="width:${goat.hofProbabilityPct}%"></div></div>
                <div class="table-wrapper" style="margin-bottom:1rem;">
                  <table class="arena-table" style="font-size:0.78rem;">
                    <thead><tr><th>#</th><th>Leyenda</th><th class="num">Anillos</th><th class="num">PTS</th><th class="num">Fans</th><th class="num">Prensa</th></tr></thead>
                    <tbody>
                      ${goat.entries
                        .slice(0, 8)
                        .map(
                          (e, idx) => `
                          <tr class="${e.isHero ? 'is-player-team' : ''}">
                            <td>${idx + 1}</td>
                            <th>${e.name}</th>
                            <td class="num">${e.rings}</td>
                            <td class="num">${e.points.toLocaleString('es-ES')}</td>
                            <td class="num">${e.fanScore}</td>
                            <td class="num">${e.mediaScore}</td>
                          </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>

                <h3 class="panel-title" style="font-size:1.05rem;margin-bottom:0.45rem;">🏆 Carrera de Premios de la Temporada ${career.season}</h3>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:0.45rem;margin-bottom:0.95rem;">
                  ${awards
                    .map(
                      (a) => `
                      <div style="padding:0.55rem 0.7rem;background:var(--bg-arena);border-radius:6px;border:1px solid ${a.heroRank === 1 ? 'var(--accent-gold)' : 'var(--border-subtle)'};">
                        <div style="display:flex;justify-content:space-between;font-size:0.78rem;">
                          <strong style="color:${a.heroRank === 1 ? 'var(--accent-gold)' : 'var(--ink-primary)'};">${a.title}</strong>
                          <span>${a.heroRank > 0 ? `#${a.heroRank}` : '—'}</span>
                        </div>
                        <div style="font-size:0.75rem;color:var(--accent-swish);margin-top:0.15rem;">Líder: ${a.leader}</div>
                        <div style="font-size:0.72rem;color:var(--ink-secondary);margin-top:0.1rem;">${a.heroNote}</div>
                      </div>`,
                    )
                    .join('')}
                </div>

                <h3 class="panel-title" style="font-size:1.02rem;margin-bottom:0.4rem;">⭐ Hitos de Legado (${unlockedMs.size}/${LEGACY_MILESTONES.length})</h3>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                  ${LEGACY_MILESTONES.map((ms) => {
                    const ok = unlockedMs.has(ms.id);
                    return `<span style="font-size:0.73rem;padding:0.25rem 0.55rem;border-radius:999px;border:1px solid ${ok ? 'var(--accent-gold)' : 'var(--border-subtle)'};background:${ok ? 'rgba(230,179,37,0.16)' : 'var(--bg-arena)'};color:${ok ? 'var(--accent-gold)' : 'var(--ink-secondary)'};" title="${ms.desc}">${ok ? '✓ ' : '🔒 '}${ms.label}</span>`;
                  }).join('')}
                </div>
              `;
            })()}
          </section>

          <section class="panel">
            <h2 class="panel-title">Mapa de Tiro y Tendencia Reciente</h2>
            <p style="margin:0 0 0.7rem;font-size:0.82rem;color:var(--ink-secondary);">
              Cada lanzamiento en pista queda registrado: <strong style="color:var(--accent-swish)">● Encestado</strong> · <strong style="color:var(--accent-danger)">× Fallado</strong>.
            </p>
            ${renderShotChartSvg(career.shotChart)}
            <div style="margin-top:0.95rem;padding-top:0.85rem;border-top:1px solid var(--border-subtle);">
              <h3 class="panel-title" style="font-size:1rem;margin-bottom:0.45rem;">📈 Evolución (Últimos 10 Partidos)</h3>
              ${renderTrendChartSvg(career)}
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">Totales de Carrera · Índice GOAT: ${career.goatScore}</h2>
            <div class="live-box-grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:1rem;">
              <div class="live-stat-cell"><strong>${ct.games}</strong><span>Partidos</span></div>
              <div class="live-stat-cell"><strong>${ct.wins}</strong><span>Victorias</span></div>
              <div class="live-stat-cell"><strong>${ct.points}</strong><span>Puntos</span></div>
              <div class="live-stat-cell"><strong>${ct.assists}</strong><span>Asist.</span></div>
              <div class="live-stat-cell"><strong>${ct.rebounds}</strong><span>Rebotes</span></div>
              <div class="live-stat-cell"><strong>${career.nationalCaps}</strong><span>FIBA ${getCountryById(career.countryId).id.toUpperCase()}</span></div>
              <div class="live-stat-cell"><strong style="color:var(--accent-gold)">${ct.stars}★</strong><span>Estrellas</span></div>
              <div class="live-stat-cell"><strong style="color:var(--accent-swish)">${p.ovr}</strong><span>Media OVR</span></div>
            </div>

            <h3 class="panel-title" style="font-size:1.15rem;">Atributos Actuales</h3>
            <div class="meter-list">
              ${SKILL_META.map(
                (s) => `
                <div class="meter-row">
                  <span>${s.label}</span>
                  <div class="meter-track"><div class="meter-fill ${p.skills[s.key] >= 75 ? 'good' : ''}" style="width:${p.skills[s.key]}%"></div></div>
                  <span class="meter-val">${p.skills[s.key]}</span>
                </div>`,
              ).join('')}
            </div>
          </section>
        </div>

        <div style="display:flex;flex-direction:column;gap:1rem;">
          <section class="panel" style="border-color:rgba(230,179,37,0.4);">
            <h2 class="panel-title">🏛️ Dorsales Retirados y Post-Retirada</h2>
            ${
              career.retiredJerseys.length === 0
                ? `<p style="margin:0 0 0.7rem;font-size:0.82rem;color:var(--ink-secondary);">Juega varias temporadas o gana títulos en un mismo club para ver tu <strong>#${p.number}</strong> colgado en el techo del pabellón.</p>`
                : `<div style="display:grid;gap:0.4rem;margin-bottom:0.75rem;">
                    ${career.retiredJerseys
                      .map(
                        (rj) => `<div style="padding:0.5rem 0.7rem;background:var(--bg-arena);border:1px solid var(--accent-gold);border-radius:6px;font-size:0.82rem;"><strong>#${rj.number} · ${rj.teamName}</strong> <span style="color:var(--accent-gold)">(Temp. ${rj.seasonRetired})</span></div>`,
                      )
                      .join('')}
                  </div>`
            }
            <p style="margin:0 0 0.65rem;font-size:0.82rem;color:var(--ink-secondary);">
              ¿Listo para colgar las botas e ingresar en el <strong>Hall of Fame</strong>? Sigue tu legado como <strong>Entrenador Jefe</strong> o <strong>Presidente</strong> de ${career.customTeam?.name ?? myTeam.name}:
            </p>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <button type="button" id="retire-coach-btn" class="btn btn-secondary">📋 Retirarme como Entrenador</button>
              <button type="button" id="retire-president-btn" class="btn btn-gold">🏢 Retirarme como Presidente</button>
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">Insignias Desbloqueables (${p.badges.length} / ${BADGE_DEFS.length})</h2>
            <div style="display:grid;gap:0.55rem;">
              ${BADGE_DEFS.map((b) => {
                const unlocked = p.badges.includes(b.id);
                return `
                <div style="padding:0.68rem 0.78rem;background:var(--bg-arena);border-radius:6px;border:1px solid ${unlocked ? 'var(--accent-gold)' : 'var(--border-subtle)'};opacity:${unlocked ? '1' : '0.68'};">
                  <div style="display:flex;justify-content:space-between;align-items:baseline;">
                    <strong style="color:${unlocked ? 'var(--accent-gold)' : 'var(--ink-primary)'}">${unlocked ? '🏅 ' : '🔒 '}${b.name}</strong>
                    <span style="font-size:0.74rem;color:var(--accent-swish);">${b.bonusText}</span>
                  </div>
                  <div style="font-size:0.78rem;color:var(--ink-secondary);margin-top:0.2rem;">${unlocked ? b.description : `Requisito: ${b.requirementText}`}</div>
                </div>`;
              }).join('')}
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">Vitrina de Trofeos (${career.trophies.length})</h2>
            ${
              career.trophies.length === 0
                ? `<p style="color:var(--ink-secondary);margin:0;">Gana Playoffs, Copa, Final Four, Mundial FIBA, Juegos Olímpicos o MVP para estrenar tu vitrina.</p>`
                : `<div style="display:grid;gap:0.6rem;">
                    ${career.trophies
                      .map(
                        (tr) => `
                        <div style="padding:0.75rem;background:var(--bg-arena);border:1px solid rgba(230,179,37,0.35);border-radius:6px;">
                          <strong style="color:var(--accent-gold);">🏆 ${tr.title}</strong>
                          <div style="font-size:0.82rem;color:var(--ink-secondary);">Temporada ${tr.season} · ${tr.teamName}</div>
                        </div>`,
                      )
                      .join('')}
                  </div>`
            }
          </section>
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('.shot-style-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const styleId = btn.dataset.shotStyle as NonNullable<CareerState['shotStyle']>;
        career.shotStyle = styleId;
        callbacks.onStateChanged();
        showToast(`🏀 Mecánica de tiro 3D equipada: ${btn.querySelector('strong')?.textContent ?? styleId}`);
        paint();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('.home-buy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.uiClick();
        const res = upgradeHousing(career, btn.dataset.home as 'city_penthouse' | 'luxury_villa');
        callbacks.onStateChanged();
        showToast(res.message);
        paint();
      });
    });

    container.querySelector('#advance-family-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = advanceFamilyStage(career);
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelector('#retire-coach-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = retireAndStartSecondCareer(career, 'coach');
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });

    container.querySelector('#retire-president-btn')?.addEventListener('click', () => {
      audio.uiClick();
      const res = retireAndStartSecondCareer(career, 'president');
      callbacks.onStateChanged();
      showToast(res.message);
      paint();
    });
  }

  paint();
  return () => {
    hubAlive = false;
    disposeShowcase();
  };
}
