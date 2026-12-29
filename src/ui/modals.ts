import type { CareerEvent, CareerState, TransferOffer } from '../types/game.ts';
import { getActiveLeague, getLeagueById, getLeagueFlagAndRegion, getTeamInCareer } from '../data/leagues.ts';
import { audio } from '../engine/audio.ts';
import { negotiateOffer } from '../sim/career.ts';
import {
  getDifficultyModifiers,
  loadGameSettings,
  saveGameSettings,
  type DifficultyMode,
  type GraphicsQuality,
} from '../sim/settings.ts';
import {
  exportCareerJson,
  getActiveSlotIndex,
  importCareerJson,
  listCareerSlots,
  type CareerSlotIndex,
} from '../sim/storage.ts';

function getDialogParts() {
  const dialog = document.getElementById('career-dialog') as HTMLDialogElement;
  const kicker = document.getElementById('career-dialog-kicker')!;
  const title = document.getElementById('career-dialog-title')!;
  const body = document.getElementById('career-dialog-body')!;
  const footer = document.getElementById('career-dialog-footer')!;
  return { dialog, kicker, title, body, footer };
}

export function showToast(message: string): void {
  const existing = document.querySelector('.toast-bar');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = 'toast-bar';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

export function openHelpModal(): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  kicker.textContent = 'Guía de Juego';
  title.textContent = 'Cómo Jugar a Court Hero';
  body.innerHTML = `
    <p><strong>1. En la pista (estilo Score! Hero 2.5D):</strong> en cada partido jugarás 6 posesiones clave con objetivo de 3 estrellas.</p>
    <ul style="margin:0;padding-left:1.2rem;display:grid;gap:0.4rem;">
      <li><strong>Tirar al aro:</strong> arrastra hacia el aro. Cuando el arco se pone verde, tienes ángulo óptimo de <em>Swish</em>.</li>
      <li><strong>Pasar con curva / Give &amp; Go / Alley-Oop:</strong> dibuja una línea curvada alrededor de un defensor para pasar a un compañero (hasta 3 pases seguidos). En jugadas de <em>Pared y Corte</em>, tu jugador corta solo al aro tras pasar.</li>
      <li><strong>Botar / Romper:</strong> arrastra hacia espacio libre en el parqué para driblar y buscar mejor ángulo.</li>
      <li><strong>Repetir Jugada (Rewind):</strong> dispones de 2 repeticiones por partido si fallas un tiro o te interceptan un pase.</li>
      <li><strong>Defensa clave:</strong> haz clic/toca en la pista (o pulsa <kbd>Espacio</kbd>) en la zona verde del anillo para taponar o robar.</li>
    </ul>
    <p><strong>2. Carrera realista (estilo New Star Soccer):</strong> entrena en minijuegos 2.5D, elige tu actitud táctica, cuida las 5 relaciones (incluyendo tu pareja), firma patrocinios, usa bebidas isotónicas, evita lesiones y negocia tus contratos hasta llegar a la World Pro League.</p>
  `;
  footer.innerHTML = `<button type="button" class="btn btn-primary" id="dialog-close-btn" autofocus>Entendido</button>`;
  footer.querySelector('#dialog-close-btn')?.addEventListener('click', () => {
    audio.uiClick();
    dialog.close();
  });
  dialog.setAttribute('closedby', 'any');
  dialog.showModal();
}

export function openEventModal(
  event: CareerEvent,
  onChoose: (choiceId: string) => void,
): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  const catNames: Record<CareerEvent['category'], string> = {
    press: 'Rueda de Prensa',
    locker: 'Vestuario',
    sponsor: 'Patrocinio',
    rival: 'Rivalidad',
    national: 'Selección Nacional',
    personal: 'Vida Personal',
  };
  kicker.textContent = `${catNames[event.category]} · ${event.speaker}`;
  title.textContent = event.title;

  body.innerHTML = `<p style="color:var(--ink-primary);font-size:0.98rem;">${event.body}</p>`;
  const choicesWrap = document.createElement('div');
  choicesWrap.style.display = 'grid';
  choicesWrap.style.gap = '0.55rem';

  event.choices.forEach((choice, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-btn';
    if (idx === 0) btn.autofocus = true;
    btn.innerHTML = `<strong>${choice.label}</strong><span>${choice.hint}</span>`;
    btn.addEventListener('click', () => {
      audio.uiClick();
      dialog.close();
      onChoose(choice.id);
    });
    choicesWrap.appendChild(btn);
  });

  body.appendChild(choicesWrap);
  footer.innerHTML = '';
  dialog.setAttribute('closedby', 'none');
  dialog.showModal();
}

