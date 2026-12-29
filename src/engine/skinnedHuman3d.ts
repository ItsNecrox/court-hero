import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CourtActor } from '../types/game.ts';

import humanUrl from '../assets/models/human.glb?url';
import animIdleUrl from '../assets/models/anim_idle.glb?url';
import animSprintUrl from '../assets/models/anim_sprint.glb?url';
import animDefendUrl from '../assets/models/anim_defend.glb?url';
import animJumpUrl from '../assets/models/anim_jump.glb?url';
import animShootUrl from '../assets/models/anim_shoot.glb?url';
import animPassUrl from '../assets/models/anim_pass.glb?url';
import animCheerUrl from '../assets/models/anim_cheer.glb?url';

export type MocapClipKey = 'idle' | 'sprint' | 'defend' | 'jump' | 'shoot' | 'pass' | 'cheer';

interface LoadedHumanAssets {
  baseScene: THREE.Group;
  clips: Record<MocapClipKey, THREE.AnimationClip>;
}

let cachedAssets: LoadedHumanAssets | null = null;
let loadPromise: Promise<LoadedHumanAssets | null> | null = null;
const readyCallbacks: Array<() => void> = [];

export function areSkinnedHumanAssetsReady(): boolean {
  return cachedAssets !== null;
}

export function preloadSkinnedHumanAssets(onReady?: () => void): Promise<LoadedHumanAssets | null> {
  if (cachedAssets) {
    onReady?.();
    return Promise.resolve(cachedAssets);
  }
  if (onReady) readyCallbacks.push(onReady);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  const loadOne = (url: string) =>
    new Promise<THREE.Group & { _clips: THREE.AnimationClip[] }>((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          const g = gltf.scene as THREE.Group & { _clips: THREE.AnimationClip[] };
          g._clips = gltf.animations ?? [];
          resolve(g);
        },
        undefined,
        reject,
      );
    });

  loadPromise = Promise.all([
    loadOne(humanUrl),
    loadOne(animIdleUrl),
    loadOne(animSprintUrl),
    loadOne(animDefendUrl),
    loadOne(animJumpUrl),
    loadOne(animShootUrl),
    loadOne(animPassUrl),
    loadOne(animCheerUrl),
  ])
    .then(([base, idle, sprint, defend, jump, shoot, pass, cheer]) => {
      const clips: Record<MocapClipKey, THREE.AnimationClip> = {
        idle: idle._clips[0],
        sprint: sprint._clips[0],
        defend: defend._clips[0],
        jump: jump._clips[0],
        shoot: shoot._clips[0],
        pass: pass._clips[0],
        cheer: cheer._clips[0],
      };
      cachedAssets = { baseScene: base, clips };
      while (readyCallbacks.length > 0) {
        readyCallbacks.shift()?.();
      }
      return cachedAssets;
    })
    .catch((err) => {
      console.warn('Could not load CC0 human GLB assets, keeping procedural fallback:', err);
      return null;
    });

  return loadPromise;
}

/**
 * Generates a dedicated 512x512 crisp pro jersey print texture (back dorsal + surname on left half,
 * front chest number on right half) sampled directly in the SkinnedMesh GLSL fragment shader!
 */
const printCache = new Map<string, THREE.CanvasTexture>();
function getJerseyPrintTexture(
  jerseyColor: string,
  accentColor: string,
  number: number,
  lastName: string,
): THREE.CanvasTexture {
  const key = `${jerseyColor}|${accentColor}|${number}|${lastName}`;
  const hit = printCache.get(key);
  if (hit) return hit;

  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const isLight = isHexLight(jerseyColor);
  const ink = isLight ? '#141923' : '#f8f5ef';
  const strokeInk = isLight ? accentColor : '#0a0d14';

  // Left half [0..256]: BACK of jersey (Surname + Big Dorsal Number)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (lastName) {
    ctx.font = '800 34px "Barlow Condensed", sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText(lastName.toUpperCase().slice(0, 11), 128, 118);
  }
  ctx.font = '800 170px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), 128, 286);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), 128, 286);

  // Right half [256..512]: FRONT of jersey (Accent chest bar + Front Number)
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(284, 112, 200, 34);
  ctx.globalAlpha = 1;
  ctx.font = '800 132px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), 384, 275);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), 384, 275);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (printCache.size > 64) {
    const first = printCache.keys().next().value;
    if (first) {
      printCache.get(first)?.dispose();
      printCache.delete(first);
    }
  }
  printCache.set(key, tex);
  return tex;
}

/**
 * Generates a realistic human face patch texture sampled directly on the front of the 7,399-vertex head!
 */
