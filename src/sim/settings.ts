/**
 * Persistent user settings for difficulty/shot-meter mode, 3D graphics quality,
 * audio mixer levels, haptic feedback, and interactive tutorial state.
 */

export type DifficultyMode = 'arcade' | 'pro' | 'hall_of_fame';
export type GraphicsQuality = 'high' | 'medium' | 'performance';

export interface GameSettings {
  difficultyMode: DifficultyMode;
  graphicsQuality: GraphicsQuality;
  sfxVolume: number; // 0..1
  ambientVolume: number; // 0..1
  hapticsEnabled: boolean;
  showShotMeter: boolean;
  tutorialCompleted: boolean;
}

const SETTINGS_KEY = 'court_hero_settings_v1';

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  difficultyMode: 'pro',
  graphicsQuality: 'high',
  sfxVolume: 0.85,
  ambientVolume: 0.52,
  hapticsEnabled: true,
  showShotMeter: true,
  tutorialCompleted: false,
};

let cachedSettings: GameSettings | null = null;

export function loadGameSettings(): GameSettings {
  if (cachedSettings) return { ...cachedSettings };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      cachedSettings = { ...DEFAULT_GAME_SETTINGS };
      return { ...cachedSettings };
    }
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    cachedSettings = {
      difficultyMode:
        parsed.difficultyMode === 'arcade' ||
        parsed.difficultyMode === 'pro' ||
        parsed.difficultyMode === 'hall_of_fame'
          ? parsed.difficultyMode
          : DEFAULT_GAME_SETTINGS.difficultyMode,
      graphicsQuality:
        parsed.graphicsQuality === 'high' ||
        parsed.graphicsQuality === 'medium' ||
        parsed.graphicsQuality === 'performance'
          ? parsed.graphicsQuality
          : DEFAULT_GAME_SETTINGS.graphicsQuality,
      sfxVolume:
        typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
          ? Math.max(0, Math.min(1, parsed.sfxVolume))
          : DEFAULT_GAME_SETTINGS.sfxVolume,
      ambientVolume:
        typeof parsed.ambientVolume === 'number' && Number.isFinite(parsed.ambientVolume)
          ? Math.max(0, Math.min(1, parsed.ambientVolume))
          : DEFAULT_GAME_SETTINGS.ambientVolume,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : DEFAULT_GAME_SETTINGS.hapticsEnabled,
      showShotMeter:
        typeof parsed.showShotMeter === 'boolean'
          ? parsed.showShotMeter
          : DEFAULT_GAME_SETTINGS.showShotMeter,
      tutorialCompleted:
        typeof parsed.tutorialCompleted === 'boolean'
          ? parsed.tutorialCompleted
          : DEFAULT_GAME_SETTINGS.tutorialCompleted,
    };
    return { ...cachedSettings };
  } catch {
    cachedSettings = { ...DEFAULT_GAME_SETTINGS };
    return { ...cachedSettings };
  }
}

export function saveGameSettings(patch: Partial<GameSettings>): GameSettings {
  const next: GameSettings = { ...loadGameSettings(), ...patch };
  cachedSettings = next;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private mode
  }
  return { ...next };
}

export function getDifficultyModifiers(mode: DifficultyMode): {
  label: string;
  desc: string;
  sweetWindowScale: number;
  spreadScale: number;
  defenseSpeedScale: number;
  greenOrMissPenalty: number;
} {
  if (mode === 'arcade') {
    return {
      label: 'Arcade · Score! Hero',
      desc: 'Ventana verde amplia, mayor asistencia de arco y defensas más permisivas.',
      sweetWindowScale: 1.4,
      spreadScale: 0.72,
      defenseSpeedScale: 0.88,
      greenOrMissPenalty: 1.0,
    };
  }
  if (mode === 'hall_of_fame') {
    return {
      label: 'Hall of Fame · Solo Verde',
      desc: 'Ventana verde estrecha, defensas agresivas con ayudas 2x1 y tiros fuera de timing muy castigados.',
      sweetWindowScale: 0.68,
      spreadScale: 1.24,
      defenseSpeedScale: 1.14,
      greenOrMissPenalty: 1.65,
    };
  }
  return {
    label: 'Pro · Simulación',
    desc: 'Equilibrio realista entre habilidad, atributos de carrera y timing verde.',
    sweetWindowScale: 1.0,
    spreadScale: 1.0,
    defenseSpeedScale: 1.0,
    greenOrMissPenalty: 1.12,
  };
}

export function triggerHaptic(pattern: number | number[]): void {
  const settings = loadGameSettings();
  if (!settings.hapticsEnabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported browsers
  }
}