/** Interactive NSS Contract Negotiation Modal */
export function openTransferOffersModal(
  career: CareerState,
  offers: TransferOffer[],
  onAccept: (offerId: string) => void,
  onNegotiated?: () => void,
): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  let feedbackMsg = 'Puedes negociar mejor salario o prima por punto antes de firmar (ojo con la paciencia del club).';

  const renderOffers = () => {
    kicker.textContent = `Fin de Temporada ${career.season} · Despacho de Contratos`;
    title.textContent = 'Negocia y Firma tu Contrato';

    const avgPts = career.seasonStats.gamesPlayed > 0
      ? (career.seasonStats.points / career.seasonStats.gamesPlayed).toFixed(1)
      : '0.0';
    const avgAst = career.seasonStats.gamesPlayed > 0
      ? (career.seasonStats.assists / career.seasonStats.gamesPlayed).toFixed(1)
      : '0.0';
    const avgRat = career.seasonStats.gamesPlayed > 0
      ? (career.seasonStats.ratingSum / career.seasonStats.gamesPlayed).toFixed(1)
      : '6.5';

    body.innerHTML = `
      <p style="margin:0;">Temporada cerrada con <strong>${avgPts} PTS</strong>, <strong>${avgAst} AST</strong> y nota <strong>${avgRat}</strong>.</p>
      <p style="margin:0;padding:0.5rem 0.7rem;background:var(--bg-arena);border-left:3px solid var(--accent-gold);border-radius:4px;font-size:0.84rem;color:var(--ink-primary);">${feedbackMsg}</p>
    `;

    const list = document.createElement('div');
    list.style.display = 'grid';
    list.style.gap = '0.7rem';

    const currentTier = getActiveLeague(career).tier;
    offers.forEach((offer) => {
      const { team } = getTeamInCareer(career, offer.teamId);
      const league = getLeagueById(offer.leagueId);
      const meta = getLeagueFlagAndRegion(league);
      const isPromotion = league.tier > currentTier;
      const badgeLabel = offer.tag ?? (isPromotion ? '★ ASCENSO' : '');

      const card = document.createElement('div');
      card.style.cssText =
        'background:var(--bg-elevated);border:1px solid var(--border-strong);border-radius:8px;padding:0.85rem;display:grid;gap:0.5rem;';
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem;flex-wrap:wrap;">
          <strong style="color:var(--ink-primary);font-size:0.98rem;">${meta.flag} ${team.name} · ${league.name} ${badgeLabel ? `<span style="color:${isPromotion ? 'var(--accent-swish)' : 'var(--accent-gold)'};font-size:0.8rem;">${badgeLabel}</span>` : ''}</strong>
          <span style="font-size:0.76rem;color:var(--ink-secondary);">Paciencia: ${'●'.repeat(offer.patience)}${'○'.repeat(Math.max(0, 3 - offer.patience))}</span>
        </div>
        <div style="font-size:0.82rem;color:var(--accent-gold);">
          Rol: ${offer.role} · <strong>$${offer.salaryPerGame}</strong>/partido · <strong>+$${offer.pointBonus}</strong>/pto · Prima firma: <strong>$${offer.signingBonus}</strong>
        </div>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost neg-sal-btn" ${offer.patience <= 0 ? 'disabled' : ''}>Pedir +Salario</button>
          <button type="button" class="btn btn-ghost neg-pts-btn" ${offer.patience <= 0 ? 'disabled' : ''}>Pedir +$/Punto</button>
          <button type="button" class="btn btn-primary sign-btn" style="margin-left:auto;">Firmar Contrato</button>
        </div>
      `;

      card.querySelector('.neg-sal-btn')?.addEventListener('click', () => {
        audio.uiClick();
        const res = negotiateOffer(career, offer.id, 'salary');
        feedbackMsg = res.message;
        onNegotiated?.();
        renderOffers();
      });

      card.querySelector('.neg-pts-btn')?.addEventListener('click', () => {
        audio.uiClick();
        const res = negotiateOffer(career, offer.id, 'point_bonus');
        feedbackMsg = res.message;
        onNegotiated?.();
        renderOffers();
      });

      card.querySelector('.sign-btn')?.addEventListener('click', () => {
        audio.uiClick();
        dialog.close();
        onAccept(offer.id);
      });

      list.appendChild(card);
    });

    body.appendChild(list);
    footer.innerHTML = '';
  };

  renderOffers();
  dialog.setAttribute('closedby', 'none');
  dialog.showModal();
}

export function openConfirmResetModal(onConfirm: () => void): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  kicker.textContent = 'Nueva Carrera';
  title.textContent = '¿Reiniciar tu carrera actual?';
  body.innerHTML = `<p>Se perderá tu progreso guardado en este navegador y volverás a la pantalla de creación de jugador.</p>`;
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary" id="reset-cancel-btn" autofocus>Cancelar</button>
    <button type="button" class="btn btn-primary" id="reset-confirm-btn">Empezar de cero</button>
  `;
  footer.querySelector('#reset-cancel-btn')?.addEventListener('click', () => dialog.close());
  footer.querySelector('#reset-confirm-btn')?.addEventListener('click', () => {
    audio.uiClick();
    dialog.close();
    onConfirm();
  });
  dialog.setAttribute('closedby', 'closerequest');
  dialog.showModal();
}

export function openDraftNightModal(
  draft: NonNullable<CareerState['pendingDraft']>,
  onPick: (offerId: string) => void,
): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  kicker.textContent = 'NOCHE DEL DRAFT MUNDIAL & COMBINE';
  title.textContent = `Proyección Pick #${draft.projectedPick} · Combine ${draft.combineScore}/99`;

  body.innerHTML = `
    <p style="margin:0 0 0.75rem;padding:0.65rem 0.8rem;background:var(--bg-arena);border-left:3px solid var(--accent-gold);border-radius:4px;font-size:0.88rem;color:var(--ink-primary);">
      ${draft.headline}
    </p>
    <p style="margin:0 0 0.7rem;font-size:0.84rem;color:var(--ink-secondary);">
      Elige dónde arrancar tu etapa profesional: dar el salto al Draft NBA/G-League, firmar en la 1.ª división de tu país o unirte a un gigante europeo.
    </p>
  `;

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '0.65rem';

  for (const off of draft.offers) {
    const card = document.createElement('div');
    card.style.cssText =
      'background:var(--bg-elevated);border:1px solid var(--border-strong);border-radius:8px;padding:0.85rem;display:grid;gap:0.45rem;';
    card.innerHTML = `
      <strong style="color:var(--ink-primary);font-size:0.98rem;">${off.headline}</strong>
      <div style="font-size:0.82rem;color:var(--accent-gold);">
        Rol: ${off.role} · <strong>$${off.salaryPerGame.toLocaleString('es-ES')}</strong>/partido · Prima de firma: <strong>$${off.signingBonus.toLocaleString('es-ES')}</strong>
      </div>
      <div>
        <button type="button" class="btn btn-primary draft-sign-btn">Aceptar Elección</button>
      </div>
    `;
    card.querySelector('.draft-sign-btn')?.addEventListener('click', () => {
      audio.uiClick();
      dialog.close();
      onPick(off.id);
    });
    list.appendChild(card);
  }

  body.appendChild(list);
  footer.innerHTML = '';
  dialog.setAttribute('closedby', 'none');
  dialog.showModal();
}

export function openPressConferenceModal(
  prompt: NonNullable<CareerState['pendingPressConference']>,
  onAnswer: (choiceId: string) => void,
): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  kicker.textContent = prompt.isDerby ? '🎙️ ZONA MIXTA · RUEDA DE PRENSA DERBI' : '🎙️ RUEDA DE PRENSA POSTPARTIDO';
  title.textContent = prompt.matchSummary;

  body.innerHTML = `
    <p style="margin:0 0 0.4rem;font-size:0.78rem;color:var(--accent-gold);text-transform:uppercase;letter-spacing:0.06em;">${prompt.reporter}</p>
    <p style="margin:0 0 0.85rem;font-size:0.94rem;color:var(--ink-primary);line-height:1.45;">«${prompt.question}»</p>
  `;

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '0.55rem';

  for (const ch of prompt.choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary';
    btn.style.cssText = 'text-align:left;padding:0.7rem 0.85rem;display:grid;gap:0.2rem;justify-items:start;';
    btn.innerHTML = `
      <span style="font-size:0.74rem;color:var(--accent-gold);text-transform:uppercase;letter-spacing:0.05em;">${ch.tone}</span>
      <span style="font-size:0.86rem;color:var(--ink-primary);font-weight:500;">${ch.quote}</span>
    `;
    btn.addEventListener('click', () => {
      audio.uiClick();
      dialog.close();
      onAnswer(ch.id);
    });
    list.appendChild(btn);
  }

  body.appendChild(list);
  footer.innerHTML = '';
  dialog.setAttribute('closedby', 'none');
  dialog.showModal();
}

