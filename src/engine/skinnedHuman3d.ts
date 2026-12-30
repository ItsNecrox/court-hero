import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CourtActor } from '../types/game.ts';

// MIT-licensed Microsoft Rocketbox realistic 3D sports athlete + 30fps mocap clips (Meshopt + 1024px WebP PBR)
import rocketboxPlayerUrl from '../assets/models/rocketbox_player.glb?url';
import rocketboxAnimsUrl from '../assets/models/rocketbox-anims-male.glb?url';

export type MocapClipKey = 'idle' | 'sprint' | 'defend' | 'jump' | 'shoot' | 'pass' | 'cheer';

interface LoadedRocketboxAssets {
  baseScene: THREE.Group;
  clips: {
    idle: THREE.AnimationClip;
    walk: THREE.AnimationClip;
    wave: THREE.AnimationClip;
  };
}

let cachedAssets: LoadedRocketboxAssets | null = null;
let loadPromise: Promise<LoadedRocketboxAssets | null> | null = null;

function isHexLight(hex: string): boolean {
  const c = new THREE.Color(hex);
  return c.r * 0.299 + c.g * 0.587 + c.b * 0.114 > 0.58;
}

/**
 * Strips horizontal (X, Z) root-motion drift from Bip01_Pelvis.position tracks
 * while preserving authentic vertical stride bounce (Y), so the athlete moves
 * smoothly in-place at actor.pos without sliding off-target.
 */
function stripHorizontalRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (track.name.endsWith('Pelvis.position') && track instanceof THREE.VectorKeyframeTrack) {
      const vals = track.values;
      if (vals.length >= 3) {
        const x0 = vals[0];
        const z0 = vals[2];
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = x0;
          vals[i + 2] = z0;
        }
      }
    }
  }
  return cloned;
}

export function areSkinnedHumanAssetsReady(): boolean {
  return cachedAssets !== null;
}

export function preloadSkinnedHumanAssets(): Promise<LoadedRocketboxAssets | null> {
  if (cachedAssets) return Promise.resolve(cachedAssets);
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.setCrossOrigin('');

    const [playerGltf, animsGltf] = await Promise.all([
      loader.loadAsync(rocketboxPlayerUrl),
      loader.loadAsync(rocketboxAnimsUrl),
    ]);

    const findClip = (names: string[]): THREE.AnimationClip => {
      for (const n of names) {
        const hit = animsGltf.animations.find((c) => c.name === n);
        if (hit) return stripHorizontalRootMotion(hit);
      }
      return stripHorizontalRootMotion(animsGltf.animations[0]);
    };

    cachedAssets = {
      baseScene: playerGltf.scene,
      clips: {
        idle: findClip(['idle_breathe', 'idle']),
        walk: findClip(['walk', 'stroll']),
        wave: findClip(['wave', 'talk', 'idle']),
      },
    };
    return cachedAssets;
  })().catch((err) => {
    console.warn('Could not load Rocketbox athlete GLB assets, keeping fallback:', err);
    return null;
  });

  return loadPromise;
}

/**
 * Generates a crisp 512x512 pro jersey print texture (left half = BACK surname + dorsal number,
 * right half = FRONT chest bar + front number) composited cleanly over Rocketbox's cloth folds.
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
  const ink = isLight ? '#121824' : '#f8f5ef';
  const strokeInk = isLight ? accentColor : '#090c12';

  // Left half [0..256]: BACK of jersey (Surname + Big Dorsal Number)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (lastName) {
    ctx.font = '800 36px "Barlow Condensed", sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = strokeInk;
    ctx.strokeText(lastName.toUpperCase().slice(0, 11), 128, 108);
    ctx.fillStyle = ink;
    ctx.fillText(lastName.toUpperCase().slice(0, 11), 128, 108);
  }
  ctx.font = '800 185px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 11;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), 128, 286);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), 128, 286);

  // Right half [256..512]: FRONT of jersey (Pro chest stripe + Front Number)
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(280, 106, 208, 26);
  ctx.globalAlpha = 1;
  ctx.font = '800 142px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 9;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), 384, 272);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), 384, 272);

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
 * Patches the Rocketbox m026_body MeshStandardMaterial while preserving its 1024px WebP
 * normal map, cloth folds, muscle shading, and roughness map!
 */
