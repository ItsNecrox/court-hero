import './style.css';
import type { CareerState, SkillKey, SpecialEventInvite } from './types/game.ts';
import { createNewCareer, resolveSpecialEvent, trainSkill } from './sim/career.ts';
import { clearCareer, loadCareer, saveCareer } from './sim/storage.ts';
import { renderCreationScreen } from './ui/creation.ts';
import { renderCareerHub, type HubTab } from './ui/hub.ts';
import { renderMatchView } from './ui/matchView.ts';
import { renderTrainingDrillView } from './ui/trainingDrill.ts';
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
let career: CareerState | null = loadCareer();
let cleanupCurrentScreen: (() => void) | null = null;

function mountCreation(): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = renderCreationScreen(root, (data) => {
    career = createNewCareer(data);
    saveCareer(career);
    showToast(`¡Bienvenido a la liga, #${career.player.number} ${career.player.name}!`);
    mountHub('matchday');
  });
}

function mountHub(tab: HubTab = 'matchday'): void {
  cleanupCurrentScreen?.();
  cleanupCurrentScreen = null;
  if (!career) {
    mountCreation();
    return;
  }
  renderCareerHub(root, career, tab, {
    onPlayMatch: () => mountMatch(),
    onPlaySpecialEvent: (invite) => mountSpecialEvent(invite),
    onPlayDrill: (skill) => mountDrill(skill),
    onStateChanged: () => {
      if (career) saveCareer(career);
    },
    onResetCareer: () => {
      clearCareer();
      career = null;
      mountCreation();
    },
  });
}

function mountSpecialEvent(invite: SpecialEventInvite): void {
  cleanupCurrentScreen?.();
  if (!career) {
    mountCreation();
    return;
  }
  if (invite.kind === 'all_star_3pt') {
    cleanupCurrentScreen = renderTrainingDrillView(
      root,
      career,
      'threePoint',
      (_bonus, scoreText, won) => {
        if (!career) return;
        const res = resolveSpecialEvent(career, Boolean(won), scoreText);
        saveCareer(career);
        showToast(res.message);
        mountHub('matchday');
      },
      () => mountHub('matchday'),
      true,
    );
    return;
  }
  cleanupCurrentScreen = renderMatchView(
    root,
    career,
    (toastMsg) => {
      if (career) saveCareer(career);
      if (toastMsg) showToast(toastMsg);
      mountHub('matchday');
    },
    invite,
  );
}

function mountDrill(skill: SkillKey): void {
  cleanupCurrentScreen?.();
  if (!career) {
    mountCreation();
    return;
  }
  cleanupCurrentScreen = renderTrainingDrillView(
    root,
    career,
    skill,
    (bonus, scoreText) => {
      if (!career) return;
      const res = trainSkill(career, skill, bonus);
      saveCareer(career);
      showToast(`${scoreText} · ${res.message}`);
      mountHub('training');
    },
    () => mountHub('training'),
  );
}

function mountMatch(): void {
  cleanupCurrentScreen?.();
  if (!career) {
    mountCreation();
    return;
  }
  cleanupCurrentScreen = renderMatchView(root, career, (toastMsg) => {
    if (career) saveCareer(career);
    if (toastMsg) showToast(toastMsg);
    mountHub('matchday');
  });
}

if (career) {
  mountHub('matchday');
} else {
  mountCreation();
}
