import * as THREE from 'three';
import type { ArenaStyle, Vec2 } from '../types/game.ts';
import { COURT_HALF_WIDTH, COURT_LENGTH, HOOP_POS, RIM_RADIUS, clamp, lerp } from './math.ts';
import { createPlayerRig3D, makeStyleKey, updatePlayerRig3D, type PlayerRig3D } from './playerRig3d.ts';
import { renderCourtScene, type RenderContextState } from './renderer.ts';
import {
  createBackboardTexture,
  createBasketballTexture,
  createCourtTextures,
  createJumbotronCanvas,
  paintJumbotronCanvas,
} from './textures3d.ts';

export type CameraMode3D = 'score_hero' | 'broadcast' | 'preview';

export interface Stage3DOptions {
  homeColor: string;
  awayColor: string;
  homeShort: string;
  arenaStyle: ArenaStyle;
  isDerby?: boolean;
  cameraMode?: CameraMode3D;
}

/**
 * Full 3D WebGL Basketball Arena Stage powered by Three.js.
 * Gives Court Hero a true Score! Hero 3D visual experience:
 * - Varnished reflective maple hardwood & soft real-time shadows
 * - Articulated 3D players with dorsal jersey numbers & Score! Hero ground rings
 * - Tempered glass backboard, shot-clock LED, and vertex-deforming 3D elastic net
 * - Dynamic Score! Hero over-the-shoulder aiming camera + slow-mo highlight orbit
 * - 3D glowing parabolic trajectory beads & animated floor cut lanes
 * - Crisp 2D HUD canvas overlay for player tags, Score! Hero swipe trail & callouts
 * - Automatic graceful fallback to 2D Canvas renderer if WebGL is unavailable
 */
export class CourtStage3D {
  private container: HTMLElement;
  private webglCanvas: HTMLCanvasElement | null = null;
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private raycaster = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private fallbackMode = false;
  private cameraMode: CameraMode3D;
  private arenaStyle: ArenaStyle;
  private isDerby: boolean;

  // Dynamic camera smoothing state
  private camPos = new THREE.Vector3(0, 7.6, 15.6);
  private camLook = new THREE.Vector3(0, 1.5, 3.2);
  private lastClockRendered = -999;
  private lastScoreKey = '';

  // Scene dynamic objects
  private playerRigs = new Map<string, PlayerRig3D>();
  private ballMesh: THREE.Mesh | null = null;
  private ballShadow: THREE.Mesh | null = null;
  private ballFireHalo: THREE.Mesh | null = null;
  private ballTexStandard: THREE.CanvasTexture | null = null;
  private ballTexMoney: THREE.CanvasTexture | null = null;
  private lastBallMoney = false;

  private netMesh: THREE.Mesh | null = null;
  private netBasePositions: Float32Array | null = null;
  private backboardMat: THREE.MeshStandardMaterial | null = null;
  private backboardTexNormal: THREE.CanvasTexture | null = null;
  private backboardTexBuzzer: THREE.CanvasTexture | null = null;
  private lastBuzzerState = false;

  private jumbotronCtx: CanvasRenderingContext2D | null = null;
  private jumbotronTex: THREE.CanvasTexture | null = null;

  private crowdInstanced: THREE.InstancedMesh | null = null;
  private crowdHeadsInstanced: THREE.InstancedMesh | null = null;
  private crowdBaseMatrices: Array<{ x: number; y: number; z: number; seed: number }> = [];
  private flags: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  private spotCones: THREE.Mesh[] = [];

  // 3D Score! Hero Aiming Trajectory Beads + Target Ring + Cut Arrows + Defense Ring
  private aimBeads: THREE.Mesh[] = [];
  private aimBeadMat: THREE.MeshBasicMaterial | null = null;
  private targetBeacon: THREE.Mesh | null = null;
  private targetBeaconMat: THREE.MeshBasicMaterial | null = null;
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

    // Clear container and create layered canvases (WebGL bottom + crisp 2D HUD overlay top)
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
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      this.webglCanvas = glCanvas;
      this.renderer = renderer;
      container.appendChild(glCanvas);
      container.appendChild(hudCanvas);