function patchRocketboxBodyMaterial(origMat: THREE.MeshStandardMaterial, actor: CourtActor): THREE.MeshStandardMaterial {
  const mat = origMat.clone();
  mat.roughness = Math.max(0.52, mat.roughness);
  mat.metalness = 0.02;
  mat.envMapIntensity = 0.55;

  const seed = actor.number * 31 + actor.name.length * 17;
  const lastName = actor.name.split(' ').slice(-1)[0] || actor.name;
  const printTex = getJerseyPrintTexture(actor.jerseyColor, actor.accentColor, actor.number, lastName);

  const hasArmSleeve = actor.sleeveColor ? true : actor.isHero || seed % 3 === 0;
  const hasKneeSleeve = actor.isHero || seed % 2 === 1;
  const customShoe = Boolean(actor.shoePrimary);

  const uniforms = {
    uSkin: { value: new THREE.Color(actor.skinTone) },
    uJersey: { value: new THREE.Color(actor.jerseyColor) },
    uAccent: { value: new THREE.Color(actor.accentColor) },
    uSleeve: { value: new THREE.Color(actor.sleeveColor ?? (actor.isHero ? '#141821' : '#f2efe8')) },
    uShoePrimary: { value: new THREE.Color(actor.shoePrimary ?? '#f2efe8') },
    uShoeAccent: { value: new THREE.Color(actor.shoeAccent ?? actor.accentColor) },
    uHasCustomShoe: { value: customShoe ? 1.0 : 0.0 },
    uHasArmSleeve: { value: hasArmSleeve ? 1.0 : 0.0 },
    uHasKneeSleeve: { value: hasKneeSleeve ? 1.0 : 0.0 },
    uSock: { value: new THREE.Color(actor.team === 'offense' ? '#f4f2ec' : '#1b202b') },
    uPrintTex: { value: printTex },
  };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRestPos;
        varying vec2 vBodyUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRestPos = position;
        vBodyUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRestPos;
        varying vec2 vBodyUv;
        uniform vec3 uSkin;
        uniform vec3 uJersey;
        uniform vec3 uAccent;
        uniform vec3 uSleeve;
        uniform vec3 uShoePrimary;
        uniform vec3 uShoeAccent;
        uniform float uHasCustomShoe;
        uniform float uHasArmSleeve;
        uniform float uHasKneeSleeve;
        uniform vec3 uSock;
        uniform sampler2D uPrintTex;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 orig = diffuseColor.rgb;
        float origLum = dot(orig, vec3(0.2126, 0.7152, 0.0722));
        vec2 buv = vBodyUv;
        vec3 outCol = orig;

        // 1. Tank-Top Basketball Jersey (exact central UV island, preserving Rocketbox cloth folds!)
        bool inJerseyIsland = buv.x > 0.312 && buv.x < 0.688 && buv.y > 0.032 && buv.y < 0.858;
        bool isBlueFabric = orig.b > orig.r * 1.15 + 0.012;
        if (inJerseyIsland && isBlueFabric) {
          float isTrimPanel = smoothstep(0.082, 0.135, origLum);
          float foldShade = clamp(mix(origLum / 0.058, origLum / 0.185, isTrimPanel), 0.56, 1.34);
          vec3 baseFabric = mix(uJersey, mix(uJersey, uAccent, 0.68), isTrimPanel);
          outCol = baseFabric * foldShade;

          // Subtle pro athletic breathable jersey mesh micro-weave
          float weave = sin(buv.x * 780.0) * sin(buv.y * 780.0) * 0.018;
          outCol += vec3(weave * foldShade);

          // Crisp Dorsal Surname + Big Number on BACK (v in [0.08, 0.34], top shoulders near 0.34)
          if (buv.x > 0.385 && buv.x < 0.615 && buv.y > 0.08 && buv.y < 0.34) {
            float pu = ((0.615 - buv.x) / 0.23) * 0.5;
            float pv = (buv.y - 0.08) / 0.26;
            vec4 pr = texture2D(uPrintTex, vec2(clamp(pu, 0.01, 0.49), clamp(pv, 0.01, 0.99)));
            outCol = mix(outCol, pr.rgb * clamp(foldShade * 0.96, 0.65, 1.15), pr.a);
          }
          // Crisp Chest Stripe + Front Number on FRONT (v in [0.57, 0.81], top collar near 0.57)
          else if (buv.x > 0.385 && buv.x < 0.615 && buv.y > 0.57 && buv.y < 0.81) {
            float pu = 0.5 + ((buv.x - 0.385) / 0.23) * 0.5;
            float pv = (0.81 - buv.y) / 0.24;
            vec4 pr = texture2D(uPrintTex, vec2(clamp(pu, 0.51, 0.99), clamp(pv, 0.01, 0.99)));
            outCol = mix(outCol, pr.rgb * clamp(foldShade * 0.96, 0.65, 1.15), pr.a);
          }
        }
        // 2. Basketball Shorts (top-left & top-right UV islands, preserving every fabric crease!)
        else if ((buv.x < 0.312 || buv.x > 0.688) && buv.y < 0.205) {
          float shortShade = clamp(origLum / 0.54, 0.50, 1.24);
          bool isBandOrHem = buv.y < 0.032 || buv.y > 0.178;
          vec3 sCol = isBandOrHem ? uAccent : uJersey;
          outCol = sCol * shortShade;
        }
        // 3. Athletic Crew Socks (upper shin band)
        else if ((buv.x < 0.312 || buv.x > 0.688) && buv.y > 0.422 && buv.y < 0.488) {
          float sockShade = clamp(origLum / 0.48, 0.55, 1.2);
          bool isSockStripe = buv.y > 0.432 && buv.y < 0.448;
          outCol = (isSockStripe ? uAccent : uSock) * sockShade;
        }
        // 4. Photorealistic Basketball Sneakers (Signature Shoe custom colorway + accent swoosh!)
        else if (buv.y > 0.835 && buv.x > 0.205 && buv.x < 0.795) {
          outCol = orig;
          if (uHasCustomShoe > 0.5) {
            float shoeShade = clamp(origLum / 0.45, 0.42, 1.25);
            outCol = mix(orig, uShoePrimary * shoeShade, 0.72);
          }
          if (orig.r > orig.g * 1.45 + 0.035) {
            outCol = mix(orig, uShoeAccent * clamp(origLum * 3.2, 0.45, 1.2), 0.90);
          }
        }
        // 5. Realistic Muscular Human Skin (arms, shoulders, hands, thighs, calves)
        else {
          vec3 baseSkinRef = vec3(0.49, 0.28, 0.19);
          vec3 skinRatio = clamp(uSkin / max(baseSkinRef, vec3(0.05)), vec3(0.18), vec3(1.85));
          outCol = orig * mix(vec3(1.0), skinRatio, 0.88);

          // Optional pro compression shooting sleeve on right arm
          if (uHasArmSleeve > 0.5 && vRestPos.x < -0.22 && vRestPos.y > 0.96 && vRestPos.y < 1.40) {
            float sleeveShade = clamp(origLum / 0.36, 0.55, 1.22);
            outCol = uSleeve * sleeveShade;
          }
          // Optional pro knee compression sleeve on left leg
          if (uHasKneeSleeve > 0.5 && vRestPos.x > 0.02 && vRestPos.y > 0.40 && vRestPos.y < 0.56) {
            float kShade = clamp(origLum / 0.36, 0.55, 1.22);
            outCol = uSleeve * kShade;
          }
        }

        diffuseColor.rgb = outCol;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Subtle arena overhead spotlight Fresnel rim-highlight for broadcast 2K pop
        vec3 nView = normalize(normal);
        vec3 vDir = normalize(vViewPosition);
        float rim = pow(1.0 - max(dot(nView, vDir), 0.0), 3.2);
        gl_FragColor.rgb += vec3(0.95, 0.92, 0.86) * rim * 0.14;
        #include <dithering_fragment>`,
      );
  };

  mat.customProgramCacheKey = () => 'court-hero-rocketbox-body-v2';
  return mat;
}

