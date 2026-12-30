import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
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
  getArenaBackdropTexture,
  paintJumbotronCanvas,
  updateShotClockCanvas,
} from './textures3d.ts';
import { loadGameSettings, type GraphicsQuality } from '../sim/settings.ts';

export type CameraMode3D = 'score_hero' | 'courtside' | 'broadcast' | 'preview';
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

interface FanSeatAnchor {
  x: number;
  y: number;
  z: number;
  rotY: number;
  phase: number;
  scaleY: number;
}

/**
 * Photorealistic 3D Broadcast WebGL Basketball Stage powered by Three.js:
 * - Studio Arena IBL (PMREMGenerator + RoomEnvironment) + ACES Filmic Tone Mapping + Hardware MSAA
 * - 2048x2048 Photographic Varnished Maple Hardwood with Clearcoat Physical reflections
 * - Multi-Tiered 3D Stadium Architecture: Stepped Lower Stands, VIP Skyboxes, Vomitories, Live Animated 3D Front-Row Crowd,
 *   Official LED Scorer's Table, Textured Championship & Retired-Jersey Banners & 4-Sided Jumbotron Cube
 * - Realistic 1.98m Microsoft Rocketbox 3D Athletes with Custom 3D Sneakers & Sleeves
 * - 3D VFX Particle Bursts (Green Swish Sparks, Dunk Shockwave, Crossover Chalk, Victory Confetti) & Dynamic Ball Trail
 * - Stable Camera-Lock during Score! Hero Swiping + Courtside & Broadcast TV Cameras + Orbital Replay + FOV Kick
 */
export class CourtStage3D {
  private container: HTMLElement;
  private webglCanvas: HTMLCanvasElement | null = null;
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private renderer: THREE.WebGLRenderer | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private raycaster = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private fallbackMode = false;
  private cameraMode: CameraMode3D;
  private arenaStyle: ArenaStyle;
  private isDerby: boolean;
  private graphicsQuality: GraphicsQuality;
  private reducedMotion = false;

  private camPos = new THREE.Vector3(0, 6.2, 14.8);
  private camLook = new THREE.Vector3(0, 1.5, 3.0);
  private wasAimingLastFrame = false;
  private aimLockedPos = new THREE.Vector3(0, 6.2, 14.8);
  private aimLockedLook = new THREE.Vector3(0, 1.5, 3.0);
  private fovKick = 0;
  private lastClockRendered = -999;
  private lastShotClockText = '';
  private lastScoreKey = '';

  private playerRigs = new Map<string, PlayerRig3D>();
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
  private refereeRightArm: THREE.Mesh | null = null;
  private refereeSignalTimer = 0;

  // Instanced Animated 3D Front-Row Crowd + Dynamic Celebration LED Rings
  private fanTorsoMesh: THREE.InstancedMesh | null = null;
  private fanHeadMesh: THREE.InstancedMesh | null = null;
  private fanAnchors: FanSeatAnchor[] = [];
  private fanDummy = new THREE.Object3D();
  private arenaAccentMats: THREE.MeshBasicMaterial[] = [];
  private arenaBaseAccentHex = 0xe6b325;
  private arenaCelebrationTimer = 0;
  private arenaCelebrationHex = 0x22e58b;
  private disposableTextures: THREE.Texture[] = [];

  private netMesh: THREE.Mesh | null = null;
  private netBasePositions: Float32Array | null = null;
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
    container.style.position = 'relative';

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
      const maxDpr = this.graphicsQuality === 'high' ? 2 : this.graphicsQuality === 'medium' ? 1.5 : 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;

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

  public setShotTrailAccent(mode: 'normal' | 'green' | 'fire'): void {
    this.shotTrailMode = mode;
  }

