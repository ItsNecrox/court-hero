export type CommentaryEventKind =
  | 'three_swish'
  | 'three_make'
  | 'dunk'
  | 'alley_oop'
  | 'putback'
  | 'and_one'
  | 'ankle_breaker'
  | 'catch_and_shoot'
  | 'rhythm_green'
  | 'block'
  | 'steal'
  | 'assist'
  | 'takeover'
  | 'clutch_winner'
  | 'miss'
  | 'custom_play';

export interface CommentaryLine {
  speaker: string;
  text: string;
  accent: string;
}

const TEMPLATES: Record<CommentaryEventKind, Array<(p: string, opp: string, pts: number) => string>> = {
  three_swish: [
    (p) => `¡TRIPLE LIMPIO DE ${p.toUpperCase()}! ¡NO TOCÓ NI EL ARO, PURO SEDA!`,
    (p) => `¡DESDE SU CASA ${p.toUpperCase()}! ¡SOLO RED PARA LEVANTAR AL PABELLÓN!`,
    (p, _, pts) => `¡TRIPLAZO DE ${p.toUpperCase()}! Ya suma ${pts} puntos y está intratable.`,
  ],
  three_make: [
    (p) => `¡CANASTA DE TRES DE ${p.toUpperCase()}! El balón besa el aro y cae dentro.`,
    (p) => `¡TRIPLE IMPORTANTE DE ${p.toUpperCase()} desde la línea de 6,75!`,
  ],
  dunk: [
    (p) => `¡BRUTAL! ¡${p.toUpperCase()} ROMPE EL ARO CON UN MATE ATÓMICO!`,
    (p, opp) => `¡PÓSTER PARA LA HISTORIA! ${p.toUpperCase()} vuela sobre la defensa de ${opp}.`,
  ],
  alley_oop: [
    (p) => `¡CONEXIÓN AÉREA CON ${p.toUpperCase()}! ¡ALLEY-OOP DE VÍDEO EN DIRECTO!`,
    (p) => `¡POR LAS NUBES! ¡Qué espectáculo de Alley-Oop acaba de firmar ${p.toUpperCase()}!`,
  ],
  putback: [
    (p) => `¡PALMEO SALVAJE DE ${p.toUpperCase()}! Rebote ofensivo en las alturas y dos puntos más.`,
  ],
  and_one: [
    (p) => `¡DOS MÁS UNO DE ${p.toUpperCase()}! Absorbe el contacto, la mete y saca la falta.`,
  ],
  ankle_breaker: [
    (p) => `¡ROMPETOBILLOS DE ${p.toUpperCase()}! ¡Le dejó sentado en el parqué!`,
  ],
  catch_and_shoot: [
    (p) => `¡RECEPCIÓN Y TIRO LETAL DE ${p.toUpperCase()}! Mecánica perfecta sin bajar el balón.`,
  ],
  rhythm_green: [
    (p) => `¡TEMPO PERFECTO DE ${p.toUpperCase()}! Ritmo de superestrella en el lanzamiento.`,
  ],
  block: [
    (p) => `¡TAPÓN DESCOMUNAL DE ${p.toUpperCase()}! ¡En mi zona no entra nadie!`,
  ],
  steal: [
    (p) => `¡ROBO DE CARTERISTA DE ${p.toUpperCase()}! Lee la línea de pase a la perfección.`,
  ],
  assist: [
    (p) => `¡QUÉ VISIÓN DE ${p.toUpperCase()}! Asistencia con ojos en la nuca para canasta fácil.`,
  ],
  takeover: [
    (p) => `🔥 ¡${p.toUpperCase()} ACTIVA EL MODO TAKEOVER! ¡La defensa tiene un problema enorme!`,
  ],
  clutch_winner: [
    (p) => `¡HIELO EN LAS VENAS! ¡${p.toUpperCase()} DECIDE EL PARTIDO EN EL CLUTCH TIME!`,
  ],
  miss: [
    (p) => `Se salió del aro el intento de ${p.toUpperCase()}, toca ajustar en la siguiente.`,
  ],
  custom_play: [
    (p) => `¡Pizarra de entrenador en marcha! El equipo ejecuta el sistema dibujado para ${p.toUpperCase()}.`,
  ],
};

/**
 * Dynamic Spanish Broadcast Commentary Engine with optional browser Web Speech API narration.
 */
export class LiveCommentaryEngine {
  private voiceEnabled = false;
  private counter = 0;

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public isVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  public buildLine(
    kind: CommentaryEventKind,
    playerName: string,
    opponentName: string,
    playerPts: number,
  ): CommentaryLine {
    const pool = TEMPLATES[kind] ?? TEMPLATES.three_make;
    const fn = pool[this.counter++ % pool.length];
    const shortName = playerName.split(' ').slice(-1)[0] || playerName;
    const text = fn(shortName, opponentName, playerPts);
    const accent =
      kind === 'dunk' || kind === 'alley_oop' || kind === 'takeover'
        ? '#ff6a1a'
        : kind === 'miss'
          ? '#94a3b8'
          : kind === 'clutch_winner'
            ? '#fbbf24'
            : '#4ade80';

    if (this.voiceEnabled && kind !== 'miss') {
      this.speak(text.replace(/🔥/g, ''));
    }

    return {
      speaker: '🎙️ COURT HERO TV',
      text,
      accent,
    };
  }

  private speak(text: string): void {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'es-ES';
      utter.rate = 1.14;
      utter.pitch = 1.08;
      utter.volume = 0.82;
      const voices = window.speechSynthesis.getVoices();
      const esVoice = voices.find((v) => v.lang.toLowerCase().startsWith('es'));
      if (esVoice) utter.voice = esVoice;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore unsupported TTS environments
    }
  }

  public dispose(): void {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }
}