/**
 * Patches Rocketbox m026_head MeshStandardMaterial to preserve photorealistic eyes, eyebrows,
 * lips, pores, ears, and 1024px hair strand normal map while smoothly adapting skin & hair tone!
 */
function patchRocketboxHeadMaterial(origMat: THREE.MeshStandardMaterial, actor: CourtActor): THREE.MeshStandardMaterial {
  const mat = origMat.clone();
  mat.roughness = Math.max(0.56, mat.roughness);
  mat.metalness = 0.0;
  mat.envMapIntensity = 0.45;

  const uniforms = {
    uSkin: { value: new THREE.Color(actor.skinTone) },
    uHair: { value: new THREE.Color(actor.hairColor) },
  };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vHeadUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vHeadUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vHeadUv;
        uniform vec3 uSkin;
        uniform vec3 uHair;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 orig = diffuseColor.rgb;
        float origLum = dot(orig, vec3(0.2126, 0.7152, 0.0722));
        vec2 huv = vHeadUv;
        vec3 outCol = orig;

        // Keep eyes, sclera, iris, and mouth interior (v > 0.70) 100% photorealistic & untouched!
        if (huv.y < 0.70) {
          // Uniform hair strand mask across top, sides, and full back of scalp (never hits warm face/ears!)
          float warmth = orig.r - orig.b;
          float isDarkHair = smoothstep(0.16, 0.05, origLum) * smoothstep(0.58, 0.44, huv.y);
          float isBackScalp = smoothstep(0.22, 0.30, abs(huv.x - 0.5)) * smoothstep(0.54, 0.38, huv.y) * smoothstep(0.20, 0.09, warmth);
          float hairMask = clamp(max(isDarkHair, isBackScalp), 0.0, 1.0);

          // Skin-tone shift preserving pores, lips, ears & stubble
          vec3 baseSkinRef = vec3(0.52, 0.31, 0.22);
          vec3 skinRatio = clamp(uSkin / max(baseSkinRef, vec3(0.05)), vec3(0.18), vec3(1.75));
          vec3 skinTinted = orig * mix(vec3(1.0), skinRatio, 0.85);

          // Hair-tone shift preserving 1024px strand texture cleanly
          float hairLum = clamp(origLum / 0.068, 0.40, 1.55);
          vec3 hairTinted = mix(orig, uHair * hairLum, 0.82);

          outCol = mix(skinTinted, hairTinted, hairMask);
        }

        diffuseColor.rgb = outCol;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 nView = normalize(normal);
        vec3 vDir = normalize(vViewPosition);
        float rim = pow(1.0 - max(dot(nView, vDir), 0.0), 3.4);
        gl_FragColor.rgb += vec3(0.95, 0.90, 0.82) * rim * 0.11;
        #include <dithering_fragment>`,
      );
  };

  mat.customProgramCacheKey = () => 'court-hero-rocketbox-head-v2';
  return mat;
}