      this.initScene(options);
    } catch {
      // Graceful fallback to existing 2D Canvas renderer if WebGL isn't available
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

  private initScene(options: Stage3DOptions): void {
    const scene = new THREE.Scene();
    const bgHex =
      options.arenaStyle === 'neighborhood'
        ? 0x1b1714
        : options.arenaStyle === 'nba'
          ? 0x070a12
          : 0x0c1018;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, options.arenaStyle === 'neighborhood' ? 0.014 : 0.017);
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.25, 95);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    this.camera = camera;

    // ====== STUDIO ARENA LIGHTING ======
    const hemi = new THREE.HemisphereLight(
      options.arenaStyle === 'neighborhood' ? 0xffe6c4 : 0xddeaff,
      0x2c2015,
      options.arenaStyle === 'neighborhood' ? 0.95 : 0.8,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.55);
    keyLight.position.set(5.5, 16.5, 9.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.camera.left = -11;
    keyLight.shadow.camera.right = 11;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    // Overhead court paint spotlight for glossy hardwood specular gleam!
    const paintSpot = new THREE.SpotLight(0xfff2d6, 32, 34, Math.PI * 0.34, 0.55, 1.4);
    paintSpot.position.set(0, 14.5, 5.2);
    paintSpot.target.position.set(0, 0, 4.0);
    scene.add(paintSpot);
    scene.add(paintSpot.target);

    // Subtle colored arena rim light behind hoop
    const accentLight = new THREE.PointLight(new THREE.Color(options.homeColor), 6, 20, 1.6);
    accentLight.position.set(0, 5.5, -2.2);
    scene.add(accentLight);

    // ====== VARNISHED 3D HARDWOOD COURT ======
    const courtGeo = new THREE.PlaneGeometry(19, 18);
    const { map, roughnessMap } = createCourtTextures({
      homeColor: options.homeColor,
      awayColor: options.awayColor,
      homeShort: options.homeShort,
      arenaStyle: options.arenaStyle,
    });
    const courtMat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      roughness: 0.38,
      metalness: 0.08,
    });
    const courtMesh = new THREE.Mesh(courtGeo, courtMat);
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.position.set(0, 0, 7.5); // maps Z [-1.5, 16.5]
    courtMesh.receiveShadow = true;
    scene.add(courtMesh);
    this.courtMesh = courtMesh;
    this.courtKey = `${options.homeColor}|${options.awayColor}|${options.homeShort}|${options.arenaStyle}`;

    // ====== 3D HOOP STANCHION, GLASS BACKBOARD, RIM & ELASTIC 3D NET ======
    this.buildHoopAssembly(scene, options.homeColor);

    // ====== 3D ARENA STANDS, ANIMATED CROWD, FLAGS, JUMBOTRON & SPOTLIGHT CONES ======
    this.buildArenaArchitecture(scene, options);

    // ====== 3D SPINNING BASKETBALL ======
    this.ballTexStandard = createBasketballTexture(false);
    this.ballTexMoney = createBasketballTexture(true);
    const ballGeo = new THREE.SphereGeometry(0.145, 22, 18);
    const ballMat = new THREE.MeshStandardMaterial({
      map: this.ballTexStandard,
      roughness: 0.55,
      metalness: 0.05,
    });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    this.ballMesh = ballMesh;

    const ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 18),
      new THREE.MeshBasicMaterial({ color: 0x05070c, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = 0.018;
    scene.add(ballShadow);
    this.ballShadow = ballShadow;

    const fireHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 12),
      new THREE.MeshBasicMaterial({
        color: 0xff6b21,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    fireHalo.visible = false;
    scene.add(fireHalo);
    this.ballFireHalo = fireHalo;

    // ====== SCORE! HERO 3D TRAJECTORY BEADS & TARGET RING ======
    const beadGeo = new THREE.SphereGeometry(0.085, 10, 8);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0x27c96d,
      transparent: true,
      opacity: 0.92,
    });
    this.aimBeadMat = beadMat;
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(beadGeo, beadMat);
      m.visible = false;
      scene.add(m);
      this.aimBeads.push(m);
    }

    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x27c96d,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.targetBeaconMat = beaconMat;
    const beacon = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.52, 28), beaconMat);
    beacon.rotation.x = -Math.PI / 2;
    beacon.visible = false;
    scene.add(beacon);
    this.targetBeacon = beacon;

    // Animated floor cut lanes group
    const cutGroup = new THREE.Group();
    scene.add(cutGroup);
    this.cutArrowsGroup = cutGroup;

    // Defense timing 3D rings
    const defOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.96, 32),
      new THREE.MeshBasicMaterial({ color: 0x27c96d, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }),
    );
    defOuter.rotation.x = -Math.PI / 2;
    defOuter.position.y = 0.03;
    defOuter.visible = false;
    scene.add(defOuter);
    this.defenseRingOuter = defOuter;

    const defPulse = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 0.98, 32),
      new THREE.MeshBasicMaterial({ color: 0xf4efe6, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }),
    );
    defPulse.rotation.x = -Math.PI / 2;
    defPulse.position.y = 0.035;
    defPulse.visible = false;
    scene.add(defPulse);
    this.defenseRingPulse = defPulse;
  }

  private buildHoopAssembly(scene: THREE.Scene, homeColor: string): void {
    const hoopGroup = new THREE.Group();

    const padMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.65, metalness: 0.25 });
    const teamPadMat = new THREE.MeshStandardMaterial({ color: homeColor, roughness: 0.55 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x2c3340, roughness: 0.35, metalness: 0.7 });

    // Heavy padded stanchion base behind baseline (Z = -1.1)
    const baseBox = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.3, 1.35), padMat);
    baseBox.position.set(0, 0.65, -1.15);
    baseBox.castShadow = true;
    hoopGroup.add(baseBox);

    // Front team-colored padding stripe
    const frontPad = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.3, 0.36), teamPadMat);
    frontPad.position.set(0, 1.15, -0.45);
    frontPad.castShadow = true;
    hoopGroup.add(frontPad);

    // Angled upper stanchion neck
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), steelMat);
    post.position.set(0, 2.65, -0.32);
    post.rotation.x = 0.16;
    hoopGroup.add(post);

    // Horizontal boom arm connecting post to backboard at Z = 1.2
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 1.55), steelMat);
    boom.position.set(0, 3.42, 0.44);
    hoopGroup.add(boom);

    // Tempered Glass Backboard (1.83m wide x 1.07m tall, centered at Z = 1.2, Y = 3.45)
    this.backboardTexNormal = createBackboardTexture(false);
    this.backboardTexBuzzer = createBackboardTexture(true);
    const bbMat = new THREE.MeshStandardMaterial({
      map: this.backboardTexNormal,
      transparent: true,
      opacity: 0.86,
      roughness: 0.12,
      metalness: 0.18,
    });
    this.backboardMat = bbMat;
    const backboard = new THREE.Mesh(new THREE.BoxGeometry(1.86, 1.1, 0.055), bbMat);
    backboard.position.set(0, 3.45, 1.18);
    hoopGroup.add(backboard);

    // Backboard steel frame + red shot-clock box on top
    const clockBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.3, 0.2), padMat);
    clockBox.position.set(0, 4.18, 1.12);
    hoopGroup.add(clockBox);
    const clockFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xe54d42 }),
    );
    clockFace.position.set(0, 4.18, 1.23);
    hoopGroup.add(clockFace);

    // Breakaway Orange Rim (center at X=0, Y=3.05, Z=1.575)
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xe84c1e,
      roughness: 0.32,
      metalness: 0.55,
    });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_RADIUS, 0.024, 12, 32), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, HOOP_POS.z, HOOP_POS.y);
    hoopGroup.add(rim);

    // Bracket attaching rim to backboard
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), rimMat);
    bracket.position.set(0, HOOP_POS.z - 0.02, 1.27);
    hoopGroup.add(bracket);

    // Elastic 3D Woven Net (open cylinder tapering down, wireframe weave + translucent mesh)
    const netGeo = new THREE.CylinderGeometry(RIM_RADIUS * 0.96, RIM_RADIUS * 0.52, 0.48, 16, 5, true);
    this.netBasePositions = new Float32Array(netGeo.attributes.position.array);
    const netMat = new THREE.MeshBasicMaterial({
      color: 0xf4f0e8,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    });
    const netMesh = new THREE.Mesh(netGeo, netMat);
    netMesh.position.set(0, HOOP_POS.z - 0.25, HOOP_POS.y);
    hoopGroup.add(netMesh);
    this.netMesh = netMesh;

    scene.add(hoopGroup);
  }

  private buildArenaArchitecture(scene: THREE.Scene, options: Stage3DOptions): void {
    const style = options.arenaStyle;

    // Courtside LED Baseline Ad Boards
    const ledMat = new THREE.MeshStandardMaterial({
      color: options.homeColor,
      emissive: new THREE.Color(options.homeColor),
      emissiveIntensity: style === 'nba' ? 0.55 : 0.32,
      roughness: 0.4,
    });
    const baselineBoard = new THREE.Mesh(new THREE.BoxGeometry(19, 0.72, 0.22), ledMat);
    baselineBoard.position.set(0, 0.36, -1.75);
    scene.add(baselineBoard);

    const sideBoardL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.68, 18), ledMat);
    sideBoardL.position.set(-9.65, 0.34, 7.5);
    scene.add(sideBoardL);
    const sideBoardR = sideBoardL.clone();
    sideBoardR.position.x = 9.65;
    scene.add(sideBoardR);

    // Tiered 3D Arena Bleachers (behind baseline & left/right sidelines)
    const tierCount = style === 'neighborhood' ? 3 : style === 'nba' ? 7 : 5;
    const standMat = new THREE.MeshStandardMaterial({
      color: style === 'neighborhood' ? 0x3b2d22 : 0x151923,
      roughness: 0.85,
    });

    for (let t = 0; t < tierCount; t++) {
      const y = 0.6 + t * 0.72;
      const zBack = -2.8 - t * 1.15;
      const backStep = new THREE.Mesh(new THREE.BoxGeometry(28 + t * 2, 0.65, 1.12), standMat);
      backStep.position.set(0, y, zBack);
      scene.add(backStep);

      const xSide = 10.6 + t * 1.15;
      const leftStep = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.65, 22), standMat);
      leftStep.position.set(-xSide, y, 6.5);
      scene.add(leftStep);

      const rightStep = leftStep.clone();
      rightStep.position.x = xSide;
      scene.add(rightStep);
    }

    // Animated InstancedMesh 3D Crowd (hundreds of fans at 1 single GPU draw call!)
    const fanCoords: Array<{ x: number; y: number; z: number; seed: number; color: THREE.Color }> = [];
    const homeCol = new THREE.Color(options.homeColor);
    const awayCol = new THREE.Color(options.awayColor);
    const neutralCols = [0x2a3140, 0x3b4252, 0x8e99ad, 0xd8cfc2, 0x1f2532];

    const skinCols = [0xf1c7a4, 0xd89d72, 0xa86b42, 0x734427, 0xe5b38c];
    for (let t = 0; t < tierCount; t++) {
      const y = 1.2 + t * 0.72;
      const zBack = -2.75 - t * 1.15;
      const countBack = style === 'neighborhood' ? 24 : 34;
      for (let i = 0; i < countBack; i++) {
        const frac = i / Math.max(1, countBack - 1);
        const x = lerp(-13.2, 13.2, frac) + Math.sin(i * 7 + t) * 0.14;
        const r = Math.abs(Math.sin(i * 19.3 + t * 31.7));
        const col = r > 0.62 ? homeCol : r > 0.48 ? awayCol : new THREE.Color(neutralCols[(i + t) % neutralCols.length]);
        fanCoords.push({ x, y, z: zBack, seed: i * 13 + t * 7, color: col });
      }
      // Side fans
      const xSide = 10.6 + t * 1.15;
      for (let i = 0; i < 14; i++) {
        const z = lerp(-1.2, 13.0, i / 13);
        const colL = i % 3 === 0 ? homeCol : new THREE.Color(neutralCols[(i + t) % neutralCols.length]);
        fanCoords.push({ x: -xSide, y, z, seed: i * 17 + t * 5, color: colL });
        fanCoords.push({ x: xSide, y, z, seed: i * 23 + t * 11, color: colL });
      }
    }

    const fanGeo = new THREE.CapsuleGeometry(0.18, 0.28, 4, 8);
    const fanMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
    const inst = new THREE.InstancedMesh(fanGeo, fanMat, fanCoords.length);

    const headGeo = new THREE.SphereGeometry(0.125, 8, 8);
    const headMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    const headsInst = new THREE.InstancedMesh(headGeo, headMat, fanCoords.length);

    const dummy = new THREE.Object3D();
    fanCoords.forEach((f, idx) => {
      dummy.position.set(f.x, f.y, f.z);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, f.color);

      dummy.position.set(f.x, f.y + 0.36, f.z);
      dummy.updateMatrix();
      headsInst.setMatrixAt(idx, dummy.matrix);
      headsInst.setColorAt(idx, new THREE.Color(skinCols[idx % skinCols.length]));

      this.crowdBaseMatrices.push({ x: f.x, y: f.y, z: f.z, seed: f.seed });
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    headsInst.instanceMatrix.needsUpdate = true;
    if (headsInst.instanceColor) headsInst.instanceColor.needsUpdate = true;
    scene.add(inst);
    scene.add(headsInst);
    this.crowdInstanced = inst;
    this.crowdHeadsInstanced = headsInst;

    // European Cauldron / Derby animated 3D flags
    if (style === 'european' || options.isDerby) {
      const flagX = options.isDerby ? [-8.5, -5.2, -2.6, 2.6, 5.2, 8.5] : [-7.5, -3.8, 3.8, 7.5];
      flagX.forEach((fx, idx) => {
        const fMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.9, 0.55),
          new THREE.MeshBasicMaterial({
            color: idx % 2 === 0 ? options.homeColor : options.awayColor,
            side: THREE.DoubleSide,
          }),
        );
        fMesh.position.set(fx, 2.55, -3.1);
        scene.add(fMesh);
        this.flags.push({ mesh: fMesh, baseX: fx, baseY: 2.55, baseZ: -3.1, phase: idx * 1.4 });
      });
    }

    // Neighborhood sunlit gym windows OR NBA volumetric spotlight cones + golden fascia ring
    if (style === 'neighborhood') {
      const winMat = new THREE.MeshBasicMaterial({ color: 0xffe4b5, transparent: true, opacity: 0.25 });
      for (let i = -3; i <= 3; i++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), winMat);
        win.position.set(i * 3.4, 6.2, -7.2);
        scene.add(win);
      }
    } else if (style === 'nba') {
      const goldRing = new THREE.Mesh(
        new THREE.BoxGeometry(36, 0.24, 0.3),
        new THREE.MeshBasicMaterial({ color: 0xe6b325 }),
      );
      goldRing.position.set(0, 6.4, -9.8);
      scene.add(goldRing);

      const coneGeo = new THREE.ConeGeometry(2.8, 12, 16, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xfff0cc,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (const sx of [-6.5, -2.2, 2.2, 6.5]) {
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(sx, 8.2, 2.0);
        scene.add(cone);
        this.spotCones.push(cone);
      }
    }

    // Center-hung 3D Arena Jumbotron
    const jb = createJumbotronCanvas();
    this.jumbotronCtx = jb.ctx;
    this.jumbotronTex = jb.texture;
    const jbGroup = new THREE.Group();
    const jbW = style === 'nba' ? 5.8 : 4.6;
    const jbH = style === 'nba' ? 1.85 : 1.5;
    const jbBody = new THREE.Mesh(
      new THREE.BoxGeometry(jbW, jbH, 1.4),
      new THREE.MeshStandardMaterial({ color: 0x0d1119, roughness: 0.4, metalness: 0.6 }),
    );
    jbGroup.add(jbBody);
    const jbScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(jbW - 0.14, jbH - 0.14),
      new THREE.MeshBasicMaterial({ map: jb.texture }),
    );
    jbScreen.position.z = 0.72;
    jbGroup.add(jbScreen);
    jbGroup.position.set(0, style === 'nba' ? 7.6 : 6.7, -1.6);
    scene.add(jbGroup);
  }

  /** Converts pointer client coordinates into exact logical court floor (x, y) using Three.js Raycaster! */
  public screenToCourtFloor(clientX: number, clientY: number): Vec2 {
    const canvas = this.getInputCanvas();
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;

    if (this.fallbackMode || !this.camera) {
      // Fallback approximate mapping
      const nx = (localX / Math.max(1, rect.width) - 0.5) * 15;
      const ny = clamp(((localY / Math.max(1, rect.height)) - 0.34) / 0.62, 0, 1) * 13.5;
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

  /** Projects a logical court 3D point (x, y, z) to pixel coordinates on the canvas. */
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
      const { map, roughnessMap } = createCourtTextures({
        homeColor: state.homeColor,
        awayColor: state.awayColor,
        homeShort: state.homeShort,
        arenaStyle: state.arenaStyle ?? this.arenaStyle,
      });
      const mat = this.courtMesh.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.roughnessMap?.dispose();
      mat.map = map;
      mat.roughnessMap = roughnessMap;
      mat.needsUpdate = true;
    }

    // 1. Update Live Jumbotron Texture when score or clock second changes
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

    // 2. Backboard buzzer red LED border when shot clock == 0
    const buzzerOn = state.shotClock <= 0.1;
    if (buzzerOn !== this.lastBuzzerState && this.backboardMat) {
      this.lastBuzzerState = buzzerOn;
      this.backboardMat.map = buzzerOn ? this.backboardTexBuzzer : this.backboardTexNormal;
      this.backboardMat.needsUpdate = true;
    }

    // 3. Sync & Animate 3D Articulated Players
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
      updatePlayerRig3D(rig, actor, state.time, targetActorId === actor.id);
    }
    for (const [id, rig] of this.playerRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        this.playerRigs.delete(id);
      }
    }

    // 4. Update 3D Spinning Basketball + Shadow + On-Fire Halo
    if (this.ballMesh && this.ballShadow && this.ballFireHalo) {
      const b = state.ball;
      this.ballMesh.position.set(b.pos.x, Math.max(0.145, b.pos.z), b.pos.y);
      this.ballMesh.rotation.x -= (b.mode === 'shot' || b.mode === 'lob' ? 10.5 : 4.5) * dt;
      this.ballMesh.rotation.z += b.vel.x * 0.4 * dt;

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
        const s = 1 + Math.sin(state.time * 18) * 0.15;
        this.ballFireHalo.scale.set(s, s, s);
      }
    }

    // 5. Vertex-Deforming 3D Elastic Net Ripple!
    if (this.netMesh && this.netBasePositions) {
      const geo = this.netMesh.geometry;
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const ripple = Math.min(1.6, Math.abs(state.ball.netWave) * 1.4);
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = this.netBasePositions[i];
        const by = this.netBasePositions[i + 1];
        const bz = this.netBasePositions[i + 2];
        const downFactor = clamp((0.24 - by) / 0.48, 0, 1);
        const swell = ripple > 0.01 ? Math.sin(state.time * 28 - downFactor * 4) * ripple * 0.16 * downFactor : 0;
        const flare = 1 + swell + ripple * 0.14 * downFactor;
        arr[i] = bx * flare;
        arr[i + 1] = by + ripple * 0.07 * downFactor;
        arr[i + 2] = bz * flare;
      }
      posAttr.needsUpdate = true;
    }

    // 6. Animate 3D Crowd Jumping, Waving Flags & NBA Spotlights
    if (this.crowdInstanced) {
      const dummy = new THREE.Object3D();
      const excite = clamp(state.crowdExcitement + (state.isDerby ? 0.25 : 0), 0.1, 1);
      for (let i = 0; i < this.crowdBaseMatrices.length; i++) {
        const base = this.crowdBaseMatrices[i];
        const jump =
          excite > 0.2
            ? Math.abs(Math.sin(state.time * (5.2 + (base.seed % 4)) + base.seed)) * excite * 0.28
            : Math.sin(state.time * 1.6 + base.seed) * 0.03;
        dummy.position.set(base.x, base.y + jump, base.z);
        dummy.updateMatrix();
        this.crowdInstanced.setMatrixAt(i, dummy.matrix);
        if (this.crowdHeadsInstanced) {
          dummy.position.set(base.x, base.y + 0.36 + jump, base.z);
          dummy.updateMatrix();
          this.crowdHeadsInstanced.setMatrixAt(i, dummy.matrix);
        }
      }
      this.crowdInstanced.instanceMatrix.needsUpdate = true;
      if (this.crowdHeadsInstanced) this.crowdHeadsInstanced.instanceMatrix.needsUpdate = true;
    }

    for (const fl of this.flags) {
      fl.mesh.rotation.y = Math.sin(state.time * 5.2 + fl.phase) * 0.42;
      fl.mesh.rotation.z = Math.cos(state.time * 3.8 + fl.phase) * 0.12;
    }
    for (let i = 0; i < this.spotCones.length; i++) {
      this.spotCones[i].rotation.z = Math.sin(state.time * 0.8 + i * 1.5) * 0.14;
    }

    // 7. Score! Hero 3D Trajectory Beads & Target Beacon
    this.updateAim3D(state);

    // 8. 3D Floor Tactical Cut Lanes & Defense Timing Ring
    this.updateTacticalOverlays3D(state);

    // 9. Dynamic Score! Hero 3D Camera Choreography
    this.updateDynamicCamera(state, Boolean(extra.isAiming), dt);

    // 10. Render Three.js WebGL Frame!
    this.renderer.render(this.scene, this.camera);

    // 11. Render Crisp 2D Broadcast HUD Overlay (Player Surname Tags, Draw Trail, Callouts, Replay Badge)
    this.renderHudOverlay(state, dpr);
  }

  private updateAim3D(state: RenderContextState): void {
    const aim = state.aim;
    if (!aim || aim.points.length < 2 || !this.aimBeadMat || !this.targetBeacon || !this.targetBeaconMat) {
      for (const b of this.aimBeads) b.visible = false;
      if (this.targetBeacon) this.targetBeacon.visible = false;
      return;
    }

    const colHex =
      aim.kind === 'dunk'
        ? 0xe85d22
        : aim.quality >= 0.72
          ? 0x27c96d
          : aim.quality >= 0.45
            ? 0xe6b325
            : 0xe54d42;
    this.aimBeadMat.color.setHex(colHex);
    this.targetBeaconMat.color.setHex(colHex);

    const pts = aim.points;
    const flowPhase = (state.time * 2.2) % 1;
    const count = this.aimBeads.length;
    for (let i = 0; i < count; i++) {
      const bead = this.aimBeads[i];
      const u = ((i / count) + flowPhase * (1 / count)) * (pts.length - 1);
      const idx = Math.min(pts.length - 2, Math.floor(u));
      const f = u - idx;
      const p0 = pts[idx];
      const p1 = pts[idx + 1];
      const wx = lerp(p0.x, p1.x, f);
      const wy = lerp(p0.z, p1.z, f);
      const wz = lerp(p0.y, p1.y, f);
      bead.position.set(wx, Math.max(0.08, wy), wz);
      const s = lerp(1.15, 0.7, i / count);
      bead.scale.set(s, s, s);
      bead.visible = true;
    }

    // Target beacon at hoop or target floor point
    if (aim.kind === 'shot' || aim.kind === 'dunk') {
      this.targetBeacon.position.set(HOOP_POS.x, HOOP_POS.z + 0.04, HOOP_POS.y);
      const pulse = 1 + Math.sin(state.time * 10) * 0.14;
      this.targetBeacon.scale.set(pulse, pulse, 1);
      this.targetBeacon.visible = true;
    } else if (aim.targetPos) {
      this.targetBeacon.position.set(aim.targetPos.x, 0.04, aim.targetPos.y);
      const pulse = 1 + Math.sin(state.time * 8) * 0.12;
      this.targetBeacon.scale.set(pulse * 1.2, pulse * 1.2, 1);
      this.targetBeacon.visible = true;
    } else {
      this.targetBeacon.visible = false;
    }
  }

  private updateTacticalOverlays3D(state: RenderContextState): void {
    // Defense timing 3D ring
    if (this.defenseRingOuter && this.defenseRingPulse) {
      const dw = state.defenseTimingWindow;
      if (dw?.active) {
        this.defenseRingOuter.position.set(dw.targetPos.x, 0.035, dw.targetPos.y);
        this.defenseRingOuter.visible = true;
        const shrink = lerp(2.3, 0.45, dw.progress);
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

    // Animated 3D floor cut indicators for cutting teammates (pooled meshes, zero per-frame allocations)
    if (this.cutArrowsGroup) {
      if (!this.cutDotGeo || !this.cutDotMat) {
        this.cutDotGeo = new THREE.CircleGeometry(0.11, 10);
        this.cutDotMat = new THREE.MeshBasicMaterial({
          color: 0x38d9a9,
          transparent: true,
          opacity: 0.72,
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
            const px = lerp(a.pos.x, a.targetPos.x, clamp(frac, 0, 1));
            const pz = lerp(a.pos.y, a.targetPos.y, clamp(frac, 0, 1));
            const dot = this.cutDots[used++];
            dot.position.set(px, 0.025, pz);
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

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.cameraMode === 'preview') {
      // Creation screen dramatic close-up orbit around hero dribbling!
      const orbitX = Math.sin(state.time * 0.55) * 1.9;
      desiredPos.set(orbitX, 2.35, 9.5);
      desiredLook.set(hero?.pos.x ?? 0, 1.35, (hero?.pos.y ?? 6.1) - 0.8);
    } else if (state.replayActive) {
      // Cinematic Score! Hero 3D Slow-Motion Replay angle orbiting closer to the rim!
      const swing = Math.sin(state.time * 1.8) * 3.8;
      desiredPos.set(swing, 4.1, 7.6);
      desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.35), lerp(2.7, b.pos.z, 0.4), lerp(HOOP_POS.y, b.pos.y, 0.35));
    } else if (this.cameraMode === 'broadcast') {
      // Elevated TV Tactical Broadcast Camera
      const panX = clamp(b.pos.x * 0.32, -2.5, 2.5);
      desiredPos.set(panX, 9.6, 17.8);
      desiredLook.set(panX * 0.45, 1.2, 4.3);
    } else {
      // ====== SIGNATURE SCORE! HERO 3D DYNAMIC OVER-THE-SHOULDER CAMERA ======
      if (b.mode === 'shot' || b.mode === 'lob' || b.mode === 'dunk') {
        // Track the ball flying toward the hoop with broadcast zoom!
        const bx = clamp(b.pos.x * 0.45, -3.5, 3.5);
        desiredPos.set(bx, 5.4 + clamp(b.pos.z * 0.25, 0, 1.8), clamp(b.pos.y + 8.6, 10.2, 16.0));
        desiredLook.set(lerp(HOOP_POS.x, b.pos.x, 0.45), lerp(2.8, b.pos.z, 0.35), lerp(HOOP_POS.y, b.pos.y, 0.4));
      } else if (isAiming && holder) {
        // Over-the-shoulder Score! Hero Aiming Camera!
        const hx = clamp(holder.pos.x * 0.72, -4.6, 4.6);
        const hz = clamp(holder.pos.y + 5.8, 10.6, 16.4);
        desiredPos.set(hx, 4.9, hz);
        const aimX = state.aim?.targetPos ? lerp(0, state.aim.targetPos.x, 0.42) : 0;
        desiredLook.set(aimX, 2.05, 2.5);
      } else if (holder) {
        // Dynamic court framing following the ball-handler
        const hx = clamp(holder.pos.x * 0.55, -3.8, 3.8);
        const hz = clamp(holder.pos.y + 7.4, 12.6, 17.2);
        desiredPos.set(hx, 6.4, hz);
        desiredLook.set(hx * 0.3, 1.55, 3.6);
      } else {
        desiredPos.set(0, 6.8, 15.6);
        desiredLook.set(0, 1.5, 3.8);
      }
    }

    // Add subtle camera shake on dunks & buzzer beaters
    if (Math.abs(state.camera.shakeX) > 0.01 || Math.abs(state.camera.shakeY) > 0.01) {
      desiredPos.x += state.camera.shakeX * 0.03;
      desiredPos.y += state.camera.shakeY * 0.03;
    }

    const damp = clamp(dt * (isAiming ? 6.0 : 4.2), 0, 1);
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

    // 1. Score! Hero finger-drawn curve highlight (screen-space glowing swipe trail)
    if (state.aim?.drawnStroke && state.aim.drawnStroke.length > 2) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < state.aim.drawnStroke.length; i++) {
        const pt = state.aim.drawnStroke[i];
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.shadowColor =
        state.aim.quality >= 0.72 ? 'rgba(39, 201, 109, 0.75)' : state.aim.quality >= 0.45 ? 'rgba(230, 179, 37, 0.75)' : 'rgba(229, 77, 66, 0.75)';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = 'rgba(248, 245, 239, 0.52)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Aim action pill right near the target
      const last = state.aim.points[state.aim.points.length - 1];
      const sp = this.projectWorldToScreen(last.x, last.y, last.z + 0.55);
      if (sp.visible && state.aim.label) {
        ctx.save();
        ctx.font = '700 12px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(state.aim.label).width + 18;
        const px = clamp(sp.x - tw * 0.5, 10, w - tw - 10);
        const py = clamp(sp.y - 22, 10, h - 34);
        ctx.fillStyle = 'rgba(13, 16, 22, 0.88)';
        ctx.strokeStyle = state.aim.quality >= 0.7 ? '#27c96d' : state.aim.quality >= 0.45 ? '#e6b325' : '#e54d42';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(px, py, tw, 24, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f4efe6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(state.aim.label, px + tw * 0.5, py + 12);
        ctx.restore();
      }
    }

    // 2. Crisp Floating Name / Dorsal Badges above offensive players (skip in creation preview)
    if (this.cameraMode !== 'preview') {
      for (const actor of state.actors) {
        if (actor.team !== 'offense') continue;
        const head = this.projectWorldToScreen(actor.pos.x, actor.pos.y, 2.08 + actor.z);
        if (!head.visible) continue;
        const label = actor.isHero
          ? `TÚ #${actor.number}`
          : `${(actor.name.split(' ').slice(-1)[0] || actor.name).toUpperCase()} #${actor.number}`;
        ctx.save();
        ctx.font = '700 10.5px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const bx = head.x - tw * 0.5;
        const by = head.y - 18;
        ctx.fillStyle = actor.isHero ? 'rgba(232, 93, 34, 0.92)' : 'rgba(14, 18, 26, 0.82)';
        ctx.strokeStyle = actor.isHero ? '#f4efe6' : 'rgba(56, 217, 169, 0.72)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 17, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8f5ef';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, head.x, by + 8.5);
        ctx.restore();
      }
    }

    // 3. Broadcast Slow-Motion Replay Badge
    if (state.replayActive) {
      ctx.save();
      ctx.fillStyle = 'rgba(13, 16, 22, 0.86)';
      ctx.strokeStyle = '#e54d42';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(14, 14, 136, 28, 5);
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

    // 4. Broadcast Callout Banner ("¡SWISH!", "¡TRIPLE LIMPIO!", "¡MATE!")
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

      ctx.fillStyle = 'rgba(12, 15, 22, 0.9)';
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 7);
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
    this.jumbotronTex?.dispose();
    this.cutDotGeo?.dispose();
    this.cutDotMat?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
  }
}
