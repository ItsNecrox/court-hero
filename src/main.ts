import './style.css';
import type { CareerState, SkillKey, SpecialEventInvite } from './types/game.ts';
import { createNewCareer, resolveSpecialEvent, trainSkill } from './sim/career.ts';
import {
  clearCareer,
  getActiveSlotIndex,
  loadCareer,
  saveCareer,
  setActiveSlotIndex,
  type CareerSlotIndex,
} from './sim/storage.ts';
import { loadGameSettings } from './sim/settings.ts';
import { renderCareerHub, type HubTab } from './ui/hub.ts';
import { showToast } from './ui/modals.ts';

// Progressive fallback for <dialog closedby="any"> per Modern Web Guidance
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const dialog = document.getElementById('career-dialog') as HTMLDialogElement | null;
  if (dialog) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      if (dialog.getAttribute('closedby') === 'any') pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (dialog.getAttribute('closedby') === 'any' && pressedOutside && outside(e, dialog)) {
        dialog.close();
      }
    });
  }
}

const root = document.getElementById('app') as HTMLElement;
let activeSlot: CareerSlotIndex = getActiveSlotIndex();
let career: CareerState | null = loadCareer(activeSlot);
let cleanupCurrentScreen: (() => void) | null = null;
let screenMountToken = 0;

function showLoadingStage(message: string): void {
  root.innerHTML = `
    <div style="min-height:100vh;display:grid;place-items:center;background:#0b0f17;color:#f4efe6;font-family:var(--font-ui);">
      <div style="text-align:center;display:grid;gap:0.75rem;padding:2rem;">
        <div class="brand-mark" style="font-size:2.2rem;">COURT <span>HERO</span></div>
        <p style="margin:0;color:#94a3b8;font-size:0.95rem;">${message}</p>
      </div>
    </div>
  `;
}

function mountCreation(): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  const token = ++screenMountToken;
  showLoadingStage('Cargando vestuario 3D...');
  void import('./ui/creation.ts').then(({ renderCreationScreen }) => {
    if (token !== screenMountToken) return;
    cleanupCurrentScreen = renderCreationScreen(root, (data) => {
      career = createNewCareer(data);
      saveCareer(career, activeSlot);
      showToast(`¡Bienvenido a la liga, #${career.player.number} ${career.player.name}!`);
      if (!loadGameSettings().tutorialCompleted) {
        mountHub('matchday');
      } else {
        mountHub('matchday');
      }
    });
  });
}

function mountHub(tab: HubTab = 'matchday'): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  screenMountToken++;
  if (!career) {
    mountCreation();
    return;
  }
  renderCareerHub(root, career, tab, {
    onPlayMatch: () => mountMatch(),
    onPlaySpecialEvent: (invite) => mountSpecialEvent(invite),
    onPlayDrill: (skill) => mountDrill(skill),
    onPlayShootaround: () => mountShootaround(false),
    onPlayTutorial: () => mountShootaround(true),
    onSwitchSlot: (slot) => {
      activeSlot = slot;
      setActiveSlotIndex(slot);
      career = loadCareer(slot);
      if (career) {
        showToast(`Ranura ${slot + 1} cargada: ${career.player.name}`);
        mountHub('matchday');
      } else {
        showToast(`Ranura ${slot + 1} libre · Crea tu nueva carrera`);
        mountCreation();
      }
    },
    onImportCareer: (imported) => {
      career = imported;
      saveCareer(career, activeSlot);
      showToast(`Carrera importada en Ranura ${activeSlot + 1}: ${career.player.name}`);
      mountHub('matchday');
    },
    onStateChanged: () => {
      if (career) saveCareer(career, activeSlot);
    },
    onResetCareer: () => {
      clearCareer(activeSlot);
      career = null;
      mountCreation();
    },
  });
}

function mountSpecialEvent(invite: SpecialEventInvite): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  const token = ++screenMountToken;
  if (!career) {
    mountCreation();
    return;
  }
  if (invite.kind === 'all_star_3pt') {
    showLoadingStage('Preparando Concurso de Triples 3D...');
    void import('./ui/trainingDrill.ts').then(({ renderTrainingDrillView }) => {
      if (token !== screenMountToken || !career) return;
      cleanupCurrentScreen = renderTrainingDrillView(
        root,
        career,
        'threePoint',
        (_bonus, scoreText, won) => {
          if (!career) return;
          const res = resolveSpecialEvent(career, Boolean(won), scoreText);
          saveCareer(career, activeSlot);
          showToast(res.message);
          mountHub('matchday');
        },
        () => mountHub('matchday'),
        true,
      );
    });
    return;
  }
  showLoadingStage('Preparando pabellón 3D...');
  void import('./ui/matchView.ts').then(({ renderMatchView }) => {
    if (token !== screenMountToken || !career) return;
    cleanupCurrentScreen = renderMatchView(
      root,
      career,
      (toastMsg) => {
        if (career) saveCareer(career, activeSlot);
        if (toastMsg) showToast(toastMsg);
        mountHub('matchday');
      },
      invite,
    );
  });
}

function mountDrill(skill: SkillKey): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  const token = ++screenMountToken;
  if (!career) {
    mountCreation();
    return;
  }
  showLoadingStage('Saltando a pista de entrenamiento 3D...');
  void import('./ui/trainingDrill.ts').then(({ renderTrainingDrillView }) => {
    if (token !== screenMountToken || !career) return;
    cleanupCurrentScreen = renderTrainingDrillView(
      root,
      career,
      skill,
      (bonus, scoreText) => {
        if (!career) return;
        const res = trainSkill(career, skill, bonus);
        saveCareer(career, activeSlot);
        showToast(`${scoreText} · ${res.message}`);
        mountHub('training');
      },
      () => mountHub('training'),
    );
  });
}

function mountShootaround(tutorialMode: boolean): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  const token = ++screenMountToken;
  if (!career) {
    mountCreation();
    return;
  }
  showLoadingStage(tutorialMode ? 'Cargando Tutorial Interactivo 3D...' : 'Abriendo Pista Libre 3D...');
  void import('./ui/trainingDrill.ts').then(({ renderInteractiveTutorialOrShootaround }) => {
    if (token !== screenMountToken || !career) return;
    cleanupCurrentScreen = renderInteractiveTutorialOrShootaround(
      root,
      career,
      tutorialMode ? 'tutorial' : 'shootaround',
      (toastMsg) => {
        if (toastMsg) showToast(toastMsg);
        mountHub('matchday');
      },
    );
  });
}

function mountMatch(): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  const token = ++screenMountToken;
  if (!career) {
    mountCreation();
    return;
  }
  showLoadingStage('Saltando a pista 3D...');
  void import('./ui/matchView.ts').then(({ renderMatchView }) => {
    if (token !== screenMountToken || !career) return;
    cleanupCurrentScreen = renderMatchView(root, career, (toastMsg) => {
      if (career) saveCareer(career, activeSlot);
      if (toastMsg) showToast(toastMsg);
      mountHub('matchday');
    });
  });
}

if (career) {
  mountHub('matchday');
} else {
  mountCreation();
}