interface RocketboxBones {
  pelvis: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  head: THREE.Bone | null;
  lUpperArm: THREE.Bone | null;
  lForearm: THREE.Bone | null;
  rUpperArm: THREE.Bone | null;
  rForearm: THREE.Bone | null;
  rHand: THREE.Bone | null;
  lThigh: THREE.Bone | null;
  lCalf: THREE.Bone | null;
  rThigh: THREE.Bone | null;
  rCalf: THREE.Bone | null;
}

export interface SkinnedPlayerInstance {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: {
    idle: THREE.AnimationAction;
    walk: THREE.AnimationAction;
    wave: THREE.AnimationAction;
  };
  activeBaseClip: 'idle' | 'walk' | 'wave';
  materials: THREE.MeshStandardMaterial[];
  rightHandBone: THREE.Object3D | null;
  bones: RocketboxBones;
  poseBlend: {
    shoot: number;
    pass: number;
    defend: number;
    dribble: number;
    cheer: number;
    dunk: number;
  };
  animTime: number;
}

const sharedHeadbandGeo = (() => {
  // Sleek snug athletic fabric headband cylinder (open-ended, high on forehead, never covering eyes!)
  const geo = new THREE.CylinderGeometry(0.094, 0.095, 0.028, 28, 1, true);
  geo.rotateZ(Math.PI / 2); // Align cylinder axis with Bip01_Head local +X (crown up)
  geo.scale(1.0, 1.04, 0.90);
  return geo;
})();

