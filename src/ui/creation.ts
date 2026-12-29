import type { CourtActor, PlayerAppearance, Position } from '../types/game.ts';
import {
  COUNTRIES,
  POSITION_META,
  createCustomHometownTeam,
  getCountryById,
  getLeagueById,
} from '../data/leagues.ts';
import { audio } from '../engine/audio.ts';
import { createInitialBall } from '../engine/physics.ts';
import { CourtStage3D } from '../engine/scene3d.ts';
import menuHeroBgUrl from '../assets/textures/menu_hero_bg.jpg';

const SKIN_OPTIONS = ['#f1c7a4', '#e0a97f', '#c28356', '#8d5533', '#5c341d'];
const HAIR_OPTIONS = ['#181617', '#4a311f', '#8c6239', '#c99b49', '#d6d4d0'];
const HEADBAND_OPTIONS: Array<{ label: string; value: string | null }> = [
  { label: 'Sin cinta', value: null },
  { label: 'Blanca', value: '#f4efe6' },
  { label: 'Naranja', value: '#e85d22' },
  { label: 'Dorada', value: '#e6b325' },
  { label: 'Negra', value: '#151820' },
];
const JERSEY_PRIMARY_SWATCHES = [
  '#c81f2a',
  '#194596',
  '#147842',
  '#e85d22',
  '#e6b325',
  '#54a8e8',
  '#181b21',
  '#7a2648',
];
const JERSEY_SECONDARY_SWATCHES = [
  '#f4efe6',
  '#e6b325',
  '#181b21',
  '#194596',
  '#c81f2a',
  '#147842',
];