const facePatchCache = new Map<string, THREE.CanvasTexture>();
function getFacePatchTexture(skinTone: string, hairColor: string, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 4;
  const key = `${skinTone}|${hairColor}|${variant}`;
  const hit = facePatchCache.get(key);
  if (hit) return hit;

  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = skinTone;
  ctx.fillRect(0, 0, sz, sz);

  // Subtle cheekbone / jaw warmth
  const grad = ctx.createLinearGradient(0, 0, 0, sz);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sz, sz);

  // Soft natural eyebrows
  ctx.strokeStyle = hairColor;
  ctx.globalAlpha = 0.56;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(68, 92);
  ctx.quadraticCurveTo(88, 86, 108, 92);
  ctx.moveTo(148, 92);
  ctx.quadraticCurveTo(168, 86, 188, 92);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Natural human eyes
  for (const ex of [89, 167]) {
    const ey = 110;
    ctx.fillStyle = '#ece8e2';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 11.5, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#2d1e15';
    ctx.beginPath();
    ctx.arc(ex, ey, 4.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 1.6, ey - 1.6, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(46, 32, 24, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ex - 11.5, ey - 0.5);
    ctx.quadraticCurveTo(ex, ey - 6.5, ex + 11.5, ey - 0.5);
    ctx.stroke();
  }

  // Subtle nostrils & nose shadow
  ctx.fillStyle = 'rgba(40, 20, 10, 0.20)';
  ctx.beginPath();
  ctx.ellipse(122, 146, 3.6, 2.2, 0, 0, Math.PI * 2);
  ctx.ellipse(134, 146, 3.6, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Optional adult athletic beard / stubble
  if (variant === 1 || variant === 2) {
    ctx.fillStyle = hairColor;
    ctx.globalAlpha = variant === 2 ? 0.30 : 0.16;
    ctx.beginPath();
    ctx.ellipse(128, 198, 56, 38, 0, 0, Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(128, 170, 24, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Realistic lips
  ctx.fillStyle = 'rgba(115, 58, 48, 0.38)';
  ctx.beginPath();
  ctx.ellipse(128, 182, 20, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60, 28, 22, 0.36)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(110, 182);
  ctx.lineTo(146, 182);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  facePatchCache.set(key, tex);
  return tex;
}

/**
 * Builds a custom PBR MeshStandardMaterial patched via onBeforeCompile so every single pixel
 * on the real 7,399-vertex SkinnedMesh human renders razor-sharp basketball attire:
 * - Pro tank-top jersey with V-neck collar, side stripes, dorsal surname & bold number
 * - Baggy shorts with waistband & side stripes
 * - Natural human skin with realistic face patch, hair fade, optional headband & sleeves
 * - Ribbed athletic crew socks & high-top basketball sneakers with cushioned white midsole
 */
function createBasketballHumanMaterial(actor: CourtActor): THREE.MeshStandardMaterial {
  const seed = actor.number * 31 + actor.name.length * 17;
  const lastName = actor.name.split(' ').slice(-1)[0] || actor.name;
  const printTex = getJerseyPrintTexture(actor.jerseyColor, actor.accentColor, actor.number, lastName);
  const faceTex = getFacePatchTexture(actor.skinTone, actor.hairColor, seed);

  const hasHeadband = Boolean(actor.headbandColor);
  const hasArmSleeve = actor.isHero || seed % 3 === 0;
  const hasKneeSleeve = actor.isHero || seed % 2 === 1;

  const uniforms = {
    uSkin: { value: new THREE.Color(actor.skinTone) },
    uHair: { value: new THREE.Color(actor.hairColor) },
    uJersey: { value: new THREE.Color(actor.jerseyColor) },
    uAccent: { value: new THREE.Color(actor.accentColor) },
    uHeadband: { value: new THREE.Color(actor.headbandColor || '#f4efe6') },
    uHasHeadband: { value: hasHeadband ? 1.0 : 0.0 },
    uSleeve: { value: new THREE.Color(actor.isHero ? '#151923' : '#f0ede6') },
    uHasArmSleeve: { value: hasArmSleeve ? 1.0 : 0.0 },
    uHasKneeSleeve: { value: hasKneeSleeve ? 1.0 : 0.0 },
    uSock: { value: new THREE.Color(actor.team === 'offense' ? '#f3f1eb' : '#1b202b') },
    uShoe: { value: new THREE.Color(actor.isHero ? '#f5f2eb' : actor.jerseyColor) },
    uPrintTex: { value: printTex },
    uFaceTex: { value: faceTex },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRestPos;
        varying vec3 vRestNrm;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        if (position.y > 1.672 && position.y < 1.736 && position.z > 0.015 && abs(position.x) < 0.084) {
          objectNormal = normalize(mix(objectNormal, vec3(position.x * 3.5, 0.04, 1.0), 0.85));
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (position.y > 1.672 && position.y < 1.736 && position.z > 0.015 && abs(position.x) < 0.084) {
          float faceArc = sqrt(max(0.0, 0.086 * 0.086 - position.x * position.x));
          transformed.z = max(transformed.z, 0.022 + faceArc * 1.06);
        }
        vRestPos = transformed;
        vRestNrm = objectNormal;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRestPos;
        varying vec3 vRestNrm;
        uniform vec3 uSkin;
        uniform vec3 uHair;
        uniform vec3 uJersey;
        uniform vec3 uAccent;
        uniform vec3 uHeadband;
        uniform float uHasHeadband;
        uniform vec3 uSleeve;
        uniform float uHasArmSleeve;
        uniform float uHasKneeSleeve;
        uniform vec3 uSock;
        uniform vec3 uShoe;
        uniform sampler2D uPrintTex;
        uniform sampler2D uFaceTex;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 rp = vRestPos;
        vec3 col = uSkin;

        // 1. High-top basketball sneakers (y < 0.095)
        if (rp.y < 0.095) {
          col = uShoe;
          if (rp.y < 0.030) {
            col = vec3(0.95, 0.94, 0.91); // crisp cushioned white midsole
          } else if (rp.y > 0.082) {
            col = uAccent; // ankle collar trim
          }
        }
        // 2. Ribbed athletic crew socks (0.095 <= y < 0.225)
        else if (rp.y < 0.225) {
          col = uSock;
          if (rp.y > 0.205 && rp.y < 0.218) col = uAccent;
        }
        // 3. Calves & optional knee compression sleeve (0.225 <= y < 0.56)
        else if (rp.y < 0.56) {
          col = uSkin;
          if (uHasKneeSleeve > 0.5 && rp.x > 0.0 && rp.y > 0.43 && rp.y < 0.545) {
            col = uSleeve;
          }
        }
        // 4. Pro Basketball Shorts (0.56 <= y < 0.965)
        else if (rp.y < 0.965) {
          col = uJersey;
          if (rp.y > 0.940) col = uAccent; // waistband stripe
          else if (rp.y < 0.585) col = uAccent; // bottom hem trim
          else if (abs(rp.x) > 0.132 && abs(rp.z) < 0.045) col = uAccent; // athletic side stripe
        }
        // 5. Torso Tank-Top Jersey vs Arms (0.965 <= y < 1.505)
        else if (rp.y < 1.505) {
          float armCut = 0.188 - max(0.0, rp.y - 1.32) * 0.16;
          if (abs(rp.x) < armCut) {
            // Check V-neck front cutout (z > 0) & back scoop cutout (z < 0)
            float vNeckDepth = rp.z > 0.0 ? (1.495 - max(0.0, 0.095 - abs(rp.x)) * 1.15) : (1.50 - max(0.0, 0.08 - abs(rp.x)) * 0.6);
            if (rp.y > vNeckDepth) {
              col = uSkin;
            } else if (rp.y > vNeckDepth - 0.016 || abs(rp.x) > armCut - 0.016) {
              col = uAccent; // collar & armhole rib-knit piping
            } else {
              col = uJersey;
              // Side jersey gusset stripe
              if (abs(rp.x) > armCut - 0.05 && abs(rp.z) < 0.048) {
                col = uAccent;
              }
              // Subtle jersey mesh weave modulation
              float mesh = sin(rp.x * 260.0) * sin(rp.y * 260.0) * 0.025;
              col += vec3(mesh);

              // Sample crisp Dorsal Surname + Number on BACK (z < -0.025)
              if (rp.z < -0.025 && rp.y > 1.04 && rp.y < 1.44 && abs(rp.x) < 0.135) {
                float u = 0.25 + (-rp.x / 0.27) * 0.5;
                float v = (rp.y - 1.04) / 0.40;
                vec4 pr = texture2D(uPrintTex, vec2(clamp(u, 0.01, 0.49), clamp(v, 0.01, 0.99)));
                col = mix(col, pr.rgb, pr.a);
              }
              // Sample Front Chest Number on FRONT (z > 0.025)
              else if (rp.z > 0.025 && rp.y > 1.06 && rp.y < 1.40 && abs(rp.x) < 0.125) {
                float u = 0.75 + (rp.x / 0.25) * 0.5;
                float v = (rp.y - 1.06) / 0.34;
                vec4 pr = texture2D(uPrintTex, vec2(clamp(u, 0.51, 0.99), clamp(v, 0.01, 0.99)));
                col = mix(col, pr.rgb, pr.a);
              }
            }
          } else {
            // Arms & Hands
            col = uSkin;
            // Pro shooting sleeve on right arm (rp.x < -0.22)
            if (uHasArmSleeve > 0.5 && rp.x < -0.22 && rp.x > -0.68) {
              col = uSleeve;
            }
          }
        }
        // 6. Neck (1.505 <= y < 1.565)
        else if (rp.y < 1.565) {
          col = uSkin;
        }
        // 7. Realistic Human Head, Face Patch, Hair Fade & Athletic Headband (y >= 1.565)
        else {
          col = uSkin;
          // Front Face Patch (+Z, exact 22cm anatomical span y in [1.57, 1.79])
          if (rp.z > 0.038 && rp.y > 1.57 && rp.y < 1.79 && abs(rp.x) < 0.072) {
            float fu = 0.5 + (rp.x / 0.144);
            float fv = (rp.y - 1.57) / 0.22;
            col = texture2D(uFaceTex, vec2(clamp(fu, 0.02, 0.98), clamp(fv, 0.02, 0.98))).rgb;
          }
          // Hairline crown & natural tapered back-of-head hair
          float hairLineY = rp.z > 0.025 ? 1.778 : (rp.z < -0.02 ? 1.645 : 1.725);
          if (rp.y > hairLineY) {
            col = uHair;
          }
          // Optional athletic fabric headband right across upper forehead
          if (uHasHeadband > 0.5 && rp.y > 1.752 && rp.y < 1.780) {
            col = uHeadband;
          }
        }

        diffuseColor.rgb *= col;`,
      );
  };

  mat.customProgramCacheKey = () => 'court-hero-basketball-human-v2';
  return mat;
}

export interface SkinnedPlayerInstance {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<MocapClipKey, THREE.AnimationAction>;
  activeClip: MocapClipKey;
  material: THREE.MeshStandardMaterial;
  rightHandBone: THREE.Object3D | null;
}

export function createSkinnedPlayerInstance(actor: CourtActor): SkinnedPlayerInstance | null {
  if (!cachedAssets) return null;

  const clone = SkeletonUtils.clone(cachedAssets.baseScene);
  // Scale 1.83m base human up to ~1.98m athletic pro basketball build!
  const heightScale = actor.isHero ? 1.09 : 1.06 + ((actor.number % 5) - 2) * 0.018;
  clone.scale.setScalar(heightScale);

  const material = createBasketballHumanMaterial(actor);
  let rightHandBone: THREE.Object3D | null = null;

  clone.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.material = material;
      sm.castShadow = true;
      sm.receiveShadow = true;
      sm.frustumCulled = false;
    }
    if (obj.name === 'hand_r') {
      rightHandBone = obj;
    }
  });

  const mixer = new THREE.AnimationMixer(clone);
  const actions = {} as Record<MocapClipKey, THREE.AnimationAction>;
  (Object.keys(cachedAssets.clips) as MocapClipKey[]).forEach((key) => {
    const action = mixer.clipAction(cachedAssets!.clips[key]);
    if (key === 'shoot' || key === 'pass' || key === 'jump') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[key] = action;
  });

  actions.idle.play();

  return {
    model: clone,
    mixer,
    actions,
    activeClip: 'idle',
    material,
    rightHandBone,
  };
}

export function updateSkinnedPlayerAnimation(
  inst: SkinnedPlayerInstance,
  actor: CourtActor,
  dt: number,
  speed: number,
): void {
  let desired: MocapClipKey = 'idle';
  if (actor.pose === 'celebrate') desired = 'cheer';
  else if (actor.pose === 'shoot' || actor.pose === 'dunk') desired = 'shoot';
  else if (actor.pose === 'pass') desired = 'pass';
  else if (actor.pose === 'jump_block' || actor.z > 0.16) desired = 'jump';
  else if (actor.pose === 'defend') desired = speed > 0.55 ? 'sprint' : 'defend';
  else if (speed > 0.45) desired = 'sprint';
  else desired = 'idle';

  if (desired !== inst.activeClip) {
    const prev = inst.actions[inst.activeClip];
    const next = inst.actions[desired];
    next.reset();
    if (desired === 'sprint') {
      next.timeScale = Math.max(0.85, Math.min(1.45, speed * 0.36));
    } else if (desired === 'shoot' || desired === 'pass') {
      next.timeScale = 1.55;
    } else {
      next.timeScale = 1.0;
    }
    next.play();
    prev.crossFadeTo(next, 0.16, false);
    inst.activeClip = desired;
  } else if (desired === 'sprint') {
    inst.actions.sprint.timeScale = Math.max(0.85, Math.min(1.45, speed * 0.36));
  }

  inst.mixer.update(dt);
}

function isHexLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 175;
}