export function createSkinnedPlayerInstance(actor: CourtActor): SkinnedPlayerInstance | null {
  if (!cachedAssets) return null;

  const clone = SkeletonUtils.clone(cachedAssets.baseScene);
  // Authentic NBA/FIBA physical morphology by position: compact PG (~1.85m) to towering Center (~2.17m)!
  const seed = actor.number * 13 + actor.name.length * 7;
  const posScaleMap: Record<string, [number, number]> = {
    PG: [1.02, 0.94],
    SG: [1.07, 0.98],
    SF: [1.11, 1.03],
    PF: [1.15, 1.08],
    C: [1.20, 1.13],
  };
  let heightScale: number;
  let buildWidth: number;
  if (actor.id === '__referee__') {
    heightScale = 0.98;
    buildWidth = 0.96;
  } else if (actor.position && posScaleMap[actor.position]) {
    const [h, w] = posScaleMap[actor.position];
    heightScale = h + ((seed % 3) - 1) * 0.012;
    buildWidth = w + ((seed % 3) - 1) * 0.018;
  } else {
    heightScale = actor.isHero ? 1.09 : 1.05 + ((seed % 5) - 2) * 0.028;
    buildWidth = actor.isHero ? 1.02 : 0.96 + (seed % 4) * 0.038;
  }
  clone.scale.set(heightScale * buildWidth, heightScale, heightScale * buildWidth);

  const materials: THREE.MeshStandardMaterial[] = [];
  const bones: RocketboxBones = {
    pelvis: null,
    spine1: null,
    spine2: null,
    head: null,
    lUpperArm: null,
    lForearm: null,
    rUpperArm: null,
    rForearm: null,
    rHand: null,
    lThigh: null,
    lCalf: null,
    rThigh: null,
    rCalf: null,
  };

  clone.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      const origMat = sm.material as THREE.MeshStandardMaterial;
      if (origMat && origMat.isMeshStandardMaterial) {
        const isHead = origMat.name.toLowerCase().includes('head') || sm.name === 'm026_hipoly_81_bones';
        const patched = isHead
          ? patchRocketboxHeadMaterial(origMat, actor)
          : patchRocketboxBodyMaterial(origMat, actor);
        sm.material = patched;
        materials.push(patched);
      }
      sm.castShadow = true;
      sm.receiveShadow = true;
      sm.frustumCulled = false;
    }

    if ((obj as THREE.Bone).isBone) {
      const b = obj as THREE.Bone;
      switch (b.name) {
        case 'Bip01_Pelvis':
          bones.pelvis = b;
          break;
        case 'Bip01_Spine1':
          bones.spine1 = b;
          break;
        case 'Bip01_Spine2':
          bones.spine2 = b;
          break;
        case 'Bip01_Head':
          bones.head = b;
          break;
        case 'Bip01_L_UpperArm':
          bones.lUpperArm = b;
          break;
        case 'Bip01_L_Forearm':
          bones.lForearm = b;
          break;
        case 'Bip01_R_UpperArm':
          bones.rUpperArm = b;
          break;
        case 'Bip01_R_Forearm':
          bones.rForearm = b;
          break;
        case 'Bip01_R_Hand':
          bones.rHand = b;
          break;
        case 'Bip01_L_Thigh':
          bones.lThigh = b;
          break;
        case 'Bip01_L_Calf':
          bones.lCalf = b;
          break;
        case 'Bip01_R_Thigh':
          bones.rThigh = b;
          break;
        case 'Bip01_R_Calf':
          bones.rCalf = b;
          break;
      }
    }
  });

  // Attach snug 3D fabric headband cleanly high across the forehead (above eyebrows, never over eyes!)
  if (actor.headbandColor && bones.head) {
    const hbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(actor.headbandColor),
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const hb = new THREE.Mesh(sharedHeadbandGeo, hbMat);
    // Bip01_Head local X points UP toward crown, Y points FORWARD (+Z), Z points RIGHT (+X)
    hb.position.set(0.114, -0.006, 0);
    bones.head.add(hb);
    materials.push(hbMat);
  }

  const mixer = new THREE.AnimationMixer(clone);
  const idleAction = mixer.clipAction(cachedAssets.clips.idle);
  const walkAction = mixer.clipAction(cachedAssets.clips.walk);
  const waveAction = mixer.clipAction(cachedAssets.clips.wave);

  idleAction.setLoop(THREE.LoopRepeat, Infinity);
  walkAction.setLoop(THREE.LoopRepeat, Infinity);
  waveAction.setLoop(THREE.LoopRepeat, Infinity);

  idleAction.play();

  return {
    model: clone,
    mixer,
    actions: { idle: idleAction, walk: walkAction, wave: waveAction },
    activeBaseClip: 'idle',
    materials,
    rightHandBone: bones.rHand,
    bones,
    poseBlend: { shoot: 0, pass: 0, defend: 0, dribble: 0, cheer: 0, dunk: 0 },
    animTime: (actor.number * 0.73) % 4,
  };
}

// Reusable scratch objects for zero-GC per-frame procedural basketball bone overlays
const _rootWorldQuat = new THREE.Quaternion();
const _boneWorldQuat = new THREE.Quaternion();
const _invBoneQuat = new THREE.Quaternion();
const _worldAxis = new THREE.Vector3();
const _localAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();

/**
 * Rotates a bone cleanly around a character-local axis (+X right, +Y up, +Z forward)
 * regardless of 3ds Max Bip01 bone roll conventions!
 */
