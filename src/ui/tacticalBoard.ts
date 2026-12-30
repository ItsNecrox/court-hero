import type { CourtActor, Vec2 } from '../types/game.ts';
import { COURT_HALF_WIDTH, clamp } from '../engine/math.ts';

export interface CustomTacticalRoute {
  actorId: string;
  targetPos: Vec2;
  secondaryTarget?: Vec2;
  isScreener: boolean;
}

/**
 * Interactive Coach Chalkboard Modal:
 * Lets the player literally DRAW teammate cuts & Pick-and-Roll screen spots on a 2D court diagram
 * with mouse or touch, then immediately execute their custom play live in the 3D arena!
 */
export function openInteractiveTacticalBoard(
  actors: CourtActor[],
  onApply: (routes: CustomTacticalRoute[]) => void,
  onCancel: () => void,
): void {
  const existing = document.querySelector('#tactical-board-modal');
  if (existing) existing.remove();

  const offenseMates = actors.filter((a) => a.team === 'offense' && !a.hasBall);
  if (offenseMates.length === 0) {
    onCancel();
    return;
  }

  let selectedMateId = offenseMates[0].id;
  let screenMode = false;
  const routes = new Map<string, CustomTacticalRoute>();
  for (const m of offenseMates) {
    routes.set(m.id, {
      actorId: m.id,
      targetPos: { ...m.targetPos },
      isScreener: Boolean(m.isScreener),
    });
  }

  const overlay = document.createElement('div');
  overlay.id = 'tactical-board-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:rgba(4,8,14,0.78);backdrop-filter:blur(6px);padding:1rem;';
  overlay.innerHTML = `
    <div class="modal-card" style="max-width:560px;width:min(560px,94vw);max-height:92vh;overflow-y:auto;padding:1rem 1.15rem;border-radius:14px;background:rgba(12,16,24,0.97);border:1px solid rgba(255,140,48,0.45);box-shadow:0 24px 60px rgba(0,0,0,0.65);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.55rem;">
        <div>
          <h3 style="margin:0;font-size:1.1rem;color:#fbbf24;letter-spacing:0.03em;">📋 PIZARRA TÁCTICA INTERACTIVA</h3>
          <p style="margin:0.15rem 0 0;font-size:0.78rem;color:rgba(244,239,230,0.75);">
            Elige un compañero y dibuja en la pista adónde debe cortar o poner un bloqueo.
          </p>
        </div>
        <button type="button" id="tb-close" class="btn btn-ghost btn-sm">✕</button>
      </div>

      <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.6rem;" id="tb-mate-pills">
        ${offenseMates
          .map(
            (m, i) => `
          <button type="button" class="hud-pill-btn ${i === 0 ? 'accent' : ''}" data-mate-id="${m.id}">
            #${m.number} ${m.name.split(' ')[0]}
          </button>`,
          )
          .join('')}
        <button type="button" id="tb-toggle-screen" class="hud-pill-btn" style="margin-left:auto;">
          🧱 Modo: Corte
        </button>
      </div>

      <div style="position:relative;border-radius:10px;overflow:hidden;border:2px solid rgba(255,255,255,0.16);background:#1b2838;">
        <canvas id="tb-canvas" width="480" height="330" style="width:100%;height:auto;display:block;touch-action:none;cursor:crosshair;"></canvas>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.6rem;margin-top:0.75rem;">
        <button type="button" id="tb-reset" class="btn btn-ghost btn-sm">Restablecer</button>
        <button type="button" id="tb-execute" class="btn btn-primary" style="flex:1;">▶ Ejecutar mi Jugada en 3D</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const canvas = overlay.querySelector('#tb-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const toggleScreenBtn = overlay.querySelector('#tb-toggle-screen') as HTMLButtonElement;
  const mateButtons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('[data-mate-id]'));

  const courtToCanvas = (p: Vec2): Vec2 => ({
    x: ((p.x + COURT_HALF_WIDTH) / (COURT_HALF_WIDTH * 2)) * (canvas.width - 40) + 20,
    y: (clamp(p.y, 0, 13.5) / 13.5) * (canvas.height - 36) + 18,
  });
  const canvasToCourt = (p: Vec2): Vec2 => ({
    x: clamp(((p.x - 20) / (canvas.width - 40)) * (COURT_HALF_WIDTH * 2) - COURT_HALF_WIDTH, -6.7, 6.7),
    y: clamp(((p.y - 18) / (canvas.height - 36)) * 13.5, 1.35, 12.2),
  });

  function drawBoard(): void {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Classic coach whiteboard dark slate / tactical hardwood background
    ctx.fillStyle = '#142030';
    ctx.fillRect(0, 0, w, h);

    // Court lines
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 18, w - 40, h - 36);

    // Paint key
    const keyL = courtToCanvas({ x: -2.45, y: 0 });
    const keyR = courtToCanvas({ x: 2.45, y: 5.8 });
    ctx.fillStyle = 'rgba(255, 106, 26, 0.14)';
    ctx.fillRect(keyL.x, keyL.y, keyR.x - keyL.x, keyR.y - keyL.y);
    ctx.strokeRect(keyL.x, keyL.y, keyR.x - keyL.x, keyR.y - keyL.y);

    // 3-point arc
    const hoopC = courtToCanvas({ x: 0, y: 1.575 });
    ctx.beginPath();
    ctx.arc(hoopC.x, hoopC.y, (6.75 / 15) * (w - 40), 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();

    // Hoop ring
    ctx.strokeStyle = '#ff6a1a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hoopC.x, hoopC.y, 7, 0, Math.PI * 2);
    ctx.stroke();

    // Draw custom routes
    for (const m of offenseMates) {
      const r = routes.get(m.id);
      if (!r) continue;
      const start = courtToCanvas(m.pos);
      const end = courtToCanvas(r.targetPos);
      const isSelected = m.id === selectedMateId;

      ctx.save();
      ctx.strokeStyle = r.isScreener ? '#38bdf8' : isSelected ? '#4ade80' : '#f59e0b';
      ctx.lineWidth = isSelected ? 3.5 : 2.5;
      ctx.setLineDash(r.isScreener ? [] : [7, 5]);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw T-bar for screen or Arrowhead for cut!
      const ang = Math.atan2(end.y - start.y, end.x - start.x);
      ctx.translate(end.x, end.y);
      ctx.rotate(ang);
      if (r.isScreener) {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(0, 11);
        ctx.stroke();
      } else {
        ctx.fillStyle = isSelected ? '#4ade80' : '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-7, -6);
        ctx.lineTo(-7, 6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw all actors (X = defense, O = offense, star = ball-handler)
    for (const a of actors) {
      const p = courtToCanvas(a.pos);
      if (a.team === 'defense') {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(p.x - 7, p.y - 7);
        ctx.lineTo(p.x + 7, p.y + 7);
        ctx.moveTo(p.x + 7, p.y - 7);
        ctx.lineTo(p.x - 7, p.y + 7);
        ctx.stroke();
      } else {
        const selected = a.id === selectedMateId;
        ctx.fillStyle = a.hasBall ? '#ff6a1a' : selected ? '#22c55e' : '#3b82f6';
        ctx.beginPath();
        ctx.arc(p.x, p.y, selected ? 13 : 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = selected ? 2.5 : 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(a.hasBall ? '★' : String(a.number), p.x, p.y + 0.5);
      }
    }
  }

  let drawing = false;
  const getPt = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.width,
      y: ((e.clientY - r.top) / r.height) * canvas.height,
    };
  };

  const applyDrawPoint = (pt: Vec2) => {
    const courtPos = canvasToCourt(pt);
    routes.set(selectedMateId, {
      actorId: selectedMateId,
      targetPos: courtPos,
      secondaryTarget: screenMode ? { x: courtPos.x * 0.45, y: 2.25 } : undefined,
      isScreener: screenMode,
    });
    drawBoard();
  };

  canvas.addEventListener('pointerdown', (e) => {
    const pt = getPt(e);
    // Allow clicking directly on any teammate token to select them
    for (const m of offenseMates) {
      const mp = courtToCanvas(m.pos);
      if (Math.hypot(pt.x - mp.x, pt.y - mp.y) < 18) {
        selectedMateId = m.id;
        mateButtons.forEach((b) => b.classList.toggle('accent', b.dataset.mateId === selectedMateId));
        drawBoard();
        drawing = true;
        return;
      }
    }
    drawing = true;
    applyDrawPoint(pt);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    applyDrawPoint(getPt(e));
  });
  window.addEventListener('pointerup', () => {
    drawing = false;
  });

  mateButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedMateId = btn.dataset.mateId!;
      mateButtons.forEach((b) => b.classList.toggle('accent', b === btn));
      const cur = routes.get(selectedMateId);
      screenMode = Boolean(cur?.isScreener);
      toggleScreenBtn.textContent = screenMode ? '🧱 Modo: Bloqueo' : '🏃 Modo: Corte';
      drawBoard();
    });
  });

  toggleScreenBtn.addEventListener('click', () => {
    screenMode = !screenMode;
    toggleScreenBtn.textContent = screenMode ? '🧱 Modo: Bloqueo' : '🏃 Modo: Corte';
    const cur = routes.get(selectedMateId);
    if (cur) {
      cur.isScreener = screenMode;
      if (screenMode) cur.secondaryTarget = { x: cur.targetPos.x * 0.45, y: 2.25 };
    }
    drawBoard();
  });

  overlay.querySelector('#tb-reset')?.addEventListener('click', () => {
    for (const m of offenseMates) {
      routes.set(m.id, { actorId: m.id, targetPos: { ...m.targetPos }, isScreener: Boolean(m.isScreener) });
    }
    drawBoard();
  });

  overlay.querySelector('#tb-close')?.addEventListener('click', () => {
    overlay.remove();
    onCancel();
  });

  overlay.querySelector('#tb-execute')?.addEventListener('click', () => {
    overlay.remove();
    onApply(Array.from(routes.values()));
  });

  drawBoard();
}