export function openSettingsAndSlotsModal(
  career: CareerState,
  handlers: {
    onSwitchSlot: (slot: CareerSlotIndex) => void;
    onImportCareer: (imported: CareerState) => void;
  },
): void {
  const { dialog, kicker, title, body, footer } = getDialogParts();
  const s = loadGameSettings();
  const slots = listCareerSlots();
  const activeSlot = getActiveSlotIndex();

  kicker.textContent = '⚙️ AJUSTES DEL JUEGO Y RANURAS DE CARRERA';
  title.textContent = 'Dificultad, Gráficos 3D, Audio y Guardado';

  const diffOptions: DifficultyMode[] = ['arcade', 'pro', 'hall_of_fame'];
  const gfxOptions: Array<{ key: GraphicsQuality; label: string }> = [
    { key: 'high', label: 'Alta (Reflejos + Sombras 2K)' },
    { key: 'medium', label: 'Media (Equilibrada)' },
    { key: 'performance', label: 'Fluida (60 FPS Portátil/Móvil)' },
  ];

  body.innerHTML = `
    <div style="display:grid;gap:1rem;">
      <section style="display:grid;gap:0.45rem;">
        <strong style="font-size:0.86rem;color:var(--accent-gold);text-transform:uppercase;">Modo de Dificultad y Medidor de Tiro</strong>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.45rem;">
          ${diffOptions
            .map((mode) => {
              const meta = getDifficultyModifiers(mode);
              return `
                <button type="button" class="btn ${s.difficultyMode === mode ? 'btn-primary' : 'btn-ghost'} set-diff-btn" data-mode="${mode}" style="text-align:left;padding:0.55rem 0.7rem;display:grid;gap:0.18rem;">
                  <strong style="font-size:0.84rem;">${meta.label}</strong>
                  <span style="font-size:0.72rem;opacity:0.82;font-weight:400;">${meta.desc}</span>
                </button>`;
            })
            .join('')}
        </div>
      </section>

      <section style="display:grid;gap:0.45rem;">
        <strong style="font-size:0.86rem;color:var(--accent-gold);text-transform:uppercase;">Calidad Gráfica 3D</strong>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          ${gfxOptions
            .map(
              (g) => `
                <button type="button" class="btn ${s.graphicsQuality === g.key ? 'btn-primary' : 'btn-ghost'} set-gfx-btn" data-gfx="${g.key}" style="font-size:0.8rem;">
                  ${g.label}
                </button>`,
            )
            .join('')}
        </div>
      </section>

      <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:0.7rem;background:var(--bg-arena);padding:0.75rem;border-radius:8px;border:1px solid var(--border-subtle);">
        <label style="display:grid;gap:0.25rem;font-size:0.8rem;">
          <span>🔊 Efectos (SFX): <strong id="sfx-val">${Math.round(s.sfxVolume * 100)}%</strong></span>
          <input type="range" id="set-sfx-range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" />
        </label>
        <label style="display:grid;gap:0.25rem;font-size:0.8rem;">
          <span>🏟️ Ambiente Pabellón: <strong id="amb-val">${Math.round(s.ambientVolume * 100)}%</strong></span>
          <input type="range" id="set-amb-range" min="0" max="100" value="${Math.round(s.ambientVolume * 100)}" />
        </label>
        <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.8rem;cursor:pointer;">
          <input type="checkbox" id="set-meter-chk" ${s.showShotMeter ? 'checked' : ''} />
          <span>Mostrar arco de timing verde</span>
        </label>
        <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.8rem;cursor:pointer;">
          <input type="checkbox" id="set-haptic-chk" ${s.hapticsEnabled ? 'checked' : ''} />
          <span>Vibración háptica en móvil</span>
        </label>
      </section>

      <section style="display:grid;gap:0.5rem;">
        <strong style="font-size:0.86rem;color:var(--accent-gold);text-transform:uppercase;">💾 Ranuras de Carrera (3 Slots) y Copia JSON</strong>
        <div style="display:grid;gap:0.45rem;">
          ${slots
            .map((sl) => {
              const isAct = sl.slot === activeSlot;
              return `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:0.6rem;flex-wrap:wrap;padding:0.55rem 0.75rem;background:var(--bg-arena);border-radius:8px;border:1px solid ${isAct ? 'var(--accent-gold)' : 'var(--border-subtle)'};">
                  <div style="font-size:0.82rem;">
                    <strong>Ranura ${sl.slot + 1}${isAct ? ' (ACTIVA)' : ''}</strong> ·
                    ${
                      sl.empty
                        ? '<span style="color:var(--ink-secondary);">Vacía — lista para nueva carrera</span>'
                        : `<span>${sl.playerName} (${sl.position} · ${sl.ovr} OVR) · ${sl.teamName} · ${sl.leagueName} T${sl.season}</span>`
                    }
                  </div>
                  ${
                    isAct
                      ? '<span style="font-size:0.75rem;color:var(--accent-gold);font-weight:700;">En uso</span>'
                      : `<button type="button" class="btn btn-secondary switch-slot-btn" data-slot="${sl.slot}" style="padding:0.35rem 0.7rem;font-size:0.78rem;">${sl.empty ? 'Crear Aquí' : 'Cargar'}</button>`
                  }
                </div>`;
            })
            .join('')}
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.2rem;">
          <button type="button" id="export-json-btn" class="btn btn-ghost" style="font-size:0.8rem;">⬇️ Exportar Carrera (.json)</button>
          <label class="btn btn-ghost" style="font-size:0.8rem;cursor:pointer;display:inline-flex;align-items:center;">
            ⬆️ Importar Carrera (.json)
            <input type="file" id="import-json-input" accept="application/json,.json" style="display:none;" />
          </label>
        </div>
      </section>
    </div>
  `;

  body.querySelectorAll<HTMLButtonElement>('.set-diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      saveGameSettings({ difficultyMode: btn.dataset.mode as DifficultyMode });
      showToast(`Dificultad cambiada a ${getDifficultyModifiers(btn.dataset.mode as DifficultyMode).label}`);
      openSettingsAndSlotsModal(career, handlers);
    });
  });

  body.querySelectorAll<HTMLButtonElement>('.set-gfx-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      saveGameSettings({ graphicsQuality: btn.dataset.gfx as GraphicsQuality });
      showToast(`Calidad gráfica 3D: ${btn.textContent?.trim()}`);
      openSettingsAndSlotsModal(career, handlers);
    });
  });

  const sfxRange = body.querySelector('#set-sfx-range') as HTMLInputElement;
  const sfxVal = body.querySelector('#sfx-val') as HTMLElement;
  sfxRange?.addEventListener('input', () => {
    const v = Number(sfxRange.value) / 100;
    sfxVal.textContent = `${sfxRange.value}%`;
    saveGameSettings({ sfxVolume: v });
    audio.syncVolumes();
  });

  const ambRange = body.querySelector('#set-amb-range') as HTMLInputElement;
  const ambVal = body.querySelector('#amb-val') as HTMLElement;
  ambRange?.addEventListener('input', () => {
    const v = Number(ambRange.value) / 100;
    ambVal.textContent = `${ambRange.value}%`;
    saveGameSettings({ ambientVolume: v });
    audio.syncVolumes();
  });

  (body.querySelector('#set-meter-chk') as HTMLInputElement)?.addEventListener('change', (e) => {
    saveGameSettings({ showShotMeter: (e.target as HTMLInputElement).checked });
  });
  (body.querySelector('#set-haptic-chk') as HTMLInputElement)?.addEventListener('change', (e) => {
    saveGameSettings({ hapticsEnabled: (e.target as HTMLInputElement).checked });
  });

  body.querySelectorAll<HTMLButtonElement>('.switch-slot-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.uiClick();
      const slot = Number(btn.dataset.slot) as CareerSlotIndex;
      dialog.close();
      handlers.onSwitchSlot(slot);
    });
  });

  body.querySelector('#export-json-btn')?.addEventListener('click', () => {
    audio.uiClick();
    const json = exportCareerJson(career);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `court-hero-${career.player.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-t${career.season}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Copia de seguridad descargada (.json).');
  });

  (body.querySelector('#import-json-input') as HTMLInputElement)?.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importCareerJson(String(reader.result ?? ''));
      if (res.ok && res.career) {
        dialog.close();
        handlers.onImportCareer(res.career);
      } else {
        showToast(res.error ?? 'Error al importar carrera.');
      }
    };
    reader.readAsText(file);
  });

  footer.innerHTML = `<button type="button" id="close-settings-btn" class="btn btn-primary">Guardar y Cerrar</button>`;
  footer.querySelector('#close-settings-btn')?.addEventListener('click', () => {
    audio.uiClick();
    dialog.close();
  });

  dialog.setAttribute('closedby', 'any');
  dialog.showModal();
}
