export interface GamepadFrameInput {
  connected: boolean;
  moveX: number;
  moveY: number;
  shootHeld: boolean;
  shootJustReleased: boolean;
  passJustPressed: boolean;
  pumpFakeJustPressed: boolean;
  screenJustPressed: boolean;
  takeoverJustPressed: boolean;
  blockOrReboundJustPressed: boolean;
}

/**
 * Plug-and-play Gamepad API controller (Xbox, DualSense, Switch Pro)
 * with deadzone filtering, edge-triggered button actions, and haptic dual-rumble support!
 */
export class GamepadController {
  private prevShoot = false;
  private prevPass = false;
  private prevFake = false;
  private prevScreen = false;
  private prevTakeover = false;
  private prevBlock = false;

  public poll(): GamepadFrameInput {
    const empty: GamepadFrameInput = {
      connected: false,
      moveX: 0,
      moveY: 0,
      shootHeld: false,
      shootJustReleased: false,
      passJustPressed: false,
      pumpFakeJustPressed: false,
      screenJustPressed: false,
      takeoverJustPressed: false,
      blockOrReboundJustPressed: false,
    };
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return empty;
    }
    const pads = navigator.getGamepads();
    const gp = pads.find((p) => p && p.connected);
    if (!gp) return empty;

    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    const moveX = dz(gp.axes[0] ?? 0);
    const moveY = dz(gp.axes[1] ?? 0);

    // Standard Gamepad Mapping: 0=A/Cross (Pass), 1=B/Circle (Pump Fake), 2=X/Square (Shoot), 3=Y/Tri (Block/Rebound), 4=LB (Screen), 5=RB (Takeover)
    const btn = (i: number) => Boolean(gp.buttons[i]?.pressed);
    const shootNow = btn(2) || (gp.axes[3] ?? 0) < -0.55;
    const passNow = btn(0);
    const fakeNow = btn(1);
    const blockNow = btn(3);
    const screenNow = btn(4);
    const takeoverNow = btn(5);

    const out: GamepadFrameInput = {
      connected: true,
      moveX,
      moveY,
      shootHeld: shootNow,
      shootJustReleased: !shootNow && this.prevShoot,
      passJustPressed: passNow && !this.prevPass,
      pumpFakeJustPressed: fakeNow && !this.prevFake,
      screenJustPressed: screenNow && !this.prevScreen,
      takeoverJustPressed: takeoverNow && !this.prevTakeover,
      blockOrReboundJustPressed: blockNow && !this.prevBlock,
    };

    this.prevShoot = shootNow;
    this.prevPass = passNow;
    this.prevFake = fakeNow;
    this.prevScreen = screenNow;
    this.prevTakeover = takeoverNow;
    this.prevBlock = blockNow;
    return out;
  }

  public rumble(strong = 0.65, weak = 0.35, durationMs = 160): void {
    try {
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = pads.find((p) => p && p.connected);
      const act = (gp as unknown as { vibrationActuator?: { playEffect?: (type: string, params: Record<string, number>) => void } })
        ?.vibrationActuator;
      act?.playEffect?.('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: weak,
        strongMagnitude: strong,
      });
    } catch {
      // ignore unsupported browsers
    }
  }
}
