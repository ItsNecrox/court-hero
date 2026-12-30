import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ArenaStyle, Vec2 } from '../types/game.ts';
import { COURT_HALF_WIDTH, COURT_LENGTH, HOOP_POS, RIM_RADIUS, clamp, lerp } from './math.ts';
import { createPlayerRig3D, makeStyleKey, updatePlayerRig3D, type PlayerRig3D } from './playerRig3d.ts';
import { renderCourtScene, type RenderContextState } from './renderer.ts';
import {
  createBackboardTexture,
  createBasketballBumpTexture,
  createBasketballTexture,
  createChampionshipBannerTexture,
  createCourtTextures,
  createJumbotronCanvas,
  createLedRibbonTexture,
  createScorersTableTexture,
  createShotClockCanvas,
  createStanchionPadTexture,
  createWovenNetTexture,
  getArenaBackdropTexture,
  paintJumbotronCanvas,
  updateShotClockCanvas,
} from './textures3d.ts';
import { loadGameSettings, type GraphicsQuality } from '../sim/settings.ts';
import { VerletBasketballNet3D } from './netCloth3d.ts';
import { StadiumAtmosphereFX } from './crowdVivo3d.ts';
import { buildBackcourtFullArena3D } from './fullCourtExt3d.ts';

export type CameraMode3D = 'score_hero' | 'courtside' | 'broadcast' | 'preview' | 'hub_showcase' | 'backboard_replay';
export type JuiceVfxKind = 'green_swish' | 'dunk' | 'crossover' | 'confetti';

export interface Stage3DOptions {
  homeColor: string;
  awayColor: string;
  homeShort: string;
  arenaStyle: ArenaStyle;
  isDerby?: boolean;
  cameraMode?: CameraMode3D;
  graphicsQuality?: GraphicsQuality;
}

interface VfxParticle {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

/**
 * Broadcast-Grade 3D WebGL Basketball Stage powered by Three.js:
 * - Dramatic MSG / NBA 2K Theater Lighting (bright overhead court spotlights + dark architectural bowl contrast)
 * - Real 3D Multi-Tier Stepped Concrete Stadium Bowl + Instanced 3D Seats + Glowing Aisle Steps + Volumetric Beams
 * - Studio Arena IBL (PMREMGenerator + RoomEnvironment) + ACES Filmic Tone Mapping + Half-Res UnrealBloom
 * - 360° Full-Court 28x15m Arena + Golden-Hour Outdoor Streetball 3v3 + Real-Time 3D Verlet Cloth Net
 * - Real Rocketbox 3D Athletes with Position Morphology, Grounding Contact AO & Signature Shot Biomechanics
 * - Multi-Camera Choreography: Wide Score! Hero Pro, Courtside, Broadcast TV, Hub 3D Spotlight & Backboard Replay
 */
export class CourtStage3D {
  private container: HTMLElement;
  private webglCanvas: HTMLCanvasElement | null = null;
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private renderer: THREE.WebGLRenderer | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private raycaster = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private fallbackMode = false;
  private isSoftwareGL = false;
  private cameraSnapped = false;
  private cameraMode: CameraMode3D;
  private arenaStyle: ArenaStyle;
  private isDerby: boolean;
  private graphicsQuality: GraphicsQuality;
  private reducedMotion = false;

  private camPos = new THREE.Vector3(0, 6.6, 16.4);
  private camLook = new THREE.Vector3(0, 1.35, 3.6);
  private introTimer = 0;
  private introDuration = 2.0;
  private wasAimingLastFrame = false;
  private aimLockedPos = new THREE.Vector3(0, 6.6, 16.4);
  private aimLockedLook = new THREE.Vector3(0, 1.35, 3.6);
  private fovKick = 0;
  private lastClockRendered = -999;
  private lastShotClockText = '';
  private lastScoreKey = '';

  private playerRigs = new Map<string, PlayerRig3D>();
  private sidelineRefRig: PlayerRig3D | null = null;
  private ballMesh: THREE.Mesh | null = null;
  private ballShadow: THREE.Mesh | null = null;
  private ballFireHalo: THREE.Mesh | null = null;
  private ballTexStandard: THREE.CanvasTexture | null = null;
  private ballTexMoney: THREE.CanvasTexture | null = null;
  private lastBallMoney = false;

  // Dynamic 3D Ball Flight Trail + Pooled 3D VFX Particle System
  private ballTrailMeshes: THREE.Mesh[] = [];
  private ballTrailHistory: THREE.Vector3[] = [];
  private shotTrailMode: 'normal' | 'green' | 'fire' = 'normal';
  private vfxParticles: VfxParticle[] = [];
  private vfxPoints: THREE.Points | null = null;
  private vfxPosArr: Float32Array | null = null;
  private vfxColArr: Float32Array | null = null;

  // Reactive Arena Celebration LED Rings, Breakaway Rim Pivot, Verlet Cloth Net & Atmosphere FX
  private arenaAccentMats: THREE.MeshBasicMaterial[] = [];
  private arenaBaseAccentHex = 0xe6b325;
  private arenaCelebrationTimer = 0;
  private arenaCelebrationHex = 0x22e58b;
  private disposableTextures: THREE.Texture[] = [];
  private rimPivotGroup: THREE.Group | null = null;
  private verletNet: VerletBasketballNet3D | null = null;
  private atmosphereFX: StadiumAtmosphereFX | null = null;
  private readonly tmpBallLocal = new THREE.Vector3();
  private readonly tmpBallVel = new THREE.Vector3();

  // Auto-FPS Governor (drops heavy post-processing smoothly if device stays below ~28 FPS)
  private fpsAccumDt = 0;
  private fpsFrames = 0;
  private fpsGovernorDone = false;

  private backboardMat: THREE.MeshPhysicalMaterial | null = null;
  private backboardTexNormal: THREE.CanvasTexture | null = null;
  private backboardTexBuzzer: THREE.CanvasTexture | null = null;
  private lastBuzzerState = false;
  private shotClockCtx: CanvasRenderingContext2D | null = null;
  private shotClockTex: THREE.CanvasTexture | null = null;
  private floorReflector: Reflector | null = null;

  private jumbotronCtx: CanvasRenderingContext2D | null = null;
  private jumbotronTex: THREE.CanvasTexture | null = null;
  private ledRibbonTex: THREE.CanvasTexture | null = null;
  private flashPoints: THREE.Points | null = null;
  private flashBaseColors: Float32Array | null = null;
  private flashSeeds: Float32Array | null = null;
  private spotCones: THREE.Mesh[] = [];

  // Score! Hero 3D Curved Aiming Ribbon Arrow + Energy Beads + Target Ring + Pass Rings + Cut Lanes + Defense Timing Ring
  private aimRibbon: THREE.Mesh | null = null;
  private aimRibbonMat: THREE.MeshBasicMaterial | null = null;
  private aimArrowHead: THREE.Mesh | null = null;
  private aimBeads: THREE.Mesh[] = [];
  private aimBeadMat: THREE.MeshBasicMaterial | null = null;
  private targetBeacon: THREE.Mesh | null = null;
  private targetBeaconMat: THREE.MeshBasicMaterial | null = null;
  private passTargetRings: THREE.Mesh[] = [];
  private cutArrowsGroup: THREE.Group | null = null;
  private cutDots: THREE.Mesh[] = [];
  private cutDotGeo: THREE.CircleGeometry | null = null;
  private cutDotMat: THREE.MeshBasicMaterial | null = null;
  private defenseRingOuter: THREE.Mesh | null = null;
  private defenseRingPulse: THREE.Mesh | null = null;

  private courtKey = '';
  private courtMesh: THREE.Mesh | null = null;

  private width = 640;
  private height = 360;
  private disposed = false;

  constructor(container: HTMLElement, options: Stage3DOptions) {
    this.container = container;
    this.cameraMode = options.cameraMode ?? 'score_hero';
    this.arenaStyle = options.arenaStyle;
    this.isDerby = Boolean(options.isDerby);
    this.graphicsQuality = options.graphicsQuality ?? loadGameSettings().graphicsQuality;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    container.innerHTML = '';
    if (!container.style.position || container.style.position === 'static') {
      container.style.position = 'relative';
    }

    const glCanvas = document.createElement('canvas');
    glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;';
    glCanvas.setAttribute('aria-label', 'Pista de baloncesto 3D interactiva');

    const hudCanvas = document.createElement('canvas');
    hudCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d')!;

    try {
      const renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        antialias: this.graphicsQuality !== 'performance',
        powerPreference: 'high-performance',
        alpha: false,
      });

      // Detect software WebGL (SwiftShader / llvmpipe) upfront so CPU renderers stay responsive!
      try {
        const gl = renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const glName = String(
          (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '',
        );
        this.isSoftwareGL = /swiftshader|llvmpipe|software|basic render/i.test(glName);
      } catch {
        this.isSoftwareGL = false;
      }

      const maxDpr = this.isSoftwareGL
        ? 1
        : this.graphicsQuality === 'high'
          ? 2
          : this.graphicsQuality === 'medium'
            ? 1.5
            : 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = this.isSoftwareGL ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.98;

      this.webglCanvas = glCanvas;
      this.renderer = renderer;
      container.appendChild(glCanvas);
      container.appendChild(hudCanvas);

      this.initScene(options);
    } catch {
      this.fallbackMode = true;
      hudCanvas.style.pointerEvents = 'auto';
      hudCanvas.style.touchAction = 'none';
      container.appendChild(hudCanvas);
    }
  }

  public getInputCanvas(): HTMLCanvasElement {
    return this.webglCanvas ?? this.hudCanvas;
  }

  public isWebGLActive(): boolean {
    return !this.fallbackMode;
  }

  public setCameraMode(mode: CameraMode3D): void {
    this.cameraMode = mode;
  }

  public getCameraMode(): CameraMode3D {
    return this.cameraMode;
  }

  public triggerIntroFlyIn(durationSec = 2.0): void {
    if (this.reducedMotion) return;
    this.introDuration = Math.max(0.5, durationSec);
    this.introTimer = this.introDuration;
    this.camPos.set(6.4, 11.2, 17.5);
    this.camLook.set(0, 1.8, 3.4);
  }

  public skipIntro(): void {
    this.introTimer = 0;
  }

  public setShotTrailAccent(mode: 'normal' | 'green' | 'fire'): void {
    this.shotTrailMode = mode;
  }

  public triggerJuice(kind: JuiceVfxKind, worldPos?: { x: number; y: number; z: number }): void {
    if (this.fallbackMode || !this.vfxParticles.length) return;
    if (kind === 'dunk') {
      if (!this.reducedMotion) this.fovKick = Math.max(this.fovKick, 4.4);
      this.arenaCelebrationTimer = 1.85;
      this.arenaCelebrationHex = 0xff6a1a;
      this.atmosphereFX?.burstFlashes(24);
    } else if (kind === 'green_swish') {
      if (!this.reducedMotion) this.fovKick = Math.max(this.fovKick, 2.2);
      this.arenaCelebrationTimer = 1.45;
      this.arenaCelebrationHex = 0x22e58b;
      this.atmosphereFX?.burstFlashes(14);
    } else if (kind === 'confetti') {
      this.arenaCelebrationTimer = 2.4;
      this.arenaCelebrationHex = 0xf5b700;
      this.atmosphereFX?.burstFlashes(30);
    }

    const originX = worldPos?.x ?? HOOP_POS.x;
    const originY = worldPos ? Math.max(0.15, worldPos.z) : HOOP_POS.z;
    const originZ = worldPos?.y ?? HOOP_POS.y;

    const count = kind === 'confetti' ? 75 : kind === 'dunk' ? 48 : kind === 'green_swish' ? 38 : 22;
    let spawned = 0;

    for (let i = 0; i < this.vfxParticles.length && spawned < count; i++) {
      const p = this.vfxParticles[i];
      if (p.alive) continue;
      p.alive = true;
      p.age = 0;
      spawned++;

      if (kind === 'confetti') {
        p.x = (Math.random() - 0.5) * 14;
        p.y = 7.5 + Math.random() * 2.8;
        p.z = 1.0 + Math.random() * 9.5;
        p.vx = (Math.random() - 0.5) * 1.4;
        p.vy = -1.2 - Math.random() * 1.2;
        p.vz = (Math.random() - 0.5) * 1.4;
        p.life = 2.6 + Math.random() * 1.4;
        p.gravity = 0.65;
        const palette = [
          [1.0, 0.82, 0.18],
          [0.18, 0.88, 0.48],
          [1.0, 0.42, 0.12],
          [0.24, 0.65, 1.0],
          [1.0, 1.0, 1.0],
        ][spawned % 5];
        [p.r, p.g, p.b] = palette;
      } else if (kind === 'crossover') {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.2 + Math.random() * 2.1;
        p.x = originX + (Math.random() - 0.5) * 0.25;
        p.y = 0.12 + Math.random() * 0.15;
        p.z = originZ + (Math.random() - 0.5) * 0.25;
        p.vx = Math.cos(ang) * spd;
        p.vy = 0.9 + Math.random() * 1.4;
        p.vz = Math.sin(ang) * spd;
        p.life = 0.45 + Math.random() * 0.25;
        p.gravity = 4.2;
        p.r = 0.96;
        p.g = 0.92;
        p.b = 0.78;
      } else if (kind === 'green_swish') {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.6 + Math.random() * 3.0;
        p.x = originX + (Math.random() - 0.5) * 0.3;
        p.y = originY;
        p.z = originZ + (Math.random() - 0.5) * 0.3;
        p.vx = Math.cos(ang) * spd;
        p.vy = 1.4 + Math.random() * 2.4;
        p.vz = Math.sin(ang) * spd;
        p.life = 0.68 + Math.random() * 0.32;
        p.gravity = 6.2;
        const isGold = spawned % 3 === 0;
        p.r = isGold ? 1.0 : 0.16;
        p.g = isGold ? 0.84 : 0.95;
        p.b = isGold ? 0.25 : 0.48;
      } else {
        // Dunk fiery shockwave sparks
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.4 + Math.random() * 4.2;
        p.x = originX;
        p.y = originY;
        p.z = originZ;
        p.vx = Math.cos(ang) * spd;
        p.vy = 1.8 + Math.random() * 3.2;
        p.vz = Math.sin(ang) * spd;
        p.life = 0.72 + Math.random() * 0.38;
        p.gravity = 7.4;
        p.r = 1.0;
        p.g = spawned % 2 === 0 ? 0.48 : 0.86;
        p.b = spawned % 2 === 0 ? 0.12 : 0.35;
      }
    }
  }