  public triggerJuice(kind: JuiceVfxKind, worldPos?: { x: number; y: number; z: number }): void {
    if (this.fallbackMode || !this.vfxParticles.length) return;
    if (kind === 'dunk') {
      if (!this.reducedMotion) this.fovKick = Math.max(this.fovKick, 4.4);
      this.refereeSignalTimer = 1.4;
      this.arenaCelebrationTimer = 1.85;
      this.arenaCelebrationHex = 0xff6a1a;
    } else if (kind === 'green_swish') {
      if (!this.reducedMotion) this.fovKick = Math.max(this.fovKick, 2.2);
      this.refereeSignalTimer = 1.2;
      this.arenaCelebrationTimer = 1.45;
      this.arenaCelebrationHex = 0x22e58b;
    } else if (kind === 'confetti') {
      this.arenaCelebrationTimer = 2.4;
      this.arenaCelebrationHex = 0xf5b700;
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

    const bgHex = isGym ? 0x1a1714 : isNba ? 0x06080f : 0x090c14;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, isGym ? 0.0055 : 0.0075);
    this.scene = scene;

    // Telephoto broadcast lens (37° FOV gives realistic NBA/EuroLeague TV compression!)
    const camera = new THREE.PerspectiveCamera(37, 16 / 9, 0.25, 110);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    this.camera = camera;

    // 1. Subtle Studio Arena IBL Environment Map for realistic clearcoat parquet & skin highlights!
    if (this.renderer) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRenderTarget = pmrem.fromScene(roomEnv, 0.05);
        scene.environment = this.envRenderTarget.texture;
        scene.environmentIntensity = 0.28;
        roomEnv.dispose();
        pmrem.dispose();
      } catch {
        // Safe fallback without IBL
      }
    }

    // 2. Crisp Broadcast 3-Point Arena Lighting Rig (High-Contrast TV Sports Photography!)
    const hemi = new THREE.HemisphereLight(
      isGym ? 0xfff4e2 : 0xdce8ff,
      isGym ? 0x453222 : 0x221a12,
      isGym ? 0.55 : 0.45,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, isNba ? 1.55 : 1.38);
    keyLight.position.set(5.5, 16.5, 10.5);
    keyLight.castShadow = true;
    const shadowRes = this.graphicsQuality === 'high' ? 2048 : 1024;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 40;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    // Focused overhead arena spotlights (sculpt warm specular sheen across the lacquered maple!)
    const courtSpot1 = new THREE.SpotLight(0xfff3de, isNba ? 18 : 13, 32, Math.PI / 3.2, 0.72, 1.5);
    courtSpot1.position.set(-4.2, 12.5, 5.2);
    courtSpot1.target.position.set(0, 0, 4.5);
    scene.add(courtSpot1);
    scene.add(courtSpot1.target);

    const courtSpot2 = new THREE.SpotLight(0xeef5ff, isNba ? 14 : 10, 32, Math.PI / 3.2, 0.72, 1.5);
    courtSpot2.position.set(4.5, 12.5, 6.8);
    courtSpot2.target.position.set(0, 0, 5.2);
    scene.add(courtSpot2);
    scene.add(courtSpot2.target);

    // Crisp rim back-light to separate players cleanly against darkened stands
    const rimBackLight = new THREE.DirectionalLight(0xbcd6ff, 0.52);
    rimBackLight.position.set(-4, 8.5, -9);
    scene.add(rimBackLight);

    // 3. 2048x2048 Photographic Maple Hardwood Floor with Balanced Polyurethane Clearcoat!
    const { map, roughnessMap, bumpMap } = createCourtTextures({
      homeColor: options.homeColor,
      awayColor: options.awayColor,
      homeShort: options.homeShort,
      arenaStyle: options.arenaStyle,
    });
    this.courtKey = `${options.homeColor}|${options.awayColor}|${options.homeShort}|${options.arenaStyle}`;

    // Real-time planar glossy floor reflection mirror layered beneath the waxed maple clearcoat (skipped on Performance)
    if (this.graphicsQuality !== 'performance') {
      const reflectorGeo = new THREE.PlaneGeometry(19, 18);
      const reflector = new Reflector(reflectorGeo, {
        clipBias: 0.003,
        textureWidth: 256,
        textureHeight: 256,
        color: isGym ? 0x6f737c : 0x828894,
        multisample: 0,
      });
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(0, -0.004, 7.5);
      scene.add(reflector);
      this.floorReflector = reflector;
    }

    const courtGeo = new THREE.PlaneGeometry(19, 18);
    const courtMat = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap,
      bumpMap,
      bumpScale: 0.005,
      roughness: isGym ? 0.42 : 0.34,
      metalness: 0.03,
      clearcoat: isGym ? 0.65 : 0.92,
      clearcoatRoughness: isGym ? 0.22 : 0.12,
      envMapIntensity: isGym ? 0.45 : 0.68,
      transparent: this.graphicsQuality !== 'performance',
      opacity: this.graphicsQuality !== 'performance' ? (isGym ? 0.88 : 0.82) : 1.0,
    });
    const courtMesh = new THREE.Mesh(courtGeo, courtMat);
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.position.set(0, 0.001, 7.5);
    courtMesh.receiveShadow = true;
    scene.add(courtMesh);
    this.courtMesh = courtMesh;

    // Deep arena concrete floor surrounding the court
    const outerFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.92 }),
    );
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = -0.02;
    scene.add(outerFloor);

    // 4. Pro Hydraulic NBA/FIBA Basketball Hoop, Stitched Vinyl Stanchion, Glass Backboard & Live 3D LED Shot Clock
    this.buildHoopRig(scene, options.homeColor, options.homeShort);

    // 5. Photorealistic Stadium Bowl, LED Ribbon Boards, Broadcast Cameras, Contoured Benches & Volumetric Spotlights
    this.buildArenaArchitecture(scene, options);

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

    // Breakaway Orange Steel Rim + Mounting Plate + Gusset Brackets
    const rimPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.12, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xd94816, roughness: 0.32, metalness: 0.65 }),
    );
    rimPlate.position.set(0, HOOP_POS.z - 0.03, 1.26);
    hoopGroup.add(rimPlate);

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xec5014,
      roughness: 0.24,
      metalness: 0.68,
    });
    const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(RIM_RADIUS, 0.022, 14, 36), rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.set(HOOP_POS.x, HOOP_POS.z, HOOP_POS.y);
    rimMesh.castShadow = true;
    hoopGroup.add(rimMesh);

    // Vertex-Deforming 3D Woven Nylon Net
    const netGeo = new THREE.CylinderGeometry(RIM_RADIUS * 0.96, RIM_RADIUS * 0.56, 0.46, 18, 7, true);
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xf6f6f2,
      wireframe: true,
      transparent: true,
      opacity: 0.88,
      roughness: 0.75,
    });
    const netMesh = new THREE.Mesh(netGeo, netMat);
    netMesh.position.set(HOOP_POS.x, HOOP_POS.z - 0.24, HOOP_POS.y);
    hoopGroup.add(netMesh);
    this.netMesh = netMesh;
    this.netBasePositions = new Float32Array((netGeo.attributes.position as THREE.BufferAttribute).array);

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

    // Live Sideline Atmosphere: Seated Bench Players, Head Coaches & Striped 3D Referee!
    const skinMatA = new THREE.MeshStandardMaterial({ color: 0xc98f66, roughness: 0.72 });
    const skinMatB = new THREE.MeshStandardMaterial({ color: 0x7a4d30, roughness: 0.72 });
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x181d29, roughness: 0.65 });
    const refPantsMat = new THREE.MeshStandardMaterial({ color: 0x12141a, roughness: 0.75 });
    const refShirtCanvas = document.createElement('canvas');
    refShirtCanvas.width = 64;
    refShirtCanvas.height = 64;
    const rCtx = refShirtCanvas.getContext('2d')!;
    for (let s = 0; s < 8; s++) {
      rCtx.fillStyle = s % 2 === 0 ? '#d8dde6' : '#1b2029';
      rCtx.fillRect(s * 8, 0, 8, 64);
    }
    const refShirtTex = new THREE.CanvasTexture(refShirtCanvas);
    refShirtTex.colorSpace = THREE.SRGBColorSpace;
    const refShirtMat = new THREE.MeshStandardMaterial({ map: refShirtTex, roughness: 0.7 });

    // 3D Sideline Referee standing along baseline/wing with animated signal arm
    const refGroup = new THREE.Group();
    refGroup.position.set(-7.65, 0, 2.05);
    refGroup.rotation.y = Math.PI * 0.36;
    const refLegs = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.14, 0.88, 10), refPantsMat);
    refLegs.position.y = 0.44;
    refLegs.castShadow = true;
    refGroup.add(refLegs);
    const refTorso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), refShirtMat);
    refTorso.position.y = 1.16;
    refTorso.castShadow = true;
    refGroup.add(refTorso);
    const refHead = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skinMatA);
    refHead.position.y = 1.58;
    refGroup.add(refHead);
    const refArmGeo = new THREE.BoxGeometry(0.1, 0.46, 0.1);
    refArmGeo.translate(0, -0.2, 0);
    const refLeftArm = new THREE.Mesh(refArmGeo, refShirtMat);
    refLeftArm.position.set(-0.26, 1.38, 0);
    refGroup.add(refLeftArm);
    const refRightArm = new THREE.Mesh(refArmGeo, refShirtMat);
    refRightArm.position.set(0.26, 1.38, 0);
    refGroup.add(refRightArm);
    this.refereeRightArm = refRightArm;
    scene.add(refGroup);

    // Standing Head Coaches beside each team bench + Seated Substitutes
    for (const side of [-1, 1] as const) {
      const coach = new THREE.Group();
      coach.position.set(side * 8.45, 0, 2.15);
      coach.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      const cLegs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.86, 8), suitMat);
      cLegs.position.y = 0.43;
      coach.add(cLegs);
      const cTorso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.24), suitMat);
      cTorso.position.y = 1.15;
      cTorso.castShadow = true;
      coach.add(cTorso);
      const cHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), side === -1 ? skinMatA : skinMatB);
      cHead.position.y = 1.56;
      coach.add(cHead);
      scene.add(coach);

      const benchJerseyMat = side === -1 ? homeBenchMat : awayBenchMat;
      for (const idx of [1, 3, 4]) {
        const z = 2.6 + idx * 0.92;
        const sub = new THREE.Group();
        sub.position.set(side * 8.95, 0, z);
        sub.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        const sTorso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.22), benchJerseyMat);
        sTorso.position.y = 0.78;
        sTorso.castShadow = true;
        sub.add(sTorso);
        const sHead = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), idx % 2 === 0 ? skinMatA : skinMatB);
        sHead.position.y = 1.15;
        sub.add(sHead);
        scene.add(sub);
      }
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

    // 3. MULTI-TIERED 3D STADIUM ARCHITECTURE: Stepped Lower Bowl Stands + VIP Courtside Row + Live Animated 3D Crowd!
    const baseAccentHex = isNba ? 0xe6b325 : isGym ? 0xff9a3c : new THREE.Color(options.homeColor).getHex();
    this.arenaBaseAccentHex = baseAccentHex;
    const makeAccentMat = (side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshBasicMaterial({ color: baseAccentHex, side });
      this.arenaAccentMats.push(m);
      return m;
    };

    const riserMat = new THREE.MeshStandardMaterial({
      color: isGym ? 0x5c422c : 0x161b26,
      roughness: isGym ? 0.72 : 0.85,
      metalness: isGym ? 0.05 : 0.22,
    });
    const seatRowMat = new THREE.MeshStandardMaterial({
      color: isGym ? 0x875e38 : new THREE.Color(options.homeColor).multiplyScalar(0.38),
      roughness: 0.62,
      metalness: 0.1,
    });
    const aisleStepMat = makeAccentMat(THREE.FrontSide);

    // 3 real 3D physical lower-bowl terraces behind the baseline AND along both sidelines
    const fanAnchors: FanSeatAnchor[] = [];
    for (let tier = 0; tier < 3; tier++) {
      const riserH = 0.56 + tier * 0.58;
      const baseZ = -2.42 - tier * 0.88;
      // Baseline stepped concrete/timber terrace + bench/seat rail
      const baseTier = new THREE.Mesh(new THREE.BoxGeometry(22.4, riserH, 0.86), riserMat);
      baseTier.position.set(0, riserH * 0.5, baseZ);
      baseTier.receiveShadow = true;
      scene.add(baseTier);

      const baseSeats = new THREE.Mesh(new THREE.BoxGeometry(21.6, 0.16, 0.36), seatRowMat);
      baseSeats.position.set(0, riserH + 0.08, baseZ + 0.16);
      scene.add(baseSeats);

      // Populate live 3D front-row spectators across baseline tiers (skip center aisle strips!)
      for (let fx = -9.4; fx <= 9.4; fx += 0.98) {
        if (Math.abs(fx - -5.0) < 0.45 || Math.abs(fx - 5.0) < 0.45) continue;
        fanAnchors.push({
          x: fx + ((tier % 2) * 0.22 - 0.11),
          y: riserH,
          z: baseZ + 0.14,
          rotY: 0,
          phase: fx * 1.73 + tier * 2.41,
          scaleY: 0.92 + Math.abs(Math.sin(fx * 5.1 + tier)) * 0.18,
        });
      }

      // Left & right sideline stepped terraces
      for (const side of [-1, 1] as const) {
        const sx = side * (10.42 + tier * 0.88);
        const sideTier = new THREE.Mesh(new THREE.BoxGeometry(0.86, riserH, 18.8), riserMat);
        sideTier.position.set(sx, riserH * 0.5, 7.2);
        sideTier.receiveShadow = true;
        scene.add(sideTier);

        const sideSeats = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 18.2), seatRowMat);
        sideSeats.position.set(sx - side * 0.16, riserH + 0.08, 7.2);
        scene.add(sideSeats);

        if (tier < 2) {
          for (let fz = 0.2; fz <= 12.6; fz += 1.38) {
            if (Math.abs(fz - 6.4) < 0.55) continue;
            fanAnchors.push({
              x: sx - side * 0.14,
              y: riserH,
              z: fz,
              rotY: side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5,
              phase: fz * 1.91 + side * 3.1 + tier,
              scaleY: 0.92 + Math.abs(Math.cos(fz * 4.3 + tier)) * 0.18,
            });
          }
        }
      }
    }

    // Illuminated LED Stair Aisle Strips cutting cleanly through the lower stands (classic arena depth!)
    for (const ax of [-5.0, 5.0]) {
      for (let step = 0; step < 3; step++) {
        const ledStep = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.06), aisleStepMat);
        ledStep.position.set(ax, 0.58 + step * 0.58, -1.98 - step * 0.88);
        scene.add(ledStep);
      }
    }

    // Instanced Animated 3D Spectators (only 2 draw calls for ~96 live cheering fans in front rows!)
    this.fanAnchors = fanAnchors;
    if (fanAnchors.length > 0) {
      const torsoGeo = new THREE.BoxGeometry(0.34, 0.44, 0.2);
      const headGeo = new THREE.SphereGeometry(0.115, 8, 7);
      const fanTorsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
      const fanHeadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
      const torsoInst = new THREE.InstancedMesh(torsoGeo, fanTorsoMat, fanAnchors.length);
      const headInst = new THREE.InstancedMesh(headGeo, fanHeadMat, fanAnchors.length);

      const homeCol = new THREE.Color(options.homeColor);
      const awayCol = new THREE.Color(options.awayColor);
      const jerseyPalette = [
        homeCol,
        homeCol.clone().multiplyScalar(0.72),
        new THREE.Color(0x1f2533),
        new THREE.Color(0x2c3345),
        new THREE.Color(0xe6e1d8),
        awayCol.clone().multiplyScalar(0.82),
        new THREE.Color(0x3a2a24),
      ];
      const skinPalette = [
        new THREE.Color(0xdca982),
        new THREE.Color(0xbf845b),
        new THREE.Color(0x8a5636),
        new THREE.Color(0x633b23),
        new THREE.Color(0xe8be9c),
      ];

      for (let i = 0; i < fanAnchors.length; i++) {
        const a = fanAnchors[i];
        this.fanDummy.position.set(a.x, a.y + 0.34 * a.scaleY, a.z);
        this.fanDummy.rotation.set(0, a.rotY, 0);
        this.fanDummy.scale.set(1, a.scaleY, 1);
        this.fanDummy.updateMatrix();
        torsoInst.setMatrixAt(i, this.fanDummy.matrix);
        torsoInst.setColorAt(i, jerseyPalette[i % jerseyPalette.length]);

        this.fanDummy.position.set(a.x, a.y + 0.67 * a.scaleY, a.z);
        this.fanDummy.scale.set(1, 1, 1);
        this.fanDummy.updateMatrix();
        headInst.setMatrixAt(i, this.fanDummy.matrix);
        headInst.setColorAt(i, skinPalette[(i * 3 + 1) % skinPalette.length]);
      }
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
      if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;
      scene.add(torsoInst);
      scene.add(headInst);
      this.fanTorsoMesh = torsoInst;
      this.fanHeadMesh = headInst;
    }

    // 3b. SEAMLESS CURVED 360° UPPER STADIUM BOWL behind the physical lower terraces (pushed slightly back for true depth!)
    const crowdTex = getArenaBackdropTexture(style);
    const bowlTex = crowdTex.clone();
    bowlTex.needsUpdate = true;
    bowlTex.wrapS = THREE.RepeatWrapping;
    bowlTex.wrapT = THREE.ClampToEdgeWrapping;
    bowlTex.repeat.set(isGym ? 5 : 6, 1);
    this.disposableTextures.push(bowlTex);

    const standBrightness = isGym ? 0xdad2c8 : isNba ? 0xb4c0d8 : 0xc2cad8;
    const bowlMat = new THREE.MeshStandardMaterial({
      map: bowlTex,
      color: standBrightness,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.08,
      side: THREE.BackSide,
    });

    const bowlGeo = new THREE.CylinderGeometry(19.2, 13.8, 12.0, 56, 1, true);
    const stadiumBowl = new THREE.Mesh(bowlGeo, bowlMat);
    stadiumBowl.scale.set(1.08, 1.0, 0.86);
    stadiumBowl.position.set(0, 6.2, 5.4);
    scene.add(stadiumBowl);

    // Architectural Upper-Deck Balcony Fascia + 360° Reactive LED Ribbon + VIP Glass Skyboxes / Gym Windows!
    const fasciaRingGeo = new THREE.CylinderGeometry(16.85, 16.5, 0.72, 56, 1, true);
    const fasciaRing = new THREE.Mesh(
      fasciaRingGeo,
      new THREE.MeshStandardMaterial({ color: isGym ? 0x2a231c : 0x0a0e17, roughness: 0.45, metalness: 0.65, side: THREE.BackSide }),
    );
    fasciaRing.scale.set(1.08, 1.0, 0.86);
    fasciaRing.position.set(0, 6.55, 5.4);
    scene.add(fasciaRing);

    const ledRingGeo = new THREE.CylinderGeometry(16.46, 16.38, 0.18, 56, 1, true);
    const ledRing = new THREE.Mesh(ledRingGeo, makeAccentMat(THREE.BackSide));
    ledRing.scale.set(1.08, 1.0, 0.86);
    ledRing.position.set(0, 6.52, 5.4);
    scene.add(ledRing);

    if (isGym) {
      // Municipal Gym Identity: Warm high clerestory windows & timber architectural ribs!
      const windowMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8, transparent: true, opacity: 0.46 });
      const timberRibMat = new THREE.MeshStandardMaterial({ color: 0x4f3622, roughness: 0.78 });
      for (let i = -3; i <= 3; i++) {
        const wx = i * 3.1;
        const winPane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.25), windowMat);
        winPane.position.set(wx, 8.65, -7.8);
        scene.add(winPane);
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 6.5, 0.32), timberRibMat);
        rib.position.set(wx + 1.55, 7.6, -7.6);
        scene.add(rib);
      }
    } else {
      // Pro EuroLeague & NBA Arena Identity: Illuminated VIP Skybox Suites + Recessed Vomitory Tunnels!
      const skyboxGlassMat = new THREE.MeshBasicMaterial({
        color: isNba ? 0xffefc9 : 0xdce8ff,
        transparent: true,
        opacity: isNba ? 0.32 : 0.22,
      });
      const skyboxFrameMat = new THREE.MeshStandardMaterial({ color: 0x101521, roughness: 0.42, metalness: 0.75 });
      for (let i = -4; i <= 4; i++) {
        const sx = i * 2.55;
        const suiteBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.15, 0.16), skyboxFrameMat);
        suiteBox.position.set(sx, 7.52, -7.45);
        scene.add(suiteBox);
        const suiteGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 0.84), skyboxGlassMat);
        suiteGlass.position.set(sx, 7.52, -7.35);
        scene.add(suiteGlass);
      }
      // Illuminated Player / Crowd Vomitory Tunnels under the upper fascia (left & right corners behind basket)
      const tunnelDarkMat = new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.95 });
      const tunnelGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe8bd, transparent: true, opacity: 0.65 });
      for (const vx of [-7.8, 7.8]) {
        const vomFrame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.2, 0.5), skyboxFrameMat);
        vomFrame.position.set(vx, 3.1, -5.65);
        scene.add(vomFrame);
        const vomOpening = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.85), tunnelDarkMat);
        vomOpening.position.set(vx, 2.95, -5.38);
        scene.add(vomOpening);
        const vomStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.12), tunnelGlowMat);
        vomStrip.position.set(vx, 3.82, -5.36);
        scene.add(vomStrip);
      }
    }

    // Dark architectural arena ceiling dome cap so upper rafters never show empty void
    const roofCap = new THREE.Mesh(
      new THREE.CircleGeometry(24, 32),
      new THREE.MeshStandardMaterial({ color: 0x070a10, roughness: 0.95, side: THREE.DoubleSide }),
    );
    roofCap.rotation.x = Math.PI / 2;
    roofCap.position.set(0, 12.1, 5.0);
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
    const cw = Math.max(300, Math.round(rect.width));
    const ch = Math.max(220, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (cw !== this.width || ch !== this.height || this.hudCanvas.width !== Math.round(cw * dpr)) {
      this.width = cw;
      this.height = ch;
      this.hudCanvas.width = Math.round(cw * dpr);
      this.hudCanvas.height = Math.round(ch * dpr);
      if (this.renderer && this.camera) {
        this.renderer.setSize(cw, ch, false);
        this.camera.aspect = cw / ch;
        this.camera.updateProjectionMatrix();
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

    // Sideline Referee Arm Signal Animation on Swishes / Dunks
    if (this.refereeRightArm) {
      if (this.refereeSignalTimer > 0) {
        this.refereeSignalTimer = Math.max(0, this.refereeSignalTimer - dt);
        this.refereeRightArm.rotation.x = lerp(this.refereeRightArm.rotation.x, -2.55, clamp(dt * 12, 0, 1));
      } else {
        this.refereeRightArm.rotation.x = lerp(this.refereeRightArm.rotation.x, -0.1, clamp(dt * 7, 0, 1));
      }
    }

    // 5. Vertex-Deforming 3D Elastic Nylon Net Ripple
    if (this.netMesh && this.netBasePositions) {
      const geo = this.netMesh.geometry;
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const ripple = Math.min(1.6, Math.abs(state.ball.netWave) * 1.4);
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = this.netBasePositions[i];
        const by = this.netBasePositions[i + 1];
        const bz = this.netBasePositions[i + 2];
        const downFactor = clamp((0.23 - by) / 0.46, 0, 1);
        const swell = ripple > 0.01 ? Math.sin(state.time * 28 - downFactor * 4) * ripple * 0.16 * downFactor : 0;
        const flare = 1 + swell + ripple * 0.14 * downFactor;
        arr[i] = bx * flare;
        arr[i + 1] = by + ripple * 0.07 * downFactor;
        arr[i + 2] = bz * flare;
      }
      posAttr.needsUpdate = true;
    }

    // 6. Animate Twinkling Crowd Camera Flashes, Reactive Celebration LED Rings, Live 3D Spectators & Spotlight Sweep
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

    // Animate Live 3D Front-Row Spectators (idle subtle sway -> stand & bounce on high excitement!)
    if (this.fanTorsoMesh && this.fanHeadMesh && this.fanAnchors.length > 0 && !this.reducedMotion) {
      const excited = clamp((state.crowdExcitement - 0.35) / 0.65, 0, 1);
      const cheerRate = 5.5 + excited * 7.0;
      for (let i = 0; i < this.fanAnchors.length; i++) {
        const a = this.fanAnchors[i];
        const hop = excited > 0.12
          ? Math.abs(Math.sin(state.time * cheerRate + a.phase)) * (0.14 + excited * 0.24)
          : Math.sin(state.time * 1.9 + a.phase) * 0.015;
        const standLift = excited * 0.14;
        const sway = Math.sin(state.time * (2.2 + excited * 4.5) + a.phase) * (0.04 + excited * 0.08);
        this.fanDummy.position.set(a.x, a.y + 0.34 * a.scaleY + standLift + hop, a.z);
        this.fanDummy.rotation.set(0, a.rotY, sway);
        this.fanDummy.scale.set(1, a.scaleY, 1);
        this.fanDummy.updateMatrix();
        this.fanTorsoMesh.setMatrixAt(i, this.fanDummy.matrix);

        this.fanDummy.position.set(a.x, a.y + 0.67 * a.scaleY + standLift + hop * 1.06, a.z);
        this.fanDummy.rotation.set(0, a.rotY, 0);
        this.fanDummy.scale.set(1, 1, 1);
        this.fanDummy.updateMatrix();
        this.fanHeadMesh.setMatrixAt(i, this.fanDummy.matrix);
      }
      this.fanTorsoMesh.instanceMatrix.needsUpdate = true;
      this.fanHeadMesh.instanceMatrix.needsUpdate = true;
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

    // 10. Render Crisp Photorealistic 3D Frame with Hardware MSAA & ACES Filmic Tone Mapping
    this.renderer.render(this.scene, this.camera);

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
      this.targetBeacon.position.set(HOOP_POS.x, HOOP_POS.z + 0.04, HOOP_POS.y);
      const pulse = 1 + Math.sin(state.time * 10) * 0.14;
      this.targetBeacon.scale.set(pulse, pulse, 1);
      this.targetBeacon.visible = true;
    } else if (aim.targetPos) {
      this.targetBeacon.position.set(aim.targetPos.x, 0.04, aim.targetPos.y);
      const pulse = 1 + Math.sin(state.time * 8) * 0.14;
      this.targetBeacon.scale.set(pulse * 1.2, pulse * 1.2, 1);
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
      desiredPos.set(panX, 10.4, 20.2);
      desiredLook.set(panX * 0.45, 1.3, 4.4);
    } else if (this.cameraMode === 'courtside') {
      // Dramatic Low-Angle Courtside Seat Camera (NBA Floor-Seat Immersion!)
      const focusX = holder ? holder.pos.x : b.pos.x;
      const focusY = holder ? holder.pos.y : b.pos.y;
      desiredPos.set(clamp(focusX * 0.62 + 3.2, -7.2, 7.6), 2.15, clamp(focusY + 6.4, 8.6, 15.6));
      desiredLook.set(lerp(focusX, HOOP_POS.x, 0.58), 2.1, lerp(focusY, HOOP_POS.y, 0.58));
    } else {
      // ====== SIGNATURE SCORE! HERO RAY-ALIGNED BEHIND-THE-PLAYER CAMERA ======
      if (b.mode === 'shot' || b.mode === 'lob' || b.mode === 'dunk') {
        const bx = clamp(b.pos.x * 0.55, -4.4, 4.4);
        desiredPos.set(bx, 4.1 + clamp(b.pos.z * 0.26, 0, 1.8), clamp(b.pos.y + 8.4, 9.6, 16.2));
        desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.42), lerp(2.85, b.pos.z, 0.38), lerp(HOOP_POS.y, b.pos.y, 0.4));
      } else if (holder) {
        // Dynamic Score! Hero behind-the-player action view keeping both ball-handler and hoop cleanly in frame
        const dx = HOOP_POS.x - holder.pos.x;
        const dz = HOOP_POS.y - holder.pos.y;
        const len = Math.max(0.5, Math.hypot(dx, dz));
        const ux = dx / len;
        const uz = dz / len;
        desiredPos.set(
          clamp(holder.pos.x - ux * 6.8, -7.4, 7.4),
          4.55,
          clamp(holder.pos.y - uz * 6.8, 10.6, 17.6),
        );
        desiredLook.set(lerp(holder.pos.x, HOOP_POS.x, 0.55), 1.85, lerp(holder.pos.y, HOOP_POS.y, 0.55));
      } else {
        desiredPos.set(0, 5.2, 15.8);
        desiredLook.set(0, 1.7, 3.6);
      }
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
    const targetFov = (this.cameraMode === 'courtside' ? 42 : 37) + this.fovKick;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, targetFov, clamp(dt * 14, 0, 1));
      this.camera.updateProjectionMatrix();
    }

    const damp = clamp(dt * (isAiming ? 16.0 : 4.2), 0, 1);
    this.camPos.lerp(desiredPos, damp);
    this.camLook.lerp(desiredLook, damp);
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
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < state.aim.drawnStroke.length; i++) {
          const pt = state.aim.drawnStroke[i];
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.shadowColor =
          state.aim.quality >= 0.72
            ? 'rgba(39, 201, 109, 0.82)'
            : state.aim.quality >= 0.45
              ? 'rgba(230, 179, 37, 0.82)'
              : 'rgba(229, 77, 66, 0.82)';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = 'rgba(248, 245, 239, 0.58)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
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

    // 2. Sleek Minimal Broadcast Micro-Tags above offensive players (skip in creation preview)
    if (this.cameraMode !== 'preview') {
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
    this.envRenderTarget?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
  }
}