function applyCharAxisDelta(
  root: THREE.Object3D,
  bone: THREE.Bone | null,
  cx: number,
  cy: number,
  cz: number,
  angleRad: number,
): void {
  if (!bone || Math.abs(angleRad) < 0.002) return;
  root.getWorldQuaternion(_rootWorldQuat);
  bone.getWorldQuaternion(_boneWorldQuat);
  _worldAxis.set(cx, cy, cz).normalize().applyQuaternion(_rootWorldQuat);
  _invBoneQuat.copy(_boneWorldQuat).invert();
  _localAxis.copy(_worldAxis).applyQuaternion(_invBoneQuat).normalize();
  _deltaQuat.setFromAxisAngle(_localAxis, angleRad);
  bone.quaternion.multiply(_deltaQuat);
}

/**
 * Updates the Rocketbox AnimationMixer AND layers authentic basketball-specific biomechanics:
 * - Dynamic athletic sprinting / driving stride synced to real player velocity
 * - Low crouched crossover dribble with shoulder sway & synchronized ball-hand pump
 * - Jump-shot gooseneck wrist follow-through & mid-air extension
 * - Crisp chest/bounce pass snap & torso twist
 * - Off-ball teammate "call for pass" hand wave when cutting open
 * - Low crouched defensive stance, high vertical contest, and ankle-breaker stumble
 */