  private initScene(options: Stage3DOptions): void {
    const scene = new THREE.Scene();
    const isGym = options.arenaStyle === 'neighborhood';
    const isNba = options.arenaStyle === 'nba';
    const isShowcase = options.cameraMode === 'hub_showcase' || options.cameraMode === 'preview';
    const isSoftwareGL = this.isSoftwareGL;

    // Deep dramatic MSG / Crypto.com Arena theater atmosphere so the lit court pops cinematically!
    const bgHex = isGym ? 0x0d1017 : isNba ? 0x04060b : 0x060912;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, isGym ? 0.014 : 0.0155);
    this.scene = scene;

    // Wide cinematic broadcast lens (46° FOV frames full 5v5 players, floor reflections & hoop cleanly!)
    const camera = new THREE.PerspectiveCamera(isShowcase ? 34 : 46, 16 / 9, 0.25, 115);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    this.camera = camera;

    // 1. Studio Arena IBL Environment Map for realistic clearcoat parquet, leather & skin highlights!
    if (this.renderer && !isShowcase) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = this.envRenderTarget.texture;
        scene.environmentIntensity = 0.38;
        roomEnv.dispose();
        pmrem.dispose();
      } catch {
        // Safe fallback without IBL
      }
    }

    // 2. High-Contrast NBA 2K Broadcast Theater Lighting (Darkened Bowl + Sculpted Overhead Court Beams!)
    const hemi = new THREE.HemisphereLight(
      isGym ? 0xfff0d6 : 0xd6e6ff,
      isGym ? 0x221a12 : 0x14100d,
      isShowcase ? 0.62 : isGym ? 0.44 : 0.38,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(
      0xfff6ea,
      isShowcase ? 2.15 : (isNba ? 1.78 : 1.62) + (isSoftwareGL ? 0.38 : 0),
    );
    keyLight.position.set(5.5, 17.5, 10.5);
    keyLight.castShadow = true;
    const shadowRes = isSoftwareGL || isShowcase ? 512 : this.graphicsQuality === 'high' ? 2048 : 1024;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.022;
    scene.add(keyLight);

    // Focused overhead arena theater spotlights sculpting specular sheen across the lacquered maple (hardware GPUs)
    if (!isSoftwareGL && !isShowcase) {
      const courtSpot1 = new THREE.SpotLight(0xfff4e0, isNba ? 24 : 18, 34, Math.PI / 3.4, 0.65, 1.4);
      courtSpot1.position.set(-4.2, 13.0, 5.2);
      courtSpot1.target.position.set(0, 0, 4.5);
      scene.add(courtSpot1);
      scene.add(courtSpot1.target);

      const courtSpot2 = new THREE.SpotLight(0xeef5ff, isNba ? 20 : 15, 34, Math.PI / 3.4, 0.65, 1.4);
      courtSpot2.position.set(4.5, 13.0, 6.8);
      courtSpot2.target.position.set(0, 0, 5.2);
      scene.add(courtSpot2);
      scene.add(courtSpot2.target);
    }

    // Crisp rim back-light + warm opposite fill light for broadcast 3D player pop
    const rimBackLight = new THREE.DirectionalLight(0xbad6ff, isShowcase ? 1.05 : 0.72);
    rimBackLight.position.set(-4, 8.8, -9.5);
    scene.add(rimBackLight);

    const fillLight = new THREE.DirectionalLight(0xffe8cc, isShowcase ? 0.65 : 0.42);
    fillLight.position.set(-7.5, 9.5, 11.5);
    scene.add(fillLight);

    // 3. 2048x2048 Photographic Maple Hardwood Floor with Balanced Polyurethane Clearcoat!
    const { map, roughnessMap, bumpMap } = createCourtTextures({
      homeColor: options.homeColor,
      awayColor: options.awayColor,
      homeShort: options.homeShort,
      arenaStyle: options.arenaStyle,
    });
    this.courtKey = `${options.homeColor}|${options.awayColor}|${options.homeShort}|${options.arenaStyle}`;

    // Real-time planar glossy floor reflection mirror layered beneath the waxed maple clearcoat (hardware GPUs!)
    if (this.graphicsQuality !== 'performance' && !isSoftwareGL && !isShowcase) {
      const refRes = this.graphicsQuality === 'high' ? 512 : 256;
      const reflectorGeo = new THREE.PlaneGeometry(19, 18);
      const reflector = new Reflector(reflectorGeo, {
        clipBias: 0.003,
        textureWidth: refRes,
        textureHeight: refRes,
        color: isGym ? 0x6f737c : 0x848b99,
        multisample: 0,
      });
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(0, -0.004, 7.5);
      scene.add(reflector);
      this.floorReflector = reflector;
    }

    // Selective Broadcast Post-Processing (Half-Res UnrealBloomPass for LEDs, spotlights, shot clock & VFX on hardware GPUs!)
    if (this.renderer && this.graphicsQuality === 'high' && !isSoftwareGL && !isShowcase) {
      try {
        // Cap DPR to 1.5 when post-processing is active so 4K/Retina laptops stay locked at 60 FPS
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        const rt = new THREE.WebGLRenderTarget(640, 360, {
          type: THREE.HalfFloatType,
          samples: 2,
        });
        const composer = new EffectComposer(this.renderer, rt);
        composer.addPass(new RenderPass(scene, camera));
        const bloom = new UnrealBloomPass(new THREE.Vector2(320, 180), 0.26, 0.42, 0.90);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        this.composer = composer;
        this.bloomPass = bloom;
      } catch {
        this.composer = null;
        this.bloomPass = null;
      }
    }

    const useReflectorBlend = Boolean(this.floorReflector);
    const courtGeo = new THREE.PlaneGeometry(19, 18);
    const courtMat = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap,
      bumpMap,
      bumpScale: 0.005,
      roughness: isGym ? 0.42 : 0.32,
      metalness: 0.03,
      clearcoat: isGym ? 0.65 : 0.94,
      clearcoatRoughness: isGym ? 0.22 : 0.12,
      envMapIntensity: isGym ? 0.45 : 0.72,
      transparent: useReflectorBlend,
      opacity: useReflectorBlend ? (isGym ? 0.88 : 0.82) : 1.0,
    });
    const courtMesh = new THREE.Mesh(courtGeo, courtMat);
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.position.set(0, 0.001, 7.5);
    courtMesh.receiveShadow = true;
    scene.add(courtMesh);
    this.courtMesh = courtMesh;

    // Deep arena concrete floor surrounding the court
    const outerFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(82, 82),
      new THREE.MeshStandardMaterial({ color: options.arenaStyle === 'streetball' ? 0x1e293b : 0x0b0e14, roughness: 0.92 }),
    );
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.set(0, -0.02, 10);
    scene.add(outerFloor);

    // 4. Pro Hydraulic NBA/FIBA Basketball Hoop, Stitched Vinyl Stanchion, Glass Backboard & Live 3D LED Shot Clock
    this.buildHoopRig(scene, options.homeColor, options.homeShort);

    // 4b. Full-Court 28m Extension (opposite hoop, backcourt hardwood, center circle) for 360° Broadcast/Replay views!
    if (!isShowcase) {
      buildBackcourtFullArena3D(scene, {
        homeColor: options.homeColor,
        awayColor: options.awayColor,
        homeShort: options.homeShort,
        isGym,
        isStreetball: options.arenaStyle === 'streetball',
      });
    }

    // 5. Photorealistic Stadium Bowl (skipped on outdoor Streetball & compact Hub/Creation spotlight!) + Live Atmosphere FX
    if (options.arenaStyle !== 'streetball' && !isShowcase) {
      this.buildArenaArchitecture(scene, options);
    } else if (isShowcase) {
      // Sleek studio spotlight pedestal ring behind the hero in Hub/Creation Showcase
      const glowRing = new THREE.Mesh(
        new THREE.RingGeometry(0.68, 0.84, 36),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(options.homeColor),
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
        }),
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.set(0, 0.015, 6.2);
      scene.add(glowRing);
    }
    if (!isShowcase) {
      this.atmosphereFX = new StadiumAtmosphereFX(scene, {
        homeColor: options.homeColor,
        awayColor: options.awayColor,
        isDerby: Boolean(options.isDerby),
        isStreetball: options.arenaStyle === 'streetball',
        isGym,
      });
    }

    // 5b. Real Rocketbox Human Sideline Official (uses authentic 7,399-vert human rig, NEVER primitive boxes!)
    if (options.arenaStyle !== 'streetball' && !isShowcase) {
      const refRig = createPlayerRig3D({
        id: '__referee__',
        name: 'Árbitro',
        number: 0,
        team: 'defense',
        isHero: false,
        pos: { x: -8.25, y: 4.9 },
        vel: { x: 0, y: 0 },
        targetPos: { x: -8.25, y: 4.9 },
        z: 0,
        vz: 0,
        facing: 1,
        hasBall: false,
        pose: 'idle',
        poseTimer: 0,
        skinTone: '#d9a47c',
        hairColor: '#25211e',
        headbandColor: null,
        jerseyColor: '#94a3b8',
        accentColor: '#111827',
        shoePrimary: '#111827',
        shoeAccent: '#e2e8f0',
        speed: 2.0,
        cutDelay: 0,
        skillRating: 80,
      });
      scene.add(refRig.root);
      this.sidelineRefRig = refRig;
    }

    // 6. Spinning 3D Pebbled Leather PBR Basketball + Contact Shadow + On-Fire Glow
    this.ballTexStandard = createBasketballTexture(false);
    this.ballTexMoney = createBasketballTexture(true);
    const ballBumpTex = createBasketballBumpTexture();
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: this.ballTexStandard,
      bumpMap: ballBumpTex,
      bumpScale: 0.011,
      roughness: 0.48,
      metalness: 0.03,
      clearcoat: 0.14,
      clearcoatRoughness: 0.42,
      envMapIntensity: 0.65,
    });
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 32, 24), ballMat);
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    this.ballMesh = ballMesh;

    const ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = 0.018;
    scene.add(ballShadow);
    this.ballShadow = ballShadow;

    const fireHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0xff6a1a,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    fireHalo.visible = false;
    scene.add(fireHalo);
    this.ballFireHalo = fireHalo;

    // 14-orb Dynamic 3D Ball Flight Trail (tints emerald green on Green Release & fire gold on On-Fire streaks)
    const trailGeo = new THREE.SphereGeometry(0.088, 10, 8);
    this.ballTrailMeshes = [];
    this.ballTrailHistory = [];
    for (let i = 0; i < 14; i++) {
      const tMat = new THREE.MeshBasicMaterial({
        color: 0xff8a33,
        transparent: true,
        opacity: (1 - i / 14) * 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const orb = new THREE.Mesh(trailGeo, tMat);
      orb.visible = false;
      scene.add(orb);
      this.ballTrailMeshes.push(orb);
    }

    // Pooled 220-particle 3D VFX burst system (Green Swish sparks, Dunk embers, Crossover dust, Victory confetti)
    const maxVfx = 220;
    this.vfxParticles = [];
    this.vfxPosArr = new Float32Array(maxVfx * 3);
    this.vfxColArr = new Float32Array(maxVfx * 3);
    for (let i = 0; i < maxVfx; i++) {
      this.vfxParticles.push({
        alive: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        gravity: 6,
        r: 1,
        g: 1,
        b: 1,
      });
      this.vfxPosArr[i * 3 + 1] = -50;
    }
    const vfxGeo = new THREE.BufferGeometry();
    vfxGeo.setAttribute('position', new THREE.BufferAttribute(this.vfxPosArr, 3));
    vfxGeo.setAttribute('color', new THREE.BufferAttribute(this.vfxColArr, 3));
    const vfxMat = new THREE.PointsMaterial({
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.vfxPoints = new THREE.Points(vfxGeo, vfxMat);
    this.vfxPoints.frustumCulled = false;
    scene.add(this.vfxPoints);

    // 7. Score! Hero Signature 3D Curved Glowing Ribbon Arrow + Energy Beads + Target Ring
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x22e58b,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.aimRibbonMat = ribbonMat;

    const arrowCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.17, 0.42, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }),
    );
    arrowCone.visible = false;
    scene.add(arrowCone);
    this.aimArrowHead = arrowCone;

    const beadGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
    });
    this.aimBeadMat = beadMat;
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(beadGeo, beadMat);
      m.visible = false;
      scene.add(m);
      this.aimBeads.push(m);
    }

    const beaconGeo = new THREE.RingGeometry(0.26, 0.36, 36);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x27c96d,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.rotation.x = -Math.PI / 2;
    beacon.visible = false;
    scene.add(beacon);
    this.targetBeacon = beacon;
    this.targetBeaconMat = beaconMat;

    // Reusable glowing teammate pass-receiver floor rings shown while aiming!
    const passRingGeo = new THREE.RingGeometry(0.46, 0.58, 32);
    for (let i = 0; i < 5; i++) {
      const pMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(passRingGeo, pMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      scene.add(ring);
      this.passTargetRings.push(ring);
    }

    // 8. Defense Timing Ring & Floor Cut Indicators
    const defOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.78, 36),
      new THREE.MeshBasicMaterial({
        color: 0x27c96d,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    defOuter.rotation.x = -Math.PI / 2;
    defOuter.visible = false;
    scene.add(defOuter);
    this.defenseRingOuter = defOuter;

    const defPulse = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.56, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    defPulse.rotation.x = -Math.PI / 2;
    defPulse.visible = false;
    scene.add(defPulse);
    this.defenseRingPulse = defPulse;

    const cutGroup = new THREE.Group();
    scene.add(cutGroup);
    this.cutArrowsGroup = cutGroup;
  }

  private buildHoopRig(scene: THREE.Scene, homeColor: string, homeShort: string): void {
    const hoopGroup = new THREE.Group();

    const vinylPadMat = new THREE.MeshStandardMaterial({
      color: 0x11151e,
      roughness: 0.48,
      metalness: 0.08,
    });
    const stanchionPadTex = createStanchionPadTexture(homeColor, homeShort);
    const teamPadMat = new THREE.MeshPhysicalMaterial({
      map: stanchionPadTex,
      roughness: 0.46,
      metalness: 0.04,
      clearcoat: 0.25,
      clearcoatRoughness: 0.45,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x222833,
      roughness: 0.28,
      metalness: 0.82,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd4dde8,
      roughness: 0.16,
      metalness: 0.94,
    });

    // Heavy hydraulic base unit behind baseline with angled vinyl shroud & heavy rubber wheels
    const baseUnit = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.92, 1.72), vinylPadMat);
    baseUnit.position.set(0, 0.46, -1.16);
    baseUnit.castShadow = true;
    baseUnit.receiveShadow = true;
    hoopGroup.add(baseUnit);

    const baseTopCap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.16, 1.56), steelMat);
    baseTopCap.position.set(0, 0.96, -1.18);
    hoopGroup.add(baseTopCap);

    // Padded front team-color stanchion column + rounded side vinyl bolsters
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.68, 2.22, 0.42), teamPadMat);
    frontBumper.position.set(0, 1.11, -0.36);
    frontBumper.castShadow = true;
    frontBumper.receiveShadow = true;
    hoopGroup.add(frontBumper);

    for (const sx of [-0.34, 0.34]) {
      const bolster = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 2.22, 12), teamPadMat);
      bolster.position.set(sx, 1.11, -0.36);
      bolster.castShadow = true;
      hoopGroup.add(bolster);
    }

    // Vertical hydraulic mast + dual gleaming chrome piston cylinders + angled gooseneck boom arm
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.25, 0.34), steelMat);
    mast.position.set(0, 1.7, -0.62);
    mast.castShadow = true;
    hoopGroup.add(mast);

    for (const px of [-0.22, 0.22]) {
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.55, 10), chromeMat);
      piston.position.set(px, 1.52, -0.94);
      piston.rotation.x = -0.32;
      hoopGroup.add(piston);
    }

    const boomArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 1.88), steelMat);
    boomArm.position.set(0, 3.38, 0.22);
    boomArm.rotation.x = 0.08;
    boomArm.castShadow = true;
    hoopGroup.add(boomArm);

    // Padded vinyl sleeve wrapped around the boom arm
    const boomPad = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 1.12), vinylPadMat);
    boomPad.position.set(0, 3.41, -0.02);
    boomPad.rotation.x = 0.08;
    hoopGroup.add(boomPad);

    const braceStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.65, 10), chromeMat);
    braceStrut.position.set(0, 2.75, 0.16);
    braceStrut.rotation.x = 0.85;
    hoopGroup.add(braceStrut);

    // Tempered Glass Backboard + Hollow Brushed Aluminum Frame + Bottom Safety Foam Padding
    this.backboardTexNormal = createBackboardTexture(false);
    this.backboardTexBuzzer = createBackboardTexture(true);

    const aluMat = new THREE.MeshStandardMaterial({ color: 0xc2cbd8, roughness: 0.26, metalness: 0.86 });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.045, 0.055), aluMat);
    topBar.position.set(0, 3.9, 1.15);
    hoopGroup.add(topBar);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.12, 0.055), aluMat);
    leftBar.position.set(-0.92, 3.36, 1.15);
    hoopGroup.add(leftBar);
    const rightBar = leftBar.clone();
    rightBar.position.x = 0.92;
    hoopGroup.add(rightBar);

    const bottomPad = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.09), vinylPadMat);
    bottomPad.position.set(0, 2.8, 1.16);
    hoopGroup.add(bottomPad);

    const bbMat = new THREE.MeshPhysicalMaterial({
      map: this.backboardTexNormal,
      transparent: true,
      opacity: 0.92,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      side: THREE.DoubleSide,
    });
    this.backboardMat = bbMat;
    const backboardGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.82, 1.06), bbMat);
    backboardGlass.position.set(0, 3.36, 1.16);
    hoopGroup.add(backboardGlass);

    // Live 3D Digital LED Shot-Clock Housing mounted on top of backboard (24 -> live countdown!)
    const scMount = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.28, 10), steelMat);
    scMount.position.set(0, 4.03, 1.15);
    hoopGroup.add(scMount);

    const scBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.24), vinylPadMat);
    scBox.position.set(0, 4.30, 1.15);
    hoopGroup.add(scBox);

    const sc = createShotClockCanvas();
    this.shotClockCtx = sc.ctx;
    this.shotClockTex = sc.texture;
    const scLed = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.34),
      new THREE.MeshBasicMaterial({ map: sc.texture }),
    );
    scLed.position.set(0, 4.30, 1.275);
    hoopGroup.add(scLed);

    // Breakaway Orange Steel Rim + Mounting Plate + Gusset Brackets (mounted on spring-hinge rimPivotGroup!)
    const rimPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.12, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xd94816, roughness: 0.32, metalness: 0.65 }),
    );
    rimPlate.position.set(0, HOOP_POS.z - 0.03, 1.26);
    hoopGroup.add(rimPlate);

    const rimPivot = new THREE.Group();
    rimPivot.position.set(HOOP_POS.x, HOOP_POS.z, 1.26);
    this.rimPivotGroup = rimPivot;

    const rimOffsetZ = HOOP_POS.y - 1.26;
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xec5014,
      roughness: 0.24,
      metalness: 0.68,
    });
    const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(RIM_RADIUS, 0.022, 14, 36), rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.set(0, 0, rimOffsetZ);
    rimMesh.castShadow = true;
    rimPivot.add(rimMesh);

    // Real-Time 3D Verlet Cloth Basketball Net (84 interconnected nylon cord nodes colliding with the 3D ball!)
    const netTex = createWovenNetTexture();
    this.disposableTextures.push(netTex);
    const verletNet = new VerletBasketballNet3D(netTex);
    rimPivot.add(verletNet.mesh);
    this.verletNet = verletNet;

    hoopGroup.add(rimPivot);
    scene.add(hoopGroup);
  }

  private buildArenaArchitecture(scene: THREE.Scene, options: Stage3DOptions): void {
    const style = options.arenaStyle;
    const isGym = style === 'neighborhood';
    const isNba = style === 'nba';

    // 1. Animated Glowing Courtside LED Ribbon Boards (Baseline + Sidelines!)
    this.ledRibbonTex = createLedRibbonTexture(
      options.homeColor,
      options.awayColor,
      options.homeShort,
      isNba ? 'WORLD PRO ARENA' : isGym ? 'PABELLÓN MUNICIPAL' : 'EUROLEAGUE ARENA',
    );
    const ledFaceMat = new THREE.MeshBasicMaterial({ map: this.ledRibbonTex });
    const ledChassisMat = new THREE.MeshStandardMaterial({ color: 0x0b0e15, roughness: 0.5, metalness: 0.5 });

    // Baseline LED Board
    const baseChassis = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.82, 0.28), ledChassisMat);
    baseChassis.position.set(0, 0.41, -1.95);
    scene.add(baseChassis);
    const baseLed = new THREE.Mesh(new THREE.PlaneGeometry(20.1, 0.72), ledFaceMat);
    baseLed.position.set(0, 0.42, -1.8);
    scene.add(baseLed);

    // Left & Right Sideline LED Boards
    const sideChassisL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.78, 19), ledChassisMat);
    sideChassisL.position.set(-9.95, 0.39, 7.5);
    scene.add(sideChassisL);
    const sideLedL = new THREE.Mesh(new THREE.PlaneGeometry(18.6, 0.68), ledFaceMat);
    sideLedL.rotation.y = Math.PI / 2;
    sideLedL.position.set(-9.8, 0.4, 7.5);
    scene.add(sideLedL);

    const sideChassisR = sideChassisL.clone();
    sideChassisR.position.x = 9.95;
    scene.add(sideChassisR);
    const sideLedR = new THREE.Mesh(new THREE.PlaneGeometry(18.6, 0.68), ledFaceMat);
    sideLedR.rotation.y = -Math.PI / 2;
    sideLedR.position.set(9.8, 0.4, 7.5);
    scene.add(sideLedR);

    // 2. Courtside Realism Props: Broadcast TV Camera Tripods + Contoured Padded Team Benches + Coolers!
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.38, metalness: 0.72 });
    const chromeMetal = new THREE.MeshStandardMaterial({ color: 0xbac4d4, roughness: 0.24, metalness: 0.88 });
    const lensGlass = new THREE.MeshPhysicalMaterial({
      color: 0x15355a,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
    });
    const tallyRed = new THREE.MeshBasicMaterial({ color: 0xff2c22 });
    const seatLeather = new THREE.MeshStandardMaterial({ color: 0x1b202b, roughness: 0.56 });
    const towelWhite = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.92 });
    const coolerOrange = new THREE.MeshStandardMaterial({ color: 0xe65b1c, roughness: 0.36 });
    const homeBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(options.homeColor), roughness: 0.52 });
    const awayBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(options.awayColor), roughness: 0.52 });

    // Baseline TV Broadcast Cameras on 3-leg aluminum tripods (left & right of stanchion)
    for (const px of [-4.2, -2.5, 2.5, 4.2]) {
      const camGroup = new THREE.Group();
      camGroup.position.set(px, 0, -1.18);
      // Aim camera gently toward the paint/free-throw area
      camGroup.rotation.y = Math.atan2(-px * 0.45, 5.5);

      // 3-leg telescoping aluminum tripod
      for (let leg = 0; leg < 3; leg++) {
        const a = (leg / 3) * Math.PI * 2 + 0.5;
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.96, 6), chromeMetal);
        strut.position.set(Math.cos(a) * 0.16, 0.44, Math.sin(a) * 0.16);
        strut.rotation.z = Math.cos(a) * 0.32;
        strut.rotation.x = -Math.sin(a) * 0.32;
        camGroup.add(strut);
      }

      // Fluid tripod head + broadcast camera body + matte box hood + reflective glass lens + ON-AIR tally LED
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.08, 10), darkMetal);
      head.position.set(0, 0.90, 0);
      camGroup.add(head);

      const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.17, 0.34), darkMetal);
      camBody.position.set(0, 1.02, -0.02);
      camBody.castShadow = true;
      camGroup.add(camBody);

      const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.18, 12), darkMetal);
      lensBarrel.rotation.x = Math.PI / 2;
      lensBarrel.position.set(0, 1.02, 0.22);
      camGroup.add(lensBarrel);

      const lensFront = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), lensGlass);
      lensFront.position.set(0, 1.02, 0.312);
      camGroup.add(lensFront);

      const tallyLed = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), tallyRed);
      tallyLed.position.set(0, 1.12, 0.12);
      camGroup.add(tallyLed);

      // Low cushioned operator folding stool right behind tripod
      const stoolSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.05, 12), seatLeather);
      stoolSeat.position.set(0, 0.42, -0.34);
      camGroup.add(stoolSeat);
      const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.42, 8), darkMetal);
      stoolLeg.position.set(0, 0.21, -0.34);
      camGroup.add(stoolLeg);

      scene.add(camGroup);
    }

    // Left & Right Sideline Contoured Team Benches + Folded White Towels + Hydration Coolers!
    const buildArenaChair = (mat: THREE.Material, side: -1 | 1, z: number, withTowel: boolean) => {
      const chair = new THREE.Group();
      chair.position.set(side * 9.08, 0, z);
      chair.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;

      // Tubular metal frame legs
      for (const lx of [-0.21, 0.21]) {
        for (const lz of [-0.18, 0.18]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.44, 6), chromeMetal);
          leg.position.set(lx, 0.22, lz);
          chair.add(leg);
        }
      }
      // Padded leather seat cushion
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.075, 0.44), seatLeather);
      seat.position.set(0, 0.45, 0.02);
      seat.castShadow = true;
      chair.add(seat);

      // Angled ergonomic team-color backrest
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.07), mat);
      back.position.set(0, 0.72, -0.19);
      back.rotation.x = -0.14;
      back.castShadow = true;
      chair.add(back);

      if (withTowel) {
        const towel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.24), towelWhite);
        towel.position.set(0.02, 0.505, 0.04);
        towel.rotation.y = 0.18;
        chair.add(towel);
      }

      scene.add(chair);
    };

    for (let i = 0; i < 6; i++) {
      const z = 2.6 + i * 0.92;
      buildArenaChair(homeBenchMat, -1, z, i % 2 === 0);
      buildArenaChair(awayBenchMat, 1, z, i % 2 === 1);
    }

    // Courtside Hydration Cooler Jugs beside each team bench
    for (const side of [-1, 1] as const) {
      const coolerGroup = new THREE.Group();
      coolerGroup.position.set(side * 9.05, 0, 1.55);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.46, 0.48), darkMetal);
      stand.position.y = 0.23;
      coolerGroup.add(stand);
      const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.17, 0.44, 14), coolerOrange);
      jug.position.y = 0.68;
      jug.castShadow = true;
      coolerGroup.add(jug);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.06, 14), towelWhite);
      lid.position.y = 0.92;
      coolerGroup.add(lid);
      scene.add(coolerGroup);
    }

    // 2b. Official 3D Courtside Scorer's Table & Press Desk (with glowing LED front + stat laptops!)
    const scorerTex = createScorersTableTexture(
      options.homeColor,
      options.homeShort,
      isNba ? 'WORLD PRO ARENA' : isGym ? 'PABELLÓN MUNICIPAL' : 'EUROLEAGUE ARENA',
    );
    this.disposableTextures.push(scorerTex);
    const scorerGroup = new THREE.Group();
    scorerGroup.position.set(8.65, 0, 10.6);
    scorerGroup.rotation.y = -Math.PI / 2;
    const deskBase = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.86, 0.72), darkMetal);
    deskBase.position.y = 0.43;
    deskBase.castShadow = true;
    scorerGroup.add(deskBase);
    const deskFront = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 0.76), new THREE.MeshBasicMaterial({ map: scorerTex }));
    deskFront.position.set(0, 0.44, 0.365);
    scorerGroup.add(deskFront);
    const laptopGlow = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (const lx of [-1.25, 0, 1.25]) {
      const lapBase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.24), darkMetal);
      lapBase.position.set(lx, 0.875, 0.05);
      scorerGroup.add(lapBase);
      const lapScreen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.02), darkMetal);
      lapScreen.position.set(lx, 0.98, -0.06);
      lapScreen.rotation.x = -0.22;
      scorerGroup.add(lapScreen);
      const lapDisplay = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.18), laptopGlow);
      lapDisplay.position.set(lx, 0.98, -0.048);
      lapDisplay.rotation.x = -0.22;
      scorerGroup.add(lapDisplay);
    }
    scene.add(scorerGroup);

    // 3. PHOTOREALISTIC COURTSIDE GLASS RAILINGS, VIP STADIUM ARCHITECTURE & CONTINUOUS 360° BOWL!
    const baseAccentHex = isNba ? 0xe6b325 : isGym ? 0xff9a3c : new THREE.Color(options.homeColor).getHex();
    this.arenaBaseAccentHex = baseAccentHex;
    const makeAccentMat = (side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshBasicMaterial({ color: baseAccentHex, side });
      this.arenaAccentMats.push(m);
      return m;
    };

    // Tempered-glass courtside safety barrier + brushed steel posts along the baseline & sidelines
    const glassRailMat = new THREE.MeshPhysicalMaterial({
      color: 0xcfe4ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
    });
    const accentTrimMat = makeAccentMat(THREE.FrontSide);

    // Baseline architectural concrete wall ledge + tempered glass barrier + top brushed aluminum rail
    const baseLedge = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.14, 0.34), darkMetal);
    baseLedge.position.set(0, 0.85, -1.96);
    scene.add(baseLedge);
    const baseGlass = new THREE.Mesh(new THREE.PlaneGeometry(20.2, 0.62), glassRailMat);
    baseGlass.position.set(0, 1.22, -1.96);
    scene.add(baseGlass);
    const baseHandrail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 20.4, 8), chromeMetal);
    baseHandrail.rotation.z = Math.PI / 2;
    baseHandrail.position.set(0, 1.54, -1.96);
    scene.add(baseHandrail);
    for (let px = -9.6; px <= 9.6; px += 2.4) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.68, 8), chromeMetal);
      post.position.set(px, 1.20, -1.96);
      scene.add(post);
    }

    // Glowing LED Courtside Aisle Accent Strips at the lower concourse entrances
    for (const ax of [-5.2, 5.2]) {
      const aisleGlow = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.12), accentTrimMat);
      aisleGlow.position.set(ax, 0.88, -1.80);
      scene.add(aisleGlow);
    }

    // 3b. TRUE 3D ARCHITECTURAL STADIUM BOWL (Real Stepped Concrete Tiers + Instanced 3D Arena Seats + LED Aisles!)
    // Replaces flat daytime wallpaper with authentic MSG / NBA 2K dark-theater 3D stadium geometry & depth parallax!
    const tierConcreteMat = new THREE.MeshStandardMaterial({
      color: isGym ? 0x1b1e26 : 0x111520,
      roughness: 0.9,
      metalness: 0.08,
    });
    const aisleStepMat = new THREE.MeshBasicMaterial({ color: 0xffd27d, transparent: true, opacity: 0.65 });
    const homeSeatColor = new THREE.Color(options.homeColor).lerp(new THREE.Color(0x0d121d), 0.52);
    const darkSeatColor = new THREE.Color(0x161c2a);
    const accentSeatColor = new THREE.Color(options.awayColor).lerp(new THREE.Color(0x0f1420), 0.58);

    const seatGeo = new THREE.BoxGeometry(0.46, 0.36, 0.42);
    const seatMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.06 });
    const seatTransforms: Array<{ x: number; y: number; z: number; ry: number; col: THREE.Color }> = [];

    // North baseline lower bowl (9 rising concrete tiers behind the hoop)
    const numTiers = 9;
    for (let t = 0; t < numTiers; t++) {
      const ty = 0.95 + t * 0.56;
      const tz = -2.45 - t * 0.88;
      const tierWidth = 23.0 + t * 1.15;
      const riser = new THREE.Mesh(new THREE.BoxGeometry(tierWidth, 0.58, 0.92), tierConcreteMat);
      riser.position.set(0, ty, tz);
      riser.receiveShadow = !this.isSoftwareGL;
      scene.add(riser);

      // Glowing aisle step markers on 3 stairways
      for (const ax of [-6.4, 0, 6.4]) {
        const stepGlow = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.035, 0.06), aisleStepMat);
        stepGlow.position.set(ax, ty + 0.30, tz + 0.46);
        scene.add(stepGlow);
      }

      // 3D folded seats along each tier (skipping the 3 aisle walkways!)
      const halfSpan = tierWidth * 0.47;
      for (let sx = -halfSpan; sx <= halfSpan; sx += 0.68) {
        if (Math.abs(sx) < 0.72 || Math.abs(Math.abs(sx) - 6.4) < 0.72) continue;
        const hash = Math.abs(Math.sin(sx * 17.3 + t * 31.7));
        const col = hash > 0.68 ? homeSeatColor : hash > 0.14 ? darkSeatColor : accentSeatColor;
        seatTransforms.push({ x: sx, y: ty + 0.45, z: tz + 0.08, ry: 0, col });
      }
    }

    // East & West sideline lower bowls (7 rising concrete tiers flanking the court!)
    for (const side of [-1, 1] as const) {
      for (let t = 0; t < 7; t++) {
        const ty = 0.95 + t * 0.58;
        const tx = side * (10.65 + t * 0.88);
        const riser = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.6, 26.0), tierConcreteMat);
        riser.position.set(tx, ty, 9.2);
        riser.receiveShadow = !this.isSoftwareGL;
        scene.add(riser);

        for (let sz = -1.6; sz <= 20.5; sz += 0.78) {
          if (Math.abs(sz - 4.8) < 0.85 || Math.abs(sz - 13.8) < 0.85) continue;
          const hash = Math.abs(Math.sin(sz * 13.1 + t * 29.3 + side * 7));
          const col = hash > 0.72 ? homeSeatColor : darkSeatColor;
          seatTransforms.push({ x: tx - side * 0.08, y: ty + 0.45, z: sz, ry: side === -1 ? Math.PI / 2 : -Math.PI / 2, col });
        }
      }
    }

    const seatInst = new THREE.InstancedMesh(seatGeo, seatMat, seatTransforms.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < seatTransforms.length; i++) {
      const st = seatTransforms[i];
      dummy.position.set(st.x, st.y, st.z);
      dummy.rotation.set(0, st.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatInst.setMatrixAt(i, dummy.matrix);
      seatInst.setColorAt(i, st.col);
    }
    seatInst.instanceMatrix.needsUpdate = true;
    if (seatInst.instanceColor) seatInst.instanceColor.needsUpdate = true;
    scene.add(seatInst);

    // Distant darkened upper-deck arena surround (deep theater-lit backdrop far behind the 3D bowl!)
    // Always uses the pro darkened arena crowd texture heavily attenuated so NO giant bright photo people ever appear!
    const crowdTex = getArenaBackdropTexture('nba');
    const bowlTex = crowdTex.clone();
    bowlTex.needsUpdate = true;
    bowlTex.wrapS = THREE.RepeatWrapping;
    bowlTex.wrapT = THREE.ClampToEdgeWrapping;
    bowlTex.repeat.set(8, 1);
    this.disposableTextures.push(bowlTex);

    const bowlMat = new THREE.MeshStandardMaterial({
      map: bowlTex,
      color: isGym ? 0x2a2f3d : 0x1d2538,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.02,
      side: THREE.BackSide,
    });
    const bowlGeo = new THREE.CylinderGeometry(23.5, 19.2, 13.5, 56, 1, true);
    const stadiumBowl = new THREE.Mesh(bowlGeo, bowlMat);
    stadiumBowl.scale.set(1.06, 1.0, 0.88);
    stadiumBowl.position.set(0, 7.6, 5.8);
    scene.add(stadiumBowl);

    // Architectural Upper-Deck Balcony Fascia + 360° Reactive LED Ribbon + Warm VIP Skyboxes!
    const fasciaRingGeo = new THREE.CylinderGeometry(19.6, 19.1, 0.88, 56, 1, true);
    const fasciaRing = new THREE.Mesh(
      fasciaRingGeo,
      new THREE.MeshStandardMaterial({ color: 0x0b0f18, roughness: 0.42, metalness: 0.72, side: THREE.BackSide }),
    );
    fasciaRing.scale.set(1.06, 1.0, 0.86);
    fasciaRing.position.set(0, 6.45, 5.8);
    scene.add(fasciaRing);

    const ledRingGeo = new THREE.CylinderGeometry(19.05, 18.95, 0.22, 56, 1, true);
    const ledRing = new THREE.Mesh(ledRingGeo, makeAccentMat(THREE.BackSide));
    ledRing.scale.set(1.06, 1.0, 0.86);
    ledRing.position.set(0, 6.42, 5.8);
    scene.add(ledRing);

    // Illuminated VIP Glass Luxury Suites along the upper mezzanine (warm architectural broadcast glow!)
    const skyboxGlassMat = new THREE.MeshBasicMaterial({
      color: isNba ? 0xffefc9 : isGym ? 0xffe4b8 : 0xdce8ff,
      transparent: true,
      opacity: isNba ? 0.34 : 0.24,
    });
    const skyboxFrameMat = new THREE.MeshStandardMaterial({ color: 0x0e131e, roughness: 0.38, metalness: 0.78 });
    for (let i = -5; i <= 5; i++) {
      const sx = i * 2.55;
      const suiteBox = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.25, 0.22), skyboxFrameMat);
      suiteBox.position.set(sx, 7.65, -10.8);
      scene.add(suiteBox);
      const suiteGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.98, 0.88), skyboxGlassMat);
      suiteGlass.position.set(sx, 7.65, -10.66);
      scene.add(suiteGlass);
    }

    // Illuminated Player / Crowd Vomitory Tunnels flanking the lower bowl corners
    const tunnelDarkMat = new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.95 });
    const tunnelGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe6b3, transparent: true, opacity: 0.72 });
    for (const vx of [-8.8, 8.8]) {
      const vomFrame = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.35, 0.55), skyboxFrameMat);
      vomFrame.position.set(vx, 3.2, -6.2);
      scene.add(vomFrame);
      const vomOpening = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.95), tunnelDarkMat);
      vomOpening.position.set(vx, 3.05, -5.9);
      scene.add(vomOpening);
      const vomStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.14), tunnelGlowMat);
      vomStrip.position.set(vx, 3.96, -5.88);
      scene.add(vomStrip);
    }

    // Architectural Steel Roof Trusses + High-Bay Stadium Floodlight Panels overhead!
    const roofTrussMat = new THREE.MeshStandardMaterial({ color: 0x151a24, roughness: 0.5, metalness: 0.8 });
    const floodMat = new THREE.MeshBasicMaterial({ color: 0xfff8eb });
    for (const tz of [-3.5, 3.5, 10.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.36, 0.36), roofTrussMat);
      beam.position.set(0, 12.2, tz);
      scene.add(beam);
      for (const fx of [-6.5, -2.2, 2.2, 6.5]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.48), floodMat);
        panel.rotation.x = Math.PI / 2;
        panel.position.set(fx, 11.98, tz);
        scene.add(panel);
      }
    }

    // Dark architectural arena ceiling dome cap so upper rafters never show empty void
    const roofCap = new THREE.Mesh(
      new THREE.CircleGeometry(28, 32),
      new THREE.MeshStandardMaterial({ color: 0x04060b, roughness: 0.96, side: THREE.DoubleSide }),
    );
    roofCap.rotation.x = Math.PI / 2;
    roofCap.position.set(0, 12.8, 5.5);
    scene.add(roofCap);

    // 3c. High-Detail Textured Championship & Retired-Jersey Banners suspended in the rafters!
    const bannerSpecs = [
      { bg: options.homeColor, accent: '#e6b325', title: 'CAMPEÓN', sub: '2024', retired: false },
      { bg: '#161d2c', accent: '#e6b325', title: '#23', sub: 'LEYENDA', retired: true },
      { bg: '#e6b325', accent: '#121722', title: 'COPA', sub: '2023', retired: false },
      { bg: options.homeColor, accent: '#f4efe6', title: 'FINALS', sub: '2025', retired: false },
      { bg: '#161d2c', accent: '#38bdf8', title: '#9', sub: 'CAPITÁN', retired: true },
      { bg: options.awayColor, accent: '#e6b325', title: 'MVP', sub: '2026', retired: false },
    ];
    const rodMat = new THREE.MeshStandardMaterial({ color: 0xc2cbd8, roughness: 0.3, metalness: 0.85 });
    for (let i = 0; i < bannerSpecs.length; i++) {
      const spec = bannerSpecs[i];
      const bx = -7.2 + i * 2.88;
      const bTex = createChampionshipBannerTexture({
        bgColor: spec.bg,
        accentColor: spec.accent,
        clubShort: options.homeShort,
        title: spec.title,
        subtitle: spec.sub,
        isRetiredJersey: spec.retired,
      });
      this.disposableTextures.push(bTex);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        roughness: 0.72,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.72), bMat);
      banner.position.set(bx, 7.25, -4.1);
      scene.add(banner);
      // Top & bottom metallic hanging rods
      const topRod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.24, 8), rodMat);
      topRod.rotation.z = Math.PI / 2;
      topRod.position.set(bx, 8.12, -4.08);
      scene.add(topRod);
      const bottomRod = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.04), new THREE.MeshStandardMaterial({ color: 0xe6b325, roughness: 0.35, metalness: 0.72 }));
      bottomRod.position.set(bx, 6.38, -4.08);
      scene.add(bottomRod);
    }

    // 4. Twinkling Crowd Camera Flashes (Subtle real-arena stadium atmosphere!)
    const flashCount = isGym ? 14 : 72;
    const flashPos = new Float32Array(flashCount * 3);
    const flashCol = new Float32Array(flashCount * 3);
    const flashSeeds = new Float32Array(flashCount);
    for (let i = 0; i < flashCount; i++) {
      const onBack = i < flashCount * 0.65;
      if (onBack) {
        flashPos[i * 3] = lerp(-12.5, 12.5, Math.abs(Math.sin(i * 19.3)));
        flashPos[i * 3 + 1] = lerp(1.6, 8.8, Math.abs(Math.cos(i * 11.7)));
        flashPos[i * 3 + 2] = -3.4 - (flashPos[i * 3 + 1] - 1.6) * 0.45;
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        flashPos[i * 3 + 1] = lerp(1.6, 8.0, Math.abs(Math.sin(i * 17.1)));
        flashPos[i * 3] = side * (11.2 + (flashPos[i * 3 + 1] - 1.6) * 0.44);
        flashPos[i * 3 + 2] = lerp(-1.5, 11.5, Math.abs(Math.cos(i * 29.3)));
      }
      flashCol[i * 3] = 0.05;
      flashCol[i * 3 + 1] = 0.05;
      flashCol[i * 3 + 2] = 0.05;
      flashSeeds[i] = i * 7.31;
    }
    const flashGeo = new THREE.BufferGeometry();
    flashGeo.setAttribute('position', new THREE.BufferAttribute(flashPos, 3));
    flashGeo.setAttribute('color', new THREE.BufferAttribute(flashCol, 3));
    const flashMat = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashPoints = new THREE.Points(flashGeo, flashMat);
    scene.add(flashPoints);
    this.flashPoints = flashPoints;
    this.flashBaseColors = flashCol;
    this.flashSeeds = flashSeeds;

    // 5. Overhead Steel Arena Roof Trusses & Glowing Emissive LED Floodlight Banks
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.6, metalness: 0.7 });
    const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xfff8eb });
    for (const tz of [-3.5, 2.5, 8.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(28, 0.28, 0.28), trussMat);
      beam.position.set(0, 11.6, tz);
      scene.add(beam);

      for (const fx of [-8.0, -3.2, 3.2, 8.0]) {
        const lightPanel = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.48), fixtureMat);
        lightPanel.position.set(fx, 11.4, tz);
        scene.add(lightPanel);
      }
    }

    // Silky Fresnel-faded volumetric arena spotlight beams descending from overhead trusses
    const coneGeo = new THREE.ConeGeometry(3.2, 11.2, 24, 1, true);
    const beamIntensity = isGym ? 0.036 : isNba ? 0.072 : 0.052;
    const coneMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(isGym ? 0xffe9c2 : 0xfff3db) },
        uIntensity: { value: beamIntensity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float edgeFade = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.7);
          float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
          float alpha = edgeFade * vertFade * uIntensity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const sx of [-5.2, -1.6, 1.6, 5.2]) {
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(sx, 7.1, 2.2);
      cone.rotation.z = sx * -0.025;
      scene.add(cone);
      this.spotCones.push(cone);
    }

    // 6. Monumental 4-Sided Pro 3D Arena Jumbotron Cube + Dual Reactive LED Halo Rings!
    const jb = createJumbotronCanvas();
    this.jumbotronCtx = jb.ctx;
    this.jumbotronTex = jb.texture;
    const jbGroup = new THREE.Group();
    const jbW = isNba ? 5.8 : isGym ? 4.2 : 5.0;
    const jbH = isNba ? 1.85 : isGym ? 1.35 : 1.58;
    const jbDepth = isGym ? 1.4 : 2.6;
    const jbChassisMat = new THREE.MeshStandardMaterial({ color: 0x0a0d14, roughness: 0.36, metalness: 0.78 });
    const jbBody = new THREE.Mesh(new THREE.BoxGeometry(jbW, jbH, jbDepth), jbChassisMat);
    jbGroup.add(jbBody);

    const jbScreenMat = new THREE.MeshBasicMaterial({ map: jb.texture });
    // Front & Back HD LED Screens
    const jbFront = new THREE.Mesh(new THREE.PlaneGeometry(jbW - 0.18, jbH - 0.18), jbScreenMat);
    jbFront.position.z = jbDepth * 0.5 + 0.02;
    jbGroup.add(jbFront);
    const jbBack = new THREE.Mesh(new THREE.PlaneGeometry(jbW - 0.18, jbH - 0.18), jbScreenMat);
    jbBack.rotation.y = Math.PI;
    jbBack.position.z = -(jbDepth * 0.5 + 0.02);
    jbGroup.add(jbBack);

    // Left & Right Side HD Screens (for authentic 4-sided NBA cube seen in Courtside & Replay orbits!)
    if (!isGym) {
      const jbLeft = new THREE.Mesh(new THREE.PlaneGeometry(jbDepth - 0.18, jbH - 0.22), jbScreenMat);
      jbLeft.rotation.y = -Math.PI / 2;
      jbLeft.position.x = -(jbW * 0.5 + 0.02);
      jbGroup.add(jbLeft);
      const jbRight = new THREE.Mesh(new THREE.PlaneGeometry(jbDepth - 0.18, jbH - 0.22), jbScreenMat);
      jbRight.rotation.y = Math.PI / 2;
      jbRight.position.x = jbW * 0.5 + 0.02;
      jbGroup.add(jbRight);
    }

    // Upper & Lower Glowing Celebration LED Accent Collars around the Jumbotron!
    const jbCollarMat = makeAccentMat(THREE.FrontSide);
    const topCollar = new THREE.Mesh(new THREE.BoxGeometry(jbW + 0.16, 0.12, jbDepth + 0.16), jbCollarMat);
    topCollar.position.y = jbH * 0.5 + 0.08;
    jbGroup.add(topCollar);
    const botCollar = new THREE.Mesh(new THREE.BoxGeometry(jbW * 0.92, 0.14, jbDepth * 0.92), jbCollarMat);
    botCollar.position.y = -(jbH * 0.5 + 0.1);
    jbGroup.add(botCollar);

    // Steel suspension cables holding the Jumbotron to the roof trusses
    for (const cx of [-jbW * 0.36, jbW * 0.36]) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 4.4, 6), trussMat);
      cable.position.set(cx, jbH * 0.5 + 2.2, 0);
      jbGroup.add(cable);
    }

    jbGroup.position.set(0, isNba ? 7.95 : 7.15, -1.9);
    scene.add(jbGroup);
  }

  /** Converts pointer client coordinates into exact logical court floor (x, y) via Three.js Raycaster. */
  public screenToCourtFloor(clientX: number, clientY: number): Vec2 {
    const canvas = this.getInputCanvas();
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;

    if (this.fallbackMode || !this.camera) {
      const nx = (localX / Math.max(1, rect.width) - 0.5) * 15;
      const ny = clamp((localY / Math.max(1, rect.height) - 0.34) / 0.62, 0, 1) * 13.5;
      return { x: clamp(nx, -COURT_HALF_WIDTH, COURT_HALF_WIDTH), y: clamp(ny, 0, COURT_LENGTH) };
    }

    const ndc = new THREE.Vector2(
      (localX / Math.max(1, rect.width)) * 2 - 1,
      -(localY / Math.max(1, rect.height)) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.floorPlane, hit)) {
      return {
        x: clamp(hit.x, -COURT_HALF_WIDTH - 0.8, COURT_HALF_WIDTH + 0.8),
        y: clamp(hit.z, -0.5, COURT_LENGTH + 0.8),
      };
    }
    return { x: 0, y: 6 };
  }

  /** Projects a logical court 3D point (x, y, z) to canvas-local pixel coordinates. */
  public projectWorldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    if (this.fallbackMode || !this.camera) {
      return { x: this.width * 0.5, y: this.height * 0.5, visible: false };
    }
    const v = new THREE.Vector3(x, z, y);
    v.project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      visible: v.z < 1,
    };
  }

  public render(
    state: RenderContextState,
    extra: { isAiming?: boolean; dt?: number } = {},
  ): void {
    if (this.disposed) return;

    const rect = this.container.getBoundingClientRect();
    const cw = Math.max(160, Math.round(rect.width));
    const ch = Math.max(120, Math.round(rect.height));
    const dpr = this.isSoftwareGL ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    if (cw !== this.width || ch !== this.height || this.hudCanvas.width !== Math.round(cw * dpr)) {
      this.width = cw;
      this.height = ch;
      this.hudCanvas.width = Math.round(cw * dpr);
      this.hudCanvas.height = Math.round(ch * dpr);
      if (this.renderer && this.camera) {
        this.renderer.setSize(cw, ch, false);
        this.camera.aspect = cw / ch;
        this.camera.updateProjectionMatrix();
        if (this.composer) {
          this.composer.setSize(cw, ch);
        }
        if (this.bloomPass) {
          this.bloomPass.setSize(Math.max(240, Math.round(cw * 0.5)), Math.max(160, Math.round(ch * 0.5)));
        }
      }
    }

    if (this.fallbackMode || !this.renderer || !this.scene || !this.camera) {
      this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderCourtScene(this.hudCtx, {
        ...state,
        camera: { ...state.camera, width: cw, height: ch },
      });
      return;
    }

    const dt = clamp(extra.dt ?? 0.016, 0.001, 0.05);

    // Refresh court textures if home/away/style changed (e.g. live creation preview!)
    const nextCourtKey = `${state.homeColor}|${state.awayColor}|${state.homeShort}|${state.arenaStyle ?? this.arenaStyle}`;
    if (nextCourtKey !== this.courtKey && this.courtMesh) {
      this.courtKey = nextCourtKey;
      const { map, roughnessMap, bumpMap } = createCourtTextures({
        homeColor: state.homeColor,
        awayColor: state.awayColor,
        homeShort: state.homeShort,
        arenaStyle: state.arenaStyle ?? this.arenaStyle,
      });
      const mat = this.courtMesh.material as THREE.MeshPhysicalMaterial;
      mat.map?.dispose();
      mat.roughnessMap?.dispose();
      mat.bumpMap?.dispose();
      mat.map = map;
      mat.roughnessMap = roughnessMap;
      mat.bumpMap = bumpMap;
      mat.needsUpdate = true;
    }

    // 1. Live Jumbotron & Scrolling Courtside LED Ribbons
    const secDisplay = Math.max(0, Math.ceil(state.shotClock));
    const scoreKey = `${state.homeShort}${state.homeScore}-${state.awayScore}${state.awayShort}Q${state.quarter}${state.arenaName}`;
    if (
      this.jumbotronCtx &&
      this.jumbotronTex &&
      (secDisplay !== this.lastClockRendered || scoreKey !== this.lastScoreKey)
    ) {
      this.lastClockRendered = secDisplay;
      this.lastScoreKey = scoreKey;
      paintJumbotronCanvas(this.jumbotronCtx, this.jumbotronTex, {
        homeShort: state.homeShort,
        awayShort: state.awayShort,
        homeScore: state.homeScore,
        awayScore: state.awayScore,
        quarter: state.quarter,
        shotClock: state.shotClock,
        arenaName: state.arenaName,
        homeColor: state.homeColor,
        awayColor: state.awayColor,
        isDerby: Boolean(state.isDerby ?? this.isDerby),
      });
    }

    if (this.ledRibbonTex) {
      this.ledRibbonTex.offset.x = (this.ledRibbonTex.offset.x + dt * 0.065) % 1;
    }

    // 1b. Live 3D Digital LED Shot Clock mounted above backboard (24 -> tenths below 5s!)
    const scVal = Math.max(0, state.shotClock);
    const scLabel = scVal < 5 ? scVal.toFixed(1) : String(Math.ceil(scVal)).padStart(2, '0');
    if (this.shotClockCtx && this.shotClockTex && scLabel !== this.lastShotClockText) {
      this.lastShotClockText = scLabel;
      updateShotClockCanvas(this.shotClockCtx, this.shotClockTex, scVal);
    }

    // 2. Backboard buzzer red LED border
    const buzzerOn = state.shotClock <= 0.1;
    if (buzzerOn !== this.lastBuzzerState && this.backboardMat) {
      this.lastBuzzerState = buzzerOn;
      this.backboardMat.map = buzzerOn ? this.backboardTexBuzzer : this.backboardTexNormal;
      this.backboardMat.needsUpdate = true;
    }

    // 3. Sync & Animate Realistic 1.98m 3D Players
    const activeIds = new Set<string>();
    const targetActorId = state.aim?.targetActorId;
    for (const actor of state.actors) {
      activeIds.add(actor.id);
      let rig = this.playerRigs.get(actor.id);
      const wantKey = makeStyleKey(actor);
      if (!rig || rig.styleKey !== wantKey) {
        if (rig) this.scene.remove(rig.root);
        rig = createPlayerRig3D(actor);
        this.scene.add(rig.root);
        this.playerRigs.set(actor.id, rig);
      }
      updatePlayerRig3D(rig, actor, state.time, targetActorId === actor.id, dt * (extra.isAiming ? 0.14 : state.replayActive ? 0.42 : 1.0));
    }
    for (const [id, rig] of this.playerRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        this.playerRigs.delete(id);
      }
    }

    // 4. Spinning Pebbled 3D Basketball + Shadow + On-Fire Glow
    if (this.ballMesh && this.ballShadow && this.ballFireHalo) {
      const b = state.ball;
      this.ballMesh.position.set(b.pos.x, Math.max(0.135, b.pos.z), b.pos.y);
      this.ballMesh.rotation.x -= (b.mode === 'shot' || b.mode === 'lob' ? 11.0 : 4.8) * dt;
      this.ballMesh.rotation.z += b.vel.x * 0.42 * dt;

      const wantMoney = Boolean(state.isMoneyball);
      if (wantMoney !== this.lastBallMoney) {
        this.lastBallMoney = wantMoney;
        const bm = this.ballMesh.material as THREE.MeshStandardMaterial;
        bm.map = wantMoney ? this.ballTexMoney : this.ballTexStandard;
        bm.needsUpdate = true;
      }

      this.ballShadow.position.set(b.pos.x, 0.018, b.pos.y);
      const shScale = clamp(1.15 - b.pos.z * 0.14, 0.35, 1.15);
      this.ballShadow.scale.set(shScale, shScale, 1);

      const onFire = state.onFireStreak >= 2;
      this.ballFireHalo.visible = onFire;
      if (onFire) {
        this.ballFireHalo.position.copy(this.ballMesh.position);
        const s = 1 + Math.sin(state.time * 18) * 0.14;
        this.ballFireHalo.scale.set(s, s, s);
      }

      // Dynamic 3D Ball Flight Trail (active on shots, passes, lobs, dunks & bounce passes!)
      const inFlight =
        b.mode === 'shot' || b.mode === 'pass' || b.mode === 'bounce_pass' || b.mode === 'lob' || b.mode === 'dunk';
      if (inFlight) {
        this.ballTrailHistory.unshift(this.ballMesh.position.clone());
        if (this.ballTrailHistory.length > this.ballTrailMeshes.length) {
          this.ballTrailHistory.pop();
        }
        const trailHex =
          onFire || this.shotTrailMode === 'fire'
            ? 0xff5a14
            : this.shotTrailMode === 'green'
              ? 0x22e58b
              : 0xffa042;
        for (let i = 0; i < this.ballTrailMeshes.length; i++) {
          const orb = this.ballTrailMeshes[i];
          const hist = this.ballTrailHistory[i];
          if (hist) {
            orb.visible = true;
            orb.position.copy(hist);
            const scale = clamp(1 - i / this.ballTrailMeshes.length, 0.18, 1) * (onFire ? 1.25 : 0.92);
            orb.scale.setScalar(scale);
            (orb.material as THREE.MeshBasicMaterial).color.setHex(trailHex);
          } else {
            orb.visible = false;
          }
        }
      } else {
        this.ballTrailHistory.length = 0;
        for (const orb of this.ballTrailMeshes) orb.visible = false;
      }
    }

    // Step pooled 3D VFX Particles (Green Swish sparks, Dunk embers, Crossover dust, Confetti)
    if (this.vfxPoints && this.vfxPosArr && this.vfxColArr) {
      let anyDirty = false;
      for (let i = 0; i < this.vfxParticles.length; i++) {
        const p = this.vfxParticles[i];
        if (!p.alive) continue;
        anyDirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.alive = false;
          this.vfxPosArr[i * 3 + 1] = -50;
          continue;
        }
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.04) {
          p.y = 0.04;
          p.vy *= -0.35;
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        const fade = clamp(1 - p.age / p.life, 0, 1);
        this.vfxPosArr[i * 3] = p.x;
        this.vfxPosArr[i * 3 + 1] = p.y;
        this.vfxPosArr[i * 3 + 2] = p.z;
        this.vfxColArr[i * 3] = p.r * fade;
        this.vfxColArr[i * 3 + 1] = p.g * fade;
        this.vfxColArr[i * 3 + 2] = p.b * fade;
      }
      if (anyDirty) {
        (this.vfxPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.vfxPoints.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    // 5. Physical Breakaway Hydraulic Rim Flex & Real-Time 3D Verlet Cloth Basketball Net!
    if (this.rimPivotGroup) {
      const rattle = clamp(state.ball.rimRattle, 0, 1.4);
      const flexAngle = rattle > 0.01 ? (0.14 * rattle + Math.sin(state.time * 38) * 0.085 * rattle) : 0;
      this.rimPivotGroup.rotation.x = lerp(this.rimPivotGroup.rotation.x, flexAngle, clamp(dt * 24, 0, 1));
    }

    if (this.verletNet && this.rimPivotGroup) {
      this.tmpBallLocal.set(state.ball.pos.x, Math.max(0.135, state.ball.pos.z), state.ball.pos.y);
      this.rimPivotGroup.worldToLocal(this.tmpBallLocal);
      this.tmpBallVel.set(state.ball.vel.x, state.ball.vel.z, state.ball.vel.y);
      this.verletNet.step(
        dt * (state.replayActive ? 0.42 : 1.0),
        this.tmpBallLocal,
        this.tmpBallVel,
        state.ball.netWave,
        state.ball.rimRattle,
      );
    }

    // 5b. Animate Real Rocketbox Human Sideline Official (watches ball & raises arm on baskets!)
    if (this.sidelineRefRig) {
      const refY = clamp(state.ball.pos.y * 0.65 + 1.8, 2.2, 8.8);
      updatePlayerRig3D(
        this.sidelineRefRig,
        {
          id: '__referee__',
          name: 'Árbitro',
          number: 0,
          team: 'defense',
          isHero: false,
          pos: { x: -8.25, y: refY },
          vel: { x: 0, y: 0 },
          targetPos: { x: -8.25, y: refY },
          z: 0,
          vz: 0,
          facing: 1,
          hasBall: false,
          pose: state.ball.scored ? 'celebrate' : 'idle',
          poseTimer: 0,
          skinTone: '#d9a47c',
          hairColor: '#25211e',
          headbandColor: null,
          jerseyColor: '#94a3b8',
          accentColor: '#111827',
          shoePrimary: '#111827',
          shoeAccent: '#e2e8f0',
          speed: 2.0,
          cutDelay: 0,
          skillRating: 80,
        },
        state.time,
        false,
        dt,
      );
    }

    // 6. Live Crowd Atmosphere (Camera Flashes, Playoff Rally Towels) + Celebration LED Rings + Spotlights
    if (this.atmosphereFX) {
      this.atmosphereFX.update(dt, state.time, state.crowdExcitement, Boolean(state.isDerby ?? this.isDerby));
    }

    // Auto-FPS Governor: if composer drops a weak GPU below ~26 FPS over 45 frames, step down cleanly
    if (!this.fpsGovernorDone && this.composer) {
      this.fpsAccumDt += dt;
      this.fpsFrames += 1;
      if (this.fpsFrames >= 45) {
        this.fpsGovernorDone = true;
        if (this.fpsAccumDt / this.fpsFrames > 0.039) {
          this.bloomPass?.dispose();
          this.composer.dispose();
          this.composer = null;
          this.bloomPass = null;
        }
      }
    }

    if (this.flashPoints && this.flashBaseColors && this.flashSeeds) {
      const colAttr = this.flashPoints.geometry.attributes.color as THREE.BufferAttribute;
      const arr = colAttr.array as Float32Array;
      const rate = 2.6 + state.crowdExcitement * 5.0;
      for (let i = 0; i < this.flashSeeds.length; i++) {
        const pulse = Math.pow(Math.max(0, Math.sin(state.time * rate + this.flashSeeds[i])), 28);
        const intensity = pulse * (0.35 + state.crowdExcitement * 0.9);
        arr[i * 3] = intensity;
        arr[i * 3 + 1] = intensity * 0.96;
        arr[i * 3 + 2] = intensity * 0.88;
      }
      colAttr.needsUpdate = true;
    }

    // Reactive Arena Celebration LED Rings (upper fascia, stair strips & Jumbotron halo pulse on swishes/dunks!)
    if (this.arenaAccentMats.length > 0) {
      if (this.arenaCelebrationTimer > 0) {
        this.arenaCelebrationTimer = Math.max(0, this.arenaCelebrationTimer - dt);
        const flashOn = Math.sin(state.time * 22) > 0;
        const hex = flashOn ? this.arenaCelebrationHex : 0xffffff;
        for (const m of this.arenaAccentMats) m.color.setHex(hex);
      } else {
        for (const m of this.arenaAccentMats) m.color.setHex(this.arenaBaseAccentHex);
      }
    }

    for (let i = 0; i < this.spotCones.length; i++) {
      this.spotCones[i].rotation.z = Math.sin(state.time * 0.55 + i * 1.6) * 0.09;
    }

    // 7. Score! Hero 3D Trajectory Beads, Target Beacon & Open Teammate Pass Guide Rings
    this.updateAim3D(state, Boolean(extra.isAiming));

    // 8. 3D Tactical Floor Overlays & Defense Timing Ring
    this.updateTacticalOverlays3D(state);

    // 9. Dynamic Score! Hero Broadcast Camera Choreography (100% locked while swiping!)
    this.updateDynamicCamera(state, Boolean(extra.isAiming), dt);

    // 10. Render Crisp Broadcast 3D Frame (Selective UnrealBloom + OutputPass + MSAA on High, direct ACES on Medium/Perf)
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 11. Sleek Broadcast 2D HUD Overlay (Subtle Vignette, Compact Player Tags, Swipe Trail, Callouts)
    this.renderHudOverlay(state, dpr);
  }

  private updateAim3D(state: RenderContextState, isAiming: boolean): void {
    // Show glowing teammate receiver rings on the court whenever dragging so pass targets are crystal clear!
    let ringIdx = 0;
    if (isAiming && !state.replayActive && state.ball.mode === 'held') {
      const selectedId = state.aim?.targetActorId;
      for (const a of state.actors) {
        if (a.team !== 'offense' || a.hasBall || ringIdx >= this.passTargetRings.length) continue;
        const ring = this.passTargetRings[ringIdx++];
        const isLocked = selectedId === a.id;
        ring.position.set(a.pos.x, 0.032, a.pos.y);
        const pulse = isLocked ? 1.24 + Math.sin(state.time * 12) * 0.14 : 0.94 + Math.sin(state.time * 5 + ringIdx) * 0.06;
        ring.scale.set(pulse, pulse, 1);
        const mat = ring.material as THREE.MeshBasicMaterial;
        mat.color.setHex(isLocked ? 0x22e58b : 0x38bdf8);
        mat.opacity = isLocked ? 0.92 : 0.42;
        ring.visible = true;
      }
    }
    for (let i = ringIdx; i < this.passTargetRings.length; i++) {
      this.passTargetRings[i].visible = false;
    }

    const aim = state.aim;
    if (
      !aim ||
      aim.kind === 'cancel' ||
      aim.points.length < 2 ||
      !this.aimBeadMat ||
      !this.targetBeacon ||
      !this.targetBeaconMat ||
      !this.scene
    ) {
      for (const b of this.aimBeads) b.visible = false;
      if (this.targetBeacon) this.targetBeacon.visible = false;
      if (this.aimRibbon) this.aimRibbon.visible = false;
      if (this.aimArrowHead) this.aimArrowHead.visible = false;
      return;
    }

    const colHex =
      aim.kind === 'dunk' || aim.kind === 'lob'
        ? 0xff9f1c
        : aim.kind === 'drive'
          ? 0x38bdf8
          : aim.quality >= 0.72
            ? 0x22e58b
            : aim.quality >= 0.45
              ? 0xf5b700
              : 0xff453a;

    if (this.aimRibbonMat) this.aimRibbonMat.color.setHex(colHex);
    this.aimBeadMat.color.setHex(0xffffff);
    this.targetBeaconMat.color.setHex(colHex);
    if (this.aimArrowHead) {
      (this.aimArrowHead.material as THREE.MeshBasicMaterial).color.setHex(colHex);
    }

    // Build smooth 3D CatmullRomCurve3 ribbon tube (Score! Hero signature curved glowing arrow!)
    const pts = aim.points;
    const curvePts = pts.map((p) => new THREE.Vector3(p.x, Math.max(0.08, p.z), p.y));
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.068, 8, false);
    if (!this.aimRibbon && this.aimRibbonMat) {
      this.aimRibbon = new THREE.Mesh(tubeGeo, this.aimRibbonMat);
      this.scene.add(this.aimRibbon);
    } else if (this.aimRibbon) {
      this.aimRibbon.geometry.dispose();
      this.aimRibbon.geometry = tubeGeo;
      this.aimRibbon.visible = true;
    }

    // Orient 3D Arrowhead Cone at the tip of the trajectory
    if (this.aimArrowHead && curvePts.length >= 2) {
      const tip = curvePts[curvePts.length - 1];
      const prev = curvePts[curvePts.length - 2];
      const dir = new THREE.Vector3().subVectors(tip, prev).normalize();
      this.aimArrowHead.position.copy(tip);
      this.aimArrowHead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.aimArrowHead.visible = true;
    }

    // Animated white energy pulses gliding smoothly inside the glowing 3D ribbon
    const flowPhase = (state.time * 2.4) % 1;
    const count = this.aimBeads.length;
    for (let i = 0; i < count; i++) {
      const bead = this.aimBeads[i];
      const tNorm = clamp((i / count + flowPhase * (1 / count)), 0, 0.96);
      const pos = curve.getPoint(tNorm);
      bead.position.copy(pos);
      const s = lerp(1.05, 0.55, tNorm);
      bead.scale.set(s, s, s);
      bead.visible = true;
    }

    if (aim.kind === 'shot' || aim.kind === 'dunk') {
      const inGreenNow =
        aim.kind === 'shot' &&
        typeof aim.timingPhase === 'number' &&
        typeof aim.timingSweetStart === 'number' &&
        typeof aim.timingSweetEnd === 'number' &&
        aim.timingPhase >= aim.timingSweetStart &&
        aim.timingPhase <= aim.timingSweetEnd;
      this.targetBeacon.position.set(HOOP_POS.x, HOOP_POS.z + 0.04, HOOP_POS.y);
      const baseScale = inGreenNow ? 1.48 : 1.05;
      const pulse = baseScale + Math.sin(state.time * (inGreenNow ? 18 : 10)) * 0.14;
      this.targetBeacon.scale.set(pulse, pulse, 1);
      if (inGreenNow) {
        this.targetBeaconMat.color.setHex(0x4ade80);
        this.targetBeaconMat.opacity = 0.98;
      } else {
        this.targetBeaconMat.opacity = 0.85;
      }
      this.targetBeacon.visible = true;
    } else if (aim.targetPos) {
      this.targetBeacon.position.set(aim.targetPos.x, 0.04, aim.targetPos.y);
      const pulse = 1 + Math.sin(state.time * 8) * 0.14;
      this.targetBeacon.scale.set(pulse * 1.2, pulse * 1.2, 1);
      this.targetBeaconMat.opacity = 0.85;
      this.targetBeacon.visible = true;
    } else {
      this.targetBeacon.visible = false;
    }
  }

  private updateTacticalOverlays3D(state: RenderContextState): void {
    if (this.defenseRingOuter && this.defenseRingPulse) {
      const dw = state.defenseTimingWindow;
      if (dw?.active) {
        this.defenseRingOuter.position.set(dw.targetPos.x, 0.035, dw.targetPos.y);
        this.defenseRingOuter.visible = true;
        const shrink = lerp(2.2, 0.45, dw.progress);
        this.defenseRingPulse.position.set(dw.targetPos.x, 0.04, dw.targetPos.y);
        this.defenseRingPulse.scale.set(shrink, shrink, 1);
        const inSweet = dw.progress >= dw.sweetStart && dw.progress <= dw.sweetEnd;
        (this.defenseRingPulse.material as THREE.MeshBasicMaterial).color.setHex(inSweet ? 0x27c96d : 0xf4efe6);
        this.defenseRingPulse.visible = true;
      } else {
        this.defenseRingOuter.visible = false;
        this.defenseRingPulse.visible = false;
      }
    }

    if (this.cutArrowsGroup) {
      if (!this.cutDotGeo || !this.cutDotMat) {
        this.cutDotGeo = new THREE.CircleGeometry(0.09, 10);
        this.cutDotMat = new THREE.MeshBasicMaterial({
          color: 0x38d9a9,
          transparent: true,
          opacity: 0.58,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        for (let i = 0; i < 24; i++) {
          const dot = new THREE.Mesh(this.cutDotGeo, this.cutDotMat);
          dot.rotation.x = -Math.PI / 2;
          dot.visible = false;
          this.cutArrowsGroup.add(dot);
          this.cutDots.push(dot);
        }
      }

      let used = 0;
      if (!state.replayActive && state.ball.mode === 'held') {
        for (const a of state.actors) {
          if (a.team !== 'offense' || a.hasBall) continue;
          const dist = Math.hypot(a.targetPos.x - a.pos.x, a.targetPos.y - a.pos.y);
          if (dist < 1.1) continue;
          const steps = 4;
          for (let s = 1; s <= steps; s++) {
            if (used >= this.cutDots.length) break;
            const frac = s / (steps + 1) + ((state.time * 0.65) % (1 / (steps + 1)));
            const dot = this.cutDots[used++];
            dot.position.set(lerp(a.pos.x, a.targetPos.x, clamp(frac, 0, 1)), 0.024, lerp(a.pos.y, a.targetPos.y, clamp(frac, 0, 1)));
            dot.visible = true;
          }
        }
      }
      for (let i = used; i < this.cutDots.length; i++) {
        this.cutDots[i].visible = false;
      }
    }
  }

  private updateDynamicCamera(state: RenderContextState, isAiming: boolean, dt: number): void {
    if (!this.camera) return;

    const hero = state.actors.find((a) => a.isHero);
    const holder = state.actors.find((a) => a.hasBall) ?? hero;
    const b = state.ball;

    // ROCK-SOLID SCORE! HERO CAMERA LOCK: freeze camera framing the instant user starts swiping
    // so the hoop, teammates, and court floor NEVER drift out from underneath their finger/mouse!
    if (isAiming && !this.wasAimingLastFrame) {
      this.aimLockedPos.copy(this.camPos);
      this.aimLockedLook.copy(this.camLook);
    }
    this.wasAimingLastFrame = isAiming;

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.cameraMode === 'preview') {
      // Creation screen dramatic close-up orbit showcasing the 7,399-vertex real human athlete!
      const angle = Math.sin(state.time * 0.52) * 0.85;
      const cx = hero?.pos.x ?? 0;
      const cz = hero?.pos.y ?? 6.1;
      desiredPos.set(cx + Math.sin(angle) * 2.9, 1.65, cz + Math.cos(angle) * 2.9);
      desiredLook.set(cx, 1.25, cz);
    } else if (this.cameraMode === 'hub_showcase') {
      // NBA 2K MyCAREER Console Hub live 3D athlete spotlight framing!
      const angle = Math.sin(state.time * 0.36) * 0.42 + 0.16;
      const cx = hero?.pos.x ?? 0;
      const cz = hero?.pos.y ?? 6.2;
      desiredPos.set(cx + Math.sin(angle) * 3.15, 1.44, cz + Math.cos(angle) * 3.15);
      desiredLook.set(cx, 1.15, cz);
    } else if (this.cameraMode === 'backboard_replay') {
      // Iconic ESPN / NBA TV Behind-the-Backboard Replay Cam looking right through the clear glass at the shooter/dunker!
      desiredPos.set(clamp(b.pos.x * 0.28, -0.75, 0.75), 3.68, 0.22);
      desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.45), lerp(2.65, b.pos.z, 0.4), lerp(HOOP_POS.y + 1.8, b.pos.y, 0.48));
    } else if (state.replayActive) {
      // Smooth 3D Highlight Orbital TV Replay sweeping cleanly around the hoop & finish
      const angle = state.time * 1.15;
      desiredPos.set(Math.sin(angle) * 5.2, 3.15 + Math.cos(angle * 0.7) * 0.6, HOOP_POS.y + Math.cos(angle) * 5.4 + 2.2);
      desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.35), lerp(2.55, b.pos.z, 0.42), lerp(HOOP_POS.y, b.pos.y, 0.35));
    } else if (isAiming) {
      // Hold rock-steady on the locked pre-drag view so swipe targeting is 100% predictable!
      desiredPos.copy(this.aimLockedPos);
      desiredLook.copy(this.aimLockedLook);
    } else if (this.cameraMode === 'broadcast') {
      // Elevated TV Broadcast Camera
      const panX = clamp(b.pos.x * 0.34, -2.6, 2.6);
      desiredPos.set(panX, 10.6, 20.6);
      desiredLook.set(panX * 0.45, 1.25, 4.4);
    } else if (this.cameraMode === 'courtside') {
      // Dramatic Low-Angle Courtside Seat Camera (NBA Floor-Seat Immersion!)
      const focusX = holder ? holder.pos.x : b.pos.x;
      const focusY = holder ? holder.pos.y : b.pos.y;
      desiredPos.set(clamp(focusX * 0.62 + 3.4, -7.4, 7.8), 2.35, clamp(focusY + 7.2, 9.4, 16.4));
      desiredLook.set(lerp(focusX, HOOP_POS.x, 0.56), 1.9, lerp(focusY, HOOP_POS.y, 0.56));
    } else {
      // ====== SIGNATURE SCORE! HERO × NBA 2K PRO BEHIND-THE-PLAY WIDE CAMERA ======
      // Frames ALL 10 players in full-body, gleaming maple reflections, 3PT arc & hoop cleanly!
      if (b.mode === 'shot' || b.mode === 'lob' || b.mode === 'dunk') {
        const bx = clamp(b.pos.x * 0.48, -4.4, 4.4);
        desiredPos.set(bx, 5.4 + clamp(b.pos.z * 0.22, 0, 1.6), clamp(b.pos.y + 9.4, 11.2, 17.5));
        desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.38), lerp(2.55, b.pos.z, 0.32), lerp(HOOP_POS.y, b.pos.y, 0.35));
      } else if (holder) {
        const dx = HOOP_POS.x - holder.pos.x;
        const dz = HOOP_POS.y - holder.pos.y;
        const len = Math.max(0.5, Math.hypot(dx, dz));
        const ux = dx / len;
        const uz = dz / len;
        desiredPos.set(
          clamp(holder.pos.x - ux * 7.8, -7.8, 7.8),
          6.15,
          clamp(holder.pos.y - uz * 7.8, 12.2, 18.8),
        );
        desiredLook.set(lerp(holder.pos.x, HOOP_POS.x, 0.46), 1.32, lerp(holder.pos.y, HOOP_POS.y, 0.46));
      } else {
        desiredPos.set(0, 6.4, 16.8);
        desiredLook.set(0, 1.35, 3.8);
      }
    }

    // Smooth Pre-Game Broadcast Arena Fly-In sweeping from upper rafters down to gameplay camera!
    if (this.introTimer > 0 && !isAiming && this.cameraMode !== 'preview' && this.cameraMode !== 'hub_showcase') {
      this.introTimer = Math.max(0, this.introTimer - dt);
      const t = 1 - this.introTimer / this.introDuration;
      const ease = 1 - Math.pow(1 - t, 3);
      const startPos = new THREE.Vector3(6.2, 11.4, 17.6);
      const startLook = new THREE.Vector3(0, 2.2, 3.0);
      desiredPos.lerpVectors(startPos, desiredPos, ease);
      desiredLook.lerpVectors(startLook, desiredLook, ease);
    }

    if (Math.abs(state.camera.shakeX) > 0.01 || Math.abs(state.camera.shakeY) > 0.01) {
      desiredPos.x += state.camera.shakeX * 0.028;
      desiredPos.y += state.camera.shakeY * 0.028;
    }

    // Dynamic FOV Kick on dunks & swishes (decays smoothly, honors prefers-reduced-motion)
    if (this.fovKick > 0.02) {
      this.fovKick = Math.max(0, this.fovKick - dt * 11.5);
    } else {
      this.fovKick = 0;
    }
    const baseFov =
      this.cameraMode === 'hub_showcase' || this.cameraMode === 'preview'
        ? 34
        : this.cameraMode === 'courtside'
          ? 48
          : this.cameraMode === 'broadcast'
            ? 42
            : 46;
    const targetFov = baseFov + this.fovKick;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, targetFov, clamp(dt * 14, 0, 1));
      this.camera.updateProjectionMatrix();
    }

    const damp = clamp(dt * (isAiming ? 16.0 : this.introTimer > 0 ? 10.0 : 4.8), 0, 1);
    if (!this.cameraSnapped && (this.cameraMode === 'hub_showcase' || this.cameraMode === 'preview')) {
      this.cameraSnapped = true;
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
    } else {
      this.camPos.lerp(desiredPos, damp);
      this.camLook.lerp(desiredLook, damp);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private renderHudOverlay(state: RenderContextState, dpr: number): void {
    const ctx = this.hudCtx;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 0. Subtle cinema broadcast vignette around canvas edges
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.38, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4,6,11,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 1. Score! Hero finger-drawn curve highlight + NBA 2K Live Shot-Timing Arc Meter + Tactical Badge
    if (state.aim) {
      if (state.aim.drawnStroke && state.aim.drawnStroke.length > 2) {
        const origin = state.aim.drawnStroke[0];
        ctx.save();
        // Subtle swipe-origin / pull-back-to-cancel anchor ring
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, state.aim.kind === 'cancel' ? 24 : 18, 0, Math.PI * 2);
        ctx.fillStyle = state.aim.kind === 'cancel' ? 'rgba(148, 163, 184, 0.28)' : 'rgba(255, 255, 255, 0.08)';
        ctx.strokeStyle = state.aim.kind === 'cancel' ? 'rgba(226, 232, 240, 0.85)' : 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = state.aim.kind === 'cancel' ? 2.2 : 1.5;
        ctx.fill();
        ctx.stroke();

        if (state.aim.kind !== 'cancel') {
          ctx.beginPath();
          for (let i = 0; i < state.aim.drawnStroke.length; i++) {
            const pt = state.aim.drawnStroke[i];
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.shadowColor =
            state.aim.kind === 'drive'
              ? 'rgba(56, 189, 248, 0.85)'
              : state.aim.kind === 'dunk' || state.aim.kind === 'lob'
                ? 'rgba(255, 159, 28, 0.85)'
                : state.aim.quality >= 0.72
                  ? 'rgba(39, 201, 109, 0.82)'
                  : state.aim.quality >= 0.45
                    ? 'rgba(230, 179, 37, 0.82)'
                    : 'rgba(229, 77, 66, 0.82)';
          ctx.shadowBlur = 12;
          ctx.strokeStyle = 'rgba(248, 245, 239, 0.64)';
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // NBA 2K / Score! Hero Curved Shot-Release Timing Arc Meter (Green Sweet Spot!)
      if (
        state.aim.kind === 'shot' &&
        typeof state.aim.timingPhase === 'number' &&
        typeof state.aim.timingSweetStart === 'number' &&
        typeof state.aim.timingSweetEnd === 'number'
      ) {
        const holder = state.actors.find((a) => a.hasBall) ?? state.actors.find((a) => a.isHero);
        const anchor = holder
          ? this.projectWorldToScreen(holder.pos.x, holder.pos.y, 1.95 + holder.z)
          : { x: w * 0.56, y: h * 0.56, visible: true };
        const mx = clamp(anchor.x + 68, 86, w - 86);
        const my = clamp(anchor.y - 24, 96, h - 108);
        const rad = 46;
        const startAng = Math.PI * 0.82;
        const endAng = Math.PI * 0.12; // sweeps upward counterclockwise!
        const mapAng = (t: number) => lerp(startAng, endAng, clamp(t, 0, 1));
        const inGreen =
          state.aim.timingPhase >= state.aim.timingSweetStart &&
          state.aim.timingPhase <= state.aim.timingSweetEnd;

        ctx.save();
        // Dark translucent curved backing
        ctx.lineWidth = 11;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(8, 12, 20, 0.84)';
        ctx.beginPath();
        ctx.arc(mx, my, rad, startAng, endAng, true);
        ctx.stroke();

        // Outer metallic track rim
        ctx.lineWidth = 7;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.beginPath();
        ctx.arc(mx, my, rad, startAng, endAng, true);
        ctx.stroke();

        // Glowing EMERALD GREEN Sweet-Spot Release Window!
        ctx.lineWidth = 8.5;
        ctx.shadowColor = '#27c96d';
        ctx.shadowBlur = inGreen ? 16 : 8;
        ctx.strokeStyle = inGreen ? '#4ade80' : '#27c96d';
        ctx.beginPath();
        ctx.arc(
          mx,
          my,
          rad,
          mapAng(state.aim.timingSweetStart),
          mapAng(state.aim.timingSweetEnd),
          true,
        );
        ctx.stroke();

        // Live animated progress fill up to timing needle
        ctx.shadowBlur = 0;
        ctx.lineWidth = 5;
        ctx.strokeStyle = inGreen ? '#86efac' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(mx, my, rad, startAng, mapAng(state.aim.timingPhase), true);
        ctx.stroke();

        // Bright Release Needle Dot
        const na = mapAng(state.aim.timingPhase);
        const nx = mx + Math.cos(na) * rad;
        const ny = my + Math.sin(na) * rad;
        ctx.fillStyle = inGreen ? '#ffffff' : '#fde68a';
        ctx.shadowColor = inGreen ? '#27c96d' : '#f59e0b';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(nx, ny, inGreen ? 6.5 : 5.2, 0, Math.PI * 2);
        ctx.fill();

        // Compact Timing Caption
        ctx.shadowBlur = 0;
        ctx.font = '800 10.5px "Barlow Condensed", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = inGreen ? '#4ade80' : '#f8f5ef';
        ctx.fillText(inGreen ? '¡SUELTA · VERDE!' : 'TIMING DE TIRO', mx + 20, my + rad + 12);
        ctx.restore();
      }

      // Dual-Line Tactical Action & Shot Probability Pill
      const last = state.aim.points[state.aim.points.length - 1];
      if (last) {
        const sp = this.projectWorldToScreen(last.x, last.y, last.z + 0.55);
        if (sp.visible && state.aim.label) {
          ctx.save();
          ctx.font = '800 12px "Inter", system-ui, sans-serif';
          const mainW = ctx.measureText(state.aim.label).width;
          ctx.font = '600 10.5px "Inter", system-ui, sans-serif';
          const subText = state.aim.subLabel ?? '';
          const subW = subText ? ctx.measureText(subText).width : 0;
          const tw = Math.max(mainW, subW) + 22;
          const th = subText ? 38 : 24;
          const px = clamp(sp.x - tw * 0.5, 10, w - tw - 10);
          const py = clamp(sp.y - th - 10, 56, h - th - 14);
          const borderCol =
            state.aim.kind === 'cancel'
              ? '#94a3b8'
              : state.aim.kind === 'drive'
                ? '#38bdf8'
                : state.aim.kind === 'dunk' || state.aim.kind === 'lob'
                  ? '#ff9f1c'
                  : state.aim.quality >= 0.72
                    ? '#27c96d'
                    : state.aim.quality >= 0.45
                      ? '#e6b325'
                      : '#e54d42';

          ctx.fillStyle = 'rgba(9, 13, 21, 0.90)';
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(px, py, tw, th, 6);
          ctx.fill();
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '800 12px "Inter", system-ui, sans-serif';
          ctx.fillStyle = '#f8f5ef';
          ctx.fillText(state.aim.label, px + tw * 0.5, subText ? py + 13 : py + 12);
          if (subText) {
            ctx.font = '600 10.5px "Inter", system-ui, sans-serif';
            ctx.fillStyle = borderCol;
            ctx.fillText(subText, px + tw * 0.5, py + 27);
          }
          ctx.restore();
        }
      }
    }

    // 2. Sleek Minimal Broadcast Micro-Tags above offensive players (skip in creation preview & hub showcase)
    if (this.cameraMode !== 'preview' && this.cameraMode !== 'hub_showcase') {
      for (const actor of state.actors) {
        if (actor.team !== 'offense') continue;
        const head = this.projectWorldToScreen(actor.pos.x, actor.pos.y, 2.24 + actor.z);
        if (!head.visible) continue;
        const label = actor.isHero
          ? `TÚ #${actor.number}`
          : `${(actor.name.split(' ').slice(-1)[0] || actor.name).toUpperCase()} #${actor.number}`;
        ctx.save();
        ctx.font = '700 10px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const bx = head.x - tw * 0.5;
        const by = head.y - 16;
        ctx.fillStyle = actor.isHero ? 'rgba(232, 93, 34, 0.85)' : 'rgba(11, 15, 23, 0.72)';
        ctx.strokeStyle = actor.isHero ? 'rgba(255, 245, 235, 0.85)' : 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 16, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8f5ef';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, head.x, by + 8);
        ctx.restore();
      }
    }

    // 3. Broadcast Slow-Motion Replay Badge
    if (state.replayActive) {
      ctx.save();
      ctx.fillStyle = 'rgba(10, 13, 19, 0.86)';
      ctx.strokeStyle = '#e54d42';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(14, 14, 138, 28, 4);
      ctx.fill();
      ctx.stroke();

      const pulse = 0.5 + 0.5 * Math.sin(state.time * 12);
      ctx.fillStyle = `rgba(229, 77, 66, ${0.55 + 0.45 * pulse})`;
      ctx.beginPath();
      ctx.arc(28, 28, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 13px "Barlow Condensed", system-ui, sans-serif';
      ctx.fillStyle = '#f4efe6';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('REPLAY 3D · 0.4×', 40, 28);
      ctx.restore();
    }

    // 4. Broadcast Callout Banner
    if (state.callout) {
      const c = state.callout;
      const progress = c.age / c.duration;
      const alpha = progress < 0.14 ? progress / 0.14 : progress > 0.78 ? (1 - progress) / 0.22 : 1;
      const scale = progress < 0.14 ? lerp(0.84, 1.03, progress / 0.14) : 1.0;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(w * 0.5, h * 0.44);
      ctx.scale(scale, scale);

      ctx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
      const titleW = ctx.measureText(c.text).width;
      ctx.font = '600 13px "Inter", system-ui, sans-serif';
      const subW = c.subtext ? ctx.measureText(c.subtext).width : 0;
      const boxW = Math.max(210, Math.max(titleW, subW) + 46);
      const boxH = c.subtext ? 66 : 46;

      ctx.fillStyle = 'rgba(10, 13, 20, 0.9)';
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
      ctx.fillStyle = c.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.text, 0, c.subtext ? -9 : 0);

      if (c.subtext) {
        ctx.font = '600 13px "Inter", system-ui, sans-serif';
        ctx.fillStyle = '#f4efe6';
        ctx.fillText(c.subtext, 0, 17);
      }
      ctx.restore();
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.ballTexStandard?.dispose();
    this.ballTexMoney?.dispose();
    this.backboardTexNormal?.dispose();
    this.backboardTexBuzzer?.dispose();
    this.shotClockTex?.dispose();
    this.floorReflector?.dispose();
    this.jumbotronTex?.dispose();
    this.ledRibbonTex?.dispose();
    this.cutDotGeo?.dispose();
    this.cutDotMat?.dispose();
    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
    this.disposableTextures = [];
    this.verletNet?.dispose();
    this.verletNet = null;
    this.atmosphereFX?.dispose();
    this.atmosphereFX = null;
    this.bloomPass?.dispose();
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.envRenderTarget?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
  }
}