export function renderCreationScreen(
  root: HTMLElement,
  onStartCareer: (data: {
    name: string;
    number: number;
    position: Position;
    appearance: PlayerAppearance;
    countryId: string;
    hometown: string;
    startStage: 'youth' | 'pro';
    useCustomClub: boolean;
    customClubName: string;
    customPrimaryColor: string;
    customSecondaryColor: string;
    startingTeamId: string;
  }) => void,
): () => void {
  let selectedPos: Position = 'PG';
  let selectedCountryId = 'es';
  let startStage: 'youth' | 'pro' = 'youth';
  let clubMode: 'existing' | 'custom' = 'existing';
  let customClubManuallyEdited = false;

  const initialCountry = getCountryById(selectedCountryId);
  let selectedTeamId = getLeagueById(initialCountry.startLeagueId).teams[0].id;
  let customPrimaryColor = initialCountry.nationalColors.primary;
  let customSecondaryColor = initialCountry.nationalColors.secondary;

  const appearance: PlayerAppearance = {
    skinTone: SKIN_OPTIONS[1],
    hairColor: HAIR_OPTIONS[0],
    headbandColor: '#f4efe6',
    shoeColor: '#f4efe6',
  };

  root.innerHTML = `
    <header class="topbar topbar-sleek">
      <div class="brand-lockup">
        <div class="brand-mark">COURT <span>HERO</span></div>
        <span class="brand-pill-tag">3D EDITION</span>
        <span class="brand-sub">14 Países · 29 Ligas · Motor 3D Mocap</span>
      </div>
    </header>

    <section class="creation-hero-banner" style="--hero-bg: url('${menuHeroBgUrl}')">
      <div class="creation-hero-banner-inner">
        <span class="hero-kicker-badge">🏀 MODO CARRERA MUNDIAL 3D · ESTILO SCORE! HERO + NEW STAR</span>
        <h1>Desde la cantera de tu ciudad al Hall of Fame</h1>
        <p>
          Empieza a los <strong>16 años</strong> rumbo a la <strong>Noche del Draft</strong> o debuta como profesional,
          crea el <strong>equipo de tu ciudad</strong>, compite en <strong>EuroLeague + Mundial FIBA + JJOO</strong> y retírate como <strong>Entrenador o Presidente</strong>.
        </p>
      </div>
    </section>

    <main class="creation-page creation-page-modern">
      <section class="creation-hero">

        <form id="create-player-form" class="panel form-grid">
          <h2 class="panel-title" id="creation-form-title">Ficha de Promesa Sub-18 (16 años)</h2>

          <div class="field">
            <label>Etapa de inicio</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;" id="stage-mode-toggle">
              <button type="button" class="btn btn-secondary active" data-stage-mode="youth" style="border-color:var(--accent-leather);color:var(--ink-primary);">
                Cantera Sub-18 (16 años · Draft)
              </button>
              <button type="button" class="btn btn-ghost" data-stage-mode="pro">
                Profesional Directo (18 años)
              </button>
            </div>
          </div>

          <div class="form-row-2">
            <div class="field">
              <label for="player-name">Nombre del jugador</label>
              <input id="player-name" type="text" maxlength="22" value="Álex Vega" required />
            </div>
            <div class="field">
              <label for="player-number">Dorsal</label>
              <input id="player-number" type="number" min="0" max="99" value="7" required />
            </div>
          </div>

          <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
            <div class="field">
              <label for="player-country">País de origen / residencia</label>
              <select id="player-country">
                ${COUNTRIES.map((c) => {
                  const startLg = getLeagueById(c.startLeagueId);
                  return `<option value="${c.id}" ${c.id === selectedCountryId ? 'selected' : ''}>${c.flag} ${c.name} (${startLg.shortName})</option>`;
                }).join('')}
              </select>
            </div>
            <div class="field">
              <label for="player-hometown">Tu ciudad o pueblo</label>
              <input id="player-hometown" type="text" maxlength="24" list="popular-cities-list" value="${initialCountry.popularCities[0]}" placeholder="Escribe tu ciudad..." required />
              <datalist id="popular-cities-list"></datalist>
            </div>
          </div>

          <div class="field">
            <label>¿Dónde quieres debutar?</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;" id="club-mode-toggle">
              <button type="button" class="btn btn-secondary active" data-club-mode="existing" style="border-color:var(--accent-leather);color:var(--ink-primary);">
                Club Real de la Liga
              </button>
              <button type="button" class="btn btn-ghost" data-club-mode="custom">
                Crear Equipo de mi Ciudad
              </button>
            </div>
          </div>

          <div class="field" id="existing-club-box">
            <label for="start-team" id="start-team-label">Club de inicio</label>
            <select id="start-team"></select>
          </div>

          <div id="custom-club-box" style="display:none;padding:0.75rem;border-radius:8px;background:var(--bg-arena);border:1px solid var(--border-strong);gap:0.65rem;">
            <div class="field">
              <label for="custom-club-name">Nombre de tu club local</label>
              <input id="custom-club-name" type="text" maxlength="28" value="CB ${initialCountry.popularCities[0]}" />
            </div>
            <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
              <div class="field">
                <label>Color camiseta</label>
                <div class="swatch-row" id="jersey-primary-swatches">
                  ${JERSEY_PRIMARY_SWATCHES.map(
                    (hex) =>
                      `<button type="button" class="swatch ${hex === customPrimaryColor ? 'active' : ''}" data-jp="${hex}" style="background:${hex}" aria-label="Camiseta ${hex}"></button>`,
                  ).join('')}
                </div>
              </div>
              <div class="field">
                <label>Color detalle</label>
                <div class="swatch-row" id="jersey-secondary-swatches">
                  ${JERSEY_SECONDARY_SWATCHES.map(
                    (hex) =>
                      `<button type="button" class="swatch ${hex === customSecondaryColor ? 'active' : ''}" data-js="${hex}" style="background:${hex}" aria-label="Detalle ${hex}"></button>`,
                  ).join('')}
                </div>
              </div>
            </div>
            <p id="custom-club-hint" style="margin:0;font-size:0.78rem;color:var(--ink-secondary);"></p>
          </div>

          <div class="field">
            <label>Arquetipos Pro (selección rápida)</label>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;" id="archetype-presets">
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="PG" data-num="7" data-band="#f4efe6" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🎯 Base Generacional (PG)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="SG" data-num="30" data-band="#e6b325" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🔥 Francotirador 6,75 (SG)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="SF" data-num="23" data-band="#141821" style="font-size:0.76rem;padding:0.35rem 0.65rem;">⚡ Slasher Explosivo (SF)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="PF" data-num="34" data-band="none" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🛡️ 3&amp;D Total (PF)</button>
              <button type="button" class="btn btn-ghost arch-preset-btn" data-pos="C" data-num="15" data-band="none" style="font-size:0.76rem;padding:0.35rem 0.65rem;">🏛️ Pívot Dominante (C)</button>
            </div>
          </div>

          <div class="field">
            <label>Posición en pista</label>
            <div class="position-grid" id="pos-selector">
              ${(['PG', 'SG', 'SF', 'PF', 'C'] as Position[])
                .map(
                  (p) => `
                <button type="button" class="pos-btn ${p === selectedPos ? 'active' : ''}" data-pos="${p}">
                  <strong>${p}</strong>
                  <span>${POSITION_META[p].label}</span>
                </button>`,
                )
                .join('')}
            </div>
            <p id="pos-desc" style="margin:0.5rem 0 0;font-size:0.84rem;color:var(--ink-secondary);"></p>
          </div>

          <div class="form-row-2" style="grid-template-columns:1fr 1fr;">
            <div class="field">
              <label>Tono de piel</label>
              <div class="swatch-row" id="skin-swatches">
                ${SKIN_OPTIONS.map(
                  (hex) =>
                    `<button type="button" class="swatch ${hex === appearance.skinTone ? 'active' : ''}" data-skin="${hex}" style="background:${hex}" aria-label="Piel ${hex}"></button>`,
                ).join('')}
              </div>
            </div>
            <div class="field">
              <label>Color de pelo</label>
              <div class="swatch-row" id="hair-swatches">
                ${HAIR_OPTIONS.map(
                  (hex) =>
                    `<button type="button" class="swatch ${hex === appearance.hairColor ? 'active' : ''}" data-hair="${hex}" style="background:${hex}" aria-label="Pelo ${hex}"></button>`,
                ).join('')}
              </div>
            </div>
          </div>

          <div class="field">
            <label>Cinta de cabeza</label>
            <div class="swatch-row" id="headband-swatches">
              ${HEADBAND_OPTIONS.map(
                (opt) => `
                  <button
                    type="button"
                    class="btn btn-ghost ${opt.value === appearance.headbandColor ? 'active' : ''}"
                    data-band="${opt.value ?? 'none'}"
                    style="${opt.value === appearance.headbandColor ? 'border-color:var(--accent-leather);color:var(--ink-primary);' : ''}"
                  >${opt.label}</button>`,
              ).join('')}
            </div>
          </div>

          <button type="submit" id="start-career-btn" class="btn btn-primary btn-lg">
            Firmar Primer Contrato
          </button>
        </form>
      </section>

      <aside class="panel">
        <h2 class="panel-title">Vista Previa 3D en Pista</h2>
        <div class="preview-canvas-wrap" id="preview-stage-wrap"></div>
        <div id="preview-pathway" style="margin:0.75rem 0;padding:0.65rem 0.75rem;border-radius:6px;background:var(--bg-arena);border:1px solid var(--border-subtle);font-size:0.82rem;color:var(--ink-secondary);"></div>
        <div id="preview-skills" class="meter-list"></div>
      </aside>
    </main>
  `;

  const posDesc = root.querySelector('#pos-desc') as HTMLElement;
  const skillsBox = root.querySelector('#preview-skills') as HTMLElement;
  const pathwayBox = root.querySelector('#preview-pathway') as HTMLElement;
  const nameInput = root.querySelector('#player-name') as HTMLInputElement;
  const numInput = root.querySelector('#player-number') as HTMLInputElement;
  const countrySelect = root.querySelector('#player-country') as HTMLSelectElement;
  const hometownInput = root.querySelector('#player-hometown') as HTMLInputElement;
  const citiesDatalist = root.querySelector('#popular-cities-list') as HTMLDataListElement;
  const existingClubBox = root.querySelector('#existing-club-box') as HTMLElement;
  const customClubBox = root.querySelector('#custom-club-box') as HTMLElement;
  const customClubNameInput = root.querySelector('#custom-club-name') as HTMLInputElement;
  const customClubHint = root.querySelector('#custom-club-hint') as HTMLElement;
  const teamLabel = root.querySelector('#start-team-label') as HTMLLabelElement;
  const teamSelect = root.querySelector('#start-team') as HTMLSelectElement;
  const previewWrap = root.querySelector('#preview-stage-wrap') as HTMLElement;

  const syncCountryUI = (resetCity: boolean) => {
    const country = getCountryById(selectedCountryId);
    const startLg = getLeagueById(country.startLeagueId);
    const topLg = getLeagueById(country.topLeagueId);

    citiesDatalist.innerHTML = country.popularCities.map((city) => `<option value="${city}"></option>`).join('');
    if (resetCity) {
      hometownInput.value = country.popularCities[0] ?? country.name;
      if (!customClubManuallyEdited) {
        customClubNameInput.value = `CB ${hometownInput.value}`;
      }
      customPrimaryColor = country.nationalColors.primary;
      customSecondaryColor = country.nationalColors.secondary;
    }

    teamLabel.textContent = `Club de inicio · ${country.flag} ${startLg.name}`;
    teamSelect.innerHTML = startLg.teams
      .map((t) => `<option value="${t.id}">${t.name} (${t.city}) · Media ${t.rating}</option>`)
      .join('');
    selectedTeamId = startLg.teams[0].id;

    customClubHint.textContent = `Tu club jugará como local en "Pabellón de ${hometownInput.value.trim() || 'Tu Ciudad'}" dentro de ${startLg.name}.`;
    const eliteStep = country.id === 'us' ? 'NBA · World Pro League' : `${topLg.shortName} → EuroLeague / NBA`;
    pathwayBox.innerHTML = `
      <strong style="color:var(--ink-primary);">${country.flag} Ruta Profesional (${country.name}):</strong><br/>
      1. ${startLg.shortName} → 2. ${eliteStep}<br/>
      <span style="color:var(--accent-gold);">Selección FIBA:</span> ${country.flag} Selección de ${country.name} · Traspasos abiertos a los 14 países.
    `;
  };

  const updateMeta = () => {
    const meta = POSITION_META[selectedPos];
    posDesc.textContent = meta.roleDesc;
    const rows: Array<[string, number]> = [
      ['Tiro Exterior 3PT', meta.baseSkills.threePoint],
      ['Finalización', meta.baseSkills.finishing],
      ['Pase / Visión', meta.baseSkills.passing],
      ['Bote / Agilidad', meta.baseSkills.handling],
      ['Físico / Salto', meta.baseSkills.athleticism],
      ['Defensa', meta.baseSkills.defense],
    ];
    skillsBox.innerHTML = rows
      .map(
        ([label, val]) => `
        <div class="meter-row">
          <span>${label}</span>
          <div class="meter-track"><div class="meter-fill ${val >= 66 ? 'good' : ''}" style="width:${val}%"></div></div>
          <span class="meter-val">${val}</span>
        </div>`,
      )
      .join('');
  };

  countrySelect.addEventListener('change', () => {
    audio.uiClick();
    selectedCountryId = countrySelect.value;
    syncCountryUI(true);
  });

  hometownInput.addEventListener('input', () => {
    const city = hometownInput.value.trim() || 'Tu Ciudad';
    if (!customClubManuallyEdited) {
      customClubNameInput.value = `CB ${city}`;
    }
    const startLg = getLeagueById(getCountryById(selectedCountryId).startLeagueId);
    customClubHint.textContent = `Tu club jugará como local en "Pabellón de ${city}" dentro de ${startLg.name}.`;
  });

  customClubNameInput.addEventListener('input', () => {
    customClubManuallyEdited = customClubNameInput.value.trim().length > 0;
  });

  root.querySelectorAll<HTMLButtonElement>('#club-mode-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      clubMode = btn.dataset.clubMode as 'existing' | 'custom';
      root.querySelectorAll<HTMLButtonElement>('#club-mode-toggle button').forEach((b) => {
        const isAct = b.dataset.clubMode === clubMode;
        b.className = isAct ? 'btn btn-secondary active' : 'btn btn-ghost';
        b.style.borderColor = isAct ? 'var(--accent-leather)' : '';
        b.style.color = isAct ? 'var(--ink-primary)' : '';
      });
      existingClubBox.style.display = clubMode === 'existing' ? 'grid' : 'none';
      customClubBox.style.display = clubMode === 'custom' ? 'grid' : 'none';
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#jersey-primary-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      customPrimaryColor = btn.dataset.jp!;
      root.querySelectorAll('#jersey-primary-swatches .swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#jersey-secondary-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      customSecondaryColor = btn.dataset.js!;
      root.querySelectorAll('#jersey-secondary-swatches .swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#pos-selector .pos-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      selectedPos = btn.dataset.pos as Position;
      root.querySelectorAll('#pos-selector .pos-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      updateMeta();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#skin-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      appearance.skinTone = btn.dataset.skin!;
      root.querySelectorAll('#skin-swatches .swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#hair-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      appearance.hairColor = btn.dataset.hair!;
      root.querySelectorAll('#hair-swatches .swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#headband-swatches button').forEach((btn) => {
    btn.addEventListener('click', () => {
      appearance.headbandColor = btn.dataset.band === 'none' ? null : btn.dataset.band!;
      root.querySelectorAll<HTMLButtonElement>('#headband-swatches button').forEach((b) => {
        b.style.borderColor = '';
        b.style.color = '';
      });
      btn.style.borderColor = 'var(--accent-leather)';
      btn.style.color = 'var(--ink-primary)';
    });
  });

  teamSelect.addEventListener('change', () => {
    selectedTeamId = teamSelect.value;
  });

  const formTitle = root.querySelector('#creation-form-title') as HTMLElement;
  root.querySelectorAll<HTMLButtonElement>('#stage-mode-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      startStage = btn.dataset.stageMode as 'youth' | 'pro';
      root.querySelectorAll<HTMLButtonElement>('#stage-mode-toggle button').forEach((b) => {
        const isAct = b.dataset.stageMode === startStage;
        b.className = isAct ? 'btn btn-secondary active' : 'btn btn-ghost';
        b.style.borderColor = isAct ? 'var(--accent-leather)' : '';
        b.style.color = isAct ? 'var(--ink-primary)' : '';
      });
      formTitle.textContent =
        startStage === 'youth' ? 'Ficha de Promesa Sub-18 (16 años)' : 'Ficha de Debutante Profesional (18 años)';
    });
  });

  const form = root.querySelector('#create-player-form') as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    audio.unlock();
    audio.whistle();
    onStartCareer({
      name: nameInput.value,
      number: Number(numInput.value) || 7,
      position: selectedPos,
      appearance: { ...appearance },
      countryId: selectedCountryId,
      hometown: hometownInput.value.trim() || getCountryById(selectedCountryId).popularCities[0] || 'Madrid',
      startStage,
      useCustomClub: clubMode === 'custom',
      customClubName: customClubNameInput.value.trim(),
      customPrimaryColor,
      customSecondaryColor,
      startingTeamId: selectedTeamId,
    });
  });

  root.querySelectorAll<HTMLButtonElement>('.arch-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      const pos = btn.dataset.pos as Position;
      selectedPos = pos;
      if (btn.dataset.num) numInput.value = btn.dataset.num;
      appearance.headbandColor = btn.dataset.band === 'none' ? null : (btn.dataset.band ?? null);
      root.querySelectorAll<HTMLButtonElement>('.pos-btn').forEach((pb) => {
        pb.classList.toggle('active', pb.dataset.pos === pos);
      });
      root.querySelectorAll<HTMLButtonElement>('.arch-preset-btn').forEach((ab) => {
        ab.style.borderColor = ab === btn ? 'var(--accent-gold)' : '';
        ab.style.color = ab === btn ? 'var(--accent-gold)' : '';
      });
      updateMeta();
    });
  });

  syncCountryUI(false);
  updateMeta();

  // Live animated 3D WebGL Score! Hero character preview loop!
  const initialStartTeam = getLeagueById(initialCountry.startLeagueId).teams[0];
  const stage = new CourtStage3D(previewWrap, {
    homeColor: initialStartTeam.primaryColor,
    awayColor: initialStartTeam.secondaryColor,
    homeShort: initialStartTeam.shortName,
    arenaStyle: 'european',
    cameraMode: 'preview',
  });

  let rafId = 0;
  let running = true;
  const startTime = performance.now();
  let lastNow = startTime;

  const drawPreview = (now: number) => {
    if (!running) return;
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    const t = (now - startTime) / 1000;
    const country = getCountryById(selectedCountryId);
    const startLg = getLeagueById(country.startLeagueId);
    const team =
      clubMode === 'custom'
        ? createCustomHometownTeam({
            city: hometownInput.value.trim() || country.popularCities[0] || 'Tu Ciudad',
            clubName: customClubNameInput.value.trim() || `CB ${hometownInput.value.trim() || 'Local'}`,
            primaryColor: customPrimaryColor,
            secondaryColor: customSecondaryColor,
            baseRating: 64,
          })
        : startLg.teams.find((tm) => tm.id === selectedTeamId) ?? startLg.teams[0];

    const heroActor: CourtActor = {
      id: 'preview_hero',
      name: nameInput.value || 'Álex Vega',
      number: Number(numInput.value) || 7,
      team: 'offense',
      isHero: true,
      pos: { x: Math.sin(t * 1.1) * 0.55, y: 6.1 },
      vel: { x: 0, y: 0 },
      targetPos: { x: 0, y: 6.1 },
      z: 0,
      vz: 0,
      facing: Math.cos(t * 1.1) >= 0 ? 1 : -1,
      hasBall: true,
      pose: 'dribble',
      poseTimer: 0,
      skinTone: appearance.skinTone,
      hairColor: appearance.hairColor,
      headbandColor: appearance.headbandColor,
      jerseyColor: team.primaryColor,
      accentColor: team.secondaryColor,
      speed: 3.5,
      cutDelay: 0,
      skillRating: 65,
    };

    const ballHeight = 0.25 + Math.abs(Math.sin(t * 5)) * 0.82;
    const ball = createInitialBall('preview_hero', {
      x: heroActor.pos.x + heroActor.facing * 0.45,
      y: heroActor.pos.y + 0.12,
      z: ballHeight,
    });

    stage.render(
      {
        time: t,
        actors: [heroActor],
        ball,
        aim: null,
        callout: null,
        crowdExcitement: 0.25,
        onFireStreak: 0,
        homeColor: team.primaryColor,
        awayColor: team.secondaryColor,
        arenaName: team.arenaName,
        homeShort: team.shortName,
        awayShort: country.id.toUpperCase(),
        homeScore: 0,
        awayScore: 0,
        quarter: 1,
        shotClock: 24,
        arenaStyle: startStage === 'youth' ? 'neighborhood' : 'european',
        camera: {
          width: 480,
          height: 320,
          panX: Math.sin(t * 0.6) * 0.5,
          panY: 0,
          zoom: 1.08,
          shakeX: 0,
          shakeY: 0,
        },
      },
      { isAiming: false, dt: rawDt },
    );
    rafId = requestAnimationFrame(drawPreview);
  };

  rafId = requestAnimationFrame(drawPreview);
  return () => {
    running = false;
    cancelAnimationFrame(rafId);
    stage.dispose();
  };
}