export function updateSkinnedPlayerAnimation(
  inst: SkinnedPlayerInstance,
  actor: CourtActor,
  dt: number,
  speed: number,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.06);
  inst.animTime += safeDt;

  // 1. Choose base Rocketbox mocap clip (idle / athletic run / celebration wave)
  let targetBase: 'idle' | 'walk' | 'wave' = 'idle';
  let timeScale = 1.0;

  if (actor.pose === 'celebrate') {
    targetBase = 'wave';
    timeScale = 1.3;
  } else if (speed > 0.35 && actor.z < 0.22) {
    targetBase = 'walk';
    // Scale Rocketbox walk cycle smoothly into an explosive pro basketball sprint!
    timeScale = THREE.MathUtils.clamp(speed * 0.52, 1.05, 2.55);
  } else {
    targetBase = 'idle';
    timeScale = 1.0;
  }

  if (targetBase !== inst.activeBaseClip) {
    const prev = inst.actions[inst.activeBaseClip];
    const next = inst.actions[targetBase];
    next.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
    prev.crossFadeTo(next, 0.14, false);
    inst.activeBaseClip = targetBase;
  } else {
    inst.actions[inst.activeBaseClip].setEffectiveTimeScale(timeScale);
  }

  inst.mixer.update(safeDt);

  // 2. Smoothly blend authentic basketball posture weights
  const blendRate = Math.min(1, safeDt * 13);
  const wantShoot = actor.pose === 'shoot' ? 1 : 0;
  const wantPass = actor.pose === 'pass' ? 1 : 0;
  const wantDunk = actor.pose === 'dunk' ? 1 : 0;
  const wantOffScreen = actor.team === 'offense' && actor.pose === 'screen' ? 1 : 0;
  const wantDefend = actor.team === 'defense' || actor.pose === 'jump_block' ? 1 : 0;
  const wantDribble =
    actor.hasBall &&
    actor.pose !== 'shoot' &&
    actor.pose !== 'pass' &&
    actor.pose !== 'dunk' &&
    actor.pose !== 'celebrate'
      ? 1
      : 0;
  const wantCheer = actor.pose === 'celebrate' ? 1 : 0;

  const pb = inst.poseBlend;
  pb.shoot = THREE.MathUtils.lerp(pb.shoot, wantShoot, blendRate);
  pb.pass = THREE.MathUtils.lerp(pb.pass, wantPass, blendRate);
  pb.dunk = THREE.MathUtils.lerp(pb.dunk, wantDunk, blendRate);
  pb.defend = THREE.MathUtils.lerp(pb.defend, wantDefend, blendRate);
  pb.dribble = THREE.MathUtils.lerp(pb.dribble, wantDribble, blendRate);
  pb.cheer = THREE.MathUtils.lerp(pb.cheer, wantCheer, blendRate);

  const b = inst.bones;
  inst.model.updateMatrixWorld(true);

  // Dynamic athletic banking lean into lateral movement / cuts (adds huge realism to crossovers & sprints!)
  if (speed > 0.6 && actor.z < 0.25) {
    const lateralLean = THREE.MathUtils.clamp(-actor.vel.x * 0.042, -0.18, 0.18);
    applyCharAxisDelta(inst.model, b.spine1, 0, 0, 1, lateralLean);
  }

  // 3. Layer basketball biomechanics in clean character-local space!
  // A) Triple-threat / Dynamic Dribble Drive & Crossover Sway
  if (pb.dribble > 0.02) {
    const w = pb.dribble;
    const driving = THREE.MathUtils.clamp(speed / 3.2, 0, 1);
    const freq = driving > 0.25 ? 11.5 : 7.5;
    const bounce = Math.sin(inst.animTime * freq) * (0.20 + driving * 0.10) * w;
    const crossSway = Math.sin(inst.animTime * 4.5) * 0.14 * driving * w;

    // Low athletic attacking crouch when driving
    applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, (0.16 + driving * 0.20) * w);
    applyCharAxisDelta(inst.model, b.spine2, 0, 0, 1, crossSway);
    if (driving > 0.2 && actor.z < 0.1) {
      applyCharAxisDelta(inst.model, b.lThigh, 1, 0, 0, -0.16 * driving * w);
      applyCharAxisDelta(inst.model, b.lCalf, 1, 0, 0, 0.28 * driving * w);
      applyCharAxisDelta(inst.model, b.rThigh, 1, 0, 0, -0.16 * driving * w);
      applyCharAxisDelta(inst.model, b.rCalf, 1, 0, 0, 0.28 * driving * w);
    }

    // Active dribbling right arm + wrist analytical IK pumping in exact rhythm with the floor bounce
    const wristPush = Math.cos(inst.animTime * freq) * 0.36 * w;
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, (-0.58 + bounce * 1.15) * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, (-0.26 - driving * 0.14) * w);
    applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, (-0.74 + bounce * 1.72) * w);
    applyCharAxisDelta(inst.model, b.rHand, 1, 0, 0, (0.28 + wristPush) * w);
    // Protective off-arm shielding the ball from defenders
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, (-0.48 - driving * 0.18) * w);
    applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, (0.28 + driving * 0.24) * w);
    applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -0.88 * w);
  }

  // A2) Solid Offensive Pick & Roll Screen Stance (wide base, crossed arms protecting chest!)
  if (wantOffScreen > 0.5) {
    applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, 0.12);
    applyCharAxisDelta(inst.model, b.lThigh, 0, 0, 1, 0.14);
    applyCharAxisDelta(inst.model, b.rThigh, 0, 0, 1, -0.14);
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -0.78);
    applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, -0.35);
    applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -1.25);
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -0.78);
    applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, 0.35);
    applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -1.25);
  }

  // B) Authentic Signature Jump-Shot Forms (Classic / Curry Quick / Durant High / Dirk One-Leg Fadeaway!)
  if (pb.shoot > 0.02) {
    const w = pb.shoot;
    const airFactor = THREE.MathUtils.clamp(actor.z / 0.55, 0, 1);
    const style = actor.shotStyle ?? 'classic';
    const leanBack = style === 'fade_dirk' ? -0.34 : style === 'high_durant' ? -0.18 : -0.14;
    const armLift = style === 'high_durant' ? -2.56 : style === 'quick_curry' ? -2.18 : -2.34;

    applyCharAxisDelta(inst.model, b.spine2, 1, 0, 0, (leanBack - airFactor * 0.10) * w);
    // High shooting arm with crisp gooseneck wrist follow-through
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, (armLift - airFactor * 0.12) * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, -0.12 * w);
    applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, (-0.28 + airFactor * 0.22) * w);
    applyCharAxisDelta(inst.model, b.rHand, 1, 0, 0, 0.68 * w);
    // Left guide hand supporting cleanly beside release then peeling softly away
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, (-1.88 + airFactor * 0.18) * w);
    applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, (0.20 + airFactor * 0.14) * w);
    applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -0.48 * w);
    // Natural airborne jumper leg sweep (Dirk one-legged kick-out if fade_dirk!)
    if (airFactor > 0.12) {
      const kick = style === 'fade_dirk' ? -0.68 : -0.22;
      applyCharAxisDelta(inst.model, b.rThigh, 1, 0, 0, kick * airFactor * w);
      applyCharAxisDelta(inst.model, b.lThigh, 1, 0, 0, (style === 'fade_dirk' ? 0.24 : 0.14) * airFactor * w);
      applyCharAxisDelta(inst.model, b.lCalf, 1, 0, 0, 0.30 * airFactor * w);
    }
  }

  // C) Crisp Chest / Bounce / Wrap-Around Pass Follow-Through
  if (pb.pass > 0.02) {
    const w = pb.pass;
    applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, 0.18 * w);
    applyCharAxisDelta(inst.model, b.spine2, 0, 1, 0, 0.24 * actor.facing * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -1.35 * w);
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -1.28 * w);
    applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -0.18 * w);
    applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -0.18 * w);
  }

  // D) Authentic NBA 2K Crouched Defensive Slide, Vertical Contest & Ankle-Breaker Stumble!
  if (pb.defend > 0.02) {
    const w = pb.defend;
    const isContesting = actor.pose === 'jump_block' || actor.z > 0.22;
    const isStumbled = actor.pose === 'screen' && actor.poseTimer > 0;
    if (isStumbled) {
      // Dramatic ankle-breaker stumble leaning sideways off-balance!
      applyCharAxisDelta(inst.model, b.spine1, 0, 0, 1, 0.36 * actor.facing * w);
      applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, 0.28 * w);
      applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, 0.45 * w);
      applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -0.85 * w);
      applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, -0.45 * w);
      applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -0.85 * w);
    } else if (isContesting) {
      applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -2.48 * w);
      applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -2.25 * w);
      applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -0.18 * w);
      applyCharAxisDelta(inst.model, b.rCalf, 1, 0, 0, 0.24 * w);
    } else {
      const sway = Math.sin(inst.animTime * 4.4) * 0.06 * w;
      applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, 0.26 * w);
      // Deep athletic crouched defensive knees
      applyCharAxisDelta(inst.model, b.lThigh, 1, 0, 0, -0.24 * w);
      applyCharAxisDelta(inst.model, b.lCalf, 1, 0, 0, 0.42 * w);
      applyCharAxisDelta(inst.model, b.rThigh, 1, 0, 0, -0.24 * w);
      applyCharAxisDelta(inst.model, b.rCalf, 1, 0, 0, 0.42 * w);
      // Compact athletic defensive hands bent naturally in front of torso (NEVER stiff sideways T-pose!)
      applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, (0.24 + sway) * w);
      applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -0.52 * w);
      applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -1.02 * w);
      applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, (-0.28 + sway) * w);
      applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -0.68 * w);
      applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -0.92 * w);
    }
  }

  // E) Off-ball Teammate Athletic Ready-to-Catch Stance (natural bent elbows & knees, zero robotic waving!)
  if (
    actor.team === 'offense' &&
    !actor.hasBall &&
    !actor.isHero &&
    actor.pose !== 'celebrate' &&
    actor.pose !== 'dunk' &&
    actor.pose !== 'screen'
  ) {
    const breath = Math.sin(inst.animTime * 3.8) * 0.04;
    applyCharAxisDelta(inst.model, b.spine1, 1, 0, 0, 0.14);
    applyCharAxisDelta(inst.model, b.lThigh, 1, 0, 0, -0.12);
    applyCharAxisDelta(inst.model, b.lCalf, 1, 0, 0, 0.22);
    applyCharAxisDelta(inst.model, b.rThigh, 1, 0, 0, -0.12);
    applyCharAxisDelta(inst.model, b.rCalf, 1, 0, 0, 0.22);
    // Both hands tucked naturally in front at chest height ready for a crisp catch-and-shoot!
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -0.46 + breath);
    applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, 0.14);
    applyCharAxisDelta(inst.model, b.lForearm, 1, 0, 0, -1.12);
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -0.52 - breath);
    applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, -0.14);
    applyCharAxisDelta(inst.model, b.rForearm, 1, 0, 0, -1.12);
  }

  // F) Explosive Rim-Reaching Poster Dunk!
  if (pb.dunk > 0.02) {
    const w = pb.dunk;
    applyCharAxisDelta(inst.model, b.spine2, 1, 0, 0, -0.22 * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, -2.72 * w);
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, -2.42 * w);
    applyCharAxisDelta(inst.model, b.lThigh, 1, 0, 0, -0.62 * w);
    applyCharAxisDelta(inst.model, b.lCalf, 1, 0, 0, 0.85 * w);
    applyCharAxisDelta(inst.model, b.rThigh, 1, 0, 0, -0.32 * w);
  }

  // G) Victory Fist-Pump Celebration
  if (pb.cheer > 0.02) {
    const w = pb.cheer;
    const pump = Math.sin(inst.animTime * 7.5) * 0.24 * w;
    applyCharAxisDelta(inst.model, b.lUpperArm, 1, 0, 0, (-2.28 + pump) * w);
    applyCharAxisDelta(inst.model, b.lUpperArm, 0, 0, 1, 0.44 * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 1, 0, 0, (-2.38 - pump) * w);
    applyCharAxisDelta(inst.model, b.rUpperArm, 0, 0, 1, -0.44 * w);
  }
}
