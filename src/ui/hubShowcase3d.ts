import type { CareerState, CourtActor } from '../types/game.ts';
import { getTeamInCareer } from '../data/leagues.ts';
import { createInitialBall } from '../engine/physics.ts';
import { CourtStage3D } from '../engine/scene3d.ts';
import { loadGameSettings } from '../sim/settings.ts';

/**
 * Console-Grade NBA 2K MyCAREER Live 3D Athlete Showcase inside the Career Hub:
 * Renders your actual 3D Rocketbox athlete dribbling on gleaming arena hardwood
 * under dramatic spotlights wearing your live club jersey, dorsal #, signature shoes,
 * arm sleeve, headband & signature shot style!
 */
export function mountHubPlayerShowcase3D(container: HTMLElement, career: CareerState): () => void {
  const { team } = getTeamInCareer(career, career.teamId);
  const settings = loadGameSettings();
  const p = career.player;

  const stage = new CourtStage3D(container, {
    homeColor: team.primaryColor,
    awayColor: team.secondaryColor,
    homeShort: team.shortName,
    arenaStyle: 'nba',
    isDerby: false,
    cameraMode: 'hub_showcase',
    graphicsQuality: settings.graphicsQuality === 'performance' ? 'performance' : 'medium',
  });

  const heroActor: CourtActor = {
    id: 'hero',
    name: p.name,
    number: p.number,
    team: 'offense',
    isHero: true,
    pos: { x: 0, y: 6.2 },
    vel: { x: 0, y: 0 },
    targetPos: { x: 0, y: 6.2 },
    z: 0,
    vz: 0,
    facing: 1,
    hasBall: true,
    pose: 'dribble',
    poseTimer: 0,
    skinTone: p.appearance.skinTone,
    hairColor: p.appearance.hairColor,
    headbandColor: career.visualGear?.headbandColor ?? p.appearance.headbandColor,
    jerseyColor: team.primaryColor,
    accentColor: team.secondaryColor,
    shoePrimary: career.signatureShoe?.primaryColor ?? p.appearance.shoeColor,
    shoeAccent: career.signatureShoe?.accentColor ?? team.secondaryColor,
    sleeveColor: career.visualGear?.sleeveColor ?? null,
    position: p.position,
    shotStyle: career.shotStyle ?? 'classic',
    speed: 4.0,
    cutDelay: 0,
    skillRating: p.ovr,
  };

  const ball = createInitialBall('hero', { x: 0.34, y: 6.32, z: 0.9 });
  const camera = { width: 260, height: 220, panX: 0, panY: 0, zoom: 1, shakeX: 0, shakeY: 0 };

  let alive = true;
  let rafId = 0;
  let lastNow = performance.now();
  let t = 0;

  const tick = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    t += dt;

    // Rhythmic authentic warm-up bounce under the arena spotlight
    ball.pos.x = heroActor.pos.x + 0.33;
    ball.pos.y = heroActor.pos.y + 0.14;
    ball.pos.z = 0.2 + Math.abs(Math.sin(t * 4.4)) * 0.82;

    stage.render(
      {
        time: t,
        actors: [heroActor],
        ball,
        aim: null,
        callout: null,
        crowdExcitement: 0.22,
        onFireStreak: 0,
        homeColor: team.primaryColor,
        awayColor: team.secondaryColor,
        arenaName: team.arenaName,
        homeShort: team.shortName,
        awayShort: 'PRO',
        homeScore: 0,
        awayScore: 0,
        quarter: 1,
        shotClock: 24,
        camera,
        arenaStyle: 'nba',
        isDerby: false,
      },
      { isAiming: false, dt },
    );
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    alive = false;
    cancelAnimationFrame(rafId);
    stage.dispose();
  };
}
